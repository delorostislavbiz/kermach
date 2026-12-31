// @ts-check
// The "Markdown" plugin (t220), the project window part: an .md document is a tab in the shared strip next to terminals and sites.
// Three views: View (the default), Edit, Side by side. The main process reads and writes the file (plugins\markdown\main.js, host.call('markdown:read', …)):
// the window does not open files and does not load file:// addresses. Markup is parsed by marked (marked.umd.js next to it, MIT), loaded on first enabling.
// The view is safe: the marked result passes through a <template> and a DOM walk, which removes scripts, on* handlers, style and foreign link schemes;
// a click on a link is intercepted and routed here: the window itself never navigates anywhere (t61).
// From the terminal: terminal.js calls window.KermachMarkdownOpen(path) and KermachMarkdownHas(name). While the plugin is off, there is no Open,
// but there is KermachMarkdownOff(path): a dialog "The built-in editor is off" instead of a silent system program (t348). Has always exists:
// a bare name "README.md" is a link even when off, like "./README.md".
// Turning on and off on the fly is as in Git and Limits: setup is called on enabling, and the stop function closes tabs and removes the "+" items.
// The colors are window variables named as in renderer/theme.css (t185, t243) with a fallback from the current palette: a theme will recolor the whole editor.
// The font size (t242) comes from the settings' "Terminal font"; the view has a shift from the A-/A+ buttons (mdShift in settings.json, one for all windows).
(function () {
  const w = /** @type {any} */ (window);
  /**
   * The plugin's core hook (renderer\project-page.js kermachPluginCore): the capabilities and the call to the main part for the helpers that work while the plugin is off.
   * It is given while this script runs, so it is asked for here, at the top. @type {any}
   */
  let core = null;
  if (typeof w.kermachPluginCore === 'function') w.kermachPluginCore((/** @type {any} */ c) => { core = c; });
  /** The plugin folder address, from which marked is loaded. It is known only while the script itself runs. */
  const base = document.currentScript ? /** @type {HTMLScriptElement} */ (document.currentScript).src : '';
  const COLOR = '#E0A458';
  const SAVE_MS = 300;
  const PREVIEW_MS = 150;
  const DOC = /\.(?:md|markdown)$/i;
  /** Plain text (t326): as a tab, but without Markdown markup, since otherwise marked would join lines and turn # and * into headings and italics. */
  const TXT = /\.txt$/i;
  const VIEWS = /** @type {const} */ (['view', 'edit', 'split']);
  /** The view caption, on every show: the language changes on the fly (t287). @param {'view' | 'edit' | 'split'} v */
  const viewTitle = (v) => (v === 'edit' ? I18n.t('md.pravka', 'Edit') : v === 'split' ? I18n.t('md.ryadom', 'Side by side') : I18n.t('md.prosmotr', 'Preview'));
  /** The bounds of the visible view size, px, as for the "Terminal font" (main\settings.js). */
  const FONT_MIN = 10;
  const FONT_MAX = 28;

  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  // --- paths:begin: pure path functions; spikes\t230-mdmac\unit checks this piece on both branches (posix is Mac, otherwise Windows).
  const POSIX = !/Win/i.test(navigator.platform);
  /** @param {string} p @param {boolean} [posix] */
  const baseOf = (p, posix = POSIX) => p.replace(posix ? /^.*\// : /^.*[\\/]/, '');
  /** @param {string} p @param {boolean} [posix] */
  const dirOf = (p, posix = POSIX) => { const d = p.replace(posix ? /\/[^/]*$/ : /[\\/][^\\/]*$/, ''); return posix && !d ? '/' : d; };
  /** A full path: on Mac from the root "/", on Windows with a drive. @param {string} p @param {boolean} [posix] */
  const isAbsPath = (p, posix = POSIX) => (posix ? p.startsWith('/') : /^[a-zA-Z]:[\\/]/.test(p));
  /** A key for comparing paths: case is ignored only on Windows. @param {string} p @param {boolean} [posix] */
  const keyOf = (p, posix = POSIX) => (posix ? p : p.toLowerCase());
  /** The path rel (with / slashes) from the folder dir. @param {string} dir @param {string} rel @param {boolean} [posix] */
  function joinRel(dir, rel, posix = POSIX) {
    const out = posix ? dir.split('/').filter((x, i) => i === 0 || x) : dir.split(/[\\/]/);
    for (const seg of rel.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') { if (out.length > 1) out.pop(); } else out.push(seg);
    }
    return out.join(posix ? '/' : '\\') || '/';
  }
  /** The path from the project folder if it is inside; otherwise as it is. @param {string} p @param {string} dir @param {boolean} [posix] */
  function relOfPath(p, dir, posix = POSIX) {
    if (!dir) return p;
    const root = dir.replace(posix ? /\/+$/ : /[\\/]+$/, '');
    return keyOf(p, posix).startsWith(`${keyOf(root, posix)}${posix ? '/' : '\\'}`) ? p.slice(root.length + 1) : p;
  }
  // --- paths:end

  const CSS = `
  .mdpane { outline: 0; --md-bg: var(--bg, #141729); --md-panel: var(--hover, #1A1D2F); --md-field: var(--bg, #141729); --md-fg: var(--term-fg, #21B568); --md-muted: var(--muted, #8D91A5);
    --md-line: var(--line, rgba(141,145,165,.22)); --md-edge: var(--faint, #5E6278); --md-accent: var(--info, #62B0FA); --md-ok: var(--accent, #21B568); --md-warn: var(--warn, #ECA855);
    background: var(--md-bg); color: var(--md-fg); color-scheme: var(--scheme, dark); }
  .mdpane .mdbar { min-height: 36px; flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 4px 10px; border-bottom: 1px solid var(--md-line); }
  .mdpane .mdseg { flex: none; display: flex; border: 1px solid var(--md-line); border-radius: var(--corner, 8px); overflow: hidden; }
  .mdpane .mdseg button { flex: none; height: 24px; padding: 0 12px; border: 0; border-radius: var(--corner, 6px); background: none; color: var(--md-fg); font: 12px 'Segoe UI', system-ui, sans-serif; }
  .mdpane .mdseg button:hover { background: var(--md-panel); }
  .mdpane .mdseg button.on { background: var(--selected); box-shadow: inset 0 0 0 1px var(--muted); font-weight: 600; }
  .mdpane .mdsize { flex: none; display: flex; border: 1px solid var(--md-line); border-radius: var(--corner, 8px); overflow: hidden; }
  .mdpane.v-edit .mdsize { display: none; }
  .mdpane .mdsize button { flex: none; height: 24px; padding: 0 9px; border: 0; border-radius: var(--corner, 6px); background: none; color: var(--md-fg); font: 12px 'Segoe UI', system-ui, sans-serif; }
  .mdpane .mdsize button:hover { background: var(--md-panel); }
  .mdpane .mdsize .mdz { min-width: 30px; padding: 0 4px; color: var(--md-fg); font-variant-numeric: tabular-nums; }
  /* The name gives way first; when it has 5rem left, what does not fit goes to the next line of the bar. */
  .mdpane .mdpath { flex: 1 1 5rem; min-width: 5rem; color: var(--md-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; user-select: text; }
  .mdpane .mdend { flex: none; display: flex; align-items: center; gap: 10px; margin-left: auto; }
  .mdpane .mdstat { flex: none; color: var(--md-muted); font-size: 12px; white-space: nowrap; }
  .mdpane .mdstat.dirty { color: var(--md-warn); }
  .mdpane .mdsave { flex: none; height: 24px; padding: 0 12px; border: 1px solid var(--md-line); border-radius: var(--corner, 8px); background: none; color: var(--md-fg); font: 12px 'Segoe UI', system-ui, sans-serif; }
  .mdpane .mdsave:hover:not(:disabled) { background: var(--md-panel); }
  .mdpane .mdsave:disabled { opacity: .45; }
  .mdpane .mdtools { display: none; flex-shrink: 0; align-items: center; flex-wrap: wrap; gap: 2px; padding: 4px 10px; border-bottom: 1px solid var(--md-line); }
  .mdpane.v-edit .mdtools, .mdpane.v-split .mdtools { display: flex; }
  .mdpane.plain.v-edit .mdtools, .mdpane.plain.v-split .mdtools { display: none; }
  .mdpane .mdtools button { min-width: 28px; height: 24px; padding: 0 7px; border: 0; border-radius: var(--corner, 8px); background: none; color: var(--md-fg); font: 12px 'Segoe UI', system-ui, sans-serif; }
  .mdpane .mdtools button:hover { background: var(--md-panel); }
  .mdpane .mdtools .sep { width: 1px; height: 16px; margin: 0 4px; background: var(--md-line); }
  .mdpane .mdnote { flex-shrink: 0; display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: var(--md-panel); border-bottom: 1px solid var(--md-warn); color: var(--md-warn); font-size: 12px; }
  .mdpane .mdnote span { flex: 1; min-width: 0; }
  .mdpane .mdstat > .k-sign { margin-right: 6px; }
  html[data-mode="light"] .mdpane :is(.mdstat.dirty, .mdnote) { color: var(--md-fg); }
  .mdpane .mdnote button { height: 24px; padding: 0 12px; border: 1px solid var(--md-line); border-radius: var(--corner, 8px); background: none; color: var(--md-fg); font: 12px 'Segoe UI', system-ui, sans-serif; }
  .mdpane .mdnote button:hover { background: var(--md-bg); }
  .mdpane .mdbody { flex: 1; min-height: 0; display: flex; }
  .mdpane .mded { flex: 1; min-width: 0; resize: none; border: 0; outline: 0; padding: 14px 18px; background: var(--md-field); color: var(--md-fg); caret-color: var(--md-fg); user-select: text; tab-size: 2;
    font-family: 'Kermach Mono', Consolas, 'Courier New', monospace; font-size: var(--md-ed-px, 17px); line-height: 1.55; white-space: pre; overflow: auto; }
  .mdpane .mdview { flex: 1; min-width: 0; overflow: auto; padding: 14px 24px 40px; user-select: text; font-size: var(--md-pv-px, 17px); line-height: 1.6; overflow-wrap: anywhere; }
  .mdpane.v-view .mded, .mdpane.v-edit .mdview { display: none; }
  .mdpane.v-split .mded { border-right: 1px solid var(--md-edge); }
  .mdpane .mdview > :first-child { margin-top: 0; }
  .mdpane .mdview pre.mdplain { margin: 0; padding: 0; background: none; border: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: 'Kermach Mono', Consolas, 'Courier New', monospace; font-size: inherit; line-height: 1.55; }
  .mdpane .mdview h1, .mdpane .mdview h2 { padding-bottom: .25em; border-bottom: 1px solid var(--md-line); }
  .mdpane .mdview h1 { font-size: 1.9em; } .mdpane .mdview h2 { font-size: 1.5em; } .mdpane .mdview h3 { font-size: 1.25em; }
  .mdpane .mdview a { color: var(--md-accent); text-decoration: none; cursor: pointer; }
  .mdpane .mdview a:hover { text-decoration: underline; }
  .mdpane .mdview code { padding: .15em .35em; border-radius: var(--corner, 6px); background: var(--md-panel); font: .9em 'Kermach Mono', Consolas, 'Courier New', monospace; }
  .mdpane .mdview pre { padding: 12px 14px; overflow: auto; border-radius: var(--corner, 8px); background: var(--md-panel); }
  .mdpane .mdview pre code { padding: 0; background: none; }
  .mdpane .mdview blockquote { margin: 1em 0; padding: 0 1em; color: var(--md-muted); border-left: 3px solid var(--md-line); }
  .mdpane .mdview table { border-collapse: collapse; margin: 1em 0; }
  .mdpane .mdview th, .mdpane .mdview td { padding: 6px 12px; border: 1px solid var(--md-line); }
  .mdpane .mdview th { background: var(--md-panel); }
  .mdpane .mdview img { max-width: 100%; }
  .mdpane .mdview hr { border: 0; border-top: 1px solid var(--md-line); }
  .mdpane .mdview input[type=checkbox] { margin: 0 6px 0 0; accent-color: var(--md-ok); }
  .mdpane .mdview li:has(> input[type=checkbox]) { list-style: none; margin-left: -1.4em; }
  .mdli { height: 30px; flex: none; display: flex; align-items: center; padding: 0 10px; border-radius: var(--corner, 8px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }
  .mdli:hover { background: var(--hover, #1A1D2F); } .mdli.on { background: var(--selected); box-shadow: inset 0 0 0 1px var(--muted); font-weight: 600; }
  .mdlist { display: flex; flex-direction: column; max-height: 320px; overflow-y: auto; color-scheme: var(--scheme, dark); }
  .mdnone { padding: 14px 0; text-align: center; color: var(--muted, #8D91A5); font-size: 12px; }
  `;

  // Markup parsing: marked is loaded once, by a separate tag from the plugin folder (the window CSP allows only its own files).
  /** @type {Promise<any> | null} */
  let markedP = null;
  function loadMarked() {
    if (w.marked && w.marked.parse) return Promise.resolve(w.marked);
    if (!markedP) {
      markedP = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = new URL('marked.umd.js', base).href;
        s.onload = () => (w.marked && w.marked.parse ? resolve(w.marked) : reject(new Error(I18n.t('md.markedNePoyavilsya', 'marked did not appear'))));
        s.onerror = () => reject(new Error(I18n.t('md.markedUmdJsNe', 'marked.umd.js did not load')));
        document.head.appendChild(s);
      });
      markedP.catch(() => { markedP = null; });
    }
    return markedP;
  }

  /** The sign of a warning (ui-kermach.css), before its words. */
  const WARN = '<i class="k-sign" data-k="warn"></i>';
  const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'frame', 'frameset', 'applet', 'svg', 'math', 'video', 'audio', 'source',
    'textarea', 'select', 'button', 'template', 'noscript', 'title', 'head']);
  const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
  /** A link or address: the browser drops spaces and control characters inside the scheme, so the check runs on the cleaned string. @param {string} v */
  const plain = (v) => v.replace(/[\u0000- \u007f-\u009f]/g, '');
  /** The DOM walk: anything extra is removed. @param {Node} node */
  function clean(node) {
    for (const el of [...node.childNodes]) {
      if (el.nodeType === 8) { el.remove(); continue; }
      if (el.nodeType !== 1) continue;
      const e = /** @type {HTMLElement} */ (el);
      const tag = e.tagName.toLowerCase();
      if (DROP.has(tag) || (tag === 'input' && e.getAttribute('type') !== 'checkbox')) { e.remove(); continue; }
      for (const a of [...e.attributes]) {
        const n = a.name.toLowerCase();
        const v = plain(a.value);
        // class, id and name from the file are styles and elements of the window itself: class="dlg-back" drew a layer over the whole window and disabled the tab keys (t2097).
        // There is no code highlighting, and class="language-..." from marked is not used for anything.
        if (n.startsWith('on') || n === 'style' || n === 'class' || n === 'id' || n === 'name' || n === 'srcset' || n === 'formaction' || n === 'action' || n === 'srcdoc' || n.includes(':')) e.removeAttribute(a.name);
        else if (n === 'href') { if (SCHEME.test(v) && !/^(?:https?|mailto):/i.test(v)) e.removeAttribute(a.name); }
        else if (n === 'src') { if (tag !== 'img' || (SCHEME.test(v) && !/^data:image\/(?:png|gif|jpe?g|webp);/i.test(v)) || v.startsWith('//')) e.removeAttribute(a.name); }
      }
      if (tag === 'input') { e.setAttribute('disabled', ''); }
      clean(e);
    }
  }

  /** The answer to the question "Save / Don't save / Cancel". @param {string} name @returns {Promise<'save' | 'drop' | 'cancel'>} */
  function askUnsaved(name) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'dlg-back';
      back.innerHTML = `<div class="dlg" tabindex="-1" style="width:440px"><div class="dlg-title"><div class="t">${I18n.t('md.dokumentIzmenen', 'Document changed')}</div></div><div class="dlg-body">
        <div class="msg"><div>${I18n.t('md.sohranitIzmeneniyaV', 'Save changes to “{name}”?', { name: esc(name) })}</div><div class="muted">${I18n.t('md.esliNeSohranitPravki', 'If you don’t save, your edits will be lost.')}</div></div>
        <div class="btns"><button class="cancel">${I18n.t('common.cancel', 'Cancel')}</button><button class="danger drop">${I18n.t('md.neSohranyat', 'Don’t save')}</button><button class="ok save">${I18n.t('common.save', 'Save')}</button></div></div></div>`;
      document.body.appendChild(back);
      const done = (/** @type {'save' | 'drop' | 'cancel'} */ v) => { back.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('cancel'); } };
      document.addEventListener('keydown', key, true);
      const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (back.querySelector(s));
      q('.save').onclick = () => done('save');
      q('.drop').onclick = () => done('drop');
      q('.cancel').onclick = () => done('cancel');
      q('.save').focus();
    });
  }

  /**
   * A dialog with a field or a list. setup receives the body and a close function with the answer; Esc gives null.
   * @template T @param {string} title @param {number} width @param {string} body
   * @param {(dlg: HTMLElement, done: (v: T | null) => void) => (() => void) | void} setup @returns {Promise<T | null>}
   */
  function modal(title, width, body, setup) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'dlg-back';
      back.innerHTML = `<div class="dlg" tabindex="-1" style="width:${width}px"><div class="dlg-title"><div class="t">${esc(title)}</div></div><div class="dlg-body">${body}</div></div>`;
      document.body.appendChild(back);
      const dlg = /** @type {HTMLElement} */ (back.firstElementChild);
      /** @type {(() => void) | void} */
      let onEnter;
      const done = (/** @type {T | null} */ v) => { back.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = (/** @type {KeyboardEvent} */ e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
        else if (e.key === 'Enter' && onEnter && /** @type {HTMLElement} */ (e.target).tagName !== 'BUTTON') { e.preventDefault(); e.stopPropagation(); onEnter(); }
      };
      document.addEventListener('keydown', key, true);
      dlg.querySelector('.cancel')?.addEventListener('click', () => done(null));
      onEnter = setup(dlg, done);
    });
  }

  /**
   * The plugin is off, but a .md, .markdown or .txt was clicked, in "Files" or by a link in the terminal (t348). Before, the file silently went to the system program.
   * Now a dialog: "Turn on the editor" turns the plugin on in settings and opens the file as a tab (if it fails, the reason is shown in a dialog, and the answer is { ok: true });
   * "Open with the Windows program" answers { ok: false },
   * and the caller opens the file as before; Esc and "Cancel" answer { ok: true }, and nothing is opened.
   * The function exists even with the plugin off: its code is always connected (t182). An enabled plugin sets KermachMarkdownOpen, and then that one is called instead of this.
   * @param {unknown} target @returns {Promise<{ ok: boolean, error?: string }>}
   */
  w.KermachMarkdownOff = async (target) => {
    if (typeof target !== 'string') return { ok: false, error: I18n.t('md.nePut', 'not a path') };
    // The file does not exist or the path is outside the project folder (t1209, d161): there is nothing to offer to open. { ok: false } means the caller opens it "as before",
    // and the main process will state the reason ("no such file", "outside the project folder") as a message in the terminal, not a dialog about the editor.
    const has = core ? await core.caps.links.has(target).catch(() => null) : null;
    if (has && !has.has) return { ok: false };
    const sys = POSIX ? I18n.t('md.otkrytProgrammoyMac', 'Open with default app') : I18n.t('md.otkrytProgrammoyWindows', 'Open with Windows app');
    // The focus before the dialog (the terminal) is returned after "Cancel" and "Open with program": otherwise keyboard typing goes nowhere.
    const back = /** @type {HTMLElement | null} */ (document.activeElement);
    const pick = await modal(I18n.t('md.redaktorVyklyuchen', 'Built-in editor is off'), 560, `<div class="msg"><div>${I18n.t('md.redaktorVyklyuchenText', 'The file “{name}” can open as a tab in the built-in editor. The editor is turned off in Settings now.', { name: esc(baseOf(target.replace(/(?::\d+){1,2}$/, ''))) })}</div></div>
      <div class="btns"><button class="cancel">${I18n.t('common.cancel', 'Cancel')}</button><button class="sys">${esc(sys)}</button><button class="ok on">${I18n.t('md.vklyuchitRedaktor', 'Turn on editor')}</button></div>`, (dlg, done) => {
      /** @type {HTMLElement} */ (dlg.querySelector('.sys')).onclick = () => done(/** @type {any} */ ('sys'));
      const on = /** @type {HTMLElement} */ (dlg.querySelector('.on'));
      on.onclick = () => done(/** @type {any} */ ('on'));
      on.focus();
    });
    if (pick !== 'on' && back && back.isConnected && typeof back.focus === 'function') back.focus();
    if (pick === 'sys') return { ok: false };
    if (pick !== 'on') return { ok: true };
    // Dialogs.change sends the settings to this page at once, so the plugin starts without waiting for the main process; without Dialogs, it goes through the main one.
    const D = w.Dialogs;
    // Dialogs.change uses only settings.set of what it is given (renderer\dialogs.js change).
    if (!(D && typeof D.change === 'function' && await D.change({ settings: core.caps.settings }, { plugins: { markdown: true } }))) await core.caps.settings.set({ plugins: { markdown: true } });
    for (let i = 0; i < 60 && typeof w.KermachMarkdownOpen !== 'function'; i++) await new Promise((r) => setTimeout(r, 50));
    // The editor was chosen, so we no longer open with the system program even if it failed (the plugin did not start, the file is over 8 MB, not UTF-8): the reason goes in a dialog, and the answer is { ok: true }.
    const r = typeof w.KermachMarkdownOpen === 'function' ? await w.KermachMarkdownOpen(target).catch((/** @type {any} */ e) => ({ ok: false, error: String(e && e.message || e) }))
      : { ok: false, error: I18n.t('md.neVklyuchilsya', 'the editor did not turn on') };
    if (!r || !r.ok) {
      await modal(I18n.t('md.neOtkrylosZag', 'Did not open'), 460, `<div class="msg"><div>${esc((r && r.error) || I18n.t('md.netOtveta', 'no response'))}</div></div><div class="btns"><button class="cancel ok">${I18n.t('common.close', 'Close')}</button></div>`, () => {});
      if (back && back.isConnected && typeof back.focus === 'function') back.focus();
    }
    return { ok: true };
  };
  /** A bare name from the terminal: whether such a file exists in the project folder. It exists with the plugin off too: the link is the same, and a click will ask in a dialog (t348). */
  w.KermachMarkdownHas = async (/** @type {unknown} */ name) => {
    if (typeof name !== 'string' || !core) return false;
    const r = await core.call('markdown:has', name);
    return !!(r && r.ok && r.has);
  };

  w.kermachPlugin((/** @type {any} */ host) => {
    // The main part's commands with the shaping of the old window.kermach.markdown members; watch and saveTabs are not waited for (D-018).
    const mdb = {
      resolve: (/** @type {unknown} */ target) => host.call('markdown:resolve', target),
      has: (/** @type {unknown} */ name) => host.call('markdown:has', name),
      read: (/** @type {string} */ file) => host.call('markdown:read', file),
      save: (/** @type {string} */ file, /** @type {string} */ text, /** @type {string} */ eol, /** @type {boolean} */ bom) => host.call('markdown:save', file, text, eol, bom),
      watch: (/** @type {string} */ file, /** @type {boolean} */ on) => { host.call('markdown:watch', file, !!on).catch(() => {}); },
      list: () => host.call('markdown:list'),
      create: (/** @type {string} */ name) => host.call('markdown:create', name),
      pick: () => host.call('markdown:pick'),
      image: (/** @type {string} */ file, /** @type {string} */ src) => host.call('markdown:image', file, src),
      tabs: () => host.call('markdown:tabs'),
      saveTabs: (/** @type {any[]} */ list) => { host.call('markdown:save-tabs', list).catch(() => {}); },
      onChanged: (/** @type {(file: string) => void} */ cb) => host.on('changed', (/** @type {string} */ file) => cb(file)),
    };
    const pages = host.pages;
    const projectDir = String(host.project.path || '');
    /** @typedef {{ sid: string, path: string, text: string, disk: string, eol: string, bom: boolean, view: 'view' | 'edit' | 'split', dirty: boolean, tab: any,
     *   pane: HTMLElement, ta: HTMLTextAreaElement, pv: HTMLElement, zoom: HTMLElement, stat: HTMLElement, save: HTMLButtonElement, note: HTMLElement, mixed: boolean,
     *   savedPos: number, force: boolean, rid: number, ptimer: number, gone: boolean, plain: boolean, sending?: string }} Doc */
    /** @type {Doc[]} */
    const docs = [];
    /** Subscriptions and functions removed on stop. @type {(() => void)[]} */
    const offs = [];
    let dead = false;
    let timer = 0;

    if (!document.getElementById('md-style')) {
      const st = document.createElement('style');
      st.id = 'md-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }

    // The font size: the edit field uses the "Terminal font", and the view uses it with the mdShift shift. As in the terminal (project-page.js),
    // the visible size is divided by the window scale, otherwise at 125% the editor letters would be larger than the terminal's.
    const sb = host.caps.settings;
    let setg = { uiZoom: 100, termFont: 17, mdShift: 0 };
    const viewPx = () => Math.min(FONT_MAX, Math.max(FONT_MIN, setg.termFont + setg.mdShift));
    /** @param {Doc} d */
    function fontTo(d) {
      const z = setg.uiZoom / 100;
      d.pane.style.setProperty('--md-ed-px', `${setg.termFont / z}px`);
      d.pane.style.setProperty('--md-pv-px', `${viewPx() / z}px`);
      d.zoom.textContent = String(viewPx());
    }
    const takeSettings = (/** @type {any} */ s) => {
      if (dead || !s || !Number.isFinite(s.termFont)) return;
      setg = { uiZoom: s.uiZoom, termFont: s.termFont, mdShift: Number.isFinite(s.mdShift) ? s.mdShift : 0 };
      for (const d of docs) fontTo(d);
    };
    /** A-/A+ is a 1 px step of the visible size within the bounds; 0 means as in settings. The main process writes the shift, and settings:changed reaches all windows. @param {number} step */
    function shiftView(step) {
      const px = step ? Math.min(FONT_MAX, Math.max(FONT_MIN, viewPx() + step)) : setg.termFont;
      sb.set({ mdShift: px - setg.termFont }).then(takeSettings).catch((/** @type {any} */ e) => host.log(`размер просмотра не сохранён: ${e}`));
    }
    sb.get().then(takeSettings).catch((/** @type {any} */ e) => host.log(`настройки не получены: ${e}`));
    offs.push(sb.onChanged(takeSettings));

    const nameOf = (/** @type {Doc} */ d) => baseOf(d.path);
    const relOf = (/** @type {string} */ p) => relOfPath(p, projectDir || '');

    /** The tab list goes to the main process's file, no more often than once per SAVE_MS. */
    function persist() {
      if (dead) return;
      if (timer) clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = 0;
        for (const d of docs) d.savedPos = d.tab.pos;
        mdb.saveTabs(docs.map((d) => ({ path: d.path, pos: d.tab.pos, view: d.view, icon: d.tab.icon, color: d.tab.color })));
      }, SAVE_MS);
    }

    /** The tab and state caption. @param {Doc} d */
    function paint(d) {
      pages.setTab(d.sid, { title: `${d.dirty ? '● ' : ''}${nameOf(d)}`, url: relOf(d.path) });
      d.stat.textContent = d.gone ? I18n.t('md.faylaNetNaDiske', 'file not on disk') : d.dirty ? I18n.t('md.neSohraneno', 'not saved') : I18n.t('md.sohraneno', 'saved');
      d.stat.classList.toggle('dirty', d.dirty || d.gone);
      if (d.dirty || d.gone) d.stat.insertAdjacentHTML('afterbegin', WARN);
      d.save.disabled = !d.dirty;
    }

    /** The document panel labels in the current language (t287): on opening and after a language change, without reopening the tab. @param {Doc} d */
    function label(d) {
      for (const b of d.pane.querySelectorAll('.mdseg button')) b.textContent = viewTitle(/** @type {any} */ (/** @type {HTMLElement} */ (b).dataset.v));
      const z = /** @type {NodeListOf<HTMLElement>} */ (d.pane.querySelectorAll('.mdsize button'));
      z[0].title = I18n.t('md.melche', 'Smaller');
      z[1].title = I18n.t('md.kakVNastroykah', 'As in settings');
      z[2].title = I18n.t('md.krupnee', 'Larger');
      d.save.textContent = I18n.t('common.save', 'Save');
      const all = /** @type {any[]} */ (tools().filter(Boolean));
      for (const b of /** @type {NodeListOf<HTMLElement>} */ (d.pane.querySelectorAll('.mdtools button'))) {
        const t = all.find((x) => x[0] === b.dataset.t);
        if (t) { b.textContent = t[1]; b.title = t[2]; }
      }
    }

    /** The "+" menu items. They are called after a language change too: a repeated addButton with the same id changes the label in place (t287, t304). */
    function addButtons() {
      pages.addButton('addMarkdownNew', I18n.t('md.novyyDokumentMd', 'New .md document'), newDoc, { icon: 'file', color: COLOR, sign: 'file-plus', note: I18n.t('md.newNote', 'An empty document in the project') });
      pages.addButton('addMarkdownOpen', I18n.t('md.otkrytMd2', 'Open .md…'), openMenu, { icon: 'folder', color: COLOR, sign: 'folder-open', note: I18n.t('md.openNote', 'Read and change a document') });
    }

    /** The view: parsing, cleaning, and images by a relative path go through the bridge. @param {Doc} d */
    async function renderView(d) {
      const rid = ++d.rid;
      if (d.plain) {
        const pre = document.createElement('pre');
        pre.className = 'mdplain';
        pre.textContent = d.text;
        d.pv.replaceChildren(pre);
        return;
      }
      let html = '';
      try {
        const marked = await loadMarked();
        html = marked.parse(d.text, { gfm: true, async: false });
      } catch (e) {
        if (rid === d.rid) d.pv.textContent = I18n.t('md.prosmotrNedostupen', 'Preview unavailable: {v1}', { v1: e instanceof Error ? e.message : e });
        return;
      }
      if (rid !== d.rid || dead) return;
      const t = document.createElement('template');
      t.innerHTML = html;
      clean(t.content);
      /** @type {{ img: HTMLImageElement, src: string }[]} */
      const imgs = [];
      for (const img of t.content.querySelectorAll('img')) {
        const src = img.getAttribute('src');
        if (src && !/^data:/i.test(src)) { img.removeAttribute('src'); imgs.push({ img, src }); }
      }
      d.pv.replaceChildren(t.content);
      for (const { img, src } of imgs) {
        mdb.image(d.path, src).then((/** @type {any} */ r) => { if (r && r.ok && rid === d.rid && img.isConnected) img.src = r.url; }).catch(() => {});
      }
    }
    const renderSoon = (/** @type {Doc} */ d) => { if (d.ptimer) clearTimeout(d.ptimer); d.ptimer = window.setTimeout(() => { d.ptimer = 0; renderView(d); }, PREVIEW_MS); };

    /** The markup panel buttons: [code, label, tooltip, label style]; null is a separator. The list is in the current language (t287). */
    const tools = () => [
      ['bold', I18n.t('md.zh', 'B'), I18n.t('md.zhirnyyTekstCtrlB', 'Bold: **text** (Ctrl+B)'), 'font-weight:700'], ['italic', I18n.t('md.k', 'I'), I18n.t('md.kursivTekstCtrlI', 'Italic: *text* (Ctrl+I)'), 'font-style:italic'],
      ['strike', I18n.t('md.abv', 'abc'), I18n.t('md.zacherknutyyTekst', 'Strikethrough: ~~text~~'), 'text-decoration:line-through'], ['code', I18n.t('md.kod', 'Code'), I18n.t('md.kodVStrokeTekst', 'Inline code: `text`')], ['codeblock', I18n.t('md.blok', 'Block'), I18n.t('md.blokKodaNaOtdelnyh', 'Code block: ``` on separate lines')],
      null, ['h1', 'H1', I18n.t('md.zagolovok1UrovnyaV', 'Heading 1: # at the start of a line')], ['h2', 'H2', I18n.t('md.zagolovok2UrovnyaV', 'Heading 2: ## at the start of a line')], ['h3', 'H3', I18n.t('md.zagolovok3UrovnyaV', 'Heading 3: ### at the start of a line')],
      null, ['ul', '•', I18n.t('md.markirovannyySpisokVNachale', 'Bulleted list: - at the start of lines')], ['ol', '1.', I18n.t('md.numerovannyySpisok12', 'Numbered list: 1. 2. 3.')], ['quote', '>', I18n.t('md.citataVNachaleStrok', 'Quote: > at the start of lines')],
      null, ['link', I18n.t('md.ssylka', 'Link'), I18n.t('md.ssylkaTekstAdresCtrl', 'Link: [text](address) (Ctrl+K)')],
    ];
    const INLINE = { bold: '**', italic: '*', strike: '~~', code: '`' };
    const WORD = /[\p{L}\p{N}_]/u;

    /**
     * What to do with the text for a button: replace [a, b) with repl, then select [selA, selB).
     * @param {string} text @param {number} s @param {number} e @param {string} kind
     * @returns {{ a: number, b: number, repl: string, selA: number, selB: number }}
     */
    function markup(text, s, e, kind) {
      const mark = /** @type {Record<string, string>} */ (INLINE)[kind];
      if (mark || kind === 'link') {
        if (s === e) {
          let a = s, b = e;
          while (a > 0 && WORD.test(text[a - 1])) a--;
          while (b < text.length && WORD.test(text[b])) b++;
          s = a; e = b;
        }
        const sel = text.slice(s, e);
        if (kind === 'link') {
          if (/^(https?:\/\/|www\.)\S+$/.test(sel)) return { a: s, b: e, repl: `[](${sel})`, selA: s + 1, selB: s + 1 };
          const at = s + 1 + sel.length + 2;
          return { a: s, b: e, repl: `[${sel}]()`, selA: at, selB: at };
        }
        const n = mark.length;
        // Do not confuse italics with bold: a `*` must not have another asterisk at its edges.
        const single = kind === 'italic';
        if (sel.length > 2 * n && sel.startsWith(mark) && sel.endsWith(mark) && !(single && sel.startsWith('**') && sel.endsWith('**') && sel.length > 4))
          return { a: s, b: e, repl: sel.slice(n, -n), selA: s, selB: e - 2 * n };
        if (text.slice(s - n, s) === mark && text.slice(e, e + n) === mark && !(single && (text[s - 2] === '*' || text[e + 1] === '*')))
          return { a: s - n, b: e + n, repl: sel, selA: s - n, selB: e - n };
        return { a: s, b: e, repl: mark + sel + mark, selA: s + n, selB: e + n };
      }
      // Line buttons work on whole lines of the selection.
      const ls = text.lastIndexOf('\n', s - 1) + 1;
      const eEnd = e > s && text[e - 1] === '\n' ? e - 1 : e;
      let le = text.indexOf('\n', eEnd);
      if (le < 0) le = text.length;
      const block = text.slice(ls, le);
      const rows = block.split('\n');
      const done = (/** @type {string} */ out) => ({ a: ls, b: le, repl: out, selA: ls, selB: ls + out.length });
      if (kind === 'codeblock') {
        if (text.slice(ls - 4, ls) === '```\n' && text.slice(le, le + 4) === '\n```') return { a: ls - 4, b: le + 4, repl: block, selA: ls - 4, selB: ls - 4 + block.length };
        if (rows.length > 2 && rows[0] === '```' && rows[rows.length - 1] === '```') return done(rows.slice(1, -1).join('\n'));
        const out = '```\n' + block + '\n```';
        return { a: ls, b: le, repl: out, selA: ls + 4, selB: ls + 4 + block.length };
      }
      const hm = /^h([1-3])$/.exec(kind);
      if (hm) {
        const lead = '#'.repeat(Number(hm[1])) + ' ';
        const off = rows.every((r) => r.startsWith(lead));
        return done(rows.map((r) => { const bare = r.replace(/^#{1,6} /, ''); return off ? bare : lead + bare; }).join('\n'));
      }
      if (kind === 'ul' || kind === 'quote') {
        const lead = kind === 'ul' ? '- ' : '> ';
        const off = rows.every((r) => r.startsWith(lead));
        return done(rows.map((r) => (off ? r.slice(lead.length) : r.startsWith(lead) ? r : lead + r)).join('\n'));
      }
      if (kind === 'ol') {
        const off = rows.every((r) => /^\d+\. /.test(r));
        return done(rows.map((r, i) => (off ? r.replace(/^\d+\. /, '') : `${i + 1}. ${r.replace(/^\d+\. /, '')}`)).join('\n'));
      }
      return { a: s, b: e, repl: text.slice(s, e), selA: s, selB: e };
    }

    /** Apply a button to the edit field: native insertText, so Ctrl+Z restores the text in one step. @param {Doc} d @param {string} kind */
    function applyTool(d, kind) {
      const ta = d.ta;
      const text = ta.value;
      const r = markup(text, ta.selectionStart, ta.selectionEnd, kind);
      const want = text.slice(0, r.a) + r.repl + text.slice(r.b);
      ta.focus();
      ta.setSelectionRange(r.a, r.b);
      if (r.repl === '') document.execCommand('delete'); else document.execCommand('insertText', false, r.repl);
      if (ta.value !== want) { ta.setRangeText(r.repl, r.a, r.b, 'end'); ta.dispatchEvent(new Event('input')); }
      ta.setSelectionRange(r.selA, r.selB);
    }

    /**
     * Tab / Shift+Tab in the edit field: a two-space indent. The text changes through native insertText, so Ctrl+Z restores it in one step.
     * A selection over two or more lines indents all lines (the last one is not touched if the selection ends at its start).
     * @param {Doc} d @param {boolean} back
     */
    function indentEdit(d, back) {
      const ta = d.ta;
      const text = ta.value;
      const s = ta.selectionStart;
      const e = ta.selectionEnd;
      const multi = text.slice(s, e).includes('\n');
      let a = s;
      let b = e;
      let repl = '  ';
      let selA;
      let selB;
      if (!multi && !back) {
        selA = selB = s + 2;
      } else {
        a = text.lastIndexOf('\n', s - 1) + 1;
        if (multi && text[e - 1] === '\n') b = e - 1;
        else { const nl = text.indexOf('\n', e); b = nl < 0 ? text.length : nl; }
        const rows = text.slice(a, b).split('\n');
        const cut = rows.map((r) => (back ? (/^\t/.test(r) ? 1 : (/^ {1,2}/.exec(r) || [''])[0].length) : 0));
        repl = rows.map((r, i) => (back ? r.slice(cut[i]) : '  ' + r)).join('\n');
        if (multi) { selA = a; selB = e + repl.length - (b - a); } else { selA = Math.max(a, s - cut[0]); selB = Math.max(a, e - cut[0]); }
      }
      if (back && repl === text.slice(a, b)) return;
      ta.focus();
      ta.setSelectionRange(a, b);
      const want = text.slice(0, a) + repl + text.slice(b);
      if (repl === '') document.execCommand('delete'); else document.execCommand('insertText', false, repl);
      if (ta.value !== want) { ta.setRangeText(repl, a, b, 'end'); ta.dispatchEvent(new Event('input')); }
      ta.setSelectionRange(selA, selB);
    }

    /** @param {Doc} d @param {'view' | 'edit' | 'split'} v */
    function setView(d, v) {
      d.view = v;
      d.pane.classList.remove('v-view', 'v-edit', 'v-split');
      d.pane.classList.add(`v-${v}`);
      for (const b of d.pane.querySelectorAll('.mdseg button')) b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.v === v);
      if (v !== 'edit') renderView(d);
      if (v !== 'view' && pages.isActive(d.sid)) d.ta.focus();
      persist();
    }

    /** Write the document to disk. @param {Doc} d @returns {Promise<boolean>} */
    async function save(d) {
      // Only the sent text counts as saved: what was typed while the write ran stays unsaved (t1575).
      const sent = d.text;
      d.sending = sent;
      let r;
      try { r = await mdb.save(d.path, sent, d.eol, d.bom); } finally { if (d.sending === sent) d.sending = undefined; }
      if (!r || !r.ok) {
        showNote(d, I18n.t('md.neSohranilos', 'Not saved: {v1}', { v1: (r && r.error) || I18n.t('md.netOtveta', 'no response') }), false);
        return false;
      }
      d.disk = sent;
      d.gone = false;
      d.dirty = d.text !== sent;
      hideNote(d);
      paint(d);
      return true;
    }

    /** @param {Doc} d @param {string} text @param {boolean} choose the buttons "load from disk / keep mine" */
    function showNote(d, text, choose) {
      d.note.hidden = false;
      d.note.innerHTML = `${WARN}<span>${esc(text)}</span>${choose ? `<button data-a="load">${I18n.t('md.zagruzitSDiska', 'Reload from disk')}</button><button data-a="keep">${I18n.t('md.ostavitMoi', 'Keep mine')}</button>` : `<button data-a="keep">${I18n.t('md.ponyatno', 'OK')}</button>`}`;
    }
    const hideNote = (/** @type {Doc} */ d) => { d.note.hidden = true; d.note.textContent = ''; };

    /** Put the text from disk into the document. @param {Doc} d @param {any} r the markdown:read answer */
    function takeDisk(d, r) {
      d.disk = r.text;
      d.text = r.text;
      d.eol = r.eol;
      d.bom = r.bom;
      d.mixed = r.mixed;
      d.dirty = false;
      d.gone = false;
      const keep = [d.ta.selectionStart, d.ta.selectionEnd];
      d.ta.value = r.text;
      try { d.ta.setSelectionRange(Math.min(keep[0], r.text.length), Math.min(keep[1], r.text.length)); } catch {}
      hideNote(d);
      paint(d);
      if (d.view !== 'edit') renderView(d);
    }

    /** The file on disk changed. If it matches the last known one (our own write), we stay silent; if there are no edits, we re-read quietly; if there are, a strip appears. @param {Doc} d */
    async function diskChanged(d) {
      const r = await mdb.read(d.path);
      if (dead || !docs.includes(d)) return;
      if (!r || !r.ok) {
        d.gone = true;
        paint(d);
        showNote(d, I18n.t('md.faylNedostupenNaDiske', 'File unavailable on disk: {v1}', { v1: (r && r.error) || I18n.t('md.netOtveta', 'no response') }), false);
        return;
      }
      // Our write has no answer yet while the watcher already sees it on disk: it is our own edit, not a foreign one (t1575).
      if (d.sending !== undefined && r.text === d.sending && r.eol === d.eol && r.bom === d.bom) return;
      if (r.text === d.disk && r.eol === d.eol && r.bom === d.bom) { if (d.gone) { d.gone = false; hideNote(d); paint(d); } return; }
      if (!d.dirty) { takeDisk(d, r); return; }
      d.disk = r.text;
      d.eol = r.eol;
      d.bom = r.bom;
      d.pending = r;
      showNote(d, I18n.t('md.faylIzmenenNaDiske', 'The file changed on disk, and the document has unsaved edits.'), true);
      d.dirty = d.text !== d.disk;
      paint(d);
    }

    /** Open a document as a tab. If already open, switch to it. @param {{ path: string, view?: string, pos?: number, select: boolean, read?: any }} o @returns {Promise<{ ok: boolean, error?: string, sid?: string }>} */
    async function openDoc(o) {
      const had = docs.find((x) => keyOf(x.path) === keyOf(o.path));
      if (had) { if (o.select) pages.show(had.sid); return { ok: true, sid: had.sid }; }
      const r = o.read || await mdb.read(o.path);
      if (dead) return { ok: false, error: I18n.t('md.plaginVyklyuchen', 'plugin is off') };
      if (!r || !r.ok) return { ok: false, error: I18n.t('md.neOtkrylsya', 'did not open: {path} — {v2}', { path: o.path, v2: (r && r.error) || I18n.t('md.netOtveta', 'no response') }) };
      const again = docs.find((x) => keyOf(x.path) === keyOf(o.path));
      if (again) { if (o.select) pages.show(again.sid); return { ok: true, sid: again.sid }; }
      const sid = `md:${crypto.randomUUID()}`;
      /** @type {Doc} */
      const d = /** @type {any} */ ({ sid, path: o.path, text: r.text, disk: r.text, eol: r.eol, bom: r.bom, mixed: r.mixed, view: 'view', dirty: false, force: false, rid: 0, ptimer: 0, gone: false, plain: TXT.test(o.path) });
      const tab = pages.addTab({
        sid, kind: 'markdown', title: baseOf(o.path), icon: o.icon || 'file', color: o.color || COLOR,
        look: () => persist(),
        pos: Number.isInteger(o.pos) ? o.pos : o.select ? undefined : Infinity,
        focus: () => { if (d.view !== 'view') d.ta.focus(); else d.pane.focus(); },
        close: () => closeDoc(d),
      });
      d.tab = tab;
      d.savedPos = tab.pos;
      d.pane = tab.pane;
      d.pane.classList.add('mdpane');
      // .txt has no markup panel and no Ctrl+B/I/K: in plain text ** and _ are just characters.
      d.pane.classList.toggle('plain', d.plain);
      d.pane.tabIndex = -1;
      // label(d) sets the panel labels: on opening and after a language change (t287).
      d.pane.innerHTML = `<div class="mdbar"><div class="mdseg">${VIEWS.map((v) => `<button data-v="${v}"></button>`).join('')}</div>
        <div class="mdsize"><button data-z="-1">A−</button><button class="mdz"></button><button data-z="1">A+</button></div>
        <span class="mdpath" title="${esc(o.path)}">${esc(relOf(o.path))}</span><div class="mdend"><span class="mdstat"></span><button class="mdsave" title="Ctrl+S"></button></div></div>
        <div class="mdtools">${tools().map((t) => (t ? `<button data-t="${t[0]}" tabindex="-1"${t[3] ? ` style="${t[3]}"` : ''}></button>` : '<i class="sep"></i>')).join('')}</div>
        <div class="mdnote" hidden></div>
        <div class="mdbody"><textarea class="mded" spellcheck="false" wrap="off"></textarea><div class="mdview"></div></div>`;
      d.ta = /** @type {HTMLTextAreaElement} */ (d.pane.querySelector('.mded'));
      d.pv = /** @type {HTMLElement} */ (d.pane.querySelector('.mdview'));
      d.stat = /** @type {HTMLElement} */ (d.pane.querySelector('.mdstat'));
      d.save = /** @type {HTMLButtonElement} */ (d.pane.querySelector('.mdsave'));
      d.note = /** @type {HTMLElement} */ (d.pane.querySelector('.mdnote'));
      d.zoom = /** @type {HTMLElement} */ (d.pane.querySelector('.mdz'));
      label(d);
      fontTo(d);
      d.ta.value = d.text;
      // The cursor goes to the start: otherwise it lands at the end and "Edit" opens at the bottom of the document (t244).
      d.ta.setSelectionRange(0, 0);
      d.ta.addEventListener('input', () => {
        d.text = d.ta.value;
        d.dirty = d.text !== d.disk;
        paint(d);
        if (d.view === 'split') renderSoon(d);
      });
      for (const b of d.pane.querySelectorAll('.mdtools button')) {
        b.addEventListener('mousedown', (ev) => ev.preventDefault());
        b.addEventListener('click', () => applyTool(d, /** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.t)));
      }
      d.ta.addEventListener('keydown', (ev) => {
        // Ctrl+B / Ctrl+I / Ctrl+K work only in the document's edit field.
        const kind = (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey ? { KeyB: 'bold', KeyI: 'italic', KeyK: 'link' }[/** @type {'KeyB'} */ (ev.code)] : '';
        if (kind && !d.plain) { ev.preventDefault(); ev.stopPropagation(); applyTool(d, kind); return; }
        // Tab is a two-space indent, not a focus exit from the editor.
        if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
          ev.preventDefault();
          indentEdit(d, ev.shiftKey);
        }
      });
      d.pane.addEventListener('keydown', (ev) => {
        if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && (ev.code === 'KeyS' || ev.key.toLowerCase() === 's')) { ev.preventDefault(); ev.stopPropagation(); if (d.dirty) save(d); }
      });
      d.save.onclick = () => { if (d.dirty) save(d); };
      for (const b of d.pane.querySelectorAll('.mdsize button')) {
        b.addEventListener('mousedown', (ev) => ev.preventDefault());
        b.addEventListener('click', () => shiftView(Number(/** @type {HTMLElement} */ (b).dataset.z || 0)));
      }
      for (const b of d.pane.querySelectorAll('.mdseg button')) b.addEventListener('click', () => setView(d, /** @type {any} */ (/** @type {HTMLElement} */ (b).dataset.v)));
      d.note.addEventListener('click', (ev) => {
        const a = /** @type {HTMLElement} */ (ev.target).dataset.a;
        if (a === 'load') { const p = /** @type {any} */ (d).pending; if (p) takeDisk(d, p); else diskChanged(d); } else if (a === 'keep') hideNote(d);
      });
      d.pv.addEventListener('click', (ev) => onLink(d, ev));
      d.pv.addEventListener('auxclick', (ev) => { if (/** @type {HTMLElement} */ (ev.target).closest('a')) ev.preventDefault(); });
      docs.push(d);
      mdb.watch(d.path, true);
      setView(d, VIEWS.includes(/** @type {any} */ (o.view)) ? /** @type {any} */ (o.view) : 'view');
      paint(d);
      if (o.select) pages.show(sid);
      persist();
      return { ok: true, sid };
    }

    /**
     * Close the tab (the cross). With unsaved edits, a question is asked. The answer false means do not close.
     * @param {Doc} d @returns {Promise<boolean>}
     */
    async function closeDoc(d) {
      if (d.dirty && !d.force) {
        const a = await askUnsaved(nameOf(d));
        if (a === 'cancel') return false;
        if (a === 'save' && !(await save(d))) return false;
      }
      const i = docs.indexOf(d);
      if (i >= 0) docs.splice(i, 1);
      if (d.ptimer) { clearTimeout(d.ptimer); d.ptimer = 0; }
      mdb.watch(d.path, false);
      persist();
      return true;
    }

    /** A click on a link in the view: the window itself never navigates, and the plugin handles the link. @param {Doc} d @param {MouseEvent} ev */
    function onLink(d, ev) {
      const a = /** @type {HTMLElement} */ (ev.target).closest('a');
      if (!a) return;
      ev.preventDefault();
      ev.stopPropagation();
      const href = (a.getAttribute('href') || '').trim();
      if (!href) return;
      if (href.startsWith('#')) {
        const id = decodeURIComponent(href.slice(1));
        const el = id ? [...d.pv.querySelectorAll('[id]')].find((x) => x.id === id) : null;
        if (el) el.scrollIntoView();
        return;
      }
      if (/^https?:/i.test(href)) {
        const r = typeof w.KermachBrowserOpen === 'function' ? w.KermachBrowserOpen(href) : null;
        if (!r || !r.ok) host.caps.links.open(href, 'markdown');
        return;
      }
      if (SCHEME.test(plain(href))) return;
      let rel = href.split(/[?#]/)[0];
      try { rel = decodeURIComponent(rel); } catch {}
      const abs = isAbsPath(rel) ? rel : joinRel(dirOf(d.path), POSIX ? rel : rel.replace(/\\/g, '/'));
      if (DOC.test(abs) || TXT.test(abs)) openPath(abs, true).then((r) => { if (!r.ok) showNote(d, r.error || I18n.t('md.neOtkrylos', 'did not open'), false); });
      else host.caps.links.open(abs, 'markdown').then((/** @type {any} */ r) => { if (r && r.error) showNote(d, r.error, false); });
    }

    /** A path or address from the terminal, menu or picker window becomes a tab. @param {string} target @param {boolean} select @returns {Promise<{ ok: boolean, error?: string, sid?: string }>} */
    async function openPath(target, select) {
      const r = await mdb.resolve(target);
      if (!r || !r.ok) return { ok: false, error: (r && r.error) || I18n.t('md.netOtveta', 'no response') };
      return openDoc({ path: r.path, select });
    }

    // From the terminal (terminal.js). The answer is a promise { ok, error? }; the function does not exist while the plugin is off.
    w.KermachMarkdownOpen = (/** @type {unknown} */ target) => (typeof target === 'string' ? openPath(target, true) : Promise.resolve({ ok: false, error: I18n.t('md.nePut', 'not a path') }));

    /** "New .md document": a name, possibly with a subfolder; an existing one is not overwritten. */
    async function newDoc() {
      const name = await modal(I18n.t('md.novyyDokumentMd', 'New .md document'), 420, `<div class="msg"><div class="muted">${I18n.t('md.imyaOtPapki', 'Name relative to the project folder, a subfolder is allowed: notes{sep}plan.md. The .md extension is added automatically.', { sep: POSIX ? '/' : '\\' })}</div></div>
        <input class="field" spellcheck="false" maxlength="200" placeholder="${I18n.t('md.imyaMd', 'name.md')}">
        <div class="btns"><button class="cancel">${I18n.t('common.cancel', 'Cancel')}</button><button class="ok" disabled>${I18n.t('md.sozdat', 'Create')}</button></div>`, (dlg, done) => {
        const input = /** @type {HTMLInputElement} */ (dlg.querySelector('.field'));
        const ok = /** @type {HTMLButtonElement} */ (dlg.querySelector('.ok'));
        input.addEventListener('input', () => { ok.disabled = !input.value.trim(); });
        const go = () => { if (input.value.trim()) done(/** @type {any} */ (input.value.trim())); };
        ok.onclick = go;
        input.focus();
        return go;
      });
      if (!name) return;
      const r = await mdb.create(name);
      if (!r || !r.ok) { await modal(I18n.t('md.neSozdalos', 'Not created'), 420, `<div class="msg"><div>${esc((r && r.error) || I18n.t('md.netOtveta', 'no response'))}</div></div><div class="btns"><button class="cancel ok">${I18n.t('common.close', 'Close')}</button></div>`, () => {}); return; }
      const o = await openDoc({ path: r.path, select: true, view: r.existed ? 'view' : 'edit' });
      if (!o.ok) host.log(o.error || 'документ не открылся');
    }

    /** "Open .md...": the project's .md list with search and a button for the system picker window. */
    async function openMenu() {
      const lr = await mdb.list();
      const files = lr && lr.ok ? /** @type {string[]} */ (lr.files) : [];
      const picked = await modal(I18n.t('md.otkrytMd', 'Open .md'), 480, `<input class="field" spellcheck="false" placeholder="${I18n.t('md.naytiPoImeni', 'Find by name')}"><div class="mdlist"></div>
        <div class="btns"><button class="cancel">${I18n.t('common.cancel', 'Cancel')}</button><button class="ok pick">${I18n.t('md.vybratFayl', 'Choose file…')}</button></div>`, (dlg, done) => {
        const input = /** @type {HTMLInputElement} */ (dlg.querySelector('.field'));
        const list = /** @type {HTMLElement} */ (dlg.querySelector('.mdlist'));
        let on = 0;
        /** @type {string[]} */
        let shown = [];
        const fill = () => {
          const q = input.value.trim().toLowerCase();
          shown = files.filter((f) => !q || f.toLowerCase().includes(q)).slice(0, 200);
          if (on >= shown.length) on = Math.max(0, shown.length - 1);
          const keep = list.scrollTop;
          list.innerHTML = shown.length ? shown.map((f, i) => `<div class="mdli${i === on ? ' on' : ''}" data-i="${i}" title="${esc(f)}">${esc(f)}</div>`).join('')
            : `<div class="mdnone">${files.length ? I18n.t('md.nichegoNeNaydeno', 'Nothing found') : (lr && lr.error) || I18n.t('md.vPapkeProektaNet', 'No .md files in the project folder')}</div>`;
          list.scrollTop = keep;
          const cur = /** @type {HTMLElement | null} */ (list.querySelector('.mdli.on'));
          if (cur) cur.scrollIntoView({ block: 'nearest' });
        };
        input.addEventListener('input', () => { on = 0; fill(); });
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); on = Math.max(0, Math.min(shown.length - 1, on + (ev.key === 'ArrowDown' ? 1 : -1))); fill(); }
        });
        list.addEventListener('click', (ev) => {
          const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.mdli'));
          if (el) done(/** @type {any} */ ({ rel: shown[Number(el.dataset.i)] }));
        });
        /** @type {HTMLElement} */ (dlg.querySelector('.pick')).onclick = () => done(/** @type {any} */ ({ pick: true }));
        fill();
        input.focus();
        return () => { if (shown[on]) done(/** @type {any} */ ({ rel: shown[on] })); };
      });
      if (!picked) return;
      const r = /** @type {any} */ (picked).pick ? await mdb.pick() : await mdb.resolve(/** @type {any} */ (picked).rel);
      if (!r || !r.ok) { if (r && r.error) host.log(r.error); return; }
      const o = await openDoc({ path: r.path, select: true });
      if (!o.ok) host.log(o.error || 'документ не открылся');
    }

    addButtons();
    // The language changed (t287): the labels of open documents and the "+" items switch to the new language. The items stay in their places: addButton with the same id changes the label (t304).
    offs.push(I18n.onChange(() => {
      if (dead) return;
      for (const d of docs) { label(d); paint(d); }
      addButtons();
    }));

    offs.push(mdb.onChanged((/** @type {string} */ file) => {
      const d = docs.find((x) => keyOf(x.path) === keyOf(String(file)));
      if (d) diskChanged(d).catch((e) => host.log(`файл на диске: ${e}`));
    }));
    host.onTerminals(() => { if (docs.some((d) => d.tab.pos !== d.savedPos)) persist(); });

    // Documents from last time go to their places in the strip (like site tabs). They are read in parallel, and tabs are placed in list order.
    mdb.tabs().then(async (/** @type {any} */ r) => {
      if (dead || !r || !r.ok) return;
      const list = /** @type {{ path: string, pos?: number, view?: string, icon?: string, color?: string }[]} */ (r.tabs);
      const reads = await Promise.all(list.map((x) => mdb.read(x.path)));
      for (let i = 0; i < list.length; i++) {
        if (dead) return;
        if (reads[i] && reads[i].ok) await openDoc({ path: list[i].path, pos: list[i].pos, view: list[i].view, icon: list[i].icon, color: list[i].color, select: false, read: reads[i] });
      }
    }).catch((/** @type {any} */ e) => host.log(`вкладки документов не получены: ${e}`));

    // Stop: tabs without edits close at once; with edits, a question is asked, and "Cancel" keeps the tab (it is already disconnected from the main process).
    return () => {
      dead = true;
      for (const off of offs.splice(0)) off();
      if (timer) { clearTimeout(timer); timer = 0; }
      delete w.KermachMarkdownOpen;
      pages.removeButton('addMarkdownNew');
      pages.removeButton('addMarkdownOpen');
      mdb.saveTabs([]);
      for (const d of [...docs]) {
        if (d.ptimer) { clearTimeout(d.ptimer); d.ptimer = 0; }
        mdb.watch(d.path, false);
        const drop = () => { const i = docs.indexOf(d); if (i >= 0) docs.splice(i, 1); d.force = true; pages.removeTab(d.sid); };
        if (!d.dirty) { drop(); continue; }
        askUnsaved(nameOf(d)).then(async (a) => {
          if (a === 'cancel') return;
          if (a === 'save' && !(await save(d))) return;
          drop();
        });
      }
    };
  });
})();
