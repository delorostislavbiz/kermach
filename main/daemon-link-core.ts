// DaemonLink (Migration 04 S7, docs/main-design.md §6): the link of the main process to the terminal daemon, on Effect.
// It takes over from daemon/client.js the start of the daemon and its waits (ensureDaemon, connectSettled, the hello
// timeout), and all of the old main/daemon-link.js: the first connection, the poll after a break, ensure, onClient,
// stop. And the t1220 hello retry of main.js (ensureLogged), as start().
// No pipe, no process and no file here: the wire is the port DaemonWire, the start of a daemon the port DaemonStarter
// (live: main/daemon-wire.ts; scripted: test/main-domain/). Time is the Effect clock, so the domain tests run on
// TestClock.
// What must not change, and does not: the frames (the wire client of main/daemon-wire.ts speaks as daemon/client.js
// does), the order of the waits and the journal lines, the error texts and codes callers match by regex.
import { Clock, Context, Data, Effect, Exit, Fiber, Scope } from 'effect';
import { failureOf, raise, watch } from './main-clock.ts';

/** The hello answer limit (t2022): as ANSWER_MS of daemon/client.js; test/unit/main-daemon-wire.test.mts compares them. */
export const ANSWER_MS = 15000;
/** D-002: when the daemon is started again, ms after the first start, while nobody listens. */
export const RESTART_AT = [3000, 6000] as const;
/** D-014: how long a start is waited for in all, ms after the first start. */
export const START_WAIT_MS = 30000;
/** connectSettled: tries while a daemon is leaving or writing its key, 100 ms apart (t198, t275). */
const SETTLE_TRIES = 50;
const STEP_MS = 100;
/** The poll after a break: for the first 30 s once a second, then every 5 s (t125). */
export const POLL_FAST_MS = 1000;
export const POLL_SLOW_MS = 5000;
export const POLL_FAST_FOR_MS = 30000;
/** Other poll errors (not a contract version) go to the journal no more often than once a minute (t209). */
export const POLL_ERROR_LOG_MS = 60000;
/** How many more times start() asks a daemon that took the connection but did not answer hello (t1220, D-014). */
export const HELLO_RETRIES = 2;
/** The contract version of the client (daemon/protocol.js PROTOCOL_VERSION). */
export const PROTOCOL_VERSION = 1;

// ---- The typed errors (§6.3). Each keeps today's message and code: callers and the journal match them. ----

export class DaemonClosed extends Data.TaggedError('DaemonClosed')<{}> {}
export class RequestTimeout extends Data.TaggedError('RequestTimeout')<{ readonly cmd: string; readonly ms: number }> {}
export class VersionMismatch extends Data.TaggedError('VersionMismatch')<{
  readonly v: unknown;
  readonly mine: number;
}> {}
export class KeyRefused extends Data.TaggedError('KeyRefused')<{}> {}
/** The daemon refused hello with a text of its own. */
export class DaemonRefused extends Data.TaggedError('DaemonRefused')<{ readonly reply: { readonly error: string } }> {}
/** No daemon file to start (daemon/client.js daemonEntry): its own text, code 'nodaemon'. */
export class NoDaemonFile extends Data.TaggedError('NoDaemonFile')<{ readonly text: string }> {}
/** The start threw something else: the facade rejects with that very error. */
export class StartFailed extends Data.TaggedError('StartFailed')<{ readonly error: unknown }> {}
export class StartTimeout extends Data.TaggedError('StartTimeout')<{ readonly ms: number }> {}
export class Stopped extends Data.TaggedError('Stopped')<{}> {}

export type ConnectError = DaemonClosed | RequestTimeout | VersionMismatch | KeyRefused | DaemonRefused;
export type LinkError = ConnectError | NoDaemonFile | StartFailed | StartTimeout | Stopped;

/** The text of an error, as daemon/client.js and main/daemon-link.js wrote it. */
export function textOf(e: LinkError): string {
  switch (e._tag) {
    case 'DaemonClosed':
      return 'канал к демону закрыт';
    case 'RequestTimeout':
      return `демон не ответил за ${Math.round(e.ms / 1000)} с`;
    case 'VersionMismatch':
      return `у демона версия договора ${String(e.v)}, у клиента ${e.mine}`;
    case 'KeyRefused':
      return 'демон не принял ключ канала';
    case 'DaemonRefused':
      return e.reply.error;
    case 'NoDaemonFile':
      return e.text;
    case 'StartFailed':
      return String((e.error as { message?: unknown } | undefined)?.message ?? e.error);
    case 'StartTimeout':
      return `демон не ответил за ${e.ms / 1000} с`;
    case 'Stopped':
      return 'программа выходит, демон не поднимается';
  }
}

/** The code of an error, where today's had one. */
export function codeOf(e: LinkError): string | undefined {
  switch (e._tag) {
    case 'RequestTimeout':
      return 'timeout';
    case 'VersionMismatch':
      return 'version';
    case 'KeyRefused':
      return 'key';
    case 'NoDaemonFile':
      return 'nodaemon';
    case 'StartFailed':
      return (e.error as { code?: string } | undefined)?.code;
    default:
      return undefined;
  }
}

/**
 * The plain Error a caller gets, with today's message and code (and `cmd` of a timeout, `reply` of a refusal), as
 * daemon/client.js made them: `${e}` is «Error: <text>», and `e.code === 'timeout'` holds.
 */
export function toError(e: LinkError): Error {
  if (e._tag === 'StartFailed' && e.error instanceof Error) return e.error;
  const err: Error & { code?: string; cmd?: string; reply?: unknown } = new Error(textOf(e));
  const code = codeOf(e);
  if (code) err.code = code;
  if (e._tag === 'RequestTimeout') err.cmd = e.cmd;
  if (e._tag === 'DaemonRefused') err.reply = e.reply;
  return err;
}

// ---- The ports ----

/** What the link holds and hands out: the wire client (main/daemon-wire.ts DaemonClient). */
export interface LinkClient {
  daemonPid: number;
  hooksSettings: string;
  codexHookArgs: string[];
  spawnedVia: string;
  close(): void;
  on(event: 'close', fn: () => void): unknown;
  setMaxListeners(n: number): unknown;
}

export interface HelloFields {
  readonly v: number;
  readonly role: string;
  readonly name: string;
  readonly key: string;
}

/** The hello answer's fields the link reads. */
export interface HelloReply {
  readonly pid?: unknown;
  readonly hooksSettings?: unknown;
  readonly codexHookArgs?: unknown;
}

/** How a hello failed on the wire: the channel closed, or the daemon answered with an error. */
export type HelloFailure =
  | { readonly _tag: 'closed' }
  | { readonly _tag: 'reply'; readonly reply: Record<string, unknown> };

/** A connected socket before hello. */
export interface Opened {
  readonly client: LinkClient;
  /** hello without a timer of its own: the link puts the Effect timeout on it. */
  readonly hello: (fields: HelloFields) => Effect.Effect<HelloReply, HelloFailure>;
  /** The soft close (end): what client.js does on any hello failure. */
  readonly close: () => void;
  /** The hard close: a hung daemon does not read the channel, so `end` would not reach it (t2022). */
  readonly destroy: () => void;
}

export interface DaemonWireApi {
  /** The pipes in order: PIPE, then LEGACY_PIPE when there is one. */
  readonly pipes: readonly string[];
  /** The channel key, read on every connection (t275). */
  readonly readKey: () => string;
  /** Connects a pipe. null — no listener. */
  readonly open: (pipe: string) => Effect.Effect<Opened | null>;
}
export class DaemonWire extends Context.Service<DaemonWire, DaemonWireApi>()('kermach/main/DaemonWire') {}

export interface DaemonStarterApi {
  /** Starts a daemon apart from this process. The way it was started: 'rundll32' or «напрямую». */
  readonly spawn: Effect.Effect<string, NoDaemonFile | StartFailed>;
}
export class DaemonStarter extends Context.Service<DaemonStarter, DaemonStarterApi>()('kermach/main/DaemonStarter') {}

/** The journal of the link. */
export class LinkLog extends Context.Service<LinkLog, { readonly log: (msg: string) => void }>()(
  'kermach/main/LinkLog',
) {}

// ---- Connecting (daemon/client.js connect, connectSettled, ensureDaemon) ----

export interface Hello {
  readonly role: string;
  readonly name: string;
}

/** connectTo of client.js: one pipe, hello with the ANSWER_MS limit on the Effect clock. null — no daemon there. */
const connectOne = (wire: DaemonWireApi, pipe: string, o: Hello): Effect.Effect<LinkClient | null, ConnectError> =>
  Effect.gen(function* () {
    const opened = yield* wire.open(pipe);
    if (!opened) return null;
    const answer = yield* Effect.exit(
      opened.hello({ v: PROTOCOL_VERSION, role: o.role, name: o.name, key: wire.readKey() }).pipe(
        Effect.mapError((f): ConnectError => {
          if (f._tag === 'closed') return new DaemonClosed();
          const reply = f.reply;
          if (reply.error === 'version') return new VersionMismatch({ v: reply.v, mine: PROTOCOL_VERSION });
          if (reply.error === 'key') return new KeyRefused();
          return new DaemonRefused({ reply: { ...reply, error: String(reply.error) } });
        }),
        Effect.timeoutOrElse({
          duration: ANSWER_MS,
          orElse: () => Effect.fail(new RequestTimeout({ cmd: 'hello', ms: ANSWER_MS })),
        }),
      ),
    );
    if (Exit.isFailure(answer)) {
      opened.close();
      if (failedWith(answer, 'RequestTimeout')) opened.destroy();
      return yield* Effect.failCause(answer.cause);
    }
    const r = answer.value;
    const c = opened.client;
    // As client.js: the fields as the daemon gives them.
    c.daemonPid = r.pid as number;
    c.hooksSettings = String((r.hooksSettings as string | undefined) || '');
    c.codexHookArgs = Array.isArray(r.codexHookArgs) ? r.codexHookArgs.map(String) : [];
    return c;
  });

const failedWith = (exit: Exit.Exit<unknown, { readonly _tag: string }>, tag: string): boolean =>
  Exit.isFailure(exit) && exit.cause.reasons.some((r) => r._tag === 'Fail' && r.error._tag === tag);

/** connect of client.js: PIPE, and the legacy pipe only when nobody listens on PIPE. */
export const connect = (wire: DaemonWireApi, o: Hello): Effect.Effect<LinkClient | null, ConnectError> =>
  Effect.gen(function* () {
    for (const pipe of wire.pipes) {
      const c = yield* connectOne(wire, pipe, o);
      if (c) return c;
    }
    return null;
  });

/**
 * connectSettled of client.js: a daemon that is leaving (the channel closed during hello) or a new one still writing
 * its key is waited for, up to 50 tries 100 ms apart; then «no daemon», or the key error if one came. A version error
 * and any other error at once.
 */
export const connectSettled = (wire: DaemonWireApi, o: Hello): Effect.Effect<LinkClient | null, ConnectError> =>
  Effect.gen(function* () {
    let keyError: KeyRefused | null = null;
    for (let i = 0; i < SETTLE_TRIES; i++) {
      const r = yield* Effect.exit(connect(wire, o));
      if (Exit.isSuccess(r)) return r.value;
      if (failedWith(r, 'KeyRefused')) keyError = new KeyRefused();
      else if (!failedWith(r, 'DaemonClosed')) return yield* r;
      yield* Effect.sleep(STEP_MS);
    }
    if (keyError) return yield* keyError;
    return null;
  });

/**
 * ensureDaemon of client.js (D-002, D-014): a live daemon, or a start and the wait for it — every 100 ms a settled
 * connect, a start again at 3 s and 6 s while nobody listens, and the give-up at 30 s from the first start.
 */
export const ensureDaemon = (
  wire: DaemonWireApi,
  starter: DaemonStarterApi,
  o: Hello,
): Effect.Effect<LinkClient, ConnectError | NoDaemonFile | StartFailed | StartTimeout> =>
  Effect.gen(function* () {
    const first = yield* connectSettled(wire, o);
    if (first) return first;
    let via = yield* starter.spawn;
    const startedAt = yield* Clock.currentTimeMillis;
    let restarts = 0;
    while ((yield* Clock.currentTimeMillis) - startedAt < START_WAIT_MS) {
      yield* Effect.sleep(STEP_MS);
      const c = yield* connectSettled(wire, o);
      if (c) {
        c.spawnedVia = via;
        return c;
      }
      const at = RESTART_AT[restarts];
      if (at !== undefined && (yield* Clock.currentTimeMillis) - startedAt >= at) {
        restarts++;
        via = yield* starter.spawn;
      }
    }
    return yield* new StartTimeout({ ms: START_WAIT_MS });
  });

// ---- The link (the old main/daemon-link.js, and ensureLogged of main.js) ----

export interface DaemonLinkApi {
  /** The current client; if none, a live daemon or a new one. Calls while one attempt runs share it. */
  readonly ensure: Effect.Effect<LinkClient, LinkError>;
  /**
   * The start of the program (ensureLogged of main.js, t1220): ensure, tried twice more when the daemon took the
   * connection and did not answer hello. It writes the journal lines; it never fails. A second launch shares it.
   * A window's own ensure has no such retry (decision 17).
   */
  readonly start: Effect.Effect<void>;
  readonly current: () => LinkClient | null;
  /** Every new client; if connected now, the call comes at once. */
  readonly onClient: (fn: (c: LinkClient) => void) => void;
  /** The program exits: no poll, the client closed, no «связь с демоном потеряна». Synchronous, plain. */
  readonly stop: () => void;
}

const errorOf = (exit: Exit.Exit<unknown, LinkError>): LinkError | null => {
  if (Exit.isSuccess(exit)) return null;
  for (const r of exit.cause.reasons) if (r._tag === 'Fail') return r.error;
  return null;
};

/** Only interrupted: the runtime closes (the app quits), nothing failed. */
const interrupted = (exit: Exit.Exit<unknown, unknown>): boolean =>
  Exit.isFailure(exit) && exit.cause.reasons.length > 0 && exit.cause.reasons.every((r) => r._tag === 'Interrupt');

/** The stack or text of a failure for the journal, as `${e.stack || e}` of main.js; a defect's own stack. */
const describe = (exit: Exit.Exit<unknown, LinkError>): string => {
  const e = errorOf(exit);
  if (e) {
    const err = toError(e);
    return err.stack || String(err);
  }
  return failureOf(exit)?.text ?? (Exit.isFailure(exit) ? String(exit.cause) : '');
};

/**
 * The link. Its fibers (an attempt, the start, the poll) are started by `fork` — the runtime's runFork: the link is
 * made under runSync, whose own scheduler a captured context would carry into every later fiber. Closing `scope`
 * interrupts them.
 */
export const makeDaemonLink = (o: {
  readonly name: string;
  readonly fork: <A, E>(effect: Effect.Effect<A, E>) => Fiber.Fiber<A, E>;
  /**
   * A start fiber that died (start-critical): after its line the error goes on to the uncaught handler. Default
   * main-clock.ts raise; the domain tests record it.
   */
  readonly fatal?: (error: unknown) => void;
  /** The test-only defect at the beginning of the start fiber (main-clock.ts testDefect, `link-start`). */
  readonly defectAtStart?: boolean;
}): Effect.Effect<DaemonLinkApi, never, DaemonWire | DaemonStarter | LinkLog | Scope.Scope> =>
  Effect.gen(function* () {
    const wire = yield* DaemonWire;
    const starter = yield* DaemonStarter;
    const { log } = yield* LinkLog;
    const clock = yield* Clock.Clock;
    const now = (): number => clock.currentTimeMillisUnsafe();
    const runFork = o.fork;
    const hello: Hello = { role: 'window', name: o.name };

    let client: LinkClient | null = null;
    const listeners: ((c: LinkClient) => void)[] = [];
    let pending: Fiber.Fiber<LinkClient, LinkError> | null = null;
    let waiting: Fiber.Fiber<void> | null = null;
    let pollFiber: Fiber.Fiber<void> | null = null;
    /**
     * The number of the poll loop that owns pollFiber; 0 — none. A loop that a new client detached during its connect
     * (as clearTimeout could not stop a timer callback that was running) finishes that connect and ends; it neither
     * clears a newer loop's handle nor polls on beside it.
     */
    let pollOwner = 0;
    let pollCount = 0;
    /** The owning poll sleeps now: a new client cancels the sleep, as clearTimeout did. During its connect it does not. */
    let pollSleeping = false;
    let lostAt = 0;
    let stopped = false;
    let versionSaid = false;
    let errorSaidAt: number | null = null;

    const endPoll = (): void => {
      if (pollFiber && pollSleeping) pollFiber.interruptUnsafe();
      pollFiber = null;
      pollOwner = 0;
      pollSleeping = false;
    };

    function take(c: LinkClient): LinkClient {
      // The connection arrived after stop() (t1583): the program is exiting, so close the client and do not hand it out.
      if (stopped) {
        c.close();
        return c;
      }
      client = c;
      c.setMaxListeners(0);
      endPoll();
      log(
        `подключился к демону, pid ${c.daemonPid}${c.spawnedVia ? `; запустил его сам (${c.spawnedVia})` : ''}; хуки Claude: ${c.hooksSettings || 'нет, демон старый'}`,
      );
      c.on('close', () => {
        if (client !== c) return;
        client = null;
        if (stopped) return;
        log('связь с демоном потеряна');
        lostAt = now();
        poll();
      });
      for (const fn of listeners) {
        try {
          fn(c);
        } catch (e) {
          log(`подписчик связи с демоном упал: ${String((e as { stack?: string } | null)?.stack || e)}`);
        }
      }
      return c;
    }

    /** The poll of the channel after a break, without starting the daemon. `me` — the number of this loop. */
    const pollLoop = (me: number): Effect.Effect<void> =>
      Effect.gen(function* () {
        const release = (): void => {
          if (pollOwner === me) endPoll();
        };
        for (;;) {
          // Detached by a new client while it connected: the newer loop (if any) polls.
          if (pollOwner !== me) return;
          const wait = now() - lostAt < POLL_FAST_FOR_MS ? POLL_FAST_MS : POLL_SLOW_MS;
          pollSleeping = true;
          yield* Effect.sleep(wait);
          pollSleeping = false;
          if (stopped || client) {
            release();
            return;
          }
          // A window is just starting the daemon (ensure): the poll keeps waiting, since the start may fail.
          if (pending) continue;
          const r = yield* Effect.exit(connect(wire, hello));
          if (Exit.isSuccess(r)) {
            const c = r.value;
            if (c && (stopped || client)) {
              c.close();
              release();
              return;
            }
            if (c) {
              release();
              take(c);
              return;
            }
          } else {
            const e = errorOf(r);
            // Another contract version: said once, the poll goes on, since the daemon may be restarted.
            if (e && e._tag === 'VersionMismatch') {
              if (!versionSaid) {
                versionSaid = true;
                log(`демон не подходит: ${toError(e)}`);
              }
            } else if (errorSaidAt === null || now() - errorSaidAt >= POLL_ERROR_LOG_MS) {
              // For example the channel is closed: the daemon is just leaving. The poll goes on.
              errorSaidAt = now();
              log(`опрос демона: ${e ? toError(e) : describe(r)}`);
            }
          }
        }
      });

    function poll(): void {
      if (stopped || client || pollFiber) return;
      const me = ++pollCount;
      pollOwner = me;
      // The loop sleeps first, so it never ends inside runFork. It catches the errors of a connect itself; a defect
      // elsewhere in it ends the poll with one line (in 1.1.1 the throw of its timer callback was an unhandled rejection).
      pollFiber = watch(runFork(pollLoop(me)), (text) => log(`опрос демона упал: ${text}`));
    }

    const attempt: Effect.Effect<LinkClient, LinkError> = Effect.gen(function* () {
      const c = yield* ensureDaemon(wire, starter, hello);
      if (client) {
        c.close();
        return client;
      }
      if (stopped) {
        c.close();
        return yield* new Stopped();
      }
      return take(c);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          pending = null;
        }),
      ),
    );

    const ensure: Effect.Effect<LinkClient, LinkError> = Effect.suspend(() => {
      if (client) return Effect.succeed(client);
      // The program is exiting (a full stop, t147): the daemon is not started while windows are still alive.
      if (stopped) return Effect.fail(new Stopped());
      if (pending) return Fiber.join(pending);
      // runFork runs the fiber at once: an attempt that ends right away has cleared `pending` before it is set.
      const f = runFork(attempt);
      if (!f.pollUnsafe()) pending = f;
      return Fiber.join(f);
    });

    const startOnce: Effect.Effect<void> = Effect.gen(function* () {
      if (o.defectAtStart)
        return yield* Effect.sync((): never => {
          throw new Error('проба: запуск связи с демоном упал');
        });
      const t = now();
      let left = HELLO_RETRIES;
      for (;;) {
        const r = yield* Effect.exit(ensure);
        if (Exit.isSuccess(r)) {
          if (now() - t > 10000) log(`демон ответил через ${Math.round((now() - t) / 1000)} с`);
          return;
        }
        // The app quits while the start waits (the runtime's second phase): the old ensureLogged died with the
        // process and wrote nothing, so neither does this.
        if (interrupted(r)) return;
        const e = errorOf(r);
        if (left > 0 && e && codeOf(e) === 'timeout') {
          if (left === HELLO_RETRIES) log('демон не ответил на приветствие, жду');
          left--;
          continue;
        }
        log(`демон не запустился: ${describe(r)}`);
        return;
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          waiting = null;
        }),
      ),
    );

    // The start fiber catches every failure of an attempt (a defect of an attempt too: «демон не запустился», as 1.1.1
    // wrote a throw inside ensureDaemon). If it dies itself, the start of the program cannot go on: one line, and the
    // error goes to the uncaught handler, as an uncaught error of 1.1.1 did.
    const fatal = o.fatal ?? raise;
    const start: Effect.Effect<void> = Effect.suspend(() => {
      if (waiting) return Fiber.join(waiting);
      const f = watch(runFork(startOnce), (text, error) => {
        log(`запуск связи с демоном упал: ${text}`);
        fatal(error);
      });
      if (!f.pollUnsafe()) waiting = f;
      return Fiber.join(f);
    });

    // Closing the scope (the runtime's second phase) ends what still runs.
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        stopped = true;
        for (const f of [pending, waiting, pollFiber]) f?.interruptUnsafe();
      }),
    );

    return {
      ensure,
      start,
      current: () => client,
      onClient: (fn) => {
        listeners.push(fn);
        if (client) fn(client);
      },
      stop: () => {
        stopped = true;
        if (pollFiber) pollFiber.interruptUnsafe();
        pollFiber = null;
        if (client) client.close();
      },
    };
  });
