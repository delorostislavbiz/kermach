// @ts-check
// Picking an element on a page (t39): a second cleaning of the description from the guest, and the text for the agent's terminal.
// The guest preload (guest-preload.cjs) builds the description, but the page could have faked anything in its DOM, so here,
// in the main process, it is cut and redacted once more, as in Orca (function bDr in ref\orca-out\main\index.js).
// The budgets, the attribute allow-list and the secret words are the same as Orca's (ref\orca-out\shared\browser-grab-types.js).
// The text is option A of sample t36 (spikes\t36-sample\format.js) plus the "look" line (user, 04.10, 14:22) and the "screen" line (t166, 04.10, 20:42).

const BUDGET = { text: 200, html: 4096, selector: 700, attr: 500, tag: 50, url: 4096, style: 200, json: 64 * 1024 };
const SAFE_ATTRS = new Set(['id', 'class', 'name', 'type', 'role', 'href', 'src', 'alt', 'title', 'placeholder', 'for', 'action', 'method']);
const SECRET = ['access_token', 'auth_token', 'api_key', 'apikey', 'client_secret', 'oauth_state', 'x-amz-', 'session_id', 'sessionid', 'csrf', 'secret', 'password', 'passwd'];
const STYLES = ['display', 'position', 'width', 'height', 'color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight'];
/** All control characters except tab and line feed: ESC, CR, C1 (which holds the 8-bit CSI \x9B). A page can send ESC[201~ and CR. */
const CONTROL = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/g;

const clean = (/** @type {unknown} */ s) => String(s).replace(CONTROL, '');
/** On one line: a line break inside a field would split the text for the agent into extra lines. */
const one = (/** @type {unknown} */ s) => String(s).replace(/\s+/g, ' ').trim();
/** A string at most n long; a non-string gives empty. @param {unknown} s @param {number} n */
const cut = (s, n) => { const t = typeof s === 'string' ? s : ''; return t.length <= n ? t : `${t.slice(0, n)} (обрезано)`; };
const isSecret = (/** @type {string} */ s) => { const l = s.toLowerCase(); return SECRET.some((p) => l.includes(p)); };
const num = (/** @type {unknown} */ x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : 0);
/** An address without ?query, #anchor and login:password@ (t1579): tokens are most often there. Only http, https and file. @param {unknown} u */
function cleanUrl(u) {
  try { const x = new URL(cut(u, BUDGET.url)); if (!/^(https?|file):$/.test(x.protocol)) return ''; x.search = ''; x.hash = ''; x.username = ''; x.password = ''; return x.toString(); } catch { return ''; }
}

/**
 * @typedef {{ page: { url: string }, view: { width: number, height: number } | null, target: { tagName: string, selector: string, textSnippet: string, attributes: Record<string, string>,
 *   role: string | null, ariaLabel: string | null, rectViewport: { x: number, y: number, width: number, height: number },
 *   computedStyles: Record<string, string>, htmlSnippet: string } }} Grab
 */

/**
 * The description from the guest becomes the same shape with trimmed fields. Wrong shape or too large gives null.
 * @param {any} e @returns {Grab | null}
 */
function sanitize(e) {
  if (!e || typeof e !== 'object' || !e.page || typeof e.page !== 'object' || !e.target || typeof e.target !== 'object') return null;
  try { if (JSON.stringify(e).length > BUDGET.json) return null; } catch { return null; }
  const t = e.target;
  /** @type {Record<string, string>} */
  const attributes = {};
  if (t.attributes && typeof t.attributes === 'object') {
    for (const [k, v] of Object.entries(t.attributes)) {
      const n = k.toLowerCase();
      if (!SAFE_ATTRS.has(n) && !n.startsWith('aria-')) continue;
      const s = cut(v, BUDGET.attr);
      attributes[n] = n !== 'type' && isSecret(s) ? '[вычеркнуто]' : n === 'href' || n === 'src' || n === 'action' ? cleanUrl(s) : s;
    }
  }
  /** @type {Record<string, string>} */
  const computedStyles = {};
  for (const k of STYLES) computedStyles[k] = cut(t.computedStyles && t.computedStyles[k], BUDGET.style);
  const r = t.rectViewport || {};
  const secretOr = (/** @type {string} */ s) => (s && isSecret(s) ? '[вычеркнуто]' : s);
  // The "screen" line (t166): a missing field or wrong shape means no line; the rest is as before.
  const v = e.view && typeof e.view === 'object' ? e.view : {};
  const view = { width: num(v.width), height: num(v.height) };
  return {
    page: { url: cleanUrl(e.page.url) },
    view: view.width > 0 && view.height > 0 ? view : null,
    target: {
      tagName: cut(t.tagName, BUDGET.tag),
      selector: cut(t.selector, BUDGET.selector),
      textSnippet: secretOr(cut(t.textSnippet, BUDGET.text)),
      attributes,
      role: secretOr(cut(t.role, BUDGET.attr)) || null,
      ariaLabel: secretOr(cut(t.ariaLabel, BUDGET.attr)) || null,
      rectViewport: { x: num(r.x), y: num(r.y), width: num(r.width), height: num(r.height) },
      computedStyles,
      htmlSnippet: cut(t.htmlSnippet, BUDGET.html),
    },
  };
}

/**
 * The "look" line: size, display, font, colour, background, so the agent knows how the element looks without a screenshot.
 * @param {Grab['target']} t
 */
function look(t) {
  const s = t.computedStyles;
  const r = t.rectViewport;
  const family = (s.fontFamily || '').split(',')[0].replace(/["']/g, '').trim();
  const bg = !s.backgroundColor || s.backgroundColor === 'rgba(0, 0, 0, 0)' || s.backgroundColor === 'transparent' ? 'прозрачный' : s.backgroundColor;
  return `Вид: ${r.width}×${r.height}, display ${s.display || '?'}, шрифт ${s.fontSize || '?'} ${family || '?'} (жирность ${s.fontWeight || '?'}), цвет ${s.color || '?'}, фон ${bg}`;
}

/**
 * The text for the agent's terminal: option A of sample t36, with the "look" line as the sixth and the "screen" line as the seventh, if the guest gave the page size.
 * The Windows scale and the monitor resolution come from the window's display (screen, main process); without them the "screen" line has only the page.
 * Control characters are removed; one line feed at the end, so the question starts on a new line. The window page adds the paste brackets.
 * @param {Grab} d @param {{ scale: number, width: number, height: number } | null} [screen]
 */
function format(d, screen = null) {
  const t = d.target;
  const label = one(t.ariaLabel || (t.attributes && t.attributes.title) || '');
  const lines = [`Элемент со страницы ${one(d.page.url)}`, `Тег: ${one(t.tagName)}`, `Селектор: ${one(t.selector)}`];
  if (one(t.textSnippet)) lines.push(`Текст: ${one(t.textSnippet)}`);
  else if (label) lines.push(`Подпись: ${label}`);
  // HTML on one line: the site's indents and line breaks eat the budget and stretch the paste.
  const html = one(t.htmlSnippet);
  lines.push(`HTML: ${html.length <= 500 ? html : `${html.slice(0, 500)} (обрезано)`}`);
  lines.push(one(look(t)));
  const v = d.view;
  const m = screen && [screen.scale, screen.width, screen.height].every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0) ? screen : null;
  if (v) lines.push(`Экран: страница ${v.width}×${v.height}${m ? ` (масштаб ${String(Math.round(m.scale * 100) / 100).replace('.', ',')}), монитор ${Math.round(m.width)}×${Math.round(m.height)}` : ''}`);
  return `${clean(lines.join('\n'))}\n`;
}

/**
 * The Windows scale and the monitor resolution for the "screen" line, from the Electron display (t166).
 * Electron gives the display size in logical pixels rounded up: 2560 / 1.104 = 2318.5, which becomes 2319,
 * and size × scaleFactor gives 2561×1441 instead of 2560×1440 (the developer's monitor, 110 %). So we take the largest even
 * number not above size × scaleFactor that rounds up to the same size: monitors never have an odd side.
 * @param {number} scale @param {{ width: number, height: number }} size
 */
function monitorOf(scale, size) {
  const side = (/** @type {number} */ dip) => { let p = Math.floor(dip * scale + 1e-6); if (p % 2) p--; return p > (dip - 1) * scale ? p : Math.round(dip * scale); };
  return { scale, width: side(size.width), height: side(size.height) };
}

/**
 * Short form for a row of the marks list (t1474): the tag, #id or first class, and the start of the text. Taken from the already cleaned description, without control characters.
 * @param {Grab} d
 */
function short(d) {
  const t = d.target;
  const a = t.attributes || {};
  const id = a.id ? `#${one(a.id)}` : a.class ? `.${one(a.class).split(' ')[0]}` : '';
  const text = one(t.textSnippet || t.ariaLabel || a.title || '');
  return clean(`${one(t.tagName)}${id}${text ? ` «${text.length <= 40 ? text : `${text.slice(0, 40)}…`}»` : ''}`).slice(0, 120);
}

module.exports = { CONTROL, sanitize, format, monitorOf, short };
