// @ts-check
// Who sent a window call (t112). The second layer after t61 (navigation): answer only the main frame of our own page,
// index.html or projects.html from the renderer folder next to the program code (the project window goes by the scheme kermach-app://app/renderer/, t1404).
// preload runs on any address of the main frame. If the window's page were replaced, a foreign page would get
// the whole window.kermach bridge, while the window would still count as a project window (projectOf, term:write subscriptions go by e.sender).
// Plugin code is attached by a <script> tag in the page itself (renderer\project-page.js); its calls come from the main frame and pass.
// A site tab's guest (browser:picked from plugins\browser\guest-preload.cjs) does not come here: it has its own address and its own check.
const path = require('path');
const { TARGETS } = require('./paths');
const { fileURLToPath } = require('url');
const appScheme = require('./app-scheme');

const PAGES = TARGETS.renderer;

/** @type {(m: string) => void} */
let log = () => {};
/** The last refusal line per channel and address: no more often than once a second, so a foreign page cannot flood the journal. @type {Map<string, number>} */
const said = new Map();

/** The main process journal, from main.js. @param {(m: string) => void} fn */
function init(fn) { log = fn; }

/**
 * Whether the call came from the main frame of a program page. Otherwise a line goes to main.log and the result is false.
 * @param {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} e
 * @param {string} channel
 */
function allowed(e, channel) {
  const frame = e.senderFrame;
  let why = '';
  let url = '';
  if (!frame) why = 'кадра уже нет';
  else {
    url = String(frame.url);
    if (frame !== e.sender.mainFrame) why = 'не главный кадр';
    else {
      let file = '';
      // The project window comes from its own scheme kermach-app (t1404): the file is resolved by that scheme's rules; Projects and the others use file:.
      // If it is neither file: nor the scheme, fileURLToPath throws; the query and hash are cut off by it.
      // No data folder: the scheme does not know own-plugin folders here, and the window page comes only from renderer.
      if (url.startsWith(`${appScheme.SCHEME}:`)) file = appScheme.fileOf(url, '');
      else try { file = fileURLToPath(new URL(url)); } catch {}
      const inside = file ? path.relative(PAGES, file) : '';
      if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) why = 'чужая страница';
    }
  }
  if (!why) return true;
  const key = `${channel} ${url}`;
  const now = Date.now();
  if (now - (said.get(key) || 0) >= 1000) {
    said.set(key, now);
    log(`вызов ${channel} отклонён (${why}, ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  }
  return false;
}

/** The reply to a rejected invoke. */
const refused = () => ({ error: 'вызов не из окна программы' });

module.exports = { init, allowed, refused };
