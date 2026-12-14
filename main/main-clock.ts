// The timers of main's plain facades on Effect's clock (Migration 04 S7, docs/main-design.md §4.2 "Clock", §5): the
// launch thread (main/exec-worker-life.ts), the updater's waits (main/update.js), the Telegram poll
// (main/telegram-poll.ts) and the retry of a busy folder (main/worktree.js). These modules are plain, used from any
// process (the app, `--automation`, the CLI) and by callers that pass no runtime, so they share one small runtime of
// their own; a test gives a runtime with the TestClock instead.
// Two live runners, as 1.1.1 had two kinds of timers: liveRunner() sleeps on unref'd timers, which keep no process
// alive (the launch thread, the Telegram poll), and heldRunner() on plain ones, which do (the retry of a busy folder,
// the updater). In the app process the kind changes nothing (Electron does not exit on an empty loop); in a bare-node
// process (a plugin's `--automation`, the CLI) it decides whether the process waits for the timer.
// The host (S7, the rest): in the app process main.js gives MainRuntime (useHost), and the facades take their services
// from it (serviceOf): their fibers run on MainRuntime and end with its dispose(). Elsewhere (the CLI, `--automation`,
// a probe that requires a module by itself) there is no host, and the same layer is built on a small runtime of this
// module, with the runner of 1.1.1's kind of timer.
import { Clock, Context, Duration, Effect, Fiber, Layer, ManagedRuntime, Option, type Exit } from 'effect';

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

// ---- A fiber that fails says so (after S7: a defect ended a fiber without a word; 1.1.1's throw from a timer reached
// Electron's uncaught handler). ----

/**
 * How a fiber failed, for the journal: the first error or defect, and its text as `${e.stack || e}` of 1.1.1. null — it
 * succeeded, or was only interrupted (a closed scope, dispose(), a cancel), which is no failure.
 */
export const failureOf = (
  exit: Exit.Exit<unknown, unknown>,
): { readonly error: unknown; readonly text: string } | null => {
  if (exit._tag === 'Success') return null;
  for (const r of exit.cause.reasons) {
    if (r._tag === 'Interrupt') continue;
    const error = r._tag === 'Die' ? r.defect : r.error;
    return { error, text: String((error as { stack?: unknown } | null)?.stack || error) };
  }
  return null;
};

/** The fiber, watched: when it ends with a failure or a defect (not an interruption), `said(text, error)` once. */
export const watch = <A, E>(
  fiber: Fiber.Fiber<A, E>,
  said: (text: string, error: unknown) => void,
): Fiber.Fiber<A, E> => {
  fiber.addObserver((exit) => {
    const f = failureOf(exit);
    if (f) said(f.text, f.error);
  });
  return fiber;
};

/**
 * An error the start cannot go on from: thrown on the next turn, outside every fiber and promise, so it reaches
 * Electron's uncaught handler — its error box «A JavaScript error occurred in the main process», the process lives on —
 * as a throw from a timer did in 1.1.1.
 */
export const raise = (error: unknown): void => {
  setImmediate(() => {
    throw error;
  });
};

/**
 * The test-only defect of the start (KERMACH_TEST_DEFECT: `start` — start() throws, `link-start` — the start fiber of
 * the daemon link dies). Read only where `packaged` is false (app.isPackaged: a working tree run by Electron); the
 * installed app never reads the variable.
 */
export const testDefect = (packaged: boolean, value: string | undefined): '' | 'start' | 'link-start' =>
  !packaged && (value === 'start' || value === 'link-start') ? value : '';

/** A module runner has no journal of the app: its fibers' failures go to stderr. */
const stderrSaid = (text: string): void => {
  try {
    process.stderr.write(`Kermach: фоновая задача упала: ${text}\n`);
  } catch {
    // no stderr: nothing else to tell
  }
};
const watched = (rt: ManagedRuntime.ManagedRuntime<never, never>): Runner => ({
  runFork: (effect) => watch(rt.runFork(effect), stderrSaid),
});

let live: Runner | null = null;
/** The live runner whose timers keep no process alive (unref'd in 1.1.1), made at the first timer of the process. */
export const liveRunner = (): Runner => (live ??= watched(ManagedRuntime.make(unrefClock)));

let held: Runner | null = null;
/**
 * The live runner whose timers keep the process alive until they fire (plain setTimeout in 1.1.1): the retry of a busy
 * folder (a CLI process waits for it) and the updater's waits. Effect's default clock.
 */
export const heldRunner = (): Runner => (held ??= watched(ManagedRuntime.make(Layer.empty)));

/** The runner of a process's services, as a service: MainRuntime's own in the app process, a module runner elsewhere. */
export class Fibers extends Context.Service<Fibers, Runner>()('kermach/main/Fibers') {}

/** What the facades need from MainRuntime (main/runtime.ts): a service of its layer; null — not there, or disposed. */
export interface Host {
  readonly service: <I, S>(tag: Context.Key<I, S>) => S | null;
  /**
   * A service that needs a ready Electron (decision 11): `layer` built once on top of the host's own services, after
   * ready. null — not ready yet, or disposed.
   */
  readonly readyService: <I, S>(tag: Context.Key<I, S>, layer: Layer.Layer<I, never, Fibers>) => S | null;
}

let host: Host | null = null;
/** main.js gives MainRuntime right after making it. null takes it back (tests). */
export const useHost = (h: Host | null): void => {
  host = h;
};

const local = new Map<string, unknown>();
/**
 * The service of a plain facade, read at each call: MainRuntime's when there is a host that has it, else `layer` on the
 * module runner of `kind` (built once per process). The same code either way; only the runner differs.
 */
export function serviceOf<I, S>(
  tag: Context.Key<I, S>,
  layer: Layer.Layer<I, never, Fibers>,
  kind: 'live' | 'held',
): S {
  const s = host ? host.service(tag) : null;
  if (s) return s;
  const key = `${tag.key} ${kind}`;
  if (local.has(key)) return local.get(key) as S;
  const runner = kind === 'live' ? liveRunner() : heldRunner();
  const rt = ManagedRuntime.make(Layer.provide(layer, Layer.succeed(Fibers, runner)));
  const made = rt.runSync(Effect.service(tag));
  local.set(key, made);
  return made;
}

/**
 * serviceOf for a service on an Electron wrapper (`wrap`: ElectronNet of main/update.js): the host builds it after ready;
 * without a ready host the same layers run on the module runner of `kind`.
 */
export function readyServiceOf<I, S, X>(
  tag: Context.Key<I, S>,
  layer: Layer.Layer<I, never, X | Fibers>,
  wrap: Layer.Layer<X>,
  kind: 'live' | 'held',
): S {
  const full = Layer.provide(layer, wrap) as Layer.Layer<I, never, Fibers>;
  const s = host ? host.readyService(tag, full) : null;
  return s ?? serviceOf(tag, full, kind);
}

/**
 * The runner itself, for a plain timer of a facade (the 6 s bound of limits-pollers.ts, END_MS of exec-worker.js):
 * MainRuntime's Fibers in the app process, else the module runner of `kind`.
 */
export const fibers = (kind: 'live' | 'held'): Runner =>
  serviceOf(Fibers, Layer.effect(Fibers, Effect.service(Fibers)), kind);

/** The host's lookup on a runtime: the service of its layer, or null when the layer has none. */
export const lookup = <I, S>(rt: ManagedRuntime.ManagedRuntime<any, never>, tag: Context.Key<I, S>): S | null =>
  Option.getOrNull(rt.runSync(Effect.serviceOption(tag)));

/** A timer on the runner's clock: f after ms; after cancel() f never runs (a cancel after it ran does nothing). */
export const timer = (runner: Runner, ms: number, f: () => void): { cancel: () => void } => {
  // The flag, as clearTimeout: a cancel() that comes after the sleep ended but before the fiber resumed still wins.
  let cancelled = false;
  const fiber = runner.runFork(
    Effect.andThen(
      Effect.sleep(ms),
      Effect.sync(() => {
        if (!cancelled) f();
      }),
    ),
  );
  return {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      void runner.runFork(Fiber.interrupt(fiber));
    },
  };
};

/**
 * An effect run on the runner, as the promise of a plain caller: its value resolves it, its failure rejects it with the
 * error itself. The one bridge from the fibers of the runner to the promises of the plain facades
 * (scripts/check-effect-hygiene.cjs names it). Interrupted (the runner disposed), the promise stays pending.
 */
export const promiseOf = <A, E>(runner: Runner, effect: Effect.Effect<A, E>): Promise<A> =>
  new Promise<A>((resolve, reject) => {
    runner.runFork(Effect.match(effect, { onFailure: reject, onSuccess: resolve }));
  });

/** A wait of ms on the runner's clock. */
export const sleepMs = (runner: Runner, ms: number): Promise<void> => promiseOf(runner, Effect.sleep(ms));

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
