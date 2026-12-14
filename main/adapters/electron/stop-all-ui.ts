// The Electron edge of the full stop (main/stop-all.ts, Migration 04 S8): the question box, the window it opens under and
// the program's exit. stop-all.ts uses these three objects as it used them from `electron`, and the probe of the stop without
// a daemon client (test/unit/stop-fallback.test.mts) replaces this module with the same three objects it gave for `electron`.
import * as electron from 'electron';

/** The program: quit() after the full stop. */
export const app: Electron.App = electron.app;
/** The "Stop everything?" question box. */
export const dialog: Electron.Dialog = electron.dialog;
/** The window the question opens under: the focused or a visible one, otherwise a hidden window of its own. */
export const BrowserWindow: typeof Electron.BrowserWindow = electron.BrowserWindow;
