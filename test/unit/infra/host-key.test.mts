// divergence: D-013. The key file of the daemon (daemon/next/infra/Host.ts `writeKeyWith`, answers r32 §1): a rename that Windows
// refuses for a moment is tried again, any other failure is not, no temporary file is left behind, and the temporary
// files of daemons that are gone are removed at start. With a fake file system and a fake clock; then once on the real
// file system.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KEY_RETRY_MS, liveKeyFs, writeKeyWith, type KeyFs } from '../../../daemon/next/infra/Host.ts';
import { PAUSE_MAX_MS as KEY_PAUSE_MAX_MS, PAUSE_MS as KEY_PAUSE_MS } from '../../../daemon/next/infra/Rename.ts';
import { removeFolder } from '../../remove-folder.ts';

const err = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

const FILE = path.join('data', 'daemon.key');
const TMP = `${FILE}.42.tmp`;

/** A file system in memory whose rename fails with `codes`, one per try, and then succeeds. The clock moves by sleep. */
const fake = (o: { codes?: readonly string[]; names?: readonly string[]; alive?: readonly number[] } = {}) => {
  const files = new Map<string, string>();
  for (const n of o.names ?? []) files.set(path.join('data', n), 'old');
  const pauses: number[] = [];
  let t = 0;
  let tries = 0;
  const k: KeyFs = {
    write: (f, d) => void files.set(f, d),
    rename: (from, to) => {
      const code = o.codes?.[tries++];
      if (code) throw err(code);
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    remove: (f) => void files.delete(f),
    list: () => [...files.keys()].map((f) => path.basename(f)),
    alive: (pid) => (o.alive ?? []).includes(pid),
    sleep: (ms) => {
      pauses.push(ms);
      t += ms;
    },
    now: () => t,
  };
  return { k, files, pauses, tries: () => tries };
};

describe('writeKeyWith: the rename', () => {
  it('goes through at once → the key is on disk, no pause, no temporary file', () => {
    const f = fake();
    expect(writeKeyWith(f.k)(FILE, 42, 'k1')).toEqual({ fail: null, tries: 1, code: '' });
    expect(f.files.get(FILE)).toBe('k1');
    expect(f.files.has(TMP)).toBe(false);
    expect(f.pauses).toEqual([]);
  });

  it('fails N times with EPERM, EACCES, EBUSY and then succeeds → the key is on disk after growing pauses', () => {
    const f = fake({ codes: ['EPERM', 'EACCES', 'EBUSY', 'EPERM'] });
    expect(writeKeyWith(f.k)(FILE, 42, 'k1')).toEqual({ fail: null, tries: 5, code: 'EPERM' });
    expect(f.files.get(FILE)).toBe('k1');
    expect(f.files.has(TMP)).toBe(false);
    expect(f.tries()).toBe(5);
    expect(f.pauses).toEqual([KEY_PAUSE_MS, KEY_PAUSE_MS * 2, KEY_PAUSE_MS * 4, KEY_PAUSE_MS * 8]);
  });

  it('never succeeds → gives up after about KEY_RETRY_MS, names the code, removes its temporary file', () => {
    const f = fake({ codes: Array(1000).fill('EPERM') });
    expect(writeKeyWith(f.k)(FILE, 42, 'k1')).toMatchObject({ fail: `${FILE}: EPERM`, code: 'EPERM' });
    expect(f.files.has(FILE)).toBe(false);
    expect(f.files.has(TMP)).toBe(false);
    const waited = f.pauses.reduce((a, b) => a + b, 0);
    expect(waited).toBeLessThanOrEqual(KEY_RETRY_MS);
    expect(waited).toBeGreaterThan(KEY_RETRY_MS - KEY_PAUSE_MAX_MS);
    expect(Math.max(...f.pauses)).toBe(KEY_PAUSE_MAX_MS);
    for (let i = 1; i < f.pauses.length; i++) expect(f.pauses[i]).toBeGreaterThanOrEqual(f.pauses[i - 1]!);
  });

  it('fails with another code → no retry, the code is named, the temporary file is removed', () => {
    const f = fake({ codes: ['ENOSPC'] });
    expect(writeKeyWith(f.k)(FILE, 42, 'k1')).toEqual({ fail: `${FILE}: ENOSPC`, tries: 1, code: 'ENOSPC' });
    expect(f.tries()).toBe(1);
    expect(f.pauses).toEqual([]);
    expect(f.files.has(TMP)).toBe(false);
  });

  it('the write of the temporary file fails → no rename, the code is named', () => {
    const f = fake();
    const k: KeyFs = {
      ...f.k,
      write: () => {
        throw err('EACCES');
      },
    };
    expect(writeKeyWith(k)(FILE, 42, 'k1')).toEqual({ fail: `${FILE}: EACCES`, tries: 0, code: 'EACCES' });
    expect(f.tries()).toBe(0);
  });
});

describe('writeKeyWith: temporary files of other daemons', () => {
  it('removes daemon.key.<pid>.tmp of a pid that is gone, keeps one that is alive and every other file', () => {
    const f = fake({
      names: [
        'daemon.key',
        'daemon.key.100.tmp',
        'daemon.key.200.tmp',
        'daemon.key.x.tmp',
        'sessions.json',
        'other.key.300.tmp',
      ],
      alive: [200],
    });
    expect(writeKeyWith(f.k)(FILE, 42, 'k1')).toMatchObject({ fail: null });
    expect([...f.files.keys()].map((n) => path.basename(n)).sort()).toEqual(
      ['daemon.key', 'daemon.key.200.tmp', 'daemon.key.x.tmp', 'other.key.300.tmp', 'sessions.json'].sort(),
    );
  });
});

describe('writeKeyWith on the real file system', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-key-test-'));
  afterAll(() => {
    removeFolder(dir);
  });

  it('writes the key over an old one and leaves only the key file; a leftover of a dead pid is removed', () => {
    const file = path.join(dir, 'daemon.key');
    fs.writeFileSync(file, 'old');
    // A pid that is not alive: far above what Windows and macOS hand out.
    fs.writeFileSync(`${file}.2147483646.tmp`, 'left');
    expect(writeKeyWith(liveKeyFs)(file, process.pid, 'new')).toMatchObject({ fail: null });
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['daemon.key']);
  });

  it('liveKeyFs.alive: this process is alive, a pid far out of range is not', () => {
    expect(liveKeyFs.alive(process.pid)).toBe(true);
    expect(liveKeyFs.alive(2147483646)).toBe(false);
  });
});
