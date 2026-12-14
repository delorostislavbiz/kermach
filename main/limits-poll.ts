// The limits polls themselves on Effect (Migration 04 S7, the rest; docs/main-design.md §4.3 CodexLimits, AgentLimits ←
// Log, Clock): the loop of main/codex-limits.js start() and main/agent-limits/index.js start(), and the timers of one
// read (the read's limit, the waits for the program to close), as the LimitsPolls service on the Fibers runner.
// The behaviour of 1.1.1:
// - a read at once, then one every intervalMs; reads never overlap: a tick while one runs gives the running one;
// - stop(): no new read, the ticks end, the running read is aborted (its AbortSignal), and stop() waits for it;
// - the loop's ticks keep no process alive (1.1.1's setInterval was unref'd); the read's timers do (plain setTimeout),
//   so a bare-node caller waits for them: two kinds, as main-clock.ts has them.
// In the app process both are fibers of MainRuntime (main-clock.ts serviceOf); elsewhere the module runners.
// The reads (spawning codex or a provider, the JSON-RPC, the tree kill, the files, the journal lines) stay where they
// were. The 6 s bound of the stop at the exit is main/limits-pollers.ts, unchanged.
import { Context, Effect, Fiber, Layer } from 'effect';
import { Fibers, serviceOf, timer, type Runner } from './main-clock.ts';

/** A started poll. */
export interface PollHandle<R> {
  /** A read now: the running one if there is one; null after stop(). */
  readonly readNow: () => Promise<R | null>;
  readonly stop: () => Promise<void>;
}

/**
 * The loop: `read` gets the signal of its abort and whether the poll is stopped (agent-limits checks it between
 * providers).
 */
export function pollLoop<R>(
  runner: Runner,
  o: { readonly intervalMs: number; readonly read: (signal: AbortSignal, stopped: () => boolean) => Promise<R> },
): PollHandle<R> {
  let running: Promise<R | null> | null = null;
  let ctrl: AbortController | null = null;
  let stopped = false;
  const readNow = (): Promise<R | null> => {
    if (stopped) return Promise.resolve(null);
    if (running) return running;
    const c = new AbortController();
    ctrl = c;
    running = o
      .read(c.signal, () => stopped)
      .finally(() => {
        running = null;
      });
    return running;
  };
  void readNow();
  const ticks = runner.runFork(
    Effect.forever(
      Effect.andThen(
        Effect.sleep(o.intervalMs),
        Effect.sync(() => {
          void readNow();
        }),
      ),
    ),
  );
  return {
    readNow,
    stop: async () => {
      stopped = true;
      runner.runFork(Fiber.interrupt(ticks));
      if (ctrl) ctrl.abort();
      if (running) await running;
    },
  };
}

/** The polls' loop and a read's timers, on the runners they are given. */
export class LimitsPolls extends Context.Service<
  LimitsPolls,
  {
    readonly loop: <R>(o: Parameters<typeof pollLoop<R>>[1]) => PollHandle<R>;
    /** A timer of one read: f after ms; cancel() stops it. */
    readonly timer: (ms: number, f: () => void) => { cancel: () => void };
  }
>()('kermach/main/LimitsPolls') {}

export const LimitsPollsLayer: Layer.Layer<LimitsPolls, never, Fibers> = Layer.effect(
  LimitsPolls,
  Effect.map(Effect.service(Fibers), (runner) => ({
    loop: <R>(o: Parameters<typeof pollLoop<R>>[1]) => pollLoop(runner, o),
    timer: (ms: number, f: () => void) => timer(runner, ms, f),
  })),
);

/** The loop's service: MainRuntime's in the app process, else the live (unref'd) module runner's. */
export const pollTicks = (): LimitsPolls['Service'] => serviceOf(LimitsPolls, LimitsPollsLayer, 'live');
/** A read's timers: MainRuntime's in the app process, else the held module runner's (plain timers in 1.1.1). */
export const readTimers = (): LimitsPolls['Service'] => serviceOf(LimitsPolls, LimitsPollsLayer, 'held');
