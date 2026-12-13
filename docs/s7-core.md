# S7, part 1: TypeScript in main, MainRuntime and DaemonLink — 13.12.2026

Migration 04 S7 (plan §6 S7, `docs/main-design.md` §4–§6, decisions 11–13 and 17 of `docs/answers-04-s2.md`). This
note keeps the evidence behind the choices that a reader of `build/pack-main.mjs`, `build/effect-main.ts`,
`main/runtime.ts` and `main/daemon-link.ts` would otherwise have to guess.

## TypeScript in main's build

- `main/*.ts` lies beside the `.js` and is built file by file like them: `main/x.ts` -> `dist/main/x.js`
  (`build/pack-main.mjs`, `mainEntries`).
- A `.ts` imports a sibling with its extension, as `daemon/next` does (`import { a } from './x.ts'`). The pack plugin
  writes the path of the build (`require("./x.js")`). A `.js` requires a `.ts` sibling without an extension
  (`require('./x')`), which finds `x.js` in `dist/main/`.
- A path that leaves `main/` is written from the output folder, as for the `.js` files: `'../daemon/protocol.js'` becomes
  `require("../../daemon/protocol.js")`. A default import of a CommonJS file goes through rolldown's helper
  `dist/main/_virtual/_rolldown/runtime.js` (`__toESM`).
- Imports are hoisted in a `.ts` module, as ES imports are. Nothing in the start order of §3.5 depends on a `.ts`
  module's imports: `main.js` stays the entry and loads `daemon/protocol.js` before it requires any `.ts` module.

The proof was a throw-away probe (`main/zz-probe-a.ts` importing `./zz-probe-b.ts`, `../daemon/protocol.js` and
`effect`; `main/zz-probe-user.js` requiring `./zz-probe-a`). It was built, loaded in Node 24.23.0 and in Electron 45.7.0
as Node, and removed before the commit. The built files and the load lines are in
`D:\AI-PROJECTS\Kermach\s7-core-proof\` (`built-zz-probe-*.js`, `ts-probe-load.txt`). Since then the real modules
(`runtime.ts`, `daemon-link.ts`, `daemon-wire.ts`, `daemon-link-live.ts`) are checked by
`test/unit/main-build.test.mts`: one build per source, the same files loaded in the same order, every relative require
resolved, none into `main/`.

## Effect for main: one file, `dist/effect-main.cjs`

`docs/main-design.md` §3.4 says that `effect` may stay in `node_modules` for main. Measured, it may not:

| How main loads Effect | Electron 45.7.0 as Node, ms (3 runs) |
|---|---|
| `require('effect')` (the barrel; `effect` 4.2.1 is ESM only, loaded through `require(esm)`) | 514, 513, 537 |
| `require('effect/<module>')` for the 9 modules main needs | 139, 145 |
| the barrel bundled into one CommonJS file (5 MB) | 153, 188, 153 |
| **the modules main needs bundled into one CommonJS file** (`dist/effect-main.cjs`, ~0.9 MB) | **19, 20, 19** |

Main's start budget is 590 ms to the first window (§10), and the daemon link is made before it. So
`build/effect-main.ts` re-exports the modules main uses, and the pack bundles them into `dist/effect-main.cjs`. An
`import { Effect } from 'effect'` in a `.ts` of main becomes `require("../effect-main.cjs")`. The rules, checked by
`test/unit/main-build.test.mts`:

- main imports from `'effect'` only, never a subpath: a subpath would get the whole file in place of one module;
- only names that `build/effect-main.ts` re-exports; a new module is added there first;
- the build of a `.ts` never requires `effect` from `node_modules`.

The tests (vitest) import main's `.ts` files directly, so they use `effect` from `node_modules`, the same version.
The staging copies the file (`build/app-files.mts`) and the install smoke asserts it (`build/smoke-install.cjs`).
`main/paths.js` `staleBuild` reports a missing or old `dist/effect-main.cjs`.

## Typecheck

`scripts/typecheck.cjs` has two strict projects more:

- `main (ts)`: `main/tsconfig.ts.json`, the `.ts` files of `main/`, with the options and Effect rules of
  `daemon/next/tsconfig.json`;
- `test/main-domain`: the domain tests of main.

The baseline project `main` (the `.js` files, ceiling 312) follows a `require` into a `.ts` file. Its tsconfig allows
the `.ts` extension in imports, so it counts no error there that the strict project does not.
