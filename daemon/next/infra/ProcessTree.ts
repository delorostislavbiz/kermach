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

// Дерево процессов терминала гасит taskkill (t127). Полный путь: PATH у демона бывает урезан.
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
export const TREE_KILL_MS = 5000;
// Вне Windows: сколько ждать выхода группы процессов вкладки после SIGHUP, потом SIGKILL (t222-Б).
export const GROUP_KILL_MS = 2000;

export type Verdict = 'own' | 'foreign' | 'absent' | 'unknown';

/** Терминал, дерево которого гасят. */
export interface TreeTarget {
  readonly sid: string;
  /** Номер корня; 0 — номер не появился. */
  readonly pid: number;
  /** Окно запуска корня (мс): по нему сверяется, что номер свой (t141). */
  readonly from: number;
  readonly to: number;
  /** Корень уже вышел (читается каждый раз: он может выйти, пока идёт сверка). */
  readonly exited: () => boolean;
  /** Закрыть консоль (pty.kill). */
  readonly close: () => void;
}

export interface ProcessTreeDeps {
  readonly log: LogFn;
  readonly platform: string;
  /** Свой ли номер: время запуска процесса против окна (own-root.js). */
  readonly check: (pid: number, from: number, to: number) => Promise<{ verdict: Verdict; started?: number }>;
  /** taskkill /PID pid /T /F; `err` — как у execFile, null — код 0. */
  readonly taskkill: (pid: number, done: (err: { code?: unknown } | null) => void) => void;
  /** Сигнал группе процессов (вне Windows); false — группы нет. 0 — только проверить. */
  readonly signalGroup: (pid: number, sig: NodeJS.Signals | 0) => boolean;
  readonly groupKillMs?: number;
}

export interface ProcessTreeApi {
  /** Погасить дерево процесса терминала и закрыть его консоль. Не отказывает. */
  readonly kill: (t: TreeTarget) => Promise<void>;
}

export class ProcessTree extends Context.Service<ProcessTree, ProcessTreeApi>()('kermach/ProcessTree') {}

export function makeProcessTree(deps: ProcessTreeDeps): ProcessTreeApi {
  const { log } = deps;
  const groupKillMs = deps.groupKillMs ?? GROUP_KILL_MS;

  /**
   * Закрыть терминал вне Windows (t222-Б). node-pty запускает корень в своей сессии (forkpty → setsid): номер корня — номер
   * группы, и дети вкладки в ней же. SIGHUP всей группе — как закрытие окна терминала; кто не вышел за GROUP_KILL_MS — SIGKILL.
   * Группа уже пуста — сигнал не проходит, это не ошибка.
   */
  const killGroup = (t: TreeTarget): Promise<void> => {
    const pid = t.pid;
    if (pid && !t.exited()) deps.signalGroup(pid, 'SIGHUP');
    // консоль уже закрыта (как в daemon.js: без строки в журнал)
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
   * Windows: сначала taskkill /T /F по корню, потом закрыть консоль. /T — только пока корень не вышел (t98): по вышедшему
   * корню сирот не найти, а его номер может достаться чужому процессу. Номер свой? (t141). Чужой или процесса нет —
   * дерево не гасим, только консоль. PowerShell не ответил — гасим как раньше: иначе его сбой оставит живыми деревья Codex.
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
        // Корень мог выйти, пока шла сверка.
        if (t.exited()) return;
        return new Promise<void>((resolve) => {
          deps.taskkill(pid, (err) => {
            // Код не 0 бывает и по делу: процесс из дерева вышел сам, пока taskkill шёл. Текст taskkill — в кодировке консоли, не пишем.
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

/** Настоящее гашение: own-root.js, taskkill.exe, сигнал группе. */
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
        // ESRCH: группы уже нет
        return false;
      }
    },
  });
}
