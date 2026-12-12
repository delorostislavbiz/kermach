// The shell of one tab (plan 03 S7.8, docs/answers-03-s7.md §1): what of a tab is not data — the terminal process
// and its generations, the copy of the screen, the subscribers and their snapshots. It decides nothing: the rules
// of the tab (core/) say what to do, the shell does it. PORTED from the Session class of daemon/daemon.js (Russian
// comments and ticket numbers kept): pidReady, attach with a snapshot and held output, read (text and ansi), tree kill.
import { Deferred, Effect } from 'effect';
import type { PtyApi, PtyHandle, PtySpawn } from '../infra/Pty.ts';
import { withoutEmptyTail, type ScreenApi } from '../infra/Screen.ts';
import type { LogFn } from '../infra/Log.ts';
import type { ProcessTreeApi } from '../infra/ProcessTree.ts';
import { gate, quiet } from '../infra/safe.ts';
import type { TabSignal } from '../core/tab-signal.ts';

/** Whom the terminal answers and sends its output to: the connection of a client as the domain sees it. */
export interface Peer {
  readonly send: (msg: unknown) => void;
  readonly reply: (id: unknown, extra?: object) => void;
  readonly fail: (id: unknown, error: string) => void;
}

export interface ShellDeps {
  readonly sid: string;
  readonly pty: PtyApi;
  readonly screen: ScreenApi;
  readonly tree: ProcessTreeApi;
  readonly log: LogFn;
  /** A signal of the terminal process goes into the inbox of the daemon, for this tab. */
  readonly post: (sig: TabSignal) => void;
  /**
   * What must end with the tab (plan 03 S4): the release runs when the lifetime of the tab is closed. The shell
   * registers its terminal process under `pty`; a new process replaces the old registration.
   */
  readonly onClose: (name: string, release: () => void | Promise<void>) => void;
  /** The window of the start of the current process (ms): by it the kill checks that the number is the tab's own (t141). */
  readonly window: () => { readonly from: number; readonly to: number };
  /** The size of the tab now: it goes with a snapshot. */
  readonly size: () => { readonly cols: number; readonly rows: number };
}

export interface TabShell {
  readonly screen: ScreenApi;
  /**
   * Start a terminal process as the generation `gen` of the tab; it replaces the one before. Throws what the spawn
   * throws, and then nothing is replaced. Every signal of the process carries `gen`.
   */
  readonly start: (o: PtySpawn, gen: number) => void;
  /** The number of the root: 0 until node-pty has learned it and while there is no process. */
  readonly pid: () => number;
  /** The process in the pty has exited: the exit code is known before the exit event (infra/Pty.ts). */
  readonly exited: () => boolean;
  readonly write: (d: string) => void;
  /** Write for a process that may have exited already: a failure is dropped. */
  readonly writeQuiet: (d: string) => void;
  readonly resize: (cols: number, rows: number) => void;
  /** Kill the process tree of the terminal and close the console: the branches are in infra/ProcessTree.ts. */
  readonly kill: () => Promise<void>;
  /**
   * Done when the number of the current process is known and its signal `PtyPid` is applied; fails if the wait for
   * the number failed. Whoever needs the number waits on it as an Effect (docs/answers-03-s6.md §4, line 4 (b)).
   */
  readonly pidKnown: () => Deferred.Deferred<void, unknown>;
  /** The signal `PtyPid` of the generation is applied: whoever waits for its number goes on. */
  readonly pidApplied: (gen: number) => void;
  /** How many clients are subscribed. */
  readonly attached: () => number;
  /** How many waits for the number of a process are remembered: for the probe of the daemon (infra/Probe.ts). */
  readonly waits: () => number;
  /**
   * Subscribe a client: a snapshot of the screen, then everything that arrived after the snapshot.
   * The screen copy does not parse output at once, so the snapshot is taken in the callback of an empty write:
   * by then exactly all the output that came before the subscription has been parsed, and any later output is held in `held`.
   */
  readonly attach: (peer: Peer, reqId: unknown) => void;
  readonly detach: (peer: Peer) => void;
  /** The tab is over: no window follows its output any more (D-007). */
  readonly detachAll: () => void;
  /** Output into the copy of the screen and to the subscribers. */
  readonly output: (d: string) => void;
  /** The whole output of the terminal: 'text' — plain text, 'ansi' — with colours (like a snapshot). Given after the output that has already come is parsed. */
  readonly read: (format?: string) => Promise<string>;
  /** The rows of the screen as text, without the empty rows at the end. */
  readonly lines: () => string[];
}

export const makeTabShell = (d: ShellDeps): TabShell => {
  const { sid, screen, log } = d;
  // pty and pidReady are replaced at a wake-up (start).
  let pty: PtyHandle | null = null;
  const proc = (): PtyHandle => {
    if (!pty) throw new Error(`терминал ${sid}: процесс не запущен`);
    return pty;
  };
  // Replaced by every start; nobody asks before the first one.
  let known = Deferred.makeUnsafe<void, unknown>();
  /** The wait for the number of the process of a generation, from the moment the number came until its signal is applied. */
  const pidWaits = new Map<number, Deferred.Deferred<void, unknown>>();

  const kill = (): Promise<void> =>
    d.tree.kill({
      sid,
      pid: proc().pid,
      ...d.window(),
      exited: () => proc().exited,
      close: () => proc().kill(),
    });

  const lines = (): string[] => withoutEmptyTail(screen.lines());

  return {
    screen,
    start: (o, gen) => {
      const p = d.pty.spawn(o);
      pty = p;
      // The process belongs to the lifetime of the tab: a tab that is closed while its process still runs takes the
      // tree with it. In the ordinary order (the process exits, then the tab is closed) there is nothing left to do.
      d.onClose('pty', () => {
        if (pty !== p || p.exited) return;
        return kill();
      });
      // Whether this pty is still the tab's own is checked when the signal is applied, not when it arrived: the tab may have been woken in between.
      const mine = Deferred.makeUnsafe<void, unknown>();
      known = mine;
      void p.pidReady.then(
        ({ at }) => {
          pidWaits.set(gen, mine);
          d.post({ _tag: 'PtyPid', gen, at });
        },
        (err) => void Deferred.doneUnsafe(mine, Effect.fail(err)),
      );
      p.onData((data: string) => d.post({ _tag: 'PtyOutput', gen, data }));
      // The leftovers of node-pty of an exited terminal are closed by infra/Pty.ts (t1752) — before this handler.
      p.onExit((code) => d.post({ _tag: 'PtyExited', gen, code }));
    },
    pid: () => (pty ? pty.pid : 0),
    exited: () => (pty ? pty.exited : false),
    write: (data) => proc().write(data),
    writeQuiet: (data) => quiet(() => proc().write(data)),
    resize: (cols, rows) => proc().resize(cols, rows),
    kill,
    pidKnown: () => known,
    pidApplied: (gen) => {
      // The wait for the number ends for the process it was started for, the current one or not.
      const done = pidWaits.get(gen);
      pidWaits.delete(gen);
      if (done) Deferred.doneUnsafe(done, Effect.void);
    },
    attached: () => screen.followers(),
    waits: () => pidWaits.size,
    // The snapshot and what follows it are one operation of the screen (infra/Screen.ts): here — only what the window
    // is told.
    attach: (peer, reqId) =>
      screen.subscribe(peer, {
        snapshot: (snapshot) => peer.reply(reqId, { sid, snapshot, ...d.size() }),
        data: (data) => peer.send({ ev: 'data', sid, data }),
        cancelled: () => peer.fail(reqId, 'подписка отменена'),
        failed: (e, taken) => {
          log(`терминал ${sid}: снимок для подписки не отправлен: ${(e as Error)?.stack || e}`);
          // the connection may have closed already
          if (!taken) quiet(() => peer.fail(reqId, 'снимок не снят'));
        },
      }),
    detach: (peer) => screen.unsubscribe(peer),
    detachAll: () => screen.unsubscribeAll(),
    output: (data) => screen.write(data),
    read: (format) => {
      const text = gate<string>();
      screen.read(format, text.open, (e) => {
        log(`терминал ${sid}: вывод не прочитан: ${(e as Error)?.stack || e}`);
        text.fail(e);
      });
      return text.wait;
    },
    lines,
  };
};
