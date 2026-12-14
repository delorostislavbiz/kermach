// The place and size of windows between launches: %APPDATA%\Kermach\windows.json.
// The key is the project id (projects.projectId), or 'projects' for the Projects window.
import { screen } from 'electron';
import type { BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';

type Saved = { x: number; y: number; width: number; height: number; maximized?: boolean };
type Rect = { x: number; y: number; width: number; height: number };
export type Place = {
  bounds: { x?: number; y?: number; width: number; height: number };
  maximized: boolean;
  exact: Rect | null;
};

let file = '';
let log: (m: string) => void = () => {};
let saved: Record<string, Saved> = {};

/** Reads the file once per process. A corrupted or foreign file just means we start without saved places. */
export function init(dataDir: string, logFn?: (m: string) => void): void {
  if (file) return;
  file = path.join(dataDir, 'windows.json');
  if (logFn) log = logFn;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && raw.v === 1 && raw.windows && typeof raw.windows === 'object') saved = raw.windows;
  } catch {
    // no file or not ours: no saved places
  }
}

/** A saved place is usable if the title strip (the top 36 pixels) is visible for at least 100 pixels on some screen. */
export function reachable(s: Saved): boolean {
  if (![s.x, s.y, s.width, s.height].every(Number.isFinite) || s.width < 200 || s.height < 150) return false;
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const w = Math.min(s.x + s.width, a.x + a.width) - Math.max(s.x, a.x);
    const h = Math.min(s.y + 36, a.y + a.height) - Math.max(s.y, a.y);
    return w >= 100 && h >= 20;
  });
}

/**
 * Where to open a window: the saved place if the title can be reached with the mouse; otherwise the default size,
 * no larger than the work area, and with no x and y the window is centred on the screen.
 * exact is the saved place: track() sets it after the window is created.
 */
export function place(key: string, width: number, height: number): Place {
  const s = saved[key];
  if (s && reachable(s)) {
    const exact = { x: s.x, y: s.y, width: s.width, height: s.height };
    return { bounds: { ...exact }, maximized: !!s.maximized, exact };
  }
  const area = screen.getPrimaryDisplay().workAreaSize;
  return {
    bounds: { width: Math.min(width, area.width), height: Math.min(height, area.height) },
    maximized: false,
    exact: null,
  };
}

/**
 * Sets the saved place on a window and remembers its place on close. A maximized window is the normal place plus a maximized mark.
 * The place is set through setBounds right after creation: at a fractional screen scale (110%) a window made from options comes out larger
 * by 0.7%, and through setBounds by 1-2 pixels. Those pixels are rounding, not mouse movement: if the window was moved or stretched
 * by no more than 4 pixels, the previous place is written, otherwise the window would grow with every opening (probe spikes\step3-7\drift).
 * pl: what place() returned
 */
export function track(win: BrowserWindow, key: string, pl?: Place): void {
  const placed = pl && pl.exact;
  if (placed) win.setBounds(placed);
  win.on('close', () => {
    const nb = win.getNormalBounds();
    const same = placed && (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(nb[k] - placed[k]) <= 4);
    saved[key] = { ...(same ? placed : nb), maximized: win.isMaximized() };
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, windows: saved }, null, 2));
      fs.renameSync(file + '.tmp', file);
    } catch (e) {
      log(`windows.json не записан: ${String(e)}`);
    }
  });
}
