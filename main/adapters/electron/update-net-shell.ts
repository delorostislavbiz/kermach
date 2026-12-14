// The Electron edge of "Check for updates" (main/update.ts, Migration 04 S8): Chromium's network for the release list and
// the download (the ElectronNet layer of main/update-net.ts is built over net.request), and the browser for the release page.
// update.ts uses these two objects as it used them from `electron`.
import * as electron from 'electron';

/** Chromium's network: net.request for the release list and the installer download. */
export const net: Electron.Net = electron.net;
/** The ordinary browser: shell.openExternal for the release page. */
export const shell: Electron.Shell = electron.shell;
