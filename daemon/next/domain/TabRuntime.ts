// The lifetime of one tab (plan 03 S4, design note §5 and §7a [D]): a Scope that owns the named timers of the tab.
// A timer is a fiber in a FiberMap keyed by its name, sleeping on the Effect clock; when it is due it only posts a
// signal into the inbox of the daemon, where the dispatcher applies it. Closing the Scope ends every timer: nothing
// of a closed tab can fire. There is one source of truth for "which timers run": the names here.
import { Effect, Exit, FiberMap, Scope } from 'effect';

/** The named timers of a tab, as the tab sees them. Synchronous: the tab is plain code. */
export interface TabTimers {
  /**
   * Start the timer `name`: after `ms` (with `every` — every `ms`) `run` is applied by the dispatcher. A timer with
   * the same name that still runs is replaced.
   */
  readonly start: (name: string, ms: number, run: () => void, every?: boolean) => void;
  /** Stop the timer. A timer that is due but not yet applied does not run either. */
  readonly cancel: (name: string) => void;
  readonly has: (name: string) => boolean;
  /** The timers that run now. */
  readonly names: () => readonly string[];
}

export interface TabRuntime {
  readonly timers: TabTimers;
  /** The tab is over: end everything it owns. */
  readonly close: Effect.Effect<void>;
}

/**
 * `post` puts a signal of this tab into the inbox of the daemon. A one-shot timer leaves the list when its signal is
 * applied, a cancelled one at once; each start gets its own token, so a signal of a replaced or cancelled timer that is
 * already in the inbox does nothing.
 */
export const makeTabRuntime = (post: (what: string, run: () => void) => void): Effect.Effect<TabRuntime> =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const fibers = yield* FiberMap.make<string>().pipe(Scope.provide(scope));
    const fork = yield* FiberMap.runtime(fibers)<never>();
    const live = new Map<string, object>();
    let closed = false;
    const timers: TabTimers = {
      start: (name, ms, run, every = false) => {
        if (closed) return;
        const token = {};
        live.set(name, token);
        const due = Effect.sync(() =>
          post(name, () => {
            if (live.get(name) !== token) return;
            if (!every) live.delete(name);
            run();
          }),
        );
        const wait = Effect.sleep(ms).pipe(Effect.andThen(due));
        fork(name, every ? Effect.forever(wait) : wait);
      },
      cancel: (name) => {
        if (!live.delete(name)) return;
        Effect.runFork(FiberMap.remove(fibers, name));
      },
      has: (name) => live.has(name),
      names: () => [...live.keys()],
    };
    return {
      timers,
      close: Effect.suspend(() => {
        closed = true;
        live.clear();
        return Scope.close(scope, Exit.void);
      }),
    };
  });
