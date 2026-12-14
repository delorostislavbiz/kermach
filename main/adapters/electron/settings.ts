// The Electron edge of the settings (main/settings.ts, Migration 04 part B, item 14): the system language, the pages
// and windows the zoom and the theme go to, the system look and the macOS accent, and the folder picker. Electron is
// taken at the call, as settings.ts took it from its import: the probes that load settings.js under Node with an
// Electron of their own (Module._load) give it to this file the same way, and the transcript recorder's replaced
// dialog methods are the ones called.
import type { SettingsHost } from '../../settings.ts';

const electron = (): typeof import('electron') => require('electron');

/** The live host of the settings. */
export const host: SettingsHost = {
  getLocale: () => electron().app.getLocale(),
  preferredLanguages: () => electron().app.getPreferredSystemLanguages(),
  whenReady: () => electron().app.whenReady(),
  onPageCreated: (fn) => {
    electron().app.on('web-contents-created', (_e, w) => fn(w));
  },
  allPages: () => electron().webContents.getAllWebContents(),
  windows: () => electron().BrowserWindow.getAllWindows(),
  systemDark: () => electron().nativeTheme.shouldUseDarkColors,
  themeSource: () => electron().nativeTheme.themeSource,
  setThemeSource: (source) => {
    electron().nativeTheme.themeSource = source;
  },
  onSystemLook: (fn) => {
    electron().nativeTheme.on('updated', fn);
  },
  accentColor: () => electron().systemPreferences.getAccentColor(),
  onAccent: (fn) => {
    electron().systemPreferences.on('accent-color-changed', fn);
  },
  pickFolder: (from, ask) => {
    const { BrowserWindow, dialog } = electron();
    const opt = { ...ask, properties: [...ask.properties] };
    const parent = BrowserWindow.fromWebContents(from as Electron.WebContents);
    return parent ? dialog.showOpenDialog(parent, opt) : dialog.showOpenDialog(opt);
  },
};
