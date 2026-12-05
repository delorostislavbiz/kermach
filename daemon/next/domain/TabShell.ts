// The shell of one tab (plan 03 S7.8, docs/answers-03-s7.md §1): what of a tab is not data — the terminal process
// and its generations, the copy of the screen, the subscribers and their snapshots. It decides nothing: the rules
// of the tab (core/) say what to do, the shell does it. PORTED from the Session class of daemon/daemon.js (Russian
// comments and ticket numbers kept): pidReady, attach with a snapshot and held output, read (text and ansi), tree kill.
import type { PtyApi, PtyHandle, PtySpawn } from '../infra/Pty.ts';
import type { ScreenApi } from '../infra/Screen.ts';
import type { LogFn } from '../infra/Log.ts';
import type { ProcessTreeApi } from '../infra/ProcessTree.ts';
import { gate, quiet } from '../infra/safe.ts';
import type { TabSignal } from '../core/tab-signal.ts';

/** Кому терминал отвечает и шлёт вывод: соединение клиента, как его видит домен. */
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
  /** Номер корня: 0, пока node-pty его не узнал и пока процесса нет. */
  readonly pid: () => number;
  /** Процесс в pty вышел: код выхода известен раньше события exit (infra/Pty.ts). */
  readonly exited: () => boolean;
  readonly write: (d: string) => void;
  /** Write for a process that may have exited already: a failure is dropped. */
  readonly writeQuiet: (d: string) => void;
  readonly resize: (cols: number, rows: number) => void;
  /** Погасить дерево процесса терминала и закрыть консоль: ветки — в infra/ProcessTree.ts. */
  readonly kill: () => Promise<void>;
  /** The number of the current process is known and its signal `PtyPid` is applied. Rejects if the wait for the number failed. */
  readonly pidReady: () => Promise<void>;
  /** The signal `PtyPid` of the generation is applied: whoever waits for its number goes on. */
  readonly pidApplied: (gen: number) => void;
  /** How many clients are subscribed. */
  readonly attached: () => number;
  /**
   * Подписать клиента: снимок экрана, следом — всё, что пришло после снимка.
   * Копия экрана разбирает вывод не сразу, поэтому снимок снимается в колбэке пустой записи:
   * к этому моменту разобран ровно весь вывод, пришедший до подписки, а более поздний придержан в held.
   */
  readonly attach: (peer: Peer, reqId: unknown) => void;
  readonly detach: (peer: Peer) => void;
  /** Output into the copy of the screen and to the subscribers. */
  readonly output: (d: string) => void;
  /** Вывод терминала целиком: 'text' — простой текст, 'ansi' — с цветами (как снимок). После разбора уже пришедшего вывода. */
  readonly read: (format?: string) => Promise<string>;
  /** The rows of the screen as text, without the empty rows at the end. */
  readonly lines: () => string[];
}

let attachSeq = 0;

export const makeTabShell = (d: ShellDeps): TabShell => {
  const { sid, screen, log } = d;
  // pty и pidReady меняются при пробуждении (start).
  let pty: PtyHandle | null = null;
  const proc = (): PtyHandle => {
    if (!pty) throw new Error(`терминал ${sid}: процесс не запущен`);
    return pty;
  };
  let ready: Promise<void> = Promise.resolve();
  /** Who waits for the number of the process of a generation (`pidReady`). */
  const pidWaits = new Map<number, () => void>();
  /** Подписчики на вывод. held — придержанный вывод, пока готовится снимок; null — вывод идёт сразу. */
  const subs = new Map<Peer, { held: string[] | null; attachId: number }>();

  const kill = (): Promise<void> =>
    d.tree.kill({
      sid,
      pid: proc().pid,
      ...d.window(),
      exited: () => proc().exited,
      close: () => proc().kill(),
    });

  const lines = (): string[] => {
    const rows = screen.lines();
    while (rows.length && !rows[rows.length - 1]) rows.pop();
    return rows;
  };

  /** Снимок для attach — вторым проходом очереди. */
  const sendSnapshot = (peer: Peer, reqId: unknown, attachId: number): void => {
    const sub = subs.get(peer);
    if (!sub || sub.attachId !== attachId) return peer.fail(reqId, 'подписка отменена');
    let replied = false;
    // Бросок здесь остановил бы копию экрана вкладки навсегда (t633): ошибку в журнал, клиенту — отказ.
    try {
      const snapshot = screen.snapshot();
      peer.reply(reqId, { sid, snapshot, ...d.size() });
      replied = true;
      for (const data of sub.held || []) peer.send({ ev: 'data', sid, data });
    } catch (e) {
      log(`терминал ${sid}: снимок для подписки не отправлен: ${(e as Error)?.stack || e}`);
      if (!replied) {
        subs.delete(peer);
        // соединение могло уже закрыться
        quiet(() => peer.fail(reqId, 'снимок не снят'));
      }
    }
    sub.held = null;
  };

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
      // Свой ли ещё этот pty, сверяется, когда сигнал применяется, а не когда пришёл: между ними вкладку могли разбудить.
      ready = p.pidReady.then(({ at }) => {
        const applied = gate<void>();
        pidWaits.set(gen, applied.open);
        d.post({ _tag: 'PtyPid', gen, at });
        return applied.wait;
      });
      p.onData((data: string) => d.post({ _tag: 'PtyOutput', gen, data }));
      // Остатки node-pty у вышедшего терминала закрывает infra/Pty.ts (t1752) — до этого обработчика.
      p.onExit((code) => d.post({ _tag: 'PtyExited', gen, code }));
    },
    pid: () => (pty ? pty.pid : 0),
    exited: () => (pty ? pty.exited : false),
    write: (data) => proc().write(data),
    writeQuiet: (data) => quiet(() => proc().write(data)),
    resize: (cols, rows) => proc().resize(cols, rows),
    kill,
    pidReady: () => ready,
    pidApplied: (gen) => {
      // The wait for the number ends for the process it was started for, the current one or not.
      const done = pidWaits.get(gen);
      pidWaits.delete(gen);
      done?.();
    },
    attached: () => subs.size,
    attach: (peer, reqId) => {
      const attachId = ++attachSeq;
      subs.set(peer, { held: [], attachId });
      // Два прохода очереди (t465): attach с новым размером зовёт resize, keepCursor ставит курсор записью ESC в своём колбэке,
      // и эта запись встаёт в очередь после первого прохода. Придержанное до первого прохода разберётся до второго — оно уже в снимке.
      screen.after(() => {
        const first = subs.get(peer);
        if (first && first.attachId === attachId) first.held = [];
        screen.after(() => sendSnapshot(peer, reqId, attachId));
      });
    },
    detach: (peer) => void subs.delete(peer),
    output: (data) => {
      screen.write(data);
      for (const [peer, sub] of subs) {
        if (sub.held) sub.held.push(data);
        else peer.send({ ev: 'data', sid, data });
      }
    },
    read: (format) => {
      const text = gate<string>();
      screen.after(() => {
        // Бросок здесь остановил бы копию экрана вкладки навсегда (t633) — ошибку в журнал, клиенту отказ.
        try {
          text.open(format === 'ansi' ? screen.snapshot() : lines().join('\n'));
        } catch (e) {
          log(`терминал ${sid}: вывод не прочитан: ${(e as Error)?.stack || e}`);
          text.fail(e);
        }
      });
      return text.wait;
    },
    lines,
  };
};
