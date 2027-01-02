import { recommended } from '@effect/tsgo/oxlint-presets';
import { defineConfig } from 'vite-plus';
import { contractPack, effectPack, mainPack } from './build/pack-main.mjs';
import { helpersFromSource, scriptPacks } from './build/pack-scripts.mjs';

// Formatter and linter run on new and converted code only (plan 1.5): the legacy code is not reformatted.
// Everything that existed before the migration is listed here; new folders are checked by default.
const LEGACY = [
  // daemon/protocol.js and daemon/client.js, and the files the build writes into daemon/ (build/pack-scripts.mjs).
  'daemon/*.js',
  // main/ has no JavaScript since Migration 04 (its TypeScript is checked); its other files stay as they are.
  'main/**/*.json',
  'main/**/*.html',
  'main/**/*.txt',
  'plugins/**',
  // The scripts of the plugins' own windows and the sheets of all the windows, from before the migration. renderer/next/,
  // the pages, is checked like any new code (docs/plan-migration-05.md §3, Lint); renderer/dist/ is its build.
  'renderer/*.js',
  'renderer/*.css',
  'renderer/dist/**',
  'fonts/**',
  'icons/**',
  'docs/**',
  'build/kermach-setup.nsi',
  'build/make-setup.js',
  'build/update-stop.js',
  'test/golden/ported/**',
  // The frozen legacy daemon (docs/adr/0005): never edited, so never formatted.
  'test/fixtures/**',
  '.agents/**',
  '.claude/**',
  'dist/**',
  'out/**',
  '*.md',
  'pnpm-lock.yaml',
  'skills-lock.json',
];

export default defineConfig({
  fmt: {
    ignorePatterns: LEGACY,
    singleQuote: true,
    semi: true,
    printWidth: 120,
  },
  lint: {
    ignorePatterns: LEGACY,
    // Effect rules (@effect/tsgo; the `prepare` script patches oxlint and the tsrs vite-plus lints with). The preset
    // turns on type-aware linting. Oxlint takes its severities from here, not from the `diagnosticSeverity` of
    // daemon/next/tsconfig.json, so the kinds that are `error` there are `error` here too: `vp check` and
    // `pnpm typecheck` refuse the same code.
    extends: [recommended],
    rules: {
      'no-empty': 'warn',
      'effecttsgo/run-effect-inside-effect': 'error',
      'effecttsgo/try-catch-in-effect-gen': 'error',
      'effecttsgo/schema-number': 'error',
      'effecttsgo/unknown-in-effect-catch': 'error',
      // Off by default in @effect/tsgo; at zero in daemon/next on 0.76.0, so they hold that line.
      'effecttsgo/unsafe-effect-type-assertion': 'error',
      'effecttsgo/effect-try-without-catch': 'error',
      'effecttsgo/promise-all-in-effect': 'error',
      'effecttsgo/promise-race-in-effect': 'error',
      'effecttsgo/global-date-in-effect': 'error',
    },
    overrides: [
      {
        // The contract is written with effect/rpc, which is unstable at the tag by plan (docs/main-design.md §1: every
        // module of effect/rpc is `@stability unstable`; only Rpc.make, RpcGroup and Schema are used).
        files: ['contract/**'],
        rules: { 'effecttsgo/unstable-api-usage': 'off' },
      },
      {
        // The new pages are written with effect/ui and effect/rpc, experimental and unstable at the tag: off there by
        // the owners' decision (docs/answers-05-spikes.md §1.2), as in renderer/next/tsconfig.json.
        files: ['renderer/next/**'],
        rules: { 'effecttsgo/unstable-api-usage': 'off', 'effecttsgo/experimental-api-usage': 'off' },
      },
    ],
  },
  // Setup and teardown of a scenario start and stop a real daemon and look for leftover processes through PowerShell.
  // On a CI runner the teardown alone took more than the default 10 s (all tests green, the run red).
  test: {
    hookTimeout: 60000,
    // The limit of a test that names none of its own. With the default of 5 s five jobs were red in December only because the
    // machine was busy; a test that hangs is still red. A test that needs longer names its own limit, as before.
    testTimeout: 20000,
    // Diagnostics: a worker that ends with a code other than 0 says why (test/worker-exit.ts).
    setupFiles: ['test/worker-exit.ts', 'test/life-edges.setup.ts'],
    // The ratchet of the life edges: counted by the run itself, checked when it ends (test/life-edges.global.ts).
    // Before it, the temporary folder of the run (test/own-temp.global.ts).
    globalSetup: ['test/own-temp.global.ts', 'test/life-edges.global.ts'],
  },
  // One `vp pack` (`pnpm run build:daemon`, `pnpm run build`) builds all of dist/: the daemon bundle and main file by
  // file. `vp pack -F daemon` or `-F main` builds one of them; each cleans only its own output.
  pack: [
    // Daemon bundle (plan 1.6, used from Phase 4): daemon/next/main.ts -> dist/daemon-next.cjs.
    {
      name: 'daemon',
      entry: { 'daemon-next': 'daemon/next/main.ts' },
      outDir: 'dist',
      format: ['cjs'],
      platform: 'node',
      target: 'node24',
      sourcemap: true,
      dts: false,
      // Its own two files only: dist/main/ is main's (a `vp pack -F daemon` leaves it as it is).
      clean: ['dist/daemon-next.cjs', 'dist/daemon-next.cjs.map'],
      deps: {
        neverBundle: ['node-pty', '@xterm/headless', '@xterm/addon-serialize', 'electron'],
        // Effect goes inside the bundle: the daemon outlives app updates (plan 2), and a module loaded lazily from
        // node_modules could be replaced under a running daemon.
        alwaysBundle: ['effect'],
        // Effect is the only package the bundle may carry; anything else bundled by mistake fails the build.
        onlyBundle: ['effect'],
      },
      checks: { legacyCjs: false },
      // daemon/protocol.js requires ./platform: the bundle takes daemon/src/platform.ts, the same copy daemon/next
      // imports (Migration 04 S9).
      plugins: [helpersFromSource()],
    },
    // Main (Migration 04 S4, docs/main-design.md §3.2): main/**/*.js -> dist/main/, one file per source file.
    mainPack(),
    // The Effect of main's TypeScript modules in one file (build/effect-main.ts): dist/effect-main.cjs.
    effectPack(),
    contractPack(),
    // Migration 04 S9 (docs/main-design.md §11): the helpers and scripts of daemon/ and the CLI dist/bin/kermach.cjs.
    ...scriptPacks(),
  ],
});
