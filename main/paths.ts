// The app's own paths (Migration 04 S4, docs/main-design.md §3.6). Main runs from dist/main/ (one built file per file
// of main/), one folder deeper than the sources, so a path made from `__dirname` and '..' would point into dist/.
// Every path into the app is made here, from one root found once and checked.
// A test may still load this source file (vitest): the root is then one folder up instead of two.
// Whether a tree's build is older than its sources is not asked here: build/stale-build.cjs, plain JavaScript, because
// its loaders run before any build (docs/answers-04-s10.md §2 item 15).
import fs from 'node:fs';
import path from 'node:path';

/** The folder of main's own files: dist/main in the app, main/ for a test that loads a source file. */
export const MAIN_DIR: string = __dirname;
const BUILT = path.basename(path.dirname(MAIN_DIR)) === 'dist';
/** The app root: the folder with package.json, renderer/, plugins/, daemon/, icons/ (resources\app when installed). */
export const APP_ROOT: string = BUILT ? path.join(MAIN_DIR, '..', '..') : path.join(MAIN_DIR, '..');
if (!fs.existsSync(path.join(APP_ROOT, 'package.json'))) {
  throw new Error(`Kermach: no package.json in the app root ${APP_ROOT} (found from ${MAIN_DIR})`);
}

/** A path under the app root. */
export const appPath = (...parts: string[]): string => path.join(APP_ROOT, ...parts);
/** A path beside main's own files. */
export const mainPath = (...parts: string[]): string => path.join(MAIN_DIR, ...parts);

/** Every fixed path main uses, by its user. The build test and the install smoke check that each one exists. */
export const TARGETS = {
  /** app-scheme.ts: the root served by kermach-app:// */
  appRoot: APP_ROOT,
  /** sender.ts: the pages a sender must come from (the sender check) */
  renderer: appPath('renderer'),
  /** projects-window.ts: the Projects window */
  projectsPage: appPath('renderer', 'projects.html'),
  /** dashboard-window.ts: the Dashboard plugin's folder */
  dashboard: appPath('plugins', 'dashboard'),
  /** plugins.ts: the built-in plugins */
  plugins: appPath('plugins'),
  /** notify.ts, tray.ts, win-icon.ts */
  icons: appPath('icons'),
  /** terminals/launch-spec.ts: the credits tab is run by node from daemon/ */
  creditsTab: appPath('daemon', 'credits-tab.js'),
  /**
   * project-window.ts, projects-window.ts: the shared preload, built beside main. Its source is TypeScript
   * (main/preload.ts, S6), so a test that loads a source file of main/ gets the build too.
   */
  preload: BUILT ? mainPath('preload.cjs') : appPath('dist', 'main', 'preload.cjs'),
  /** legacy-storage.ts: the hidden file:// page of the localStorage move, copied beside main by the build */
  legacyStoragePage: mainPath('legacy-storage.html'),
  /** hang-watch.ts: the watch thread loads it by this path (a test that loads the sources gets the source, main/diag-cpu.ts) */
  diagCpu: mainPath(BUILT ? 'diag-cpu.js' : 'diag-cpu.ts'),
  /** ipc/adapter.ts: the payload check of the IPC adapter (build/contract-main.ts), loaded at its first use */
  contractCheck: appPath('dist', 'contract-main.cjs'),
};
