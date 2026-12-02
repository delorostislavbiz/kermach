// Infrastructure (plan 7.2): the terminal process. The only file that touches node-pty and its internals (`_agent`):
// the early exit code, the input socket, the leftovers a closed terminal keeps on Windows (t1752). The domain sees a
// `PtyHandle`; unit tests give it a fake one (test/unit/domain/fake-pty.ts).
import { Context } from 'effect';
import type { LogFn } from './Log.ts';

export interface PtySpawn {
  readonly file: string;
  readonly args: string | string[];
  readonly cols: number;
  readonly rows: number;
  readonly cwd: string;
  readonly env: Record<string, string | undefined>;
  /** Для строк журнала: номер вкладки. */
  readonly sid: string;
}

export interface PtyHandle {
  /** Номер корня: 0, пока node-pty его не узнал (1.2 — после подключения потока вывода, t909). */
  readonly pid: number;
  /**
   * Процесс вышел. node-pty с conpty.dll знает код выхода сразу, а событие exit шлёт, когда дочитан вывод, — через
   * ~60 мс. Открытого признака нет — смотрим код выхода у агента node-pty.
   */
  readonly exited: boolean;
  /** Номер корня и время, когда он стал виден (own-root.js whenPid): верхняя граница окна сверки (t141). */
  readonly pidReady: Promise<{ pid: number; at: number }>;
  readonly write: (d: string) => void;
  readonly resize: (cols: number, rows: number) => void;
  /** Закрыть консоль. */
  readonly kill: () => void;
  readonly onData: (cb: (d: string) => void) => void;
  /** Выход процесса. Остатки node-pty (поток вывода, сокет ввода) к этому времени закрыты. */
  readonly onExit: (cb: (code: number) => void) => void;
}

export interface PtyApi {
  readonly spawn: (o: PtySpawn) => PtyHandle;
}

export class Pty extends Context.Service<Pty, PtyApi>()('kermach/Pty') {}

/**
 * node-pty 1.2 на Windows держит у вышедшего терминала поток-рабочий вывода и сокет ввода (t1752): по одному на каждый
 * закрытый терминал, пока жив демон. Закрываем сами, когда терминал вышел.
 */
function releasePty(p: any, sid: string, log: LogFn): void {
  const agent = p && p._agent;
  if (!agent) return;
  const conout = agent._conoutSocketWorker;
  try {
    if (conout && typeof conout.dispose === 'function') conout.dispose();
  } catch (e) {
    log(`терминал ${sid}: поток вывода node-pty не закрыт — ${(e as Error)?.message || e}`);
  }
  const input = agent._inSocket;
  try {
    if (input && !input.destroyed) input.destroy();
  } catch (e) {
    log(`терминал ${sid}: сокет ввода node-pty не закрыт — ${(e as Error)?.message || e}`);
  }
}

/** Настоящий терминал: модуль node-pty и whenPid из own-root.js. */
export function livePty(o: {
  readonly mod: any;
  readonly log: LogFn;
  readonly whenPid: (p: any) => Promise<{ pid: number; at: number }>;
}): PtyApi {
  const { mod, log } = o;
  return {
    spawn: (s) => {
      const p = mod.spawn(s.file, s.args, {
        name: 'xterm-256color',
        cols: s.cols,
        rows: s.rows,
        cwd: s.cwd,
        env: s.env,
        useConptyDll: true,
      });
      // До подписок домена: whenPid сам слушает выход, пока номера нет.
      const pidReady = o.whenPid(p);
      // Запись в pty асинхронная: ввод в процесс, который как раз выходит, даёт «write EAGAIN» на сокете ввода —
      // без слушателя это необработанная ошибка демона.
      const input = p._agent?.inSocket;
      if (input) input.on('error', (e: any) => log(`терминал ${s.sid}: ввод не дошёл (${e.code || e.message})`));
      return {
        get pid(): number {
          return p.pid;
        },
        get exited(): boolean {
          const a = p._agent;
          return !!a && a.exitCode !== undefined;
        },
        pidReady,
        write: (d) => p.write(d),
        resize: (cols, rows) => p.resize(cols, rows),
        kill: () => p.kill(),
        onData: (cb) => void p.onData(cb),
        onExit: (cb) =>
          void p.onExit(({ exitCode }: { exitCode: number }) => {
            releasePty(p, s.sid, log);
            cb(exitCode);
          }),
      };
    },
  };
}
