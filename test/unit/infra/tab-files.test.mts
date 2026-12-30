// The real files of a tab (daemon/next/infra/TabFiles.ts) on a temporary folder: the version of Claude from the tail
// of a transcript, the first lines of the Codex journals of today and yesterday, the screen written into a log file.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { liveTabFiles } from '../../../daemon/next/infra/TabFiles.ts';
import { removeFolder } from '../../remove-folder.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-files-unit-'));
afterAll(() => removeFolder(DIR));

const DAY = 86400000;

describe('the tail of a transcript', () => {
  it('is the text of the file; of a long file — its last 64 KB', () => {
    const short = path.join(DIR, 'short.jsonl');
    fs.writeFileSync(short, '{"a":1}\n{"b":2}');
    expect(liveTabFiles().transcriptTail(short)).toBe('{"a":1}\n{"b":2}');
    const long = path.join(DIR, 'long.jsonl');
    fs.writeFileSync(long, 'x'.repeat(100 * 1024) + 'the end');
    const t = liveTabFiles().transcriptTail(long);
    expect(t.length).toBe(64 * 1024);
    expect(t.endsWith('the end')).toBe(true);
  });

  it("is '' for a file that is not .jsonl, a file that is not there, and what is not a path", () => {
    const txt = path.join(DIR, 'talk.txt');
    fs.writeFileSync(txt, 'text');
    expect(liveTabFiles().transcriptTail(txt)).toBe('');
    expect(liveTabFiles().transcriptTail(path.join(DIR, 'nowhere.jsonl'))).toBe('');
    expect(liveTabFiles().transcriptTail(undefined)).toBe('');
    expect(liveTabFiles().transcriptTail(42)).toBe('');
  });
});
// Noon, so that "yesterday" is the same in every time zone of a runner.
const NOW = new Date(2026, 11, 5, 12, 0, 0).getTime();
const files = liveTabFiles({ env: () => ({ CODEX_HOME: path.join(DIR, 'codex') }), now: () => NOW });
const dayDir = (root: string, t: number): string => {
  const d = new Date(t);
  return path.join(
    root,
    'sessions',
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  );
};
/** A journal of Codex; `changed` — the time of its last change. */
const journal = (root: string, day: number, name: string, text: string, changed = NOW): void => {
  const dir = dayDir(root, day);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  fs.utimesSync(file, changed / 1000, changed / 1000);
};
const meta = (id: string, extra: object = {}): string =>
  JSON.stringify({
    type: 'session_meta',
    payload: { id, timestamp: '2026-12-05T10:00:00Z', cwd: 'C:\\work', ...extra },
  });

describe('the version of Claude from a transcript', () => {
  const write = (name: string, text: string): string => {
    const file = path.join(DIR, name);
    fs.writeFileSync(file, text);
    return file;
  };

  it('the last `version` of the file', () => {
    const file = write('a.jsonl', '{"version":"1.0.0"}\n{"type":"user"}\n{"version": "2.3.4-beta"}\n{"type":"x"}\n');
    expect(files.transcriptVersion(file)).toBe('2.3.4-beta');
  });

  it('only the tail of 64 KB is read: a version before it is not seen', () => {
    const file = write('long.jsonl', '{"version":"1.0.0"}\n' + '{"type":"user","text":"' + 'x'.repeat(70000) + '"}\n');
    expect(files.transcriptVersion(file)).toBe('');
    fs.appendFileSync(file, '{"version":"5.6.7"}\n');
    expect(files.transcriptVersion(file)).toBe('5.6.7');
  });

  it('no version, no file, not a .jsonl, not a string: empty', () => {
    expect(files.transcriptVersion(write('none.jsonl', '{"type":"user"}\n'))).toBe('');
    expect(files.transcriptVersion(path.join(DIR, 'absent.jsonl'))).toBe('');
    expect(files.transcriptVersion(write('a.txt', '{"version":"1.0.0"}\n'))).toBe('');
    expect(files.transcriptVersion(undefined as unknown as string)).toBe('');
    expect(files.transcriptVersion('')).toBe('');
  });
});

describe('the journals of Codex', () => {
  const root = path.join(DIR, 'codex');

  it('the first lines of the journals of today and yesterday, changed not before `from`', () => {
    journal(root, NOW, 'rollout-today.jsonl', meta('today') + '\n{"type":"turn"}\n');
    journal(root, NOW - DAY, 'rollout-yesterday.jsonl', meta('yesterday') + '\n');
    journal(root, NOW - 2 * DAY, 'rollout-older.jsonl', meta('two days ago') + '\n');
    journal(root, NOW, 'rollout-stale.jsonl', meta('not changed in the turn') + '\n', NOW - 60000);
    journal(root, NOW, 'rollout-exact.jsonl', meta('changed exactly at from') + '\n', NOW - 5000);
    const ids = files
      .rollouts(NOW - 5000)
      .map((p) => p.id)
      .sort();
    expect(ids).toEqual(['changed exactly at from', 'today', 'yesterday']);
    // The whole payload is given: the rule reads id, timestamp and cwd.
    expect(files.rollouts(NOW - 5000).find((p) => p.id === 'today')).toEqual({
      id: 'today',
      timestamp: '2026-12-05T10:00:00Z',
      cwd: 'C:\\work',
    });
    expect(files.rollouts(0).length).toBe(4);
  });

  it('what is not a journal is passed by: another name, not JSON, another type, no payload', () => {
    const other = path.join(DIR, 'codex-other');
    const f = liveTabFiles({ env: () => ({ CODEX_HOME: other }), now: () => NOW });
    journal(other, NOW, 'notes.jsonl', meta('another name') + '\n');
    journal(other, NOW, 'rollout-a.txt', meta('another extension') + '\n');
    journal(other, NOW, 'rollout-broken.jsonl', 'not json\n');
    journal(other, NOW, 'rollout-type.jsonl', JSON.stringify({ type: 'turn', payload: { id: 'x' } }) + '\n');
    journal(other, NOW, 'rollout-empty.jsonl', JSON.stringify({ type: 'session_meta' }) + '\n');
    journal(other, NOW, 'rollout-good.jsonl', meta('good') + '\n');
    // A journal that cannot be opened: a folder with the name of a journal.
    fs.mkdirSync(path.join(dayDir(other, NOW), 'rollout-folder.jsonl'));
    expect(f.rollouts(0).map((p) => p.id)).toEqual(['good']);
  });

  it('a first line of 20 KB is read whole', () => {
    const big = path.join(DIR, 'codex-big');
    const f = liveTabFiles({ env: () => ({ CODEX_HOME: big }), now: () => NOW });
    journal(big, NOW, 'rollout-big.jsonl', meta('big', { instructions: 'i'.repeat(20000) }) + '\n{"type":"turn"}\n');
    expect(f.rollouts(0).map((p) => p.id)).toEqual(['big']);
  });

  it('no folder of the journals: nothing, no error', () => {
    const f = liveTabFiles({ env: () => ({ CODEX_HOME: path.join(DIR, 'absent') }), now: () => NOW });
    expect(f.rollouts(0)).toEqual([]);
  });

  it('without CODEX_HOME the journals are under .codex of the home folder', () => {
    const home = path.join(DIR, 'home');
    journal(path.join(home, '.codex'), NOW, 'rollout-home.jsonl', meta('home') + '\n');
    const f = liveTabFiles({ env: () => ({}), home: () => home, now: () => NOW });
    expect(f.rollouts(0).map((p) => p.id)).toEqual(['home']);
  });
});

describe('the screen of a tab in its log file', () => {
  it('the lines, each ended; the folders are made; an old file is replaced', () => {
    const file = path.join(DIR, 'logs', 'deep', 'tab.log');
    files.writeScreen(file, ['first line', 'second line']);
    expect(fs.readFileSync(file, 'utf8')).toBe('first line\nsecond line\n');
    files.writeScreen(file, ['only']);
    expect(fs.readFileSync(file, 'utf8')).toBe('only\n');
  });

  it('cannot be written: the error goes to the caller', () => {
    const taken = path.join(DIR, 'taken');
    fs.writeFileSync(taken, 'a file where a folder is needed');
    expect(() => files.writeScreen(path.join(taken, 'tab.log'), ['x'])).toThrow();
  });
});
