// The check command of a card: one at a time on this computer, with its whole tree gone when it ends, and a command that
// could not start is not the fault of the work. On credits the command of a card goes only with the consent of the person.
// The commands are small scripts of node; the agent of a job is one too, no real agent is started.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as fast from './roadmap-check-fast.mts';

const require = createRequire(import.meta.url);
const cp: typeof import('node:child_process') = require('node:child_process');
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const MODULE = path.join(import.meta.dirname, '..', '..', 'plugins', 'roadmap', 'check-run.js');
const WIN = process.platform === 'win32';
const FLAG = 'СТОП-НАГРУЗКА.txt';

/** say: a text and a code. span: when it began and ended; held: it ends when a file is there. tree: a chain of three, the last one lives on, and how the others end. */
const DUMMY = `
const { spawn } = require('child_process'); const fs = require('fs');
const [mode, ...a] = process.argv.slice(2);
if (mode === 'say') { console.log(a[0]); process.exitCode = Number(a[1]); }
if (mode === 'span') { fs.appendFileSync(a[0], 'start ' + a[1] + '\\n'); setTimeout(() => fs.appendFileSync(a[0], 'end ' + a[1] + '\\n'), Number(a[2])); }
if (mode === 'held') {
  fs.appendFileSync(a[0], 'start ' + a[1] + '\\n');
  while (!fs.existsSync(a[2])) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  fs.appendFileSync(a[0], 'end ' + a[1] + '\\n');
}
if (mode === 'tree') {
  const [how, file, left = '2'] = a; const n = Number(left);
  fs.appendFileSync(file, process.pid + '\\n');
  if (n) spawn(process.execPath, [__filename, 'tree', how, file, String(n - 1)], { detached: how !== 'holds', stdio: how === 'holds' ? 'inherit' : 'ignore', windowsHide: true }).unref();
  const all = () => fs.readFileSync(file, 'utf8').trim().split('\\n').length === 3;
  const leaves = how === 'broken' ? n === 1 : how !== 'chain' && n > 0;
  setInterval(() => { if (leaves && all()) process.exit(0); }, 20);
  setTimeout(() => process.exit(9), 60000);
}
`;
/**
 * The runner in a process of its own, as a job on credits is. With a third word it takes the name of the place the program gives, and only the
 * address gets the word at its end: the tests do not stand in the queue of this computer. It is no part of a check that runs these tests.
 */
const RUNNER = `
const own = process.argv[4];
if (own) {
  delete process.env.KERMACH_CHECK_TURN;
  const net = require('net'); const { listen } = net.Server.prototype; const { connect } = net;
  net.Server.prototype.listen = function (at, ...a) { return listen.call(this, at + own, ...a); };
  net.connect = (at, ...a) => connect(at + own, ...a);
}
require(process.argv[2]).run(JSON.parse(process.argv[3])).then((r) => { console.log(JSON.stringify(r)); });
`;
/** The agent of a job: says what it was given, does what the test has written for it. */
const AGENT = `
const fs = require('fs'); const path = require('path');
const job = JSON.parse(fs.readFileSync(process.argv[process.argv.indexOf('--job') + 1], 'utf8'));
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'plan.json'), 'utf8'));
fs.appendFileSync(path.join(__dirname, 'jobs.jsonl'), JSON.stringify(job) + '\\n');
for (const [f, text] of Object.entries(plan.files)) fs.writeFileSync(f, text);
fs.writeFileSync(job.out, JSON.stringify({ ok: true, subtype: 'success', cost: 0.01, denied: plan.denied, text: 'done' }));
`;

/** The processes the tests and the program under them have started; all of them must have ended. By the number they cannot be told: Windows gives it to others. */
const started: import('node:child_process').ChildProcess[] = [];
const dirs: string[] = [];
const stops: (() => void)[] = [];
/** Where the stand-in of the agent lies now. */
let agentDir = '';
let dir = '';
let turn = '';

/** What the test does with the helper of Windows as it starts. */
let onHelper: ((h: any) => void) | null = null;
const isHelper = (c: import('node:child_process').ChildProcess) =>
  /(powershell|[\\/]helper-\w+)\.exe$/i.test(c.spawnfile);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Removes the folders of the tests; the ones that are still held stay in the list. */
const sweep = () => {
  for (const d of dirs.splice(0)) {
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      dirs.push(d);
    }
  }
  return dirs;
};
const gone = (list: number[]) => expect.poll(() => list.filter(alive), { timeout: 5000 }).toEqual([]);
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);

let slowAgain = () => {};
beforeAll(() => {
  slowAgain = fast.quicken();
  const spawn = cp.spawn as (...a: any[]) => any;
  vi.spyOn(cp, 'spawn').mockImplementation(((file: string, args: string[], o: object) => {
    const agent = Array.isArray(args) && String(args[0]).endsWith('credits-tab.js');
    const c = agent ? spawn(file, [path.join(agentDir, 'agent.cjs'), ...args.slice(1)], o) : spawn(file, args, o);
    if (c.pid) started.push(c);
    if (c.pid && isHelper(c) && onHelper) onHelper(c);
    return c;
  }) as any);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});
beforeEach(() => {
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-')));
  dirs.push(dir);
  fast.trust(dir);
  // A place of its own: the tests do not stand in the queue of this computer.
  turn = `kermach-check-test-${path.basename(dir)}`;
  fs.writeFileSync(path.join(dir, 'dummy.cjs'), DUMMY);
  fs.writeFileSync(path.join(dir, 'runner.cjs'), RUNNER);
});
afterEach(async () => {
  onHelper = null;
  fast.powershell(false);
  for (const s of stops.splice(0)) s();
  const left = () => started.filter((c) => c.exitCode === null && c.signalCode === null).map((c) => c.spawnfile);
  try {
    await expect.poll(left, { timeout: 5000 }).toEqual([]);
  } finally {
    // A test that has failed leaves no process and no folder behind either.
    for (const c of started.splice(0)) c.kill();
    sweep();
  }
});
// What such a test has left without a parent ends by itself in a minute, and holds its folder until then.
afterAll(async () => {
  vi.restoreAllMocks();
  slowAgain();
  for (const end = Date.now() + 70000; sweep().length && Date.now() < end;)
    await new Promise((ok) => setTimeout(ok, 500));
  expect(dirs).toEqual([]);
}, 80000);

const check = (cmd: string, o: Record<string, unknown> = {}): Promise<any> =>
  require(MODULE).run({ cmd, cwd: dir, turn, ...o });
/** The same in another process. own: the place has the name the program gives it. */
const other = (cmd: string, o: Record<string, unknown> = {}, own = false) => {
  const c = cp.spawn(
    process.execPath,
    [
      path.join(dir, 'runner.cjs'),
      MODULE,
      JSON.stringify({ cmd, cwd: dir, ...(own ? {} : { turn }), ...o }),
      ...(own ? [`-${path.basename(dir)}`] : []),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, env: { ...process.env, ...fast.helperEnv() } },
  );
  let out = '';
  c.stdout!.on('data', (d) => (out += d));
  return { pid: c.pid!, end: new Promise<any>((res) => c.on('close', () => res(out ? JSON.parse(out) : null))) };
};

/** A wait of a minute or more is over as soon as this is so; the answer is the list of such waits. */
const longWaitsEnd = (when: () => boolean, onWait?: () => void) => {
  const real = globalThis.setTimeout;
  const long: number[] = [];
  const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms = 0, ...a: any[]) => {
    if (ms < 60000) return real(fn, ms, ...a);
    long.push(ms);
    onWait?.();
    const t = setInterval(() => {
      if (!when()) return;
      clearInterval(t);
      fn();
    }, 20);
    return t;
  }) as any);
  stops.push(() => spy.mockRestore());
  return long;
};
/** All three processes of the tree have started. */
const treeStands = (at = dir) => lines(path.join(at, 'pids.txt')).length === 3;
/** Lets the command "held" go. */
const letGo = () => fs.writeFileSync(path.join(dir, 'go'), '');

describe('the outcome of a check', { timeout: 30000 }, () => {
  it.each([
    ['passed', 'node dummy.cjs say fine 0', { st: 'passed', code: 0 }],
    ['failed with its code', 'node dummy.cjs say red 3', { st: 'failed', code: 3 }],
    ['failed: the script of the check is not there', 'node none.cjs', { st: 'failed' }],
    ['failed: a check that ends with the code of a missing program', 'node dummy.cjs say red 127', { st: 'failed' }],
    ['failed: a check that ends with that code of Windows', 'node dummy.cjs say red 9009', { st: 'failed' }],
  ])('%s', async (_name, cmd, want) => {
    expect(await check(cmd)).toMatchObject(want);
  });

  it('has the end of the output', async () => {
    expect((await check('node dummy.cjs say "the last words" 1')).out).toContain('the last words');
  });

  it('can be read, also where the system speaks in an encoding of its own', async () => {
    const gone = 'kermach-no-such-program a';
    const alone = (await check(gone)).out;
    // Beside it a program that speaks UTF-8.
    const both = (await check(`node dummy.cjs say "сумма ✔" 0 ${WIN ? '&' : ';'} ${gone}`)).out;
    expect(alone).toContain('kermach-no-such-program');
    expect(both).toContain('сумма ✔');
    expect(both).toContain(alone.trim());
    expect(both).not.toContain('\ufffd');
  });

  it.each([
    ['the program', 'kermach-no-such-program a'],
    ['the program, by a path', './tools/none a'],
    ['the program a script of the project calls', 'npm test'],
    ['the script of the package', 'npm run none'],
    ['the script of the package, and npm says nothing', 'npm run none --silent'],
    ['the script of the package, and npm says nothing from the start', 'npm run -s none'],
    ['the script of the package, and the script has a key like one of npm', 'npm run none --silent -- -w app'],
    ['the script of the package, for pnpm', 'pnpm run none'],
    ['the script in all packages, for pnpm', 'pnpm -r run none'],
    ['the program a script calls, for pnpm', 'pnpm test'],
    ['the folder of the program', '"./tools/none" a'],
  ])('is "not started" when there is no such thing: %s', async (_name, cmd) => {
    const scripts = { test: 'kermach-no-such-program run' };
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', scripts }));
    const r = await check(cmd);
    expect([r.st, r.why]).toEqual(['notStarted', 'program']);
  });

  // Other package managers may not be on this computer: this is what they print.
  it.each([
    [
      'yarn, a script',
      'error Command "none" not found.\ninfo Visit https://yarnpkg.com/en/docs/cli/run for documentation.',
    ],
    [
      'npx that may not install',
      'npm error npx canceled due to missing packages and no YES option: ["vitest@5.1.2"]\nnpm error A complete log of this run can be found in: npm-debug.log',
    ],
    [
      'pnpm 11, a script in all packages',
      '[ERR_PNPM_RECURSIVE_RUN_NO_SCRIPT] None of the packages has a "none" script',
    ],
    ['bun, a script', 'error: Script not found "none"'],
    ['bun, a program', '$ none a\nbun: command not found: none\nerror: script "test" exited with code 1'],
  ])('is "not started" when a package manager says so: %s', async (_name, said) => {
    fs.writeFileSync(path.join(dir, 'said.cjs'), `console.log(${JSON.stringify(said)}); process.exitCode = 1;`);
    expect(await check('node said.cjs')).toMatchObject({ st: 'notStarted', why: 'program' });
  });

  it.each([['npm test'], ['pnpm test'], ['npm run quiet --silent']])(
    'is "failed" when the script of the package is red: %s',
    async (cmd) => {
      const scripts = { test: 'node dummy.cjs say red 3', quiet: 'node -e "process.exit(3)"' };
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'shop', version: '1.0.0', scripts }));
      expect(await check(cmd)).toMatchObject({ st: 'failed', code: 3 });
    },
  );

  it.each([
    ['npm run lint -w app --silent'],
    ['npm run lint --workspace=app --silent'],
    ['npm run lint --workspaces --silent'],
    ['npm run lint --prefix app --silent'],
  ])('is "failed" when the script of a package inside is red without a word: %s', async (cmd) => {
    const pack = (at: string, more: object) => {
      fs.mkdirSync(at, { recursive: true });
      fs.writeFileSync(path.join(at, 'package.json'), JSON.stringify({ version: '1.0.0', ...more }));
    };
    pack(dir, { name: 'shop', workspaces: ['app'] });
    pack(path.join(dir, 'app'), { name: 'app', scripts: { lint: 'node -e "process.exit(3)"' } });
    expect(await check(cmd)).toMatchObject({ st: 'failed', code: 3 });
  });

  it.runIf(WIN).each([
    ['with a variable in it', '%SystemRoot%\\System32\\cmd.exe /c exit 3', 3],
    [
      'with a variable in it, and the program says one line',
      '"%SystemRoot%\\System32\\cmd.exe" /c "echo red& exit 1"',
      1,
    ],
    ['with its first key right after it', 'cmd/c "echo red& exit 1"', 1],
    ['with a sign the runner does not read', '%SystemRoot%\\System32\\cm^d.exe /c "echo red& exit 3"', 3],
    ['with that sign, and the program says one line', '%SystemRoot%\\System32\\cm^d.exe /c "echo red& exit 1"', 1],
    ['with a variable only cmd knows', '"%CD%\\red.cmd"', 1],
    ['another one is not there, and the check goes on', '.\\none\\x a & node dummy.cjs say red 3', 3],
    ['in brackets', '(%SystemRoot%\\System32\\cmd.exe /c "echo red& exit 1")', 1],
  ])('is "failed" when the program is there, however its path is written: %s', async (_name, cmd, code) => {
    fs.writeFileSync(path.join(dir, 'red.cmd'), '@echo red\r\n@exit /b 1\r\n');
    expect(await check(cmd)).toMatchObject({ st: 'failed', code });
  });

  it.runIf(WIN)('is "not started" when there is no such folder after a variable', async () => {
    expect(await check('%SystemRoot%\\none\\x.exe a')).toMatchObject({ st: 'notStarted', why: 'program' });
  });

  it('gives the command nothing of its own but the name of the place', async () => {
    const r = await check(`node -p "Object.keys(process.env).filter((k) => k.startsWith('KERMACH_CHECK')).join()"`);
    expect(r.out.trim()).toBe('KERMACH_CHECK_TURN');
  });

  it('is "failed" when a check speaks of a missing program and goes on', async () => {
    const said = (await check('kermach-no-such-program a')).out;
    expect(said).toContain('kermach-no-such-program');
    fs.writeFileSync(
      path.join(dir, 'loud.cjs'),
      `console.log(${JSON.stringify(said)}); console.log('Command "x" not found'); console.log('1 of 5 tests failed'); process.exitCode = 1;`,
    );
    expect(await check('node loud.cjs')).toMatchObject({ st: 'failed', code: 1 });
  });

  it('is "not started" without the folder', async () => {
    expect(await check('node -v', { cwd: path.join(dir, 'none') })).toMatchObject({ st: 'notStarted' });
  });

  it('gives the command no input to wait for', async () => {
    expect(await check(`node -e "require('fs').readFileSync(0)"`)).toMatchObject({ st: 'passed' });
  });
});

describe('the bytes of a check as text', () => {
  const text = () => require('../../plugins/roadmap/check-text.js');

  it.each([
    ['Russian and Ukrainian', 866, [0x8d, 0xa5, 0xe2, 0x20, 0xf5], 'Нет ї'],
    ['German', 850, [0x66, 0x81, 0x72, 0x20, 0x99, 0xe1], 'für Öß'],
    ['English', 437, [0x66, 0x81, 0x72, 0x20, 0x99, 0xe1], 'für Öß'],
  ])('reads the encoding of the console: %s', (_lang, page, bytes, want) => {
    expect(text().decode(Buffer.from(bytes), page)).toBe(want);
  });

  it('tells it from UTF-8 line by line', () => {
    const utf = Buffer.from('сумма ✔\n');
    const old = Buffer.from([0x8d, 0xa5, 0xe2, 0x0d, 0x0a]);
    expect(text().decode(Buffer.concat([utf, old, utf]), 866)).toBe('сумма ✔\nНет\r\nсумма ✔\n');
    // A page the program does not know: the rest is still read.
    expect(text().decode(Buffer.concat([utf, old, utf]), 0)).toMatch(/^сумма ✔\n.*\r\nсумма ✔\n$/);
  });

  it('keeps a letter that comes in two pieces, with the other stream between them', async () => {
    const c = text().collect(1000);
    const bytes = Buffer.from('я✔');
    c.add('out', bytes.subarray(0, 3));
    c.add('err', Buffer.from('ж'));
    c.add('out', bytes.subarray(3));
    expect(await c.text(async () => 866)).toBe('яж✔');
  });

  it('keeps the end when there is too much, and no half of a letter', async () => {
    const c = text().collect(10);
    for (let i = 0; i < 100; i++) c.add('out', Buffer.from('ж✔'));
    c.add('out', Buffer.from('the end'));
    expect(await c.text(async () => 866)).toBe('✔ж✔the end'.slice(-10));
  });
});

describe('the tree of a check', { timeout: 40000 }, () => {
  it.each([
    ['a chain of processes', 'chain'],
    ['a process whose parent has left', 'broken'],
  ])('is gone when the time is out: %s', async (_name, how) => {
    // With the helper as the program starts it.
    fast.powershell(true);
    const long = longWaitsEnd(treeStands);
    const r = await check(`node dummy.cjs tree ${how} pids.txt`, { ms: 90000 });
    expect([r.st, long]).toEqual(['timeout', [90000]]);
    const tree = lines(path.join(dir, 'pids.txt')).map(Number);
    expect(tree).toHaveLength(3);
    await gone(tree);
  });

  it.each([
    ['left behind', 'left'],
    ['left behind with the output in its hands', 'holds'],
  ])('is gone when the command has ended: %s', async (_name, how) => {
    fast.powershell(true);
    const r = await check(`node dummy.cjs tree ${how} pids.txt`, { ms: 20000 });
    expect(r).toMatchObject({ st: 'passed', code: 0 });
    const tree = lines(path.join(dir, 'pids.txt')).map(Number);
    expect(tree).toHaveLength(3);
    await gone(tree);
  });

  it('is gone after ten minutes when no other time is given', async () => {
    const long = longWaitsEnd(treeStands);
    const r = await check('node dummy.cjs tree chain pids.txt');
    expect([r.st, long]).toEqual(['timeout', [600000]]);
    const tree = lines(path.join(dir, 'pids.txt')).map(Number);
    expect(tree).toHaveLength(3);
    await gone(tree);
  });

  // Nothing but the helper finds a process whose parent has left, so without it the command does not begin.
  it.runIf(WIN).each([
    ['a chain of processes', 'chain'],
    ['a process whose parent has left', 'broken'],
    ['one that outlives the command', 'left'],
    ['one that outlives the command with the output in its hands', 'holds'],
  ])('leaves nothing without the helper of Windows: %s', async (_name, how) => {
    const r = await check(`node dummy.cjs tree ${how} pids.txt`, { ms: 5000, helper: path.join(dir, 'none.exe') });
    const tree = lines(path.join(dir, 'pids.txt')).map(Number);
    await gone(tree);
    expect(r).toMatchObject({ st: 'notStarted', why: 'helper' });
    expect(tree).toEqual([]);
  });

  it('is gone when the check is called off', async () => {
    const stop = new AbortController();
    const p = check('node dummy.cjs tree chain pids.txt', { signal: stop.signal });
    await expect.poll(() => lines(path.join(dir, 'pids.txt')), { timeout: 10000 }).toHaveLength(3);
    stop.abort();
    expect(await p).toMatchObject({ st: 'notStarted', why: 'stopped' });
    await gone(lines(path.join(dir, 'pids.txt')).map(Number));
  });
});

// When the helper goes, Windows ends the command with the code 0: the code alone says "passed".
describe.runIf(WIN)('a check that has lost its helper', { timeout: 40000 }, () => {
  /** Ends the helper when the check has begun. */
  const loseHelper = async (at = dir) => {
    await expect.poll(() => lines(path.join(at, 'spans.txt')), { timeout: 15000 }).toEqual(['start a']);
    const all = started.filter(isHelper);
    expect(all).toHaveLength(1);
    all[0]!.kill();
  };

  it.each([
    ['at once', 0],
    ['later than the end of the command', 500],
  ])('is not "passed" when the end of the helper is heard %s', async (_name, late) => {
    fast.powershell(true);
    onHelper = (h) => {
      const { onexit } = h._handle;
      if (late) h._handle.onexit = (...a: unknown[]) => setTimeout(() => onexit(...a), late);
    };
    const r = check('node dummy.cjs span spans.txt a 8000');
    await loseHelper();
    expect(await r).toMatchObject({ st: 'notStarted', why: 'lost' });
    expect(lines(path.join(dir, 'spans.txt'))).toEqual(['start a']);
  });

  it('is not held against the work on credits, and is not "passed" there', async () => {
    const b = board({ t1: { run: 'node dummy.cjs span spans.txt a 8000' } });
    for (const at of [b.project, b.copy]) fs.writeFileSync(path.join(at, 'dummy.cjs'), DUMMY);
    await b.allow('t1');
    const run = b.run(await b.send('t1'));
    await loseHelper(b.copy);
    const r = await run;
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не проверено: проверка оборвалась.*node dummy\.cjs span/);
  });

  /** The helper has the command, but its word does not come: so many times. */
  const dumb = (times: number) => {
    let n = 0;
    onHelper = (h) => {
      if (++n > times) return;
      const { on } = h.stdout;
      h.stdout.on = (name: string, fn: (d: string) => void) =>
        on.call(h.stdout, name, name === 'data' ? () => fn('another word\n') : fn);
    };
    fs.writeFileSync(
      path.join(dir, 'ran.cjs'),
      `require('fs').appendFileSync('ran.txt', 'run' + require('os').EOL); process.exitCode = 5;`,
    );
  };
  const ran = () => lines(path.join(dir, 'ran.txt')).map((l) => l.trim());

  it('is made with another one when the word of the first has not come, and only once', async () => {
    dumb(1);
    expect(await check('node ran.cjs')).toMatchObject({ st: 'failed', code: 5 });
    expect(ran()).toEqual(['run']);
    expect(started.filter(isHelper)).toHaveLength(2);
  });

  it('called off while a helper is waited for: no other one is started', async () => {
    dumb(9);
    const stop = new AbortController();
    const slow = onHelper;
    onHelper = (h) => {
      slow?.(h);
      stop.abort();
    };
    expect(await check('node ran.cjs', { signal: stop.signal })).toMatchObject({ st: 'notStarted', why: 'stopped' });
    expect(started.filter(isHelper)).toHaveLength(1);
    expect(ran()).toEqual([]);
  });

  it('is not made at all when no helper answers', async () => {
    dumb(9);
    expect(await check('node ran.cjs')).toMatchObject({ st: 'notStarted', why: 'helper' });
    expect(ran()).toEqual([]);
  });

  it('is not held against the work on credits when no helper has started', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    await b.allow('t1');
    const job = await b.send('t1');
    const checkRun = require(MODULE);
    const { run } = checkRun;
    const spy = vi
      .spyOn(checkRun, 'run')
      .mockImplementation(((o: object) => run({ ...o, helper: path.join(dir, 'none.exe') })) as any);
    stops.push(() => spy.mockRestore());
    const r = await b.run(job);
    expect(b.ran()).toEqual([]);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не проверено: команда проверки не запустилась — не ответил PowerShell/);
    expect((await b.state('t1')).result).toMatchObject({ st: 'start', why: 'helper' });
  });
});

describe('the queue of checks', { timeout: 40000 }, () => {
  /** Nothing begins before the one before it has ended. */
  const apart = (n: number) => {
    const all = lines(path.join(dir, 'spans.txt'));
    expect(all).toHaveLength(n * 2);
    for (let i = 0; i < all.length; i += 2) expect(all[i + 1]).toBe(all[i]!.replace('start', 'end'));
    return all.filter((l) => l.startsWith('start')).map((l) => l.slice(6));
  };

  it('is one for all processes of this computer', async () => {
    const all = ['a', 'b', 'c'].map((n) => other(`node dummy.cjs span spans.txt ${n} 300`));
    for (const o of all) expect(await o.end).toMatchObject({ st: 'passed' });
    apart(3);
  });

  it('is the same one for all processes when nobody names it', async () => {
    fast.powershell(true);
    const all = ['a', 'b', 'c'].map((n) => other(`node dummy.cjs span spans.txt ${n} 300`, {}, true));
    for (const o of all) expect(await o.end).toMatchObject({ st: 'passed' });
    apart(3);
  });

  it('has the name the environment gives, so that files of tests do not wait for each other', async () => {
    const a = check('node dummy.cjs span spans.txt a 300');
    vi.stubEnv('KERMACH_CHECK_QUEUE', turn);
    try {
      const waits: string[] = [];
      const b = check('node dummy.cjs span spans.txt b 100', { turn: undefined, onWait: (w: string) => waits.push(w) });
      expect([(await a).st, (await b).st, waits]).toEqual(['passed', 'passed', ['turn']]);
      apart(2);
    } finally {
      vi.stubEnv('KERMACH_CHECK_QUEUE', undefined);
    }
  });

  it('keeps the order inside a process', async () => {
    await Promise.all(['a', 'b', 'c'].map((n) => check(`node dummy.cjs span spans.txt ${n} 100`)));
    expect(apart(3)).toEqual(['a', 'b', 'c']);
  });

  it('counts the time of a check from its own start', async () => {
    /** What had been written when each limit began to run. */
    const seen: string[][] = [];
    const long = longWaitsEnd(
      () => false,
      () => seen.push(lines(path.join(dir, 'spans.txt'))),
    );
    const r = await Promise.all([
      check('node dummy.cjs span spans.txt a 300', { ms: 80000 }),
      check('node dummy.cjs span spans.txt b 100', { ms: 90000 }),
    ]);
    expect(r.map((x) => x.st)).toEqual(['passed', 'passed']);
    expect(long).toEqual([80000, 90000]);
    expect(seen[1]).toEqual(['start a', 'end a']);
  });

  it('goes on when the process with the check has been ended, and its tree is gone', async () => {
    const a = other('node dummy.cjs tree chain pids.txt');
    await expect.poll(() => lines(path.join(dir, 'pids.txt')), { timeout: 10000 }).toHaveLength(3);
    const waits: string[] = [];
    const b = check('node dummy.cjs say fine 0', { onWait: (w: string) => waits.push(w) });
    await expect.poll(() => waits, { timeout: 5000 }).toEqual(['turn']);
    process.kill(a.pid);
    expect(await b).toMatchObject({ st: 'passed' });
    await gone(lines(path.join(dir, 'pids.txt')).map(Number));
  });

  it('does not make a check wait for the check that has started it', async () => {
    const inner = JSON.stringify({ cmd: 'node dummy.cjs say inside 0', cwd: dir, turn });
    fs.writeFileSync(
      path.join(dir, 'outer.cjs'),
      `require(${JSON.stringify(MODULE)}).run(${inner}).then((r) => { console.log(r.out); process.exitCode = r.code; });`,
    );
    const r = await check('node outer.cjs', { ms: 15000 });
    expect([r.st, r.out.trim()]).toEqual(['passed', 'inside']);
  });

  it('asks right before the start whether the command may still go', async () => {
    let may = '';
    const a = check('node dummy.cjs span spans.txt a 200');
    const b = check('node dummy.cjs span spans.txt b 100', { may: () => may });
    may = 'the consent is taken back';
    expect(await a).toMatchObject({ st: 'passed' });
    expect(await b).toMatchObject({ st: 'notStarted', why: 'refused', what: may });
    expect(apart(1)).toEqual(['a']);
  });

  it('lets a heavy check wait for the load flag, and a light one pass it', async () => {
    const flag = path.join(dir, FLAG);
    fs.writeFileSync(flag, '');
    const waits: string[] = [];
    const o = { flag, pollMs: 50 };
    const heavy = check('node dummy.cjs span spans.txt heavy 100', {
      ...o,
      heavy: true,
      onWait: (w: string) => waits.push(w),
    });
    expect(await check('node dummy.cjs span spans.txt light 100', o)).toMatchObject({ st: 'passed' });
    expect([apart(1), waits]).toEqual([['light'], ['load']]);
    fs.rmSync(flag);
    expect(await heavy).toMatchObject({ st: 'passed' });
    expect(apart(2)).toEqual(['light', 'heavy']);
  });

  it('looks at the load flag again when a heavy check has got its place, and gives the place back', async () => {
    const flag = path.join(dir, FLAG);
    const o = { flag, pollMs: 50 };
    const first = check('node dummy.cjs held spans.txt a go');
    const heavy = check('node dummy.cjs span spans.txt heavy 100', { ...o, heavy: true });
    const light = check('node dummy.cjs span spans.txt light 100', o);
    await expect.poll(() => lines(path.join(dir, 'spans.txt')), { timeout: 10000 }).toEqual(['start a']);
    fs.writeFileSync(flag, '');
    letGo();
    await Promise.all([first, light]);
    fs.rmSync(flag);
    await heavy;
    expect(apart(3)).toEqual(['a', 'light', 'heavy']);
  });
});

const cardFile = (id: string, o: Card) =>
  `---\nid: ${id}\nphase: f1\nstatus: в очереди\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: 2026-12-01 09:00\n${o.run ? `check_run: ${o.run}\n` : ''}${o.heavy ? 'check_heavy: да\n' : ''}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: ${o.words ? `\`${o.words}\`` : 'in words'}.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
type Card = { run?: string; words?: string; heavy?: boolean };

/** The board of a project and its first job on credits, c1, which has its copy of the project already, as after a run here. */
function board(cards: Record<string, Card>) {
  const project = path.join(dir, 'shop');
  const copy = path.join(dir, 'copy');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data');
  const mine = path.join(data, 'plugins-data', 'roadmap');
  for (const d of [mine, path.join(project, 'test')]) fs.mkdirSync(d, { recursive: true });
  for (const [n, code] of Object.entries({ ok: 0, red: 3 }))
    fs.writeFileSync(
      path.join(project, 'test', `${n}.cjs`),
      `require('fs').writeFileSync('ran-${n}', ''); console.log('the end of ${n}'); process.exitCode = ${code};`,
    );
  const branch = 'kermach/credits-c1';
  fast.gitCommitted(project, branch);
  cp.execFileSync('git', ['worktree', 'add', '-q', copy, branch], { cwd: project, stdio: 'ignore', windowsHide: true });
  for (const d of [project, copy]) fast.trust(d, data);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, 'f1.md'),
    '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase of the test.\nПризнаки готовности:\n- [ ] one\n',
  );
  const file = (id: string) => path.join(root, `${id}.md`);
  for (const [id, o] of Object.entries(cards)) fs.writeFileSync(file(id), cardFile(id, o));
  agentDir = path.join(dir, 'agent');
  fs.mkdirSync(agentDir);
  fs.writeFileSync(path.join(agentDir, 'agent.cjs'), AGENT);
  const agent = (files: Record<string, string> = {}, denied: object[] = []) =>
    fs.writeFileSync(path.join(agentDir, 'plan.json'), JSON.stringify({ files, denied }));
  agent();
  let bag: any = {};
  const api = require('../../plugins/roadmap/main.js')({
    id: 'roadmap',
    project: { id: 'p1', name: 'shop', path: project },
    dataDir: mine,
    log: () => {},
    settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
    send: () => true,
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ ok: true }),
    terminals: async () => ({ tabs: [], waiting: [] }),
    onState: () => () => {},
    openTab: async () => ({ error: 'no tab' }),
    showTab: async () => ({ ok: true }),
    notify: () => {},
  });
  stops.push(() => api.stop('test'));
  /** The job has run here before, in this copy. */
  const placed = (job: string) => {
    credits.patchHead(path.join(project, credits.DIR, `${job}.md`), { copy, branch });
    expect(origin.ran(project, data, job, { copy })).toBe('');
    return job;
  };
  const b = {
    copy,
    project,
    file,
    agent,
    state: (id: string) => api.handle('checkState', id),
    allow: async (id: string, pattern?: string) => {
      const s = await b.state(id);
      expect(s.st).toBe('new');
      const r = await api.handle('checkAllow', id, { line: s.line, pattern: pattern ?? s.pattern });
      expect(r.st).toBe('ok');
    },
    forget: (id: string) => api.handle('checkForget', id),
    send: async (id: string) => {
      const r = await api.handle('creditsSend', id);
      expect(r.error).toBeUndefined();
      return placed(String(r.id));
    },
    placed,
    run: (job: string, o: object = {}) => credits.run(project, job, { dataDir: data, turn, ...o }),
    /** What the agents were given. */
    agents: () => lines(path.join(agentDir, 'jobs.jsonl')).map((l) => JSON.parse(l)),
    ran: () => ['ok', 'red'].filter((n) => fs.existsSync(path.join(copy, `ran-${n}`))),
    head: (job: string) => credits.get(project, job).head,
    log: (job: string) => fs.readFileSync(path.join(project, credits.DIR, `${job}.log`), 'utf8'),
  };
  return b;
}

type Board = ReturnType<typeof board>;

describe('the check of a card on credits', { timeout: 40000 }, () => {
  const BOTH: [string, (line: string) => Card][] = [
    ['check_run', (run) => ({ run })],
    ['the words of the card', (words) => ({ words })],
  ];

  describe.each(BOTH)('with the command from %s', (_name, card) => {
    it('does not go without the consent of the person, and no money is spent on the agent', async () => {
      const b = board({ t1: card('node test/ok.cjs') });
      const job = await b.send('t1');
      const r = await b.run(job);
      expect([b.ran(), b.agents()]).toEqual([[], []]);
      expect(r).toMatchObject({ status: 'не прошло', need: [] });
      expect(r.result).toMatch(/^не проверено: команда проверки не утверждена.*node test\/ok\.cjs.*t1/);
      expect(b.head(job)).toMatchObject({ status: 'не прошло', result: r.result, pid: '' });
    });

    it('goes in the copy with the consent, and the agent may run it too', async () => {
      fast.powershell(true);
      const b = board({ t1: card('node test/ok.cjs') });
      const job = await b.send('t1');
      await b.allow('t1');
      const r = await b.run(job);
      expect(r).toMatchObject({ status: 'прошло', result: 'прошло: проверка прошла (node test/ok.cjs)' });
      expect(b.ran()).toEqual(['ok']);
      expect(b.agents()).toMatchObject([{ allow: ['node test/ok.cjs', 'kermach credits done'] }]);
      expect(b.agents()[0].prompt).toContain('node test/ok.cjs');
      expect(await b.state('t1')).toMatchObject({ st: 'ok', line: 'node test/ok.cjs' });
    });

    it('does not go when the consent is taken back while the agent works', async () => {
      const b = board({ t1: card('node test/ok.cjs') });
      const job = await b.send('t1');
      await b.allow('t1');
      const run = b.run(job);
      await b.forget('t1');
      expect((await run).result).toMatch(/^не проверено: команда проверки не утверждена/);
      expect(b.ran()).toEqual([]);
    });

    it('says that the work is red', async () => {
      const b = board({ t1: card('node test/red.cjs') });
      const job = await b.send('t1');
      await b.allow('t1');
      const r = await b.run(job);
      expect(r).toMatchObject({
        status: 'не прошло',
        result: 'не прошло: проверка не прошла, код 3 — the end of red',
      });
      // The card shows it: the command, how it went and the end of its output.
      const { line, result } = await b.state('t1');
      expect([line, result]).toMatchObject(['node test/red.cjs', { st: 'failed', code: 3, out: 'the end of red' }]);
    });
  });

  it('leaves a red answer for the window, with the job and the copy it is about', async () => {
    const b = board({ t1: { run: 'node test/red.cjs' } });
    const job = await b.send('t1');
    await b.allow('t1');
    const rule = require('../../plugins/roadmap/check-close.js');
    const shown = () => rule.shownOf(path.join(dir, 'data', 'plugins-data', 'roadmap'), b.project, 't1');
    await b.run(job);
    expect(shown()).toMatchObject({ st: 'failed', code: 3, out: 'the end of red', job, root: b.copy });
    // The next start stops before its check: the old answer is not the reason any more.
    await b.forget('t1');
    expect((await b.run(job)).result).toMatch(/^не проверено/);
    expect(shown().job).toBeUndefined();
  });

  it('"when" of a check is the start of the command', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    const job = await b.send('t1');
    await b.allow('t1');
    const go = path.join(b.copy, 'go');
    fs.writeFileSync(
      path.join(b.copy, 'test', 'ok.cjs'),
      `const fs = require('fs'); fs.writeFileSync('ran-ok', ''); while (!fs.existsSync('go')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);`,
    );
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 10, 0) });
    stops.push(() => vi.useRealTimers());
    const end = b.run(job);
    await vi.waitUntil(() => b.ran().length, { timeout: 20000 });
    vi.setSystemTime(new Date(2026, 11, 26, 10, 7));
    fs.writeFileSync(go, '');
    expect((await end).status).toBe('прошло');
    expect((await b.state('t1')).result.at).toBe('2026-12-26 10:00');
  });

  it('leaves the result for the window, about the files of the copy', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    const job = await b.send('t1');
    await b.allow('t1');
    expect((await b.run(job)).status).toBe('прошло');
    const rule = require('../../plugins/roadmap/check-close.js');
    const { last } = rule.read(path.join(dir, 'data', 'plugins-data', 'roadmap'), b.project).cards.t1;
    expect(last).toMatchObject({ st: 'passed', line: 'node test/ok.cjs', print: await rule.printOf(b.copy) });
  });

  it('does not go when the line has been changed since the card was sent', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    await b.allow('t1', 'node {files}');
    const job = await b.send('t1');
    // The agent writes another file of the project into the card: the pattern still takes it.
    b.agent({ [b.file('t1')]: cardFile('t1', { run: 'node test/red.cjs' }) });
    const r = await b.run(job);
    expect(b.agents()).toHaveLength(1);
    expect(b.ran()).toEqual([]);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(
      /^не проверено: команда проверки не та, что была раньше под номером этой карты.*node test\/red\.cjs/,
    );
  });

  it('does not go when the line has been taken out of the card', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs', words: 'node test/ok.cjs' } });
    await b.allow('t1');
    const job = await b.send('t1');
    b.agent({ [b.file('t1')]: cardFile('t1', { words: 'node test/ok.cjs' }) });
    expect((await b.run(job)).result).toMatch(
      /^не проверено: команды проверки в карте нет, а раньше под её номером была/,
    );
    expect(b.ran()).toEqual([]);
    expect(await b.state('t1')).toMatchObject({ st: 'changed', line: '', was: 'node test/ok.cjs' });
  });

  it('is never "passed" for a line with a sign of the shell', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs & node test/red.cjs' } });
    const r = await b.run(await b.send('t1'));
    expect([b.ran(), b.agents()]).toEqual([[], []]);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не проверено: .*&/);
  });

  it('does not leave the agent the command that stood in the job before', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs', words: 'node test/red.cjs' } });
    const job = await b.send('t1');
    await b.allow('t1', 'node test/ok.cjs');
    for (let i = 0; i < 2; i++) expect(await b.run(job)).toMatchObject({ status: 'прошло' });
    const allow = ['node test/ok.cjs', 'kermach credits done'];
    expect(b.agents()).toMatchObject([{ allow }, { allow }]);
  });

  it('stands in the queue with the others', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    await b.allow('t1');
    const job = await b.send('t1');
    const other = check('node dummy.cjs held spans.txt a go');
    await expect.poll(() => lines(path.join(dir, 'spans.txt')), { timeout: 10000 }).toEqual(['start a']);
    const run = b.run(job);
    await expect.poll(() => b.log(job), { timeout: 10000 }).toContain('проверка ждёт');
    expect(b.ran()).toEqual([]);
    letGo();
    await other;
    expect(await run).toMatchObject({ status: 'прошло' });
  });

  it.each([
    ['the consent is taken back', (b: Board) => b.forget('t1'), /команда проверки не утверждена/],
    [
      'the card has got another command',
      async (b: Board) => fs.writeFileSync(b.file('t1'), cardFile('t1', { run: 'node test/red.cjs' })),
      /команда проверки не та, что была раньше под номером этой карты/,
    ],
  ])('does not go when %s while it waits in the queue', async (_what, act, said) => {
    const b = board({ t1: { run: 'node test/ok.cjs' } });
    await b.allow('t1', 'node {files}');
    const job = await b.send('t1');
    const other = check('node dummy.cjs held spans.txt a go');
    await expect.poll(() => lines(path.join(dir, 'spans.txt')), { timeout: 10000 }).toEqual(['start a']);
    const run = b.run(job);
    await expect.poll(() => b.log(job), { timeout: 10000 }).toContain('проверка ждёт');
    await act(b);
    letGo();
    await other;
    const r = await run;
    expect(b.ran()).toEqual([]);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не проверено: /);
    expect(r.result).toMatch(said);
  });

  it('may name a file that the agent makes; the agent itself may not run it', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' }, t2: { run: 'node test/new.cjs' } });
    await b.allow('t1', 'node {files}');
    const job = await b.send('t2');
    const made = path.join(b.copy, 'test', 'new.cjs');
    b.agent({ [made]: `require('fs').writeFileSync('ran-ok', '');` }, [{ tool: 'Bash', command: 'node test/new.cjs' }]);
    const r = await b.run(job);
    expect(r).toMatchObject({ status: 'прошло', need: [] });
    expect(b.ran()).toEqual(['ok']);
    expect(b.agents()[0].allow).toEqual(['kermach credits done']);
  });

  it('says it when the agent has not made that file', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs' }, t2: { run: 'node test/new.cjs' } });
    await b.allow('t1', 'node {files}');
    const r = await b.run(await b.send('t2'));
    expect(b.agents()).toHaveLength(1);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не прошло: в копии нет файла.*node test\/new\.cjs/);
    const rule = require('../../plugins/roadmap/check-close.js');
    const shown = rule.shownOf(path.join(dir, 'data', 'plugins-data', 'roadmap'), b.project, 't2');
    expect(shown).toMatchObject({ st: 'failed', why: 'noFile', line: 'node test/new.cjs' });
  });

  it('is not held against the work when the program is not there', async () => {
    const b = board({ t1: { run: 'kermach-no-such-program a' } });
    await b.allow('t1');
    const r = await b.run(await b.send('t1'));
    expect(b.agents()).toHaveLength(1);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не проверено: команда проверки не запустилась/);
  });

  it('is never "passed" when the time is out, and the time and the queue are those of all checks', async () => {
    const b = board({ t1: { run: 'node dummy.cjs tree chain pids.txt' } });
    for (const at of [b.project, b.copy]) fs.writeFileSync(path.join(at, 'dummy.cjs'), DUMMY);
    await b.allow('t1');
    const job = await b.send('t1');
    const checkRun = require(MODULE);
    const { run } = checkRun;
    const spy = vi.spyOn(checkRun, 'run').mockImplementation(((o: object) => run({ ...o, turn })) as any);
    stops.push(() => spy.mockRestore());
    const long = longWaitsEnd(() => treeStands(b.copy));
    const r = await b.run(job, { turn: undefined });
    expect(spy.mock.calls.map(([o]: any[]) => [o.turn, o.ms])).toEqual([[undefined, undefined]]);
    expect(long).toContain(600000);
    expect(r).toMatchObject({ status: 'не прошло' });
    expect(r.result).toMatch(/^не прошло: проверка не уложилась в 10 мин.*node dummy\.cjs tree chain/);
    expect(b.head(job)).toMatchObject({ status: 'не прошло', result: r.result });
    const tree = lines(path.join(b.copy, 'pids.txt')).map(Number);
    expect(tree).toHaveLength(3);
    await gone(tree);
  });

  it('waits for the load flag of the project when it is heavy', async () => {
    const b = board({ t1: { run: 'node test/ok.cjs', heavy: true } });
    await b.allow('t1');
    const job = await b.send('t1');
    fs.writeFileSync(path.join(b.project, FLAG), '');
    // The program looks at the flag every few seconds.
    vi.stubEnv('KERMACH_LOAD_POLL_MS', '50');
    stops.push(() => vi.stubEnv('KERMACH_LOAD_POLL_MS', undefined));
    const run = b.run(job);
    await expect.poll(() => b.log(job), { timeout: 10000 }).toContain(FLAG);
    expect(b.ran()).toEqual([]);
    fs.rmSync(path.join(b.project, FLAG));
    expect(await run).toMatchObject({ status: 'прошло' });
  });

  it('goes as before in a job that has no card: the person wrote the command', async () => {
    const b = board({ t1: {} });
    const job = credits.add(b.project, { title: 'by hand', kind: 'агент', check: 'node test/ok.cjs' });
    expect(await b.run(b.placed(job))).toMatchObject({ status: 'прошло' });
    expect(b.ran()).toEqual(['ok']);
  });

  it('is not needed: a card without a command goes as before', async () => {
    const b = board({ t1: {} });
    const r = await b.run(await b.send('t1'));
    expect(r).toMatchObject({ status: 'прошло' });
    expect(r.result).toMatch(/^прошло: проверки нет/);
    expect(await b.state('t1')).toMatchObject({ st: 'none' });
  });

  it.runIf(WIN)('has the tree of its command gone as well', async () => {
    const b = board({ t1: { run: 'node dummy.cjs tree left pids.txt' } });
    for (const at of [b.project, b.copy]) fs.writeFileSync(path.join(at, 'dummy.cjs'), DUMMY);
    await b.allow('t1');
    expect(await b.run(await b.send('t1'))).toMatchObject({ status: 'прошло' });
    const tree = lines(path.join(b.copy, 'pids.txt')).map(Number);
    expect(tree).toHaveLength(3);
    await gone(tree);
  });
});
