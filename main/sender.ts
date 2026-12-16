// Who sent a window call (t112). The second layer after t61 (navigation): answer only the main frame of our own page,
// index.html or projects.html (and only those two files) from the renderer folder next to the program code (the project window goes by the scheme kermach-app://app/renderer/, t1404),
// and the two new pages of Migration 05, dist/project.html and dist/projects.html, from the scheme only (D-033).
// preload runs on any address of the main frame. If the window's page were replaced, a foreign page would get
// the whole window.kermach bridge, while the window would still count as a project window (projectOf, term:write subscriptions go by e.sender).
// Plugin code is attached by a <script> tag in the page itself (renderer\project-page.js); its calls come from the main frame and pass.
// A site tab's guest (browser:picked from plugins\browser\guest-preload.cjs) does not come here: it has its own address and its own check.
import path from 'node:path';
import { TARGETS } from './paths.ts';
import { fileURLToPath } from 'node:url';
import * as appScheme from './app-scheme.ts';

const PAGES = TARGETS.renderer;
/** The pages that get an answer, by their path inside the renderer folder: the two legacy pages (D-032), not the other files there. */
const LEGACY = new Set(['index.html', 'projects.html']);
/**
 * The two new pages of Migration 05 (D-033), built into renderer/dist/ (main/pages.ts NEXT_PAGE): from the scheme only,
 * since their module scripts do not run from file://. Not their chunks, not another .html of dist/, not renderer/next/.
 */
const NEXT = new Set(['dist/project.html', 'dist/projects.html']);

let log: (m: string) => void = () => {};
/** The last refusal line per channel and address: no more often than once a second, so a foreign page cannot flood the journal. */
const said = new Map<string, number>();

/** The main process journal, from main.js. */
export function init(fn: (m: string) => void): void {
  log = fn;
}

/**
 * Whether the call came from the main frame of a program page. Otherwise a line goes to main.log and the result is false.
 */
export function allowed(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, channel: string): boolean {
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
      else
        try {
          file = fileURLToPath(new URL(url));
        } catch {}
      const inside = file ? path.relative(PAGES, file) : '';
      if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) why = 'чужая страница';
      else {
        const page = inside.split(path.sep).join('/');
        const scheme = url.startsWith(`${appScheme.SCHEME}:`);
        if (!LEGACY.has(page) && !(scheme && NEXT.has(page))) why = 'не страница программы';
      }
    }
  }
  if (!why) return true;
  refuse(e, channel, why, url);
  return false;
}

/** The journal line of a refusal: no more often than once a second per channel and address. */
function refuse(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, channel: string, why: string, url: string) {
  const key = `${channel} ${url}`;
  const now = Date.now();
  if (now - (said.get(key) || 0) >= 1000) {
    said.set(key, now);
    log(`вызов ${channel} отклонён (${why}, ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  }
}

/**
 * The check of the four channels of Migration 05 (settings:first, prefs:get, prefs:set, prefs:import; D-036): allowed,
 * and the page is one of the two new pages. A legacy page gets the same refusal as a foreign one, with the reason
 * «не новая страница» (the owner's decision of 16.12.2026, variant (b)): under legacy no file, no import, no event.
 */
export function allowedNext(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent, channel: string): boolean {
  if (!allowed(e, channel)) return false;
  const url = String(e.senderFrame ? e.senderFrame.url : '');
  if (nextPage(url)) return true;
  refuse(e, channel, 'не новая страница', url);
  return false;
}

/**
 * Whether `url` is one of the two new pages of Migration 05 (D-033), by the same rules as allowed: the scheme, a file
 * inside the renderer folder, dist/project.html or dist/projects.html. main/settings.ts sends prefs:changed only to
 * these (D-036): a legacy page and a plugin's own window get nothing new.
 */
export function nextPage(url: string): boolean {
  if (!url.startsWith(`${appScheme.SCHEME}:`)) return false;
  const file = appScheme.fileOf(url, '');
  const inside = file ? path.relative(PAGES, file) : '';
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return false;
  return NEXT.has(inside.split(path.sep).join('/'));
}

/** The reply to a rejected invoke. */
export const refused = (): { error: string } => ({ error: 'вызов не из окна программы' });
