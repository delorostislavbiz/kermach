// The folder check of the daemon (daemon/next/infra/Host.ts `dirState`, t1301): which way a path goes and what each
// outcome means — with fakes; then the real ways on the real file system and a real child process.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CWD_WAIT_MS } from '../../../daemon/next/core/create-refusal.ts';
import {
  dirState,
  dirStateWith,
  liveDirProbe,
  liveDirProbeWith,
  type DirProbe,
} from '../../../daemon/next/infra/Host.ts';
import { removeFolder } from '../../remove-folder.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-host-test-'));
const file = path.join(dir, 'a-file.txt');
fs.writeFileSync(file, 'x');
afterAll(() => {
  removeFolder(dir);
});

/** A probe that records which way was taken. */
const fake = (o: { isDir?: () => Promise<boolean>; child?: { killed?: boolean } | null }) => {
  const calls: string[] = [];
  const probe: DirProbe = {
    isDir: (d) => {
      calls.push(`isDir ${d}`);
      return (o.isDir ?? (() => Promise.resolve(true)))();
    },
    child: (d, done) => {
      calls.push(`child ${d}`);
      done(o.child === undefined ? null : o.child);
    },
  };
  return { calls, state: dirStateWith(probe) };
};

describe('dirState: which way a path goes', () => {
  it.each([
    ['C:\\work', 'isDir'],
    ['C:/work', 'isDir'],
    ['/home/me', 'isDir'],
    ['Z:\\share on a mapped letter', 'isDir'],
    ['relative\\path', 'isDir'],
    ['\\\\host\\share', 'child'],
    ['//host/share', 'child'],
    ['\\\\?\\UNC\\host\\share', 'child'],
    ['\\/host/share', 'child'],
  ])('%s → %s', async (d, way) => {
    const f = fake({});
    expect(await f.state(d)).toBe('ok');
    expect(f.calls).toEqual([`${way} ${d}`]);
  });

  it('what is not a text goes the way of this process, as in legacy (`regexp.test(5)` reads it as a text)', async () => {
    const f = fake({ isDir: () => Promise.reject(new TypeError('The "path" argument must be of type string')) });
    expect(await f.state(5 as unknown as string)).toBe('none');
    expect(f.calls).toEqual(['isDir 5']);
  });
});

describe('dirState: what an outcome means', () => {
  it('in this process: a folder — ok; not a folder — none; nothing there — none', async () => {
    expect(await fake({ isDir: () => Promise.resolve(true) }).state('C:/x')).toBe('ok');
    expect(await fake({ isDir: () => Promise.resolve(false) }).state('C:/x')).toBe('none');
    expect(await fake({ isDir: () => Promise.reject(new Error('ENOENT')) }).state('C:/x')).toBe('none');
  });

  it('in the child process: ended with 0 — ok; ended with another code — none; killed at the limit — slow', async () => {
    expect(await fake({ child: null }).state('//h/s')).toBe('ok');
    expect(await fake({ child: {} }).state('//h/s')).toBe('none');
    expect(await fake({ child: { killed: false } }).state('//h/s')).toBe('none');
    expect(await fake({ child: { killed: true } }).state('//h/s')).toBe('slow');
  });
});

describe('the real ways', () => {
  it('this process: a folder — ok; a file, a path that is not there, what is not a text — none', async () => {
    expect(await dirState(dir)).toBe('ok');
    expect(await dirState(file)).toBe('none');
    expect(await dirState(path.join(dir, 'nowhere'))).toBe('none');
    expect(await dirState(5 as unknown as string)).toBe('none');
    expect(await dirState(['C:\\'] as unknown as string)).toBe('none');
  });

  const child = (d: string): Promise<{ readonly killed?: boolean } | null> =>
    new Promise((resolve) => liveDirProbe.child(d, resolve));

  it('the child process: a folder ends it with 0, a file and a path that is not there — with an error, not killed', async () => {
    expect(await child(dir)).toBeNull();
    const notDir = await child(file);
    expect(notDir).not.toBeNull();
    expect(notDir!.killed).toBe(false);
    const nothing = await child(path.join(dir, 'nowhere'));
    expect(nothing).not.toBeNull();
    expect(nothing!.killed).toBe(false);
  });

  it('the child process is killed at its limit: with a limit of 1 ms even a folder that is there is slow', async () => {
    // The daemon itself waits CWD_WAIT_MS, the limit of legacy.
    expect(liveDirProbe.limitMs).toBe(CWD_WAIT_MS);
    const hasty = liveDirProbeWith(1);
    expect(hasty.limitMs).toBe(1);
    const err = await new Promise<{ readonly killed?: boolean } | null>((resolve) => hasty.child(dir, resolve));
    expect(err).not.toBeNull();
    expect(err!.killed).toBe(true);
    expect(await dirStateWith({ isDir: liveDirProbe.isDir, child: hasty.child })('//' + dir.slice(3))).toBe('slow');
  });

  // 192.0.2.0/24 is TEST-NET-1 (RFC 5737): no host answers there. What the system says and how fast depends on the
  // machine (Windows remembers a host that did not answer), so the only thing held here is the limit.
  it(
    'a network path of a host that does not answer is answered within the limit, and never with ok',
    { timeout: CWD_WAIT_MS + 15000 },
    async () => {
      const t0 = Date.now();
      const st = await dirState('\\\\192.0.2.1\\kermach-test');
      expect(['slow', 'none']).toContain(st);
      expect(Date.now() - t0).toBeLessThan(CWD_WAIT_MS + 5000);
    },
  );
});
