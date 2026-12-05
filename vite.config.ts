import { defineConfig } from 'vite-plus';

// Formatter and linter run on new and converted code only (plan 1.5): the legacy code is not reformatted.
// Everything that existed before the migration is listed here; new folders are checked by default.
const LEGACY = [
  'bin/**',
  'daemon/*.js',
  'main/**',
  'plugins/**',
  'renderer/**',
  'fonts/**',
  'icons/**',
  'docs/**',
  'build/kermach-setup.nsi',
  'build/make-setup.js',
  'build/update-stop.js',
  'build/make-exe.js',
  'test/golden/ported/**',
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
    rules: {
      'no-empty': 'warn',
    },
  },
  // Setup and teardown of a scenario start and stop a real daemon and look for leftover processes through PowerShell.
  // On a CI runner the teardown alone took more than the default 10 s (all tests green, the run red).
  test: {
    hookTimeout: 60000,
    // Diagnostics: a worker that ends with a code other than 0 says why (test/worker-exit.ts).
    setupFiles: ['test/worker-exit.ts', 'test/life-edges.setup.ts'],
    // The ratchet of the life edges: counted by the run itself, checked when it ends (test/life-edges.global.ts).
    globalSetup: ['test/life-edges.global.ts'],
  },
  // Daemon bundle (plan 1.6, used from Phase 4): daemon/next/main.ts -> dist/daemon-next.cjs.
  pack: {
    entry: { 'daemon-next': 'daemon/next/main.ts' },
    outDir: 'dist',
    format: ['cjs'],
    platform: 'node',
    target: 'node24',
    sourcemap: true,
    dts: false,
    clean: true,
    external: ['node-pty', '@xterm/headless', '@xterm/addon-serialize', 'electron'],
    // Effect goes inside the bundle: the daemon outlives app updates (plan 2), and a module loaded lazily from
    // node_modules could be replaced under a running daemon.
    noExternal: ['effect'],
  },
});
