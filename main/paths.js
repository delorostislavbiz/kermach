// @ts-check
// The app's own paths (Migration 04 S4, docs/main-design.md §3.6). Main runs from dist/main/ (one built file per file
// of main/), one folder deeper than the sources, so a path made from `__dirname` and '..' would point into dist/.
// Every path into the app is made here, from one root found once and checked.
// A test may still load a source file of main/ (main/paths.js): the root is then one folder up instead of two.
const fs = require('fs');
const path = require('path');

/** The folder of main's own files: dist/main in the app, main/ for a test that loads a source file. */
const MAIN_DIR = __dirname;
const BUILT = path.basename(path.dirname(MAIN_DIR)) === 'dist';
/** The app root: the folder with package.json, renderer/, plugins/, daemon/, icons/ (resources\app when installed). */
const APP_ROOT = BUILT ? path.join(MAIN_DIR, '..', '..') : path.join(MAIN_DIR, '..');
if (!fs.existsSync(path.join(APP_ROOT, 'package.json'))) {
  throw new Error(`Kermach: no package.json in the app root ${APP_ROOT} (found from ${MAIN_DIR})`);
}

/** A path under the app root. @param {...string} parts */
const appPath = (...parts) => path.join(APP_ROOT, ...parts);
/** A path beside main's own files. @param {...string} parts */
const mainPath = (...parts) => path.join(MAIN_DIR, ...parts);

/** Every fixed path main uses, by its user. The build test and the install smoke check that each one exists. */
const TARGETS = {
  /** app-scheme.js: the root served by kermach-app:// */
  appRoot: APP_ROOT,
  /** sender.js: the pages a sender must come from (the sender check) */
  renderer: appPath('renderer'),
  /** projects-window.js: the Projects window */
  projectsPage: appPath('renderer', 'projects.html'),
  /** dashboard-window.js: the Dashboard plugin's folder */
  dashboard: appPath('plugins', 'dashboard'),
  /** plugins.js: the built-in plugins */
  plugins: appPath('plugins'),
  /** notify.js, tray.js, win-icon.js */
  icons: appPath('icons'),
  /** terminals.js: the credits tab is run by node from daemon/ */
  creditsTab: appPath('daemon', 'credits-tab.js'),
  /**
   * project-window.js, projects-window.js: the shared preload, built beside main. Its source is TypeScript
   * (main/preload.ts, S6), so a test that loads a source file of main/ gets the build too.
   */
  preload: BUILT ? mainPath('preload.cjs') : appPath('dist', 'main', 'preload.cjs'),
  /** legacy-storage.js: the hidden file:// page of the localStorage move, copied beside main by the build */
  legacyStoragePage: mainPath('legacy-storage.html'),
  /** hang-watch.js: the watch thread loads it by this path (a test that loads the sources gets the source, main/diag-cpu.ts) */
  diagCpu: mainPath(BUILT ? 'diag-cpu.js' : 'diag-cpu.ts'),
  /** ipc/adapter.ts: the payload check of the IPC adapter (build/contract-main.ts), loaded at its first use */
  contractCheck: appPath('dist', 'contract-main.cjs'),
};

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
        if (!e.isFile() || !/\.ts$/.test(e.name)) continue;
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
 * @param {string} [root]
 * @returns {string}
 */
function staleBuild(root = APP_ROOT) {
  const src = path.join(root, 'main');
  const out = path.join(root, 'dist', 'main');
  if (!fs.existsSync(src)) return '';
  if (!fs.existsSync(path.join(out, 'main.js'))) return `dist/main/main.js is missing: run "pnpm run build:daemon"`;
  // The Effect of main's TypeScript modules (build/effect-main.ts): the build of every .ts requires it.
  const effect = path.join(root, 'dist', 'effect-main.cjs');
  let effectAt = 0;
  try {
    effectAt = fs.statSync(effect).mtimeMs;
  } catch {}
  if (effectAt < fs.statSync(path.join(root, 'build', 'effect-main.ts')).mtimeMs) {
    return `dist/effect-main.cjs is missing or older than build/effect-main.ts: run "pnpm run build:daemon"`;
  }
  // The payload check of the IPC adapter (build/contract-main.ts): the contract, bundled (Migration 04 S6).
  let contractAt = 0;
  try {
    contractAt = fs.statSync(path.join(root, 'dist', 'contract-main.cjs')).mtimeMs;
  } catch {}
  for (const f of ['build/contract-main.ts', ...['contract', 'contract/ipc'].flatMap((d) =>
    fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)).filter((n) => n.endsWith('.ts')).map((n) => `${d}/${n}`) : [])]) {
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
      } catch {}
      if (built < fs.statSync(path.join(src, r)).mtimeMs) {
        return `dist/main is older than main/${r.split(path.sep).join('/')}: run "pnpm run build:daemon"`;
      }
    }
  }
  return staleScripts(root);
}

module.exports = { APP_ROOT, MAIN_DIR, appPath, mainPath, TARGETS, staleBuild, SCRIPT_BUILDS };
