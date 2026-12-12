// @ts-check
// The number of open tasks for today on the program's taskbar icon (t1186, Todoist's "icon with a counter").
// We take the number from the Tasks plugin (globalThis[Symbol.for('kermach.tasks')].summary: today and overdue, all projects)
// every 30 s and when focus returns. If there are tasks, the button of every visible window gets a blue badge with the number (setOverlayIcon),
// and with no tasks the badge is removed. For 100 and more, "99+" does not fit, so we draw "++".
// The orange "agent waits" dot (attention.js) is more important: we leave a window that has it alone, and when it is removed, attention calls refresh().
// macOS: the Dock has no badge over the icon, so the number goes to app.dock.setBadge while there is no "agent waits" mark.
// t1223: off by default, because people confused the badge with the "agent waits" signal. It is turned on by the switch "Task count on the program icon"
// in the Tasks window's "Customize panel" (prefs.json, badge); when off, read() gives 0 and the badge is removed.
// A separate entry from the Tasks window is needed because that window may not be open: summary reads the task files itself.

const POLL_MS = 30000;
const MAC = process.platform === 'darwin';
/** A 3x5 font, rows of 3 bits. */
const FONT = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 1, 1], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '+': [0, 2, 7, 2, 0],
};

/** @type {Map<string, any>} */
const cache = new Map();
let count = 0;
/** @type {NodeJS.Timeout | null} */
let timer = null;
let listening = false;

/** The number from the Tasks plugin; no plugin or a failure gives 0. @returns {number} */
function read() {
  try {
    const api = /** @type {any} */ (globalThis)[Symbol.for('kermach.tasks')];
    if (!api || !api.badgeOn || !api.badgeOn()) return 0;
    const n = api.summary('').n;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { return 0; }
}

/** The badge text: 1-99, more gives "++". @param {number} n */
const labelOf = (n) => (n > 99 ? '++' : String(n));

/** A 32x32 badge: a blue circle, a white number. @param {number} n */
function image(n) {
  const text = labelOf(n);
  if (cache.has(text)) return cache.get(text);
  const { nativeImage } = require('electron');
  const S = 32, buf = Buffer.alloc(S * S * 4), c = (S - 1) / 2;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > c + 0.5) continue;
    const i = (y * S + x) * 4;
    const [b, g, r] = d <= c - 2 ? [0xd8, 0x6a, 0x25] : [0x29, 0x17, 0x14]; // BGRA: blue #256AD8, a dark ring
    buf[i] = b; buf[i + 1] = g; buf[i + 2] = r; buf[i + 3] = 255;
  }
  const k = text.length === 1 ? 4 : 3; // the font cell size
  const w = (text.length * 3 + (text.length - 1)) * k, h = 5 * k;
  const x0 = Math.round((S - w) / 2), y0 = Math.round((S - h) / 2);
  text.split('').forEach((ch, ci) => {
    const rows = /** @type {any} */ (FONT)[ch];
    for (let ry = 0; ry < 5; ry++) for (let rx = 0; rx < 3; rx++) {
      if (!(rows[ry] & (4 >> rx))) continue;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
        const i = ((y0 + ry * k + dy) * S + x0 + (ci * 4 + rx) * k + dx) * 4;
        buf[i] = buf[i + 1] = buf[i + 2] = 255; buf[i + 3] = 255;
      }
    }
  });
  const img = nativeImage.createFromBitmap(buf, { width: S, height: S });
  cache.set(text, img);
  return img;
}

/** Windows with a taskbar button: visible, not child windows. */
function targets() {
  const { BrowserWindow } = require('electron');
  return BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible() && !w.getParentWindow());
}

/**
 * Set the badge by the number n on the windows wins; windows with the "agent waits" mark are skipped.
 * @param {number} n @param {any[]} wins @param {(w: any) => boolean} [skip]
 */
function paint(n, wins, skip = () => false) {
  for (const w of wins) {
    if (skip(w)) continue;
    if (n > 0) w.setOverlayIcon(image(n), `${require('./i18n').t('tasks.badge', 'Дел на сегодня')}: ${n}`);
    else w.setOverlayIcon(null, '');
  }
}

/** Apply the current number to all windows. */
function refresh() {
  const attention = require('./attention');
  if (MAC) {
    const { app } = require('electron');
    if (!attention.hasMarks()) app.dock?.setBadge(count > 0 ? String(count) : '');
    return;
  }
  paint(count, targets(), (w) => attention.isMarked(w));
}

/** Reread the number and apply it. @param {(msg: string) => void} [log] */
let last = 0;
function tick(log, force) {
  if (!force && Date.now() - last < 5000) return; // frequent alt-tabbing does not reread the task files
  last = Date.now();
  const n = read();
  const changed = n !== count;
  count = n;
  refresh();
  if (changed && log) log(`значок: дел на сегодня ${n}`);
}

/** Start the polling; call it once after plugins.register. @param {(msg: string) => void} log */
function start(log) {
  if (timer) return;
  const { app } = require('electron');
  if (!listening) { listening = true; app.on('browser-window-focus', () => tick(log)); }
  /** @type {any} */ (globalThis)[Symbol.for('kermach.tasksBadge')] = () => tick(log, true);
  timer = setInterval(() => tick(log, true), POLL_MS);
  timer.unref?.();
  setTimeout(() => tick(log, true), 3000).unref?.();
}

function stop() { if (timer) clearInterval(timer); timer = null; }

module.exports = { start, stop, tick, refresh, image, labelOf, read, paint, _count: () => count };
