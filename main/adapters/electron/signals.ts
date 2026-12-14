// The Electron edge of the "waiting for you" signals (Migration 04 part B, item 14): the taskbar of attention.ts and
// tasks-badge.ts, the beep of sound.ts and the Windows notifications of notify.ts. Each module declares its port and
// loads this file at its first use, as it loaded Electron before. Electron is taken at the call, not at the load: the
// probes that load these modules under Node load this file too, and the transcript recorder replaces Electron's
// methods on its objects (shell.beep, Notification.prototype.show) after the load.
import type { Taskbar } from '../../attention.ts';
import type { Beeper } from '../../sound.ts';
import type { Toasts } from '../../notify.ts';

const electron = (): typeof import('electron') => require('electron');

/** The taskbar: the windows with their buttons, the focus, the pictures over a button and the Dock badge. */
export const taskbar: Taskbar = {
  windows: () => electron().BrowserWindow.getAllWindows(),
  onFocus: (fn) => {
    electron().app.on('browser-window-focus', fn);
  },
  icon: (bgra, width, height) => electron().nativeImage.createFromBitmap(bgra, { width, height }),
  dockBadge: (text) => {
    electron().app.dock?.setBadge(text);
  },
};

/** The system beep (shell.beep: the Windows default sound). */
export const beeper: Beeper = {
  beep: () => electron().shell.beep(),
};

/** Electron's Notification and what the notification ID needs of the app. */
export const toasts: Toasts = {
  appName: () => electron().app.getName(),
  packaged: () => electron().app.isPackaged,
  setActivator: (clsid) => electron().app.setToastActivatorCLSID(clsid),
  supported: () => {
    const { Notification } = electron();
    return typeof Notification === 'function' && Notification.isSupported();
  },
  create: (o) => new (electron().Notification)(o),
};
