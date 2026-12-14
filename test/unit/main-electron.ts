// The TypeScript modules of main/ that may load Electron at run time (plan-migration-04 §3.4, docs/main-architecture.md
// §2): the entry, the windows and the tray, the IPC layer and the Electron adapters. Each with its reason. Application
// modules converted in place in S8 that still take an Electron API are listed as debts: the list only shrinks.
// Used by main-layers.test.mts (the rule) and main-runtime.test.mts (what is made before ready imports no Electron).
// A type-only import (`import type … from 'electron'`) loads nothing and is not counted.

// 'types': the module names Electron only in a type-only import and loads nothing of it (main-layers.test.mts checks).
export type Why = 'entry' | 'window' | 'ipc' | 'adapter' | 'debt' | 'types';

/** Path under main/, with forward slashes -> [kind, reason]. */
export const ELECTRON_OK: Readonly<Record<string, readonly [Why, string]>> = {
  'ipc/adapter.ts': ['ipc', 'the only module that registers on ipcMain (Migration 04 S6)'],
  'main.ts': ['entry', 'the start order and the branches; the dialog of a channel that cannot be read'],
  'app.ts': ['entry', 'the app after the branches: the app, its sessions, the clipboard, the shell, the menu'],
  'window-buttons.ts': ['window', 'the title bar buttons of a window without a frame: BrowserWindow.fromWebContents'],
  'window-state.ts': ['window', "the place of a window on the screens: Electron's screen"],
  'legacy-storage.ts': ['window', 'the hidden file:// window that takes the old localStorage'],
  'app-scheme.ts': ['adapter', "the kermach-app:// scheme: Electron's protocol and net.fetch"],
  'settings.ts': [
    'debt',
    'converted in place (S8): the zoom of windows, settings:changed to every window, the system look, the folder picker',
  ],
  'projects.ts': ['debt', "converted in place (S8): Orca's project picture shrunk by nativeImage (a lazy require)"],
  'notify.ts': [
    'debt',
    "converted in place (S8): Windows notifications (Notification, app's name and paths); the rules stay beside them",
  ],
  'tray.ts': ['window', 'the tray icon and its menu; the holder process loads Electron only after its branch'],
  'dashboard-window.ts': ['window', 'the Dashboard window'],
  'project-window.ts': ['window', 'the project windows'],
  'projects-window.ts': ['window', 'the Projects window and its dialogs'],
  'layout.ts': ['types', 'the WebContents type of the window it lays out'],
  'win-icon.ts': ['types', 'the BrowserWindow type of the window whose icon it sets'],
};

/** The code of a TypeScript file without its comment lines and its type-only imports. */
export const runtimeCode = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^\s*import\s+type\s[^;]*;/gm, '');

/** Whether the code loads Electron: an import of 'electron' or a require of it. */
export const loadsElectron = (code: string): boolean =>
  /^\s*import\s[^;]*?from\s+['"]electron['"]|^\s*import\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/m.test(
    code,
  );
