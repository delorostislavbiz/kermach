// What makes the tests of the check command quick without a stand-in for anything they check. The real main part of the
// roadmap goes on here, with its real watch of the board, real commands and real git; only the clocks are shorter:
// - the watch looks at the files every few milliseconds and not twice a second;
// - what the program does a moment after a window was opened is done at once;
// - the helper of Windows is compiled once (roadmap-check-helper.cjs), and git is started without the program before it;
// - a test waits until nothing goes on any more (`settled`) and not for a fixed time.
import { execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import channel from 'node:diagnostics_channel';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
const guard = require('../guard.cjs');
/** The data folder of the program in this process, named before its first file is loaded: the answers about the folders lie there. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-data-'));
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = DATA;
const board = require('../../plugins/roadmap/board.js');
const codemap = require('../../plugins/roadmap/codemap/host.js');
const helper = require('./roadmap-check-helper.cjs');
const HELPER = path.join(import.meta.dirname, 'roadmap-check-helper.cjs').replaceAll('\\', '/');

export const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/**
 * Waits for what a process of its own brings about: how long that takes says nothing of the program. What has not come is an
 * error with the words of the question: a test that only went on could be green without what it waited for.
 */
export const until = async (what: () => unknown, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await rest(10)) if (await what()) return true;
  if (await what()) return true;
  throw new Error(`waited ${ms} ms in vain for ${String(what)}`);
};

/** The program looks at these every few seconds. They are read once, when its code is loaded. */
export const CLOCKS = {
  KERMACH_CRED_POLL_MS: '50',
  KERMACH_TELL_RETRY_MS: '50',
  KERMACH_LOAD_POLL_MS: '50',
  KERMACH_GIT_READY_MS: '30',
};
const WATCH = { delay: 10, maxWait: 40, poll: 10, fast: 5 };
/** How long after the start of a window the program reads its board (WARM_MS of main.js). */
const WARM = 400;

/** The rounds of all watches that go; how many watches there are; how many boards they have read and not gone through yet. */
let rounds = 0;
let watches = 0;
let reading = 0;
const children = new Set<ChildProcess>();
const born = (m: unknown) => {
  const c = (m as { process: ChildProcess }).process;
  children.add(c);
  for (const e of ['close', 'error']) c.once(e, () => children.delete(c));
};

let dir = '';

/** The pause between a line typed into a tab and its Enter: a real agent needs up to three seconds, nobody is in the tab here. */
const typedAtOnce = () => {
  const real = globalThis.setTimeout;
  const mine = (fn: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) =>
    real(fn, ms && ms >= 150 && ms <= 3000 && /\btypeTo\b/.test(new Error('who asks').stack ?? '') ? 5 : ms, ...a);
  globalThis.setTimeout = Object.defineProperties(mine, Object.getOwnPropertyDescriptors(real)) as typeof setTimeout;
  return () => {
    globalThis.setTimeout = real;
  };
};

/** Git for Windows is found as cmd/git.exe, which only starts the real one: two processes for every call. */
const realGit = () => {
  const { PATH } = process.env;
  const bin = path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../bin');
  if (process.platform === 'win32' && fs.existsSync(path.join(bin, 'git.exe')))
    process.env.PATH = `${bin}${path.delimiter}${PATH}`;
  return () => void (process.env.PATH = PATH);
};

/** Before the first window of a file of tests; the answer puts everything back. */
export function quicken() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-check-fast-'));
  const { watch } = board;
  const map = codemap.watch;
  board.watch = (project: string, onChange: () => unknown, opts: Record<string, any> = {}) => {
    let on = true;
    watches++;
    const w = watch(
      project,
      () => {
        reading++;
        void Promise.resolve(onChange()).finally(() => reading--);
      },
      { ...opts, ...WATCH, pin: () => (rounds++, opts.pin ? opts.pin() : []) },
    );
    return {
      close: () => {
        if (on) watches--;
        on = false;
        w.close();
      },
    };
  };
  // The map of the code is a program of its own beside every window, and says nothing of a check.
  codemap.watch = () => () => {};
  channel.subscribe('child_process', born);
  const asTyped = typedAtOnce();
  const gitAgain = realGit();
  const powershellAgain = helper.install(dir);
  return () => {
    Object.assign(board, { watch });
    codemap.watch = map;
    asTyped();
    gitAgain();
    channel.unsubscribe('child_process', born);
    powershellAgain();
    for (const d of [dir, DATA]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  };
}

/** Which helper of Windows is started from here on: the compiled one, or PowerShell as the program does it. */
export const powershell = (on: boolean) => (helper.state.off = on);
/** What a kermach started by a test needs for the same helper. */
export const helperEnv = (): Record<string, string> =>
  helper.state.off
    ? {}
    : { KERMACH_TEST_HELPER: dir, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${HELPER}"`.trim() };

/** Makes a window and asks it for the board; what it does a moment later is over when this is. */
export async function opened<T extends { handle: (cmd: string) => Promise<unknown> }>(make: () => T) {
  const real = globalThis.setTimeout;
  const later: { fn: () => unknown; t: NodeJS.Timeout }[] = [];
  globalThis.setTimeout = ((fn: () => unknown, ms?: number, ...a: unknown[]) => {
    if (ms !== WARM) return real(fn, ms, ...a);
    const t = real(() => {}, 1e8);
    t.unref();
    later.push({ fn, t });
    return t;
  }) as typeof setTimeout;
  let api: T;
  try {
    api = make();
  } finally {
    globalThis.setTimeout = real;
  }
  if (!later.length) throw new Error(`the program does nothing ${WARM} ms after a window was opened: see WARM_MS`);
  const answer = api.handle('board');
  return {
    api,
    /** Its end: a window may be closed before. */
    ready: answer.then(async () => {
      for (const { fn, t } of later) {
        clearTimeout(t);
        await fn();
      }
    }),
  };
}

/**
 * Waits until nothing goes on: the watch has looked at all files several times since the last change, every board it has read
 * is gone through, git and the commands have ended, and what the test sees stays the same.
 * held: a command goes on until the test lets it go, so only git is waited for.
 */
export async function settled(sees: () => unknown, { ms = 60, held = false } = {}) {
  let was = '';
  let since = 0;
  let from = 0;
  for (const end = Date.now() + 30000; Date.now() < end; await rest(10)) {
    const now = JSON.stringify(sees());
    const busy = reading > 0 || [...children].some((c) => !held || /git(\.exe)?$/i.test(c.spawnfile ?? ''));
    if (busy || now !== was || !since) {
      was = now;
      since = Date.now();
      from = rounds;
    } else if (Date.now() - since >= ms && (!watches || rounds - from >= 4 * watches)) return;
  }
  throw new Error('something goes on without an end');
}

/** The person trusts this project: for this process, and for the commands started with these data folders. */
export const trust = (project: string, ...datas: string[]) => {
  for (const d of [DATA, ...datas]) trustFolders(d, project);
};
/** The person says "no" to this project. */
export const distrust = (project: string) => {
  const answers = require('../../dist/main/folder-trust.js');
  answers.sayTrust(DATA, answers.lookAt(project), 'no');
};

let empty = '';
/** An empty project under git. It is made once and copied: git needs several processes for it. */
export function gitInit(project: string) {
  if (!empty) {
    empty = path.join(dir, 'empty');
    fs.mkdirSync(path.join(dir, 'no-hooks'));
    execFileSync('git', ['init', '-q', `--template=${path.join(dir, 'no-hooks')}`, empty]);
    // A commit does not start the upkeep of the store after it.
    for (const [k, v] of [
      ['maintenance.auto', 'false'],
      ['gc.auto', '0'],
    ])
      execFileSync('git', ['config', k!, v!], { cwd: empty });
  }
  fs.cpSync(path.join(empty, '.git'), path.join(project, '.git'), { recursive: true });
}

/** The commits made so far, by the files that are in them. */
const commits = new Map<string, string>();
/** A project under git with all its files in one commit, and a branch there. The same files are committed once: then it is a copy. */
export function gitCommitted(project: string, branch: string) {
  const files = (fs.readdirSync(project, { recursive: true }) as string[])
    .map((f) => path.join(project, f))
    .filter((f) => fs.statSync(f).isFile());
  const key = JSON.stringify([
    branch,
    ...files.flatMap((f) => [path.relative(project, f), fs.readFileSync(f, 'utf8')]),
  ]);
  const made = commits.get(key);
  if (made) return fs.cpSync(made, path.join(project, '.git'), { recursive: true });
  gitInit(project);
  const git = (...a: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], {
      cwd: project,
    });
  git('add', '-A');
  git('commit', '-qm', 'one');
  git('branch', branch);
  const kept = path.join(dir, `commit-${commits.size}`);
  fs.cpSync(path.join(project, '.git'), kept, { recursive: true });
  commits.set(key, kept);
}
