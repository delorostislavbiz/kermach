// Starting a program (execFile) from a separate worker_threads thread (t449). execFile creates the process synchronously (CreateProcess)
// in the thread that called it: usually 10 ms, but 1-3 starts out of 10 take 0.4-1.5 s (measured in spikes\t341-freeze\spawn-electron-runs.txt).
// During that time all windows freeze if it runs in the main process. Here the thread waits and the main process stays free.
// One thread per execWorker(): requests go through it as a queue of messages; with no requests for IDLE_MS the thread ends and is started again
// at the next request. stop() ends the thread for good: pending and new requests get an error with code 'STOPPED'.
// This same file is the thread's code (workerData.execWorker): there is no separate thread file.
// Codex review: terminate() kills the thread but not the running program, and with the thread the execFile timer is lost too, so a hung git lived on
// (spikes\t449-git\orphan-node.txt). So stop() first asks the thread to kill its children as a tree (execTree, killKids), and terminate is the fallback.
// t463: the thread may crash or hang, and then nobody kills its children. So execTree reports to the main process the pid and the start time
// of each child (kid, kidExit, kidDone), and after the thread exits the main process kills what is left by itself, from a process snapshot (watchKids).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { execFile, execFileSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { Readable } from 'node:stream';
// git by full path (t1280): Windows looks for a short name in the current folder first, so a git.exe planted in the project would run.
import { fullGit, gitNear, isUntrusted } from './find-program.ts';
import type { Trust } from './folder-trust.ts';

// IDLE_MS and STOP_MS are the numbers of main/exec-worker-life.ts (the thread's lifetime; SETTLE_MS is there). They are
// kept here too, since this file is the launch thread's code and must not load Effect (test/main-domain/exec-worker.test.mts).
/** How long the thread lives without requests. */
export const IDLE_MS = 60000;
/** How long stop() waits for the thread to kill its children before ending it with terminate(). */
export const STOP_MS = 3000;
/**
 * The program exited, but its output pipes are still open and silent for this long: a descendant of it holds them (a git hook, a background `start /b`, t466 g).
 * Usually close arrives milliseconds after exit; the silence is counted from the last data, so as not to cut off a large output that is still being read.
 */
export const EXIT_QUIET_MS = 1000;

const WIN = process.platform === 'win32';
/** taskkill by full path (t802): the program's PATH may be trimmed, as the daemon's is (TASKKILL in daemon/next/infra/ProcessTree.ts). */
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
/** The taskkill code for "process not found": the program exited by itself while taskkill ran, which is not a failure. */
const NOT_FOUND = 128;
/** Why taskkill failed, for the journal; taskkill's text is in the console encoding and is not written. */
const whyNot = (e: any): string =>
  e.killed || e.code === 'ETIMEDOUT'
    ? 'не ответил за 10 с'
    : `код ${typeof e.code === 'string' ? e.code : typeof e.status === 'number' ? e.status : e.code}`;

/** Programs started by execTree in this thread and not yet exited. */
const kids = new Set<ChildProcess>();

/** A message to the main process about the thread's children; in the main process execTree sends nothing. */
const tell = (m: object): void => {
  if (!isMainThread && parentPort) parentPort.postMessage(m);
};

/**
 * Kill a program with its descendants. Only while it is alive: after it exits its pid may go to a foreign process (t98).
 * On Windows the tree goes with taskkill /T: git calls sh for core.fsmonitor, and kill() would kill only git. It is synchronous, since it is called from the thread, not from the main process.
 * On macOS (t466 a) the program runs in its own process group (detached in execTree), and SIGKILL goes to the whole group: git, sh and the fsmonitor sleep.
 * @returns the tree was killed (the program was alive)
 */
function killTree(child: ChildProcess): boolean {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return false;
  if (WIN) {
    try {
      execFileSync(TASKKILL, ['/T', '/F', '/PID', String(child.pid)], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 10000,
      });
    } catch (e) {
      // Anything but "not found" means the tree may have remained: a line in main.log through the main process (note).
      if ((e as any).status !== NOT_FOUND) tell({ note: `taskkill дерева ${child.pid} — ${whyNot(e)}` });
      return false;
    }
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        return false;
      }
    }
  }
  return true;
}

/** Kill all of this thread's children that are still alive. What was killed as a tree no longer needs killing by the main process: kidDone. */
export function killKids(): void {
  for (const c of [...kids]) if (killTree(c)) tell({ kidDone: c.pid });
}

/**
 * Descendants of an exited program that hold its output (t466 g). taskkill /T must not be called with the pid of an exited program (t98),
 * so this goes by a process snapshot, like killOrphans in the Codex limits read (t118): children started between from and the exit, and their descendants.
 * @param from the time before the start @param to the exit time
 * @returns the killed pids
 */
async function killOrphans(pid: number, from: number, to: number): Promise<number[]> {
  const { snapshot, pickTree } = require('./codex-limits') as typeof import('./codex-limits.ts');
  const out: number[] = [];
  for (const p of pickTree(await snapshot(), pid, from, to)) {
    try {
      process.kill(p.pid, WIN ? undefined : 'SIGKILL');
      out.push(p.pid);
    } catch {
      /* already exited */
    }
  }
  return out;
}

/**
 * The folder whose settings git will read: its -C, else cwd. '' when it cannot be told from them, and '' is not trusted.
 */
export function gitFolder(args: string[], cwd?: string): string {
  let dir = '';
  for (let i = 0; i < args.length && args[i]!.startsWith('-'); i++) {
    const a = args[i]!;
    if (/^--(?:git-dir|work-tree)(?:=|$)/.test(a)) return '';
    if (a === '-C') {
      if (dir) return '';
      dir = args[++i] ?? '';
    } else if (a === '-c') i++;
  }
  return dir || cwd || '';
}

/**
 * An execFile whose timeout and output overflow kill the process tree, not just the one program; the child is recorded in kids before it exits.
 * A timeout error is as in execFile: killed true, signal SIGTERM. An overflow has code ERR_CHILD_PROCESS_STDIO_MAXBUFFER, as in execFile.
 * If the program exited but a descendant holds the output, the descendants are killed from a snapshot and the callback arrives with what the program managed to print (t466 g).
 * git in a folder that is not trusted is not started: the callback gets the error Untrusted (find-program.ts).
 * @param opts as in execFile
 * @param cb swept - the pids of the killed descendants of the exited program
 * @returns null when nothing was started
 */
export function execTree(
  file: string,
  args: string[],
  opts: any,
  cb: (err: any, stdout: string, stderr: string, swept: number[]) => void,
): ChildProcess | null {
  try {
    [file, args] = fullGit(file, args, file === 'git' ? gitFolder(args, opts?.cwd) : '');
  } catch (e) {
    if (!isUntrusted(e)) throw e;
    process.nextTick(cb, e, '', '', []);
    return null;
  }
  const { timeout, maxBuffer = 1024 * 1024, ...rest } = opts || {};
  let timedOut = false;
  let over = false;
  let done = false;
  let sweeping = false;
  let swept: number[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let quiet: ReturnType<typeof setTimeout> | null = null;
  const from = Date.now();
  let exitedAt = 0;
  // We count maxBuffer ourselves: on an overflow execFile kills only the one program with kill(), and its sh and sleep would stay (t466 b).
  // detached outside Windows gives a process group of its own, so killTree can kill it whole (t466 a).
  const child = execFile(
    file,
    args,
    { ...rest, maxBuffer: Infinity, ...(WIN ? {} : { detached: true }) },
    (err: any, stdout: any, stderr: any) => {
      done = true;
      if (timer) clearTimeout(timer);
      if (quiet) clearTimeout(quiet);
      kids.delete(child);
      tell({ kidDone: child.pid });
      if (over)
        err = Object.assign(new Error(`${file}: вывод больше ${maxBuffer} байт`), {
          code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
        });
      if (err && timedOut) {
        err.killed = true;
        err.signal = 'SIGTERM';
      }
      // As in execFile: on an overflow the output is cut at the limit.
      const cut = (x: any) => (over ? String(x || '').slice(0, maxBuffer) : String(x || ''));
      cb(err, cut(stdout), cut(stderr), swept);
    },
  );
  kids.add(child);
  if (child.pid) tell({ kid: child.pid, from, to: Date.now() });
  /** Exited while the output is held: kill the descendants from a snapshot, then close our ends of the pipes so that close arrives. */
  const leftovers = () => {
    if (done || sweeping) return;
    sweeping = true;
    killOrphans(child.pid || 0, from, exitedAt)
      .catch(() => [])
      .then((pids) => {
        swept = pids;
        setTimeout(() => {
          if (!done) {
            try {
              child.stdout && child.stdout.destroy();
              child.stderr && child.stderr.destroy();
            } catch {}
          }
        }, 500);
      });
  };
  const hush = () => {
    if (done || !exitedAt) return;
    if (quiet) clearTimeout(quiet);
    quiet = setTimeout(leftovers, EXIT_QUIET_MS);
  };
  const count = (s: Readable | null) => {
    if (!s) return;
    let n = 0;
    s.on('data', (d) => {
      n += typeof d === 'string' ? Buffer.byteLength(d) : d.length;
      if (n > maxBuffer && !over) {
        over = true;
        if (exitedAt) leftovers();
        else killTree(child);
      }
      hush();
    });
  };
  count(child.stdout);
  count(child.stderr);
  child.once('exit', () => {
    exitedAt = Date.now();
    tell({ kidExit: child.pid, at: exitedAt });
    hush();
  });
  if (timeout > 0)
    timer = setTimeout(() => {
      timedOut = true;
      if (exitedAt) leftovers();
      else killTree(child);
    }, timeout);
  return child;
}

/** Thread stops that are still in progress (stop → stopped → kill from a snapshot). The program's exit waits for them: settle(). */
const pending = new Set<Promise<void>>();
export function hold(p: Promise<void>): void {
  pending.add(p);
  p.finally(() => pending.delete(p));
}

/**
 * The program's exit (t463): wait for the stopped threads to kill their children, but no longer than SETTLE_MS. Nothing to wait for gives null.
 * Without this a clean exit depended on the order of events: the thread managed to run taskkill before Electron exited.
 */
export function settle(): Promise<void> | null {
  if (!pending.size) return null;
  return (require('./exec-worker-life') as typeof import('./exec-worker-life.ts')).execWorkers().settle(pending);
}

/**
 * Threads that read the disk (t482): a thread mapped to whether it is marked stuck. A disk call that did not return holds a libuv pool thread,
 * terminate() does not free it, and Node at exit waits for such a thread forever (spikes\t463-kill\quit-stuck-src*.txt).
 * The list lives here, not in the Files plugin: its code is dropped from the require cache when the last window closes (plugin-bridge forget), while the thread lives on.
 * By the same list the Files plugin does not start a new read until the stuck one has returned (t486, t485), in a new window too.
 * root - whose folder; gone - the thread exited; ending - the thread is stopping, and we wait for its exit up to END_MS.
 * A folder read in the main process (diskRead, t490) is recorded the same way; its key is an empty object instead of a thread, readMs is its timeout.
 */
const disk = new Map<
  Worker | object,
  { stuck: boolean; root: string; gone: Promise<void>; ending: Promise<void> | null; readMs?: number }
>();
/**
 * How long to wait for a stopped disk thread to exit before calling it stuck (review 1011d). terminate() does not return until the
 * call already started in the pool returns, and a live slow read (a network drive, a waking HDD) takes 2-5 s. With a 1 s threshold such a read caused
 * a false search refusal and the "folder does not respond" line; 6 s is more than a live read, and a hung one still gets refused quickly.
 */
export const END_MS = 6000;
/**
 * Record a thread that reads the disk. The returned function marks it stuck: the exit does not wait for it (diskSettle).
 * @param root the folder it reads
 */
export function diskThread(w: Worker, root: string = ''): () => void {
  const s = {
    stuck: false,
    root,
    gone: new Promise<void>((r) => w.once('exit', () => r(undefined))),
    ending: null as Promise<void> | null,
  };
  disk.set(w, s);
  w.once('exit', () => disk.delete(w));
  return () => {
    s.stuck = true;
  };
}
/**
 * A disk thread is stopping (terminate or a stop request): if it has not exited within END_MS, it holds a disk call that did not return and is marked stuck (t486, t485).
 * Without this a stopped thread with a hung read was not counted: every new search on the hung file took yet another libuv pool thread.
 */
export function diskEnding(w: Worker | object): void {
  const s = disk.get(w);
  if (!s || s.stuck || s.ending) return;
  s.ending = new Promise((r) => {
    // On Effect's clock since Migration 04 S7 (MainRuntime's in the app process; elsewhere the live, unref'd runner, as the unref'd timer before).
    // Only the main thread gets here: the launch thread never calls diskEnding, so it never loads Effect.
    const c = require('./main-clock') as typeof import('./main-clock.ts');
    const t = c.timer(c.fibers('live'), END_MS, () => {
      s.stuck = true;
      r(undefined);
    });
    s.gone.then(() => {
      t.cancel();
      r(undefined);
    });
  });
}
/** The first stuck thread, or null. */
const firstStuck = () => {
  for (const s of disk.values()) if (s.stuck) return { root: s.root, gone: s.gone };
  return null;
};
/**
 * Before a new disk read: if there is a stuck one, refuse at once; if not, wait for the stopping threads (up to END_MS) and check again.
 * There is one libuv pool per process: while a stuck read has not returned, no new one starts in any folder or any window (t463, t481, the "leave it" decision).
 */
export async function diskStuck(): Promise<{ root: string; gone: Promise<void> } | null> {
  const now = firstStuck();
  if (now) return now;
  const ending = [...disk.values()].map((s) => s.ending).filter(Boolean);
  if (!ending.length) return null;
  await Promise.all(ending);
  return firstStuck();
}
/**
 * The program's exit: every disk thread not marked stuck either exits or, after END_MS, is marked stuck (diskEnding).
 * After this, at quit the only live thread is a stuck one (the process kills itself) or one whose exit has not arrived yet (Node lets it exit). Nothing to wait for gives null.
 */
export function diskSettle(): Promise<void> | null {
  closing = true;
  const left = [...disk].filter(([, s]) => !s.stuck);
  if (!left.length) return null;
  for (const [w] of left) diskEnding(w);
  return Promise.all(left.map(([, s]) => s.ending)).then(() => {});
}
/**
 * Live threads and disk reads: how many are stuck, how many in all; among the stuck ones, the main process's reads (diskRead) and their largest timeout.
 */
export const diskThreads = (): { stuck: number; alive: number; stuckReads: number; readMs: number } => {
  const st = [...disk.values()].filter((s) => s.stuck);
  const reads = st.filter((s) => s.readMs);
  return {
    stuck: st.length,
    alive: disk.size,
    stuckReads: reads.length,
    readMs: Math.max(0, ...reads.map((s) => s.readMs || 0)),
  };
};

/** The queue of disk reads in the main process (diskRead): one after another for the whole process, across all windows. */
let readQ: Promise<unknown> = Promise.resolve();
/** The program's exit has begun (diskSettle): a read from the queue no longer starts, since neither diskSettle nor the self-kill would wait for it (review t490). */
let closing = false;
/**
 * A disk read in the main process without a thread: expanding a folder in the Files tree (t490). The same list as for threads: a disk call
 * that did not return holds a libuv pool thread (there are 4 per process), and at the fourth the fs of all windows stalls.
 * Reads go one at a time per process: on regaining focus a window rereads all expanded folders at once, and on a hung folder each would take a pool thread.
 * If it did not return within ms, it is marked stuck and the answer is { late }; until it answers, no new read starts (diskStuck) and the answer is { stuck }.
 * The program's exit waits for it up to ms (diskSettle); a stuck one makes the process kill itself, as with a thread. After the exit has begun, the answer is { closing } with no read.
 * @param root whose folder
 * @returns if fn throws, the promise rejects, as with fn
 */
export function diskRead<T>(
  root: string,
  fn: () => Promise<T>,
  ms: number,
): Promise<{ value: T } | { late: true } | { closing: true } | { stuck: { root: string; gone: Promise<void> } }> {
  const turn = readQ.then(async () => {
    if (closing) return { closing: true as const };
    const s = await diskStuck();
    if (s) return { stuck: s };
    if (closing) return { closing: true as const };
    const p = fn();
    const e = {
      stuck: false,
      root,
      gone: p.then(
        () => {},
        () => {},
      ),
      ending: null as Promise<void> | null,
      readMs: ms,
    };
    const key = {};
    disk.set(key, e);
    e.gone.then(() => disk.delete(key));
    e.ending = new Promise((r) => {
      const t = setTimeout(() => {
        e.stuck = true;
        r(undefined);
      }, ms);
      if (t.unref) t.unref();
      e.gone.then(() => {
        clearTimeout(t);
        r(undefined);
      });
    });
    await e.ending;
    if (e.stuck) return { late: true as const };
    return { value: await p };
  });
  readQ = turn.catch(() => {});
  return turn;
}
/**
 * A folder walk by a thread (the Files plugin's file list, t481 v, e) goes in the same queue as diskRead: while it runs, another walk and a folder expansion wait.
 * Without the queue, windows that started a walk in the first seconds of a hang (before the folder's timeout) each hung on their own read, and a folder expansion next to a walk too.
 * The price: while a walk runs (usually about 1 s with git, a large folder without git up to LIMITS.walkMs), folder expansion, Open and Show in Explorer
 * wait for it in all windows.
 * If a stuck read exists, fn is not called and the answer is { stuck }; once the exit has begun, { closing }.
 * @param fn holds the queue until it settles
 */
export function diskTurn<T>(
  fn: () => Promise<T>,
): Promise<{ value: T } | { closing: true } | { stuck: { root: string; gone: Promise<void> } }> {
  const turn = readQ.then(async () => {
    if (closing) return { closing: true as const };
    const s = await diskStuck();
    if (s) return { stuck: s };
    if (closing) return { closing: true as const };
    return { value: await fn() };
  });
  readQ = turn.catch(() => {});
  return turn;
}

/**
 * Killing from the main process when the thread is already gone (t463). Only our own pid is taken: the process with this pid was started inside our execFile
 * (start time between from and to); otherwise the pid went to a foreign process (t98). If alive, the tree goes (taskkill /T); if exited, its descendants go from a snapshot, as in killOrphans.
 * Everything is killed at once from one snapshot (Codex review): between the snapshot and the kill the pid may pass to a foreign process, and a taskkill queue would widen that window.
 * If the origin is not proven (the pid is not in the snapshot, and when the program exited is unknown), nothing is killed: descendants with such a parent pid
 * may be children of a foreign process that took the pid and exited. Our process may stay, which is the old behaviour; killing a foreign one would be new harm (t98).
 * @returns the killed pids; the pids we did not kill; the pids for which taskkill failed, with the reason
 */
async function sweep(
  left: [number, { from: number; to: number; exitedAt: number }][],
): Promise<{ killed: number[]; unproven: number[]; failed: string[] }> {
  const { snapshot, pickTree } = require('./codex-limits') as typeof import('./codex-limits.ts');
  const all = await snapshot();
  const trees: number[] = [];
  const one: number[] = [];
  const unproven: number[] = [];
  for (const [pid, k] of left) {
    const me = all.find((p) => p.pid === pid);
    if (me && !k.exitedAt && me.started >= k.from - 50 && me.started <= k.to + 50) {
      trees.push(pid);
      continue;
    }
    if (!me && !k.exitedAt) {
      unproven.push(pid);
      continue;
    }
    // Descendants are killed if they were started strictly before both the exit (kidExit) and the start of the pid's new owner (Codex review).
    // The new owner is a process with this pid started outside the window of our launch (as in the trees branch, t98): the thread's clock and the time
    // from the process table may differ, so we do not compare it with exitedAt. pickTree adds 50 ms to the bound, and we subtract it.
    // Our children from the last 51 ms before the exit may remain: that is the old leak, while killing a foreign process's children would be new harm.
    const ours = !!me && me.started >= k.from - 50 && me.started <= k.to + 50;
    const owner = me && !ours ? me.started - 51 : Infinity;
    const to = Math.min(k.exitedAt ? k.exitedAt - 51 : Infinity, owner);
    for (const p of pickTree(all, pid, k.from, to)) one.push(p.pid);
  }
  const killed: number[] = [];
  const failed: string[] = [];
  for (const pid of one) {
    try {
      process.kill(pid, WIN ? undefined : 'SIGKILL');
      killed.push(pid);
    } catch {
      /* already exited */
    }
  }
  await Promise.all(
    trees.map((pid) => {
      if (!WIN) {
        killed.push(pid);
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {}
        return null;
      }
      return new Promise((r) =>
        execFile(TASKKILL, ['/T', '/F', '/PID', String(pid)], { windowsHide: true, timeout: 10000 }, (err) => {
          if (!err) killed.push(pid);
          else if ((err as any).code !== NOT_FOUND) failed.push(`${pid} (${whyNot(err)})`);
          r(null);
        }),
      );
    }),
  );
  return { killed, unproven, failed };
}

/**
 * Watch the children of thread w from the main process (t463). take(m) takes a service message kid/kidExit/kidDone: record it and return true.
 * done - the thread exited and the left-over children were killed; a journal line if there was anyone to kill.
 * @param what whose thread it is, for the journal
 */
export function watchKids(
  w: Worker,
  log: (m: string) => void,
  what: string,
): { take: (m: any) => boolean; done: Promise<void> } {
  const book = new Map<number, { from: number; to: number; exitedAt: number }>();
  const take = (m: any) => {
    if (!m || typeof m !== 'object') return false;
    if ('kid' in m) {
      book.set(m.kid, { from: m.from, to: m.to, exitedAt: 0 });
      return true;
    }
    if ('kidExit' in m) {
      const k = book.get(m.kidExit);
      if (k) k.exitedAt = m.at;
      return true;
    }
    if ('kidDone' in m) {
      book.delete(m.kidDone);
      return true;
    }
    if ('note' in m) {
      log(`${what}: ${m.note}`);
      return true;
    }
    return false;
  };
  const done = new Promise<void>((resolve) =>
    w.once('exit', () => {
      if (!book.size) {
        resolve();
        return;
      }
      const left = [...book];
      book.clear();
      sweep(left)
        .then(
          (r) =>
            log(
              `${what} вышел, его программы не догашены (${left.map(([p]) => p).join(', ')}) — погашены по снимку: ${r.killed.join(', ') || 'живых уже не было'}` +
                (r.unproven.length
                  ? `; не гасил ${r.unproven.join(', ')}: номера нет в снимке, а когда вышла программа, неизвестно — её потомков не отличить от чужих`
                  : '') +
                (r.failed.length ? `; taskkill не сработал: ${r.failed.join(', ')}` : ''),
            ),
          (e) => log(`${what}: гашение его программ не удалось: ${(e && e.stack) || e}`),
        )
        .finally(resolve);
    }),
  );
  return { take, done };
}

export type RunError = {
  message: string;
  code?: string | number;
  killed?: boolean;
  signal?: string | null;
  trust?: Trust;
};
export type RunResult = { err: RunError | null; stdout: string; stderr: string; swept?: number[] };

if (!isMainThread && parentPort && workerData && workerData.execWorker) {
  const port = parentPort;
  let stopping = false;
  port.on('message', async (m: { id: number; file: string; args: string[]; opts: any } | { stop: true }) => {
    if ('stop' in m) {
      stopping = true;
      killKids();
      port.postMessage({ stopped: true });
      return;
    }
    try {
      if (m.file === 'git') {
        // This thread may wait for the server of a network folder; the memory of dir-alive.ts is its own.
        await gitNear(gitFolder(m.args, m.opts?.cwd));
        if (stopping) return;
      }
      execTree(m.file, m.args, { ...m.opts, encoding: 'utf8' }, (err, stdout, stderr, swept) =>
        port.postMessage({
          id: m.id,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          swept,
          err: err
            ? {
                message: err.message,
                code: err.code,
                killed: !!err.killed,
                signal: err.signal || null,
                ...(isUntrusted(err) ? { trust: err.trust } : {}),
              }
            : null,
        }),
      );
    } catch (e) {
      port.postMessage({
        id: m.id,
        stdout: '',
        stderr: '',
        err: { message: String(e instanceof Error ? e.message : e), code: 'SPAWN' },
      });
    }
  });
}

/**
 * Our own thread for starting programs. opts are as in execFile, only what can be copied into the thread (no functions); the output is always a string.
 * The lifetime (the start at a request, the idle end after IDLE_MS, the stop within STOP_MS) is main/exec-worker-life.ts
 * since Migration 04 S7, on Effect's clock (the ExecWorkers service: MainRuntime's in the app process); it is loaded
 * here, in the calling thread, never in the launch thread.
 * @param log a journal line (main.log): a thread failure is not silenced
 */
export function execWorker(log: (m: string) => void = () => {}): {
  run: (file: string, args: string[], opts?: object) => Promise<RunResult>;
  stop: () => void;
} {
  return (require('./exec-worker-life') as typeof import('./exec-worker-life.ts')).execWorkers().make({
    log,
    hold,
    spawn: () => {
      const thread = new Worker(__filename, { workerData: { execWorker: true } });
      const k = watchKids(thread, log, 'поток запуска');
      return { thread, take: k.take, done: k.done };
    },
  });
}
