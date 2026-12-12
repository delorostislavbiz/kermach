// @ts-check
// Window language (t258, language hooks for the "Program translation" module t184). Loaded in <head> after theme.js, before rendering.
// The main process supplies the dictionary: kermach.settings.dict() is a synchronous call, main\i18n.js reads the plugin file from disk.
// Asked on open and after every settings:changed: the language plugin was turned on, or lang changed.
// dict = null means no language: I18n.t returns the Russian text passed in the call, the window looks as before t258.
// Moving the window labels to keys is done by t184. This file translates html markup with data-i18n itself, on a language change too;
// text drawn by JS does not change by itself: the page subscribes to I18n.onChange and redraws (render()).
(function () {
  const w = /** @type {any} */ (window);
  /** @type {{ lang: string, dict: Record<string, any> } | null} */
  let cur = null;
  /** @type {Set<() => void>} */
  const subs = new Set();

  /** Plural rules per language (t328): code -> Intl.PluralRules. @type {Map<string, Intl.PluralRules>} */
  const rules = new Map();
  /**
   * Word form for a number in language lang: Intl one -> [0], few -> [1], the rest -> [2]. Same as form in main\i18n.js:
   * ru and uk: 1 / 2-4 / 5-20 and 0; en and de: 1 / other; an empty lang or a code Intl does not know uses the Russian rule.
   * @param {number} n @param {string} [lang]
   */
  const form = (n, lang) => {
    const key = lang || 'ru';
    let r = rules.get(key);
    if (!r) {
      let known = false;
      try { known = Intl.PluralRules.supportedLocalesOf(key).length > 0; } catch {}
      r = new Intl.PluralRules(known ? key : 'ru');
      rules.set(key, r);
    }
    const c = r.select(Math.abs(n));
    return c === 'one' ? 0 : c === 'few' ? 1 : 2;
  };
  /** @param {string} s @param {Record<string, any>} [vars] */
  const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : s);

  /** @param {string} key @param {string} ru */
  const tr = (key, ru) => { const v = cur && cur.dict[key]; return typeof v === 'string' ? v : ru; };
  /** Russian markup text before translation: node -> { ru, lead, tail }, element -> { attribute: ru }. Needed to restore Russian when the language is turned off. */
  const origText = new WeakMap();
  const origAttr = new WeakMap();
  const ATTRS = ['title', 'placeholder', 'aria-label'];

  // Static html markup (t184): data-i18n="key" is the first non-empty text node among the direct children
  // (in buttons with an <svg> the text follows the icon); data-i18n-title, -placeholder, -aria-label set an attribute. Russian stays in the html.
  function applyDom() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && /\S/.test(n.nodeValue || ''));
      if (!node) continue;
      let o = origText.get(node);
      if (!o) { const v = node.nodeValue || ''; o = { ru: v.trim(), lead: v.match(/^\s*/)[0], tail: v.match(/\s*$/)[0] }; origText.set(node, o); }
      const next = o.lead + tr(el.getAttribute('data-i18n') || '', o.ru) + o.tail;
      if (node.nodeValue !== next) node.nodeValue = next;
    }
    for (const a of ATTRS) {
      for (const el of document.querySelectorAll(`[data-i18n-${a}]`)) {
        let o = origAttr.get(el);
        if (!o) { o = {}; origAttr.set(el, o); }
        if (!(a in o)) o[a] = el.getAttribute(a) || '';
        const next = tr(el.getAttribute(`data-i18n-${a}`) || '', o[a]);
        if (el.getAttribute(a) !== next) el.setAttribute(a, next);
      }
    }
  }

  /** @param {any} next */
  function apply(next) {
    const before = JSON.stringify(cur);
    cur = next && typeof next.lang === 'string' && next.dict && typeof next.dict === 'object' ? next : null;
    // Without a dictionary there is no lang attribute, as before t258.
    if (cur) document.documentElement.lang = cur.lang; else document.documentElement.removeAttribute && document.documentElement.removeAttribute('lang');
    if (JSON.stringify(cur) === before) return;
    applyDom();
    for (const cb of subs) { try { cb(); } catch {} }
  }
  // The markup is not parsed yet while the script sits in <head>: the first pass runs when it is ready. Without a dictionary a pass changes nothing.
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('DOMContentLoaded', () => { if (cur) applyDom(); });

  const t = w.kermach;
  // No bridge, or an old preload without dict: the window stays Russian, as before t258.
  const ask = () => { try { return t.settings.dict(); } catch { return null; } };
  if (t && t.settings && typeof t.settings.dict === 'function') {
    apply(ask());
    t.settings.onChanged(() => apply(ask()));
  }

  w.I18n = {
    /** Text by key, or the Russian text from the call. @param {string} key @param {string} ru @param {Record<string, any>} [vars] */
    t: (key, ru, vars) => { const v = cur && cur.dict[key]; return fill(typeof v === 'string' ? v : ru, vars); },
    /** Text with a number, three forms; {n} is filled in automatically. @param {string} key @param {number} n @param {string[]} ru @param {Record<string, any>} [vars] */
    n: (key, n, ru, vars) => { const v = cur && cur.dict[key]; return fill((Array.isArray(v) ? v : ru)[form(n, Array.isArray(v) && cur ? cur.lang : '')], { n, ...vars }); },
    /** Word form index for number n in the current language: 0, 1 or 2; for pages with their own three words (t328). @param {number} n */
    form: (n) => form(n, cur ? cur.lang : ''),
    /** Current language; '' means Russian by default. */
    lang: () => (cur ? cur.lang : ''),
    /** The language or dictionary changed. Returns the unsubscribe function. @param {() => void} cb */
    onChange: (cb) => { subs.add(cb); return () => subs.delete(cb); },
  };
})();
