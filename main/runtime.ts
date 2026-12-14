// MainRuntime (Migration 04 S7, docs/main-design.md §4.1, decisions 11 and 12 of docs/answers-04-s2.md): one
// ManagedRuntime in the app process.
// - It is made in start(), before app.whenReady(), so the daemon link connects while Electron gets ready. That is
//   allowed only because nothing in its layers calls an Electron API (decision 11): this file and the layers it is made
//   with import no 'electron' (test/unit/main-runtime.test.mts reads the sources). A service that needs Electron is
//   acquired after ready, by afterReady().
// - The close has two phases, in the order of main.js: closePollers() in will-quit (the scope of the pollers; each stop
//   keeps its own bound and journal line), and dispose() in quit, last, after the link is stopped, not awaited.
// Other processes (--automation, --tray, the CLI) make a small runtime of their own, not this one.
import { Context, Effect, Exit, Layer, ManagedRuntime, Scope } from 'effect';

/** main.log: the writer of main.js, unchanged format. */
export class MainLog extends Context.Service<MainLog, { readonly log: (msg: string) => void }>()('kermach/main/Log') {}

/** The data folder of the app process. */
export class MainConfig extends Context.Service<MainConfig, { readonly dataDir: string }>()('kermach/main/Config') {}

/**
 * The scope of the pollers (the Codex and agent limits, Telegram, from the next parts of S7): closed in will-quit,
 * before the windows' quit. Fibers come into it by MainRuntime.forkPoller.
 */
export class Pollers extends Context.Service<Pollers, { readonly scope: Scope.Closeable }>()('kermach/main/Pollers') {}

/** The scope of the app's own resources (the daemon link's fibers): closed by dispose(), the second phase. */
export class AppScope extends Context.Service<AppScope, { readonly scope: Scope.Closeable }>()(
  'kermach/main/AppScope',
) {}

/** The services of the runtime that exist before `ready`. */
export type MainServices = MainLog | MainConfig | Pollers | AppScope;

export interface MainRuntime<R = never> {
  /** The runtime before `ready`. */
  readonly runtime: ManagedRuntime.ManagedRuntime<MainServices | R, never>;
  /**
   * The services that need a ready Electron, built on top of the runtime's own (shared, not built twice). Call it after
   * app.whenReady(); before that it refuses.
   */
  readonly afterReady: <I>(
    layer: Layer.Layer<I, never, MainServices | R>,
  ) => ManagedRuntime.ManagedRuntime<MainServices | R | I, never>;
  /** Tells the runtime that Electron is ready (main.js calls it in app.whenReady()). */
  readonly markReady: () => void;
  /** A poller: a fiber in the pollers' scope, interrupted by closePollers() at the latest. */
  readonly forkPoller: (effect: Effect.Effect<void, never, MainServices | R>) => void;
  /**
   * A resource of the app (the hang watch): the effect runs at once in the app's scope, so what it acquires and forks
   * lives until dispose(), through the waits of will-quit. After dispose() it does nothing.
   */
  readonly inAppScope: (effect: Effect.Effect<void, never, MainServices | R | Scope.Scope>) => void;
  /**
   * Phase 1, will-quit: closes the pollers' scope. null — nothing was forked into it, nothing to wait for: then
   * will-quit adds no wait and the exit takes the path it took before (main.log is part of the oracle, and a wait
   * would make a second «will-quit» line).
   */
  readonly closePollers: () => Promise<void> | null;
  /** Phase 2, quit: the last call. Not awaited; a second call does nothing. */
  readonly dispose: () => void;
}

const scopeLayer = <I, S extends { readonly scope: Scope.Closeable }>(
  tag: Context.Service<I, S>,
  make: (scope: Scope.Closeable) => S,
  strategy: 'sequential' | 'parallel' = 'sequential',
): Layer.Layer<I> =>
  Layer.effect(
    tag,
    Effect.acquireRelease(Effect.map(Scope.make(strategy), make), (s) => Scope.close(s.scope, Exit.void)),
  );

/**
 * Makes MainRuntime. `extra` — more layers that touch no Electron API (the live daemon wire, or test layers).
 * Nothing is built until the first run (ManagedRuntime builds its layer on first use).
 */
export function makeMainRuntime<R = never>(o: {
  readonly log: (msg: string) => void;
  readonly dataDir: string;
  readonly extra?: Layer.Layer<R, never, never>;
}): MainRuntime<R> {
  const base = Layer.mergeAll(
    Layer.succeed(MainLog, { log: o.log }),
    Layer.succeed(MainConfig, { dataDir: o.dataDir }),
    // Parallel: the pollers stop at once, so the exit waits for the longest stop, not for their sum (as in 1.1.1).
    scopeLayer(Pollers, (scope) => ({ scope }), 'parallel'),
    scopeLayer(AppScope, (scope) => ({ scope })),
  );
  const layer = (o.extra ? Layer.merge(base, o.extra) : base) as Layer.Layer<MainServices | R>;
  const runtime = ManagedRuntime.make(layer);
  let ready = false;
  let disposed = false;
  let pollersClosed = false;
  let pollersUsed = false;
  const later: ManagedRuntime.ManagedRuntime<any, never>[] = [];
  return {
    runtime,
    markReady: () => {
      ready = true;
    },
    afterReady: (extra) => {
      if (!ready) throw new Error('MainRuntime: a service that needs Electron is acquired after ready');
      // The same memo map: the services of `layer` are the ones the runtime built, not a second copy.
      const rt = ManagedRuntime.make(Layer.provideMerge(extra, layer), { memoMap: runtime.memoMap });
      later.push(rt);
      return rt;
    },
    forkPoller: (effect) => {
      if (pollersClosed || disposed) return;
      pollersUsed = true;
      runtime.runFork(Effect.flatMap(Pollers, (p) => Effect.forkIn(effect, p.scope)));
    },
    inAppScope: (effect) => {
      if (disposed) return;
      runtime.runFork(Effect.flatMap(AppScope, (a) => Scope.provide(effect, a.scope)));
    },
    closePollers: () => {
      if (pollersClosed || disposed) return null;
      pollersClosed = true;
      if (!pollersUsed) return null;
      return runtime.runPromise(Effect.flatMap(Pollers, (p) => Scope.close(p.scope, Exit.void)));
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const rt of later.splice(0).reverse()) void rt.dispose();
      void runtime.dispose();
    },
  };
}
