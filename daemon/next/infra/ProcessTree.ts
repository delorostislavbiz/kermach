// Infrastructure (plan 7.2): stopping the process tree of a terminal. Ported from `killTree` and `terminateGroup` of
// daemon/daemon.js (Russian comments and ticket numbers kept); what touches the system — the check of the root number,
// taskkill, the signal to a process group — comes in as `deps`, so the branches are unit-tested with fakes
// (test/unit/infra/process-tree.test.mts).
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Context } from 'effect';
import ownRoot from '../../own-root.js';
import type { LogFn } from './Log.ts';
import { quiet } from './safe.ts';

// The process tree of a terminal is killed by taskkill (t127). The full path is used: the PATH of the daemon is sometimes cut down.
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
export const TREE_KILL_MS = 5000;
// Outside Windows: how long to wait for the process group of a tab to exit after SIGHUP, then SIGKILL (t222-B).
export const GROUP_KILL_MS = 2000;

export type Verdict = 'own' | 'foreign' | 'absent' | 'unknown';

/** A terminal whose tree is being killed. */
export interface TreeTarget {
  readonly sid: string;
  /** The number of the root; 0 — the number did not appear. */
  readonly pid: number;
  /** The start window of the root (ms): it is used to check that the number is its own (t141). */
  readonly from: number;
  readonly to: number;
  /** The root has already exited (read every time: it may exit while the check runs). */
  readonly exited: () => boolean;
  /** Close the console (pty.kill). */
  readonly close: () => void;
}

export interface ProcessTreeDeps {
  readonly log: LogFn;
  readonly platform: string;
  /** Whether the number is the tab's own: the start time of the process against the window (own-root.js). */
  readonly check: (pid: number, from: number, to: number) => Promise<{ verdict: Verdict; started?: number }>;
  /** taskkill /PID pid /T /F; `err` is as in execFile, null — code 0. */
  readonly taskkill: (pid: number, done: (err: { code?: unknown } | null) => void) => void;
  /** A signal to a process group (outside Windows); false — there is no group. 0 — only check. */
  readonly signalGroup: (pid: number, sig: NodeJS.Signals | 0) => boolean;
  readonly groupKillMs?: number;
}

export interface ProcessTreeApi {
  /** Kill the process tree of the terminal and close its console. Never fails. */
  readonly kill: (t: TreeTarget) => Promise<void>;
}

export class ProcessTree extends Context.Service<ProcessTree, ProcessTreeApi>()('kermach/ProcessTree') {}

export function makeProcessTree(deps: ProcessTreeDeps): ProcessTreeApi {
  const { log } = deps;
  const groupKillMs = deps.groupKillMs ?? GROUP_KILL_MS;

  /**
   * Close a terminal outside Windows (t222-B). node-pty starts the root in its own session (forkpty → setsid): the number of the root is the number
   * of the group, and the children of the tab are in it too. SIGHUP to the whole group is like closing a terminal window; whoever has not exited within GROUP_KILL_MS gets SIGKILL.
   * If the group is already empty the signal does not go through, and that is not an error.
   */
  const killGroup = (t: TreeTarget): Promise<void> => {
    const pid = t.pid;
    if (pid && !t.exited()) deps.signalGroup(pid, 'SIGHUP');
    // the console may be closed already (as in daemon.js: no journal line)
    quiet(() => t.close());
    if (!pid) return Promise.resolve();
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = (): void => {
        if (!deps.signalGroup(pid, 0)) return resolve();
        if (Date.now() - t0 >= groupKillMs) {
          log(`терминал ${t.sid}: группа ${pid} не вышла по SIGHUP за ${groupKillMs} мс — SIGKILL`);
          deps.signalGroup(pid, 'SIGKILL');
          return resolve();
        }
        setTimeout(tick, 100);
      };
      tick();
    });
  };

  /**
   * Windows: first taskkill /T /F on the root, then close the console. /T only while the root has not exited (t98): orphans cannot be found
   * by an exited root, and its number may go to a foreign process. Is the number its own? (t141). If it is foreign or there is no process,
   * the tree is not killed, only the console. If PowerShell did not answer — kill as before: otherwise its failure would leave Codex trees alive.
   */
  const kill = (t: TreeTarget): Promise<void> => {
    if (deps.platform !== 'win32') return killGroup(t);
    const close = (): void => {
      try {
        t.close();
      } catch (e) {
        log(`терминал ${t.sid}: консоль не закрылась (${(e as Error)?.message || e})`);
      }
    };
    const pid = t.pid;
    if (!pid || t.exited()) {
      close();
      return Promise.resolve();
    }
    return deps
      .check(pid, t.from, t.to)
      .then(({ verdict, started }) => {
        if (verdict === 'foreign' || verdict === 'absent') {
          log(
            `терминал ${t.sid}: номер ${pid} ${verdict === 'absent' ? 'уже свободен' : `занят чужим процессом (запущен ${started ? new Date(started).toISOString() : 'время не читается'})`} — дерево не гашу`,
          );
          return;
        }
        if (verdict === 'unknown')
          log(`терминал ${t.sid}: не узнал, свой ли номер ${pid} (PowerShell не ответил), гашу дерево как раньше`);
        // The root may have exited while the check ran.
        if (t.exited()) return;
        return new Promise<void>((resolve) => {
          deps.taskkill(pid, (err) => {
            // A non-zero code can be legitimate: a process of the tree exited by itself while taskkill ran. The text of taskkill is in the console encoding and is not written.
            if (err) log(`терминал ${t.sid}: taskkill дерева ${pid} — код ${String(err.code)}`);
            resolve();
          });
        });
      })
      .then(close, (e: unknown) => {
        log(`терминал ${t.sid}: остановка дерева упала — ${(e as Error)?.stack || e}`);
        close();
      });
  };

  return { kill };
}

/** The real kill: own-root.js, taskkill.exe, a signal to the group. */
export function liveProcessTree(log: LogFn): ProcessTreeApi {
  return makeProcessTree({
    log,
    platform: process.platform,
    check: (pid, from, to) => ownRoot.check(pid, from, to),
    taskkill: (pid, done) => {
      execFile(TASKKILL, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: TREE_KILL_MS }, (err) =>
        done(err),
      );
    },
    signalGroup: (pid, sig) => {
      try {
        process.kill(-pid, sig);
        return true;
      } catch {
        // ESRCH: the group is gone already
        return false;
      }
    },
  });
}
