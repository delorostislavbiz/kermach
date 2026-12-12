// @ts-check
// The "agent is waiting for a human" signal on the taskbar (t108). The trigger is the same as for the sound (sound.js):
// the agent said it finished, asks for permission, or broke off, and its project window is not in view.
// - If there is a visible program window (a minimized one too: it has a taskbar button), the button flashes (flashFrame)
//   and shows an orange dot (setOverlayIcon). The window is the agent's project window; if none, the Projects window; if none, any visible one.
// - If there are no visible windows, there is no signal. There is no tray icon (t176): when the last window closes, the program exits.
// When any program window gets focus, the person is back: the flashing and the dot on the button are removed.
// In Orca on Windows there is neither flashFrame nor setOverlayIcon: its tray icon is always visible, and a dot on it is the whole signal
// (ref\orca-out\main\index.js: OUt draws the dot, HUt turns it on, it is removed on a window's show and restore).
// We have no tray icon, so for a minimized window the taskbar is used.
// Child windows (the screenshot edit window) do not flash: the owner window flashes. Focus in the edit window is not focus in the project window,
// so the project window under it flashes, just as the sound in sound.js (t12) plays when focus is not in the project window (t206).
// Hidden windows (show: false in probes) do not flash: they have no taskbar button, and nothing reaches the screen.

const { app, BrowserWindow, nativeImage } = require('electron');
const projects = require('./projects');
const projectWindow = require('./project-window');
const projectsWindow = require('./projects-window');
const i18n = require('./i18n');

// macOS (t222-B): a Dock button has no dot over the icon (setOverlayIcon); instead there is a badge on the program icon (app.dock.setBadge),
// one per program. flashFrame on macOS bounces the Dock icon.
const MAC = process.platform === 'darwin';

/** Windows that currently have the flashing and the dot. @type {Set<BrowserWindow>} */
const marked = new Set();
/** @type {Electron.NativeImage | null} */
let badge = null;
let listening = false;

/** The dot for the taskbar button: 16x16, the "needs an answer" colour (renderer\states.js), a dark ring. */
function badgeImage() {
  if (badge) return badge;
  const n = 16, buf = Buffer.alloc(n * n * 4);
  const c = (n - 1) / 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - c, y - c);
      if (d > c + 0.5) continue;
      const i = (y * n + x) * 4;
      // BGRA. Orange inside, a dark ring at the edge, so the dot reads on a light taskbar.
      const [b, g, r] = d <= c - 1 ? [0x55, 0xa8, 0xec] : [0x29, 0x17, 0x14];
      buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = 255;
    }
  }
  badge = nativeImage.createFromBitmap(buf, { width: n, height: n });
  return badge;
}

/** @param {(msg: string) => void} log */
function listen(log) {
  if (listening) return;
  listening = true;
  app.on('browser-window-focus', () => clear(log));
}

/** The person is back at the window: remove everything. @param {(msg: string) => void} log */
function clear(log) {
  const n = marked.size;
  for (const w of marked) {
    if (w.isDestroyed()) continue;
    w.flashFrame(false);
    if (!MAC) w.setOverlayIcon(null, '');
  }
  if (MAC && n) app.dock?.setBadge('');
  marked.clear();
  if (n) require('./tasks-badge').refresh(); // in place of the dot, restore the count of today's tasks (t1186)
  if (n) log(`внимание: снято — окно в фокусе (окон ${n})`);
}

/** The window currently has the "agent is waiting" dot. @param {BrowserWindow} w */
const isMarked = (w) => marked.has(w);
/** Whether there is at least one mark (macOS: one mark per program). */
const hasMarks = () => marked.size > 0;

/**
 * The agent is waiting for a human. Call it after the "project window is focused" check (sound.js), where no signal is needed.
 * @param {string} project the terminal's project folder; empty means the project is unknown
 * @param {string} what for the journal, for example "<sid> finished (hook)"
 * @param {(msg: string) => void} log
 */
function raise(project, what, log) {
  listen(log);
  // Child windows (the screenshot edit window, plugins\browser) have no taskbar button of their own, so the signal goes to their owner (t206).
  const visible = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && !w.getParentWindow());
  const own = project ? projectWindow.windowFor(projects.projectId(project)) : null;
  const target = [own, projectsWindow.current()].find((w) => w && visible.includes(w)) || visible[0] || null;
  if (!target) { log(`внимание: ${what} — видимых окон нет, сигнала нет`); return; }
  if (!target.isMinimized() && target.isFocused()) { log(`внимание: ${what} — окно «${target.getTitle()}» на виду, сигнала нет`); return; }
  target.flashFrame(true);
  if (MAC) app.dock?.setBadge('●');
  else target.setOverlayIcon(badgeImage(), i18n.t('attention.badge', 'Агент ждёт ответа'));
  marked.add(target);
  log(`внимание: ${what} — панель задач, окно «${target.getTitle()}»${target.isMinimized() ? ' (свёрнуто)' : ''}`);
}

module.exports = { raise, clear, badgeImage, isMarked, hasMarks };
