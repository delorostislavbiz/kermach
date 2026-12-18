// The check of the Codex hook (daemon/next/infra/HookFiles.ts `codexHookCheck`, t797) where it reads the disk: the
// stamp of the program and the result saved by the last run. "Codex" here is node with a script that answers
// `initialize` and `hooks/list` (no hooks) and stays alive until the check stops it, as the real app-server does. No
// real codex is started.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../test-names.ts';
import { makeHookFiles } from '../../../daemon/next/infra/HookFiles.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-hookfiles-test-'));
const STARTS = path.join(DIR, 'starts.txt');
process.env.KERMACH_FAKE_CODEX_STARTS = STARTS;

const FAKE = [
  "const fs = require('fs');",
  'const at = Date.now();',
  "fs.appendFileSync(process.env.KERMACH_FAKE_CODEX_STARTS, [process.pid, process.env.KERMACH_FAKE_TEST || '', at].join('\\t') + '\\n');",
  // A stop that reaches the fake is written down, with the time: a left one that has no line was never asked to stop.
  "process.on('SIGTERM', () => {",
  "  fs.appendFileSync(process.env.KERMACH_FAKE_CODEX_STARTS + '.term', process.pid + '\\t' + Date.now() + '\\n');",
  '  process.exit(0);',
  '});',
  "let buf = '';",
  "process.stdin.setEncoding('utf8');",
  "process.stdin.on('data', (d) => {",
  '  buf += d;',
  '  let i;',
  "  while ((i = buf.indexOf('\\n')) >= 0) {",
  '    const m = JSON.parse(buf.slice(0, i));',
  '    buf = buf.slice(i + 1);',
  "    if (m.id === 1) process.stdout.write(JSON.stringify({ id: 1, result: { userAgent: 'kermach/9.9.9 (test)' } }) + '\\n');",
  "    if (m.id === 2) process.stdout.write(JSON.stringify({ id: 2, result: { data: [{ hooks: [] }] } }) + '\\n');",
  '  }',
  '});',
  'setInterval(() => {}, 1000);',
  '',
].join('\n');
const script = path.join(DIR, 'fake-codex.cjs');
fs.writeFileSync(script, FAKE);
// A folder where `node app-server …` finds a script of that name: the program without a first file (`pre` is empty).
const CWD = path.join(DIR, 'cwd');
fs.mkdirSync(CWD);
fs.writeFileSync(path.join(CWD, 'app-server'), FAKE);

const lines = (file: string): string[][] =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => l.split('\t'))
    : [];
const starts = (): number[] => lines(STARTS).map((l) => Number(l[0]));
/** What the system says of a process that is left (Linux: the state and the parent from /proc; elsewhere nothing). */
const procState = (pid: number): string => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return `state ${rest[0]} (Z is a zombie: it exited, nobody has taken its end), parent ${rest[1]}`;
  } catch {
    return 'no /proc entry';
  }
};
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterAll(async () => {
  // Every fake the checks started is stopped by them (the tree, by the number of a process that is alive).
  for (let i = 0; i < 100 && starts().some(alive); i++) await new Promise((r) => setTimeout(r, 100));
  // A left process is named with the check that started it, when, whether a stop reached it, and what the system says of it.
  const stops = new Map(lines(`${STARTS}.term`).map((l) => [Number(l[0]), Number(l[1])]));
  const left = lines(STARTS)
    .filter((l) => alive(Number(l[0])))
    .map((l) => {
      const pid = Number(l[0]);
      const stop = stops.get(pid);
      return (
        `${pid}: started by "${l[1]}", ${Date.now() - Number(l[2])} ms ago; ` +
        (stop === undefined ? 'no stop reached it' : `a stop reached it ${Date.now() - stop} ms ago`) +
        `; ${procState(pid)}`
      );
    });
  expect(left).toEqual([]);
  delete process.env.KERMACH_FAKE_CODEX_STARTS;
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

let n = 0;
const world = (saved?: string, dataDir = path.join(DIR, `data-${++n}`)) => {
  fs.mkdirSync(dataDir, { recursive: true });
  // The fakes it starts carry the name of the check, so a left one can be named.
  process.env.KERMACH_FAKE_TEST = expect.getState().currentTestName ?? '';
  const file = path.join(dataDir, 'codex-hook.json');
  if (saved !== undefined) fs.writeFileSync(file, saved);
  const logs: string[] = [];
  // The stop of the tree of the app-server is watched and still done: the fake must not outlive the check.
  const treeKills: number[] = [];
  const files = makeHookFiles({
    log: (m) => logs.push(m),
    dataDir,
    scripts: DIR,
    killTree: (pid, done) => {
      treeKills.push(pid);
      execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, done);
    },
  });
  return { dataDir, file, logs, files, treeKills };
};
const ARGS = ['-c', 'x=1'];
const NODE = process.execPath;
/** The key of a check, by the formula of the daemon: the flags, the program and the stamp of its first file on disk. */
const keyOf = (pre: string[], stampOf: string): string => {
  const st = fs.statSync(stampOf);
  const stamp = `${stampOf}:${st.size}:${st.mtimeMs};`;
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([ARGS, NODE, pre, stamp]))
    .digest('hex')
    .slice(0, 16);
};
const OFF = { args: [], state: 'off', version: '9.9.9', why: 'наших хуков нет в hooks/list' };

describe('codexHookCheck', { timeout: 60000 }, () => {
  it('no saved result: Codex is asked once; the answer is saved under the key of the program (its first file only)', async () => {
    const w = world();
    const before = starts().length;
    const r = await w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    expect(r).toMatchObject(OFF);
    expect(starts().length).toBe(before + 1);
    expect(w.logs.length).toBe(1);
    expect(w.logs[0]).toContain('хук Codex 9.9.9: не работает (наших хуков нет в hooks/list)');
    const saved = JSON.parse(fs.readFileSync(w.file, 'utf8'));
    expect(saved.check).toMatchObject(OFF);
    // The stamp stops at the first file that is there: the script, not node itself.
    expect(saved.key).toBe(keyOf([script], script));
  });

  it('the result saved by the last run is taken: one log line, Codex is not asked; `again` asks anew', async () => {
    const first = world();
    await first.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    const before = starts().length;
    // The next run of the daemon: the same data folder, nothing in memory.
    const w = world(undefined, first.dataDir);
    const r = await w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    expect(r).toMatchObject(OFF);
    expect(starts().length).toBe(before);
    expect(w.logs).toEqual([`хук Codex: итог прошлой проверки из ${w.file} — off`]);
    const again = await w.files.codexHookCheck(ARGS, NODE, [script], DIR, true);
    expect(again).toMatchObject(OFF);
    expect(starts().length).toBe(before + 1);
    expect(w.logs.length).toBe(2);
  });

  it.each([
    ['not JSON', 'not json at all'],
    ['the JSON value null', 'null'],
    ['of another key', JSON.stringify({ key: 'another', check: { args: [], state: 'ok' } })],
    ['without a check', JSON.stringify({ key: keyOf([script], script) })],
    ['with a check that has no flags', JSON.stringify({ key: keyOf([script], script), check: { state: 'ok' } })],
  ])(
    'the saved result is %s: it is passed by, Codex is asked anew and the new answer is saved',
    async (_name, saved) => {
      const w = world(saved);
      const before = starts().length;
      const r = await w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
      expect(r).toMatchObject(OFF);
      expect(starts().length).toBe(before + 1);
      expect(w.logs.some((l) => l.includes('итог прошлой проверки'))).toBe(false);
      expect(JSON.parse(fs.readFileSync(w.file, 'utf8')).key).toBe(keyOf([script], script));
    },
  );

  it('the saved result is a folder (cannot be read): passed by; the new answer cannot be saved — one line about it', async () => {
    const w = world();
    fs.mkdirSync(w.file);
    const r = await w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    expect(r).toMatchObject(OFF);
    expect(w.logs.length).toBe(2);
    expect(w.logs[1]).toContain(`не записал ${w.file}`);
  });

  it('the program has no first file: nothing is thrown, the stamp is taken from the program itself', async () => {
    const w = world();
    const r = await w.files.codexHookCheck(ARGS, NODE, [], CWD, false);
    expect(r).toMatchObject(OFF);
    expect(JSON.parse(fs.readFileSync(w.file, 'utf8')).key).toBe(keyOf([], NODE));
  });

  it('no file of the program at all (neither is on disk): an empty stamp, the start fails with its reason, nothing saved', async () => {
    const w = world();
    const r = await w.files.codexHookCheck(ARGS, path.join(DIR, 'no-such-codex.exe'), [], DIR, false);
    expect(r.state).toBe('off');
    expect(r.version).toBe('');
    expect(r.why).toContain('не запустился');
    expect(w.logs.length).toBe(1);
    expect(fs.existsSync(w.file)).toBe(false);
  });

  // divergence: D-009 (docs/answers-03-r26.md §5.4): the number of a process that has exited may belong to another process by
  // now; `taskkill /T /F` by it would stop a stranger's tree.
  it.runIf(process.platform === 'win32')(
    'the app-server exited by itself: its tree is not stopped by the number it had',
    async () => {
      const gone = path.join(DIR, 'gone-codex.cjs');
      fs.writeFileSync(
        gone,
        [
          "require('fs').appendFileSync(process.env.KERMACH_FAKE_CODEX_STARTS, process.pid + String.fromCharCode(10));",
          'process.exit(3);',
          '',
        ].join('\n'),
      );
      const w = world();
      const before = starts().length;
      const r = await w.files.codexHookCheck(ARGS, NODE, [gone], DIR, false);
      expect(r.why).toContain('app-server вышел с кодом 3');
      expect(starts().length).toBe(before + 1);
      // The callback of a stop that was started would come within this time.
      await new Promise((r2) => setTimeout(r2, 300));
      expect(w.treeKills).toEqual([]);
    },
  );

  it.runIf(process.platform === 'win32')(
    'the app-server is alive when the answer comes: its tree is stopped, by its number',
    async () => {
      const w = world();
      await w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
      expect(w.treeKills).toEqual([starts().at(-1)]);
    },
  );

  it('the same check is asked once: the second call gets the same promise', async () => {
    const w = world();
    const before = starts().length;
    const a = w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    const b = w.files.codexHookCheck(ARGS, NODE, [script], DIR, false);
    expect(a).toBe(b);
    await a;
    expect(starts().length).toBe(before + 1);
    expect(w.logs.length).toBe(1);
  });
});
