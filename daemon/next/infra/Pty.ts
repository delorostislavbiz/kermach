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
  /** For journal lines: the number of the tab. */
  readonly sid: string;
}

export interface PtyHandle {
  /** The number of the root: 0 until node-pty has learned it (in 1.2 — after the output stream is connected, t909). */
  readonly pid: number;
  /**
   * The process has exited. node-pty with conpty.dll knows the exit code at once, but sends the exit event when the output has been read to the end — about
   * 60 ms later. There is no public flag — we look at the exit code of the node-pty agent.
   */
  readonly exited: boolean;
  /** The number of the root and the time it became visible (own-root.js whenPid): the upper bound of the check window (t141). */
  readonly pidReady: Promise<{ pid: number; at: number }>;
  readonly write: (d: string) => void;
  readonly resize: (cols: number, rows: number) => void;
  /** Close the console. */
  readonly kill: () => void;
  readonly onData: (cb: (d: string) => void) => void;
  /** The exit of the process. The leftovers of node-pty (the output stream, the input socket) are closed by then. */
  readonly onExit: (cb: (code: number) => void) => void;
}

export interface PtyApi {
  readonly spawn: (o: PtySpawn) => PtyHandle;
}

export class Pty extends Context.Service<Pty, PtyApi>()('kermach/Pty') {}

/**
 * On Windows node-pty 1.2 keeps the output worker thread and the input socket of an exited terminal (t1752): one of each for every
 * closed terminal while the daemon lives. We close them ourselves when the terminal has exited.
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

/** The real terminal: the node-pty module and whenPid from own-root.js. */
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
      // Before the subscriptions of the domain: whenPid itself listens for the exit while there is no number.
      const pidReady = o.whenPid(p);
      // Writing to the pty is asynchronous: input to a process that is just exiting gives "write EAGAIN" on the input socket —
      // without a listener that is an unhandled error of the daemon.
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
