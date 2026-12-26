// The Effect of main's TypeScript modules, in one CommonJS file: dist/effect-main.cjs (Migration 04 S7).
// Why one file and not `effect` from node_modules: `effect` 4.2.2 is ESM only, hundreds of files. The barrel of 4.2.1
// took ~515 ms to require in Electron 45 and the modules main needs ~140 ms; a bundle of those modules took ~20 ms (the
// evidence: docs/s7-core.md). Main's start budget is 590 ms (docs/main-design.md §10), and the daemon link is made
// before the first window.
// Main's .ts files import from 'effect' as the daemon does; build/pack-main.mjs points that import at this file. They
// may use only the modules named here (test/unit/main-build.test.mts fails on any other), and of each module only the
// members listed: each module is an object of the members main uses, not the whole module (`export * as`), so the
// bundler leaves out the rest — 0.28 MB instead of 0.89 MB, ~11 ms less at every start (docs/migration-04-measure.md,
// "The fix"). The types come from the real `effect` package, so tsc does not see a member missing here: a member used
// in dist/main/ and absent from this file fails test/unit/main-build.test.mts. Add the member here when it fails.
import * as clock from 'effect/Clock';
import * as context from 'effect/Context';
import * as data from 'effect/Data';
import * as duration from 'effect/Duration';
import * as effect from 'effect/Effect';
import * as exit from 'effect/Exit';
import * as fiber from 'effect/Fiber';
import * as layer from 'effect/Layer';
import * as managedRuntime from 'effect/ManagedRuntime';
import * as option from 'effect/Option';
import * as scope from 'effect/Scope';

export const Clock = { Clock: clock.Clock, currentTimeMillis: clock.currentTimeMillis };
export const Context = { Service: context.Service };
export const Data = { TaggedError: data.TaggedError };
export const Duration = { toMillis: duration.toMillis };
export const Effect = {
  acquireRelease: effect.acquireRelease,
  addFinalizer: effect.addFinalizer,
  all: effect.all,
  andThen: effect.andThen,
  callback: effect.callback,
  clockWith: effect.clockWith,
  context: effect.context,
  ensuring: effect.ensuring,
  exit: effect.exit,
  fail: effect.fail,
  failCause: effect.failCause,
  flatMap: effect.flatMap,
  forever: effect.forever,
  forkIn: effect.forkIn,
  forkScoped: effect.forkScoped,
  gen: effect.gen,
  interrupt: effect.interrupt,
  map: effect.map,
  mapError: effect.mapError,
  match: effect.match,
  never: effect.never,
  promise: effect.promise,
  provide: effect.provide,
  provideService: effect.provideService,
  runFork: effect.runFork,
  runForkWith: effect.runForkWith,
  scoped: effect.scoped,
  service: effect.service,
  serviceOption: effect.serviceOption,
  sleep: effect.sleep,
  succeed: effect.succeed,
  suspend: effect.suspend,
  sync: effect.sync,
  timeoutOrElse: effect.timeoutOrElse,
  try: effect.try,
  tryPromise: effect.tryPromise,
  void: effect.void,
};
export const Exit = { isFailure: exit.isFailure, isSuccess: exit.isSuccess, void: exit.void };
export const Fiber = { interrupt: fiber.interrupt, join: fiber.join };
export const Layer = {
  effect: layer.effect,
  empty: layer.empty,
  merge: layer.merge,
  mergeAll: layer.mergeAll,
  provide: layer.provide,
  provideMerge: layer.provideMerge,
  succeed: layer.succeed,
};
export const ManagedRuntime = { make: managedRuntime.make };
export const Option = { getOrNull: option.getOrNull };
export const Scope = { Scope: scope.Scope, close: scope.close, make: scope.make, provide: scope.provide };
