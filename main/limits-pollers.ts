// The limits pollers of the app process (Migration 04 S7, docs/main-design.md §4.1): the Codex limits
// (main/codex-limits.js) and the limits of other agents (main/agent-limits). Each is a fiber of MainRuntime's pollers'
// scope (forkPoller), with the behaviour of 1.1.1 in main.js:
// - the poll starts after its delay (5 s for Codex, 7 s for the agents), so it takes no time from the window, the
//   daemon and the terminals while they come up; an exit before that starts nothing;
// - the exit (will-quit, closePollers) stops a started poll and waits for its stop at most STOP_MS: the taskkill of a
//   codex or grok tree is a child of Electron, and the exit would kill it earlier than the tree. The journal lines are
//   the ones of 1.1.1. The pollers' scope closes its fibers in parallel, so two stops take no longer than one.
// The polls themselves (their timers, their reads) are unchanged.
import { Effect } from 'effect';
import { fibers, promiseOf, type Runner } from './main-clock.ts';

/** How long the exit waits for the stop of one poll, ms (CODEX_STOP_MS of 1.1.1, t480 b). */
export const STOP_MS = 6000;

/** A started poll. */
export interface Poll {
  stop(): Promise<void>;
}

/**
 * The stop of a poll within STOP_MS, with the journal lines of 1.1.1 (`what` is «лимиты Codex» or «лимиты агентов»).
 * Never fails: a failed stop is a journal line.
 */
export const stopWithin = (
  p: Poll,
  what: string,
  log: (m: string) => void,
  ms: number = STOP_MS,
  runner: Runner = fibers('live'),
): Promise<void> => {
  // The bound is on Effect's clock (MainRuntime's in the app process); live: it keeps no process alive, as before
  // only the exit of the app waited for it.
  // The stop starts at once, as before; its failure is a line even when it comes after the bound.
  const stopped = p.stop().then(
    () => true,
    (err: unknown) => {
      log(`${what}: опрос не остановлен: ${String(err)}`);
      return true;
    },
  );
  return promiseOf(
    runner,
    Effect.timeoutOrElse(
      Effect.promise(() => stopped),
      { duration: ms, orElse: () => Effect.succeed(false) },
    ),
  ).then((done) => {
    if (!done) log(`${what}: опрос не остановился за ${ms / 1000} с — выход его не ждёт`);
  });
};

/** A poller for forkPoller: after `delayMs` it starts the poll; the close of its scope stops it (stopWithin). */
export const limitsPoller = (o: {
  readonly delayMs: number;
  readonly start: () => Poll;
  readonly what: string;
  readonly log: (m: string) => void;
  /** The bound of the stop, ms; STOP_MS unless a test gives another. */
  readonly stopMs?: number;
}): Effect.Effect<void> =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.sleep(o.delayMs);
      // A start that throws leaves one line and ends the poller: nothing was started, so nothing is stopped at the exit.
      // (1.1.1 threw from its timer into Electron's uncaught handler; a fiber would die without a word.)
      const started = yield* Effect.sync((): Poll | null => {
        try {
          return o.start();
        } catch (err) {
          o.log(`${o.what}: опрос не запущен: ${String(err)}`);
          return null;
        }
      });
      if (!started) return;
      yield* Effect.acquireRelease(Effect.succeed(started), (p) =>
        Effect.promise(() => stopWithin(p, o.what, o.log, o.stopMs ?? STOP_MS)),
      );
      return yield* Effect.never;
    }),
  );
