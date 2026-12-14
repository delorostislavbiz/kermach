// The Effect of main's TypeScript modules, in one CommonJS file: dist/effect-main.cjs (Migration 04 S7).
// Why one file and not `effect` from node_modules: `effect` 4.2.1 is ESM only, hundreds of files. Its barrel takes
// ~515 ms to require in Electron 45 and the modules main needs ~140 ms; this bundle takes ~20 ms (the evidence:
// docs/s7-core.md). Main's start budget is 590 ms (docs/main-design.md §10), and the daemon link is made before the
// first window.
// Main's .ts files import from 'effect' as the daemon does; build/pack-main.mjs points that import at this file. They
// may use only the modules re-exported here: test/unit/main-build.test.mts fails on any other.
export * as Cause from 'effect/Cause';
export * as Clock from 'effect/Clock';
export * as Context from 'effect/Context';
export * as Data from 'effect/Data';
export * as Deferred from 'effect/Deferred';
export * as Duration from 'effect/Duration';
export * as Effect from 'effect/Effect';
export * as Exit from 'effect/Exit';
export * as Fiber from 'effect/Fiber';
export * as FiberSet from 'effect/FiberSet';
export * as Layer from 'effect/Layer';
export * as ManagedRuntime from 'effect/ManagedRuntime';
export * as Option from 'effect/Option';
export * as Scope from 'effect/Scope';
