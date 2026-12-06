// The lifetime of one tab (plan 03 S4, design note §5 and §7a [D]): a Scope that owns the named timers of the tab.
// A timer is a fiber in a FiberMap keyed by its name, sleeping on the Effect clock; when it is due it only posts a
// signal into the inbox of the daemon, where the dispatcher applies it. Closing the Scope ends every timer: nothing
// of a closed tab can fire. There is one source of truth for "which timers run": the names here.
import { Context, Effect, Exit, FiberMap, Scope } from 'effect';

/** The named timers of a tab, as the tab sees them. Synchronous: the tab is plain code. */
export interface TabTimers {
  /**
   * Start the timer `name`: after `ms` (with `every` — every `ms`) a signal with the name and the token of this start
   * is posted. A timer with the same name that still runs is replaced. Returns the token.
   */
  readonly start: (name: string, ms: number, every?: boolean) => number;
  /**
   * Asked when the signal of a due timer is applied: does this start still count? A replaced or cancelled start does
   * not. A one-shot timer leaves the list here, before its handler runs.
   */
  readonly take: (name: string, token: number) => boolean;
  /** Stop the timer. A timer that is due but not yet applied does not run either. */
  readonly cancel: (name: string) => void;
  readonly has: (name: string) => boolean;
  /** The timers that run now. */
  readonly names: () => readonly string[];
}

export interface TabRuntime {
  readonly timers: TabTimers;
  /**
   * What must end with the tab, by name (the terminal process: `pty`). Registering a name again replaces the release:
   * a tab that woke up owns its new process, not the old one. The releases run once, when the tab is closed.
   */
  readonly onClose: (name: string, release: () => void | Promise<void>) => void;
  /** The tab is over: end everything it owns. */
  readonly close: Effect.Effect<void>;
}

/**
 * `post` puts the signal of a due timer into the inbox of the daemon: the name and the token of the start, plain
 * data. A one-shot timer leaves the list when its signal is applied (`take`), a cancelled one at once; each start gets
 * its own token, so a signal of a replaced or cancelled timer that is already in the inbox does nothing.
 */
export const makeTabRuntime = (
  post: (name: string, token: number) => void,
  log: (msg: string) => void = () => {},
): Effect.Effect<TabRuntime> =>
  Effect.gen(function* () {
    const scope = yield* Scope.make();
    const fibers = yield* FiberMap.make<string>().pipe(Scope.provide(scope));
    const fork = yield* FiberMap.runtime(fibers)<never>();
    // A fiber started from a callback runs with the services of the program — its scheduler above all — and not with
    // the defaults of `Effect.runFork` (docs/answers-03-r27.md §1.1): one daemon, one regime.
    const runFork = Effect.runForkWith(yield* Effect.context<never>());
    const live = new Map<string, { readonly token: number; readonly every: boolean }>();
    let starts = 0;
    let closed = false;
    const releases = new Map<string, () => void | Promise<void>>();
    // The finalizer of the Scope: every release, each on its own — a failure of one is a log line, not a stop.
    yield* Scope.addFinalizer(
      scope,
      Effect.suspend(() =>
        Effect.forEach(
          [...releases].map(([name, release]) =>
            Effect.promise(async () => release()).pipe(
              Effect.catchDefect((e) =>
                Effect.sync(() => log(`вкладка: освобождение ${name} упало — ${(e as Error)?.stack || e}`)),
              ),
            ),
          ),
          (x) => x,
          { discard: true },
        ),
      ),
    );
    const timers: TabTimers = {
      start: (name, ms, every = false) => {
        const token = ++starts;
        if (closed) return token;
        live.set(name, { token, every });
        const wait = Effect.sleep(ms).pipe(Effect.andThen(Effect.sync(() => post(name, token))));
        fork(name, every ? Effect.forever(wait) : wait);
        return token;
      },
      take: (name, token) => {
        const t = live.get(name);
        if (!t || t.token !== token) return false;
        if (!t.every) live.delete(name);
        return true;
      },
      cancel: (name) => {
        if (!live.delete(name)) return;
        runFork(FiberMap.remove(fibers, name));
      },
      has: (name) => live.has(name),
      names: () => [...live.keys()],
    };
    return {
      timers,
      onClose: (name, release) => {
        if (!closed) releases.set(name, release);
      },
      close: Effect.suspend(() => {
        closed = true;
        live.clear();
        return Scope.close(scope, Exit.void);
      }),
    };
  });

/**
 * The service (plan 03 S5): the daemon asks for the lifetime of a tab here, so a domain test can see that every
 * lifetime that was opened is closed when its tab is over.
 */
export class TabRuntimes extends Context.Service<TabRuntimes, { readonly make: typeof makeTabRuntime }>()(
  'kermach/TabRuntimes',
) {}
