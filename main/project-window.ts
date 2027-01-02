// Project windows: a project has one window, and all windows live in one main process.
// A window has its own appId (Kermach.p.<project id>), hence its own taskbar button, and the project's coloured icon.
// The window's page draws the icon (a canvas can do SVG, nativeImage cannot) and sends a PNG; it is also saved in icons\,
// so from the second opening the icon is there at once and not after the page loads.
// The window's place and size are handled by window-state.js.
// Site tabs (the bundled Browser plugin, plugins\browser\) use the webview tag; its protection is set by plugins\browser\main.js.
import { app, BrowserWindow, nativeImage } from 'electron';
// The channels of the groups projects and windows (contract/ipc/) go through main's IPC adapter (Migration 04 S6).
// The events main pushes to a page go through the adapter's typed emit (contract/events.ts, Migration 04 S6).
import { emit, part } from './ipc/adapter.ts';
import * as sender from './sender.ts';
import * as appScheme from './app-scheme.ts';
import * as legacyStorage from './legacy-storage.ts';
import * as pages from './pages.ts';
import * as startWatch from './start-watch.ts';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { TARGETS } from './paths.ts';
import * as windowState from './window-state.ts';
import * as settings from './settings.ts';
import * as windowButtons from './window-buttons.ts';
import * as browser from '../plugins/browser/main.js';
import * as pluginBridge from './plugin-bridge.ts';

const serveProjects = part('projects');
const serveWindows = part('windows');

/** macOS (t222-B): the window has no icon, menu or appId of its own, so these calls are for Windows only. */
const MAC = process.platform === 'darwin';

type Project = import('./projects').Project;
type Ctx = { dataDir: string; log: (m: string) => void };

let ctx: Ctx | null = null;
/** Project id to its window. */
const windows: Map<string, BrowserWindow> = new Map();
/** The window's webContents id to the project: the main process uses it to learn which project a call came from. */
const byContents: Map<number, Project> = new Map();

const iconDir = () => path.join((ctx as Ctx).dataDir, 'icons');
/** The colour and the picture are in the file name: if the colour changed, the icon is drawn anew. The same goes for the project's picture, by its hash. */
const iconFile = (p: Project) =>
  path.join(
    iconDir(),
    `${p.id}-${String(p.color).replace(/[^0-9a-z]/gi, '')}-${String(p.icon).replace(/[^0-9a-z-]/gi, '')}${p.image ? `-${crypto.createHash('sha1').update(p.image).digest('hex').slice(0, 8)}` : ''}.png`,
  );

/** The handlers, once per process. */
function register(c: Ctx) {
  if (ctx) return;
  // We take only dataDir and log (t683): notify.reopen calls open with a trimmed ctx, and the other fields of the main ctx are not read here.
  ctx = { dataDir: c.dataDir, log: c.log };
  windowState.init(c.dataDir, c.log);
  settings.register(c);
  // Custom svg icons (t2117, t2124): the file of the icons, which settings:first reads, and the channels that change it.
  require('./tab-look').initIcons(c);
  windowButtons.register();
  browser.register(c, projectOf);
  // The browser's commands behind plugin:call (docs/main-design.md §8.3): all 15; the Projects window registers only the three of the switch.
  pluginBridge.registerCore('browser', browser.core);
  // The Markdown plugin (t220): the handlers are always set, and they answer only while the plugin is on (the default comes from the plugin's plugin.json, and since t348 it is on).
  require('../plugins/markdown/main').register(c, projectOf);
  pluginBridge.registerCore('markdown', require('../plugins/markdown/main').core);
  // The plugins' main parts by the main field in plugin.json (t256): one channel plugin:call; when the window closes, the project's instances stop.
  pluginBridge.register(c, { projectOf, windowFor });
  // The automations dot (t252): the project window calls auto:summary also when the program was launched straight with --project, without the Projects window.
  require('../plugins/automations/app').register(c);
  pluginBridge.registerCore('automations', require('../plugins/automations/app').core);
  serveProjects('project:info', (e) => {
    if (!sender.allowed(e, 'project:info')) return sender.refused();
    const p = byContents.get(e.sender.id);
    if (!p) return null;
    const { id, name, path: dir, color, icon, image, bypass } = p;
    return { id, name, path: dir, color, icon, image, ...(bypass === true && { bypass }) };
  });
  serveWindows('win:icon', (e, dataUrl) => {
    if (!sender.allowed(e, 'win:icon')) return;
    const p = byContents.get(e.sender.id);
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!p || !win || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) return;
    const img = nativeImage.createFromDataURL(dataUrl);
    if (img.isEmpty()) return;
    // macOS (t222-B): the window has no icon of its own, only the program has one in the Dock.
    if (!MAC) win.setIcon(img);
    const file = iconFile(p);
    if (fs.existsSync(file)) return;
    try {
      fs.mkdirSync(iconDir(), { recursive: true });
      for (const f of fs.readdirSync(iconDir()))
        if (f.startsWith(`${p.id}-`)) fs.rmSync(path.join(iconDir(), f), { force: true });
      fs.writeFileSync(file, img.toPNG());
      c.log(`значок проекта ${p.name}: ${file}`);
    } catch (err) {
      c.log(`значок проекта ${p.name} не сохранён: ${String(err)}`);
    }
  });
}

/**
 * Opens the project window or brings an already open one forward.
 * p: a project from the shared list (main\projects.js)
 * opt: show: false means the window is not shown (for probes: it does not take focus)
 */
function open(c: Ctx, p: Project, opt: { show?: boolean } = {}): BrowserWindow {
  register(c);
  legacyStorage.register(c);
  const had = windows.get(p.id);
  if (had && !had.isDestroyed()) {
    if (had.isMinimized()) had.restore();
    had.focus();
    return had;
  }
  const pl = windowState.place(p.id, 1560, 960);
  const icon = iconFile(p);
  const win = new BrowserWindow({
    ...pl.bounds,
    minWidth: 640,
    minHeight: 400,
    // The 36 px title bar with the project's colour and icon is drawn by the page (renderer/next/project.html), as in the Projects window.
    // macOS (t233): the native three buttons sit on the left over the page's title bar, and the page hides its own buttons.
    ...(MAC ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 11 } } : { frame: false }),
    show: false,
    backgroundColor: settings.background(),
    title: `${p.name} — Kermach`,
    ...(fs.existsSync(icon) ? { icon } : {}),
    // webviewTag is for site tabs. The page does not choose the guest's settings: plugins\browser\main.js overwrites them.
    webPreferences: { preload: TARGETS.preload, contextIsolation: true, sandbox: true, webviewTag: true },
  });
  // macOS only (main/settings.ts dress).
  settings.dress(win);
  // Windows and Linux only: on macOS the window has no such methods, and there is one menu for the whole program (main.js).
  if (!MAC) {
    win.setAppDetails({ appId: `Kermach.p.${p.id}` });
    win.setMenu(null);
  }
  // The title is the project name; the page does not override it.
  win.on('page-title-updated', (ev) => ev.preventDefault());
  // The window lost focus (t154): a signal to the page that the person left the window. The page cannot tell this from focus moving into a site page,
  // and nobody would see the Ctrl release after leaving, so the Ctrl+Tab selection would hang (walkCancel in project-page.js).
  win.on('blur', () => {
    if (!win.webContents.isDestroyed()) emit(win.webContents, 'win:blur');
  });
  // The window is in focus again (t484): the page's focus does not arrive if a click went straight into a site tab, and the project's frame would stay pale.
  win.on('focus', () => {
    if (!win.webContents.isDestroyed()) emit(win.webContents, 'win:focus');
  });
  windowState.track(win, p.id, pl);
  browser.attach(win, p);
  const wcId = win.webContents.id;
  windows.set(p.id, win);
  byContents.set(wcId, p);
  win.on('closed', () => {
    windows.delete(p.id);
    byContents.delete(wcId);
    pluginBridge.closeProject(p.id);
  });
  if (opt.show !== false) win.once('ready-to-show', () => (pl.maximized ? win.maximize() : win.show()));
  // From its own scheme, not from disk (t1404): under the window's CSP a user plugin cannot load a file from disk (main\app-scheme.js).
  // First the localStorage snapshot from file:// (t1409): a window on a new origin would otherwise start with an empty storage.
  pages.tellWayBack(c.log);
  // The page has its project in the address: its first picture needs it (main/first-look.ts).
  const page = `${pages.NEXT_PAGE.project}?id=${encodeURIComponent(p.id)}`;
  // No ready-to-show for long: the journal says why (D-063).
  const step = startWatch.watch(win, { name: `окно проекта ${p.id}`, log: c.log, app });
  void legacyStorage.take().then(() => {
    step('перенос localStorage пройден');
    if (!win.isDestroyed()) void win.loadURL(appScheme.pageUrl(page));
    // A PLANTED FAULT, never to be merged.
    setTimeout(() => void (require('./terminals') as typeof import('./terminals.ts')).openFromPlugin(p, { kind: 'claude' }), 2000);
  });
  c.log(`окно проекта ${p.path}`);
  return win;
}

/** The look of a new page before its first read (D-065, D-068); the scheme asks for it when the page is already loading. */
function firstLook(): string {
  const off = [...byContents.values()].filter((p) => settings.sideOff(p.path)).map((p) => p.id);
  return (require('./first-look') as typeof import('./first-look.ts')).script(settings.look(), {
    mac: MAC,
    sideOff: off,
  });
}

/** The project of the window that a call came from; null if it is not a project window. */
const projectOf = (wc: import('electron').WebContents) => byContents.get(wc.id) || null;

/**
 * Show a tab in the project window (t1472, a click on an agent in the Dashboard): term:show, as for ctx.openTab.
 * If the window was just opened, the page subscribes to term:show after its first awaits (project-page.js), so we wait
 * until it draws this tab's panel ([data-sid]), for no longer than SHOW_WAIT_MS; if it does not, we send anyway (the page remembers wantShow).
 * id: the project id
 */
function showTab(id: string, sid: string) {
  const w = windowFor(id);
  if (!w) return false;
  const wc = w.webContents;
  const send = () => {
    if (!wc.isDestroyed()) emit(wc, 'term:show', { sid });
  };
  const sel = JSON.stringify(`[data-sid="${sid.replace(/["\\]/g, '')}"]`);
  const t0 = Date.now();
  const tick = () => {
    if (wc.isDestroyed()) return;
    if (Date.now() - t0 > SHOW_WAIT_MS) return send();
    if (wc.isLoading() || !wc.getURL()) return void setTimeout(tick, 200);
    wc.executeJavaScript(`!!document.querySelector(${sel})`).then(
      (ok) => (ok ? send() : setTimeout(tick, 200)),
      () => setTimeout(tick, 200),
    );
  };
  tick();
  return true;
}
const SHOW_WAIT_MS = 15000;

/** An open project window by its id; null if there is none. */
function windowFor(id: string) {
  const w = windows.get(id);
  return w && !w.isDestroyed() ? w : null;
}

/** The pages of the open project windows. */
const openWindows = () => [...windows.values()].filter((w) => !w.isDestroyed()).map((w) => w.webContents);

/**
 * A project was removed from the list (t1678, d679): its icons `<id>-….png` are deleted from the icons folder, otherwise the file lies there forever.
 * Returns the number of deleted files; if there is no folder, 0.
 */
function forgetIcons(dataDir: string, id: string) {
  const dir = path.join(dataDir, 'icons');
  let n = 0;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const f of names) {
    if (!f.startsWith(`${id}-`) || !f.endsWith('.png')) continue;
    try {
      fs.rmSync(path.join(dir, f), { force: true });
      n++;
    } catch {
      /* the file is busy, so it stays until the next deletion */
    }
  }
  return n;
}

export { open, firstLook, projectOf, windowFor, openWindows, showTab, forgetIcons };
