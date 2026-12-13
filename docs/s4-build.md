# S4: main is built file by file into `dist/main/` — 13.12.2026

Migration 04 S4 (plan §6 S4, `docs/main-design.md` §3, decision 1 of `docs/answers-04-s2.md`). Main is still
JavaScript; only the build changes. This note keeps the evidence of the spike and the choices of S4, so a reader of
`build/pack-main.mjs` or `test/unit/main-build.test.mts` can see why each option is there.

## The spike (design §12 items 3 and 5)

Branch `m04/s4-unbundle-spike` (`6ef1b24`, `d15f281`), vite-plus 1.10.0 with tsdown 0.23.9, TypeScript 7.0.2.
Each variant was built for the 61 files of `main/`. For each output file, the spike compared the files its literal
requires load with the ones its source loads, in order:

| Variant | Output files | Files whose requires differ | Why |
|---|---|---|---|
| unbundle, only `electron` external | 119 | 58 | copies of 5 `daemon/` files, 50 `plugins/` files, `renderer/icons` and `package.json` land inside `dist/main/`: second instances |
| unbundle, everything outside `main/` external | 62 | 56 | every in-tree `require` is hoisted to the top of the file and runs at load: the order of §3.5 breaks, and a leaf (`agent-limits/amp.js`) loads `electron` through `i18n` → `settings` |
| unbundle, every relative require external, rolldown's `external: 'relative'` | 61 | 17 | rolldown writes the path from the source folder, so `../daemon/x` stays `../daemon/x` in `dist/main/` |
| **the S4 config** (`build/pack-main.mjs`) | **61** | **0** | every relative require external; the plugin writes the paths that leave `main/` from the output folder |
| `tsc` emit (`allowJs`) | 61 | 17 | it does not rewrite `../` paths. It also makes all 61 files strict mode, though 43 sources are not, and TypeScript 7 refuses `alwaysStrict: false` (TS5108) |

More findings:

- The default `minify: 'dce-only'` folds constants and moves 40 single-use variables into the place they are used, so
  S4 sets `minify: false`.
- The top-level `return`s of `main.js` are kept: the body is wrapped in `(() => { … })();`.
- Comments other than JSDoc are dropped, so line numbers move. The source maps carry `sourcesContent`, and a throw in
  `dist/main/find-program.js:133` is reported as `main\find-program.js:120`.
- The config loader bundles `vite.config.ts` as CommonJS, so a module it imports cannot use top-level await.

## Choices of S4

- **One build command.** `pack` is `[daemon, main]`. `pnpm run build:daemon` keeps its name and builds both, because
  every workflow calls it. `pnpm run build` is the same command. Each config cleans only its own output, so
  `vp pack -F daemon` (used by `test/unit/bundle.test.mts`) leaves `dist/main/` alone. The daemon bundle stayed
  byte-identical when its options moved to `deps.*`.
- **The preload is `dist/main/preload.cjs`, built like every other file, and not a separate bundle
  `dist/preload.cjs`.** It requires only `electron`, so a bundle would be the same code. The per-file build makes it
  anyway, its path stays beside main (`TARGETS.preload`), and no second config or second copy step is needed.
- **Paths.** `main/paths.js` finds the app root once and checks its `package.json`. `TARGETS` names every fixed path
  main uses: the ten `..` paths, plus `preload.cjs`, `legacy-storage.html` and `diag-cpu.js` beside main.
  `legacy-storage.html` and `THIRD-PARTY-orca.txt` are copied beside the build. The build test checks `TARGETS` in
  the tree and in the staged layout (`build/app-files.mts` into a temporary folder). The install smoke checks it in
  the installed app.
- **A working tree needs the build.** `package.json` `main` is `dist/main/main.js`, and plugins and `bin/` require
  `dist/main/`. A build older than `main/` would run old code without a word, so:
  - `pnpm start` builds first;
  - the app in a working tree writes `сборка main устарела: …` to `main.log` and stderr and quits;
  - the test entries (smoke, transcripts, ported checks through `test/app-entry.cjs`), `scripts/typecheck.cjs` and the
    staging fail with one line that says what to run.

  The tests do not build by themselves: CI builds once per job, and a build inside a test would remove files that
  other test files read at the same time. The installed app has no `main/` folder, so there the check is one
  `existsSync`.
- **Plugins, `bin/` and `daemon/credits-tab.js` require `dist/main/`.** This is one mechanical commit
  (`scripts/move-main-requires.cjs`): 134 requires in 36 files. `test/unit/main-source-paths.test.mts` forbids the
  source paths afterwards.
