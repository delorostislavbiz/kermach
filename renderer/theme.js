// @ts-check
// Window theme (t257, theme hooks for the "Themes" plugin t185). Loaded in <head> before rendering: theme colours are CSS variables on <html>.
// The main process supplies the theme: kermach.settings.look() is a synchronous call, main\settings.js reads the plugin's themes.json from disk.
// Asked on open (so a light theme gets no dark flash) and after every settings:changed: the plugin was turned on, or the theme changed.
// look = null means the plugin is off or missing: the variables are removed and the window takes the theme.css values, i.e. Termius dark as before the plugin.
// Terminals subscribe through Theme.onChange (terminal.js).
// look = null is also Termius Dark without a scheme (t651): data-ui="termius", the layout variables on top of theme.css are in renderer\ui-kermach.css.
// localStorage keys before t1307 were terminalus.*: copied once to kermach.*, the old ones stay (a rollback to the previous version finds them).
// Once, guarded by the kermach.moved flag (t1315): otherwise a key the program removed with removeItem would come back from the old one on the next window open.
try {
  if (localStorage.getItem('kermach.moved') === null) {
    // D-001 (kermach-next): the old keys are collected first, then copied. setItem inside the walk over
    // localStorage.key(i) changes the order of the keys, and some were skipped (test/smoke/theme-moved.cjs).
    /** @type {string[]} */
    const old = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      if (k.startsWith('terminalus.')) old.push(k);
    }
    for (const k of old) {
      const to = `kermach.${k.slice(11)}`;
      if (localStorage.getItem(to) === null) localStorage.setItem(to, /** @type {string} */ (localStorage.getItem(k)));
    }
  }
  localStorage.setItem('kermach.moved', '1');
} catch {}
(function () {
  const w = /** @type {any} */ (window);
  /** Theme window colour field -> CSS variable. */
  const VARS = {
    bg: '--bg', text: '--text', side: '--side', title: '--title', tabbar: '--tabbar', tabActive: '--tab-active', tabActiveFg: '--tab-active-fg',
    tabInactiveFg: '--tab-fg', status: '--status', statusFg: '--status-fg', line: '--line', hover: '--hover', selected: '--selected',
    input: '--input', menu: '--menu', viewBack: '--view-back', raised: '--raised', tileHover: '--tile-hover', muted: '--muted', mutedRgb: '--muted-rgb',
    faint: '--faint', disabled: '--disabled', accent: '--accent', accentRgb: '--accent-rgb', accentHover: '--accent-hover',
    accentBg: '--accent-bg', onAccent: '--on-accent', button: '--button', buttonFg: '--button-fg', focus: '--focus',
    danger: '--danger', dangerRgb: '--danger-rgb', dangerHover: '--danger-hover', warn: '--warn', info: '--info',
    claude: '--claude', codex: '--codex', agent: '--agent', overlay: '--overlay', tileNeed: '--tile-need', tileNeedHover: '--tile-need-hover', ok: '--ok',
  };
  /** Fallbacks when a theme has no value of its own: the "+" menu and the area around the site view use the input colour, a tile under the mouse uses the pressed-button colour. */
  const FALLBACK = { menu: 'input', viewBack: 'input', tileHover: 'raised' };
  /** Variables that do not come from window: terminal text (Markdown editor, t248) and color-scheme. */
  const EXTRA = ['--term-fg', '--scheme'];
  const rgb = (/** @type {string} */ h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',');
  /** @type {any} */
  let look = null;
  /** Interface theme from the main process reply; null is Termius Dark without a plugin scheme (t651). @type {any} */
  let meta = null;
  /** The interface theme's own variables (look.vars: fonts, surface, radii) set by the previous apply; removed on a change (t506). @type {string[]} */
  let varsSet = [];
  /** The previous look() reply as a string; 'null' means there was no theme (the first apply(null) does not call subscribers). */
  let lastJson = 'null';
  /** @type {Set<() => void>} */
  const subs = new Set();

  /** @param {any} next — { id, kind, window, terminal, list } or null */
  function apply(next) {
    // Compare with the whole previous reply (t1582): schemes of the "Themes" plugin have no ui, so meta is always null, and turning the plugin off went unnoticed by it.
    const before = JSON.stringify(next);
    const was = lastJson;
    lastJson = before;
    meta = next && next.ui ? next : null;
    look = next && next.window ? next : null;
    const st = document.documentElement.style;
    if (look) {
      const W = look.window;
      for (const [k, v] of Object.entries(VARS)) {
        const val = W[k] || W[/** @type {Record<string, string>} */ (FALLBACK)[k]];
        if (val) st.setProperty(v, val); else st.removeProperty(v);
      }
      if (look.terminal && look.terminal.foreground) st.setProperty('--term-fg', look.terminal.foreground); else st.removeProperty('--term-fg');
      st.setProperty('--scheme', look.kind === 'light' ? 'light' : 'dark');
      // "Needs an answer" in a theme uses its yellow (renderer\next\src\shared\states.ts sets --need while there is no theme).
      if (W.warn) { st.setProperty('--need', W.warn); st.setProperty('--need-rgb', rgb(W.warn)); }
      document.documentElement.dataset.theme = look.id;
    } else {
      for (const v of [...Object.values(VARS), ...EXTRA]) st.removeProperty(v);
      // Back to the colour from the states.js table (STATES.waiting.base is the no-theme colour).
      const need = w.States && w.States.STATES.waiting.base;
      if (need) { st.setProperty('--need', need); st.setProperty('--need-rgb', rgb(need)); }
      delete document.documentElement.dataset.theme;
    }
    // Interface theme (main\ui-themes.js, t506): data-ui is for renderer\ui.css, data-mode is the light or dark look.
    // The window color-scheme is set only for the new themes: the "Developer theme" keeps its old scrollbars and fields.
    const root = document.documentElement;
    for (const v of varsSet) st.removeProperty(v);
    varsSet = [];
    if (meta && meta.vars) for (const [k, v] of Object.entries(meta.vars)) { st.setProperty(k, String(v)); varsSet.push(k); }
    const ui = (meta && meta.ui) || 'termius';
    root.dataset.ui = ui;
    root.dataset.mode = meta && meta.kind === 'light' ? 'light' : 'dark';
    st.colorScheme = root.dataset.mode;
    if (before !== was) for (const cb of subs) { try { cb(); } catch {} }
  }

  // Infinite animations pause while the window is hidden (t654): the k-hidden class on <html>, the rule is in renderer\ui-kermach.css.
  const hidden = () => document.documentElement.classList.toggle('k-hidden', document.hidden);
  hidden();
  document.addEventListener('visibilitychange', hidden);

  const t = w.kermach;
  // No bridge, or an old preload without look: the window keeps the theme.css colours, as before the plugin.
  const ask = () => { try { return t.settings.look(); } catch { return null; } };
  if (t && t.settings && typeof t.settings.look === 'function') {
    apply(ask());
    t.settings.onChanged(() => apply(ask()));
  }

  w.Theme = {
    /** The xterm theme of the current theme, or null, in which case the terminal uses its own theme (Termius). */
    terminal: () => (look ? look.terminal : null),
    /** Theme window colour by field name (muted, accent...), or '' if there is no theme. @param {string} name */
    color: (name) => (look && look.window[name]) || '',
    /** Interface theme: kermach, termius, studio, deck, glass (macOS). */
    ui: () => (meta && meta.ui) || 'termius',
    /** Light or dark look of the current theme: light or dark. */
    mode: () => (meta && meta.kind === 'light' ? 'light' : 'dark'),
    /** id of the current scheme, or '' if there is no theme. */
    id: () => (look ? look.id : ''),
    /** The theme changed. Returns the unsubscribe function. @param {() => void} cb */
    onChange: (cb) => { subs.add(cb); return () => subs.delete(cb); },
  };
})();
