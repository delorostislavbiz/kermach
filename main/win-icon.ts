// An icon and a taskbar button of their own for separate program windows (t2116): the Dashboard, Tasks, Automations,
// and the site sign-in window of the automations. Before, they had the program icon, and Windows grouped them into one button with the project windows.
// The Projects window has no icon of its own (t2129): it sits under the program icon, and a click on the pinned Kermach opens it, as before t2116.
// As for the project window (project-window.js): its own appId gives its own button, and the window icon is on the button, in Alt+Tab and in the thumbnail.
// The icons are src\icons\win-<name>.ico, drawn from win-<name>.svg (spikes\t2116-tray\make-icons.js).
// The title of these windows is drawn by the page (frame: false), so the icon does not change there. macOS shows no window icons.

import fs from 'fs';
import path from 'path';
import { TARGETS } from './paths.ts';
import type { BrowserWindow } from 'electron';

export type WinName = 'dashboard' | 'tasks' | 'automations' | 'login';

export const file = (name: WinName): string => path.join(TARGETS.icons, `win-${name}.ico`);

/** The icon field for new BrowserWindow: the icon is there from the first frame. No file, or not Windows, gives empty. */
export function option(name: WinName): { icon?: string } {
  if (process.platform !== 'win32') return {};
  const f = file(name);
  return fs.existsSync(f) ? { icon: f } : {};
}

/** A taskbar button of its own: appId Kermach.w.<name>. Call it right after new BrowserWindow, before showing. */
export function dress(win: BrowserWindow, name: WinName): void {
  if (process.platform !== 'win32') return;
  win.setAppDetails({ appId: `Kermach.w.${name}` });
}
