// Golden harness (plan 6.1): a real daemon process on an isolated data dir and pipe, driven through the real daemon/client.js.
// One data dir and one pipe per test file: daemon/protocol.js reads KERMACH_DATA and KERMACH_PIPE once, when it is first
// required, and Vitest runs every test file in its own worker. Import this module before anything from daemon/.
//
//   impl:    'next' -> dist/daemon-next.cjs, the daemon of the app and the default (ADR 0005);
//            'legacy' -> the frozen copy in test/fixtures/legacy-daemon, the oracle: GOLDEN_IMPL=legacy
//   runtime: 'node' -> the Node that runs the tests, 'electron' -> the Electron binary as Node
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import { afterAll, afterEach, beforeAll } from 'vite-plus/test';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The folder of this test file. It is made before the first test that runs, not when the file is imported: a file
// whose tests are all skipped (the measurements) runs no hook and would leave an empty folder in TEMP at every run.
export const DATA = path.join(os.tmpdir(), `kermach-golden-${randomBytes(6).toString('hex')}`);
beforeAll(() => {
  fs.mkdirSync(DATA, { recursive: true });
});
// The shared guard of every test and script that starts a daemon or connects to a pipe (docs/answers-03-r30.md §2).
// The real pipes of this user are closed to this process whatever the lines below do.
const guard = require('../guard.cjs');
guard.installNetGuard();
export const PIPE: string = guard.mintPipe('golden');

for (const k of Object.keys(process.env)) {
  if (/^(KERMACH|TERMINALUS)_(DATA|PIPE|CARD|CHANNEL|AUTOSTART|SOUND|HOOK_TOKEN|HOOK_PORT|TAB_KEY)$/.test(k))
    delete process.env[k];
}
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = PIPE;

/**
 * Refuses to go on unless the daemon and the client of this file are aimed at its own folder and pipe. Without the
 * two lines above a scenario talks to the daemon the developer works in: on 06.12.2026 two runs stopped it four
 * times (report §30.5). The rule itself is in test/guard.cjs, one for every entry point. Here it is tied to this
 * file: the environment of the process still names DATA and PIPE, and the pipe a daemon gets is the one made above.
 * A scenario may leave the data folder to the daemon (channel-next does), but then only under an APPDATA of its own
 * in the temporary folder.
 */
function assertIsolated(env: Record<string, string | undefined>): void {
  const why: string =
    process.env.KERMACH_DATA !== DATA || process.env.KERMACH_PIPE !== PIPE
      ? 'the environment of the test process does not name its own folder and pipe'
      : env.KERMACH_PIPE !== PIPE
        ? `the pipe is not the one this file made: ${String(env.KERMACH_PIPE)}`
        : guard.reason({ pipe: env.KERMACH_PIPE, data: env.KERMACH_DATA, appdata: env.APPDATA });
  if (why) throw new Error(`golden: not isolated, refusing to start (${why})`);
}

// The journals of a scenario that fails are kept (docs/answers-03-r29.md §3): the data folder goes away with the
// file, and a red run used to leave nothing to read. Every `*.log` of the `logs` folders named here is copied into
// GOLDEN_LOGS_DIR (default: test-results/golden-logs in the repository), into a folder named after the test file, the
// test, the daemon and the runtime. These are test daemons: throwaway keys, folders in TEMP.
export const LOGS_OUT = process.env.GOLDEN_LOGS_DIR
  ? path.resolve(process.env.GOLDEN_LOGS_DIR)
  : path.join(ROOT, 'test-results', 'golden-logs');
const journalDirs: string[] = [DATA];
/** One more data folder whose journals are kept when a test of this file fails (a scenario with a folder of its own). */
export const keepJournalsOf = (dir: string): void => void journalDirs.push(dir);
const safeName = (s: string): string =>
  s
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[. ]+$/, '');
interface Journal {
  readonly name: string;
  readonly data: Buffer;
}
/** The journals of the data folders of this file, as they are now. */
function readJournals(): Journal[] {
  return journalDirs.flatMap((dir, i) => {
    try {
      return fs
        .readdirSync(path.join(dir, 'logs'))
        .filter((n) => n.endsWith('.log'))
        .map((n) => ({ name: i ? `${i}-${n}` : n, data: fs.readFileSync(path.join(dir, 'logs', n)) }));
    } catch {
      // no journal in this folder
      return [];
    }
  });
}
// What the journals were when the data folder was removed: a `beforeAll` that fails is seen only after that.
let held: Journal[] = [];
/** Writes the journals into the folder of this test. Returns the folder, or '' when there was nothing to write. */
export function keepJournals(file: string, test: string): string {
  const now = readJournals();
  const journals = now.length ? now : held;
  if (!journals.length) return '';
  const runtime = process.env.GOLDEN_RUNTIME === 'electron' ? 'electron' : 'node';
  const to = path.join(
    LOGS_OUT,
    `${safeName(path.basename(file).replace(/\.test\.mts$/, ''))}--${safeName(test)}--${IMPL}-${runtime}`,
  );
  try {
    fs.mkdirSync(to, { recursive: true });
    for (const j of journals) fs.writeFileSync(path.join(to, j.name), j.data);
  } catch {
    // a journal that cannot be written is not worth a second failure
    return '';
  }
  process.stdout.write(`golden: the journals of the failed «${test}» are in ${to}\n`);
  return to;
}
// A test that fails, in its body or by its time.
afterEach(({ task }) => {
  if (task.result?.state === 'fail') keepJournals(task.file.name, task.name);
});
// A suite that failed though no test of it did: its `beforeAll` threw, and no `afterEach` ran.
interface Ran {
  readonly type: string;
  readonly name: string;
  readonly result?: { readonly state: string };
  readonly tasks?: ReadonlyArray<Ran>;
}
const brokenSuites = (tasks: ReadonlyArray<Ran>): string[] =>
  tasks.flatMap((t) =>
    t.type !== 'suite'
      ? []
      : t.result?.state === 'fail' && !(t.tasks ?? []).some((x) => x.result?.state === 'fail')
        ? [t.name]
        : brokenSuites(t.tasks ?? []),
  );
afterAll(({}, file) => {
  for (const name of brokenSuites(file.tasks)) keepJournals(file.name, `the hooks of ${name}`);
});

export type Impl = 'legacy' | 'next';
export type Runtime = 'node' | 'electron';
export const IMPL: Impl = process.env.GOLDEN_IMPL === 'legacy' ? 'legacy' : 'next';
/** The frozen legacy daemon (test/fixtures/legacy-daemon/README.md). */
export const LEGACY_DAEMON: string = path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
const DAEMON_FILE: Record<Impl, string> = {
  legacy: LEGACY_DAEMON,
  // GOLDEN_DAEMON_FILE: another build of the next daemon (a measurement of two builds, scripts/perf-abba.cjs). It must
  // lie inside the repository: the build takes node-pty and xterm from node_modules above it.
  next: process.env.GOLDEN_DAEMON_FILE
    ? path.resolve(ROOT, process.env.GOLDEN_DAEMON_FILE)
    : path.join(ROOT, 'dist', 'daemon-next.cjs'),
};

/** What the system says about a process: the working set, the private bytes and the number of handles. */
export interface ProcStats {
  readonly workingSetMb: number;
  readonly privateMb: number;
  readonly handles: number;
}
export function procStats(pid: number): ProcStats | null {
  if (process.platform !== 'win32') return null;
  const q = `$p = Get-Process -Id ${pid}; "$($p.WorkingSet64) $($p.PrivateMemorySize64) $($p.HandleCount)"`;
  try {
    const [ws, priv, handles] = execFileSync('powershell', ['-NoProfile', '-Command', q], {
      encoding: 'utf8',
      windowsHide: true,
    })
      .trim()
      .split(/\s+/)
      .map(Number);
    if (!(ws! > 0)) return null;
    const mb = (b: number): number => Math.round((b / 1048576) * 10) / 10;
    return { workingSetMb: mb(ws!), privateMb: mb(priv!), handles: handles! };
  } catch {
    return null;
  }
}

/** The real client of the app. Typed loosely: daemon/client.js is JavaScript with JSDoc. */
export interface Client {
  request(cmd: string, args?: Record<string, unknown>): Promise<any>;
  close(): void;
  on(event: string, fn: (...a: any[]) => void): void;
}
const client = require(path.join(ROOT, 'daemon', 'client.js')) as { connect(o?: object): Promise<Client | null> };

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export async function waitFor(fn: () => unknown, ms = 10000, step = 50): Promise<boolean> {
  for (let t = 0; t < ms; t += step) {
    try {
      if (await fn()) return true;
    } catch {
      // not yet
    }
    await sleep(step);
  }
  return false;
}
/**
 * The pipe of a daemon that was killed is gone. A killed process is "not alive" a moment before Windows closes its
 * handles: a daemon started in that moment finds the pipe taken and leaves with code 0 (seen on a runner, 04.12).
 * Wait for this before starting the next daemon on the same pipe.
 */
export const pipeGone = (ms = 10000): Promise<boolean> => {
  const name = PIPE.slice(PIPE.lastIndexOf(String.fromCharCode(92)) + 1);
  return waitFor(() => !fs.readdirSync(PIPE.slice(0, PIPE.length - name.length)).includes(name), ms, 50);
};
export const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const started: ChildProcess[] = [];
/**
 * The daemon this file started last, where the journal stood then, and whether it writes its journal in DATA (a test
 * that gives the daemon another data folder reads its own). `connect` waits for its «слушаю» (issue #291).
 */
let latest: { child: ChildProcess; from: number; here: boolean } | null = null;

export interface DaemonHandle {
  pid: number;
  child: ChildProcess;
  /** Resolves with the exit code when the daemon process ends. */
  exited: Promise<number | null>;
}

/** Start a daemon. `env` adds to the isolated environment (KERMACH_IDLE_MS, KERMACH_SLEEP_MIN, KERMACH_WARM_MIN...). */
/**
 * `entry` is a file started in place of the daemon; it gets the daemon file in GOLDEN_REAL_ENTRY and loads it itself
 * (a fault injector).
 */
export function startDaemon(
  o: { impl?: Impl; runtime?: Runtime; env?: Record<string, string>; entry?: string } = {},
): DaemonHandle {
  const file = DAEMON_FILE[o.impl ?? IMPL];
  if (!fs.existsSync(file))
    throw new Error(`no daemon file: ${file}${IMPL === 'next' ? ' (run "pnpm run build:daemon")' : ''}`);
  fs.mkdirSync(DATA, { recursive: true });
  const runtime: Runtime = o.runtime ?? (process.env.GOLDEN_RUNTIME === 'electron' ? 'electron' : 'node');
  const exe = runtime === 'electron' ? String(require('electron')) : process.execPath;
  const env: Record<string, string | undefined> = { ...process.env, KERMACH_IDLE_MS: '120000', ...o.env };
  if (runtime === 'electron') env.ELECTRON_RUN_AS_NODE = '1';
  else delete env.ELECTRON_RUN_AS_NODE;
  if (o.entry) env.GOLDEN_REAL_ENTRY = file;
  assertIsolated(env);
  const from = daemonLog().length;
  const child = spawn(exe, [o.entry ?? file], { env, stdio: 'ignore', windowsHide: true, cwd: os.homedir() });
  started.push(child);
  latest = { child, from, here: env.KERMACH_DATA === DATA };
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  return { pid: child.pid ?? 0, child, exited };
}

/**
 * Whether the daemon this file started last may be asked: it said «слушаю», or it is gone, or its journal is not in DATA.
 * Both daemons take the pipe first and write daemon.key after it, by a rename over the file of the daemon before; they
 * say «слушаю» once the key is on disk. The client opens daemon.key on every try, and on Windows a rename over a file
 * another process holds open fails with EPERM: the legacy daemon then serves on with a key that is not on disk and
 * refuses every client (issue #291). So no try goes to a daemon before it has said «слушаю».
 */
const mayAsk = (): boolean => {
  const d = latest;
  if (!d || !d.here || d.child.exitCode !== null || d.child.signalCode !== null) return true;
  return new RegExp(`\\[${d.child.pid}\\] слушаю`).test(daemonLog().slice(d.from));
};

/** Connect with the real client; waits until the daemon listens (and, if this file started it, until it said so). */
export async function connect(o: object = {}, ms = 15000): Promise<Client> {
  let c: Client | null = null;
  assertIsolated(process.env);
  // The client reads the pipe once, when daemon/protocol.js is first required: check what it really took.
  const taken = String(require('../../daemon/protocol.js').PIPE);
  if (taken !== PIPE) throw new Error(`golden: not isolated, refusing to connect (the client is aimed at ${taken})`);
  // A test stops only what it started: `shutdown` and `kill` go only to the pipe this file made.
  await waitFor(
    async () =>
      mayAsk() &&
      (c = await client.connect(o).then(
        (made: Client) => guard.guardClient(made, PIPE),
        () => null,
      )),
    ms,
    100,
  );
  if (!c) {
    // Diagnostics: what the daemons of this test file wrote last (the keys are never in the log) and which of the
    // started ones are still alive — a daemon that left because the pipe was busy says so in its last line.
    const tail = daemonLog().trimEnd().split('\n').slice(-8).join('\n      ');
    const state = started.map((p) => `${p.pid}:${p.exitCode === null ? 'alive' : `exit ${p.exitCode}`}`).join(' ');
    const waited = mayAsk() ? '' : `\n    no try was made: ${latest?.child.pid} has not said «слушаю»`;
    throw new Error(
      `daemon did not answer on the isolated pipe${waited}\n    started: ${state}\n    daemon.log:\n      ${tail}`,
    );
  }
  return c;
}

/** A shell terminal that stays alive. */
export const shellTab = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'shell',
  file: process.env.ComSpec || 'cmd.exe',
  args: [],
  cwd: os.tmpdir(),
  cols: 100,
  rows: 30,
  title: 'golden',
  ...extra,
});

/** Screen text of a terminal. */
export const screen = async (c: Client, sid: string): Promise<string> =>
  String((await c.request('read', { sid })).text || '');

export const readJson = (name: string): any => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));
  } catch {
    return null;
  }
};
export const daemonLog = (): string => {
  try {
    return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8');
  } catch {
    return '';
  }
};

/** Processes of this test file that are still alive: found by the data dir or the pipe name on the command line. */
export function leftovers(): string[] {
  if (process.platform !== 'win32') return [];
  const esc = (s: string): string => s.replace(/'/g, "''");
  const q = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.Name -ne 'powershell.exe' -and $_.CommandLine -and ($_.CommandLine -like '*${esc(DATA)}*' -or $_.CommandLine -like '*${esc(PIPE.split('\\').pop() ?? '')}*') } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`;
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Teardown: kill every daemon started here as a tree, by PID, and remove the data dir. Returns what was still alive. */
export async function teardown(): Promise<string[]> {
  try {
    const live = started.filter((d) => d.pid && d.exitCode === null && alive(d.pid));
    for (const d of live)
      spawnSync('taskkill', ['/T', '/F', '/PID', String(d.pid)], { stdio: 'ignore', windowsHide: true });
    await sleep(300);
    // A transition of the life of a tab that is not in the table (daemon/next/core/life.ts) is a defect of the daemon.
    const defects = daemonLog()
      .split('\n')
      .filter((l) => l.includes('ДЕФЕКТ'));
    const left = leftovers();
    for (const l of left)
      spawnSync('taskkill', ['/T', '/F', '/PID', l.split(' ')[0]], { stdio: 'ignore', windowsHide: true });
    if (defects.length) throw new Error(`a defect in the journal of the daemon:\n${defects.join('\n')}`);
    return left;
  } finally {
    removeData();
  }
}

/**
 * The folder of this test file goes away whatever the test did (docs/answers-03-r26.md §6): a file of a process that
 * was just killed may be held for a moment, so the removal is tried again for two seconds. A failed run of the
 * scenarios used to leave its folder in TEMP: 212 of them since 02.12.2026 (report §26.5).
 */
function removeData(): void {
  const last = readJournals();
  if (last.length) held = last;
  try {
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // still held: scripts/leftover-guard.cjs counts the folders that stay
  }
}
// A file that forgets `teardown` leaves nothing either.
afterAll(removeData);
