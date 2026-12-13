// The daemon on Effect (plan 03 S3) as a program over services: the inbox, the dispatcher fiber and the handling of the
// commands. No `process`, `fs`, `net` or `http` here — they are behind the services of infra/. The entry point
// (main.ts) builds the real services and runs this program; a domain test runs the same program on test services.
import { Clock, Deferred, Effect, Exit, Fiber, FiberMap, Queue, Scope } from 'effect';
import * as ownRoot from '../src/own-root.ts';
import { createRefusalText, dirRefusal, refusalOf, spawnErrorText } from './core/create-refusal.ts';
import { line, type LineFacts, type LineMsg } from './core/line.ts';
import { thrown } from './core/thrown.ts';
import { openTab, type TabHandle } from './domain/Tab.ts';
import type { Tab } from './core/tab.ts';
import type { Peer } from './domain/TabShell.ts';
import { signalName, type TabSignal } from './core/tab-signal.ts';
import { onHook, type HookCtx } from './domain/hooks.ts';
import { TabRuntimes, type TabRuntime } from './domain/TabRuntime.ts';
import { DaemonConfig } from './infra/Config.ts';
import { HookFilesService } from './infra/HookFiles.ts';
import { HookServer } from './infra/HookServer.ts';
import { Host } from './infra/Host.ts';
import { Log } from './infra/Log.ts';
import { PipeServer, type ClientPort } from './infra/PipeServer.ts';
import { ProcessTree, TREE_KILL_MS } from './infra/ProcessTree.ts';
import { DaemonProbe } from './infra/Probe.ts';
import { Pty } from './infra/Pty.ts';
import { Screens } from './infra/Screen.ts';
import { asleep, closing, listed } from './core/life.ts';
import { TabFiles } from './infra/TabFiles.ts';
import { SessionStores } from './infra/SessionStore.ts';

interface Conn {
  /** The connection to the client (infra/PipeServer.ts). */
  readonly port: ClientPort;
  ready: boolean;
  role: string;
  name: string;
  /** The same connection as the terminal sees it (the subscription to the output). */
  peer: Peer;
}
type Signal =
  | { readonly _tag: 'Open'; readonly c: Conn }
  | { readonly _tag: 'Line'; readonly c: Conn; readonly msg: any }
  | { readonly _tag: 'Close'; readonly c: Conn }
  | { readonly _tag: 'Idle' }
  | { readonly _tag: 'Dir'; readonly c: Conn; readonly id: unknown; readonly msg: any; readonly st: string }
  | { readonly _tag: 'PidReady'; readonly c: Conn; readonly id: unknown; readonly s: TabHandle }
  | { readonly _tag: 'PidFail'; readonly c: Conn; readonly id: unknown; readonly s: TabHandle; readonly err: unknown }
  | { readonly _tag: 'Exited'; readonly s: TabHandle; readonly code: number; readonly lost: boolean }
  // Everything that changes a tab not from a client command (output and exit of the process, title, OSC 9, timer deadlines).
  | { readonly _tag: 'Tab'; readonly s: TabHandle; readonly sig: TabSignal }
  | { readonly _tag: 'Hook'; readonly source: string; readonly e: unknown; readonly tabKey: string }
  | { readonly _tag: 'Save' }
  | { readonly _tag: 'Look'; readonly what: 'sleep' | 'warm' };

const send = (c: Conn, msg: unknown): void => c.port.send(msg);
/** The reply to a request. A request without an id (key presses) waits for no reply. */
const reply = (c: Conn, id: unknown, data: object = {}): void => {
  if (id !== undefined) send(c, { id, ok: true, ...data });
};
const fail = (c: Conn, id: unknown, error: string): void => {
  if (id !== undefined) send(c, { id, ok: false, error });
};

/** The timer of a tab whose number of the process did not come: the limit of the wait for its exit (D-003). */
const NO_EXIT = 'no-exit';
/** The same limit as the wait for the number plus the check that the number is the tab's own (own-root.js). */
export const NO_EXIT_MS = ownRoot.PID_WAIT_MS + ownRoot.QUERY_MS;
/** The timer of a tab closed by the command `kill`: the limit of the wait for its exit (D-006). */
const CLOSED = 'closed';
/** D-010 (docs/answers-03-r26.md §3): the inbox is longer than this — the daemon falls behind; one journal line a minute. */
export const INBOX_WARN = 1000;
export const INBOX_WARN_EVERY_MS = 60000;
/**
 * The worst a tab may need to die: the wait for the number of its root, the check that the number is its own
 * (t141), the kill of the tree, and a second on top. The stop of the daemon waits that long for every tab too.
 */
export const CLOSED_MS = ownRoot.PID_WAIT_MS + ownRoot.QUERY_MS + TREE_KILL_MS + 1000;

/**
 * The daemon program. Everything it needs from outside comes as a service; `DaemonLive` (main.ts) gives the real
 * ones, `DaemonTest` (test/domain/harness.ts) the test ones. It ends when the daemon has stopped; leaving the process
 * is the job of the entry point.
 *
 * The order of the start is part of the contract and stays here, not in the layers: the legacy pipe check, taking the
 * pipe, and only then everything that writes to disk (the previous sessions, the key, the hook settings) — a second
 * daemon leaves before it touches the files of the working one.
 */
export const daemon = Effect.gen(function* () {
  const { log } = yield* Log;
  const host = yield* Host;
  const pipe = yield* PipeServer;
  const hookServer = yield* HookServer;
  const pty = yield* Pty;
  const screens = yield* Screens;
  const files = yield* TabFiles;
  const tree = yield* ProcessTree;
  const stores = yield* SessionStores;
  const tabRuntimes = yield* TabRuntimes;
  const hookFiles = yield* HookFilesService;
  const CONFIG = yield* DaemonConfig;
  const probe = yield* DaemonProbe;
  const IDLE_MS = CONFIG.idleMs;
  const SLEEP_ENV = CONFIG.sleepEnv;
  const WARM_MS = CONFIG.warmMs;
  const WARM_MAX_MS = CONFIG.warmMaxMs;
  const WARM_LOOK_MS = CONFIG.warmLookMs;
  const PROTOCOL_VERSION = host.protocolVersion;
  if (yield* pipe.legacyAlive) return 0;
  const key = host.key;
  const inbox = yield* Queue.unbounded<Signal>();
  // One source of time (plan 03 S5): the clock of Effect. The rules of the tabs read it through `now`, and the
  // timers of the daemon itself sleep on it — a test moves all of them with the TestClock.
  const clock = yield* Clock.Clock;
  const clockNow = (): number => clock.currentTimeMillisUnsafe();
  /**
   * The time of the turn (plan 03 S7): the dispatcher reads the clock once, before it applies a signal, and every rule
   * of a tab and of the hooks sees that one value — as `update(model, signal, now)` of the design note will. It is safe
   * since the signals of a tab are data: no code of a tab that reads the time runs outside a turn (what still runs
   * from a callback of the screen — the snapshot of an attach, `read`, the log file of a finished tab — reads no time).
   */
  let turnAt = clockNow();
  // D-010: when the daemon falls behind, one journal line says so, at most once a minute.
  let inboxWarnedAt = -Infinity;
  const now = (): number => turnAt;
  const scope = yield* Scope.make();
  const loops = yield* FiberMap.make<string>().pipe(Scope.provide(scope));
  const fork = yield* FiberMap.runtime(loops)<never>();
  // A fiber started from a callback runs with the services of the program — its scheduler above all — and not with
  // the defaults of `Effect.runFork` (docs/answers-03-r27.md §1.1): one daemon, one regime.
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  const stop = (name: string): void => void runFork(FiberMap.remove(loops, name));
  const stopped = yield* Deferred.make<void>();
  // One writer (docs/answers-03-s6b.md §3): these collections and the cells `sleepMin` and `shuttingDown` change only
  // in a turn of the dispatcher. The probe of the tests reports a write outside one as a defect.
  const clients = probe.set('clients', new Set<Conn>());
  const sessions = probe.map('handles', new Map<string, TabHandle>());
  /**
   * The records of the tabs (plan 03 S6b): the state of every tab whose lifetime is open, by its sid. A tab reads and
   * writes its record here, and only on the turn of the dispatcher.
   */
  const tabs = probe.map('tabs', new Map<string, Tab>());
  /** The lifetime of every tab that was started (plan 03 S4): closed when the tab is over. */
  const runtimes = probe.map('runtimes', new Map<TabHandle, TabRuntime>());
  /** The tabs the limit of D-003 ended: what their process still sends is dropped. */
  const capped = new WeakSet<TabHandle>();
  // What a tab keeps besides its record, summed over the tabs, for the probe (docs/answers-03-s6b.md §5): a daemon
  // that runs for days must come back to the same sizes when a tab is over or wakes up again.
  probe.size('timers', () => [...runtimes.values()].reduce((n, rt) => n + rt.timers.names().length, 0));
  probe.size('pid waits', () => [...sessions.values()].reduce((n, s) => n + s.shell.waits(), 0));
  probe.size('subscribers', () => [...sessions.values()].reduce((n, s) => n + s.shell.attached(), 0));
  // The looks that run now (docs/answers-03-r28.md §5): a threshold of sleep set to 0 must leave no look for sleep
  // behind. The save that waits for its term is a named loop too, but it comes and goes with every change.
  probe.size('looks', () => [...loops].filter(([name]) => name !== 'save').length);
  // Every tab whose end is decided has a limit running (docs/answers-03-r23.md §2): a tab that is closed, or that
  // left the list because its start failed, and still has its lifetime, waits for its exit under one of the limit
  // timers (D-003, D-006). Without one its Scope and its pty could be held for ever. Not at the stop of the
  // daemon: the stop has its own limit.
  probe.rule('конец вкладки решён, а предела нет', () =>
    shuttingDown
      ? []
      : [...runtimes]
          .filter(([s]) => closing(s.tab.life) || sessions.get(s.sid) !== s)
          .filter(([, rt]) => !rt.timers.names().some((n) => n === CLOSED || n === NO_EXIT))
          .map(([s]) => `терминал ${s.sid}`),
  );
  const hookToken = host.hookToken;
  const emit = (sig: Signal): void => void Queue.offerUnsafe(inbox, sig);
  const broadcast = (msg: unknown): void => {
    for (const c of clients) if (c.ready) send(c, msg);
  };
  // sessions.json — infra/SessionStore.ts; the deadline of a delayed write arrives as the Save signal in the common inbox.
  const store = stores.make({
    list: () => [...sessions.values()].map((x) => x.tab.desc),
    // The store is also called from its own timer, outside a turn: it reads the clock itself.
    now: clockNow,
    schedule: (ms) => {
      fork('save', Effect.sleep(ms).pipe(Effect.andThen(Effect.sync(() => emit({ _tag: 'Save' })))));
      return () => stop('save');
    },
  });
  const saveSessions = store.save;
  const flushSessions = store.flush;
  let shuttingDown = false;
  let idle: Fiber.Fiber<unknown, unknown> | null = null;

  /**
   * The answers of the long commands — `read`, the snapshot of `attach`, the check of the Codex hook — are written
   * where the result comes, not in a turn (docs/answers-03-s6b.md §2: a snapshot that went through the inbox could
   * reach the window after `data` that follows it). They write to sockets only. A throw there must not be lost or
   * stop anything: the answers of `read` and of the hook check go through `late` — the line of a turn that failed,
   * and the daemon goes on; the snapshot has the guard of the screen (infra/Screen.ts, t633) with its own line.
   */
  const late =
    <A extends unknown[]>(f: (...a: A) => void) =>
    (...a: A): void => {
      try {
        f(...a);
      } catch (e) {
        log(`необработанная ошибка: ${(e as Error)?.stack || e}`);
      }
    };
  // Node callbacks only put signals into the inbox; one fiber below applies them in order.
  const taken = yield* pipe.listen((port) => {
    const c: Conn = { port, ready: false, role: '', name: '', peer: null as unknown as Peer };
    c.peer = {
      send: (m) => send(c, m),
      reply: (i, extra) => reply(c, i, extra),
      fail: (i, error) => fail(c, i, error),
    };
    Queue.offerUnsafe(inbox, { _tag: 'Open', c });
    return {
      line: (msg) => void Queue.offerUnsafe(inbox, { _tag: 'Line', c, msg }),
      close: () => void Queue.offerUnsafe(inbox, { _tag: 'Close', c }),
    };
  });
  if (taken === 'busy') return 0;

  // The receiver of hook events — infra/HookServer.ts; an event goes as a signal into the common inbox. No port given — the daemon runs without hooks.
  const hookPort = yield* hookServer.listen((source, e, tabKey) => emit({ _tag: 'Hook', source, e, tabKey }));
  const hookCtx: HookCtx = { sessions, log, files };

  // The descriptions left by the previous daemon (reboot, crash) are not overwritten: the window offers to bring the tabs back from them.
  store.keepPrevious();
  // D-013: the dispatcher, which answers hello, starts only after the key is on disk. A key that cannot be written
  // (retries in Host.writeKey) ends the daemon here with code 1: the pipe is freed and a window starts another one
  // (D-002). Before the fix such a daemon served for minutes and refused every window (the window showed that the daemon did not accept the channel key).
  const wrote = host.writeKey(key);
  if (wrote.fail) {
    log(`не записал ключ канала ${wrote.fail} — окна не подключатся — выхожу`);
    pipe.close();
    hookServer.close();
    return 1;
  }
  // Journal only: so that a day of the soak shows whether the retry was ever needed.
  if (wrote.tries > 1) log(`ключ канала записан с ${wrote.tries}-й попытки (${wrote.code})`);
  log(`слушаю ${host.pipeName}, версия договора ${PROTOCOL_VERSION}; ${host.about}`);
  for (const file of host.missingScripts()) log(`нет файла ${file} — хуки с ним не заработают`);
  // Only the daemon that took the pipe writes the settings file — a surplus daemon leaves earlier and does not touch the file of the working one.
  /** The path for claude --settings and the -c flags of the Codex hook (t777); given to clients in the reply to hello. */
  const hooksSettings = hookPort ? hookFiles.writeHooksSettings(hookPort) : '';
  const codexHookArgs = hookPort ? hookFiles.makeCodexHookArgs() : [];
  log(
    hookPort
      ? `приёмник хуков: 127.0.0.1:${hookPort}, файл настроек ${hooksSettings || 'не записан'}`
      : 'приёмника хуков нет — Claude без хуков',
  );
  // Sleep and warm-up: the timers only put a signal into the inbox, the dispatcher fiber looks at the tabs.
  let sleepMin = SLEEP_ENV === null ? 60 : SLEEP_ENV;
  /** How often to look for tabs to put to sleep: a quarter of the threshold, from 5 to 30 s. Threshold 0 — do not look. */
  const planSleep = (): void => {
    stop('sleep-look');
    if (sleepMin > 0)
      fork(
        'sleep-look',
        Effect.forever(
          Effect.sleep(Math.min(30000, Math.max(5000, (sleepMin * 60000) / 4))).pipe(
            Effect.andThen(Effect.sync(() => emit({ _tag: 'Look', what: 'sleep' }))),
          ),
        ),
      );
  };
  planSleep();
  fork(
    'warm-look',
    Effect.forever(
      Effect.sleep(WARM_LOOK_MS).pipe(Effect.andThen(Effect.sync(() => emit({ _tag: 'Look', what: 'warm' })))),
    ),
  );
  host.serving();

  /** The client of the tray icon by the clock (t2116) does not count: it only looks at the list and leaves together with the daemon. */
  const checkIdle = Effect.gen(function* () {
    const isIdle = sessions.size === 0 && ![...clients].some((c) => c.role !== 'tray');
    if (isIdle && !idle && !shuttingDown) {
      idle = yield* Effect.forkChild(
        Effect.sleep(IDLE_MS).pipe(Effect.andThen(Effect.sync(() => Queue.offerUnsafe(inbox, { _tag: 'Idle' })))),
      );
    } else if (!isIdle && idle) {
      yield* Fiber.interrupt(idle);
      idle = null;
    }
  });

  /** The pipe goes first: otherwise a new window that connects during the stop would get the "channel to the daemon is closed" error. */
  const shutdown = Effect.gen(function* () {
    if (shuttingDown) return;
    probe.write('stopping');
    shuttingDown = true;
    pipe.close();
    hookServer.close();
    // Before kill: after it the terminals leave the list, and the descriptions must stay for the reboot.
    flushSessions();
    // terminate comes after pidReady (t1013): without the number it stops only the console. One failure does not drop the others.
    const down = (s: TabHandle): Effect.Effect<void> =>
      Deferred.await(s.shell.pidKnown()).pipe(
        Effect.ignore,
        Effect.andThen(
          Effect.promise(async () => {
            try {
              await s.shell.kill();
            } catch (e) {
              log(`терминал ${s.sid}: остановка дерева упала — ${((e as Error) && (e as Error).stack) || e}`);
            }
          }),
        ),
      );
    const closing = [...sessions.values()];
    for (const c of clients) c.port.end();
    // Every tab is closed here, in this turn: its record is written by the dispatcher, as every other one. The tree
    // is killed by a fiber of the tab, started at once: a tab whose number is known has its tree killed in this
    // turn too, right after the connections are ended; the others — when their number comes.
    for (const s of closing)
      yield* Effect.try({ try: () => s.close(), catch: thrown }).pipe(
        Effect.catch(({ cause: e }) =>
          Effect.sync(() =>
            log(`терминал ${s.sid}: остановка дерева упала — ${((e as Error) && (e as Error).stack) || e}`),
          ),
        ),
      );
    const trees: Fiber.Fiber<void>[] = [];
    for (const s of closing) trees.push(yield* Effect.forkChild(down(s), { startImmediately: true }));
    // The exit comes only after taskkill: it is a child of the daemon and dies with the daemon's exit before it reaches the grandchildren (t72).
    // The ceiling is the sum of the worst waits of one terminal: the number of the root, the check of the number (t141), taskkill.
    const cap = Effect.sleep(CLOSED_MS);
    // The wait is not in the dispatcher fiber: the PidReady and Exited signals are applied during the stop too, as in the previous daemon.
    yield* Effect.forkChild(
      Effect.race(Fiber.awaitAll(trees), cap).pipe(Effect.andThen(Deferred.succeed(stopped, undefined))),
    );
  });

  /** A failure while waiting for the number (t1027): without this the request would stay unanswered and the terminal would stay in sessions. */
  const onPidFail = (c: Conn, id: unknown, s: TabHandle, err: unknown): Effect.Effect<void> =>
    Effect.gen(function* () {
      log(`терминал ${s.sid}: create не закончен — ${(err as Error)?.stack || err}`);
      if (sessions.get(s.sid) === s && !shuttingDown) {
        sessions.delete(s.sid);
        saveSessions();
        void s.terminate();
        // D-003: the exit of such a tab may never come. It gets a limit — a timer of the tab, so an exit that comes
        // first ends it with the tab.
        runtimes.get(s)?.timers.start(NO_EXIT, NO_EXIT_MS);
        yield* checkIdle;
      }
      fail(c, id, 'терминал не запустился: внутренняя ошибка демона, попробуйте открыть вкладку ещё раз');
    });

  /** The terminal is open: the number of the root is visible (t909) — the journal line, the broadcast of created and the reply to create. */
  const onPidReady = (c: Conn, id: unknown, s: TabHandle): Effect.Effect<void> =>
    Effect.gen(function* () {
      // The daemon is stopping: shutdown kills the tree, and it waits for the same pidReady (t1013).
      if (shuttingDown) {
        log(`терминал ${s.sid}: номер ${s.shell.pid() || 'не появился'} уже при остановке демона — не открываю`);
        return fail(c, id, 'демон останавливается: терминал не открыт');
      }
      if (!s.shell.pid()) {
        log(`терминал ${s.sid} не запустился: ${s.tab.desc.file} в ${s.tab.desc.cwd} — консоль не подключилась`);
        if (sessions.get(s.sid) === s) {
          sessions.delete(s.sid);
          saveSessions();
          void s.terminate();
          // D-003: a tab without a console may never get an exit either. The same limit.
          runtimes.get(s)?.timers.start(NO_EXIT, NO_EXIT_MS);
          yield* checkIdle;
        }
        return fail(c, id, 'терминал не запустился: консоль не подключилась, попробуйте открыть вкладку ещё раз');
      }
      // The number is there, but the terminal has already exited (Exited removed the record): nothing to open.
      if (sessions.get(s.sid) !== s) {
        log(
          `терминал ${s.sid} вышел раньше, чем ушёл ответ на create: ${s.tab.desc.file} в ${s.tab.desc.cwd}, pid ${s.shell.pid()}`,
        );
        return fail(c, id, 'терминал вышел сразу после запуска');
      }
      s.send({ _tag: 'PidKnown' });
      log(`открыл терминал ${s.sid}: ${s.tab.desc.file} в ${s.tab.desc.cwd}, pid ${s.shell.pid()}`);
      broadcast({ ev: 'created', session: s.info() });
      reply(c, id, { session: s.info() });
    });

  /**
   * D-003 (plan 03 S7.8, docs/answers-03-s7.md §3): the wait for the number of the process failed, the tab was closed
   * and its exit did not come within the limit. The tab is over: one line in the journal, its lifetime is closed —
   * that kills what can be killed and gives up the console. Nothing is told to the windows: they never got `created`
   * for this tab. The lifetime is closed outside the dispatcher: a kill of the tree that hangs must not stop the daemon.
   */
  const onNoExit = (s: TabHandle): Effect.Effect<void> =>
    Effect.gen(function* () {
      const rt = runtimes.get(s);
      // No lifetime: the exit came first and ended the tab.
      if (!rt) return;
      // The tab never got a console (its number is 0), or the wait for its number failed.
      log(
        s.shell.pid()
          ? `терминал ${s.sid}: выхода нет ${NO_EXIT_MS} мс после сбоя ожидания номера — вкладка закрыта, её процесс и консоль отпущены`
          : `терминал ${s.sid}: консоль не подключилась, выхода нет ${NO_EXIT_MS} мс — вкладка закрыта, её консоль отпущена`,
      );
      capped.add(s);
      s.send({ _tag: 'End', code: 0, state: 'exited' });
      runtimes.delete(s);
      s.over();
      yield* Effect.forkChild(rt.close);
    });

  /**
   * D-006: a tab closed by the command `kill` whose exit does not come. In legacy nothing limited that wait: the
   * tab stayed in `list` for ever and a window that opened showed it again. When the limit is due the tab ends as
   * one whose exit event was lost (D-004): `exit` to the windows, out of `list` and `sessions.json`, the lifetime
   * closed outside the dispatcher — that kills the tree once more. The journal names the process that may still run.
   */
  const onClosedLimit = (s: TabHandle): Effect.Effect<void> =>
    Effect.suspend(() => {
      // No lifetime: the exit came first and ended the tab. The daemon stops: the descriptions stay for the next
      // start, and the stop has its own limit.
      if (!runtimes.get(s) || shuttingDown) return Effect.void;
      log(
        `терминал ${s.sid}: закрыт, а выхода нет ${CLOSED_MS} мс — вкладка закрыта, её процесс мог остаться: pid ${s.shell.pid() || 'неизвестен'}`,
      );
      return onExited(s, 0, true);
    });

  /** The command `kill`: the tab goes to `closing`, its tree is killed, and the wait for its exit gets a limit (D-006). */
  const closeTab = (s: TabHandle): void => {
    const entering = !closing(s.tab.life);
    void s.terminate();
    if (entering) runtimes.get(s)?.timers.start(CLOSED, CLOSED_MS);
  };

  /** The terminal is over: remove its record, close the copy of its screen, send `exit` to the windows. */
  const onExited = (s: TabHandle, code: number, lost: boolean): Effect.Effect<void> =>
    Effect.gen(function* () {
      // D-007: the tab is over already — it ended at a limit (D-003, D-004, D-006), and this is the exit event of its
      // process, or a second one. Nothing is told and nothing is saved again.
      if (s.tab.life._tag === 'exited') {
        s.send({ _tag: 'End', code, state: 'exited' });
        return;
      }
      // D-004: the rule that gave up the wait for the exit event has written its own line.
      if (!lost) log(`терминал ${s.sid} ${asleep(s.tab.life) ? 'закрыт спящим' : 'вышел'}, код ${code}`);
      // The state is `error` only for Claude, Codex (and credits) tabs with a non-zero code that were not closed; all others are `exited`.
      const kind = (s.tab.desc.meta || {}).kind;
      const known = kind === 'claude' || kind === 'codex' || kind === 'credits';
      const state = known && code !== 0 && !closing(s.tab.life) ? 'error' : 'exited';
      sessions.delete(s.sid);
      s.send({ _tag: 'End', code, state });
      // The tab is over: its Scope ends, and with it every timer the tab still had.
      const rt = runtimes.get(s);
      if (rt) {
        runtimes.delete(s);
        s.over();
        if (lost) {
          // As in D-003: what the process still does is not told to anybody, and the lifetime is closed outside the
          // dispatcher.
          capped.add(s);
          yield* Effect.forkChild(rt.close);
        } else yield* rt.close;
      }
      // D-007: no `data` of the tab after its `exit`. At a limit the process may still run and print; in legacy a tab
      // ended only on the real exit, so its followers were never removed.
      s.shell.detachAll();
      broadcast({ ev: 'exit', sid: s.sid, code, state });
      // When the daemon stops the descriptions stay: the tabs can be brought back from them after a reboot.
      if (!shuttingDown) saveSessions();
      yield* checkIdle;
    });

  /**
   * A tab waits for the number of its new process (it woke up). The wait that fails had no handler before either:
   * the journal got the line of an unhandled error, and it still does.
   */
  const whenPid = (known: Deferred.Deferred<void, unknown>, then: () => void): void =>
    void runFork(
      Deferred.await(known).pipe(
        Effect.match({
          onSuccess: then,
          onFailure: (e) => log(`необработанная ошибка: ${((e as Error) && (e as Error).stack) || e}`),
        }),
      ),
    );
  const tabOf = (sid: unknown): TabHandle => {
    const s = sessions.get(sid as string);
    if (!s) throw new Error(`нет терминала ${sid}`);
    return s;
  };
  /** What the daemon knows at this turn, for a line of a client (core/line.ts). */
  const lineFacts = (): LineFacts => ({
    now: now(),
    version: PROTOCOL_VERSION,
    key,
    pid: host.pid,
    hooksSettings,
    codexHookArgs,
    stopping: shuttingDown,
    sleepMin,
    sleepEnv: SLEEP_ENV,
    defaultCwd: () => host.defaultCwd(),
    home: host.home,
    tab: (sid) => {
      const s = sessions.get(sid as string);
      return s && { tab: tabs.get(s.sid)!, info: s.info };
    },
    listed: () => [...sessions.values()].filter((x) => listed(x.tab.life)).map((x) => x.info()),
  });
  /**
   * A line of a client: one step of core/line.ts, then its commands in the order it gave them — the one interpreter
   * of the commands of a line. A command that throws ends the list (the caller answers with the "daemon error" reply).
   */
  const onLine = (c: Conn, m: LineMsg): Effect.Effect<void> =>
    Effect.gen(function* () {
      const step = line({ ready: c.ready, role: c.role, name: c.name }, m, lineFacts());
      c.ready = step.client.ready;
      c.role = step.client.role;
      c.name = step.client.name;
      for (const k of step.commands) {
        switch (k._tag) {
          case 'Reply':
            reply(c, k.id, k.data);
            break;
          case 'Fail':
            fail(c, k.id, k.error);
            break;
          case 'Send':
            send(c, k.msg);
            break;
          case 'End':
            c.port.end();
            break;
          case 'Log':
            log(k.line);
            break;
          case 'CheckIdle':
            yield* checkIdle;
            break;
          case 'Tab':
            tabOf(k.sid).send(k.msg);
            break;
          case 'CheckDir': {
            const { id, msg } = k;
            yield* Effect.forkChild(
              Effect.promise(() => host.dirState(msg.cwd)).pipe(
                Effect.andThen((st) => Effect.sync(() => emit({ _tag: 'Dir', c, id, msg, st }))),
                // The check itself broke (a network path with a NUL in it: the child process cannot be started).
                // As in legacy: the line of an unhandled error, no answer to this `create`, the daemon goes on.
                Effect.catchDefect((e) => Effect.sync(() => log(`необработанная ошибка: ${(e as Error)?.stack || e}`))),
              ),
            );
            break;
          }
          case 'Read': {
            const { id } = k;
            void tabOf(k.sid)
              .shell.read(k.format)
              .then(
                late((text) => reply(c, id, { text })),
                late(() => fail(c, id, 'вывод не прочитан')),
              );
            break;
          }
          case 'Attach':
            tabOf(k.sid).shell.attach(c.peer, k.id);
            break;
          case 'Detach':
            tabOf(k.sid).shell.detach(c.peer);
            break;
          case 'Persist':
            saveSessions();
            break;
          case 'Broadcast':
            broadcast(k.msg);
            break;
          case 'Kill':
            closeTab(tabOf(k.sid));
            break;
          case 'EndAsleep':
            yield* onExited(tabOf(k.sid), 0, false);
            break;
          case 'SleepMin':
            probe.write('sleepMin');
            sleepMin = k.min;
            planSleep();
            break;
          case 'CheckCodexHook': {
            const { id } = k;
            void hookFiles.codexHookCheck(codexHookArgs, k.file, [...k.pre], k.cwd, k.again).then(
              late((r) => reply(c, id, { args: r.args, check: r })),
              late((e) => fail(c, id, String(e))),
            );
            break;
          }
          case 'Shutdown':
            yield* shutdown;
            break;
          // A continuation: back to `line` at once, before the next command of the list.
          case 'Next':
            yield* onLine(c, k.msg);
            break;
        }
      }
    });

  const apply = (sig: Signal): Effect.Effect<void> => {
    switch (sig._tag) {
      case 'Open':
        clients.add(sig.c);
        return checkIdle;
      case 'Close':
        clients.delete(sig.c);
        for (const s of sessions.values()) s.shell.detach(sig.c.peer);
        return checkIdle;
      case 'Idle':
        idle = null;
        if (sessions.size > 0 || [...clients].some((c) => c.role !== 'tray')) return Effect.void;
        log('нет ни терминалов, ни окон — выхожу');
        return shutdown;
      case 'Hook':
        return Effect.sync(() => onHook(hookCtx, sig.source, sig.e, sig.tabKey));
      case 'Save':
        store.fire();
        return Effect.void;
      case 'Dir': {
        const { c, id, msg, st } = sig;
        const refused = dirRefusal(shuttingDown, st, msg.cwd);
        if (refused) return Effect.sync(() => fail(c, id, createRefusalText(refused)));
        return Effect.gen(function* () {
          let made: TabHandle | null = null;
          // The timers of the tab post into the inbox as signals of this tab; none can be due before the tab exists.
          const rt = yield* tabRuntimes.make((name, token) => {
            if (made) emit({ _tag: 'Tab', s: made, sig: { _tag: 'TimerFired', name, token } });
          }, log);
          // `openTab` is plain code that throws its refusal; the tab that was not made gives its runtime back.
          const opened = yield* Effect.try({
            try: () =>
              openTab(msg, {
                tabs,
                whenPid,
                wrote: probe.write,
                pty,
                screens,
                files,
                log,
                tree,
                hookToken,
                hookPort: () => (hookPort ? String(hookPort) : ''),
                now,
                timers: rt.timers,
                onClose: rt.onClose,
                onExit: (x, code, lost) => emit({ _tag: 'Exited', s: x, code, lost }),
                post: (x, sig) => emit({ _tag: 'Tab', s: x, sig }),
                broadcast,
                saveSessions,
                shuttingDown: () => shuttingDown,
                alive: (x) => sessions.get(x.sid) === x,
                sleepMin: () => sleepMin,
                warmMs: WARM_MS,
                warmMaxMs: WARM_MAX_MS,
                spawnError: spawnErrorText,
                all: () => sessions.values(),
              }),
            catch: thrown,
          }).pipe(Effect.match({ onSuccess: (tab) => ({ tab }), onFailure: ({ cause }) => ({ refused: cause }) }));
          if ('refused' in opened) {
            yield* rt.close;
            return fail(c, id, createRefusalText(refusalOf(opened.refused)));
          }
          const s = opened.tab;
          made = s;
          runtimes.set(s, rt);
          sessions.set(s.sid, s);
          saveSessions();
          yield* Effect.forkChild(
            Deferred.await(s.shell.pidKnown()).pipe(
              Effect.match({
                onSuccess: () => emit({ _tag: 'PidReady', c, id, s }),
                onFailure: (err) => emit({ _tag: 'PidFail', c, id, s, err }),
              }),
            ),
          );
          yield* checkIdle;
        });
      }
      case 'PidReady':
        return onPidReady(sig.c, sig.id, sig.s);
      case 'PidFail':
        return onPidFail(sig.c, sig.id, sig.s, sig.err);
      case 'Look':
        return Effect.sync(() => {
          if (shuttingDown) return;
          for (const x of sessions.values()) {
            try {
              x.send({ _tag: sig.what === 'sleep' ? 'MaySleep' : 'MayWarm' });
            } catch (e) {
              log(
                `терминал ${x.sid}: проверка ${sig.what === 'sleep' ? 'сна' : 'прогрева'} упала: ${(e as Error)?.stack || e}`,
              );
            }
          }
        });
      case 'Exited':
        return onExited(sig.s, sig.code, sig.lost);
      case 'Tab':
        if (sig.sig._tag === 'TimerFired' && sig.sig.name === NO_EXIT) return onNoExit(sig.s);
        if (sig.sig._tag === 'TimerFired' && sig.sig.name === CLOSED) return onClosedLimit(sig.s);
        // After the limit of D-003 the process may still print and exit: the tab is over, that is not told to anybody.
        if (capped.has(sig.s)) return Effect.void;
        return Effect.sync(() => {
          try {
            sig.s.apply(sig.sig);
          } catch (e) {
            log(`терминал ${sig.s.sid}: сигнал ${signalName(sig.sig)} упал: ${(e as Error)?.stack || e}`);
          }
        });
      case 'Line':
        return onLine(sig.c, { _tag: 'Line', msg: sig.msg }).pipe(
          Effect.catchDefect((e) =>
            Effect.sync(() => {
              log(`ошибка в команде ${sig.msg && sig.msg.cmd}: ${(e as Error)?.stack || e}`);
              fail(sig.c, sig.msg && sig.msg.id, 'ошибка демона');
            }),
          ),
        );
    }
  };

  yield* checkIdle;
  /**
   * A bug must not stop the dispatcher (design note §7a [B]): a defect in the handling of one signal is logged as the
   * old daemon logs an unhandled error after the start (t116) and the next signal is taken. Without this the single
   * fiber would end and the daemon would hang with every tab in it.
   */
  const guarded = (sig: Signal): Effect.Effect<void> =>
    Effect.suspend(() => {
      probe.enter();
      turnAt = clockNow();
      const waiting = Queue.sizeUnsafe(inbox);
      probe.inbox(waiting);
      if (waiting > INBOX_WARN && turnAt - inboxWarnedAt >= INBOX_WARN_EVERY_MS) {
        inboxWarnedAt = turnAt;
        log(`очередь демона: ${waiting} сигналов ждут разбора — демон не успевает`);
      }
      return apply(sig);
    }).pipe(
      Effect.ensuring(Effect.sync(probe.leave)),
      Effect.catchDefect((e) => Effect.sync(() => log(`необработанная ошибка: ${(e as Error)?.stack || e}`))),
    );
  // The dispatcher (design note §7a). It is woken by a microtask after the callback that put a signal into the inbox
  // (infra/Scheduler.ts), applies every signal that is there, and gives the event loop back only when the inbox is
  // empty: `Queue.take` suspends the fiber. `disableYield`: `Effect.forever` otherwise runs a `yieldNow` after EVERY
  // signal. Nothing else gives the loop back — the budget of operations of Effect is a microtask too — so a signal
  // whose handling always posts another one would hang the daemon: every loop of daemon/next is listed with what it
  // waits on (test/unit/layers.test.mts), and the harness of the domain tests limits one drain.
  yield* Effect.forkChild(Effect.forever(Queue.take(inbox).pipe(Effect.flatMap(guarded)), { disableYield: true }));
  yield* Deferred.await(stopped);
  // The looks and a pending save end with the daemon.
  yield* Scope.close(scope, Exit.void);
  // As in the previous daemon: leave 0.5 s after the stop, so that the replies reach the clients.
  yield* Effect.sleep(500);
  return 0;
});
