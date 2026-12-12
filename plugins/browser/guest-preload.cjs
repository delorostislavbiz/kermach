// Preload of the site page in a browser tab (the webview guest). The main process sets it (plugins\browser\main.js); the page does not choose it.
// As in Orca (ref\orca-out\main\browser-window-close-preload.js): window.close does nothing in the page,
// otherwise the site would close the tag itself and the tab would stay empty.
// In the sandbox require knows only electron, events, timers and url, so everything is in one file (t35).
// Picking an element (t39, after spikes\t36-sample\guest-preload.cjs): the main process sends 'browser:pick-arm', a highlight follows the mouse,
// a click sends the element description as 'browser:picked'. The click never reaches the page. Esc or 'browser:pick-off' leaves without picking.
// The preload runs in an isolated world: it sees the page DOM, but page scripts see neither its variables nor ipcRenderer.
// The description is only collected here; the main process (grab.js) cuts and redacts it once more, because the page could have faked its DOM.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    const noop = () => {};
    try {
      Object.defineProperty(window, 'close', { configurable: false, enumerable: false, writable: false, value: noop });
    } catch {
      try { window.close = noop; } catch {}
    }
  },
});

const BUDGET = { text: 200, html: 4096, selector: 700, attr: 500 };
const SAFE_ATTRS = new Set(['id', 'class', 'name', 'type', 'role', 'href', 'src', 'alt', 'title', 'placeholder', 'for', 'action', 'method']);
const SECRET = ['access_token', 'auth_token', 'api_key', 'apikey', 'client_secret', 'oauth_state', 'x-amz-', 'session_id', 'sessionid', 'csrf', 'secret', 'password', 'passwd'];
const STYLES = ['display', 'position', 'width', 'height', 'color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight'];

const cut = (s, n) => { const t = String(s == null ? '' : s); return t.length <= n ? t : `${t.slice(0, n)} (обрезано)`; };
const isSecret = (s) => { const l = String(s).toLowerCase(); return SECRET.some((p) => l.includes(p)); };
/** An address without ?query and #anchor: tokens are most often there. Anything other than http(s) and file gives empty. */
const cleanUrl = (u) => {
  try { const x = new URL(u, location.href); if (!/^(https?|file):$/.test(x.protocol)) return ''; x.search = ''; x.hash = ''; return x.toString(); } catch { return ''; }
};

/** A short CSS selector: the id, otherwise tag.classes:nth-of-type, going up to an id or body. */
function selectorOf(el) {
  const parts = [];
  for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
    if (e.id) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
    let p = e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
    const tag = e.tagName;
    const sib = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === tag) : [];
    if (sib.length > 1) p += `:nth-of-type(${sib.indexOf(e) + 1})`;
    parts.unshift(p);
    if (e === document.body) break;
  }
  return cut(parts.join(' > '), BUDGET.selector);
}

function attrsOf(el) {
  const out = {};
  for (const a of el.attributes) {
    const n = a.name.toLowerCase();
    if (!SAFE_ATTRS.has(n) && !n.startsWith('aria-')) continue;
    out[n] = n !== 'type' && isSecret(a.value) ? '[вычеркнуто]' : n === 'href' || n === 'src' || n === 'action' ? cleanUrl(a.value) : cut(a.value, BUDGET.attr);
  }
  return out;
}

/** The element's html without input values and without secrets in attributes. type="password" stays: it is the kind of field, not a secret. */
function htmlOf(el) {
  const c = el.cloneNode(true);
  for (const e of [c, ...c.querySelectorAll('*')]) {
    for (const a of [...e.attributes]) if (a.name === 'value' || (a.name !== 'type' && isSecret(a.value))) e.setAttribute(a.name, '[вычеркнуто]');
  }
  return cut(c.outerHTML, BUDGET.html);
}

/** The raw element description: fields as in Orca (browser-grab-types.js), without nearby text and ancestors, which do not go into the agent's text. */
function describe(el) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const styles = {};
  for (const k of STYLES) styles[k] = String(cs[k] || '');
  // Input fields have no text, and we do not take the value: passwords can be there.
  const text = String(el.innerText || '').trim().replace(/\s+/g, ' ');
  return {
    page: { url: cleanUrl(location.href) },
    // The size of the visible part of the page, for the "screen" line (t166). The main process takes the scale and monitor from the window's display.
    view: { width: Math.round(innerWidth), height: Math.round(innerHeight) },
    target: {
      tagName: el.tagName.toLowerCase(),
      selector: selectorOf(el),
      textSnippet: isSecret(text) ? '[вычеркнуто]' : cut(text, BUDGET.text),
      attributes: attrsOf(el),
      role: el.getAttribute('role') || null,
      ariaLabel: el.getAttribute('aria-label') || null,
      rectViewport: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      computedStyles: styles,
      htmlSnippet: htmlOf(el),
    },
  };
}

let armed = false;
let box = null;
let last = null;

function overlay() {
  // The highlight is in a closed shadow root: page scripts cannot reach its insides. The colour is Orca's green.
  // The layer covers the whole page and catches the mouse itself: the click lands on it, not on a page element. Otherwise handlers
  // the page attached to window before us would receive the click on their own button.
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:auto;cursor:crosshair;background:transparent';
  const root = host.attachShadow({ mode: 'closed' });
  const b = document.createElement('div');
  b.style.cssText = 'position:fixed;pointer-events:none;border:2px solid #21B568;background:rgba(33,181,104,.18);display:none';
  root.appendChild(b);
  document.documentElement.appendChild(host);
  return { host, b };
}

/** The page element under a point, not counting our layer. */
function under(x, y) {
  const own = box && box.host;
  return document.elementsFromPoint(x, y).find((el) => el !== own && el !== document.documentElement) || null;
}

function onMove(e) {
  if (!armed || !box) return;
  const el = under(e.clientX, e.clientY);
  if (!el || el === last) return;
  last = el;
  const r = el.getBoundingClientRect();
  Object.assign(box.b.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
}
/** The click must not reach the page: stop mousedown, mouseup and click. */
function swallow(e) { if (armed) { e.preventDefault(); e.stopImmediatePropagation(); } }
function onClick(e) {
  // A click the page made itself (el.click()) is not a pick: only the real mouse counts.
  if (!armed || !e.isTrusted) return;
  swallow(e);
  const el = under(e.clientX, e.clientY);
  off();
  ipcRenderer.send('browser:picked', el ? describe(el) : null);
}
function onKey(e) { if (armed && e.isTrusted && e.key === 'Escape') { swallow(e); off(); ipcRenderer.send('browser:picked', null); } }

function on() {
  if (armed) return;
  armed = true;
  last = null;
  box = overlay();
  addEventListener('mousemove', onMove, true);
  addEventListener('mousedown', swallow, true);
  addEventListener('mouseup', swallow, true);
  addEventListener('click', onClick, true);
  addEventListener('keydown', onKey, true);
}
function off() {
  armed = false;
  if (box) box.host.remove();
  box = null;
  removeEventListener('mousemove', onMove, true);
  removeEventListener('mousedown', swallow, true);
  removeEventListener('mouseup', swallow, true);
  removeEventListener('click', onClick, true);
  removeEventListener('keydown', onKey, true);
}

// Mark numbers (t1474) on elements: the window sends the whole list [{ n, selector }] through the webview tag (send); an empty list removes them.
// The layer is a closed shadow root that ignores the mouse: the page cannot reach its insides, and clicks pass through. The position is found again by selector
// on scroll, on window resize and every half second (the page may have moved the element). No element means no number.
let badges = null;
let badgeList = [];
let badgeTimer = 0;
function drawBadges() {
  if (!badges) return;
  for (const [i, m] of badgeList.entries()) {
    const d = badges.items[i];
    let el = null;
    try { el = document.querySelector(m.selector); } catch {}
    const r = el ? el.getBoundingClientRect() : null;
    if (!r || (!r.width && !r.height)) { d.style.display = 'none'; continue; }
    Object.assign(d.style, { display: 'block', left: `${Math.max(0, r.x - 9)}px`, top: `${Math.max(0, r.y - 9)}px` });
  }
}
function setBadges(_e, list) {
  badgeList = Array.isArray(list) ? list.filter((m) => m && typeof m.selector === 'string' && Number.isInteger(m.n)).slice(0, 100) : [];
  if (badges) { badges.host.remove(); badges = null; }
  if (badgeTimer) { clearInterval(badgeTimer); badgeTimer = 0; removeEventListener('scroll', drawBadges, true); removeEventListener('resize', drawBadges); }
  if (!badgeList.length) return;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  const items = badgeList.map((m) => {
    const d = document.createElement('div');
    d.textContent = String(m.n);
    d.style.cssText = 'position:fixed;display:none;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:9px;background:#21B568;color:#fff;'
      + 'font:bold 11px/18px Arial,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff;pointer-events:none';
    root.appendChild(d);
    return d;
  });
  document.documentElement.appendChild(host);
  badges = { host, items };
  addEventListener('scroll', drawBadges, true);
  addEventListener('resize', drawBadges);
  badgeTimer = setInterval(drawBadges, 500);
  drawBadges();
}
ipcRenderer.on('browser:marks-show', setBadges);

// A person clicked in the page (t1236): the window hides the "Agent: ..." line. Only the real mouse counts: the agent's el.click() (cli.js) is not isTrusted.
addEventListener('mousedown', (e) => { if (e.isTrusted && !armed) ipcRenderer.sendToHost('browser:human'); }, true);
ipcRenderer.on('browser:pick-arm', on);
ipcRenderer.on('browser:pick-off', off);
// Tab keys (t131): the main process caught them before the page and passes them to the window through the webview tag (ipc-message in window.js).
// Only the main process sends this: the page cannot see this world.
ipcRenderer.on('browser:tab-key', (_e, kind, shift) => ipcRenderer.sendToHost('browser:tab-key', kind, shift));
// The progress of a file download from this page (t132) goes to the window the same way: a line in the site tab.
ipcRenderer.on('browser:download', (_e, m) => ipcRenderer.sendToHost('browser:download', m));
// The page never receives the tab keys themselves: this handler sits first on window (the preload runs before page scripts) and stops
// the event at the first step of its path. The main process does not swallow them, otherwise the guest would lose the following key releases (the plugin's main.js).
// The set matches tabKeyOf in the plugin's keys.js: Ctrl+Tab with and without Shift, Ctrl+PgUp / PgDn without Shift; Alt and Win are not ours.
// On Mac also Cmd+Shift+[ / ] (t237). The piece between the markers is checked by spikes\t222-mac\unit\browser-keys.js.
// --- tabkeys:begin
const isTabKey = (e, mac) => !e.altKey && (mac && e.metaKey && e.shiftKey && !e.ctrlKey
  ? e.code === 'BracketLeft' || e.code === 'BracketRight'
  : e.ctrlKey && !e.metaKey && (e.key === 'Tab' || (!e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown'))));
// --- tabkeys:end
const MAC = process.platform === 'darwin';
const blockTabKey = (e) => { if (e.isTrusted && isTabKey(e, MAC)) { e.preventDefault(); e.stopImmediatePropagation(); } };
addEventListener('keydown', blockTabKey, true);
addEventListener('keyup', blockTabKey, true);
