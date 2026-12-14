// The timers of main's plain facades on Effect's clock (Migration 04 S7, docs/main-design.md §4.2 "Clock", §5): the
// launch thread (main/exec-worker-life.ts), the updater's waits (main/update.js), the Telegram poll
// (main/telegram-poll.ts) and the retry of a busy folder (main/worktree.js). These modules are plain, used from any
// process (the app, `--automation`, the CLI) and by callers that pass no runtime, so they share one small runtime of
// their own; a test gives a runtime with the TestClock instead.
// The live clock is the default one, except that its sleeps are unref'd timers: they keep no process alive, as the
// unref'd timers of 1.1.1 did. In the app process that changes nothing (Electron does not exit on an empty loop), and
// a bare-node process (a plugin's `--automation`, the CLI) exits while a thread idles or a poll waits.
import { Clock, Duration, Effect, Fiber, Layer, ManagedRuntime } from 'effect';

/** A Clock whose sleeps keep no process alive (setTimeout + unref); the time is the default clock's. */
export const unrefClock: Layer.Layer<never> = Layer.effect(
  Clock.Clock,
  Effect.map(Effect.clockWith(Effect.succeed), (base) => ({
    currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
    currentTimeMillis: base.currentTimeMillis,
    currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
    currentTimeNanos: base.currentTimeNanos,
    monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: base.monotonicTimeNanos,
    sleep: (d: Duration.Duration) =>
      Effect.callback<void>((resume) => {
        const t = setTimeout(() => resume(Effect.void), Math.max(0, Duration.toMillis(d)));
        if (t.unref) t.unref();
        return Effect.sync(() => clearTimeout(t));
      }),
  })),
) as Layer.Layer<never>;

/** What runs the timers: the shared live runtime or a test runtime with the TestClock. */
export interface Runner {
  readonly runFork: <A>(effect: Effect.Effect<A>) => Fiber.Fiber<A>;
}

let live: ManagedRuntime.ManagedRuntime<never, never> | null = null;
/** The live runner, made at the first timer of the process. */
export const liveRunner = (): Runner => (live ??= ManagedRuntime.make(unrefClock));

/** A timer on the runner's clock: f after ms; after cancel() f never runs (a cancel after it ran does nothing). */
export const timer = (runner: Runner, ms: number, f: () => void): { cancel: () => void } => {
  const fiber = runner.runFork(Effect.andThen(Effect.sleep(ms), Effect.sync(f)));
  return { cancel: () => void runner.runFork(Fiber.interrupt(fiber)) };
};

/** A wait of ms on the runner's clock. */
export const sleepMs = (runner: Runner, ms: number): Promise<void> =>
  new Promise((resolve) => {
    timer(runner, ms, resolve);
  });

/**
 * A watchdog on the runner's clock: onLate after ms with no wake(); each wake() starts the ms again, clear() stops it
 * (the stall of the updater's download, main/update.js).
 */
export const watchdog = (runner: Runner, ms: number, onLate: () => void): { wake: () => void; clear: () => void } => {
  let t: { cancel: () => void } | null = null;
  const clear = () => {
    if (t) t.cancel();
    t = null;
  };
  return {
    wake: () => {
      clear();
      t = timer(runner, ms, onLate);
    },
    clear,
  };
};
