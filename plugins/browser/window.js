// @ts-check
// The built-in "Browser" plugin, project-window part. A site tab sits in the shared tab strip next to Claude and the terminal, as in Orca:
// an address bar, back, forward, reload, and a webview tag filling the tab. There can be several site tabs.
// It is loaded by a <script> tag in index.html before project-page.js; that script calls KermachBrowser(host) and provides the place in the strip.
// Guest protection is set by the main process (main.js next to this file): here only the address and the project store (partition) are given, and it overwrites the rest.
// A link in a new window (target=_blank, window.open) arrives from the main process through onOpen and becomes a new site tab;
// it inherits the "only for me" and "opened by the agent" marks from the parent tab (t1975).
// An address clicked in a terminal (t58) is also a new site tab: terminal.js calls window.KermachBrowserOpen.
// Tabs and addresses are saved per project: the page sends the whole list after every change (browser:save).
// "Screenshot" (t38) is a shot of the visible part of the page; the image path goes to the agent's terminal (host.agentTarget()) and Enter is not pressed.
// "Pick element" (t39) is a highlight under the mouse on the page; a click sends the element description to the agent's terminal, also without Enter.
// The switch (t188): KermachBrowser returns a stop function, and project-page.js calls it according to the "Browser" setting in Plugins.
// "For the agent" (t382) is a switch on the tab panel: the agent may act only in marked tabs (cli.js); the mark is stored with the tab.
// Tab keys (t131): with focus inside a page, the main process catches Ctrl+Tab and Ctrl+PgUp / PgDn and sends them here; host.tabKey switches the tabs.
// Views (t207): Desktop / Mobile / Tablet. In a narrow view the tag has the width and height from the settings and sits in the middle of the tab; if it does not fit, the tab scrolls;
// the main process sets the userAgent and the mobile screen for the guest (browser:view). The view is stored with the tab (field view), like viewportPresetId in Orca.
// The developer panel (t208) of a site page opens as a separate window; a second click closes it, and when the tab is closed the guest is destroyed and the panel goes with it.
(function () {
  const w = /** @type {any} */ (window);
  /** Pause before saving: while loading, a site changes the address and title several times. */
  const SAVE_MS = 300;
  const COLOR = '#62B0FA';
  /** Panel icons, viewBox 24, lines only, as in icons.js. */
  const GLYPH = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    fwd: '<path d="M9 5l7 7-7 7"/>',
    reload: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
    shot: '<path d="M4 8h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    pick: '<path d="M4 4l6.5 16 2.3-6.7L19.5 11z"/><path d="M13.5 13.5l6 6"/>',
    notes: '<path d="M4 5h16v11H10l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    mobile: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    tablet: '<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M11 18h2"/>',
    more: '<rect x="2.5" y="8" width="19" height="8" rx="1"/><path d="M6.5 8v3M10.5 8v4M14.5 8v3M18.5 8v4"/>',
    dev: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    agent: '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"/>',
    mark: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  };
  /**
   * Project bookmarks (t881): a strip under the address, a star, a list in an empty tab. The styles are here, not in index.html: they belong only to the Browser.
   * Colours are window theme variables, as for the tab panel.
   */
  const MARK_CSS = `.bmarks { height: 28px; flex-shrink: 0; display: flex; align-items: center; gap: 2px; padding: 0 8px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
      border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    .bmarks[hidden] { display: none; }
    .bmark { height: 22px; max-width: 180px; flex-shrink: 0; display: flex; align-items: center; gap: 5px; padding: 0 8px; border-radius: var(--corner, 8px); color: var(--text); font-size: 12px; cursor: default; }
    .bmark span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bmark svg { flex-shrink: 0; color: var(--muted); }
    .bmark:hover, .bmrow:hover { background: var(--hover); }
    .bmark.drag, .bmrow.drag { opacity: .45; }
    .bmark.dropb { box-shadow: inset 2px 0 0 var(--accent); } .bmark.dropa { box-shadow: inset -2px 0 0 var(--accent); }
    .bmrow.dropb { box-shadow: inset 0 2px 0 var(--accent); } .bmrow.dropa { box-shadow: inset 0 -2px 0 var(--accent); }
    .bbar .bb[data-b="mark"].on svg { fill: currentColor; }
    .bmark.bfold.open { background: var(--selected); } .bmark.bfold.dropin, .bmrow.bmfold.dropin, .bmarks.dropin { box-shadow: inset 0 0 0 1px var(--accent); }
    .bfoldbox { position: absolute; z-index: 6; min-width: 220px; max-width: 360px; max-height: 60%; overflow-y: auto; padding: 4px; border-radius: var(--corner, 10px); background: var(--panel, var(--bg));
      border: 1px solid var(--line, rgba(141,145,165,.14)); box-shadow: 0 6px 20px rgba(0,0,0,.25); }
    .bfoldbox[hidden] { display: none; }
    .bfoldbox .bfrow { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 10px; border-radius: var(--corner, 6px); color: var(--text); font-size: 12px; cursor: default; }
    .bfoldbox .bfrow span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bfoldbox .bfrow svg { flex-shrink: 0; color: var(--muted); }
    .bfoldbox .bfrow:hover { background: var(--hover); } .bfoldbox .bfrow.drag { opacity: .45; }
    .bfoldbox .bfrow.dropb { box-shadow: inset 0 2px 0 var(--accent); } .bfoldbox .bfrow.dropa { box-shadow: inset 0 -2px 0 var(--accent); }
    .bfoldbox .bfempty { padding: 6px 10px; color: var(--muted); font-size: 12px; }
    .bmrow.bmfold { align-items: center; gap: 8px; color: var(--muted); } .bmrow.bmfold svg { flex-shrink: 0; }
    .bmrow.bmfold span:last-child { margin-left: 0; max-width: none; color: var(--text); } /* имя папки — у значка, цветом названий; не как адрес закладки (.bmrow span:last-child ниже) */
    .bmrow.bmin { padding-left: 34px; }
    .bview .bmsg .bmlist { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: min(420px, 90%); max-height: 100%; overflow-y: auto; }
    .bview .bmsg .bmhead { margin-bottom: 10px; text-align: center; }
    .bmrow { display: flex; gap: 12px; padding: 6px 10px; border-radius: var(--corner, 8px); color: var(--text); text-align: left; cursor: default; }
    .bmrow span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bmrow span:last-child { margin-left: auto; max-width: 50%; color: var(--muted); }
    .bbar { position: relative; }
    .bvmenu { position: absolute; top: calc(100% - 4px); z-index: 5; min-width: 200px; max-width: 320px; padding: 4px; border-radius: var(--corner, 10px); background: var(--panel, var(--bg));
      border: 1px solid var(--line, rgba(141,145,165,.14)); box-shadow: 0 6px 20px rgba(0,0,0,.25); }
    .bvmenu[hidden] { display: none; }
    .bvitem { display: flex; gap: 12px; padding: 5px 10px; border-radius: var(--corner, 6px); color: var(--text); font-size: 12px; cursor: default; white-space: nowrap; }
    .bvitem span:first-child { overflow: hidden; text-overflow: ellipsis; }
    .bvitem span:last-child { margin-left: auto; color: var(--muted); }
    .bvitem:hover { background: var(--hover); }
    .bvitem.on { background: var(--selected); box-shadow: inset 0 0 0 1px var(--muted); font-weight: 600; }
    .bvsep { height: 1px; margin: 4px 6px; background: var(--line, rgba(141,145,165,.14)); }
    .bvcap { padding: 4px 10px 2px; color: var(--muted); font-size: 11px; }
    .bvperm, .bvshare { display: flex; gap: 8px; align-items: flex-start; padding: 5px 10px; border-radius: var(--corner, 6px); color: var(--text); font-size: 12px; cursor: default; white-space: normal; }
    .bvperm:hover, .bvshare:hover { background: var(--hover); }
    .bvperm .bvbox, .bvshare .bvbox { flex: none; display: grid; place-items: center; width: 1rem; height: 1rem; border: 1.5px solid var(--muted); border-radius: 4px; box-sizing: border-box; }
    .bvperm.on .bvbox, .bvshare.on .bvbox { background: var(--accent); border-color: var(--accent); }
    .bvperm.on .bvbox::before, .bvshare.on .bvbox::before { content: ''; width: 0.75rem; height: 0.75rem; background: var(--on-accent); mask: var(--k-ready) center / contain no-repeat; }
    .bvperm.off, .bvshare.off { opacity: .45; }
    .bpermask { position: fixed; z-index: 40; top: 46px; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 32px)); box-sizing: border-box;
      display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: var(--corner, 12px); background: var(--panel, var(--bg)); color: var(--text); font-size: 13px;
      border: 1px solid var(--line-strong); box-shadow: 0 8px 24px rgba(0,0,0,.35); }
    .bpermask[hidden] { display: none; }
    .bpermask .t { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .bpermask .bnbtn { flex-shrink: 0; height: 26px; }
    .bnotes { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; max-height: 30%; overflow-y: auto; padding: 4px 8px; font-size: 12px; color: var(--text);
      border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    .bnotes[hidden] { display: none; }
    .bnhead { display: flex; align-items: center; gap: 6px; }
    .bnhead .t { color: var(--muted); margin-right: auto; }
    .bnbtn { height: 22px; padding: 0 8px; border-radius: var(--corner, 8px); border: 1px solid var(--line, rgba(141,145,165,.3)); background: transparent; color: var(--text); font: inherit; cursor: default; }
    .bnbtn:hover { background: var(--hover); }
    .bnbtn.main { border-color: var(--accent); background: var(--accent); color: var(--on-accent); font-weight: 600; } .bnbtn.main:hover { border-color: var(--accent-hover); background: var(--accent-hover); }
    .bnbtn[disabled] { opacity: .5; }
    .bnsub { display: inline-block; width: 9px; height: 9px; margin-left: 5px; vertical-align: middle; background: currentColor; mask: var(--sign-d) center / contain no-repeat; }
    @media (forced-colors: active) { .bnsub, .bvperm.on .bvbox::before, .bvshare.on .bvbox::before { forced-color-adjust: none; background: CanvasText; } }
    .bnitem { display: flex; align-items: center; gap: 8px; padding: 2px 4px; border-radius: var(--corner, 8px); }
    .bnitem:hover { background: var(--hover); }
    .bnitem .n { flex-shrink: 0; min-width: 18px; height: 18px; border-radius: 9px; background: #21B568; color: #fff; text-align: center; font-weight: bold; font-size: 11px; line-height: 18px; }
    .bnitem .el { flex-shrink: 0; max-width: 40%; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bnitem .tx { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bnitem .x { display: flex; flex-shrink: 0; padding: 1px 4px; color: var(--muted); cursor: default; }
    .bnitem .x:hover { color: var(--text); }
    .bnask { position: fixed; z-index: 20; display: flex; gap: 4px; padding: 6px; border-radius: var(--corner, 10px); background: var(--panel, var(--bg)); color: var(--text);
      border: 1px solid var(--line, rgba(141,145,165,.3)); box-shadow: 0 6px 20px rgba(0,0,0,.3); font-size: 12px; }
    .bnask input { width: 240px; height: 22px; padding: 0 6px; border-radius: var(--corner, 8px); border: 1px solid var(--line, rgba(141,145,165,.3)); background: var(--bg); color: var(--text); font: inherit; }
    .bnask input:focus { outline: 2px solid var(--focus); outline-offset: -1px; }`;
  /** At most this many marks per site tab (t1474): the text goes to the agent as one message. */
  const NOTES_MAX = 50;
  /** Control characters except tab and line feed, as CONTROL in grab.js. */
  const CONTROL = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/g;
  /** The person's caption: on one line, without control characters, at most 1000 characters. @param {unknown} v */
  const noteClean = (v) => String(typeof v === 'string' ? v : '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  /**
   * One text for the agent built from the marks (t1474): each description is as for "Pick element" (grab.js format, already cleaned by the main process),
   * with a "What to change" line below it holding the person's caption. In a description every field is on one line, so a page cannot start a "What to change:" line.
   * An empty caption means no line. The labels "Mark N" and "What to change:" are in the window language (translations of the translate plugin).
   * @param {{ text: string, note: string }[]} list
   */
  const notesText = (list) => `${list.map((m, i) => {
    const n = noteClean(m.note);
    const head = I18n.t('browser.noteHead', 'Mark {n}', { n: i + 1 });
    const what = I18n.t('browser.noteWhatLine', 'What to change:');
    return `${head}\n${String(m.text || '').replace(CONTROL, '').trimEnd()}${n ? `\n${what} ${n}` : ''}`;
  }).join('\n\n')}\n`;
  /** Site tab views (t207): button to caption. Computed at every display, because the language changes on the fly (t287). @param {'desktop' | 'mobile' | 'tablet'} k */
  const viewTitle = (k) => (k === 'mobile' ? I18n.t('browser.mobilnyy', 'Mobile') : k === 'tablet' ? I18n.t('browser.planshet', 'Tablet') : I18n.t('browser.kompyuter', 'Desktop'));
  /** The "custom size" view (t1146): 'c:' and the size id from Settings. */
  const isCustom = (/** @type {string} */ k) => /^c:/.test(k);
  /** How long the failure line next to the address stays. */
  const NOTE_MS = 5000;
  /** Tab keys the window page understands in host.tabKey (t131): as for the terminal, plus end of choice, cancel and closing the tab (Ctrl+Shift+W, t1198). */
  const TAB_KEYS = new Set(['recent', 'prev', 'next', 'up', 'cancel', 'close']);
  /**
   * Who can receive the screenshot and the picked element (t438): catalog agents with the pics flag (main\agents.js, t416); a new agent with pics appears by itself.
   * The catalog searches for programs on disk (agents:list, an asynchronous search, listAsync, t204; the main process does not block), but the query is heavy for the disk, so the list is not read when the window opens:
   * it is read 2 s after a site tab opens (t443), on hovering the button, or on the "nowhere to paste" line. Until then the generic "an agent that understands images" is shown.
   * @type {string[] | null}
   */
  let picTitles = null;
  /** @type {Promise<void> | null} */
  let picLoad = null;
  /** The capabilities of the browser's host (docs/main-design.md §8.1), kept when the page starts the browser (KermachBrowser): agents.list. @type {any} */
  let caps = null;
  const PICS_EARLY_MS = 2000;
  // If it could not be read (failure, refusal, empty list) we do not remember it: the next hover asks again (t443).
  const loadPics = () => picLoad || (picLoad = Promise.resolve().then(() => (caps ? caps.agents.list() : null))
    .then((/** @type {any} */ all) => {
      const t = Array.isArray(all) ? all.filter((a) => a && a.pics).map((a) => String(a.title)) : [];
      if (t.length) picTitles = t; else picLoad = null;
    })
    .catch(() => { picLoad = null; }));
  /** "Claude, Codex or Grok" in the window language. Computed at every display, because the language changes on the fly (t287). */
  const picNames = () => {
    const n = picTitles || [];
    if (!n.length) return I18n.t('browser.agentaPonimayuschegoKartinki', 'agent that understands images');
    return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} ${I18n.t('browser.ili', 'or')} ${n[n.length - 1]}`;
  };
  const glyph = (/** @type {keyof GLYPH} */ k, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH[k]}</svg>`;

  /**
   * What was typed in the address bar becomes an address. Without a scheme: https://, for localhost and IP: http://. Other schemes are not allowed.
   * @param {string} text @returns {string} the address, or '' if it is not a site address
   */
  function toUrl(text) {
    let s = text.trim();
    if (!s || /\s/.test(s)) return '';
    if (!/^https?:\/\//i.test(s)) {
      const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?([/?#]|$)/i.test(s);
      // "something:" without a dot before the colon is a foreign scheme (file:, javascript:, mailto:): not allowed.
      if (!local && /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]*\.[^:/]*:\d+([/?#]|$)/.test(s)) return '';
      if (!local && !/^[^/?#]*\.[^/?#]+/.test(s)) return '';
      s = (local ? 'http://' : 'https://') + s;
    }
    try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
  }

  /**
   * @typedef {{ sid: string, url: string, title: string, pane: HTMLElement, input: HTMLInputElement, view: any, msg: HTMLElement,
   *   note: HTMLElement, btn: Record<'back' | 'fwd' | 'reload' | 'mark' | 'out' | 'shot' | 'pick' | 'notes' | 'desktop' | 'mobile' | 'tablet' | 'more' | 'dev' | 'human' | 'agent' | 'any', HTMLElement>, picking: boolean,
   *   tab: { pos: number }, savedPos: number, kind: string, box: HTMLElement, untitled: boolean, badUrl: boolean, agent: boolean, human: boolean, site: string, any: boolean, byAgent: boolean,
   *   bar: HTMLElement, menu: HTMLElement, acts: { at: number, text: string }[], agentLine: boolean, actsBox: HTMLElement,
   *   pickKind?: string, notesBox: HTMLElement, notes: { text: string, short: string, selector: string, note: string }[], asking?: (() => void) | null, sending?: boolean,
   *   fold?: string, foldBox?: HTMLElement, busyN?: number, busyTimer?: ReturnType<typeof setTimeout> | 0, dlAsk?: any }} BTab
   * Marks (t1474): pickKind 'note' means a pick for a mark is in progress, notes is the panel list, asking means the "What to change" field is open (the call closes it).
   * kind is 'desktop', 'mobile', 'tablet' or a custom size 'c:<id>' (t1146).
   * Bookmark folders (t1959): fold is the id of the folder expanded on the strip ('' for none), foldBox is its list under the strip.
   * The agent works in a tab (t1961): busyN is how many commands run now, busyTimer is the one-shot timer that turns the icon off.
   * @typedef {{ url: string, title: string, folder?: string }} Mark
   * @typedef {{ id: string, name: string }} Folder
   */

  /** @param {any} host the place in the window, from project-page.js */
  w.KermachBrowser = (host) => {
    caps = host.caps;
    // The main part's commands with the shaping of the old window.kermach.browser members (main\preload.cjs before S5); save is not waited for (D-018).
    const b = {
      list: () => host.call('browser:list'),
      save: (/** @type {any[]} */ tabs, /** @type {number} */ blank) => { host.call('browser:save', tabs, blank).catch(() => {}); },
      onOpen: (/** @type {(m: any) => void} */ cb) => host.on('open', cb),
      shot: (/** @type {number} */ guest) => host.call('browser:shot', guest),
      pick: (/** @type {number} */ guest, /** @type {boolean} */ on) => host.call('browser:pick', guest, on),
      downloadAnswer: (/** @type {string} */ id, /** @type {boolean} */ yes) => host.call('browser:download-answer', id, yes),
      view: (/** @type {number} */ guest, /** @type {string} */ kind) => host.call('browser:view', guest, kind),
      views: () => host.call('browser:views'),
      onViews: (/** @type {(v: any) => void} */ cb) => host.on('views', cb),
      marks: () => host.call('browser:marks'),
      setMarks: (/** @type {any} */ list) => host.call('browser:marks-set', list),
      onMarks: (/** @type {(v: any) => void} */ cb) => host.on('marks', cb),
      perms: () => host.call('browser:perms'),
      setPerms: (/** @type {any} */ patch) => host.call('browser:perms-set', patch),
      onPerms: (/** @type {(v: any) => void} */ cb) => host.on('perms', cb),
      shared: () => host.call('browser:shared'),
      setShared: (/** @type {boolean} */ on) => host.call('browser:shared-set', on),
      onShared: (/** @type {(v: any) => void} */ cb) => host.on('shared', cb),
    };
    let partition = '';
    /** Site tabs in the order they were opened. @type {BTab[]} */
    const list = [];
    /** @type {ReturnType<typeof setTimeout> | 0} */
    let timer = 0;
    /** The Browser is turned off (t188): main-process answers that arrive later open and write nothing. */
    let dead = false;
    /** Unsubscribers for onOpen, onViews (t195) and settings.onChanged (t218): turning the Browser off removes them, and turning it on again subscribes anew. @type {(() => void)[]} */
    const offs = [];
    /** View sizes (t207) from Settings and the window scale: the tag is measured in window CSS pixels, the page in screen dots. */
    /** @type {{ mobile: { width: number, height: number }, tablet: { width: number, height: number }, custom: { id: string, name: string, width: number, height: number }[] }} */
    let views = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
    /** The size of a tab view; Desktop or a deleted custom size gives null. @param {string} k */
    const sizeOf = (k) => {
      if (k === 'mobile' || k === 'tablet') return views[k];
      const c = isCustom(k) ? views.custom.find((x) => `c:${x.id}` === k) : null;
      return c || null;
    };
    let zoom = 1;
    /** The last site tab shown (t381): the agent calls kermach browser from its terminal, so the terminal, not the site, is in view then. */
    let shown = '';
    /** Screenshots of the kermach browser command that currently reveal a tab (t387): guest id to count. @type {Map<number, number>} */
    const reveals = new Map();
    /** Icon blinking (t1961): it stops 4 s after the last command; a command without an end stops it after 60 s. */
    const BUSY_MS = 4000, BUSY_MAX = 60000;
    /** The agent started (on) or finished a command in a tab: the icon blinks while commands run and for BUSY_MS after the last one. @param {BTab} s @param {boolean} on */
    const busy = (s, on) => {
      if (dead || !list.includes(s)) return;
      s.busyN = Math.max(0, (s.busyN || 0) + (on ? 1 : -1));
      if (s.busyTimer) clearTimeout(s.busyTimer);
      s.busyTimer = setTimeout(() => {
        s.busyTimer = 0;
        s.busyN = 0;
        if (!dead && list.includes(s)) host.setTab(s.sid, { busy: false });
      }, s.busyN ? BUSY_MAX : BUSY_MS);
      host.setTab(s.sid, { busy: true });
    };
    /** Project bookmarks (t881) in order, from the main process (marks.js); setMarks writes the whole list. @type {Mark[]} */
    let marks = [];
    /** Bookmark folders (t1959) in order; on the strip they come before bookmarks outside folders. A bookmark in a folder has a folder field with the folder id. @type {Folder[]} */
    let folders = [];
    /** The id of the folder being dragged with the mouse (folder order). */
    let dragFold = '';
    /** The agent's permission for this project (t1953, perms.js): it opens tabs itself (since t2036 at once for all sites). Off until the main process answers. */
    let perms = { open: false };
    /**
     * A question to the person (t2112): the agent was refused in kermach browser open, so a line appears over the window: "The agent wants to open the site ...".
     * It is visible even with no browser tabs: before t2112 the switch lived only in the "⋯" menu of the tab panel. One line per window: a new refusal changes the address.
     * "Allow" turns on the same permission as the menu item (setPerms, then browser:perms-set, perms.js), and only on a real click (isTrusted):
     * cli.js calls here only to show the line, and the agent's address goes into the text through textContent.
     */
    const ask = document.createElement('div');
    ask.className = 'bpermask';
    ask.hidden = true;
    const askText = document.createElement('span');
    askText.className = 't';
    const askYes = document.createElement('button');
    askYes.className = 'bnbtn main';
    askYes.dataset.a = 'allow';
    const askNo = document.createElement('button');
    askNo.className = 'bnbtn';
    askNo.dataset.a = 'later';
    ask.append(askText, askYes, askNo);
    let askUrl = '';
    const askLabel = () => {
      askText.textContent = I18n.t('browser.askOpenText', 'The agent wants to open the website {url}. Allow the agent to open browser tabs by itself in this project?', { url: askUrl });
      askYes.textContent = I18n.t('browser.askOpenAllow', 'Allow');
      askNo.textContent = I18n.t('browser.askOpenLater', 'Not now');
    };
    const askHide = () => { ask.hidden = true; askUrl = ''; };
    /** A permission arrived (menu, another window, the line): if it is on, the line is hidden. @param {any} r */
    const takePerms = (r) => { perms = { open: r.open === true }; if (perms.open) askHide(); };
    askYes.onclick = (e) => {
      if (!e.isTrusted || dead) return;
      askYes.disabled = true;
      b.setPerms({ open: true }).then((/** @type {any} */ r) => { if (r && !r.error) takePerms(r); else host.log(`разрешения агенту: ${r && r.error}`); })
        .catch((/** @type {any} */ e2) => host.log(`разрешения агенту: ${e2}`)).finally(() => { askYes.disabled = false; });
    };
    askNo.onclick = (e) => { if (e.isTrusted) askHide(); };
    document.body.appendChild(ask);
    offs.push(() => ask.remove());
    offs.push(I18n.onChange(() => { if (askUrl) askLabel(); }));
    // Showing the line for cli.js (openTab on refusal). The answer shown means the line is visible; the address was already checked there, and is checked again here.
    w.KermachBrowserAskOpen = (/** @type {unknown} */ url) => {
      let href = '';
      if (typeof url === 'string' && url.length <= 4096) {
        try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
      }
      if (dead || !href) return { shown: false };
      askUrl = href.length > 200 ? `${href.slice(0, 200)}…` : href;
      askLabel();
      ask.hidden = false;
      return { shown: true };
    };
    offs.push(() => { if (w.KermachBrowserAskOpen) delete w.KermachBrowserAskOpen; });
    /** Shared login with other projects (t1995, shared.js). Off until the main process answers; busy means a login copy is running. */
    let shared = { on: false, busy: false };
    /** The address of the bookmark being dragged with the mouse (bookmark order). */
    let dragUrl = '';
    if (!document.getElementById('bmarksCss')) {
      const st = document.createElement('style');
      st.id = 'bmarksCss';
      st.textContent = MARK_CSS;
      document.head.appendChild(st);
    }

    /**
     * Reveal styles on the tab panel, counted by screenshots (t387). Chromium does not paint a hidden tab (visibility: hidden), and a screenshot would wait for a frame forever:
     * for the duration of the shot the tab is visible to Chromium but transparent and below the others, so the person neither sees nor clicks it.
     * If the tab is selected during the shot (class on), the styles are removed at once (host.onChange), otherwise it would stay empty and unclickable until the shot ends.
     * @param {BTab} x @returns {boolean} whether there is a panel
     */
    function reveal(x) {
      const pane = x.view ? /** @type {HTMLElement | null} */ (x.view.closest('.pane')) : null;
      if (!pane) return false;
      let guest = 0;
      try { guest = x.view.getWebContentsId(); } catch {}
      const on = !!reveals.get(guest) && !pane.classList.contains('on');
      for (const [k, v] of [['visibility', 'visible'], ['opacity', '0'], ['pointer-events', 'none'], ['z-index', '-1']]) {
        if (on) pane.style.setProperty(k, v); else pane.style.removeProperty(k);
      }
      return true;
    }

    /**
     * The place in the strip (t133) is tab.pos from the window page. Empty tabs (no address) are not saved: they will not exist after the window opens,
     * so the place is counted without them. With no place (a tab from a file written before t133) the field is not written, and the tab stays after the terminals.
     * @param {BTab} x
     */
    function posOf(x) {
      const p = x.tab.pos;
      if (!Number.isFinite(p)) return undefined;
      return p - list.filter((y) => !y.url && y.tab.pos < p).length;
    }

    /** The site of an address for the "For the agent" mark: the host name without www., as in cli.js. @param {string} u */
    const siteOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
    function persist() {
      if (timer || dead) return;
      timer = setTimeout(() => {
        timer = 0;
        for (const x of list) x.savedPos = x.tab.pos;
        b.save(list.filter((x) => x.url).map((x) => ({ id: x.sid, url: x.url, title: x.title, pos: posOf(x), view: x.kind === 'desktop' ? undefined : x.kind, agent: x.agent || undefined, human: x.human || undefined, site: x.agent && x.site || undefined, any: x.agent && x.any || undefined, byAgent: x.agent && x.byAgent || undefined })),
          list.filter((x) => !x.url).length);
      }, SAVE_MS);
    }

    /** Back and forward availability, taken from the tag. @param {BTab} s */
    function buttons(s) {
      const v = s.view;
      let back = false, fwd = false;
      try { if (v) { back = v.canGoBack(); fwd = v.canGoForward(); } } catch {}
      s.btn.back.classList.toggle('off', !back);
      s.btn.fwd.classList.toggle('off', !fwd);
      s.btn.reload.classList.toggle('off', !v);
      // The star (t881): filled when the tab address is in the project bookmarks; an empty tab has nothing to add.
      const on = marked(s.url);
      s.btn.mark.classList.toggle('on', on);
      s.btn.mark.classList.toggle('off', !s.url);
      s.btn.mark.title = on ? I18n.t('browser.markOff', 'Remove from project bookmarks') : I18n.t('browser.markOn', 'Add to project bookmarks');
      // "Open in the Windows browser" (t884): extensions (Bitwarden) work there, and the password does not pass through Kermach. http(s) only.
      s.btn.out.classList.toggle('off', !/^https?:\/\//i.test(s.url));
      s.btn.out.title = I18n.t('browser.openOut', 'Open in your regular browser (Chrome) — your extensions work there, e.g. Bitwarden');
      // "Screenshot" only when there is a page and an agent to paste the path into.
      const to = host.agentTarget();
      s.btn.shot.classList.toggle('off', !v || !to);
      s.btn.shot.title = to ? I18n.t('browser.skrinshotStranicyPutK', 'Page screenshot — image path to the agent’s terminal') : I18n.t('browser.skrinshotVOkneNet', 'Screenshot: no {names} in this window', { names: picNames() });
      // "Pick element" has the same condition; while a pick is in progress the button is highlighted and turns it off.
      // "Mark element" (t1474): the agent is needed only on sending, where it is chosen, so the button needs only a page.
      const noting = s.picking && s.pickKind === 'note';
      s.btn.notes.classList.toggle('off', !s.picking && !v);
      s.btn.notes.classList.toggle('on', noting);
      s.btn.notes.title = noting ? I18n.t('browser.notePicking', 'Mark: click an element on the page; Esc or this button cancels')
        : I18n.t('browser.noteBtn', 'Mark an element — add a “what to change” note; marks pile up and go to the agent in one message');
      s.btn.pick.classList.toggle('off', !s.picking && (!v || !to));
      s.btn.pick.classList.toggle('on', s.picking && !noting);
      s.btn.pick.title = s.picking && !noting ? I18n.t('browser.vyborElementaIdetSchelknite', 'Picking an element — click an element on the page; Esc or this button cancels')
        : to ? I18n.t('browser.vybratElementOpisanieV', 'Pick an element — description to the agent’s terminal') : I18n.t('browser.vybratElementVOkne', 'Pick an element: no {names} in this window', { names: picNames() });
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].classList.toggle('on', s.kind === k);
      // "Custom sizes" (t1146): visible when Settings has custom sizes; lit when the tab is in one of them, and the caption is its name.
      const mine = sizeOf(s.kind);
      // t1953: the button is always visible, because its menu also holds the agent permissions for the project.
      s.btn.more.classList.toggle('on', isCustom(s.kind));
      s.btn.more.title = isCustom(s.kind) && mine ? I18n.t('browser.vid', 'View: {v1}', { v1: `${/** @type {any} */ (mine).name} ${mine.width} × ${mine.height}` })
        : views.custom.length ? I18n.t('browser.svoiRazmeryIPrava', 'Custom sizes and agent permissions') : I18n.t('browser.pravaAgentu', 'Agent permissions for this project');
      let dev = false;
      try { dev = !!v && v.isDevToolsOpened(); } catch {}
      s.btn.dev.classList.toggle('off', !v);
      s.btn.dev.classList.toggle('on', dev);
      s.btn.dev.title = dev ? I18n.t('browser.zakrytPanelRazrabotchika', 'Close developer tools') : I18n.t('browser.panelRazrabotchikaStranicy', 'Page developer tools');
      // "For the agent" (t382): the tab is given to the agent and highlighted; the agent can act (kermach browser click, fill...) only in such a tab.
      // "Only for me" (t885): its own store; the agent reads and does nothing in the tab, and "For the agent" is hidden then.
      s.btn.human.classList.toggle('on', s.human);
      s.btn.human.title = s.human ? I18n.t('browser.humanOn', 'Tab for you only: separate storage, the agent cannot see it. Click to return it to the shared storage (the page reopens).')
        : I18n.t('browser.humanOff', 'Make this tab for you only: separate storage, the agent will not see it or do anything in it (the page reopens).');
      s.btn.agent.style.display = s.human ? 'none' : '';
      s.btn.agent.classList.toggle('on', s.agent);
      s.btn.agent.title = s.agent ? I18n.t('browser.agentuOn', 'Tab given to the agent: Claude can click, fill in fields and open addresses in it. Click to take it back.')
        : I18n.t('browser.agentuOff', 'Give this tab to the agent: Claude will be able to click, fill in fields and open addresses in it. It can read the page without this.');
      // The agent opened the tab (t1954, kermach browser open): it can also close it, and the person sees this in the button tooltip.
      if (s.agent && s.byAgent) s.btn.agent.title += ' ' + I18n.t('browser.otkrylAgent', 'The agent opened this tab: it can close it itself (kermach browser close).');
      // "All sites" (user decision 09.10): visible when "For the agent" is on. When off, the agent acts only on the site that was open when it was turned on.
      s.btn.any.style.display = s.agent ? '' : 'none';
      s.btn.any.classList.toggle('on', s.any);
      s.btn.any.title = s.any ? I18n.t('browser.vseSaytyOn', 'The agent may go to other sites. Click to keep it on {v1} only.', { v1: s.site || '?' })
        : I18n.t('browser.vseSaytyOff', 'The agent acts only on {v1}. Click to allow other sites.', { v1: s.site || '?' });
    }

    /**
     * The tag size by view (t207). Desktop: the tag fills the tab, as before t207 (index.html styles). A narrow view: the tag has the width and height
     * from the settings, centred in the tab at the top; if it does not fit, the tab scrolls instead of shrinking the tag, so the t201 screenshot shows the page at its own size.
     * @param {BTab} s
     */
    function layout(s) {
      const box = s.box.style;
      const v = s.view;
      const size = sizeOf(s.kind);
      if (!size) {
        box.display = box.justifyContent = box.alignItems = box.overflow = box.background = '';
        if (v) v.style.position = v.style.flex = v.style.width = v.style.height = '';
        return;
      }
      box.display = 'flex';
      box.justifyContent = 'safe center';
      box.alignItems = 'flex-start';
      box.overflow = 'auto';
      box.background = 'var(--view-back)';
      if (!v) return;
      v.style.position = 'static';
      v.style.flex = 'none';
      v.style.width = `${size.width / zoom}px`;
      v.style.height = `${size.height / zoom}px`;
    }

    /**
     * The view for the guest: the userAgent and the mobile screen (main process). If the userAgent changed, the page reloads: it takes effect from the next load.
     * If there is no guest yet (the page has not loaded), the view is applied on dom-ready.
     * @param {BTab} s
     */
    async function applyView(s) {
      layout(s);
      let id = 0;
      try { if (s.view) id = s.view.getWebContentsId(); } catch {}
      if (!id) return;
      const kind = s.kind;
      const r = await b.view(id, kind);
      if (dead || s.kind !== kind) return;
      if (!r || r.error) { note(s, I18n.t('browser.vidNePrimenen', 'View not applied: {v1}', { v1: r ? r.error : I18n.t('browser.netOtveta', 'no response') })); return; }
      if (Number(r.zoom) > 0 && r.zoom !== zoom) { zoom = r.zoom; for (const x of list) layout(x); }
      if (r.changed) s.view.reload();
    }

    /**
     * The "Custom sizes" menu (t1146): an item is a name and width × height, and a click sets the tab view. While open, a second click on the button closes it.
     * @param {BTab} s
     */
    function toggleMenu(s) {
      const m = s.menu;
      if (!m.hidden) { m.hidden = true; return; }
      m.innerHTML = '';
      for (const c of views.custom) {
        const it = document.createElement('div');
        it.className = 'bvitem';
        it.dataset.v = `c:${c.id}`;
        it.classList.toggle('on', s.kind === it.dataset.v);
        const a = document.createElement('span');
        a.textContent = c.name;
        const z = document.createElement('span');
        z.textContent = `${c.width} × ${c.height}`;
        it.append(a, z);
        it.onclick = () => { m.hidden = true; setView(s, `c:${c.id}`); };
        m.appendChild(it);
      }
      // Agent permissions for the project (t1953): its own class, not .bvitem, because the t1146 check counts the custom size items.
      if (views.custom.length) { const sep = document.createElement('div'); sep.className = 'bvsep'; m.appendChild(sep); }
      const cap = document.createElement('div');
      cap.className = 'bvcap';
      cap.textContent = I18n.t('browser.dlyaProekta', 'For this project:');
      m.appendChild(cap);
      // One switch (t2036, Rostislav 17.11): a tab the agent opens itself is at once marked "For the agent" and "All sites".
      // The item "The agent may use all sites" is gone; on his own tab a person still removes "All sites" with the panel button.
      const it = document.createElement('div');
      it.className = 'bvperm';
      it.dataset.p = 'open';
      it.classList.toggle('on', perms.open);
      const box = document.createElement('span');
      box.className = 'bvbox';
      const t = document.createElement('span');
      t.textContent = I18n.t('browser.agentMozhetOtkryvat', 'The agent may open tabs by itself');
      it.title = I18n.t('browser.agentMozhetOtkryvatHint', 'kermach browser open: the agent opens a tab without your click, with “Agent” and “Any site” already on');
      it.append(box, t);
      it.onclick = () => {
        b.setPerms({ open: !perms.open }).then((/** @type {any} */ r) => { if (r && !r.error) takePerms(r); m.hidden = true; })
          .catch((/** @type {any} */ e) => host.log(`разрешения агенту: ${e}`));
      };
      m.appendChild(it);
      // Shared login with other projects (t1995): its own class .bvshare, because the t1953 check counts the .bvperm items.
      const sh = document.createElement('div');
      sh.className = 'bvshare';
      sh.classList.toggle('on', shared.on);
      sh.classList.toggle('off', shared.busy);
      const sbox = document.createElement('span');
      sbox.className = 'bvbox';
      const st = document.createElement('span');
      st.textContent = I18n.t('browser.obshchiyVhod', 'Shared sign-in with other projects');
      sh.title = I18n.t('browser.obshchiyVhodHint', 'Sign in to a site in one marked project and you are signed in in all marked projects. A sign-in in a “for you only” tab is visible only in “for you only” tabs. When turned on, this project\'s sign-ins move to the marked projects unless they already have that site (pages reopen)');
      sh.append(sbox, st);
      sh.onclick = () => {
        if (shared.busy) return;
        shared.busy = true;
        m.hidden = true;
        b.setShared(!shared.on).then((/** @type {any} */ r) => { shared.busy = false; if (r && !r.error) takeShared(r); else host.log(`общий вход: ${r ? r.error : 'нет ответа'}`); })
          .catch((/** @type {any} */ e) => { shared.busy = false; host.log(`общий вход: ${e}`); });
      };
      m.appendChild(sh);
      m.style.left = `${s.btn.more.offsetLeft}px`;
      m.hidden = false;
    }

    /**
     * The answer for "Shared login" (t1995): { on, partition }. If the store changed, the tags of open site tabs are recreated on the new one:
     * a tag's store does not change after insertion (as with "only for me", t885). The page is opened again meanwhile.
     * @param {any} r
     */
    function takeShared(r) {
      if (!r || typeof r.partition !== 'string' || !r.partition) return;
      shared.on = r.on === true;
      if (r.partition === partition) return;
      partition = r.partition;
      for (const x of list) {
        if (!x.view) continue;
        const url = x.url;
        x.view.remove();
        x.view = null;
        if (url) attach(x, url);
        buttons(x);
      }
    }

    /** Switch the tab view (t207). @param {BTab} s @param {string} kind 'desktop', 'mobile', 'tablet' or 'c:<id>' (t1146) */
    function setView(s, kind) {
      if (s.kind === kind) return;
      s.kind = kind;
      buttons(s);
      persist();
      applyView(s).catch((e) => host.log(`вид вкладки сайта: ${e}`));
    }

    /** The developer panel of the site page (t208): close it if open, otherwise open it as a separate window. @param {BTab} s */
    function devtools(s) {
      const v = s.view;
      if (!v) return;
      try { if (v.isDevToolsOpened()) v.closeDevTools(); else v.openDevTools(); } catch (e) { note(s, I18n.t('browser.panelRazrabotchikaNeOtkrylas', 'Developer tools did not open: {e}', { e: e })); }
    }

    /** A failure line next to the address, for a few seconds. @param {BTab} s @param {string} text */
    function note(s, text) {
      s.note.textContent = text;
      s.note.hidden = false;
      s.note.title = '';
      s.note.style.cursor = '';
      clearTimeout(Number(s.note.dataset.timer));
      s.note.dataset.timer = String(setTimeout(() => { if (s.dlAsk) { downloadAsk(s, s.dlAsk); return; } if (s.acts && s.acts.length && s.agentLine) showAgent(s); else s.note.hidden = true; }, NOTE_MS));
    }

    /** The "Agent: ..." line (t1236): the last action; it stays until the person clicks in the page. A click on it shows the action list. @param {BTab} s */
    function showAgent(s) {
      const last = s.acts[s.acts.length - 1];
      clearTimeout(Number(s.note.dataset.timer));
      s.note.textContent = I18n.t('browser.agentDeystvuet', 'Agent: {v1}', { v1: last.text });
      s.note.title = I18n.t('browser.agentSpisok', 'Click — the agent\'s latest actions');
      s.note.classList.add('agentline');
      s.note.style.cursor = 'pointer';
      s.note.hidden = false;
      if (s.actsBox && !s.actsBox.hidden) drawActs(s);
    }

    /** Hides the agent line after the person clicks in the page. @param {BTab} s */
    function hideAgent(s) {
      if (!s.agentLine) return;
      s.agentLine = false;
      s.note.hidden = true;
      s.note.classList.remove('agentline');
      s.note.style.cursor = '';
      s.note.title = '';
      if (s.actsBox) s.actsBox.hidden = true;
    }

    /** The list of the agent's latest actions with times. @param {BTab} s */
    function drawActs(s) {
      if (!s.actsBox) {
        s.actsBox = document.createElement('div');
        s.actsBox.className = 'bvmenu bacts';
        s.actsBox.hidden = true;
        s.actsBox.style.cssText = 'right:8px;left:auto;max-width:480px;max-height:320px;overflow-y:auto';
        /** @type {HTMLElement} */ (s.pane.querySelector('.bbar')).appendChild(s.actsBox);
      }
      s.actsBox.textContent = '';
      for (const a of [...s.acts].reverse()) {
        const row = document.createElement('div');
        row.className = 'bvitem';
        const t = document.createElement('span');
        t.textContent = a.text;
        const when = document.createElement('span');
        when.textContent = new Date(a.at).toLocaleTimeString();
        row.append(t, when);
        s.actsBox.appendChild(row);
      }
    }

    /** Size for the download line: KB or MB. @param {number} n */
    const size = (n) => (n >= 1048576 ? I18n.t('browser.mb', '{v1} MB', { v1: (n / 1048576).toFixed(1) }) : I18n.t('browser.kb', '{v1} KB', { v1: Math.max(1, Math.round(n / 1024)) }));
    /**
     * The line about a file download from a site (t132; the main process puts the file into the Downloads folder, plugins\browser\main.js).
     * @param {BTab} s @param {{ state?: unknown, name?: unknown, received?: unknown, total?: unknown }} m
     */
    /**
     * The "Save the file?" question (t2096): the site started a download and the file waits in a temporary folder. The line by the address stays until answered,
     * and the Save and Do not save buttons answer the main process (browser:download-answer). With no answer the main process cancels the download after 5 minutes.
     * @param {BTab} s @param {any} m
     */
    function downloadAsk(s, m) {
      const id = String(m.id || '');
      if (!id) return;
      const name = String(m.name || '').slice(0, 200);
      const from = String(m.from || '').slice(0, 200);
      const total = Number(m.total) || 0;
      s.dlAsk = m;
      clearTimeout(Number(s.note.dataset.timer));
      s.note.classList.remove('agentline');
      s.note.title = '';
      s.note.style.cursor = '';
      s.note.style.maxWidth = '75%';
      const text = document.createElement('span');
      text.textContent = I18n.t('browser.dlAsk', 'Site {from} wants to save the file {name}{size}. Save to Downloads?', { from: from, name: name, size: total ? ` (${size(total)})` : '' });
      /** @param {boolean} yes @param {string} label */
      const btn = (yes, label) => {
        const el = document.createElement('button');
        el.className = yes ? 'bnbtn main' : 'bnbtn';
        el.dataset.dl = yes ? 'yes' : 'no';
        el.style.marginLeft = '6px';
        el.textContent = label;
        el.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (s.dlAsk !== m) return;
          s.dlAsk = null;
          s.note.style.maxWidth = '';
          const r = await b.downloadAnswer(id, yes);
          if (r && r.error) note(s, I18n.t('browser.dlGone', 'Download {name} is gone: {error}', { name: name, error: r.error }));
          else if (!yes) note(s, I18n.t('browser.zagruzkaOtmenena', 'Download canceled: {name}', { name: name }));
        });
        return el;
      };
      s.note.replaceChildren(text, btn(true, I18n.t('browser.dlSave', 'Save')), btn(false, I18n.t('browser.dlNo', 'Don\'t save')));
      s.note.hidden = false;
    }

    function downloadNote(s, m) {
      if (m.state === 'ask') { downloadAsk(s, m); return; }
      // There was no answer and the download ended by itself (the tab left, 5 minutes): the question is removed.
      if (s.dlAsk && m.state !== 'start' && m.state !== 'progress') { s.dlAsk = null; s.note.style.maxWidth = ''; }
      const name = String(m.name || '').slice(0, 200);
      const got = Number(m.received) || 0;
      const total = Number(m.total) || 0;
      const text = m.state === 'start' ? I18n.t('browser.zagruzhaetsya', 'Downloading {name}…', { name: name })
        : m.state === 'progress' ? I18n.t('browser.zagruzhaetsya2', 'Downloading {name}… {v2}{v3}', { name: name, v2: size(got), v3: total ? I18n.t('browser.iz', ' of {v1}', { v1: size(total) }) : '' })
          : m.state === 'completed' ? I18n.t('browser.zagruzhenoVPapkuZagruzki', 'Downloaded to the “Downloads” folder: {name}', { name: name })
            : m.state === 'cancelled' ? I18n.t('browser.zagruzkaOtmenena', 'Download canceled: {name}', { name: name })
              : m.state === 'failed' ? I18n.t('browser.faylNeZagruzhenNe', 'File not downloaded: {name} — could not choose a place in the “Downloads” folder.', { name: name })
                : I18n.t('browser.faylNeZagruzhenZagruzka', 'File not downloaded: {name} — the download was interrupted.', { name: name });
      note(s, text);
    }

    /**
     * "Screenshot" (t38): the visible part of the page becomes a PNG in a temporary folder (main process), and the path goes to the agent's terminal; Enter is not pressed.
     * The recipient is host.agentTarget(): the selected agent tab, otherwise the last selected. After pasting, the agent tab opens,
     * where the person adds a question about the image.
     * @param {BTab} s
     */
    async function shot(s) {
      const to = host.agentTarget();
      if (!to) { await loadPics(); note(s, I18n.t('browser.vOkneNetClaude', 'No {names} in this window — nowhere to paste the snapshot.', { names: picNames() })); return; }
      if (!s.view || s.view.hidden) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Open a page first.')); return; }
      let id = 0;
      try { id = s.view.getWebContentsId(); } catch {}
      const r = id ? await b.shot(id) : { error: I18n.t('browser.stranicaEscheNeZagruzilas', 'the page hasn’t loaded yet') };
      // A cancel in the screenshot editor window (t201) is the person's decision, not a failure: no line.
      if (r && r.error === 'отменено') return;
      if (!r || r.error) { note(s, I18n.t('browser.snimokNeSdelan', 'Snapshot not taken: {v1}', { v1: r ? r.error : I18n.t('browser.netOtveta', 'no response') })); return; }
      // The recipient is determined again: while the screenshot was edited, the agent may have exited or another tab was selected (t406, review). The main process checks whether an agent exists now.
      const now = host.agentTarget();
      if (!now || !(await host.pastePath(now, r.path))) { note(s, I18n.t('browser.vkladkaAgentaZakrylasSnimok', 'The agent’s tab closed — the snapshot was not pasted.')); return; }
      host.show(now);
    }

    /**
     * "Pick element" (t39): the main process turns on the highlight in the page and waits for a click. It cleans the element description and builds the text
     * (grab.js); here the text goes to the agent's terminal without Enter. The recipient is host.agentTarget() at the moment of the click: the same agent tab
     * as for the screenshot. Pressing the button again cancels.
     * @param {BTab} s
     */
    async function pick(s) {
      let id = 0;
      try { if (s.view && !s.view.hidden) id = s.view.getWebContentsId(); } catch {}
      if (s.picking) { if (id) await b.pick(id, false); return; }
      if (!host.agentTarget()) { await loadPics(); note(s, I18n.t('browser.vOkneNetClaude2', 'No {names} in this window — nowhere to paste the description.', { names: picNames() })); return; }
      if (!id) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Open a page first.')); return; }
      s.picking = true;
      s.pickKind = 'pick';
      buttons(s);
      // Focus goes into the page: Esc is caught there.
      s.view.focus();
      /** @type {any} */
      let r;
      try { r = await b.pick(id, true); } finally { s.picking = false; buttons(s); }
      if (!r || r.cancelled) return;
      if (r.error) { note(s, I18n.t('browser.elementNeVybran', 'Element not picked: {error}', { error: r.error })); return; }
      const to = host.agentTarget();
      if (!to || !(await host.pasteText(to, r.text))) { note(s, I18n.t('browser.vkladkaAgentaZakrylasOpisanie', 'The agent’s tab closed — the description was not pasted.')); return; }
      host.show(to);
    }

    /**
     * "Mark element" (t1474): the same pick as "Pick element" (the main process cleans the description, grab.js), but the description is not sent at once:
     * a "What to change" field appears next to the element, and "Add" puts the mark into the panel list. The list goes to the agent with the "Send to the agent" button.
     * The person types the caption in the app window: the page cannot reach the field. Pressing the button again cancels.
     * @param {BTab} s
     */
    async function notePick(s) {
      let id = 0;
      try { if (s.view && !s.view.hidden) id = s.view.getWebContentsId(); } catch {}
      if (s.picking) { if (id) await b.pick(id, false); return; }
      if (s.asking) { s.asking(); return; }
      if (!id) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Open a page first.')); return; }
      if (s.notes.length >= NOTES_MAX) { note(s, I18n.t('browser.notesFull', 'Already {n} marks — send or clear the list.', { n: NOTES_MAX })); return; }
      s.picking = true;
      s.pickKind = 'note';
      buttons(s);
      s.view.focus();
      /** @type {any} */
      let r;
      try { r = await b.pick(id, true); } finally { s.picking = false; s.pickKind = ''; buttons(s); }
      if (!r || r.cancelled) return;
      if (r.error || typeof r.text !== 'string') { note(s, I18n.t('browser.elementNeVybran', 'Element not picked: {error}', { error: r.error || '?' })); return; }
      const text = await askNote(s, r.rect);
      if (text === null) return;
      s.notes.push({ text: r.text, short: String(r.short || ''), selector: String(r.selector || ''), note: noteClean(text) });
      drawNotes(s);
      badgesOut(s);
    }

    /**
     * The "What to change" field for the picked element. The answer is the caption ('' for no caption) or null for Cancel or Esc.
     * It is placed under the element by its place in the page (rect from the guest), above it if it does not fit; the field is always inside the window.
     * @param {BTab} s @param {any} rect @returns {Promise<string | null>}
     */
    function askNote(s, rect) {
      return new Promise((resolve) => {
        const box = document.createElement('div');
        box.className = 'bnask';
        box.innerHTML = '<input spellcheck="false"><button class="bnbtn main" data-a="add"></button><button class="bnbtn" data-a="cancel"></button>';
        const input = /** @type {HTMLInputElement} */ (box.querySelector('input'));
        const add = /** @type {HTMLElement} */ (box.querySelector('[data-a="add"]'));
        const cancel = /** @type {HTMLElement} */ (box.querySelector('[data-a="cancel"]'));
        input.placeholder = I18n.t('browser.noteWhat', 'What to change');
        add.textContent = I18n.t('browser.noteAdd', 'Add');
        cancel.textContent = I18n.t('common.cancel', 'Cancel');
        s.pane.appendChild(box);
        const vr = s.view ? s.view.getBoundingClientRect() : s.box.getBoundingClientRect();
        const r = rect && typeof rect === 'object' ? rect : { x: 0, y: 0, width: 0, height: 0 };
        const bw = box.offsetWidth, bh = box.offsetHeight;
        let x = vr.left + (Number(r.x) || 0), y = vr.top + (Number(r.y) || 0) + (Number(r.height) || 0) + 6;
        if (y + bh > Math.min(innerHeight, vr.bottom)) y = vr.top + (Number(r.y) || 0) - bh - 6;
        x = Math.max(vr.left + 4, Math.min(x, innerWidth - bw - 8));
        y = Math.max(vr.top + 4, Math.min(y, innerHeight - bh - 8));
        box.style.left = `${Math.round(x)}px`;
        box.style.top = `${Math.round(y)}px`;
        const done = (/** @type {string | null} */ v) => { if (!box.isConnected) return; box.remove(); s.asking = null; resolve(v); };
        s.asking = () => done(null);
        add.onclick = () => done(input.value);
        cancel.onclick = () => done(null);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); done(input.value); } else if (e.key === 'Escape') { e.preventDefault(); done(null); }
          e.stopPropagation();
        });
        input.focus();
      });
    }

    /** Mark numbers on the page (t1474): the whole list goes to the guest through the webview tag, and the guest preload draws them in its own closed layer. @param {BTab} s */
    function badgesOut(s) {
      try { if (s.view && s.notes) s.view.send('browser:marks-show', s.notes.map((m, i) => ({ n: i + 1, selector: m.selector }))); } catch {}
    }

    /** The list of marks on the tab panel (t1474): the number, a short element description, the caption, "×"; at the top "Send to the agent" and "Clear". @param {BTab} s */
    function drawNotes(s) {
      const box = s.notesBox;
      if (!box || !s.notes) return;
      box.hidden = !s.notes.length;
      box.textContent = '';
      if (!s.notes.length) return;
      const head = document.createElement('div');
      head.className = 'bnhead';
      const t = document.createElement('span');
      t.className = 't';
      t.textContent = s.sending ? I18n.t('browser.notesStarting', 'Starting the agent — marks will go once it is ready…') : I18n.t('browser.notesCount', 'Marks: {n}', { n: s.notes.length });
      const send = document.createElement('button');
      send.className = 'bnbtn main';
      send.dataset.a = 'send';
      send.textContent = I18n.t('browser.notesSend', 'Send to agent');
      send.insertAdjacentHTML('beforeend', '<i class="bnsub"></i>');
      send.disabled = !!s.sending;
      send.onclick = () => { sendNotes(s, send).catch((e) => host.log(`пометки: ${e}`)); };
      const clear = document.createElement('button');
      clear.className = 'bnbtn';
      clear.dataset.a = 'clear';
      clear.textContent = I18n.t('browser.notesClear', 'Clear');
      clear.disabled = !!s.sending;
      clear.onclick = () => { s.notes = []; drawNotes(s); badgesOut(s); };
      head.append(t, send, clear);
      box.appendChild(head);
      for (const [i, m] of s.notes.entries()) {
        const row = document.createElement('div');
        row.className = 'bnitem';
        const n = document.createElement('span'); n.className = 'n'; n.textContent = String(i + 1);
        const el = document.createElement('span'); el.className = 'el'; el.textContent = m.short; el.title = m.selector;
        const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = m.note || I18n.t('browser.noteEmpty', '(no note)'); tx.title = m.note;
        const x = document.createElement('span'); x.className = 'x'; x.dataset.a = 'del'; x.innerHTML = '<i class="k-sign" data-k="x"></i>'; x.title = I18n.t('browser.noteDel', 'Remove mark');
        x.onclick = () => { if (s.sending) return; s.notes.splice(i, 1); drawNotes(s); badgesOut(s); };
        row.append(n, el, tx, x);
        box.appendChild(row);
      }
    }

    /**
     * "Send to the agent" (t1474): the menu lists the agents open in the window that understand images (pics), plus "New Claude Code" and "New Codex".
     * All marks go as one text to the agent's terminal without Enter (as in t39). A new agent starts only when chosen in the menu, because starting spends the limit;
     * the text is sent when the agent is ready for input (host.newAgent waits for the input line): a paste during startup would be lost.
     * The list stays after sending and after a failure; only "Clear" removes it.
     * @param {BTab} s @param {HTMLElement} at
     */
    async function sendNotes(s, at) {
      if (!s.notes.length || s.sending) return;
      const r = at.getBoundingClientRect();
      const agents = typeof host.agents === 'function' ? host.agents() : [];
      /** @type {any[]} */
      const items = agents.map((/** @type {{ sid: string, title: string }} */ a) => ({ id: `a:${a.sid}`, label: a.title }));
      if (items.length) items.push('-');
      items.push({ id: 'new:claude', label: I18n.t('browser.notesNewClaude', 'New Claude Code') }, { id: 'new:codex', label: I18n.t('browser.notesNewCodex', 'New Codex') });
      const choice = await w.Dialogs.menu(r.left, r.bottom + 4, items);
      if (typeof choice !== 'string' || !choice) return;
      const text = notesText(s.notes);
      let sid = '';
      if (choice.startsWith('a:')) sid = choice.slice(2);
      else if (choice.startsWith('new:') && typeof host.newAgent === 'function') {
        s.sending = true;
        drawNotes(s);
        try { sid = await host.newAgent(choice.slice(4)); } catch (e) { host.log(`пометки: агент не запущен: ${e}`); } finally { s.sending = false; drawNotes(s); }
        if (!sid) { note(s, I18n.t('browser.notesNoAgent', 'The agent did not start or never got ready for input — marks not sent, the list is kept.')); return; }
      }
      if (!sid || !(await host.pasteText(sid, text))) { note(s, I18n.t('browser.notesFailed', 'The agent tab closed — marks not sent, the list is kept.')); return; }
      host.log(`пометки: отправлено ${s.notes.length} одним текстом во вкладку ${sid}`);
      host.show(sid);
    }

    /** Whether the address is in the project bookmarks. @param {string} url */
    const marked = (url) => !!url && marks.some((m) => m.url === url);
    /** The address in short form for the list in an empty tab: without scheme and www. @param {string} url */
    const shortUrl = (url) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

    /** Bookmarks changed: the strip, the list in an empty tab and the star are redrawn for all tabs of the window. */
    function redrawMarks() {
      for (const x of list) { drawMarks(x); msgText(x); buttons(x); }
    }

    /**
     * The main process answer about bookmarks: { marks, folders } (t1959) or the old plain list of bookmarks. Anything else returns false and changes nothing.
     * @param {any} v
     */
    function takeMarks(v) {
      if (Array.isArray(v)) { marks = v; folders = []; return true; }
      if (!v || !Array.isArray(v.marks)) return false;
      marks = v.marks;
      folders = Array.isArray(v.folders) ? v.folders : [];
      return true;
    }

    /**
     * All bookmarks and folders go to the main process; it answers with what was written (after its own check) and broadcasts to the other windows of the project.
     * The strip is redrawn at once without waiting for the answer. @param {Mark[]} next @param {Folder[]} [nextFolders] without it the folders stay as they were
     */
    function saveMarks(next, nextFolders = folders) {
      marks = next;
      folders = nextFolders;
      redrawMarks();
      Promise.resolve().then(() => b.setMarks({ marks: next, folders: nextFolders })).then((/** @type {any} */ r) => {
        if (dead) return;
        if (!takeMarks(r)) { host.log(`закладки не сохранены: ${r && r.error || 'нет ответа'}`); return; }
        redrawMarks();
      }).catch((/** @type {any} */ e) => host.log(`закладки не сохранены: ${e}`));
    }

    /** The star: if the address is not in the bookmarks, add it at the end with the page title; if it is, remove it. @param {BTab} s */
    function toggleMark(s) {
      if (!s.url) return;
      if (marked(s.url)) saveMarks(marks.filter((m) => m.url !== s.url));
      else saveMarks([...marks, { url: s.url, title: s.untitled ? shortUrl(s.url) : s.title }]);
    }

    /**
     * Open a bookmark. In an empty tab the site opens in it. In a tab that already has a site, a new tab opens next to it instead:
     * this one may be given to the agent ("For the agent"), and an admin page opened in it would become available to the agent.
     * @param {BTab} s @param {string} url
     */
    function openMark(s, url) {
      closeFold(s);
      if (!s.url) { s.input.value = url; go(s); } else open({ url, select: true });
    }

    /** A bookmark with another folder: '' means outside folders, and then there is no folder field at all (as in the file). @param {Mark} m @param {string} fid */
    const inFolder = (m, fid) => { const { folder, ...rest } = m; return fid ? { ...rest, folder: fid } : rest; };
    /** The bookmark's folder, if it is in the folder list. @param {Mark} m */
    const folderOf = (m) => (m.folder && folders.some((f) => f.id === m.folder) ? m.folder : '');

    /**
     * A new folder (t1959): a name dialog, and the folder goes to the end of the folder list. into is the address of a bookmark that moves into the new folder at once.
     * @param {string} [into]
     */
    async function newFolder(into) {
      const name = await w.Dialogs.rename({ value: '', title: I18n.t('browser.folderName', 'Folder name'), max: 100 });
      if (dead || !name) return;
      const id = `f${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const next = [...folders, { id, name }];
      saveMarks(into ? marks.map((k) => (k.url === into ? inFolder(k, id) : k)) : marks, next);
    }

    /**
     * Right click on a bookmark: "Rename" opens a name dialog, as for a terminal; "Remove from folder" for a bookmark in a folder (t1959);
     * "New folder" with this bookmark inside; "Delete". @param {string} url @param {number} x @param {number} y
     */
    async function markMenu(url, x, y) {
      const D = w.Dialogs;
      const was = marks.find((k) => k.url === url);
      const items = [{ id: 'rename', label: I18n.t('common.rename', 'Rename'), icon: 'pen' }];
      if (was && folderOf(was)) items.push({ id: 'out', label: I18n.t('browser.folderOut', 'Remove from folder'), icon: 'folder' });
      items.push({ id: 'folder', label: I18n.t('browser.folderNew', 'New folder'), icon: 'folder' });
      const pick = await D.menu(x, y, [...items, '-', { id: 'delete', label: I18n.t('common.delete', 'Delete'), icon: 'trash', danger: true }]);
      const m = marks.find((k) => k.url === url);
      if (dead || !m) return;
      if (pick === 'delete') saveMarks(marks.filter((k) => k !== m));
      else if (pick === 'out') outOfFolder(url);
      else if (pick === 'folder') await newFolder(url);
      else if (pick === 'rename') {
        const title = await D.rename({ value: m.title, title: I18n.t('browser.markRename', 'Bookmark name'), max: 300 });
        const now = marks.find((k) => k.url === url);
        if (!dead && title && now) saveMarks(marks.map((k) => (k === now ? { ...k, title } : k)));
      }
    }

    /**
     * Right click on a folder (t1959): "Rename"; "Delete" only for an empty folder, so bookmarks do not vanish with it; "New folder".
     * @param {string} fid @param {number} x @param {number} y
     */
    async function folderMenu(fid, x, y) {
      const D = w.Dialogs;
      const empty = !marks.some((k) => k.folder === fid);
      const items = [{ id: 'rename', label: I18n.t('common.rename', 'Rename'), icon: 'pen' }, { id: 'folder', label: I18n.t('browser.folderNew', 'New folder'), icon: 'folder' }];
      const pick = await D.menu(x, y, empty ? [...items, '-', { id: 'delete', label: I18n.t('common.delete', 'Delete'), icon: 'trash', danger: true }] : items);
      const f = folders.find((k) => k.id === fid);
      if (dead || !f) return;
      if (pick === 'folder') await newFolder();
      else if (pick === 'delete') {
        // While the menu was open, a bookmark could have been dragged into the folder from another window: only a folder that is still empty is deleted.
        if (!marks.some((k) => k.folder === fid)) saveMarks(marks, folders.filter((k) => k.id !== fid));
      } else if (pick === 'rename') {
        const name = await D.rename({ value: f.name, title: I18n.t('browser.folderName', 'Folder name'), max: 100 });
        if (!dead && name && folders.some((k) => k.id === fid)) saveMarks(marks, folders.map((k) => (k.id === fid ? { ...k, name } : k)));
      }
    }

    /**
     * Move bookmark from before or after to (ordering with the mouse). The bookmark lands where to is: in its folder or outside folders (t1959).
     * @param {string} from @param {string} to @param {boolean} after
     */
    function moveMark(from, to, after) {
      const m = marks.find((k) => k.url === from);
      if (!m || from === to) return;
      const next = marks.filter((k) => k !== m);
      const i = next.findIndex((k) => k.url === to);
      if (i < 0) return;
      next.splice(after ? i + 1 : i, 0, inFolder(m, folderOf(next[i])));
      saveMarks(next);
    }

    /** Move a bookmark into folder fid (t1959), as the last one in it. @param {string} url @param {string} fid */
    function intoFolder(url, fid) {
      const m = marks.find((k) => k.url === url);
      if (!m || !folders.some((f) => f.id === fid) || m.folder === fid) return;
      saveMarks([...marks.filter((k) => k !== m), inFolder(m, fid)]);
    }

    /** Move a bookmark from a folder onto the strip, as the last among bookmarks outside folders (t1959). @param {string} url */
    function outOfFolder(url) {
      const m = marks.find((k) => k.url === url);
      if (!m || !folderOf(m)) return;
      saveMarks([...marks.filter((k) => k !== m), inFolder(m, '')]);
    }

    /** Move folder from before or after to (folder order with the mouse). @param {string} from @param {string} to @param {boolean} after */
    function moveFolder(from, to, after) {
      const f = folders.find((k) => k.id === from);
      if (!f || from === to) return;
      const next = folders.filter((k) => k !== f);
      const i = next.findIndex((k) => k.id === to);
      if (i < 0) return;
      next.splice(after ? i + 1 : i, 0, f);
      saveMarks(marks, next);
    }

    /**
     * A bookmark element: in the strip ('bar'), a row in an empty tab ('row') or a row of an expanded folder ('fold', t1959).
     * A click opens it, a right click opens the menu, dragging changes the order; dropped on a bookmark in a folder it goes into that folder, dropped on a bookmark outside folders it leaves the folder.
     * @param {BTab} s @param {Mark} m @param {'bar' | 'row' | 'fold'} kind
     */
    function markEl(s, m, kind) {
      const row = kind !== 'bar';
      const el = document.createElement('div');
      el.className = kind === 'bar' ? 'bmark' : kind === 'fold' ? 'bfrow' : folderOf(m) ? 'bmrow bmin' : 'bmrow';
      el.title = `${m.title}\n${m.url}`;
      el.draggable = true;
      if (kind !== 'row') el.innerHTML = glyph('globe', 12);
      for (const text of kind === 'row' ? [m.title, shortUrl(m.url)] : [m.title]) {
        const span = document.createElement('span');
        span.textContent = text;
        el.appendChild(span);
      }
      el.onclick = () => openMark(s, m.url);
      el.oncontextmenu = (ev) => { ev.preventDefault(); markMenu(m.url, ev.clientX, ev.clientY).catch((e) => host.log(`меню закладки: ${e}`)); };
      const side = (/** @type {DragEvent} */ ev) => {
        const r = el.getBoundingClientRect();
        return row ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
      };
      const unmark = () => el.classList.remove('dropa', 'dropb');
      el.addEventListener('dragstart', (ev) => {
        dragUrl = m.url;
        el.classList.add('drag');
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-kermach-mark', m.url); }
      });
      el.addEventListener('dragend', () => { dragUrl = ''; el.classList.remove('drag'); });
      el.addEventListener('dragover', (ev) => {
        if (!dragUrl || dragUrl === m.url) return;
        ev.preventDefault();
        ev.stopPropagation();
        const after = side(ev);
        el.classList.toggle('dropa', after);
        el.classList.toggle('dropb', !after);
      });
      el.addEventListener('dragleave', unmark);
      el.addEventListener('drop', (ev) => {
        if (!dragUrl) return;
        ev.preventDefault();
        ev.stopPropagation();
        unmark();
        const from = dragUrl;
        dragUrl = '';
        moveMark(from, m.url, side(ev));
      });
      return el;
    }

    /**
     * A folder (t1959): on the strip ('bar') a click expands a list under the strip; in an empty tab ('row') it is a heading above its bookmarks.
     * A right click opens the folder menu. A bookmark dropped on it goes into the folder; a folder dragged onto another folder changes the folder order.
     * @param {BTab} s @param {Folder} f @param {'bar' | 'row'} kind
     */
    function folderEl(s, f, kind) {
      const el = document.createElement('div');
      el.className = kind === 'bar' ? `bmark bfold${s.fold === f.id ? ' open' : ''}` : 'bmrow bmfold';
      el.dataset.fold = f.id;
      el.title = f.name;
      el.innerHTML = glyph('folder', kind === 'bar' ? 12 : 14);
      const span = document.createElement('span');
      span.textContent = f.name;
      el.appendChild(span);
      if (kind === 'bar') el.onclick = () => { if (s.fold === f.id) closeFold(s); else { s.fold = f.id; drawMarks(s); } };
      el.oncontextmenu = (ev) => { ev.preventDefault(); ev.stopPropagation(); folderMenu(f.id, ev.clientX, ev.clientY).catch((e) => host.log(`меню папки: ${e}`)); };
      const side = (/** @type {DragEvent} */ ev) => {
        const r = el.getBoundingClientRect();
        return kind === 'row' ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
      };
      const unmark = () => el.classList.remove('dropa', 'dropb', 'dropin');
      el.draggable = kind === 'bar';
      el.addEventListener('dragstart', (ev) => {
        dragFold = f.id;
        el.classList.add('drag');
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-kermach-folder', f.id); }
      });
      el.addEventListener('dragend', () => { dragFold = ''; el.classList.remove('drag'); });
      el.addEventListener('dragover', (ev) => {
        if (dragUrl) { ev.preventDefault(); ev.stopPropagation(); el.classList.add('dropin'); return; }
        if (!dragFold || dragFold === f.id) return;
        ev.preventDefault();
        ev.stopPropagation();
        const after = side(ev);
        el.classList.toggle('dropa', after);
        el.classList.toggle('dropb', !after);
      });
      el.addEventListener('dragleave', unmark);
      el.addEventListener('drop', (ev) => {
        if (!dragUrl && !dragFold) return;
        ev.preventDefault();
        ev.stopPropagation();
        unmark();
        const url = dragUrl, fold = dragFold;
        dragUrl = dragFold = '';
        if (url) intoFolder(url, f.id); else moveFolder(fold, f.id, side(ev));
      });
      return el;
    }

    /**
     * Collapse the tab's expanded folder (t1959). The strip is not redrawn: collapsing also happens on mousedown,
     * and replacing the buttons under the mouse would swallow the click on a bookmark in the strip. @param {BTab} s
     */
    function closeFold(s) {
      s.fold = '';
      if (s.foldBox) { s.foldBox.hidden = true; s.foldBox.replaceChildren(); }
      for (const el of s.bar.querySelectorAll('.bfold.open')) el.classList.remove('open');
    }

    /**
     * The list of an expanded folder under its button on the strip (t1959). The list lives in the tab panel, not in the strip: the strip has overflow hidden and would clip it.
     * If the folder no longer exists (deleted in another window), the list is closed. @param {BTab} s
     */
    function drawFold(s) {
      if (!s.foldBox) {
        const box = document.createElement('div');
        box.className = 'bfoldbox';
        box.hidden = true;
        s.pane.appendChild(box);
        s.foldBox = box;
      }
      const box = s.foldBox;
      const btn = s.fold && !s.bar.hidden ? /** @type {HTMLElement | null} */ (s.bar.querySelector(`.bfold[data-fold="${s.fold}"]`)) : null;
      if (!btn) { s.fold = ''; box.hidden = true; box.replaceChildren(); return; }
      const inside = marks.filter((m) => m.folder === s.fold);
      if (inside.length) box.replaceChildren(...inside.map((m) => markEl(s, m, 'fold')));
      else {
        const empty = document.createElement('div');
        empty.className = 'bfempty';
        empty.textContent = I18n.t('browser.folderEmpty', 'The folder is empty — drag a bookmark here');
        box.replaceChildren(empty);
      }
      box.hidden = false;
      box.style.top = `${s.bar.offsetTop + s.bar.offsetHeight}px`;
      box.style.left = `${Math.max(0, Math.min(s.bar.offsetLeft + btn.offsetLeft - s.bar.scrollLeft, s.pane.clientWidth - box.offsetWidth - 4))}px`;
    }

    /**
     * The bookmark strip under the address: folders first (t1959), then bookmarks outside folders. With no bookmarks and no folders there is no strip and it takes no space.
     * An expanded folder stays expanded after bookmarks are written: the list is redrawn.
     * @param {BTab} s
     */
    function drawMarks(s) {
      s.bar.replaceChildren(...folders.map((f) => folderEl(s, f, 'bar')), ...marks.filter((m) => !folderOf(m)).map((m) => markEl(s, m, 'bar')));
      s.bar.hidden = !marks.length && !folders.length;
      drawFold(s);
    }

    /** The webview tag exists only when there is an address: an empty tab waits for input. @param {BTab} s @param {string} url */
    function attach(s, url) {
      const v = document.createElement('webview');
      // The store and the new-window permission are set before insertion into the window: the tag does not change them afterwards.
      // allowpopups is needed so the main process learns about a new window (setWindowOpenHandler); it never opens the window anyway.
      v.setAttribute('partition', s.human ? `${partition}-human` : partition);
      v.setAttribute('allowpopups', '');
      v.setAttribute('src', url);
      const nav = (/** @type {string} */ u) => {
        if (!u || u === s.url) { buttons(s); return; }
        s.url = u;
        host.setTab(s.sid, { url: u });
        if (document.activeElement !== s.input) s.input.value = u;
        buttons(s);
        persist();
      };
      v.addEventListener('did-navigate', (/** @type {any} */ e) => nav(e.url));
      v.addEventListener('did-navigate-in-page', (/** @type {any} */ e) => { if (e.isMainFrame) nav(e.url); });
      v.addEventListener('page-title-updated', (/** @type {any} */ e) => {
        const title = String(e.title || '').slice(0, 300);
        if (!title || title === s.title) return;
        s.title = title;
        s.untitled = false;
        host.setTab(s.sid, { title });
        persist();
      });
      v.addEventListener('did-stop-loading', () => buttons(s));
      // The view (t207) is applied on every new page: after a reload the guest is the same, after a crash it is new.
      v.addEventListener('dom-ready', () => { if (s.kind !== 'desktop') applyView(s).catch((e) => host.log(`вид вкладки сайта: ${e}`)); });
      // Mark numbers (t1474) are sent again on every page: a new page has no numbers layer.
      v.addEventListener('dom-ready', () => badgesOut(s));
      v.addEventListener('devtools-opened', () => buttons(s));
      v.addEventListener('devtools-closed', () => buttons(s));
      // Tab keys from the page (t131): Ctrl+Tab, Ctrl+PgUp / PgDn, end of choice and cancel. The window page (host.tabKey) switches tabs
      // the same way as with the terminal keys (t59).
      v.addEventListener('ipc-message', (/** @type {any} */ e) => {
        const [kind, shift] = e.args || [];
        if (e.channel === 'browser:tab-key' && TAB_KEYS.has(kind) && typeof host.tabKey === 'function') host.tabKey(kind, !!shift, s.sid);
        if (e.channel === 'browser:download' && kind && typeof kind === 'object') downloadNote(s, kind);
        if (e.channel === 'browser:human') hideAgent(s);
      });
      v.addEventListener('did-fail-load', (/** @type {any} */ e) => {
        // -3 means a new navigation interrupted the load; it is not an error.
        if (e.isMainFrame && e.errorCode !== -3) host.log(`страница не открылась (${e.errorCode} ${e.errorDescription}): ${String(e.validatedURL).slice(0, 200)}`);
      });
      s.msg.hidden = true;
      s.view = v;
      layout(s);
      s.box.appendChild(v);
      buttons(s);
    }

    /** A line in the middle of an empty tab: a prompt to enter an address or "this is not an address"; the project bookmarks are below it (t881). @param {BTab} s */
    function msgText(s) {
      const text = s.badUrl ? I18n.t('browser.etoNeAdresSayta', 'This is not a website address. Only http and https addresses open.')
        : marks.length ? I18n.t('browser.markEmpty', 'Enter a site address or open a project bookmark.')
          : I18n.t('browser.vvediteAdresSaytaI', 'Enter a website address and press Enter.');
      if (!marks.length) { s.msg.textContent = text; return; }
      const box = document.createElement('div');
      box.className = 'bmlist';
      const head = document.createElement('div');
      head.className = 'bmhead';
      head.textContent = text;
      // Folders (t1959): a folder heading with its bookmarks indented below it, then bookmarks outside folders, as on the strip.
      const rows = folders.flatMap((f) => [folderEl(s, f, 'row'), ...marks.filter((m) => m.folder === f.id).map((m) => markEl(s, m, 'row'))]);
      box.append(head, ...rows, ...marks.filter((m) => !folderOf(m)).map((m) => markEl(s, m, 'row')));
      s.msg.replaceChildren(box);
    }

    /**
     * The tab panel labels in the current language (t287): on opening and after a language change, without reopening the tab.
     * A tab whose site has not given a title yet also gets the name "New tab": it is a caption, not a site title.
     * @param {BTab} s
     */
    function label(s) {
      s.btn.back.title = I18n.t('browser.nazad', 'Back');
      s.btn.fwd.title = I18n.t('browser.vpered', 'Forward');
      s.btn.reload.title = I18n.t('browser.obnovit', 'Reload');
      s.input.placeholder = I18n.t('browser.adresSayta', 'Website address');
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].title = I18n.t('browser.vid', 'View: {v1}', { v1: viewTitle(k) });
      /** @type {HTMLElement} */ (s.btn.agent.querySelector('span')).textContent = I18n.t('browser.agentu', 'Agent');
      /** @type {HTMLElement} */ (s.btn.any.querySelector('span')).textContent = I18n.t('browser.vseSayty', 'Any site');
      msgText(s);
      drawNotes(s);
      if (s.untitled) {
        s.title = I18n.t('browser.novayaVkladka', 'New tab');
        host.setTab(s.sid, { title: s.title });
      }
      buttons(s);
    }

    /** Go to what was typed in the bar. @param {BTab} s */
    function go(s) {
      const url = toUrl(s.input.value);
      if (!url) { s.msg.hidden = false; s.badUrl = true; msgText(s); if (s.view) s.view.hidden = true; return; }
      s.msg.hidden = true;
      if (s.view) { s.view.hidden = false; s.view.loadURL(url); } else attach(s, url);
      s.url = url;
      host.setTab(s.sid, { url });
      s.input.value = url;
      s.input.blur();
      s.view.focus();
      persist();
    }

    /**
     * A new site tab. Without an address it is empty, with the cursor in the address bar.
     * pos is the place in the strip from the file (t133). A tab from a file with no place goes after the terminals (Infinity); a new one (no id) goes to the end of the strip.
     * view is the view from the file (t207); none means Desktop. agent is the "For the agent" mark from the file (t382); a new tab is not given.
     * byAgent (t1954) means the agent opened the tab with kermach browser open: only such a tab can it close itself. It holds while the tab is given to the agent.
     * @param {{ id?: string, url?: string, title?: string, pos?: number, view?: string, agent?: boolean, human?: boolean, site?: string, any?: boolean, byAgent?: boolean, select: boolean }} o
     */
    function open(o) {
      const sid = o.id || `b:${crypto.randomUUID()}`;
      /** @type {BTab} */
      const s = /** @type {any} */ ({ sid, url: '', title: o.title || I18n.t('browser.novayaVkladka', 'New tab'), untitled: !o.title, badUrl: false, view: null, picking: false,
        kind: o.view && sizeOf(o.view) ? o.view : 'desktop', agent: o.agent === true, site: typeof o.site === 'string' ? o.site : '', any: o.agent === true && o.any === true, byAgent: o.agent === true && o.byAgent === true });
      s.human = o.human === true;
      if (s.human) { s.agent = false; s.any = false; s.site = ''; s.byAgent = false; }
      // The window may ask for focus while still inside addTab (the layout restores a part with focus, t419), when the input field and the page do not exist yet:
      // then focus is set at the end of open(), if the tab is still selected.
      let focusLater = false;
      const focus = () => {
        if (!s.input) { focusLater = true; return; }
        if (s.view && !s.view.hidden) s.view.focus(); else s.input.focus();
      };
      const tab = host.addTab({
        sid, kind: 'browser', title: s.title, icon: 'globe', color: COLOR,
        pos: o.id ? (Number.isInteger(o.pos) ? o.pos : Infinity) : undefined,
        focus,
        close: () => {
          if (s.busyTimer) { clearTimeout(s.busyTimer); s.busyTimer = 0; }
          const i = list.indexOf(s);
          if (i >= 0) list.splice(i, 1);
          persist();
        },
      });
      s.tab = tab;
      s.savedPos = tab.pos;
      s.pane = tab.pane;
      // label(s) sets the panel labels: on opening and after a language change (t287).
      s.pane.innerHTML = `<div class="bbar"><div class="bb" data-b="back">${glyph('back')}</div>`
        + `<div class="bb" data-b="fwd">${glyph('fwd')}</div><div class="bb" data-b="reload">${glyph('reload')}</div>`
        + `<input spellcheck="false"><span class="bnote" hidden></span><div class="bb" data-b="mark" style="margin-left:2px">${glyph('mark')}</div>`
        + `<div class="bb" data-b="out">${glyph('out')}</div>`
        + `<div class="bb" data-b="desktop" style="margin-left:6px">${glyph('desktop')}</div>`
        + `<div class="bb" data-b="mobile">${glyph('mobile')}</div>`
        + `<div class="bb" data-b="tablet">${glyph('tablet')}</div>`
        + `<div class="bb" data-b="more">${glyph('more')}</div><div class="bvmenu" hidden></div>`
        + `<div class="bb" data-b="human" style="margin-left:6px">${glyph('lock')}</div>`
        + `<div class="bb" data-b="agent" style="width:auto;padding:0 7px 0 5px;gap:4px;margin-left:6px">${glyph('agent')}<span></span></div>`
        + `<div class="bb" data-b="any" style="width:auto;padding:0 7px;margin-left:2px;display:none"><span></span></div>`
        + `<div class="bb" data-b="dev" style="margin-left:6px">${glyph('dev')}</div>`
        + `<div class="bb" data-b="pick">${glyph('pick')}</div><div class="bb" data-b="notes">${glyph('notes')}</div><div class="bb" data-b="shot">${glyph('shot')}</div></div>`
        + `<div class="bmarks" hidden></div><div class="bnotes" hidden></div><div class="bview"><div class="bmsg"></div></div>`;
      s.input = /** @type {HTMLInputElement} */ (s.pane.querySelector('input'));
      s.bar = /** @type {HTMLElement} */ (s.pane.querySelector('.bmarks'));
      s.msg = /** @type {HTMLElement} */ (s.pane.querySelector('.bmsg'));
      s.box = /** @type {HTMLElement} */ (s.pane.querySelector('.bview'));
      s.note = /** @type {HTMLElement} */ (s.pane.querySelector('.bnote'));
      s.menu = /** @type {HTMLElement} */ (s.pane.querySelector('.bvmenu'));
      s.acts = [];
      s.agentLine = false;
      s.note.addEventListener('click', () => {
        if (!s.agentLine) return;
        drawActs(s);
        s.actsBox.hidden = !s.actsBox.hidden;
      });
      s.btn = /** @type {any} */ ({});
      for (const el of s.pane.querySelectorAll('.bb')) s.btn[/** @type {'back'} */ (/** @type {HTMLElement} */ (el).dataset.b)] = /** @type {HTMLElement} */ (el);
      label(s);
      drawMarks(s);
      // The bookmark strip's scrollbar is hidden, and Chromium does not scroll sideways on an ordinary wheel (deltaY) by itself (t890). A touchpad and a sideways wheel (deltaX) are left as they are.
      s.bar.addEventListener('wheel', (e) => {
        if (e.deltaX || !e.deltaY || s.bar.scrollWidth <= s.bar.clientWidth) return;
        s.bar.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      // Folders (t1959): a bookmark from a folder dropped on an empty spot of the strip leaves the folder and goes to the end of the strip.
      // A right click on an empty spot of the strip gives "New folder". When the strip scrolls, the expanded list moves under its button.
      s.bar.addEventListener('dragover', (e) => {
        const m = dragUrl ? marks.find((k) => k.url === dragUrl) : null;
        if (!m || !folderOf(m)) return;
        e.preventDefault();
        s.bar.classList.add('dropin');
      });
      s.bar.addEventListener('dragleave', (e) => { if (e.target === s.bar) s.bar.classList.remove('dropin'); });
      s.bar.addEventListener('drop', (e) => {
        s.bar.classList.remove('dropin');
        if (!dragUrl) return;
        e.preventDefault();
        const url = dragUrl;
        dragUrl = '';
        outOfFolder(url);
      });
      s.bar.addEventListener('contextmenu', (e) => {
        if (e.target !== s.bar) return;
        e.preventDefault();
        w.Dialogs.menu(e.clientX, e.clientY, [{ id: 'folder', label: I18n.t('browser.folderNew', 'New folder'), icon: 'folder' }])
          .then((/** @type {string | null} */ pick) => (pick === 'folder' ? newFolder() : undefined)).catch((/** @type {any} */ err) => host.log(`новая папка: ${err}`));
      });
      s.bar.addEventListener('scroll', () => { if (s.fold) drawFold(s); });
      // A click away from the expanded folder and its button collapses the folder, like a menu. Esc does too.
      s.pane.addEventListener('mousedown', (e) => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (s.fold && !(s.foldBox && s.foldBox.contains(t)) && !t.closest('.bfold')) closeFold(s);
      });
      s.pane.addEventListener('keydown', (e) => { if (e.key === 'Escape' && s.fold) closeFold(s); });
      s.btn.mark.onclick = () => toggleMark(s);
      // The main process opens the address (link:open, main.js): http(s) only, in the default Windows browser.
      s.btn.out.onclick = () => {
        if (!/^https?:\/\//i.test(s.url)) return;
        host.caps.links.open(s.url, 'browser').then((/** @type {any} */ r) => { if (r && r.error) host.log(`открыть в браузере: ${r.error}`); }, (/** @type {any} */ e) => host.log(`открыть в браузере: ${e}`));
      };
      s.btn.back.onclick =() => { try { if (s.view && s.view.canGoBack()) s.view.goBack(); } catch {} };
      s.btn.fwd.onclick = () => { try { if (s.view && s.view.canGoForward()) s.view.goForward(); } catch {} };
      s.btn.reload.onclick = () => { if (s.view) s.view.reload(); };
      s.btn.shot.onclick = () => { shot(s).catch((e) => host.log(`снимок: ${e}`)); };
      s.btn.pick.onclick = () => { pick(s).catch((e) => host.log(`выбор элемента: ${e}`)); };
      s.notesBox = /** @type {HTMLElement} */ (s.pane.querySelector('.bnotes'));
      s.notes = [];
      s.btn.notes.onclick = () => { notePick(s).catch((e) => host.log(`пометка: ${e}`)); };
      // A tooltip with no recipient names the agents from the catalog (t438): the list is read on the first hover, then the tooltip is redrawn.
      for (const k of /** @type {const} */ (['shot', 'pick'])) s.btn[k].addEventListener('mouseenter', () => { if (!picTitles) loadPics().then(() => buttons(s)); });
      // The tooltip appears before the list arrives, so the first hover would show the generic phrase (t443). That is why the list is read
      // early, PICS_EARLY_MS after a site tab opens: not when the window opens, and only in a window that has a site tab.
      setTimeout(() => { if (!picTitles) loadPics().then(() => { if (picTitles) buttons(s); }); }, PICS_EARLY_MS);
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].onclick = () => setView(s, k);
      s.btn.more.onclick = () => toggleMenu(s);
      // A click away from the custom sizes menu closes it.
      s.pane.addEventListener('mousedown', (e) => { if (s.actsBox && !s.actsBox.hidden && !s.actsBox.contains(/** @type {Node} */ (e.target)) && !s.note.contains(/** @type {Node} */ (e.target))) s.actsBox.hidden = true; if (!s.menu.hidden && !s.menu.contains(/** @type {Node} */ (e.target)) && !s.btn.more.contains(/** @type {Node} */ (e.target))) s.menu.hidden = true; });
      s.btn.dev.onclick = () => devtools(s);
      // When "For the agent" is turned on, the tab is bound to the site open now; when turned off, "All sites" is turned off too.
      // If the person takes the tab back (turns "For the agent" off), it is no longer the agent's: the agent cannot close it even if it is turned on again (t1954).
      s.btn.agent.onclick = () => { s.agent = !s.agent; s.site = s.agent ? siteOf(s.url) : ''; if (!s.agent) { s.any = false; s.byAgent = false; } buttons(s); persist(); };
      // "Only for me" (t885): the guest store is set before the tag is inserted, so the tag is recreated and the page opens again.
      s.btn.human.onclick = () => {
        s.human = !s.human;
        if (s.human) { s.agent = false; s.any = false; s.site = ''; s.byAgent = false; }
        if (s.view) { const url = s.url; s.view.remove(); s.view = null; if (url) attach(s, url); }
        buttons(s); persist();
      };
      s.btn.any.onclick = () => { s.any = !s.any; buttons(s); persist(); };
      s.input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); go(s); }
        // Esc puts the current address back into the bar.
        else if (ev.key === 'Escape') { ev.preventDefault(); s.input.value = s.url; s.input.select(); }
      });
      s.input.addEventListener('focus', () => s.input.select());
      list.push(s);
      const url = o.url ? toUrl(o.url) : '';
      layout(s);
      if (url) { s.input.value = url; s.url = url; host.setTab(sid, { url }); attach(s, url); } else buttons(s);
      if (focusLater && host.isActive(sid)) focus();
      if (o.select) host.show(sid);
      persist();
      return s;
    }

    // The "Browser" item in "+" comes after the tab list; until then it is an empty function. A repeated addButton with the same id changes the label in place (t304).
    let plus = () => {};
    // When the language changes (t287), the panel labels of open tabs and the "+" item (t323) switch to the new language; tabs are not reopened.
    offs.push(I18n.onChange(() => { for (const x of list) label(x); plus(); }));

    // View sizes and the window scale (t207) come before the tabs from the file: a narrow-view tag gets its width at once.
    // Bookmarks (t881) also come before the tabs: the strip and the list in an empty tab are drawn on opening.
    Promise.all([b.list(), b.views().catch(() => null), host.caps.settings.get().catch(() => null), b.marks().catch(() => null), b.perms ? b.perms().catch(() => null) : null, b.shared ? b.shared().catch(() => null) : null]).then(([/** @type {any} */ r, /** @type {any} */ v, /** @type {any} */ st, /** @type {any} */ mk, /** @type {any} */ pm, /** @type {any} */ sd]) => {
      if (v && v.mobile && v.tablet) views = { ...v, custom: Array.isArray(v.custom) ? v.custom : [] };
      takeMarks(mk);
      if (pm && !pm.error) takePerms(pm);
      if (sd && !sd.error) shared.on = sd.on === true;
      if (st && Number(st.uiZoom) > 0) zoom = Number(st.uiZoom) / 100;
      if (dead) return;
      if (!r || r.error) { host.log(`вкладки сайта не получены: ${r ? r.error : 'нет ответа'}`); return; }
      partition = String(r.partition);
      for (const x of r.tabs) open({ id: x.id, url: x.url, title: x.title, pos: x.pos, view: x.view, agent: x.agent, human: x.human, site: x.site, any: x.any, byAgent: x.byAgent, select: false });
      plus = () => host.addButton('addBrowser', I18n.t('browser.brauzer', 'Browser'), () => open({ select: true }), { icon: 'globe', color: COLOR, sign: 'globe', note: I18n.t('browser.plusNote', 'A page beside your work') });
      plus();
      // An agent opened or closed: "Screenshot" and "Pick element" become available or not.
      // A tab to the left was closed: the page shifted the places of site tabs (t133), and the file is rewritten.
      // The view sizes were changed in Settings (t207): tabs in a narrow view resize at once, without a restart.
      offs.push(b.onViews((/** @type {any} */ v) => {
        if (dead || !v || !v.mobile || !v.tablet) return;
        views = { ...v, custom: Array.isArray(v.custom) ? v.custom : [] };
        for (const x of list) {
          x.menu.hidden = true;
          // The tab's custom size was deleted in Settings (t1146): the tab goes back to Desktop.
          if (isCustom(x.kind) && !sizeOf(x.kind)) { setView(x, 'desktop'); continue; }
          buttons(x);
          if (x.kind !== 'desktop') applyView(x).catch((e) => host.log(`вид вкладки сайта: ${e}`));
        }
      }));
      // Another window of this project wrote the bookmarks (t881): the strip here is updated to match.
      offs.push(b.onMarks((/** @type {any} */ v) => { if (!dead && takeMarks(v)) redrawMarks(); }));
      // The agent permissions were changed in another window of this project (t1953): the menu here will show the new ones.
      if (b.onPerms) offs.push(b.onPerms((/** @type {any} */ v) => { if (!dead && v && !v.error) takePerms(v); }));
      // "Shared login" (t1995) was switched in another window of this project: tabs here move to the new store.
      if (b.onShared) offs.push(b.onShared((/** @type {any} */ v) => { if (!dead && v && !v.error) takeShared(v); }));
      // The window font (window scale) changed: the narrow-view tag is recalculated so the page keeps its own width.
      offs.push(host.caps.settings.onChanged((/** @type {any} */ st) => {
        const z = Number(st && st.uiZoom) / 100;
        if (dead || !(z > 0) || z === zoom) return;
        zoom = z;
        for (const x of list) layout(x);
      }));
      host.onChange(() => {
        for (const x of list) { buttons(x); reveal(x); }
        if (list.some((x) => x.tab.pos !== x.savedPos)) persist();
        const on = list.find((x) => host.isActive(x.sid));
        if (on) shown = on.sid;
      });
      // A site opened a link in a new window: a new site tab; a background one (Ctrl+click) is not switched to.
      // The new tab inherits from the parent tab (t1975, decision of the main session 16.11):
      // - the parent is "only for me": the new one is too, so an address with a one-time key is not visible to the agent. The main process sends human by the guest's store,
      //   and the window adds its own parent mark; either one is enough;
      // - the parent was opened by the agent (byAgent): the new one is also "opened by the agent", so the agent can close it and clean up after itself. "For the agent" and "All sites" come from the parent,
      //   and no wider: the parent's site, not the site of the new address;
      // - the parent is a person's tab (even with "For the agent"): the new one is an ordinary person's tab, without marks.
      offs.push(b.onOpen((/** @type {{ url: string, activate: boolean, guest?: number, human?: boolean }} */ m) => {
        if (dead) return;
        const from = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === m.guest; } catch { return false; } });
        if (m.human === true || (from && from.human)) { open({ url: m.url, human: true, select: !!m.activate }); return; }
        if (from && from.agent && from.byAgent) {
          const s = open({ url: m.url, agent: true, site: from.site, any: from.any, byAgent: true, select: !!m.activate });
          buttons(s);
          return;
        }
        open({ url: m.url, select: !!m.activate });
      }));
      // An address from the terminal (t58, contract spikes\t58-links\browser-api.md) becomes a new site tab at the end of the strip, as in Orca.
      // Only whole http and https addresses: text without a scheme is not completed, as it is in the address bar, because an address from output arrives whole.
      // The function does not exist until the tab list has arrived: terminal.js then opens the address in the ordinary browser.
      w.KermachBrowserOpen = (/** @type {unknown} */ url, /** @type {{ select?: boolean }} */ o) => {
        let href = '';
        if (typeof url === 'string' && url.length <= 4096) {
          try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
        }
        if (!href) return { ok: false, error: I18n.t('browser.nuzhenAdresHttpIli', 'an http or https address is required, up to 4096 characters') };
        const s = open({ url: href, select: !o || o.select !== false });
        return { ok: true, sid: s.sid };
      };
      // kermach browser open (t1953): the new site tab is given to the agent at once: "For the agent" on the address's site, and any also gives "All sites"
      // (since t2036 cli.js always passes any = true: the agent's tab gets all permissions at once).
      // The main process checks the permissions (cli.js, perms.js) before the call. The tab opens in the background: the person's own tab stays in view.
      // The answer comes when the tag has a guest (the command needs the id to find the tab); if it does not come within 10 s, guest is 0.
      w.KermachBrowserAgentOpen = async (/** @type {unknown} */ url, /** @type {unknown} */ any) => {
        let href = '';
        if (typeof url === 'string' && url.length <= 4096) {
          try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
        }
        if (!href) return { ok: false, error: 'bad-url' }; // cli.js writes the text for the agent: it checks the address before the window does
        const s = open({ url: href, agent: true, site: siteOf(href), any: any === true, byAgent: true, select: false });
        buttons(s);
        busy(s, true); busy(s, false); // the agent's new tab blinks, as after a command (t1961)
        for (let i = 0; i < 100 && !dead; i++) {
          try { if (s.view) { const guest = s.view.getWebContentsId(); if (guest) return { ok: true, sid: s.sid, guest }; } } catch {}
          await new Promise((r) => setTimeout(r, 100));
        }
        return { ok: true, sid: s.sid, guest: 0 };
      };
      // Site tabs for the kermach browser command (t381): the main process takes them from here (plugins\browser\cli.js, tabsOf),
      // because only the window knows the strip order and which tab is in view. guest is the tag's guest id; 0 is an empty tab with no address.
      // The active one is the one shown now, otherwise the one shown last; if it was closed, the first tab with an address becomes active for the command.
      w.KermachBrowserTabs = () => {
        const live = list.some((x) => x.sid === shown) ? shown : '';
        return [...list].sort((x, y) => (Number(x.tab.pos) || 0) - (Number(y.tab.pos) || 0)).map((x) => {
          let guest = 0;
          try { if (x.view) guest = x.view.getWebContentsId(); } catch {}
          return { guest, url: x.url, title: x.untitled ? '' : x.title, active: x.sid === live, agent: x.agent, human: x.human, site: x.site, any: x.any, byAgent: x.agent && x.byAgent && !x.human };
        });
      };
      // kermach browser close (t1954): close a tab the agent opened. We check again here: the person could have taken the tab back
      // while the command was running. Closing is like the tab button (removeTab, then close from addTab: the tab leaves the list and the file).
      w.KermachBrowserAgentClose = (/** @type {number} */ guest) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return { ok: false, error: 'gone' };
        if (x.human || !x.agent || !x.byAgent) return { ok: false, error: 'not-agent' };
        const url = x.url;
        host.removeTab(x.sid);
        return { ok: true, url };
      };
      // The agent acts in a tab (t382): a line next to the address shows the user what the agent did, if the tab is in view.
      w.KermachBrowserAct = (/** @type {number} */ guest, /** @type {unknown} */ what) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return false;
        if (!x.acts) x.acts = [];
        x.acts.push({ at: Date.now(), text: String(what).slice(0, 200) });
        if (x.acts.length > 20) x.acts.splice(0, x.acts.length - 20);
        x.agentLine = true;
        showAgent(x);
        return true;
      };
      // The agent works in a tab (t1961): the tab icon blinks. The main process (cli.js, work) calls on=true before a command and on=false after it;
      // commands also run in parallel, so they are counted like reveals. When the last one ends, the icon stops after BUSY_MS with no new commands.
      // There is one one-shot timer: the blinking is a CSS animation (ui-kermach-project.css), with no redraws on a timer. A start without an end (the main process
      // broke off in the middle of a command) stops by itself after BUSY_MAX.
      w.KermachBrowserBusy = (/** @type {number} */ guest, /** @type {boolean} */ on) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return false;
        busy(x, on);
        return true;
      };
      // A screenshot for the command (t381): for the duration of the shot the tab is visible to Chromium but not to the person (reveal above).
      // Reveals are counted per guest (t387): with two screenshots of one tab at once, the last one removes the styles, not the first.
      w.KermachBrowserReveal = (/** @type {number} */ guest, /** @type {boolean} */ on) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x || !x.view) return false;
        const n = Math.max(0, (reveals.get(guest) || 0) + (on ? 1 : -1));
        if (n) reveals.set(guest, n); else reveals.delete(guest);
        return reveal(x);
      };
    }).catch((/** @type {any} */ e) => host.log(`вкладки сайта не получены: ${e}`));

    // Stop (t188): site tabs are closed in every sense (page, tag, place in the strip), and the "+ Browser" button and the address handler for
    // terminal links are gone, so terminal.js opens an address in the ordinary browser. The main process has already cleared the file and no longer accepts writes.
    return () => {
      dead = true;
      for (const off of offs.splice(0)) off();
      if (timer) { clearTimeout(timer); timer = 0; }
      if (w.KermachBrowserOpen) delete w.KermachBrowserOpen;
      if (w.KermachBrowserTabs) delete w.KermachBrowserTabs;
      if (w.KermachBrowserAgentOpen) delete w.KermachBrowserAgentOpen;
      if (w.KermachBrowserAgentClose) delete w.KermachBrowserAgentClose;
      if (w.KermachBrowserReveal) delete w.KermachBrowserReveal;
      if (w.KermachBrowserAct) delete w.KermachBrowserAct;
      if (w.KermachBrowserBusy) delete w.KermachBrowserBusy;
      host.removeButton('addBrowser');
      for (const s of list) if (s.busyTimer) { clearTimeout(s.busyTimer); s.busyTimer = 0; }
      for (const s of [...list]) host.removeTab(s.sid);
      list.length = 0;
    };
  };
})();
