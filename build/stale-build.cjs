// @ts-check
// Whether the builds of a working tree are older than their sources (Migration 04, docs/answers-04-s10.md §2 item 15).
// Plain CommonJS on purpose: its loaders require it from the sources before any build — scripts/typecheck.cjs,
// build/app-files.mts, build/pack-main.mjs (SCRIPT_BUILDS), test/app-entry.cjs (also inside Electron), and main's entry
// (dist/main/main.js, only in a tree: the installed app has no build/ folder). So it requires nothing of main/.
'use strict';
const fs = require('fs');
const path = require('path');

/** The root of the tree this file is in. */
const ROOT = path.join(__dirname, '..');

/**
 * The other builds of a working tree (Migration 04 S9, build/pack-scripts.mjs): each output and the source folders it
 * is built from. A bundle inlines the helpers of daemon/src, so every file of its folders counts.
 * @type {[string, string[]][]}
 */
const SCRIPT_BUILDS = [
  ['dist/bin/kermach.cjs', ['bin/src', 'daemon/src']],
  ...['platform', 'channel-arg', 'own-root', 'secrets', 'claude-statusline', 'codex-hook', 'credits-tab'].map(
    (n) => /** @type {[string, string[]]} */ ([`daemon/${n}.js`, ['daemon/src']]),
  ),
];

/**
 * Why a build of SCRIPT_BUILDS is missing or older than a file of its sources, or ''. The installed app has no
 * bin/src or daemon/src, so there it is always ''.
 * @param {string} root
 * @returns {string}
 */
function staleScripts(root) {
  for (const [out, dirs] of SCRIPT_BUILDS) {
    const srcs = dirs.filter((d) => fs.existsSync(path.join(root, d)));
    if (!srcs.length) continue;
    let built = 0;
    try {
      built = fs.statSync(path.join(root, out)).mtimeMs;
    } catch {
      return `${out} is missing: run "pnpm run build:daemon"`;
    }
    for (const d of srcs) {
      for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        if (!e.isFile() || !e.name.endsWith('.ts')) continue;
        if (built < fs.statSync(path.join(root, d, e.name)).mtimeMs) {
          return `${out} is older than ${d}/${e.name}: run "pnpm run build:daemon"`;
        }
      }
    }
  }
  return '';
}

/**
 * In a working tree (the sources of main/ beside dist/): why dist/main/ is not the build of main/, or '' when it is.
 * The builds of bin/src and daemon/src are checked too (staleScripts).
 * The installed app has no main/ folder, so there it is always ''. A source file newer than its built file, or one
 * without a built file, means the app would run old code.
 * @param {string} [root] the tree; this file's own by default
 * @returns {string}
 */
function staleBuild(root = ROOT) {
  const src = path.join(root, 'main');
  const out = path.join(root, 'dist', 'main');
  if (!fs.existsSync(src)) return '';
  if (!fs.existsSync(path.join(out, 'main.js'))) return `dist/main/main.js is missing: run "pnpm run build:daemon"`;
  // The Effect of main's TypeScript modules (build/effect-main.ts): the build of every .ts requires it.
  const effect = path.join(root, 'dist', 'effect-main.cjs');
  let effectAt = 0;
  try {
    effectAt = fs.statSync(effect).mtimeMs;
  } catch {
    // not built: 0, older than its source
  }
  if (effectAt < fs.statSync(path.join(root, 'build', 'effect-main.ts')).mtimeMs) {
    return `dist/effect-main.cjs is missing or older than build/effect-main.ts: run "pnpm run build:daemon"`;
  }
  // The payload check of the IPC adapter (build/contract-main.ts): the contract, bundled (Migration 04 S6).
  let contractAt = 0;
  try {
    contractAt = fs.statSync(path.join(root, 'dist', 'contract-main.cjs')).mtimeMs;
  } catch {
    // not built: 0, older than its sources
  }
  for (const f of [
    'build/contract-main.ts',
    ...['contract', 'contract/ipc'].flatMap((d) =>
      fs.existsSync(path.join(root, d))
        ? fs
            .readdirSync(path.join(root, d))
            .filter((n) => n.endsWith('.ts'))
            .map((n) => `${d}/${n}`)
        : [],
    ),
  ]) {
    if (fs.existsSync(path.join(root, f)) && contractAt < fs.statSync(path.join(root, f)).mtimeMs) {
      return `dist/contract-main.cjs is missing or older than ${f}: run "pnpm run build:daemon"`;
    }
  }
  /** @type {string[]} */
  const stack = [''];
  while (stack.length) {
    const rel = /** @type {string} */ (stack.pop());
    for (const e of fs.readdirSync(path.join(src, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) {
        stack.push(r);
        continue;
      }
      if (!/\.(c?js|html|ts)$/.test(e.name) || e.name.endsWith('.d.ts')) continue;
      let built = 0;
      try {
        // A TypeScript module is built to its name with .js, the preload to preload.cjs (build/pack-main.mjs).
        built = fs.statSync(path.join(out, r === 'preload.ts' ? 'preload.cjs' : r.replace(/\.ts$/, '.js'))).mtimeMs;
      } catch {
        // no built file: 0, older than its source
      }
      if (built < fs.statSync(path.join(src, r)).mtimeMs) {
        return `dist/main is older than main/${r.split(path.sep).join('/')}: run "pnpm run build:daemon"`;
      }
    }
  }
  return staleScripts(root);
}

/** The pages of the renderer build (renderer/next/vite.config.ts), and the folders they are built from. */
const RENDERER_PAGES = ['renderer/dist/project.html', 'renderer/dist/projects.html'];
const RENDERER_SOURCES = ['renderer/next', 'contract'];

/**
 * Main's start in a working tree (main/main.ts; the owners, docs/answers-05-s10.md §3.3): the page that is not built, or
 * ''. Without it a window opens empty. Its age is not asked here: `staleRenderer` does that for the staging and the tests.
 * @param {string} [root] the tree; this file's own by default
 * @returns {string}
 */
function missingPages(root = ROOT) {
  const page = RENDERER_PAGES.find((p) => !fs.existsSync(path.join(root, p)));
  return page ? `${page} is missing: run "pnpm run build"` : '';
}

/**
 * In a working tree (renderer/next/ beside renderer/dist/, Migration 05 S4, docs/renderer-design.md §8.4): why the
 * renderer build is missing or older than a file of renderer/next/ or contract/ (the bundle holds the contract's
 * schemas), or ''. Checked by the staging and by the test entry; main's start asks only whether the pages are there
 * (`missingPages`).
 * The installed app has no renderer/next/, so there it is always ''.
 * @param {string} [root] the tree; this file's own by default
 * @returns {string}
 */
function staleRenderer(root = ROOT) {
  if (!fs.existsSync(path.join(root, 'renderer', 'next'))) return '';
  let built = Infinity;
  for (const page of RENDERER_PAGES) {
    try {
      built = Math.min(built, fs.statSync(path.join(root, page)).mtimeMs);
    } catch {
      return `${page} is missing: run "pnpm run build:renderer"`;
    }
  }
  /** @type {string[]} */
  const stack = [...RENDERER_SOURCES];
  while (stack.length) {
    const rel = /** @type {string} */ (stack.pop());
    const dir = path.join(root, rel);
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        stack.push(r);
        continue;
      }
      if (!/\.(ts|html|css|json)$/.test(e.name)) continue;
      if (built < fs.statSync(path.join(root, r)).mtimeMs) {
        return `renderer/dist is older than ${r}: run "pnpm run build:renderer"`;
      }
    }
  }
  return '';
}

module.exports = { staleBuild, staleRenderer, missingPages, SCRIPT_BUILDS, RENDERER_PAGES };
