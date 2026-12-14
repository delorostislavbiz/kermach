// @ts-check
// The page of the project window, screen 2 of the layout: a header with the project colour and icon, the project terminals on the left, tabs in the middle.
// Each tab is its own daemon terminal (by sid) and its own xterm (terminal.js). Hidden tabs are not closed:
// the terminal keeps receiving output, and switching a tab only changes which one is visible.
// The window icon for the taskbar and Alt-Tab is a tile in the project colour with its picture (icons.js). The page draws it: canvas can render SVG,
// and the main process cannot. The PNG goes to the main process, which sets it on the window.
// A site tab (the built-in "Browser" plugin, plugins\browser\window.js) lives in the same strip, in its own place among the terminals (t133):
// it has no xterm, and has page instead (what to do on select and close). It does not appear in the terminal list on the left.
(async function () {
  const w = /** @type {any} */ (window);
  const t = w.kermach;
  const { svg, tilePNG, projectArt, DEFAULT_COLOR } = w.Icons;
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  // Names come from the daemon and the user's file; they reach the markup only after dangerous characters are replaced.
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const colorOf = (/** @type {string} */ c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR);
  // Colours a tab gets by itself from its kind (main\tab-look.js KINDS, main\agents.js LOOK), and no colour: these have no frame (t1053).
  const STD_COLORS = new Set(['#2091F6', '#ECA855', '#8D91A5', '#20A98C', DEFAULT_COLOR.toUpperCase()]);

  $('min').onclick = () => t.win.minimize();
  $('max').onclick = () => t.win.maximize();
  $('close').onclick = () => t.win.close();
  // macOS (t233): the window buttons are native, on the left; the style .mac hides our own (index.html).
  document.documentElement.classList.toggle('mac', w.Keys.mac);

  /** The window header and icon, in the project colour and picture. @param {any} p */
  function paintProject(p) {
    const pColor = colorOf(p.color);
    $('pColor').style.background = pColor;
    $('pIcon').innerHTML = projectArt(p, pColor, 14);
    $('pName').textContent = p.name;
    // The side panel header (t655): a tile tinted with the project colour, the name, the path.
    $('sideTint').style.background = pColor;
    $('sideIcon').innerHTML = projectArt(p, pColor, 17);
    $('sideName').textContent = p.name;
    $('sidePath').textContent = $('sidePath').title = p.path || '';
    tilePNG(p.icon, p.color, 256, p.image).then((png) => t.project.setIcon(png));
  }
  const p = await t.project.info();
  if (!p) return;
  paintProject(p);
  // The colour or icon was changed in the "Projects" window.
  t.project.onChanged(async () => { const np = await t.project.info(); if (np) paintProject(np); });
  // The own svg icons changed in any window (t2117, renderer\icons.js): the project icon may have been one of them.
  window.addEventListener('kermach-icons', async () => { const np = await t.project.info(); if (np) paintProject(np); });

  /**
   * A tab: a daemon terminal and its xterm. alive means the terminal still runs; a finished one stays a tab while the window is open.
   * A tab from the file that could not be started again (no Claude conversation) is returned by the list with alive: false and a notice text.
   * state is the agent state from the daemon (t13): a code from STATES or ''.
   * failed means the terminal did not start (t349), and the text is the reason: the daemon refused create, no program, no folder. The exit of a started terminal does not set it.
   * page exists only on a site tab, which has no x. focus means the tab was chosen; close means the tab is being closed.
   * pos exists only on a site tab: its place in the strip, counting terminals (t133). Infinity means after all terminals (a tab from a file saved before t133).
   * @typedef {{ focus: () => void, close: () => void, look?: (f: { color: string, icon: string }) => void }} PageTab
   * runs is an agent started by hand in a terminal tab (t406): claude, codex, agent:<id> or ''. The kind stays shell, which is how the tab was started.
   * pics is a receiver of a page snapshot (t416), set by the main process.
   * @typedef {{ sid: string, kind: string, runs?: string, pics?: boolean, title: string, color: string, icon: string, alive: boolean, lost?: boolean, failed?: string, state: string, pane: HTMLElement, x: any, page?: PageTab, pos?: number, url?: string, claudeSessionId?: string, codexSessionId?: string, bypass?: boolean, warm?: boolean, warmLast?: { how: string, why: string, at: number }, stateAt?: string, warmSentAt?: number, busy?: boolean, ctxWin?: string, ctxRun?: string, card?: boolean }} Tab
   */
  /** @type {Map<string, Tab>} */
  const tabs = new Map();
  // The t2108 frame: hidden tabs for the "In background" group (filled by paintBg) and the drawing of the header, the line above the terminal and the right panel tabs.
  // Declared here because render() is called before the frame code below runs. @type {{ sid: string, title: string, state: string, kind: string }[]}
  let bgRows = [];
  let paintFrame = () => {};
  /** Collapsed groups of the list on the left (t2108): one setting for all windows. @type {Record<string, boolean>} */
  const grpOff = (() => { try { const v = JSON.parse(localStorage.getItem('kermach.grpOff') || 'null'); if (v && typeof v === 'object') return v; } catch {} return {}; })();
  /** A Codex tab is purple (screen review, 21.11): the orange colour of the Codex kind matched the "waiting for an answer" colour. A tab's own colour is left alone. @param {{ kind: string, runs?: string, color: string }} x */
  /** The new frame is visible: the Kermach and Termius Dark themes (ui-kermach-project.css). */
  const frameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');
  const tabColor = (x) => ((x.kind === 'codex' || x.runs === 'codex') && x.color.toUpperCase() === '#ECA855' ? '#9B7BEA' : x.color);
  /** Output that arrived before its tab: the screen snapshot comes as a term:data event before the reply to create and attach. @type {Map<string, string[]>} */
  const pending = new Map();
  let active = '';
  // The tab marked "Main" (t1485): its id is held by the "Roadmap" plugin (the orch record), and the window draws the icon and sets the mark from the tab menu.
  let mainSid = '';
  /** Companion sessions (t1486): tab id -> topic; a ◇ icon after the name. @type {Map<string, string>} */
  let comps = new Map();
  /** Companions whose lines wait for the main session (t1514): the ◇ gets a "nobody to tell" mark. @type {Set<string>} */
  let compHeld = new Set();
  // The tab the window last told the daemon "opened" about (t1470).
  let seenSid = '';
  /** An open agent tab tells the daemon "looked" (t1470). If the window is minimised or unfocused, it did not look. */
  function markSeen() {
    const x = tabs.get(active);
    if (x && !x.page && document.hasFocus()) t.term.seen(active);
  }
  window.addEventListener('focus', () => markSeen());
  /**
   * The layout of the window middle (t397, layout.js). null means "Single", as before t397: one tab, active, is visible.
   * Otherwise kind is the layout kind, fr are the shares, parts is the tab sid in each part ('' means the part is empty and shows the tab list),
   * focus is the index of the focused part, and the active tab is in it. A pane with .on is visible in a part, and .focus is in focus.
   * @type {{ kind: string, fr: number[], parts: string[], focus: number } | null}
   */
  let lay = null;
  /** The layout from the file when the window opens: tab keys per part wait until the tabs arrive (restoreStep). null means nothing to wait for. @type {any[] | null} */
  let restoring = null;
  /** Until when restoreStep places arriving tabs by their keys (t398); after that the keys are only stored. */
  let restoreUntil = Infinity;
  /** The kind and shares the dividers were built for: a redraw does not recreate them, otherwise it would break a drag. */
  let gripsFor = '';
  let gripsKind = '';
  const L = w.Layout;
  /** The last chosen receiving agent tab: the snapshot and the chosen element from a site tab go there (t38, t39). */
  let lastAgent = '';
  /** A snapshot receiver: a tab of an agent that understands an image by path (Claude, Codex, Grok), either opened from the menu or a terminal where it
   * was started by hand (runs, t406). The pics flag is set by the main process from the catalogue (terminals.js pick, t416). @param {Tab} x */
  const isAgent = (x) => !!x.pics;
  /** While a terminal is being created, the list refresh is postponed: otherwise the new tab would connect a second time and the snapshot would be written twice. */
  let creating = 0;
  /** The tab to show once it arrives in the list (term:show, t253). */
  let wantShow = '';
  /** Hidden tabs (d307) until the daemon list brings them as hidden: a list sent before "hide" will not put them back in the strip. @type {Set<string>} */
  const hiding = new Set();
  let dirty = false;
  /** The first terminal list is received and parsed: from now an empty window shows the choice buttons (t360). */
  let listed = false;
  let firstLogged = false;
  /** Terminals that are closing or already closed from this window: the list does not bring them back, and their output is not collected. @type {Set<string>} */
  const closing = new Set();
  /** Plugins that watch the terminal list: called after every redraw. @type {{ id: string, cb: () => void }[]} */
  const watchers = [];
  /** Plugins whose onTerminals error is already in the journal: there are many redraws, and the line about the same error is written once. @type {Set<string>} */
  const watchFailed = new Set();

  // The five agent states are a table in states.js (shared with the "Projects" window). An empty state means no label: that is the case for a plain terminal and for Claude before its first question.
  const { STATES } = /** @type {any} */ (window).States;
  /**
   * What to show on a tab. If the terminal finished and the daemon has not sent a state yet (or will not: the link is lost), it is "exited".
   * If it did not start, it is "failed to start", not "exited": an error must not look like success (t349).
   * @param {Tab} x @returns {string} a code from STATES or ''
   */
  const stateOf = (x) => (x.failed ? 'failed' : x.lost ? 'lost' : x.connecting ? '' : !x.alive ? (x.state === 'error' ? 'error' : 'exited') : STATES[x.state] ? x.state : '');
  const glyph = (/** @type {string} */ st) => `<svg class="sg" width="12" height="12" viewBox="0 0 12 12">${STATES[st].g}</svg>`;
  // The reason a warm-up was skipped (t2046), by the code from the daemon (warmLast.why, set by mayWarm in daemon/next/core/warm.ts).
  /** @type {Record<string, [string, string]>} */
  const WARM_WHY = {
    draft: ['page.warmWhyDraft', 'в поле ввода набран текст'],
    history: ['page.warmWhyHistory', 'в поле ввода прошлая команда (стрелка вверх)'],
    search: ['page.warmWhySearch', 'открыт поиск по истории (Ctrl+R)'],
    menu: ['page.warmWhyMenu', 'открыт выбор, вопрос или окно команды Claude'],
    none: ['page.warmWhyNone', 'программа не видит поле ввода Claude: Claude закрыт, или его новая версия рисует поле по-другому'],
    tasks: ['page.warmWhyTasks', 'на экране идут фоновые задачи'],
    limit: ['page.warmWhyLimit', 'на экране строка о лимите подписки'],
    answer: ['page.warmWhyAnswer', 'Claude всё ещё отвечает'],
    ask: ['page.warmWhyAsk', 'Claude ждёт ответа на вопрос'],
    over: ['page.warmWhyOver', 'долго не было работы, и прогрев остановился до вашего следующего сообщения'],
  };
  /**
   * The cache warm-up sign (t1795) with the outcome of the last warm-up (t2046). If it was sent or there is no outcome yet, the usual sign; if skipped, a grey sign with "!"
   * and the reason in the tooltip: the person sees that the cache is cooling down.
   * @param {Tab} x
   */
  const warmMark = (x) => {
    const last = x.warmLast;
    if (last && last.how === 'skip') {
      const w = WARM_WHY[last.why];
      const why = w ? I18n.t(w[0], w[1]) : last.why;
      const tip = `${I18n.t('page.warmSkipHint', 'Прогрев кеша пропущен, кеш разговора может остыть. Причина')}: ${why}`;
      return `<span class="warm skip" data-why="${esc(last.why)}" title="${esc(tip)}" style="margin-left:4px;color:#8E8E8E">♨<span style="color:#E0A040;font-weight:700;font-size:10px;margin-left:1px">!</span></span>`;
    }
    let tip = I18n.t('page.warmOnHint', 'Прогрев кеша включён: вкладка не засыпает, кеш разговора не остывает');
    if (last && last.how === 'sent' && last.at) {
      const d = new Date(last.at);
      tip += `. ${I18n.t('page.warmSentAt', 'Последний прогрев ушёл в')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return `<span class="warm" data-why="" title="${esc(tip)}" style="margin-left:4px;color:#E07A3C">♨</span>`;
  };

  // How much longer the Claude conversation cache of an open tab lives (t2131), shown in the bottom line.
  // The source is the same as for the warm-up (humanAt in daemon/next/core/update.ts, mayWarm in daemon/next/core/warm.ts): the daemon sends stateAt, when the last turn ended (Claude answered or asked),
  // and warmLast, when the warm-up went. The cache lives CACHE_TTL after the last request, and each request extends it (Anthropic docs:
  // code.claude.com/docs/en/prompt-caching, "Cache lifetime"). The program does not know the term exactly: an hour on a subscription within the limit,
  // five minutes beyond the limit and on an API key. So the label has "≈", and an hour is counted, as for the warm-up (WARM_MIN 50 < 60).
  const CACHE_TTL = 3600000;
  const CACHE_WARN = 5 * 60000;
  /**
   * When the last request to Claude was made on the tab, in ms; 0 means no data (not Claude, no turn yet, tab closed).
   * If a turn is in progress, requests are going on now.
   * @param {Tab} x @param {number} now
   */
  const cacheBase = (x, now) => {
    if (!x || x.page || !x.alive || !(x.kind === 'claude' || x.runs === 'claude')) return 0;
    if (x.state === 'working') return now;
    if (x.state !== 'done' && x.state !== 'waiting') return 0;
    const at = Date.parse(x.stateAt || '') || 0;
    return at ? Math.max(at, x.warmSentAt || 0) : 0;
  };
  /** The "cache ≈ N min" label in the bottom line for the open tab. It changes the DOM only when the text or look differs. */
  function paintCache() {
    const bottom = $('bottom');
    let el = $('cacheLeft');
    if (!el) { el = document.createElement('div'); el.id = 'cacheLeft'; el.hidden = true; bottom.prepend(el); }
    const now = Date.now();
    const x = tabs.get(active);
    const base = x ? cacheBase(x, now) : 0;
    let text = '', kind = '', tip = '';
    if (base) {
      const left = base + CACHE_TTL - now;
      if (left > 0) {
        text = I18n.t('page.cacheLeft', 'кэш ≈ {n} мин').replace('{n}', String(Math.ceil(left / 60000)));
        kind = left < CACHE_WARN ? 'warn' : 'live';
        tip = I18n.t('page.cacheLiveHint', 'Пока кэш жив, следующее сообщение агенту дешевле и меньше тратит лимит. Срок примерный: обычно час после последнего ответа, сверх лимита подписки — 5 минут. Прогрев продлевает кэш.');
      } else {
        text = I18n.t('page.cacheGone', 'кэш сброшен');
        kind = 'gone';
        tip = I18n.t('page.cacheGoneHint', 'Кэш, скорее всего, сброшен: следующее сообщение агенту оплачивается заново за весь разговор и тратит больше лимита.');
      }
    }
    if (el.textContent === text && el.dataset.kind === kind && el.title === tip) return;
    el.textContent = text;
    el.dataset.kind = kind;
    el.title = tip;
    el.style.color = kind === 'warn' ? '#E0A040' : '';
    el.hidden = !text;
    bottom.hidden = ![...bottom.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
  }
  window.setInterval(paintCache, 15000);

  const fontOk = await loadTerminalFont();

  // The project layout from the file (t397) is loaded before the first tabs: they take their parts at once (restoreStep) instead of flashing across the whole window.
  const saved = t.layout ? await t.layout.get().catch(() => null) : null;
  if (saved && saved.kind !== 'one' && L.COUNT[saved.kind]) {
    const n = L.COUNT[saved.kind];
    lay = { kind: saved.kind, fr: L.cleanFr(saved.kind, saved.fr), parts: new Array(n).fill(''), focus: Math.min(saved.focus || 0, n - 1) };
    restoring = Array.from({ length: n }, (_, j) => (saved.parts && saved.parts[j]) || null);
  }


  // Settings (t181): the terminal font from settings.json is divided by the window zoom, otherwise at 125 % the window would also enlarge the terminal letters.
  // A new value goes to all tabs at once, and setFont recalculates rows and columns (fit -> resize to the daemon).
  const SD = w.Dialogs;
  let setg = { uiZoom: 100, termFont: 17 };
  const fontPx = () => setg.termFont / (setg.uiZoom / 100);
  SD.onSettings((/** @type {any} */ s) => { setg = s; for (const tab of tabs.values()) if (tab.x) tab.x.setFont(fontPx()); });
  SD.zoomKeys(t, () => !!(document.activeElement && document.activeElement.closest('.pane:not(.page)')));
  // The "Settings" row at the bottom of the left panel (t660) opens the same dialog as the button in the "Projects" window.
  $('sideSet').onclick = () => SD.settings(t);
  // The "+ Claude", "+ Codex", "+ Shell" buttons in the panel (t677) click the same item of the "+" menu, like the buttons of an empty window.
  for (const b of /** @type {HTMLElement[]} */ ([...$('sideAdds').children])) b.onclick = () => $(b.dataset.for || '').click();
  // Hide and show the left panel (t678). It is visible only in the Kermach and Termius Dark themes (the side-off class is in ui-kermach-project.css);
  // it is remembered per project in the window localStorage, like the right panel width.
  const SIDE_KEY = `kermach.sideOff:${p.path}`;
  const sideOff = (/** @type {boolean} */ off) => {
    document.documentElement.classList.toggle('side-off', off);
    if (off) localStorage.setItem(SIDE_KEY, '1'); else localStorage.removeItem(SIDE_KEY);
  };
  document.documentElement.classList.toggle('side-off', localStorage.getItem(SIDE_KEY) === '1');
  $('sideHide').onclick = () => sideOff(true);
  $('sideShow').onclick = () => sideOff(false);

  // The "Projects" section in the left panel (t2073): all projects; a click brings the project window forward or opens it, with no Alt+Tab and no "Projects" window.
  // The dot uses the same colours and icons as the "Projects" window (states.js). On the right is the number of project tabs, and a dash if there is no window (t2084).
  // The data comes from main.js rail: the project list in memory and the daemon list; the disk is not read for an update.
  // Settings (t2084, layout "Projects on the left, variant A"): the section is at the bottom of the column, under the plugin rows; the "..." menu holds show, height, order;
  // a handle above the heading drags the border up and down. The settings are shared by all windows in localStorage, where before there was only "collapsed" (kermach.railOff).
  // Ctrl+1...Ctrl+9 (Cmd on Mac) pick visible rows 1...9 in the section order; rows show no numbers (the owner's word, 19.11).
  if (t.rail) {
    const RAIL_KEY = 'kermach.rail';
    const OLD_KEY = 'kermach.railOff';
    /** height: half is by project count, at most half; full is the whole height; cap is collapsed to the heading; px is manual (dragging).
     *  back is what to return to when a collapsed section is expanded by a click on the heading.
     *  @type {{ show: string, height: string, px: number, order: string, back: string }} */
    let cfg = { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' };
    const loadCfg = () => {
      /** @type {any} */
      let v = null;
      try { v = JSON.parse(localStorage.getItem(RAIL_KEY) || 'null'); } catch { v = null; }
      if (!v || typeof v !== 'object') v = {};
      cfg = {
        show: ['all', 'pinned', 'open'].includes(v.show) ? v.show : 'all',
        height: ['half', 'full', 'cap', 'px'].includes(v.height) ? v.height : localStorage.getItem(OLD_KEY) === '1' ? 'cap' : 'half',
        px: Number.isFinite(v.px) && v.px > 0 ? Math.round(v.px) : 0,
        order: ['wait', 'list'].includes(v.order) ? v.order : 'wait',
        back: ['half', 'full', 'px'].includes(v.back) ? v.back : 'half',
      };
      if (cfg.height === 'px' && !cfg.px) cfg.height = 'half';
      if (cfg.back === 'px' && !cfg.px) cfg.back = 'half';
    };
    const saveCfg = () => { localStorage.setItem(RAIL_KEY, JSON.stringify(cfg)); localStorage.removeItem(OLD_KEY); };
    const box = document.createElement('div');
    box.id = 'sideProj';
    box.innerHTML = '<div class="grip" id="sideProjGrip"><i></i></div>'
      + '<div class="cap" id="sideProjCap" role="button"><span class="ch">▾</span><span class="tx"></span><span class="w"></span><span class="more" id="sideProjMore" role="button">⋯</span></div>'
      + '<div id="sideProjList"></div>';
    $('side').insertBefore(box, $('sideSet'));
    const cap = /** @type {HTMLElement} */ (box.querySelector('.tx'));
    const waitCap = /** @type {HTMLElement} */ (box.querySelector('.w'));
    const grip = $('sideProjGrip');
    const more = $('sideProjMore');
    const list = $('sideProjList');
    const applyCfg = () => {
      for (const h of ['half', 'full', 'cap', 'px']) box.classList.toggle(`h-${h}`, cfg.height === h);
      box.classList.toggle('off', cfg.height === 'cap');
      box.style.height = cfg.height === 'px' ? `${cfg.px}px` : '';
    };
    const setHeight = (/** @type {string} */ h) => {
      if (h === 'cap' && cfg.height !== 'cap') cfg.back = cfg.height;
      cfg.height = h;
      saveCfg();
      applyCfg();
    };
    $('sideProjCap').onclick = () => setHeight(cfg.height === 'cap' ? cfg.back : 'cap');
    /** @type {{ id: string, name: string, color: string, icon: string, image?: string, openedAt: string, open: boolean, waiting: number, working: number, tabs?: number, pinned?: boolean, place?: number }[]} */
    let all = [];
    /** Visible rows in the section order; Ctrl+1...9 uses them too. @type {typeof all} */
    let rows = [];
    let me = '';
    const dot = (/** @type {string} */ code) => `<svg width="12" height="12" viewBox="0 0 12 12">${w.States.STATES[code].g}</svg>`;
    const pick = () => {
      // "Pinned only" and "Only with an open window" do not hide the current project or a project where an agent waits for an answer: otherwise the question would be missed.
      const keep = (/** @type {(typeof all)[number]} */ r) => r.id === me || r.waiting > 0
        || (cfg.show === 'pinned' ? !!r.pinned : cfg.show === 'open' ? r.open : true);
      // "As in the Projects window": pinned ones on top, then by place in the project list.
      const byPlace = (/** @type {(typeof all)[number]} */ a, /** @type {(typeof all)[number]} */ b) =>
        (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.place || 0) - (b.place || 0);
      const byWait = (/** @type {(typeof all)[number]} */ a, /** @type {(typeof all)[number]} */ b) =>
        (b.waiting ? 1 : 0) - (a.waiting ? 1 : 0) || (b.openedAt || '').localeCompare(a.openedAt || '');
      rows = all.filter(keep).sort(cfg.order === 'list' ? byPlace : byWait);
    };
    const paintRail = () => {
      pick();
      cap.textContent = `${I18n.t('page.railProjects', 'Проекты')} · ${rows.length}`;
      const nw = all.filter((r) => r.waiting > 0).length;
      waitCap.textContent = nw ? I18n.t('page.railWaitN', '{n} ждут', { n: nw }) : '';
      more.title = I18n.t('page.railSettings', 'Настройки раздела');
      grip.title = I18n.t('page.railGrip', 'Потяните, чтобы изменить высоту раздела');
      list.innerHTML = rows.map((r, i) => {
        const c = colorOf(r.color);
        const code = r.waiting ? 'waiting' : r.working ? 'working' : '';
        const what = code === 'waiting' ? I18n.t('page.railWaiting', 'агент ждёт ответа') : code === 'working' ? I18n.t('page.railWorking', 'агент работает') : I18n.t('page.railQuiet', 'тихо');
        const key = i < 9 ? `${w.Keys.mac ? '⌘' : 'Ctrl+'}${i + 1}` : '';
        const has = r.open || r.id === me;
        const tip = has ? I18n.t('page.railTabs', 'вкладок: {n}', { n: r.tabs || 0 }) : I18n.t('page.railNoWindow', 'окно не открыто');
        return `<div class="prow${r.id === me ? ' on' : ''}${r.open ? ' open' : ''}" data-id="${esc(r.id)}" data-st="${code || 'quiet'}" title="${esc(`${r.name} — ${what}, ${tip}${key ? ` (${key})` : ''}`)}">`
          + `<span class="tile" style="--pc:${c}"><i></i>${projectArt(r, c, 13)}</span><span class="n">${esc(r.name)}</span>`
          + `<span class="d">${code ? dot(code) : ''}</span><span class="k">${has ? String(r.tabs || 0) : '–'}</span></div>`;
      }).join('');
    };
    loadCfg();
    applyCfg();
    // The "..." menu: three groups, with one item checked in each. With a manual height (dragging), no "Height" item is checked.
    more.onclick = async (ev) => {
      ev.stopPropagation();
      const r = more.getBoundingClientRect();
      const it = (/** @type {string} */ id, /** @type {string} */ label, /** @type {boolean} */ on) => (on ? { id, label, icon: 'check' } : { id, label });
      const head = (/** @type {string} */ id, /** @type {string} */ label) => ({ id, label, disabled: true });
      const v = await SD.menu(r.left, r.bottom, [
        head('h-show', I18n.t('page.railMenuShow', 'Показать')),
        it('show:all', I18n.t('page.railShowAll', 'Все проекты'), cfg.show === 'all'),
        it('show:pinned', I18n.t('page.railShowPinned', 'Только закреплённые'), cfg.show === 'pinned'),
        it('show:open', I18n.t('page.railShowOpen', 'Только с открытым окном'), cfg.show === 'open'),
        '-',
        head('h-height', I18n.t('page.railMenuHeight', 'Высота')),
        it('height:half', I18n.t('page.railHeightHalf', 'По числу проектов, не больше половины'), cfg.height === 'half'),
        it('height:full', I18n.t('page.railHeightFull', 'На всю высоту (вкладки — свернуть)'), cfg.height === 'full'),
        it('height:cap', I18n.t('page.railHeightCap', 'Свернуть до заголовка'), cfg.height === 'cap'),
        '-',
        head('h-order', I18n.t('page.railMenuOrder', 'Порядок')),
        it('order:wait', I18n.t('page.railOrderWait', 'Ждут ответа сверху, потом недавние'), cfg.order === 'wait'),
        it('order:list', I18n.t('page.railOrderList', 'Как в окне «Проекты»'), cfg.order === 'list'),
      ]);
      if (v) {
        const [k, val] = v.split(':');
        if (k === 'height') setHeight(val);
        else if (k === 'show') { cfg.show = val; saveCfg(); paintRail(); }
        else if (k === 'order') { cfg.order = val; saveCfg(); paintRail(); }
      }
      refocus();
    };
    // The handle above the heading: up makes the section taller, down makes it lower. The tab list on top is at least 72 px (t2082), and the section is at least the heading height.
    grip.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const y0 = ev.clientY;
      const h0 = box.getBoundingClientRect().height;
      const room = Math.max(0, $('list').getBoundingClientRect().height - 72);
      const min = grip.offsetHeight + $('sideProjCap').offsetHeight + 4;
      const max = Math.max(min, h0 + room);
      box.classList.add('drag');
      const move = (/** @type {MouseEvent} */ e) => {
        cfg.px = Math.round(Math.max(min, Math.min(max, h0 + (y0 - e.clientY))));
        if (cfg.height !== 'px') cfg.height = 'px';
        applyCfg();
      };
      const up = () => {
        window.removeEventListener('mousemove', move, true);
        window.removeEventListener('mouseup', up, true);
        box.classList.remove('drag');
        if (cfg.height === 'px') saveCfg();
      };
      window.addEventListener('mousemove', move, true);
      window.addEventListener('mouseup', up, true);
    });
    // The settings were changed in another window, and a storage event arrives here.
    window.addEventListener('storage', (e) => { if (e.key === RAIL_KEY) { loadCfg(); applyCfg(); paintRail(); } });
    let asked = 0;
    const loadRail = async () => {
      const my = ++asked;
      const r = await t.rail.list().catch(() => null);
      if (my !== asked || !r || !Array.isArray(r.projects)) return;
      me = r.current || p.id;
      all = r.projects;
      paintRail();
    };
    list.onclick = (ev) => {
      const row = /** @type {HTMLElement | null} */ (ev.target instanceof HTMLElement ? ev.target.closest('.prow') : null);
      if (row && row.dataset.id && row.dataset.id !== me) t.rail.open(row.dataset.id);
    };
    // Ctrl+1...9 works anywhere in the window, in the terminal too: it is caught before xterm (capture phase) and the key does not reach the program. While a dialog is open, the key belongs to it.
    window.addEventListener('keydown', (ev) => {
      const n = w.Keys.project(ev, w.Keys.mac);
      if (!n || document.querySelector('.dlg-back, .dlg-menu-back')) return;
      ev.preventDefault();
      ev.stopPropagation();
      const r = rows[n - 1];
      if (!ev.repeat && r && r.id !== me) t.rail.open(r.id);
    }, true);
    t.rail.onChanged(loadRail);
    if (t.win.onFocus) t.win.onFocus(loadRail);
    I18n.onChange(paintRail);
    window.addEventListener('kermach-icons', paintRail);
    loadRail();
  }

  /** A new tab with its own xterm; a repeated call for the same sid does not create another tab. @param {any} s @returns {Tab} */
  function addTab(s) {
    const had = tabs.get(s.sid);
    if (had) return had;
    const pane = document.createElement('div');
    pane.className = 'pane';
    pane.dataset.sid = s.sid;
    $('panes').appendChild(pane);
    const sid = s.sid;
    const x = createTerminal(pane, {
      write: (/** @type {string} */ d) => t.term.write(sid, d),
      resize: (/** @type {number} */ c, /** @type {number} */ r) => t.term.resize(sid, c, r),
      clipRead: () => t.clipRead(),
      clipWrite: (/** @type {string} */ text) => t.clipWrite(text),
      copySelect: () => /** @type {any} */ (setg).copySelect !== false,
      log: (/** @type {string} */ m) => t.log(m),
      // Ctrl+Shift+R (t1230): the screen is cleared and comes back as a daemon snapshot, as after a lost link (relink below).
      reattach: async () => {
        const tab = tabs.get(sid);
        if (!tab || !tab.alive || tab.connecting) return;
        x.term.reset();
        try {
          const a = await t.term.attach(sid, x.term.cols, x.term.rows);
          if (a && a.error) { tab.alive = false; x.notice(a.error); }
        } catch (e) { x.notice(String(/** @type {any} */ (e).message || e)); }
      },
      tabKey: (/** @type {string} */ kind, /** @type {boolean} */ shift) => (kind === 'close' ? tabCommand('close', tabs.get(sid)) : kind === 'recent' ? walkRecent(shift ? -1 : 1) : stepTab(kind === 'next' ? 1 : -1)),
    }, fontPx());
    /** @type {Tab} */
    const tab = { sid, kind: s.kind, runs: String(s.runs || ''), pics: !!s.pics, title: s.title, color: colorOf(s.color), icon: s.icon, alive: true, state: String(s.state || ''), pane, x, claudeSessionId: s.claudeSessionId, codexSessionId: s.codexSessionId, bypass: !!s.bypass, warm: !!s.warm, warmLast: s.warmLast, stateAt: String(s.stateAt || ''), warmSentAt: s.warmLast && s.warmLast.how === 'sent' ? Number(s.warmLast.at) || 0 : 0, ctxWin: String(s.ctxWin || ''), ctxRun: String(s.ctxRun || ''), card: !!s.card };
    tabs.set(sid, tab);
    const early = pending.get(sid);
    if (early) { for (const d of early) x.write(d); pending.delete(sid); }
    if (!firstLogged) {
      firstLogged = true;
      t.log(`шрифт из папки: ${fontOk ? 'да' : 'НЕТ'}; отрисовка: ${x.renderer}; unicode ${x.term.unicode.activeVersion}; размер ${x.term.cols}×${x.term.rows}`);
    }
    return tab;
  }

  /** An error when there are no tabs yet (no claude.exe, the daemon did not start): otherwise the window would stay empty. @param {string} msg */
  function errorTab(msg) {
    const tab = addTab({ sid: `-${Date.now()}`, kind: 'shell', title: I18n.t('page.oshibka', 'Ошибка'), color: '#F24E50', icon: 'terminal' });
    tab.alive = false;
    tab.failed = msg;
    tab.x.term.write(`\x1b[31m${msg.replace(/\n/g, '\r\n')}\x1b[0m\r\n`);
    show(tab.sid);
  }

  /**
   * A site tab: its own place in the strip, with no xterm. A repeated call for the same sid does not create another tab.
   * pos is the place from the plugin file; if not set, it is a new tab and goes to the end of the strip.
   * @param {{ sid: string, kind: string, title: string, icon: string, color: string, pos?: number } & PageTab} o
   */
  function addPageTab(o) {
    const had = tabs.get(o.sid);
    if (had) return had;
    const pane = document.createElement('div');
    pane.className = 'pane page';
    pane.dataset.sid = o.sid;
    $('panes').appendChild(pane);
    /** @type {Tab} */
    const pos = typeof o.pos === 'number' && (o.pos === Infinity || Number.isInteger(o.pos)) && o.pos >= 0 ? o.pos : ordered().length;
    const tab = { sid: o.sid, kind: o.kind, title: o.title, color: colorOf(o.color), icon: o.icon, alive: true, state: '', pane, x: null, page: { focus: o.focus, close: o.close, look: o.look }, pos };
    tabs.set(o.sid, tab);
    render();
    return tab;
  }

  /**
   * Where the snapshot and the chosen element from a page go (t38, t39): the chosen tab, if it is a live receiving agent (isAgent: Claude, Codex, Grok);
   * otherwise the last chosen agent tab; otherwise the most recent of the agents, then the first in the strip. A plain terminal is not a receiver
   * until such an agent, started by hand, is recognised in it (t406).
   * @returns {string} the agent tab sid, or '' if there are no agents
   */
  function agentTarget() {
    const agent = (/** @type {string} */ sid) => { const x = tabs.get(sid); return !!x && !!x.x && x.alive && isAgent(x); };
    if (agent(active)) return active;
    if (agent(lastAgent)) return lastAgent;
    for (const sid of [...recent].reverse()) if (agent(sid)) return sid;
    const first = ordered().find((x) => agent(x.sid));
    return first ? first.sid : '';
  }

  /** The agent input line on screen (t1474): ">" for Claude Code, "❯" and "›" for Codex, at the start of a row or inside the input box frame. */
  const READY_RE = /^\s*[│┃|]?\s*[>❯›](\s|$)/;
  /** The folder trust question at startup: a paste would answer it, so we wait until the person answers it. */
  const TRUST_RE = /trust (this|the) folder|do you trust|доверя/i;
  /**
   * The agent in a new tab is ready to accept a paste (t1474): the tab is alive, it is an agent (pics), an input line is on screen, and the screen has not changed for 1.5 s.
   * If not reached within ms, false. The screen comes from the window xterm (KermachTermBuffer), with no extra requests to the daemon.
   * @param {string} sid @param {number} [ms]
   */
  async function agentReady(sid, ms = 120000) {
    let last = '', same = 0;
    for (const end = Date.now() + ms; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 500));
      const x = tabs.get(sid);
      if (!x || closing.has(sid) || (x.x && !x.alive)) return false;
      if (!x.x || !isAgent(x)) continue;
      const b = /** @type {any} */ (await w.KermachTermBuffer(sid));
      if (!b || !b.ok) continue;
      const text = b.lines.map((/** @type {any} */ l) => l.text).join('\n');
      if (text === last) same++; else { same = 0; last = text; }
      if (same >= 3 && !TRUST_RE.test(text) && b.lines.some((/** @type {any} */ l) => READY_RE.test(l.text))) return true;
    }
    return false;
  }

  /**
   * Tabs in strip order (t133): terminals in the order they were opened, site tabs each at its own pos.
   * The place is an index in the strip, not a neighbour: a terminal started again when the window opens gets a new sid but stands in the same place.
   * If there are fewer terminals than the place (they have not arrived yet when the window opens), the tab goes to the end, and when they arrive, to its place.
   */
  const ordered = () => {
    const l = [...tabs.values()];
    const out = l.filter((x) => !x.page);
    const pages = l.filter((x) => x.page).sort((a, b) => /** @type {number} */ (a.pos) - /** @type {number} */ (b.pos) || 0);
    for (const x of pages) out.splice(Math.min(/** @type {number} */ (x.pos), out.length), 0, x);
    return out;
  };

  /**
   * The size for the daemon comes from an already open tab: all terminals occupy the same place. If there are no terminal tabs (the window just opened,
   * all were closed), the #panes area is measured with the same xterm and the "Terminal font" font (t277); if the area is still 0x0, 80x24, and fitting will correct it.
   */
  function size() {
    // In a layout (t397) a new tab goes into the focused part, and that part is measured.
    if (lay) {
      const box = document.createElement('div');
      box.className = 'lmeasure';
      L.put(box, L.rects(lay.kind, lay.fr)[lay.focus], 0);
      $('panes').appendChild(box);
      try { const m = measureTerminal(box, fontPx()); if (m) return m; } finally { box.remove(); }
    }
    for (const tab of tabs.values()) if (tab.x) return { cols: tab.x.term.cols, rows: tab.x.term.rows };
    return measureTerminal($('panes'), fontPx()) || { cols: 80, rows: 24 };
  }

  /** Tabs in the order of opening, the last one being the one open now. Ctrl+Tab uses it. @type {string[]} */
  let recent = [];
  /**
   * Ctrl+Tab while Ctrl is held works as in Orca (RecentTabSwitcher): each Tab press opens the next tab by recency,
   * with Shift the previous one, in a loop. Releasing Ctrl accepts the choice. Esc or leaving the window returns to where it began.
   * One short press goes to the previous tab, a second goes back. There is no list over the window as in Orca: the choice is visible on the tab.
   * @type {{ list: string[], i: number, from: string } | null}
   */
  let walk = null;

  /** The part where focus was before the current one (t398): the agent goes there after a page snapshot. -1 means there was none. */
  let prevFocus = -1;
  /** The layout focus moves to part j; the previous one is remembered. @param {number} j */
  const setFocus = (j) => { if (lay && j !== lay.focus) { prevFocus = lay.focus; lay.focus = j; } };

  /**
   * @param {string} sid @param {boolean} [walking] the tab is opened by Ctrl+Tab while Ctrl is held: the recency order does not change
   * @param {boolean} [beside] a site tab calls the agent (snapshot, "Pick element"): the focused page stays in view (t398)
   */
  function show(sid, walking, beside) {
    const tab = tabs.get(sid);
    if (!tab) return;
    const S = KermachSwitch;
    if (tab.x && sid !== active) { S.setLog(t.log); S.begin(); }
    if (!walking) { walk = null; paintWalk(); recent = [...recent.filter((x) => x !== sid), sid]; }
    active = sid;
    if (isAgent(tab)) lastAgent = sid;
    S.step('показ панели', () => {
      if (lay) place(sid, beside);
      else for (const x of tabs.values()) x.pane.classList.toggle('on', x.sid === sid);
    });
    if (tab.x) { const x = tab.x; S.step('подгонка', () => x.fit()); S.step('фокус', () => x.focus()); } else if (tab.page) tab.page.focus();
    S.step('полоса вкладок', render);
  }

  /**
   * Put a tab into the layout (t397): if it is already visible in a part, focus goes there; otherwise it goes into the focused part in place of the previous one.
   * With beside and a site page in the focused part (t398), it goes into a neighbouring part: where focus was before the page, otherwise the first one that is not a page.
   * @param {string} sid @param {boolean} [beside]
   */
  function place(sid, beside) {
    if (!lay) return;
    const l = lay;
    let j = l.parts.indexOf(sid);
    if (j < 0) {
      j = l.focus;
      const pg = (/** @type {number} */ k) => { const x = tabs.get(l.parts[k]); return !!(x && x.page); };
      if (beside && l.parts.length > 1 && pg(j)) {
        const other = l.parts.map((_, k) => k).filter((k) => k !== j);
        j = (prevFocus >= 0 && prevFocus !== j && prevFocus < l.parts.length && !pg(prevFocus)) ? prevFocus
          : (other.find((k) => !pg(k)) ?? (prevFocus >= 0 && prevFocus !== j && prevFocus < l.parts.length ? prevFocus : other[0]));
      }
      l.parts[j] = sid;
    }
    setFocus(j);
    if (restoring) restoring[j] = null;
    paint();
    saveLayout();
  }

  /** Whether a tab is visible in another part, not the focused one: Ctrl+Tab and Ctrl+PgUp/PgDn skip it (t397). @param {string} sid */
  const inOther = (sid) => !!lay && lay.parts.includes(sid) && lay.parts.indexOf(sid) !== lay.focus;

  /**
   * Panes by layout part (t397): visible ones get the place of the part, the others have no inline sizes, as in "Single"; empty parts get the tab list.
   * In "Single" it does nothing until the layout was changed: the window is exactly as before t397.
   */
  // The terminal padding inside a part is like the inset of .pane: 16 in old themes, its own in the new look (--pane-pad, ui-kermach-project.css).
  const panePad = () => { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pane-pad')); return Number.isFinite(v) ? v : 16; };  function paint() {
    const box = $('panes');
    if (!lay) {
      if (!box.classList.contains('split')) return;
      box.classList.remove('split');
      for (const x of tabs.values()) { L.clear(x.pane); x.pane.classList.remove('focus'); x.pane.classList.toggle('on', x.sid === active); }
      for (const el of box.querySelectorAll(':scope > .lslot, :scope > .lgrip')) el.remove();
      gripsFor = '';
      return;
    }
    box.classList.add('split');
    // A tab that no longer exists (closed, daemon restarted) does not stay in a part: the part becomes empty.
    lay.parts = lay.parts.map((s) => (tabs.has(s) ? s : ''));
    const rs = L.rects(lay.kind, lay.fr);
    for (const x of tabs.values()) {
      const j = lay.parts.indexOf(x.sid);
      x.pane.classList.toggle('on', j >= 0);
      x.pane.classList.toggle('focus', j >= 0 && j === lay.focus);
      if (j >= 0) L.put(x.pane, rs[j], x.page ? 0 : panePad()); else L.clear(x.pane);
    }
    slots(rs);
    const sig = `${lay.kind}:${lay.fr.join(',')}`;
    // The second divider is still being dragged, so we do not rebuild: a divider removed from the window would lose its offset (t1214, d305).
    // gripsFor does not change; the end of the last drag will rebuild it. If the layout changed, we rebuild at once (t422).
    const busy = gripsKind === lay.kind && box.querySelector(':scope > .lgrip.drag');
    if (sig !== gripsFor && !busy) { gripsFor = sig; gripsKind = lay.kind; L.grips(box, lay.kind, lay.fr, dragMove, dragEnd); }
  }

  /** Empty parts: a question and the tabs that are not in view; a choice puts the tab into this part. @param {{ x: number, y: number, w: number, h: number }[]} rs */
  function slots(rs) {
    const box = $('panes');
    const have = new Map([...box.querySelectorAll(':scope > .lslot')].map((el) => [Number(/** @type {HTMLElement} */ (el).dataset.part), /** @type {HTMLElement} */ (el)]));
    if (lay) lay.parts.forEach((sid, j) => {
      if (sid || !tabs.size) return;
      let el = have.get(j);
      have.delete(j);
      if (!el) { el = document.createElement('div'); el.className = 'lslot'; el.dataset.part = String(j); box.appendChild(el); }
      L.put(el, rs[j], 0);
      el.classList.toggle('focus', j === /** @type {any} */ (lay).focus);
      const free = ordered().filter((x) => !(/** @type {any} */ (lay).parts.includes(x.sid)));
      const html = free.length
        ? `<div class="ask">${esc(I18n.t('layout.slotAsk', 'Что показать здесь?'))}</div><div class="btns">${free.map((x) => `<button data-sid="${esc(x.sid)}">${svg(x.icon, x.color, 14)}<span>${esc(x.title)}</span></button>`).join('')}</div>`
        : `<div>${esc(I18n.t('layout.slotNone', 'Все вкладки уже на виду. Новую откроет «+».'))}</div>`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    });
    for (const el of have.values()) el.remove();
  }

  /** A divider is being dragged: only the place of the parts, with no terminal fitting. @param {number[]} fr */
  function dragMove(fr) {
    if (!lay) return;
    lay.fr = fr;
    gripsFor = `${lay.kind}:${fr.join(',')}`;
    paint();
  }
  /** A divider was released: terminals in parts are fitted once, and the shares go to the layout file. @param {number[]} fr */
  function dragEnd(fr) {
    if (!lay) return;
    lay.fr = fr;
    gripsFor = '';
    paint();
    fitVisible();
    saveLayout();
  }
  const fitVisible = () => { for (const x of tabs.values()) if (x.x && x.pane.classList.contains('on')) x.x.fit(); };

  /** A part was chosen with the mouse or focus moved into its tab: the layout focus moves to it. The input focus itself is set by the click. @param {number} j */
  function focusPart(j) {
    if (!lay || j < 0 || j === lay.focus) return;
    setFocus(j);
    walk = null; paintWalk();
    const sid = lay.parts[j];
    active = sid || '';
    if (sid) {
      recent = [...recent.filter((x) => x !== sid), sid];
      const x = tabs.get(sid);
      if (x && isAgent(x)) lastAgent = sid;
    }
    render();
    saveLayout();
  }
  /** The index of the part containing an element: a tab pane or an empty part; -1 means not in a part. @param {EventTarget | null} target */
  const partOf = (target) => {
    if (!lay || !(target instanceof Element)) return -1;
    const slot = /** @type {HTMLElement | null} */ (target.closest('#panes > .lslot'));
    if (slot) return Number(slot.dataset.part);
    const pane = /** @type {HTMLElement | null} */ (target.closest('#panes > .pane'));
    return pane && pane.dataset.sid ? lay.parts.indexOf(pane.dataset.sid) : -1;
  };
  // A site page (webview) does not pass clicks to the window, but focus moving into it is visible to the window as focusin on the tag: the part is chosen from that too.
  $('panes').addEventListener('mousedown', (ev) => focusPart(partOf(ev.target)), true);
  $('panes').addEventListener('focusin', (ev) => focusPart(partOf(ev.target)), true);
  $('panes').addEventListener('click', (ev) => {
    const b = /** @type {HTMLElement | null} */ (ev.target instanceof Element ? ev.target.closest('.lslot [data-sid]') : null);
    if (!b || !b.dataset.sid) return;
    // The tab goes into this part, not the one where focus was before the click (a keyboard click gives no mousedown).
    focusPart(Number(/** @type {HTMLElement} */ (b.closest('.lslot')).dataset.part));
    show(b.dataset.sid);
  });

  /** The tab kind for a preset (t397): a plain terminal is terminal, the others use their own kind. @param {Tab | undefined} x */
  const kindOf = (x) => (!x ? '' : x.page ? x.kind : x.kind === 'shell' ? 'terminal' : x.kind);
  /**
   * The tab key in the layout file: a page tab has a permanent sid (browser) and a path (Markdown); a terminal gets a new sid each time the window opens,
   * so its key is the kind and the index among terminals of the same kind in the strip. @param {string} sid
   */
  function keyOf(sid) {
    const x = tabs.get(sid);
    if (!x) return null;
    if (x.page) return { sid, kind: x.kind, url: x.url };
    // A terminal sid lives while the daemon lives: a window opened again finds the tab by it (findKey); after a daemon restart it finds it by kind and index (t398).
    return { sid, kind: x.kind, n: ordered().filter((y) => !y.page && !y.sid.startsWith('-') && y.kind === x.kind).indexOf(x) };
  }
  /** The tab for a key from the file that is not yet in a part; '' means there is none yet. Terminals only after the first list: before it the indices are wrong. @param {any} k */
  function findKey(k) {
    const free = (/** @type {Tab | undefined} */ x) => !!x && !(/** @type {any} */ (lay).parts.includes(x.sid));
    if (k.sid && free(tabs.get(k.sid))) return k.sid;
    const list = ordered();
    if (k.url && k.kind !== 'browser') { const x = list.find((y) => y.page && y.kind === k.kind && y.url === k.url && free(y)); if (x) return x.sid; }
    if (listed && typeof k.n === 'number') {
      const x = list.filter((y) => !y.page && !y.sid.startsWith('-') && y.kind === k.kind)[k.n];
      if (free(x)) return /** @type {Tab} */ (x).sid;
    }
    return '';
  }
  /** Tabs from the layout file go into parts as soon as they arrive. @returns {Tab[]} what was placed into parts */
  function restoreStep() {
    /** @type {Tab[]} */
    const put = [];
    if (!lay || !restoring || Date.now() > restoreUntil) return put;
    let left = 0;
    for (let j = 0; j < restoring.length; j++) {
      const k = restoring[j];
      if (!k) continue;
      if (lay.parts[j]) { restoring[j] = null; continue; }
      const sid = findKey(k);
      if (!sid) { left++; continue; }
      lay.parts[j] = sid;
      restoring[j] = null;
      put.push(/** @type {Tab} */ (tabs.get(sid)));
      if (j === lay.focus) { active = sid; recent = [...recent.filter((x) => x !== sid), sid]; }
    }
    if (!left) restoring = null;
    return put;
  }

  /** The layout is written to the project file 300 ms after the last change (main\layout.js). Keys from the file that are still waiting are not lost. */
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let saveTimer = 0;
  const layoutData = () => (lay ? { v: 1, kind: lay.kind, fr: lay.fr, parts: lay.parts.map((s, j) => (s ? keyOf(s) : (restoring && restoring[j]) || null)), focus: lay.focus } : { v: 1, kind: 'one' });
  /** What was written to the file last (t398): render() writes again if the tab keys shifted, for example a hidden tab was closed, tabs were dragged, or the daemon replaced one. */
  let savedSig = '';
  function writeLayout() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = 0;
    const data = layoutData();
    const sig = JSON.stringify(data);
    savedSig = sig;
    // If the write failed, the signature is reset after 5 s and the next render() writes again (t399). The pause keeps a permanent error from writing on every redraw.
    const failed = (/** @type {any} */ e) => { t.log(`раскладка не сохранена: ${e}`); setTimeout(() => { if (savedSig === sig) savedSig = ''; }, 5000); };
    t.layout.set(data).then((/** @type {any} */ r) => { if (r && r.error) failed(r.error); }, failed);
  }
  function saveLayout() {
    if (!t.layout) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(writeLayout, 300);
  }
  // The window is closed right after a change (t398): a write waiting for the pause goes now, before the page closes.
  window.addEventListener('beforeunload', () => { if (saveTimer) writeLayout(); });

  /**
   * A different layout (t397). From the menu: the currently visible tabs (the focused one first), then recent ones, then by strip order.
   * From a preset (kinds is the tab kind in each part): a part gets the first not yet placed tab of that kind by strip order, the one open now going first;
   * if there is none, the part is empty.
   * @param {string} kind @param {number[]} [fr] @param {string[]} [kinds]
   */
  function setLayout(kind, fr, kinds) {
    restoring = null;
    walk = null; paintWalk();
    prevFocus = -1;
    if (!L.COUNT[kind] || kind === 'one') {
      lay = null;
      paint();
      const a = active && tabs.has(active) ? active : (ordered().find((x) => !x.page) || ordered()[0] || { sid: '' }).sid;
      if (a) show(a); else render();
      saveLayout();
      return;
    }
    const n = L.COUNT[kind];
    /** @type {string[]} */
    const parts = new Array(n).fill('');
    const seen = new Set();
    const uniq = (/** @type {string[]} */ l) => l.filter((s) => s && tabs.has(s) && !seen.has(s) && seen.add(s));
    if (kinds) {
      const order = uniq([active, ...ordered().map((x) => x.sid)]);
      const used = new Set();
      kinds.slice(0, n).forEach((k, j) => {
        const sid = k ? order.find((s) => !used.has(s) && kindOf(tabs.get(s)) === k) : '';
        if (sid) { parts[j] = sid; used.add(sid); }
      });
    } else {
      const vis = lay ? [lay.parts[lay.focus], ...lay.parts] : [active];
      uniq([...vis, ...[...recent].reverse(), ...ordered().map((x) => x.sid)]).slice(0, n).forEach((s, j) => { parts[j] = s; });
    }
    const focus = Math.max(0, parts.indexOf(active));
    lay = { kind, fr: L.cleanFr(kind, fr), parts, focus };
    active = parts[focus];
    gripsFor = '';
    paint();
    fitVisible();
    refocus();
    render();
    saveLayout();
  }

  /** The side panel and tab strip are drawn from the tabs table. A row on the left: a .tile (the tint is .strip with transparency, t656), the name, a label. */
  function render() {
    // A tab was opened on screen (t1470): the daemon clears its "not looked at" mark. Once per tab change; if the agent finished on the open tab, markSeen.
    if (active !== seenSid) { seenSid = active; markSeen(); }
    // The layout (t397): tabs from its file that already arrived go into parts; then the place of the parts; arrived tabs are fitted and focused.
    const put = restoreStep();
    paint();
    if (lay && listed && !saveTimer && JSON.stringify(layoutData()) !== savedSig) saveLayout();
    for (const x of put) {
      if (x.x) x.x.fit();
      // A site page comes from addTab of the browser plugin while it is still building it (the input field, the tag): focus goes afterwards, otherwise its tab list crashes (t408).
      if (x.sid === active) { if (x.x) x.x.focus(); else if (x.page) setTimeout(() => { if (active === x.sid && tabs.get(x.sid) === x) x.page?.focus(); }, 0); }
    }
    const list = ordered();
    // The label: an icon and a word on the left, only an icon on the tab (the word is in the tooltip). "Needs an answer" is highlighted in orange.
    // The .st row exists even without a label, so the row height on the left does not jump.
    // The tooltip is the state word; for a tab that failed to start it also has the reason (t349).
    // The reason already begins with the state word (a "failed to start again" message in Russian, terminals.js), so there is no repeat, only the reason.
    const failHint = (/** @type {string} */ why) => (why.toLowerCase().startsWith(STATES.failed.word.toLowerCase()) ? why : `${STATES.failed.word}: ${why}`);
    const hint = (/** @type {Tab} */ x, /** @type {string} */ k) => esc(k === 'failed' ? failHint(x.failed || '') : STATES[k].word);
    const st = (/** @type {Tab} */ x, /** @type {string} */ k) => (k ? `<div class="st" data-state="${k}" style="color:${STATES[k].color}"${k === 'failed' ? ` title="${hint(x, k)}"` : ''}>${glyph(k)}${STATES[k].word}</div>` : '<div class="st"></div>');
    // In a layout (t397) the focused tab is on, and the other tabs visible in parts are vis (marked more weakly).
    // A site tab where an agent is working now (t1961): the busy class makes the icon blink (CSS only, ui-kermach-project.css). The browser plugin sets and clears it through setTab.
    const cls = (/** @type {Tab} */ x, /** @type {string} */ k) => `${x.sid === active ? ' on' : lay && lay.parts.includes(x.sid) ? ' vis' : ''}${k === 'waiting' ? ' need' : ''}${x.page && x.busy ? ' busy' : ''}`;
    // A site tab (t172): the second line is the page address without https://, not a state label.
    // Claude without permission questions (t851): a lightning icon after the name, in the list on the left and on the strip tab, and the word in the tooltip.
    const by = (/** @type {Tab} */ x) => (x.bypass ? `<span class="by" title="${esc(I18n.t('page.claudeBypass', 'Claude без вопросов о разрешениях'))}" style="display:inline-flex;vertical-align:-2px;margin-left:4px">${svg('bolt', '#ECA855', 12)}</span>` : '')
      // t1795: the Claude cache warm-up is a sign after the name, with the word in the tooltip.
      + (x.warm ? warmMark(x) : '');
    // t1485: a star after the name of the main tab, in the list on the left and on the strip, with the word "Main" in the tooltip.
    const mk = (/** @type {Tab} */ x) => (x.sid === mainSid ? `<span class="mainmark" title="${esc(I18n.t('page.mainTab', 'Главная: сюда приходят сообщения о картах «Роадмапа»'))}" style="margin-left:4px;color:#ECA855">★</span>` : '')
      + (comps.has(x.sid) ? `<span class="compmark" title="${esc(`${I18n.t('page.companionTab', 'Сопутствующая сессия')}: ${comps.get(x.sid)}`)}" style="margin-left:4px;color:#9B7BEA">◇</span>` : '')
      + (compHeld.has(x.sid) ? `<span class="compheld" title="${esc(I18n.t('page.companionHeld', 'Некому сообщить: главная не получила строку этой сессии. Она уйдёт в новую главную, когда её отметят'))}" style="margin-left:3px;color:#E0A040">⚠</span>` : '');
    const addr = (/** @type {Tab} */ x) => `<div class="st url" title="${esc(x.url || '')}">${esc((x.url || '').replace(/^https?:\/\//i, ''))}</div>`;
    // The t2108 frame: the list on the left is in groups: "Agents" (terminals), "Pages" (sites and plugin pages), "In background" (hidden, d307).
    // A group heading has a counter and "N waiting"; a click collapses it (grpOff, localStorage). The .x cross in a row is what used to be the strip tab cross (t171).
    const xBtn = `<span class="x" data-close title="${I18n.t('common.close', 'Закрыть')}">${svg('close', (window.Theme && Theme.color('muted')) || '#8D91A5', 12, 2)}</span>`;
    const row = (/** @type {Tab} */ x) => { const k = stateOf(x); const c = tabColor(x); return `<div class="term${x.page ? ' site' : ''}${cls(x, k)}" data-sid="${esc(x.sid)}" data-g="${x.page ? 'pages' : 'agents'}">
      <div class="tile"><div class="strip" style="background:${c}"></div>${svg(x.icon, c, 18)}</div>
      <div class="text"><div class="n">${esc(x.title)}${by(x)}${mk(x)}</div>${x.page ? addr(x) : x.connecting ? `<div class="st">${I18n.t('page.podklyuchaetsya', 'подключается…')}</div>` : st(x, k)}</div>${xBtn}</div>`; };
    const grp = (/** @type {string} */ g, /** @type {string} */ name, /** @type {number} */ n, /** @type {number} */ wait) => `<div class="grp${grpOff[g] ? ' off' : ''}" data-grp="${g}"><span class="ch">${grpOff[g] ? '▸' : '▾'}</span>${esc(name)}<span class="k">${n}${wait ? ` · ${esc(I18n.t('page.grpWait', '{n} ждут', { n: wait }))}` : ''}</span></div>`;
    const agentsL = list.filter((x) => !x.page);
    const pagesL = list.filter((x) => x.page);
    const bgL = bgRows;
    const bgShow = esc(I18n.t('page.bgShow', 'показать'));
    $('list').innerHTML = grp('agents', I18n.t('page.agenty', 'Агенты'), agentsL.length, agentsL.filter((x) => stateOf(x) === 'waiting').length)
      + agentsL.map(row).join('')
      + (pagesL.length ? grp('pages', I18n.t('page.grpPages', 'Страницы'), pagesL.length, 0) + pagesL.map(row).join('') : '')
      + (bgL.length ? grp('bg', I18n.t('page.grpBg', 'В фоне'), bgL.length, bgL.filter((x) => x.state === 'waiting').length)
        + bgL.map((x) => { const k = x.state === 'waiting' || x.state === 'error' || x.state === 'working' || x.state === 'done' ? x.state : ''; return `<div class="term bgrow${k === 'waiting' ? ' need' : ''}" data-bgsid="${esc(x.sid)}" data-g="bg">
      <div class="text"><div class="n">${esc(x.title)}</div>${k ? `<div class="st" style="color:${STATES[k].color}">${glyph(k)}${STATES[k].word}</div>` : '<div class="st"></div>'}</div><span class="show" data-bgsid="${esc(x.sid)}">${bgShow}</span></div>`; }).join('') : '');
    for (const g of ['agents', 'pages', 'bg']) $('list').classList.toggle(`g-${g}`, !!grpOff[g]);
    $('tabs').innerHTML = list.map((x) => { const k = stateOf(x); const c = tabColor(x); return `<div class="tab${cls(x, k)}" data-sid="${esc(x.sid)}" style="--c:${c}"${k ? ` data-state="${k}" title="${hint(x, k)}"` : ''}>
      <div class="tt"><b style="background:${c}"></b>${svg(x.icon, c, 14)}</div><span>${esc(x.title)}</span>${by(x)}${mk(x)}${k ? glyph(k) : ''}<span class="x" data-close title="${I18n.t('common.close', 'Закрыть')}">${svg('close', (window.Theme && Theme.color('muted')) || '#8D91A5', 12, 2)}</span><i style="background:${x.color}"></i></div>`; }).join('');
    // The terminal card header (D-9): a colour dot, the name, "· state". Visible only in the new look (ui-kermach-project.css).
    for (const x of list) {
      if (x.page || !x.pane) continue;
      // A frame in the tab colour (t1053), if the colour is not the one the tab gets by kind: terminals are not confused by kind.
      const own = !STD_COLORS.has(x.color.toUpperCase());
      x.pane.classList.toggle('tinted', own);
      if (own) x.pane.style.setProperty('--tab-c', x.color); else x.pane.style.removeProperty('--tab-c');
      const k = stateOf(x);
      let h = /** @type {HTMLElement | null} */ (x.pane.querySelector(':scope > .phead'));
      if (!h) { h = document.createElement('div'); h.className = 'phead'; x.pane.prepend(h); }
      h.innerHTML = `<i style="background:${tabColor(x)}"></i><b>${esc(x.title)}</b>${k ? `<span>·</span><span>${esc(STATES[k].word)}</span>` : ''}`;
    }
    revealActive(list.length);
    paintFrame();
    // "4 terminals · 1 waiting for you" on the right of the bottom line (d235); the waiting class on body makes the project frame blink (d234, the frame plugin).
    const terms = list.filter((x) => !x.page && x.alive).length; // finished tabs (d407, t1274) are not counted
    $('termCount').textContent = String(terms); // the "Terminals" heading shows the same number as the bottom line (t1708)
    const need = list.filter((x) => !x.page && stateOf(x) === 'waiting').length;
    let cnt = $('tabCount');
    if (!cnt) { cnt = document.createElement('div'); cnt.id = 'tabCount'; cnt.style.marginLeft = 'auto'; $('bottom').append(cnt); }
    const ten = terms % 100, one = ten % 10;
    const form = ten >= 11 && ten <= 14 ? 'many' : one === 1 ? 'one' : one >= 2 && one <= 4 ? 'few' : 'many';
    const word = I18n.t(`page.tabCount.${form}`, { one: '{n} терминал', few: '{n} терминала', many: '{n} терминалов' }[form]).replace('{n}', String(terms));
    cnt.textContent = need ? `${word} · ${I18n.t('page.tabCount.waiting', '{n} ждёт тебя').replace('{n}', String(need))}` : word;
    cnt.hidden = !terms;
    $('bottom').hidden = ![...$('bottom').children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
    paintCache();
    document.body.classList.toggle('waiting', need > 0);
    // The empty window buttons appear only after the first list: before it the tabs have not arrived yet (t360).
    $('empty').hidden = list.length > 0 || !listed;
    if (!list.length && listed) paintEmpty();
    // An error in a plugin must not break the window redraw.
    for (const p of watchers) {
      try { p.cb(); } catch (e) {
        if (!watchFailed.has(p.id)) { watchFailed.add(p.id); t.log(`плагин ${p.id}: ошибка в onTerminals: ${e} (дальше в журнал не пишется)`); }
      }
    }
  }
  // The scheme changed (t185): state labels and tab crosses take its colours at once, not from the next terminal event.
  if (window.Theme) window.Theme.onChange(render);

  /** Remove a tab from the page; if it was open, a neighbour opens. @param {string} sid */
  function dropTab(sid) {
    const tab = tabs.get(sid);
    if (!tab) return;
    const keys = ordered().map((x) => x.sid);
    const i = keys.indexOf(sid);
    tabs.delete(sid);
    // The places of site tabs to the right of the closed one shift by one (t133). Only here: when the window opens, places are not recalculated,
    // otherwise a site tab that arrived before the terminals would lose its place.
    for (const x of tabs.values()) if (x.page && Number.isFinite(x.pos) && /** @type {number} */ (x.pos) > i) x.pos = /** @type {number} */ (x.pos) - 1;
    recent = recent.filter((x) => x !== sid);
    if (lastAgent === sid) lastAgent = '';
    walk = null; paintWalk();
    if (tab.x) { try { tab.x.term.dispose(); } catch {} }
    tab.pane.remove();
    // The layout (t397): if a tab in the focused part was closed, a recent or neighbouring tab that is not in view in other parts goes there;
    // if it was in another part, that part becomes empty.
    if (lay) {
      const j = lay.parts.indexOf(sid);
      if (j >= 0) lay.parts[j] = '';
      if (j >= 0 && j === lay.focus) {
        active = '';
        const free = (/** @type {string} */ x) => tabs.has(x) && !(/** @type {any} */ (lay).parts.includes(x));
        const next = [...recent].reverse().find(free) || keys.slice(i + 1).find(free) || keys.slice(0, i).reverse().find(free);
        if (next) { show(next); return; }
      }
      if (j >= 0) saveLayout();
      render();
      return;
    }
    if (active === sid) {
      active = '';
      // If another tab was opened earlier, that one opens (t76); otherwise a neighbour.
      const next = [...recent].reverse().find((x) => tabs.has(x)) || keys[i + 1] || keys[i - 1];
      if (next) { show(next); return; }
    }
    render();
  }

  /** Ctrl+Tab: a step dir through tabs from recent to old. The list is as in Orca: the one open now, then by recency, then never-opened ones. @param {number} dir */
  function walkRecent(dir) {
    if (!walk) {
      // In a layout (t397) it works inside the focused part: tabs visible in other parts are skipped.
      const list = [...recent].reverse().filter((x) => tabs.has(x) && !inOther(x));
      for (const x of ordered()) if (!list.includes(x.sid) && !inOther(x.sid)) list.push(x.sid);
      // If the focused part is empty, the first press puts the first tab of the list into it.
      const empty = !!lay && !active;
      if (list.length < (empty ? 1 : 2)) return;
      walk = { list, i: empty ? (dir > 0 ? -1 : 0) : Math.max(0, list.indexOf(active)), from: active };
    }
    walk.i = (walk.i + dir + walk.list.length) % walk.list.length;
    show(walk.list[walk.i], true);
    paintWalk();
  }
  /**
   * A "where I will switch" list over the window while Ctrl is held (d115, like the Orca RecentTabSwitcher): with five tabs a highlight alone does not show where to release.
   * The rows are in recency order and the chosen one is highlighted. With no choice, the list is hidden.
   */
  function paintWalk() {
    let box = $('tabSwitcher');
    if (!walk) { if (box) box.hidden = true; return; }
    if (!box) {
      box = document.createElement('div');
      box.id = 'tabSwitcher';
      box.style.cssText = 'position:fixed;left:50%;top:30%;transform:translateX(-50%);z-index:1500;min-width:260px;max-width:min(480px,80vw);padding:4px;'
        + 'background:var(--menu,#1E2030);color:var(--text,#E6E8F0);border:1px solid var(--line,#33364A);border-radius:8px;box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:none';
      document.body.append(box);
    }
    box.innerHTML = walk.list.map((sid, i) => {
      const x = tabs.get(sid);
      if (!x) return '';
      return `<div class="item${i === walk.i ? ' sel' : ''}" style="display:flex;align-items:center;gap:8px;height:28px;padding:0 10px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis${i === walk.i ? ';background:var(--accent,#2091F6);color:var(--on-accent,#fff)' : ''}">${svg(x.icon, i === walk.i ? '#fff' : x.color, 14)}<span style="overflow:hidden;text-overflow:ellipsis">${esc(x.title)}</span></div>`;
    }).join('');
    box.hidden = false;
  }
  /** Ctrl was released: the chosen tab becomes the recent one. */
  function walkCommit() { if (walk) show(active); }
  /** Esc or the window lost focus: go back to where it began. */
  function walkCancel() {
    if (!walk) return;
    const from = walk.from;
    walk = null; paintWalk();
    // The focused part was empty (t398), so it becomes empty again.
    if (lay && !from) { lay.parts[lay.focus] = ''; active = ''; paint(); render(); saveLayout(); return; }
    show(tabs.has(from) ? from : active);
  }
  // The Ctrl release is caught by the window, not the terminal: during the choice focus moves into the xterm of another tab. As in Orca, keyup of Tab without Ctrl is also the end.
  window.addEventListener('keyup', (ev) => {
    if (walk && (ev.key === 'Control' || (ev.key === 'Tab' && !ev.ctrlKey))) walkCommit();
  }, true);
  // Esc during the choice only cancels the choice: it does not reach the tab program, otherwise it would interrupt Claude.
  window.addEventListener('keydown', (ev) => {
    if (walk && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); walkCancel(); }
  }, true);
  // Focus moved into a site page of the same window (the choice reached a site tab): the window also gets blur, but this is not leaving the window (t131).
  // But the Ctrl release is then seen by the site page, not the window: if the person leaves the window with Ctrl held, nobody gets the release.
  // This cannot be caught from inside the window: document.hasFocus() of a window whose focus is in a webview is false, like blur (probe t150-blur). So the signal comes from the main process, below (t154).
  const inWebview = () => !!(document.activeElement && document.activeElement.tagName === 'WEBVIEW');
  window.addEventListener('blur', () => { if (!inWebview()) walkCancel(); });
  // The window lost focus according to the main process (t154): the person left the window, even if focus was in a site page.
  if (t.win.onBlur) t.win.onBlur(walkCancel);

  // Tab keys when focus is outside a terminal (t78): the list on the left, the strip, an empty window, the address field. In a terminal xterm catches them
  // (terminal.js), and a site page (webview) does not pass events to the window, so the main process handles that later.
  window.addEventListener('keydown', (ev) => {
    if (ev.repeat) return;
    // On macOS also Cmd+Shift+[ / ] (t228, keys.js).
    const kind = w.Keys.tab(ev, w.Keys.mac);
    if (!kind) return;
    const el = /** @type {HTMLElement | null} */ (ev.target instanceof HTMLElement ? ev.target : null);
    if (el && el.closest('.pane:not(.page)')) return;
    ev.preventDefault();
    if (kind === 'recent') walkRecent(ev.shiftKey ? -1 : 1); else stepTab(kind === 'next' ? 1 : -1);
  }, true);

  // F2 and Ctrl+Shift+W (t739) when focus is outside a terminal: they act on the open tab. In a terminal terminal.js catches Ctrl+Shift+W, and F2 goes to the program.
  // While a dialog or menu is open, the keys belong to it, not to the tab. F2 in an input field is not a rename.
  window.addEventListener('keydown', (ev) => {
    const cmd = w.Keys.tabCmd(ev, w.Keys.mac);
    if (!cmd || ev.repeat || document.querySelector('.dlg-back, .dlg-menu-back')) return;
    const el = /** @type {HTMLElement | null} */ (ev.target instanceof HTMLElement ? ev.target : null);
    if (el && el.closest('.pane:not(.page)')) return;
    if (cmd === 'rename' && el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
    ev.preventDefault();
    tabCommand(cmd, tabs.get(active));
  }, true);

  /** Ctrl+PgUp / PgDn: the neighbouring tab in strip order, wrapping from one edge to the other, as in Orca. @param {number} dir */
  function stepTab(dir) {
    // In the new frame (t2108) it follows the order of the list on the left: first "Agents", then "Pages".
    const o = ordered();
    const seq = frameOn() ? [...o.filter((x) => !x.page), ...o.filter((x) => x.page)] : o;
    const keys = seq.map((x) => x.sid).filter((x) => !inOther(x));
    // If the focused part is empty (t398), one free tab is enough, as with Ctrl+Tab.
    if (keys.length < (lay && !active ? 1 : 2)) return;
    const i = keys.indexOf(active);
    show(keys[((i < 0 && dir > 0 ? -1 : i < 0 ? 0 : i) + dir + keys.length) % keys.length]);
  }

  // A right click on a tab and on a terminal on the left. On the terminal itself the right button copies and pastes (terminal.js).
  const D = w.Dialogs;
  const refocus = () => { const a = tabs.get(active); if (a && a.x) a.x.focus(); else if (a && a.page) a.page.focus(); };

  /** Name, colour, icon. The new value is set right from the reply: the change event may arrive before the reply. @param {Tab} tab @param {any} fields */
  async function update(tab, fields) {
    const r = await t.term.update(tab.sid, fields);
    if (r.error) { tab.x.notice(r.error); return; }
    if (r.fields.title) tab.title = r.fields.title;
    if (r.fields.color) tab.color = colorOf(r.fields.color);
    if (r.fields.icon) tab.icon = r.fields.icon;
    render();
  }

  /** "Close terminal". For a running Claude or Codex a question comes first. @param {Tab} tab */
  async function closeTab(tab) {
    // A site tab: no question, and it does not touch the daemon.
    // A plugin tab may refuse (t220: a document with unsaved changes asks a question): close returns false or a promise of false.
    if (tab.page) { const ok = await tab.page.close(); if (ok === false) return; dropTab(tab.sid); return; }
    if (tab.alive && (tab.kind === 'claude' || tab.kind === 'codex' || tab.kind === 'credits' || tab.kind.startsWith('agent:'))) {
      const ok = await D.confirm({
        title: I18n.t('page.zakrytTerminal', 'Закрыть терминал'),
        text: I18n.t('page.zakrytEscheRabotaetI', 'Закрыть «{title}»? {v2} ещё работает и остановится.', { title: tab.title, v2: tab.kind === 'claude' ? 'Claude' : tab.kind === 'codex' ? 'Codex' : tab.title }),
        note: tab.kind === 'claude' ? I18n.t('page.razgovorOstanetsyaVIstorii', 'Разговор останется в истории Claude Code (claude --resume).') : '',
        ok: I18n.t('common.close', 'Закрыть'),
        danger: true,
      });
      if (!ok) return;
    }
    // An error tab exists only on the page.
    if (tab.sid.startsWith('-')) { dropTab(tab.sid); return; }
    closing.add(tab.sid);
    const r = await t.term.close(tab.sid);
    if (r.error) { closing.delete(tab.sid); tab.x.notice(r.error); return; }
    dropTab(tab.sid);
  }

  /**
   * term.close from plugin code (host.caps.tabs.closeSilently, t705): no question, but the tab leaves the strip, as with closeTab.
   * Without closing, the terminal exit would leave it with an "exited" label. The reply is as for term.close: the plugin shows the error itself.
   * @param {string} sid
   */
  async function closeFromPlugin(sid) {
    // The daemon does not know a page tab and would answer ok; it is closed by its own host.pages.removeTab.
    const had = tabs.get(sid);
    if (had && had.page) return { error: 'это вкладка-страница, а не терминал: закрывает host.pages.removeTab' };
    const mine = tabs.has(sid) && !closing.has(sid);
    if (mine) closing.add(sid);
    const r = await t.term.close(sid);
    if (r.error) { if (mine) closing.delete(sid); return r; }
    dropTab(sid);
    return r;
  }

  // kermach tab list / tab close (t1052): the channel plugins\browser\cli.js calls them through the window executeJavaScript.
  /** A live Claude, Codex or plugin agent: the button on it asks a question (closeTab). @param {Tab} x */
  const liveAgent = (x) => x.alive && (x.kind === 'claude' || x.kind === 'codex' || x.kind === 'credits' || x.kind.startsWith('agent:'));
  /** An agent by kind: a hidden tab (t1099) has only the kind from the daemon list. @param {string} k */
  const agentKind = (k) => k === 'claude' || k === 'codex' || k === 'credits' || k.startsWith('agent:');
  // The window does not draw hidden tabs (t1059), but the CLI sees and closes them (t1099): otherwise a background card could not be restarted without the "show" button.
  w.KermachTermTabs = () => [...ordered().filter((x) => !x.sid.startsWith('-'))
    .map((x) => ({ sid: x.sid, kind: x.page ? x.kind : x.kind === 'shell' ? 'terminal' : x.kind, title: x.title, alive: !!x.alive, page: !!x.page, agent: !x.page && liveAgent(x), hidden: false })),
  ...bg.map((x) => ({ sid: x.sid, kind: x.kind === 'shell' ? 'terminal' : x.kind, title: x.title, alive: true, page: false, agent: agentKind(x.kind), hidden: true }))];
  /** Close like the "Close terminal" button but with no question: a live agent is refused, and with force it is closed. @param {unknown} sid @param {unknown} force */
  w.KermachTermClose = async (sid, force) => {
    const x = typeof sid === 'string' ? tabs.get(sid) : undefined;
    const h = !x && typeof sid === 'string' ? bg.find((y) => y.sid === sid) : undefined;
    if (h) {
      if (agentKind(h.kind) && force !== true) return { error: `«${h.title}» (скрыта): ${h.kind === 'codex' ? 'Codex' : h.kind === 'claude' ? 'Claude' : h.title} ещё работает — закрыть с остановкой: --force`, code: 4 };
      const r = await t.term.close(h.sid);
      if (r && r.error) return { error: String(r.error), code: 4 };
      bg = bg.filter((y) => y.sid !== h.sid);
      paintBg();
      return { ok: true, title: h.title };
    }
    if (!x || x.sid.startsWith('-')) return { error: `нет вкладки ${String(sid).slice(0, 40)} в окне проекта — номера печатает kermach tab list`, code: 4 };
    if (x.page) return { error: 'это вкладка-страница, а не терминал — её закрывает человек', code: 4 };
    if (liveAgent(x) && force !== true) return { error: `«${x.title}»: ${x.kind === 'codex' ? 'Codex' : x.kind === 'claude' ? 'Claude' : x.title} ещё работает — закрыть с остановкой: --force`, code: 4 };
    const r = await closeFromPlugin(x.sid);
    if (r && r.error) return { error: String(r.error), code: 4 };
    render();
    return { ok: true, title: x.title };
  };

  /**
   * kermach tab buffer (t1231): the visible rows of the tab xterm in this window, as text and cells (character, code, width), to compare with the daemon.
   * Before reading, write('') drains the xterm queue, like read in the daemon. A cell with width 0 is the second half of a wide character and is skipped.
   * @param {unknown} sid
   */
  w.KermachTermBuffer = (sid) => new Promise((resolve) => {
    const x = typeof sid === 'string' ? tabs.get(sid) : undefined;
    if (!x && typeof sid === 'string' && bg.some((y) => y.sid === sid)) return resolve({ error: 'вкладка скрыта: окно её не рисует, буфера в окне нет — сначала «Показать»', code: 4 });
    if (!x || x.sid.startsWith('-')) return resolve({ error: `нет вкладки ${String(sid).slice(0, 40)} в окне проекта — номера печатает kermach tab list`, code: 4 });
    if (x.page || !x.x) return resolve({ error: 'это вкладка-страница, а не терминал', code: 4 });
    const term = x.x.term;
    term.write('', () => {
      const b = term.buffer.active;
      const cell = b.getNullCell();
      const rows = [];
      for (let y = b.viewportY; y < b.viewportY + term.rows; y++) {
        const line = b.getLine(y);
        const cells = [];
        if (line) for (let c = 0; c < term.cols; c++) {
          if (!line.getCell(c, cell) || cell.getWidth() === 0) continue;
          cells.push([c, cell.getChars(), cell.getCode(), cell.getWidth()]);
        }
        rows.push({ text: line ? line.translateToString(false) : '', wrapped: !!(line && line.isWrapped), cells });
      }
      resolve({ ok: true, kind: x.kind, title: x.title, state: x.state, cols: term.cols, rows: term.rows, type: b.type, baseY: b.baseY, viewportY: b.viewportY, length: b.length, cursor: [b.cursorX, b.cursorY], lines: rows });
    });
  });

  /** Key captions in the tab menu (t739): Ctrl is Strg in German, taken from the translation, and on Mac they are symbols. */
  const kbdClose = () => (w.Keys.mac ? '⇧⌘W' : I18n.t('page.kbdClose', 'Ctrl+Shift+W'));

  /** The "Rename" dialog of a terminal tab. @param {Tab} tab */
  async function renameTab(tab) {
    const title = await D.rename({ value: tab.title, icon: tab.icon, color: tab.color });
    // If the name did not change, nothing is sent: otherwise the Claude topic in the field would become a manual name and stop updating.
    if (title && title !== tab.title) await update(tab, { title });
  }

  /** A tab key (t739): 'rename' is F2, 'close' is Ctrl+Shift+W. A page tab and an error tab are not renamed. @param {string} cmd @param {Tab | undefined} tab */
  async function tabCommand(cmd, tab) {
    if (!tab) return;
    if (cmd === 'close') { await closeTab(tab); refocus(); return; }
    if (cmd === 'rename' && !tab.page && !tab.sid.startsWith('-')) { try { await renameTab(tab); } finally { refocus(); } }
  }

  /** @param {Tab} tab @param {number} x @param {number} y */
  async function tabMenu(tab, x, y) {
    if (tab.page) {
      // TODO(t220): a plugin with look gets "Colour and icon" in the same dialog as a terminal; the plugin stores the choice itself.
      const pick = await D.menu(x, y, [...(tab.page.look ? [{ id: 'look', label: I18n.t('page.cvetIZnachok', 'Цвет и значок'), icon: 'palette' }] : []), { id: 'close', label: I18n.t('page.zakrytVkladku', 'Закрыть вкладку'), icon: 'trash', danger: true, kbd: kbdClose() }]);
      if (pick === 'look' && tab.page.look) {
        const look = await D.colorIcon({ name: tab.title, sub: '', subColor: '', color: tab.color, icon: tab.icon });
        if (look) { if (look.color) tab.color = colorOf(look.color); if (look.icon) tab.icon = look.icon; render(); tab.page.look({ color: tab.color, icon: tab.icon }); }
        refocus();
      } else if (pick === 'close') await closeTab(tab); else refocus();
      return;
    }
    const onlyPage = tab.sid.startsWith('-');
    // t1485: "Main tab" is for a live agent tab; the mark is held by the "Roadmap" plugin, and if it is off, there is no item.
    const canMain = !onlyPage && tab.alive && tab.kind !== 'shell' && roadmapOn();
    // t1475: "Hand over to another agent..." is for an agent tab whose conversation "History" reads; the handover dialog is held by the "History" plugin.
    const canHand = !onlyPage && HAND_KINDS.includes(tab.runs || tab.kind) && historyOn();
    const pick = await D.menu(x, y, [
      ...(onlyPage ? [] : [{ id: 'look', label: I18n.t('page.cvetIZnachok', 'Цвет и значок'), icon: 'palette' }, { id: 'rename', label: I18n.t('common.rename', 'Переименовать'), icon: 'pen', kbd: 'F2' }, '-']),
      ...(canMain ? [tab.sid === mainSid ? { id: 'unmain', label: I18n.t('page.unmainTab', 'Снять пометку «Главная»'), icon: 'close' } : { id: 'main', label: I18n.t('page.setMainTab', 'Главная вкладка: сюда сообщения о картах'), icon: 'check' }] : []),
      // d307: a live tab goes to the "in background" list: the terminal works and does not get in the way on the strip. To bring it back, use "show" in that list.
      ...(onlyPage || !tab.alive || !t.term.hide ? [] : [{ id: 'hide', label: I18n.t('page.hideTab', 'Спрятать в фон'), icon: 'down' }]),
      // t1795: cache warm-up is for a live Claude tab. t2029: and for a terminal where claude was started by hand (runs); a turned-on one can be turned off even after claude exits.
      ...(!onlyPage && tab.alive && (tab.kind === 'claude' || tab.runs === 'claude' || tab.warm) && t.term.warm ? [{ id: 'warm', label: tab.warm ? I18n.t('page.warmOff', 'Прогрев кеша: выключить') : I18n.t('page.warmOn', 'Прогрев кеша: включить'), icon: tab.warm ? 'check' : 'sun' }] : []),
      ...(canHand ? [{ id: 'handoff', label: I18n.t('page.handoffTab', 'Передать другому агенту…'), icon: 'bot' }] : []),
      // t2081: a custom context window is for a live Claude tab. For a card tab the item is grey: its window is set by "Roadmap". A terminal and other agents have no item.
      ...(!onlyPage && tab.alive && tab.kind === 'claude' && t.term.ctxWin ? [tab.card
        ? { id: 'ctx', label: I18n.t('page.ctxCardItem', 'Окно контекста: у вкладки карты не меняется'), icon: 'layers', disabled: true }
        : { id: 'ctx', label: tab.ctxWin ? I18n.t('page.ctxItemN', 'Окно контекста: {n}…', { n: ctxShort(tab.ctxWin) }) : I18n.t('page.ctxItem', 'Окно контекста…'), icon: 'layers' }] : []),
      { id: 'close', label: I18n.t('page.zakrytTerminal', 'Закрыть терминал'), icon: 'trash', danger: true, kbd: kbdClose() },
    ]);
    try {
      if (pick === 'look') {
        const k = stateOf(tab);
        const look = await D.colorIcon({ name: tab.title, sub: k ? `● ${STATES[k].word}` : '', subColor: k ? STATES[k].color : '', color: tab.color, icon: tab.icon });
        if (look) await update(tab, look);
      } else if (pick === 'rename') await renameTab(tab);
      else if (pick === 'close') await closeTab(tab);
      else if (pick === 'warm') {
        const r = await t.term.warm(tab.sid, !tab.warm);
        if (r && r.error) t.log(`прогрев кеша не переключён: ${r.error}`); else { tab.warm = !tab.warm; render(); }
      }
      else if (pick === 'ctx') await ctxAsk(tab);
      else if (pick === 'hide') { const r = await t.term.hide(tab.sid); if (r && r.error) t.log(`вкладка не спрятана: ${r.error}`); }
      else if (pick === 'handoff') {
        // The tab may have exited (Codex ran out of its limit): the kind and conversation id come from the window, since the daemon no longer has it.
        window.dispatchEvent(new CustomEvent('kermach:handoff', { detail: { sid: tab.sid, kind: tab.kind, runs: tab.runs || '', claudeSessionId: tab.claudeSessionId, codexSessionId: tab.codexSessionId } }));
        return;
      }
      else if (pick === 'main' || pick === 'unmain') {
        const r = await t.plugin.call('roadmap', 'mainSet', pick === 'main' ? tab.sid : '').catch((/** @type {any} */ e) => ({ error: String(e && e.message || e) }));
        if (r && r.error) t.log(`пометка «Главная» не поставлена: ${r.error}`);
        else { mainSid = r && typeof r.sid === 'string' ? r.sid : ''; render(); }
      }
    } finally { refocus(); }
  }
  /** Tokens in short form (t2081): 400000 becomes a thousands label such as "400 thousand", and 1000000 a millions label such as "1 million" (Russian words in the UI). @param {string | number} v */
  const ctxShort = (v) => { const n = Number(v); return n >= 1000000 && n % 1000000 === 0 ? I18n.t('page.ctxMln', '{n} млн', { n: n / 1000000 }) : I18n.t('page.ctxThousand', '{n} тыс.', { n: Math.round(n / 1000) }); };
  /**
   * "Context window..." of a Claude tab (t2081): a choice dialog, saving on the tab, and optionally a restart with the same conversation.
   * The window of a running claude does not change (its /autocompact writes to the shared settings.json), so the new one applies after a restart.
   * @param {Tab} tab
   */
  async function ctxAsk(tab) {
    const def = await Promise.resolve(t.term.ctxDefault()).catch(() => ({ value: '' }));
    const now = def && typeof def.value === 'number' ? ctxShort(def.value) : '';
    const r = await D.ctxWin({ name: tab.title, value: tab.ctxWin || '', run: tab.ctxRun || '', now, short: ctxShort });
    if (!r) return;
    if (r.value !== (tab.ctxWin || '')) {
      const w = await t.term.ctxWin(tab.sid, r.value);
      if (w && w.error) { t.log(`окно контекста не сохранено: ${w.error}`); await D.confirm({ title: I18n.t('page.ctxTitle', 'Окно контекста'), text: String(w.error), ok: 'OK' }); return; }
      tab.ctxWin = r.value;
      render();
    }
    if (r.restart) {
      // In the middle of an answer, ask again: a restart would interrupt the agent turn.
      if (stateOf(tab) === 'working' && !(await D.confirm({ title: I18n.t('page.ctxRestart', 'Перезапустить сейчас'), text: I18n.t('page.ctxRestartBusy', 'Агент сейчас работает. Перезапуск прервёт его ответ; разговор продолжится с того же места.'), ok: I18n.t('page.ctxRestart', 'Перезапустить сейчас'), danger: true }))) return;
      // It shows "connecting" at once (t192): the new tab under a new id takes its place, not a place next to the finished one.
      tab.connecting = true;
      render();
      const x = await t.term.restart(tab.sid, tab.x.term.cols, tab.x.term.rows);
      if (x && x.error) { tab.connecting = false; render(); t.log(`вкладка не перезапущена: ${x.error}`); await D.confirm({ title: I18n.t('page.ctxRestart', 'Перезапустить сейчас'), text: String(x.error), ok: 'OK' }); }
      else t.log(`вкладка ${tab.sid} перезапущена с окном контекста ${r.value || 'как у всех'}`);
    }
  }
  /** Tab kinds whose conversation the "History" plugin reads (t1475, plugins/history/handoff.js OF_KIND). */
  const HAND_KINDS = ['claude', 'codex', 'agent:grok', 'agent:antigravity'];
  /** The "History" plugin is loaded in the window (t1475): only then is there someone to open the handover dialog. */
  const historyOn = () => !!document.querySelector('[data-plugin="history"]');
  /** The "Roadmap" plugin is loaded in the window (t1485): only then is there someone to hold the "Main" mark. */
  const roadmapOn = () => !!document.querySelector('[data-plugin="roadmap"]');
  // The mark also changes without the window: kermach roadmap start, a check after a tab restart, a closed main tab; the plugin sends a main event.
  try {
    t.plugin.on('roadmap', 'main', (/** @type {any} */ p) => { const s = p && typeof p.sid === 'string' ? p.sid : ''; if (s !== mainSid) { mainSid = s; render(); } });
  } catch { /* an old bridge without plugin events */ }
  /** The companion list from a plugin reply (t1486): redraw if it changed. @param {any} p */
  const compsSet = (p) => {
    const m = new Map((p && Array.isArray(p.list) ? p.list : []).filter((/** @type {any} */ c) => c && typeof c.sid === 'string').map((/** @type {any} */ c) => [c.sid, String(c.topic || '')]));
    // t1514: lines of a companion that did not reach the main session get a "nobody to tell" mark on the ◇.
    const h = new Set((p && Array.isArray(p.list) ? p.list : []).filter((/** @type {any} */ c) => c && typeof c.sid === 'string' && Number(c.held) > 0).map((/** @type {any} */ c) => c.sid));
    if ([...h].join('|') !== [...compHeld].join('|')) { compHeld = h; render(); }
    if ([...m].join('|') !== [...comps].join('|')) { comps = m; render(); }
    // The topic becomes the tab name as a manual name, once (named): otherwise Claude would change it to the conversation topic.
    for (const c of (p && Array.isArray(p.list) ? p.list : [])) {
      const tab = c && !c.named && typeof c.sid === 'string' ? tabs.get(c.sid) : null;
      if (!tab || tab.page || !c.topic || naming.has(c.sid)) continue;
      naming.add(c.sid);
      update(tab, { title: String(c.topic) })
        .then(() => t.plugin.call('roadmap', 'companionNamed', c.sid))
        .catch(() => {})
        .finally(() => naming.delete(c.sid));
    }
  };
  const naming = new Set();
  try { t.plugin.on('roadmap', 'companions', compsSet); } catch { /* an old bridge without plugin events */ }
  /** The "Main" mark when the window opens (t1485). If the plugin is missing or off, there is no mark. */
  const mainAsk = () => {
    Promise.resolve(t.plugin.call('roadmap', 'mainGet')).then((/** @type {any} */ r) => {
      const s = r && !r.error && typeof r.sid === 'string' ? r.sid : '';
      if (s !== mainSid) { mainSid = s; render(); }
    }, () => {});
    Promise.resolve(t.plugin.call('roadmap', 'companions')).then((/** @type {any} */ r) => { if (r && !r.error) compsSet(r); }, () => {});
  };

  /**
   * "Turn on change history" from the project window (t1678, d374) uses the same confirmation and call as the "Projects" window (projects-page.js, t1171).
   * The item is in the "+" menu in all themes and in the side panel header menu (Kermach, Termius Dark) while the project has no restore points.
   * @param {any} hist the canHistory reply: { git }
   */
  async function historyAsk(hist) {
    const ok = await D.confirm({
      title: I18n.t('projects.history', 'Включить историю изменений'),
      text: I18n.t('projects.historyAsk', 'Вести историю изменений в «{name}»? После работы агентов появятся точки возврата.', { name: $('pName').textContent || p.name }),
      note: hist.git
        ? I18n.t('projects.historyNoteOwn', 'У проекта свой git. Точки возврата хранятся отдельно: ветка, коммиты и .gitignore не меняются.')
        : I18n.t('projects.historyNote', 'Будет создана папка .git. Видео, архивы, node_modules и дампы баз в историю не попадут. Список — в файле .gitignore.'),
      ok: I18n.t('projects.historyOk', 'Включить'),
    });
    if (ok) {
      const r = await t.projects.enableHistory(p.id).catch((/** @type {any} */ e) => ({ error: String(e && e.message || e) }));
      if (r && r.error) {
        t.log(`история изменений не включилась: ${r.error}`);
        await D.confirm({ title: I18n.t('projects.history', 'Включить историю изменений'), text: String(r.error), ok: 'OK' });
      } else t.log('история изменений включена из окна проекта');
    }
    refocus();
  }
  // The side panel header (the window title is a drag area, and a right click there opens the system menu).
  $('sideHead').addEventListener('contextmenu', async (ev) => {
    ev.preventDefault();
    const hist = await t.projects.canHistory(p.id).catch(() => false);
    if (!hist) { refocus(); return; }
    const pick = await D.menu(ev.clientX, ev.clientY, [{ id: 'history', label: I18n.t('projects.history', 'Включить историю изменений'), icon: 'clock' }]);
    if (pick === 'history') await historyAsk(hist); else refocus();
  });

  for (const id of ['list', 'tabs']) {
    $(id).addEventListener('contextmenu', (ev) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.term, .tab'));
      if (!el || !el.dataset.sid) return;
      ev.preventDefault();
      const tab = tabs.get(el.dataset.sid);
      if (tab) tabMenu(tab, ev.clientX, ev.clientY);
    });
  }

  for (const id of ['list', 'tabs']) {
    $(id).addEventListener('click', (ev) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-sid]'));
      if (!el || !el.dataset.sid) return;
      // The cross on a tab: close without choosing it (t171).
      if (/** @type {HTMLElement} */ (ev.target).closest('[data-close]')) {
        ev.stopPropagation();
        const tab = tabs.get(el.dataset.sid);
        if (tab) closeTab(tab);
        return;
      }
      show(el.dataset.sid);
    });
  }

  // Many tabs (t1072), as in Orca and browsers: the strip scrolls with the wheel (the vertical wheel scrolls sideways), edges with tabs behind them fade,
  // and the chosen tab is in the visible part of the strip and the list on the left. We scroll by scrollLeft/scrollTop ourselves: scrollIntoView would move the window too.
  let revealed = '';
  /** Bring the chosen tab into the visible part when it or the tab count changed; other redraws do not touch the person's scroll. @param {number} n */
  function revealActive(n) {
    const key = `${active}|${n}`;
    if (key !== revealed) {
      revealed = key;
      for (const [id, across] of /** @type {[string, boolean][]} */ ([['tabs', true], ['list', false]])) {
        const box = $(id);
        const el = /** @type {HTMLElement | null} */ (box.querySelector('.on[data-sid]'));
        if (el) revealIn(box, el, across);
      }
    }
    tabFades();
  }
  /** @param {HTMLElement} box @param {HTMLElement} el @param {boolean} across */
  function revealIn(box, el, across) {
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // The first row of a group in the list on the left (t2108) stays visible together with the group heading: otherwise choosing the first tab pushes the "Agents" heading off the edge.
    const head = !across && el.previousElementSibling && el.previousElementSibling.classList.contains('grp') ? el.previousElementSibling.getBoundingClientRect() : null;
    const lo = across ? r.left - b.left : (head ? head.top - 6 : r.top) - b.top;
    const hi = across ? r.right - b.right : r.bottom - b.bottom;
    if (lo < 0) box[across ? 'scrollLeft' : 'scrollTop'] += lo;
    else if (hi > 0) box[across ? 'scrollLeft' : 'scrollTop'] += Math.min(hi, lo);
  }
  function tabFades() {
    const box = $('tabs');
    const max = box.scrollWidth - box.clientWidth;
    box.classList.toggle('fade-s', max > 1 && box.scrollLeft > 1);
    box.classList.toggle('fade-e', max > 1 && box.scrollLeft < max - 1);
  }
  $('tabs').addEventListener('wheel', (ev) => {
    const box = $('tabs');
    if (box.scrollWidth <= box.clientWidth || ev.ctrlKey) return;
    const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
    if (!d) return;
    ev.preventDefault();
    box.scrollLeft += ev.deltaMode === 1 ? d * 40 : d;
  }, { passive: false });
  $('tabs').addEventListener('scroll', tabFades, { passive: true });
  addEventListener('resize', tabFades);
  // When a tab is dragged to the edge of the strip or list, it scrolls so the tab can be placed beyond the visible part.
  // While the mouse stays at the edge, scrolling continues by a timer (d136): otherwise the strip would move only on each mouse move.
  /** @type {{ box: HTMLElement, across: boolean, by: number } | null} */
  let edgeRoll = null;
  let edgeTimer = 0;
  const rollEdge = () => {
    if (!edgeRoll || !drag || !drag.on) { clearInterval(edgeTimer); edgeTimer = 0; edgeRoll = null; return; }
    edgeRoll.box[edgeRoll.across ? 'scrollLeft' : 'scrollTop'] += edgeRoll.by;
  };
  document.addEventListener('mousemove', (ev) => {
    if (!drag || !drag.on || !overBox(ev, drag.box)) { edgeRoll = null; return; }
    const box = drag.box;
    const across = box.id === 'tabs';
    const r = box.getBoundingClientRect();
    const p = across ? ev.clientX : ev.clientY;
    const edge = 32;
    const lo = (across ? r.left : r.top) + edge;
    const hi = (across ? r.right : r.bottom) - edge;
    const by = p < lo ? -(lo - p) / 2 : p > hi ? (p - hi) / 2 : 0;
    if (by) box[across ? 'scrollLeft' : 'scrollTop'] += Math.round(by);
    edgeRoll = by ? { box, across, by: Math.round(by) } : null;
    if (edgeRoll && !edgeTimer) edgeTimer = window.setInterval(rollEdge, 30);
  }, true);

  // Reordering tabs with the mouse (t211): a tab can be dragged in the list on the left and in the top strip, and both share one order (ordered()).
  // Terminals stand in the tabs table in display order and are written to the tabs file (term.reorder); site tabs keep a place pos,
  // which the browser plugin saves itself when it sees a redraw (onChange). A click without a move (below DRAG_MIN) works as before.
  // In a layout (t408) the same tab can be dropped onto a part: the part is highlighted, the tab goes there, and the one that was there goes to its old place.
  // The label is dragged, not the part itself, as in Orca: text selection in a terminal and clicks on a page do not start a drag.
  const DRAG_MIN = 6;
  /** @type {{ sid: string, box: HTMLElement, x: number, y: number, on: boolean, at: number, part: number, parted: boolean } | null} */
  let drag = null;
  let dragged = false;
  const dragMarks = () => { for (const el of document.querySelectorAll('.ins-before, .ins-after, .drag-src')) el.classList.remove('ins-before', 'ins-after', 'drag-src'); };
  /**
   * Where a tab will land: a place index from 0 to the tab count (a place means before the tab with that index).
   * @param {MouseEvent} ev @param {HTMLElement | undefined} [box] the strip where the drag began; without it, taken from drag
   */
  const dropAt = (ev, box = drag?.box) => {
    if (!box) return 0;
    const horizontal = box.id === 'tabs';
    // The list on the left is in groups (t2108): it holds group headings and "In background" rows, and "Pages" come after "Agents".
    // The place is the ordered() index of the row before which the tab was released; below all rows it is after the last visible row.
    const keys = ordered().map((x) => x.sid);
    const els = /** @type {HTMLElement[]} */ ([...box.querySelectorAll(':scope > [data-sid]')]).filter((el) => el.offsetParent);
    const i = els.findIndex((el) => { const r = el.getBoundingClientRect(); return (horizontal ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2); });
    // At the junction of groups (under the last "Agents" row, above the first "Pages" row) the place is right after the row above: otherwise the tab would land
    // before the first page of the overall order, which may stand earlier, and nothing would move in the group.
    if (i > 0 && els[i].dataset.g !== els[i - 1].dataset.g) return keys.indexOf(els[i - 1].dataset.sid || '') + 1;
    if (i >= 0) return Math.max(0, keys.indexOf(els[i].dataset.sid || ''));
    return els.length ? keys.indexOf(els[els.length - 1].dataset.sid || '') + 1 : keys.length;
  };
  /** The line for place at in the strip or list box: before the tab with that ordered() index, and after the last one for the final place. @param {HTMLElement} box @param {number} at */
  const markAt = (box, at) => {
    const keys = ordered().map((x) => x.sid);
    const pick = (/** @type {string} */ sid) => /** @type {HTMLElement | null} */ (box.querySelector(`:scope > [data-sid="${CSS.escape(sid)}"]`));
    const el = at < keys.length ? pick(keys[at]) : null;
    if (el) el.classList.add('ins-before');
    else if (keys.length) { const last = pick(keys[Math.min(at, keys.length) - 1] || ''); if (last) last.classList.add('ins-after'); }
  };
  /** The mouse is over the strip box (#tabs or #list). @param {MouseEvent} ev @param {HTMLElement} box */
  const overBox = (ev, box) => { const r = box.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right && ev.clientY >= r.top && ev.clientY < r.bottom; };
  /** @param {string} sid @param {number} at */
  function moveTab(sid, at) {
    const keys = ordered().map((x) => x.sid);
    const from = keys.indexOf(sid);
    if (from < 0) return;
    keys.splice(from, 1);
    keys.splice(at > from ? at - 1 : at, 0, sid);
    if (keys.every((k, i) => k === ordered()[i].sid)) return;
    const all = new Map(tabs);
    tabs.clear();
    for (const k of keys) if (!all.get(k).page) tabs.set(k, all.get(k));
    keys.forEach((k, i) => { const x = all.get(k); if (x.page) { x.pos = i; tabs.set(k, x); } });
    render();
    const order = keys.filter((k) => !all.get(k).page && !k.startsWith('-'));
    t.term.reorder(order).then((r) => { if (r && r.error) t.log(`порядок вкладок не сохранён: ${r.error}`); });
  }
  document.addEventListener('mousedown', (ev) => {
    // The previous release may not have arrived (it happened outside the window): a new press, with any button, cancels that drag.
    if (drag && drag.on) endDrag(false);
    drag = null;
    if (ev.button !== 0) return;
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('#list .term, #tabs .tab'));
    if (!el || !el.dataset.sid || /** @type {HTMLElement} */ (ev.target).closest('[data-close]')) return;
    drag = { sid: el.dataset.sid, box: /** @type {HTMLElement} */ (el.parentElement), x: ev.clientX, y: ev.clientY, on: false, at: -1, part: -1, parted: false };
  }, true);
  document.addEventListener('mousemove', (ev) => {
    if (!drag) return;
    // The left button is no longer pressed (released outside the window and came back): the drag is cancelled at once, with no swap.
    if (!(ev.buttons & 1)) { endDrag(false); return; }
    if (!drag.on) {
      if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < DRAG_MIN) return;
      drag.on = true;
      document.body.classList.add('dragging');
    }
    dragMarks();
    for (const el of document.querySelectorAll(`#list [data-sid="${drag.sid}"], #tabs [data-sid="${drag.sid}"]`)) el.classList.add('drag-src');
    drag.part = partUnder(ev);
    markPart(drag.part);
    if (drag.part >= 0) { drag.parted = true; return; }
    // Back in the strip: reordering in it works again. If it was over the parts and then left outside the strip, the person changed their mind: the tab order does not change.
    if (overBox(ev, drag.box)) drag.parted = false;
    if (drag.parted) return;
    drag.at = dropAt(ev);
    markAt(drag.box, drag.at);
    // The same places in another spot on the screen: the line is visible there too.
    markAt($(drag.box.id === 'tabs' ? 'list' : 'tabs'), drag.at);
  }, true);
  /** @param {boolean} apply @param {MouseEvent} [ev] the release: the target is taken from its point, not from the last move */
  const endDrag = (apply, ev) => {
    const d = drag;
    drag = null;
    if (!d || !d.on) return;
    document.body.classList.remove('dragging');
    dragMarks();
    markPart(-1);
    dragged = true;
    setTimeout(() => { dragged = false; }, 80);
    if (apply && ev) {
      // A release outside the window is a cancel. The layout may have changed after the last move, so the part and place are found again.
      if (ev.clientX < 0 || ev.clientY < 0 || ev.clientX >= innerWidth || ev.clientY >= innerHeight) return;
      d.part = partUnder(ev);
      if (d.part < 0 && overBox(ev, d.box)) d.parted = false;
      if (d.part < 0 && !d.parted) d.at = dropAt(ev, d.box);
    }
    if (apply && d.part >= 0) dropInPart(d.sid, d.part);
    else if (apply && !d.parted) moveTab(d.sid, d.at);
  };
  /** The layout part under the mouse; -1 means not over parts or there is no layout. @param {MouseEvent} ev */
  function partUnder(ev) {
    if (!lay) return -1;
    const r = $('panes').getBoundingClientRect();
    if (!r.width || !r.height) return -1;
    return L.partAt(lay.kind, lay.fr, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
  }
  /** Highlight of part j, where the tab will land; -1 clears it. @param {number} j */
  function markPart(j) {
    let el = /** @type {HTMLElement | null} */ ($('panes').querySelector(':scope > .ldrop'));
    if (j < 0 || !lay) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'ldrop'; $('panes').appendChild(el); }
    el.dataset.part = String(j);
    L.put(el, L.rects(lay.kind, lay.fr)[j], 0);
  }
  /**
   * A tab was dropped onto part j (t408). If it was visible in another part, the tabs swap places; if not, it takes j in place of the previous one.
   * Only the place and visibility of panes change; the panes and pages themselves are not recreated. Terminals are fitted once, after the swap.
   * @param {string} sid @param {number} j
   */
  function dropInPart(sid, j) {
    if (!lay || !tabs.has(sid) || j < 0 || j >= lay.parts.length) return;
    const from = lay.parts.indexOf(sid);
    if (from === j) { show(sid); return; }
    const other = lay.parts[j];
    if (from >= 0) lay.parts[from] = other;
    lay.parts[j] = sid;
    if (restoring) { const k = restoring[j]; restoring[j] = null; if (from >= 0) restoring[from] = other ? null : k; }
    t.log(`раскладка: вкладка ${sid} перенесена в часть ${j + 1}${from >= 0 ? `, ${other || 'пустая часть'} — в часть ${from + 1}` : ''}`);
    show(sid);
    const o = from >= 0 && other ? tabs.get(other) : null;
    if (o && o.x) o.x.fit();
  }
  document.addEventListener('mouseup', (ev) => { if (ev.button === 0) endDrag(true, ev); }, true);
  window.addEventListener('blur', () => endDrag(false));
  // Esc during a drag cancels it: neither the order nor the parts change.
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !drag || !drag.on) return;
    ev.preventDefault();
    ev.stopPropagation();
    endDrag(false);
  }, true);
  // The click that ended a drag neither chooses nor closes the tab.
  document.addEventListener('click', (ev) => { if (dragged) { ev.stopPropagation(); ev.preventDefault(); } }, true);

  /**
   * A new terminal of kind kind, as a tab, switched to at once. The reply is { session } or { error }.
   * opts are the tab parameters: { agent } for a Claude agent item (t251), { kind, args, ... } from a plugin (host.openTab, t253).
   * With fromPlugin the error goes to the plugin, not to a window tab. With focus false the tab goes into the strip and the chosen one stays (t706).
   * If not from a plugin, a person opened the tab: human: true, and the core uses it to take the project setting "no permission questions"; bypass is a menu item (t851).
   * @param {string} kind @param {any} [opts] @param {boolean} [fromPlugin] @param {boolean} [focus] @param {boolean} [bypass]
   */
  async function create(kind, opts, fromPlugin, focus, bypass) {
    creating++;
    try {
      const { cols, rows } = size();
      const r = await t.term.create(kind, cols, rows, fromPlugin ? opts : { ...opts, human: true, ...(bypass ? { bypass: true } : {}) });
      if (r.error) {
        t.log(`не открыл ${kind}: ${r.error}`);
        if (fromPlugin) return r;
        // Its own "Error" tab (t1211, d158): as a line in someone else's active tab the error got lost among its output.
        errorTab(r.error);
        return r;
      }
      addTab(r.session);
      if (focus === false && active) render(); else show(r.session.sid);
      return r;
    } finally {
      creating--;
      if (!creating && !syncing && dirty) { dirty = false; syncSoon(); }
    }
  }
  // The "+" menu (t199) at the end of the tab strip. The items live in the DOM even when the menu is closed (hidden): the ids addClaude, addCodex, addShell
  // and the plugin items (host.addButton) stay the same. Choosing an item, Esc and a click outside close the menu.
  const menu = $('adds');
  const plus = $('plus');
  // Claude agents (t291): one "Agents >" item; their list opens on a click on it, beside the menu. It closes together with the menu.
  const agentsItem = $('addAgents');
  const agentsList = $('addsAgents');
  const closeAgents = () => { agentsList.hidden = true; agentsItem.classList.remove('open'); };
  /** What the menu is opened from: the "+" button or the "Other >" button of an empty window (t360). */
  let menuAt = plus;
  // "+ New tab" at the top of the left column (t2108) opens the same full menu as "+".
  const newTab = $('newTab');
  const closeMenu = () => { menu.classList.remove('open', 'rest'); plus.classList.remove('open'); newTab.classList.remove('open'); closeAgents(); };
  /** at is what to open it from. For "Other >" the menu has no Claude, Codex or Terminal (the rest class): they stand next to it as buttons (t360). */
  const openMenu = (/** @type {HTMLElement} */ at = plus) => {
    menuAt = at;
    const r = at.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.classList.toggle('rest', at !== plus && at !== newTab);
    menu.classList.add('open');
    // By the real menu width and no closer to the edge than the project frame (d196): in a narrow window the "+" stands right at the frame.
    const e = Math.max(4, parseFloat(getComputedStyle(document.body).paddingRight) || 0);
    menu.style.left = `${Math.max(e, Math.min(r.left, window.innerWidth - menu.offsetWidth - e))}px`;
    plus.classList.toggle('open', at === plus);
    newTab.classList.toggle('open', at === newTab);
    { const ce = document.getElementById('addCompanion'); if (ce) ce.hidden = !roadmapOn(); }
    { const he = document.getElementById('addHistory'); if (he) { he.hidden = true; t.projects.canHistory(p.id).then((/** @type {any} */ h) => { he.hidden = !h; }, () => {}); } }
    refreshAgents();
  };
  plus.onclick = (ev) => { ev.stopPropagation(); if (menu.classList.contains('open') && menuAt === plus) closeMenu(); else openMenu(); };
  newTab.onclick = (ev) => { ev.stopPropagation(); if (menu.classList.contains('open') && menuAt === newTab) closeMenu(); else openMenu(newTab); };
  document.addEventListener('mousedown', (ev) => { if (menu.classList.contains('open') && !menu.contains(/** @type {Node} */ (ev.target)) && !menuAt.contains(/** @type {Node} */ (ev.target))) closeMenu(); }, true);
  window.addEventListener('blur', closeMenu);
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && menu.classList.contains('open')) { ev.preventDefault(); ev.stopPropagation(); closeMenu(); refocus(); } }, true);
  /** A menu item: an icon and a name; choosing it closes the menu. @param {HTMLElement} el @param {() => void} fn */
  const wireItem = (el, fn) => {
    const text = [...el.childNodes].find((n) => n.nodeType === 3 && /\S/.test(n.nodeValue || '')) || document.createTextNode(el.textContent || '');
    el.innerHTML = `${svg(el.dataset.icon || 'plus', el.dataset.color || (window.Theme && Theme.color('muted')) || '#8D91A5', 16)}<span></span>`;
    const label = /** @type {HTMLElement} */ (el.lastElementChild);
    label.append(text);
    if (el.dataset.i18n) { label.dataset.i18n = el.dataset.i18n; el.removeAttribute('data-i18n'); }
    el.onclick = () => { closeMenu(); fn(); };
  };
  wireItem($('addClaude'), () => create('claude'));
  // "Claude without permission questions" (t851) goes right under "Claude": a tab with --dangerously-skip-permissions, shown in the strip with a lightning icon.
  {
    const el = document.createElement('div');
    el.className = 'item';
    el.id = 'addClaudeBypass';
    el.dataset.icon = 'bolt';
    el.dataset.color = '#2091F6';
    el.dataset.i18n = 'page.claudeBypass';
    el.textContent = I18n.t('page.claudeBypass', 'Claude без вопросов о разрешениях');
    $('addClaude').after(el);
    wireItem(el, () => create('claude', undefined, false, true, true));
  }
  // "Claude Agent · credits" (t1357) goes under Claude: a tab on API credits, only when a key is set ("Settings" > "API credits").
  // Whether a key exists is checked each time the menu opens (refreshAgents).
  {
    const el = document.createElement('div');
    el.className = 'item';
    el.id = 'addCredits';
    el.dataset.icon = 'bot';
    el.dataset.color = '#20A98C';
    el.dataset.i18n = 'page.credits';
    el.textContent = I18n.t('page.credits', 'Claude Agent · кредиты');
    el.hidden = true;
    $('addClaudeBypass').after(el);
    wireItem(el, () => create('credits'));
  }
  wireItem($('addCodex'), () => create('codex'));
  wireItem($('addShell'), () => create('shell'));
  // "Companion session..." (t1486) goes under Terminal: the topic is asked in a dialog, the agent in a short menu; the tab is opened by the "Roadmap" plugin.
  // The item is visible only when the plugin is loaded (openMenu).
  {
    const el = document.createElement('div');
    el.className = 'item';
    el.id = 'addCompanion';
    el.dataset.icon = 'message';
    el.dataset.color = '#9B7BEA';
    el.dataset.i18n = 'page.companion';
    el.textContent = I18n.t('page.companion', 'Сопутствующая сессия…');
    el.hidden = true;
    $('addShell').after(el);
    wireItem(el, () => { companionAsk().catch((/** @type {any} */ e) => t.log(`сопутствующая сессия не открылась: ${e}`)); });
  }
  // "Turn on change history" (t1678, d374) is the last item of the "+" menu: the menu exists in all themes. It is visible while there is no history (openMenu).
  {
    const el = document.createElement('div');
    el.className = 'item';
    el.id = 'addHistory';
    el.dataset.icon = 'clock';
    el.dataset.color = '#8E8E93';
    el.dataset.i18n = 'projects.history';
    el.textContent = I18n.t('projects.history', 'Включить историю изменений');
    el.hidden = true;
    menu.appendChild(el);
    wireItem(el, async () => {
      const hist = await t.projects.canHistory(p.id).catch(() => false);
      if (hist) await historyAsk(hist); else refocus();
    });
  }
  /** The topic and agent of a companion session, then a call to the plugin (t1486). */
  async function companionAsk() {
    const topic = await D.rename({ title: I18n.t('page.companionTopic', 'Тема сопутствующей сессии'), value: '', max: 64, icon: 'message', color: '#9B7BEA' });
    if (!topic) { refocus(); return; }
    const r0 = plus.getBoundingClientRect();
    const ag = await D.menu(r0.left, r0.bottom + 4, [
      { id: 'main', label: I18n.t('page.companionMainAgent', 'Агент главной сессии'), icon: 'star' },
      { id: 'claude', label: 'Claude', icon: 'bot' },
      { id: 'codex', label: 'Codex', icon: 'terminal' },
    ]);
    if (!ag) { refocus(); return; }
    const r = await t.plugin.call('roadmap', 'companion', topic, ag === 'main' ? '' : String(ag)).catch((/** @type {any} */ e) => ({ error: String(e && e.message || e) }));
    if (r && r.error) t.log(`сопутствующая сессия не открылась: ${r.error}`);
    refocus();
  }
  // "Agents..." (d177): the agent catalogue dialog, to turn agents on and connect new ones without going to "Settings".
  wireItem($('addAgentsDlg'), () => { Dialogs.agents(t).catch((/** @type {any} */ e) => t.log(`окошко «Агенты» не открылось: ${e}`)); });
  // "Browser" in the tab strip (D-7) is the same "+" menu item that the browser plugin adds (addButton('addBrowser')); with no item there is no button.
  $('tbBrowser').onclick = () => { const b = document.getElementById('addBrowser'); if (b) b.click(); };
  wireItem(agentsItem, () => {});
  // An empty window (t360): "What to run?" and the buttons are items of the "+" menu, and there is no second list. Claude, Codex and Terminal are in view;
  // the rest (agents from the system, "Agents >", plugin items) go behind the "Other >" button, which opens the "+" menu itself under it.
  function paintEmpty() {
    const box = $('emptyBtns');
    box.textContent = '';
    for (const id of ['addClaude', 'addCodex', 'addShell']) {
      const item = $(id);
      const b = document.createElement('button');
      b.dataset.for = id;
      b.innerHTML = item.innerHTML;
      b.onclick = () => item.click();
      box.appendChild(b);
    }
    // A menu opened from the previous "Other >" moves to the new button; if no other items are left, it closes.
    const wasMore = menu.classList.contains('open') && menuAt !== plus;
    if (![...menu.querySelectorAll(':scope > .item:not(#addClaude):not(#addCodex):not(#addShell)')].some((el) => !el.hidden)) { if (wasMore) closeMenu(); return; }
    const more = document.createElement('button');
    more.dataset.for = 'more';
    more.textContent = `${I18n.t('page.drugie', 'Другие')} ›`;
    more.onclick = (ev) => { ev.stopPropagation(); if (menu.classList.contains('open') && menuAt === more) closeMenu(); else openMenu(more); };
    box.appendChild(more);
    if (wasMore) menuAt = more;
  }
  // The list opens to the right of the menu; if it does not fit on the right, it goes to the left, and if it does not fit below, it shifts up.
  agentsItem.onclick = (ev) => {
    ev.stopPropagation();
    if (!agentsList.hidden) { closeAgents(); return; }
    agentsList.hidden = false;
    agentsItem.classList.add('open');
    const mr = menu.getBoundingClientRect();
    const w = agentsList.offsetWidth;
    const h = agentsList.offsetHeight;
    agentsList.style.left = `${mr.right + w - 2 > window.innerWidth ? 2 - w : mr.width - 2}px`;
    const e = Math.max(4, parseFloat(getComputedStyle(document.body).paddingBottom) || 0);
    agentsList.style.top = `${Math.max(e - mr.top, Math.min(agentsItem.offsetTop - 7, window.innerHeight - e - h - mr.top))}px`;
  };
  // Agents from the system (t183-B): items for found and enabled ones, after a divider. The PATH search runs asynchronously in the main process (t204),
  // so we call it when the menu opens and on settings.onChanged, not in a loop; only one call runs at a time, and a call that arrives during a search
  // (an agent was enabled) starts another one right after it: otherwise the item would stay on the old list.
  let agentsBusy = false;
  let agentsAgain = false;
  const refreshAgents = async () => {
    if (agentsBusy) { agentsAgain = true; return; }
    agentsBusy = true;
    try {
      if (t.apiKey) { const k = await t.apiKey.get(); $('addCredits').hidden = !(k && k.has); }
      const all = await t.agents.list();
      const want = Array.isArray(all) ? all.filter((a) => a.found && a.enabled && !a.builtin) : [];
      const have = [...menu.querySelectorAll('.item[data-agent]')];
      for (const el of have) if (!want.some((a) => el.dataset.agent === a.id)) el.remove();
      for (const a of want) {
        let el = /** @type {HTMLElement | null} */ (menu.querySelector(`.item[data-agent="${a.id}"]`));
        if (el) { const sp = el.querySelector('span'); if (sp) sp.textContent = a.title; continue; }
        el = document.createElement('div');
        el.className = 'item';
        el.id = `addAgent-${a.id}`;
        el.dataset.agent = a.id;
        el.dataset.icon = 'bot';
        el.dataset.color = '#20A98C';
        el.textContent = a.title;
        wireItem(el, () => create(`agent:${a.id}`));
        $('addsDlgSep').before(el);
      }
      // Named Claude agents (t251): the files ~/.claude/agents and the project .claude\agents, read each time the menu opens.
      // The tab is Claude with --agent <name>; the program does not add a first message, since Claude sends the agent initialPrompt itself.
      // t2028: also the main agents of enabled Claude Code plugins, as an item "plugin:agent", with a tab started with --agent plugin:agent.
      // The order is as the main process returns it: project agents first, then a divider, then system agents (the owner's word, 17.11).
      const named = t.agents.named ? await t.agents.named() : [];
      const wantNamed = Array.isArray(named) ? named : [];
      for (const el of [...agentsList.querySelectorAll('.item[data-claude-agent]')]) if (!wantNamed.some((a) => el.dataset.claudeAgent === a.name)) el.remove();
      let namedSep = /** @type {HTMLElement | null} */ (agentsList.querySelector('#addsAgentsSep'));
      if (!namedSep) { namedSep = document.createElement('div'); namedSep.className = 'sep'; namedSep.id = 'addsAgentsSep'; }
      const nProject = wantNamed.filter((a) => a.source === 'project').length;
      namedSep.remove();
      wantNamed.forEach((a, i) => {
        let el = /** @type {HTMLElement | null} */ (agentsList.querySelector(`.item[data-claude-agent="${CSS.escape(a.name)}"]`));
        const tip = I18n.t('page.claudeAgent', 'Claude, агент {name}{v2}{v3}', { name: a.name, v2: a.source === 'project' ? I18n.t('page.proekt', ' (проект)') : '', v3: a.description ? ` — ${a.description}` : '' });
        if (!el) {
          el = document.createElement('div');
          el.className = 'item';
          el.id = `addClaudeAgent-${a.name}`;
          el.dataset.claudeAgent = a.name;
          el.dataset.icon = 'bot';
          el.dataset.color = '#2091F6';
          el.textContent = a.name;
          const name = a.name;
          wireItem(el, () => create('claude', { agent: name }));
        }
        el.title = tip;
        el.dataset.source = a.source === 'project' ? 'project' : 'user';
        if (a.plugin) el.dataset.plugin = a.plugin; else delete el.dataset.plugin;
        agentsList.appendChild(el);
        // The divider goes after the last project agent, if system agents follow it.
        if (i === nProject - 1 && nProject < wantNamed.length) agentsList.appendChild(/** @type {HTMLElement} */ (namedSep));
      });
      // The "Agents >" item sits where the old strip was: after the agents from the system, before the plugin items. With no agents there is no item.
      agentsItem.hidden = !wantNamed.length;
      if (!wantNamed.length) closeAgents();
      const before = [...menu.querySelectorAll(':scope > .item[data-agent]')].pop() || $('addsSep');
      if (before.nextElementSibling !== agentsItem) before.after(agentsItem);
      $('addsSep').hidden = !menu.querySelector(':scope > .item:not(#addClaude):not(#addCodex):not(#addShell):not([hidden])');
      // The menu items changed, so the "Other >" button of an empty window changes too.
      if (!$('empty').hidden) paintEmpty();
    } catch (e) { t.log(`агенты из системы: ${e}`); } finally { agentsBusy = false; if (agentsAgain) { agentsAgain = false; refreshAgents(); } }
  };
  t.settings.onChanged(() => { refreshAgents(); });
  refreshAgents();

  // The "Layout" menu (t397) is a button after "+": five layouts, presets (shared by all projects, settings.json -> layoutPresets),
  // "Save as preset..." and "Delete preset...". The preset name is asked in our own dialog (Dialogs.rename), not prompt.
  const LAYOUT_NAMES = () => /** @type {Record<string, string>} */ ({
    one: I18n.t('layout.one', 'Одна'), cols2: I18n.t('layout.cols2', '2 колонки'), cols3: I18n.t('layout.cols3', '3 колонки'),
    one2: I18n.t('layout.one2', '1 + 2'), grid4: I18n.t('layout.grid4', '2×2'),
  });
  const presets = () => /** @type {any[]} */ (Array.isArray(/** @type {any} */ (setg).layoutPresets) ? /** @type {any} */ (setg).layoutPresets : []);
  /** "Files" from a preset: the width is the same record as after a drag (right-resize.js); opening and closing are done with the plugin button. @param {any} f */
  function applyFiles(f) {
    const btn = document.getElementById('plugin-files');
    const panel = document.getElementById('plugin-files-panel');
    if (!f || !btn || !panel) return;
    if (f.open && w.RightResize) w.RightResize.set(f.width);
    if (panel.hidden === f.open) btn.click();
  }
  const layoutBtn = $('layoutBtn');
  layoutBtn.onclick = async (ev) => {
    ev.stopPropagation();
    const r = layoutBtn.getBoundingClientRect();
    const names = LAYOUT_NAMES();
    const cur = lay ? lay.kind : 'one';
    const list = presets();
    /** @type {any[]} */
    const items = Object.keys(names).map((k) => ({ id: `k:${k}`, label: names[k], icon: k === cur ? 'check' : 'grid' }));
    if (list.length) items.push('-', ...list.map((x, i) => ({ id: `p:${i}`, label: x.name, icon: 'bookmark' })));
    items.push('-');
    if (lay) items.push({ id: 'save', label: I18n.t('layout.save', 'Сохранить как пресет…'), icon: 'plus' });
    if (list.length) items.push({ id: 'del', label: I18n.t('layout.del', 'Удалить пресет…'), icon: 'trash', danger: true });
    if (items[items.length - 1] === '-') items.pop();
    layoutBtn.classList.add('open');
    const pick = await D.menu(r.left, r.bottom + 4, items);
    layoutBtn.classList.remove('open');
    if (!pick) { refocus(); return; }
    if (pick.startsWith('k:')) { setLayout(pick.slice(2)); return; }
    if (pick.startsWith('p:')) {
      const x = list[Number(pick.slice(2))];
      if (x) { applyFiles(x.files); setLayout(x.kind, x.fr, x.parts); }
      return;
    }
    if (pick === 'save' && lay) {
      const name = await D.rename({ title: I18n.t('layout.name', 'Имя пресета'), value: '' });
      if (name && lay && presets().length >= 20 && !presets().some((y) => y.name === name)) {
        await D.confirm({ title: I18n.t('layout.name', 'Имя пресета'), text: I18n.t('layout.full', 'Пресетов уже 20. Удалите ненужный и сохраните снова.'), ok: I18n.t('layout.fullOk', 'Понятно') });
      } else if (name && lay) {
        const panel = document.getElementById('plugin-files-panel');
        const preset = {
          name, kind: lay.kind, fr: [...lay.fr], parts: lay.parts.map((s) => kindOf(tabs.get(s))),
          files: { open: !!panel && !panel.hidden, width: w.RightResize ? w.RightResize.get() : 350 },
        };
        await SD.change(t, { layoutPresets: [...presets().filter((y) => y.name !== name), preset] });
        t.log(`раскладка: пресет «${name}» сохранён (${lay.kind})`);
      }
      refocus();
      return;
    }
    if (pick === 'del') {
      const del = await D.menu(r.left, r.bottom + 4, list.map((x, i) => ({ id: String(i), label: x.name, icon: 'trash', danger: true })));
      const x = del === null ? null : list[Number(del)];
      if (x && await D.confirm({ title: I18n.t('layout.delTitle', 'Удалить пресет'), text: I18n.t('layout.delAsk', 'Удалить пресет «{name}»?', { name: x.name }), ok: I18n.t('layout.delOk', 'Удалить'), danger: true })) {
        await SD.change(t, { layoutPresets: presets().filter((y) => y.name !== x.name) });
        t.log(`раскладка: пресет «${x.name}» удалён`);
      }
      refocus();
    }
  };

  /**
   * The daemon list of project terminals becomes tabs. New ones are connected, and names and colours are updated.
   * Two updates do not run at once, nor during terminal creation: in both cases one tab would be connected twice.
   * A postponed update runs when what blocked it has finished.
   */
  // Hidden tabs (t1059) have an "in background: N" button after "Layout" (t1076: "+" and "Layout" side by side, t397) and a list with "show" (t1061): otherwise a background agent is not visible in the window.
  // The button is in #tabrow, not in #tabs: the strip has scrolling and an edge mask (t1072). The list is filled by sync, before hidden tabs are filtered out.
  /** @type {{ sid: string, title: string, state: string, kind: string }[]} */
  let bg = [];
  const bgBtn = document.createElement('div');
  bgBtn.id = 'bgBtn';
  bgBtn.hidden = true;
  const bgList = document.createElement('div');
  bgList.id = 'bgList';
  bgList.hidden = true;
  $('layoutBtn').after(bgBtn);
  document.body.append(bgList);
  const bgWord = (/** @type {string} */ s) => (s === 'waiting' ? I18n.t('page.bgWaiting', 'ждёт ответа') : s === 'error' ? I18n.t('page.bgError', 'остановился') : '');
  function paintBg() {
    // The "In background" group on the left (t2108) is drawn in render: if the list changed, redraw.
    if (bgRows !== bg) { bgRows = bg; render(); }
    bgBtn.hidden = !bg.length;
    bgBtn.textContent = I18n.t('page.bgCount', 'в фоне: {n}', { n: bg.length });
    bgBtn.title = I18n.t('page.bgTitle', 'Скрытые вкладки: агенты работают в фоне');
    bgBtn.classList.toggle('ask', bg.some((x) => !!bgWord(x.state)));
    if (!bg.length) bgList.hidden = true;
    if (bgList.hidden) return;
    bgList.innerHTML = bg.map((x) => `<div class="item"><span class="n">${esc(x.title)}</span>${bgWord(x.state) ? `<span class="st">${esc(bgWord(x.state))}</span>` : ''}<button data-sid="${esc(x.sid)}">${esc(I18n.t('page.bgShow', 'показать'))}</button></div>`).join('');
    const r = bgBtn.getBoundingClientRect();
    bgList.style.top = `${Math.round(r.bottom + 4)}px`;
    bgList.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - bgList.offsetWidth - 8)))}px`;
  }
  bgBtn.addEventListener('click', () => { bgList.hidden = !bgList.hidden; bgBtn.classList.toggle('open', !bgList.hidden); paintBg(); });
  bgList.addEventListener('click', async (ev) => {
    const b = /** @type {HTMLElement} */ (ev.target).closest('button[data-sid]');
    if (!b) return;
    const sid = /** @type {HTMLElement} */ (b).dataset.sid || '';
    bgList.hidden = true;
    bgBtn.classList.remove('open');
    const r = await t.term.unhide(sid);
    if (r && r.error) t.log(`вкладка ${sid} из «в фоне» не показана: ${r.error}`);
  });
  document.addEventListener('mousedown', (ev) => {
    if (bgList.hidden || bgList.contains(/** @type {Node} */ (ev.target)) || bgBtn.contains(/** @type {Node} */ (ev.target))) return;
    bgList.hidden = true;
    bgBtn.classList.remove('open');
  });

  // ===== The project window frame (t2108, layout "Project window, P1"), only in the Kermach and Termius Dark themes (frameOn). =====
  // The header has the sections "Projects", "Dashboard", "Tasks", "Automations", "Settings". "Tasks" and "Automations" are rows of their own plugins
  // in the hidden #sideFoot: the caption with a counter is taken from them, and a click goes to them. With no plugin there is no section.
  const hdrNav = $('hdrNav');
  /** @param {string} id @param {() => void} fn */
  const navItem = (id, fn) => {
    const el = document.createElement('div');
    el.id = id;
    el.onclick = fn;
    hdrNav.append(el);
    return el;
  };
  const navProjects = navItem('hdrProjects', () => { t.projects.window().then((/** @type {any} */ r) => { if (r && r.error) t.log(`окно «Проекты» не открыто: ${r.error}`); }, () => {}); });
  const navDash = navItem('hdrDash', () => { t.plugin.call('dashboard', 'dashboard:open'); });
  const navTasks = navItem('hdrTasks', () => { const r = document.getElementById('plugin-tasks'); if (r) r.click(); });
  const navAuto = navItem('hdrAuto', () => { const r = document.getElementById('plugin-automations'); if (r) r.click(); });
  const navSet = navItem('hdrSet', () => SD.settings(t));
  /** A plugin row caption on one line, such as "Tasks · 3" or "Automations · 2 ●" (Russian words in the UI). @param {HTMLElement | null} r */
  const rowText = (r) => (r ? (r.textContent || '').replace(/\s+/g, ' ').trim() : '');
  function paintNav() {
    navProjects.textContent = I18n.t('page.hdrProjects', 'Проекты');
    navProjects.hidden = !(t.projects && t.projects.window);
    navDash.textContent = I18n.t('projects.dash', 'Дашборд');
    navDash.hidden = !(t.plugin && t.plugin.call);
    for (const [el, id] of /** @type {[HTMLElement, string][]} */ ([[navTasks, 'plugin-tasks'], [navAuto, 'plugin-automations']])) {
      const r = document.getElementById(id);
      el.hidden = !r || r.hidden;
      el.textContent = rowText(r);
      // The "there is an unviewed run" dot of a plugin row (t252) has no text, so rowText loses it: append it to the header section (t2113).
      if (r && r.querySelector('.dot')) { const d = document.createElement('span'); d.className = 'dot'; d.title = I18n.t('page.navNew', 'есть новый результат'); d.style.cssText = 'display:inline-block;width:6px;height:6px;border-radius:3px;background:var(--accent);margin-left:6px;vertical-align:middle'; el.append(d); }
    }
    navSet.textContent = I18n.t('dialogs.nastroyki', 'Настройки');
  }
  // A timer, not a frame (t2113): a hidden or minimised window has no frames, so the header would stay without a section until the window is shown.
  /** @type {ReturnType<typeof setTimeout> | 0} */ let navTimer = 0;
  new MutationObserver(() => { if (!navTimer) navTimer = setTimeout(() => { navTimer = 0; paintNav(); paintR(); }, 0); })
    .observe($('sideFoot'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

  // The right panel: tabs "Roadmap / Files / History / Git", one panel at a time. A tab clicks the row of its plugin
  // (for Git, its row in the bottom line of the window), and other open panels are closed by their own rows: the plugins were not changed.
  // The remaining panel rows (Credits, Prompts, Stream scene, the person's plugins) go into "...". "Expand" makes the panel wider (the rwide class), and "Close" closes all panels.
  const rtabs = $('rtabs');
  const RT = /** @type {[string, string, string][]} */ ([
    ['plugin-roadmap', 'page.rtRoadmap', 'Роадмап'], ['plugin-files', 'page.rtFiles', 'Файлы'], ['plugin-history', 'page.rtHistory', 'История'], ['plugin-git', 'page.rtGit', 'Git'],
  ]);
  const NAV_ROWS = new Set(['plugin-tasks', 'plugin-automations']);
  /** The panel last opened by a tab; the "Panel" button above the terminal opens it. */
  let lastOp = 'plugin-roadmap';
  const openPanels = () => /** @type {HTMLElement[]} */ ([...$('right').children]).filter((c) => !c.hidden && c.id.endsWith('-panel'));
  /** @param {string} op the id of the row that opens the panel */
  function showPanel(op) {
    lastOp = op;
    for (const pn of openPanels()) if (pn.id !== `${op}-panel`) { const o = document.getElementById(pn.id.slice(0, -6)); if (o) o.click(); }
    const pn = document.getElementById(`${op}-panel`);
    if (!pn || pn.hidden || !pn.parentElement || pn.parentElement.id !== 'right') { const o = document.getElementById(op); if (o) o.click(); }
  }
  function closePanels() {
    document.documentElement.classList.remove('rwide');
    for (const pn of openPanels()) { const o = document.getElementById(pn.id.slice(0, -6)); if (o) o.click(); }
  }
  /** The panel tab caption: the plugin row without counters; for Git it is the word "Git" (its row shows a branch and a change count). @param {[string, string, string]} e */
  const rtLabel = (e) => (e[0] === 'plugin-git' ? I18n.t(e[1], e[2]) : rowText(document.getElementById(e[0])).split(' · ')[0].replace(/[\s●\d]+$/, '') || I18n.t(e[1], e[2]));
  /** The tab strip width without squeezing (t2120): how much it needs for everything to fit with the usual padding. 0 means there is no strip. */
  let rtNeed = 0;
  /** The line on the left of the panel (border-left, t2143): the tab strip runs from it to the right edge of the panel. */
  const RT_LINE = 1;
  // The right panel width at which the tab strip fits without squeezing (t2120): Git fits the panel to the names and does not shrink it below this.
  /** @type {any} */ (window).RTabsNeed = () => (rtabs.hidden || !rtNeed ? 0 : rtNeed + RT_LINE);
  /** The tab strip markup currently in #rtabs (t2130): if it is the same, do not rebuild or measure again. */
  let rtHtml = '';
  /** The panel place and markup at the last placeR measurement (t2130). */
  let rtPlaced = '';
  /** The caption of the "Panel" button at the last write (t2130): write to the DOM only when it differs. */
  let rsKey = '';
  function placeR() {
    if (rtabs.hidden) return;
    const r = $('right').getBoundingClientRect();
    // If the place and tabs are the same as at the last measurement, the width is the same and there is nothing to measure (t2130): measuring the strip makes the window
    // recalculate the layout in the middle of a tab switch, and then once more before the frame.
    // The theme and zoom are in the key: the tab font may have changed at the same panel width.
    const placed = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${document.documentElement.dataset.ui},${devicePixelRatio}|${rtHtml}`;
    if (placed === rtPlaced) return;
    rtPlaced = placed;
    rtabs.style.left = `${Math.round(r.left) + RT_LINE}px`;
    rtabs.style.top = `${Math.round(r.top)}px`;
    rtabs.style.width = `${Math.max(0, Math.round(r.width) - RT_LINE)}px`;
    // If it does not fit (the person narrowed the panel, t2120), first the tab padding goes from 8 to 4 px, then the captions get an ellipsis.
    // The "... ⤢ x" icons are never squeezed: without "x" the panel cannot be closed.
    const tabsEl = /** @type {HTMLElement[]} */ ([...rtabs.querySelectorAll(':scope > [data-op]')]);
    for (const t of tabsEl) t.style.cssText = '';
    // The sum of the children widths, not scrollWidth: when everything fits, the .sp spacer stretches and scrollWidth equals the strip width.
    const cs = getComputedStyle(rtabs);
    const kids = /** @type {HTMLElement[]} */ ([...rtabs.children]).filter((k) => !k.classList.contains('sp'));
    const need = Math.ceil(kids.reduce((s, k) => s + k.getBoundingClientRect().width, 0) + (parseFloat(cs.columnGap) || 0) * rtabs.children.length
      + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0));
    const room = rtabs.clientWidth;
    if (need !== rtNeed) {
      rtNeed = need;
      dispatchEvent(new Event('kermach:rtabs'));
      // On this event Git changes the panel width at once (t2136): room is already the old one, while ResizeObserver arrives only with a frame,
      // which in a hidden window takes a second. If the panel has another width, place the strip again; need now equals rtNeed, so there is no second event.
      if ($('right').getBoundingClientRect().width !== r.width) { placeR(); return; }
    }
    if (need <= room || !tabsEl.length) return;
    const pad = Math.max(4, 8 - Math.ceil((need - room) / (2 * tabsEl.length)));
    for (const t of tabsEl) t.style.padding = `0 ${pad}px`;
    if (rtabs.scrollWidth <= room) return;
    for (const t of tabsEl) { t.style.minWidth = '0'; t.style.overflow = 'hidden'; t.style.textOverflow = 'ellipsis'; t.style.display = 'block'; t.style.lineHeight = '26px'; if (!t.title) t.title = t.textContent || ''; }
  }
  function paintR() {
    const right = $('right');
    const on = frameOn() && !right.hidden;
    const have = RT.filter((e) => document.getElementById(e[0]));
    const rs = $('rightShow');
    rs.hidden = !frameOn() || !right.hidden || !have.length;
    // The "N waiting for an answer" icon of the "History" row (t1117) lives in the hidden #sideFoot row, so a copy of the icon is shown: on "Panel" while the panel is closed,
    // and on the "History" tab when it is open (t2113). A click on the copy is a click on the icon itself: the panel switches to "Waiting for me".
    const hb = /** @type {HTMLElement | null} */ (document.querySelector('#plugin-history .wn'));
    const hbHtml = hb && !hb.hidden && hb.textContent ? `<span class="wn" title="${esc(hb.title)}" style="margin-left:6px;min-width:16px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:8px;background:var(--wait-badge);color:#111;font-size:10.5px;font-weight:600;line-height:16px;text-align:center;cursor:pointer">${esc(hb.textContent)}</span>` : '';
    // paintR is called on every tab switch on the left (render -> paintFrame) and on every change in #right and #sideFoot.
    // If nothing changed, do not touch the DOM (t2130): otherwise each write makes the window recalculate styles and layout.
    const rsText = I18n.t('page.rightShow', 'Панель');
    const rsTitle = I18n.t('page.rightShowTitle', 'Открыть правую панель: Роадмап, Файлы, История, Git');
    if (rsKey !== rsText + rsTitle + hbHtml) {
      rsKey = rsText + rsTitle + hbHtml;
      rs.textContent = rsText;
      rs.title = rsTitle;
      if (hbHtml) rs.insertAdjacentHTML('beforeend', hbHtml);
    }
    rtabs.hidden = !on;
    // If the panel is closed, remove the panel tabs (t2113): otherwise the hidden #rtabs kept captions in the previous language.
    if (!on) {
      document.documentElement.classList.remove('rwide');
      if (rtHtml) { rtabs.innerHTML = ''; rtHtml = ''; }
      // Forget the measurement too (t2136): when Git is opened again it measures the panel while the strip is hidden, so a new width event is needed;
      // and new markup without squeeze styles must not match the previous measurement.
      rtNeed = 0; rtPlaced = '';
      return;
    }
    const open = new Set(openPanels().map((x) => x.id));
    const wide = document.documentElement.classList.contains('rwide');
    const html = have.map((e) => `<div data-op="${e[0]}"${open.has(`${e[0]}-panel`) ? ' class="on"' : ''}>${esc(rtLabel(e))}${e[0] === 'plugin-history' ? hbHtml : ''}</div>`).join('')
      + `<div class="ic" data-act="more" title="${esc(I18n.t('page.more', 'Ещё'))}">⋯</div><div class="sp"></div>`
      + `<div class="ic" data-act="wide" title="${esc(wide ? I18n.t('page.rtNarrow', 'Свернуть панель') : I18n.t('common.maximize', 'Развернуть'))}">${wide ? '⤡' : '⤢'}</div>`
      + `<div class="ic" data-act="close" title="${esc(I18n.t('common.close', 'Закрыть'))}">×</div>`;
    // The same markup means the strip and its width are unchanged; if the panel place shifted, ResizeObserver and resize catch it (below).
    if (html === rtHtml) return;
    rtHtml = html;
    rtabs.innerHTML = html;
    placeR();
  }
  rtabs.addEventListener('click', async (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).closest('.wn')) { const b = /** @type {HTMLElement | null} */ (document.querySelector('#plugin-history .wn')); if (b) { b.click(); return; } }
    const el =/** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-op], [data-act]'));
    if (!el) return;
    if (el.dataset.op) { showPanel(el.dataset.op); return; }
    const act = el.dataset.act;
    if (act === 'close') closePanels();
    else if (act === 'wide') { document.documentElement.classList.toggle('rwide'); paintR(); fitVisible(); }
    else if (act === 'more') {
      const rows = /** @type {HTMLElement[]} */ ([...$('sideFoot').children]).filter((r) => r.id && !r.hidden && !NAV_ROWS.has(r.id) && !RT.some((e) => e[0] === r.id));
      if (!rows.length) return;
      const r = el.getBoundingClientRect();
      const pick = await D.menu(r.left, r.bottom + 4, rows.map((x) => ({ id: x.id, label: rowText(x), icon: 'grid' })));
      const row = pick ? document.getElementById(pick) : null;
      if (row) row.click(); else refocus();
    }
  });
  $('rightShow').onclick = (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).closest('.wn')) { const b = /** @type {HTMLElement | null} */ (document.querySelector('#plugin-history .wn')); if (b) { b.click(); return; } }
    showPanel(document.getElementById(lastOp) ? lastOp : (RT.find((e) => document.getElementById(e[0])) || RT[0])[0]);
  };
  /** @type {ReturnType<typeof setTimeout> | 0} */ let rTimer = 0;
  const paintRSoon = () => { if (!rTimer) rTimer = setTimeout(() => { rTimer = 0; paintR(); }, 0); };
  new MutationObserver(paintRSoon).observe($('right'), { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  new ResizeObserver(placeR).observe($('right'));
  addEventListener('resize', placeR);
  // The font finished loading, so the caption width differs at the same panel place: measure again (t2130).
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { rtPlaced = ''; placeR(); });
  // A theme changes the tab font through variables (--fs-btn) at the same markup and panel width: measure again (t2136).
  if (w.Theme && w.Theme.onChange) w.Theme.onChange(() => { rtPlaced = ''; render(); placeR(); });
  new MutationObserver(() => { rtPlaced = ''; render(); placeR(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });

  // The line above the terminal: a colour dot, the name, "· state"; "Layout: single ▾" is the same #layoutBtn button; "..." is the tab menu (like a right click).
  const tabMore = $('tabMore');
  tabMore.onclick = async (ev) => {
    ev.stopPropagation();
    const x = tabs.get(active);
    if (!x) return;
    const r = tabMore.getBoundingClientRect();
    tabMore.classList.add('open');
    try { await tabMenu(x, r.left, r.bottom + 4); } finally { tabMore.classList.remove('open'); }
  };
  const lt = document.createElement('span');
  lt.className = 'lt';
  layoutBtn.append(lt);

  // A group heading collapses its group; "show" on an "In background" row does the same as in the list of the "in background: N" button (t1061).
  $('list').addEventListener('click', async (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const g = /** @type {HTMLElement | null} */ (target.closest('.grp'));
    if (g && g.dataset.grp) {
      grpOff[g.dataset.grp] = !grpOff[g.dataset.grp];
      localStorage.setItem('kermach.grpOff', JSON.stringify(grpOff));
      render();
      return;
    }
    const b = /** @type {HTMLElement | null} */ (target.closest('[data-bgsid]'));
    if (b && b.dataset.bgsid) {
      const r = await t.term.unhide(b.dataset.bgsid);
      if (r && r.error) t.log(`вкладка ${b.dataset.bgsid} из «В фоне» не показана: ${r.error}`);
    }
  });

  paintFrame = () => {
    const x = active ? tabs.get(active) : undefined;
    const k = x ? stateOf(x) : '';
    $('curTab').innerHTML = x ? `<i style="background:${tabColor(x)}"></i><b>${esc(x.title)}</b>${k ? `<span>· ${esc(STATES[k].word)}</span>` : ''}` : '';
    lt.textContent = `${I18n.t('layout.title', 'Раскладка')}: ${String(LAYOUT_NAMES()[lay ? lay.kind : 'one'] || '').toLowerCase()} ▾`;
    paintNav();
    paintR();
  };
  paintFrame();

  let syncing = false;
  /** When the last list request went out; the syncSoon pause is counted from it. */
  let lastSync = 0;
  async function sync() {
    if (creating || syncing) { dirty = true; return; }
    syncing = true;
    lastSync = Date.now();
    try {
      const r = await t.term.list();
      if (r.error) { t.log(`список терминалов не получен: ${r.error}`); return; }
      // The window does not receive hidden terminal tabs (t1059): the plugin will show them (ctx.showTab), and then the snapshot brings the whole history.
      bg = r.sessions.filter((/** @type {any} */ s) => s.hidden && !tabs.has(s.sid) && s.alive !== false).map((/** @type {any} */ s) => ({ sid: s.sid, title: String(s.title || s.sid), state: String(s.state || ''), kind: String(s.kind || '') }));
      paintBg();
      for (const s of r.sessions) if (s.hidden || s.alive === false) hiding.delete(s.sid);
      r.sessions = r.sessions.filter((/** @type {any} */ s) => (!s.hidden || tabs.has(s.sid)) && !hiding.has(s.sid));
      // The list was received, so the link exists. A tab that is not in the list (the daemon restarted) is finished; the others are normal again.
      const have = new Set(r.sessions.map((/** @type {any} */ s) => s.sid));
      // On a lost link the main process dropped the window output subscriptions (terminals.js, subs.clear), so tabs that were "no link" connect again (t150).
      const relink = new Set();
      for (const tab of tabs.values()) if (tab.lost) { tab.lost = false; if (!tab.page && !have.has(tab.sid)) tab.alive = false; else if (tab.x) relink.add(tab.sid); }
      for (const s of r.sessions) {
        if (closing.has(s.sid)) continue;
        const had = tabs.get(s.sid);
        if (had) {
          // The agent finished in a tab being looked at (t1470): the "not looked at" mark is not needed.
          if (had.sid === active && s.state === 'done' && had.state !== 'done') markSeen();
          had.title = s.title; had.color = colorOf(s.color); had.icon = s.icon; had.state = String(s.state || ''); had.connecting = !!s.connecting; had.runs = String(s.runs || ''); had.pics = !!s.pics; had.claudeSessionId = s.claudeSessionId; had.codexSessionId = s.codexSessionId; had.bypass = !!s.bypass; had.warm = !!s.warm; had.warmLast = s.warmLast; had.stateAt = String(s.stateAt || ''); if (s.warmLast && s.warmLast.how === 'sent') had.warmSentAt = Math.max(had.warmSentAt || 0, Number(s.warmLast.at) || 0); had.ctxWin = String(s.ctxWin || ''); had.ctxRun = String(s.ctxRun || ''); had.card = !!s.card;
          // The agent was recognised in the terminal after the tab was chosen (t406, review): it was chosen later than the current receiver, so it is now the receiver.
          if (isAgent(had) && lastAgent !== had.sid && recent.lastIndexOf(had.sid) > recent.lastIndexOf(lastAgent)) lastAgent = had.sid;
          // It exited while the window was busy: term:exit already marked the tab, and this is for the case where the event missed the list.
          // A tab from revive first arrived as "connecting" and then failed to start (t778): the reason is marked, as for a new tab below.
          if (s.alive === false) { had.alive = false; if (s.failed && had.failed !== s.notice) { had.failed = s.notice; had.x.notice(s.notice); } }
          // The screen snapshot will land over the old one, so the screen is cleared first, otherwise the history would be doubled.
          else if (relink.has(s.sid)) {
            had.x.term.reset();
            const a = await t.term.attach(s.sid, had.x.term.cols, had.x.term.rows);
            if (a.error) { had.alive = false; had.x.notice(a.error); }
          }
          continue;
        }
        // A new terminal in the list may be the one that create() is creating now: create() will connect it.
        if (creating) { dirty = true; return; }
        const tab = addTab(s);
        // The tab is visible at once, before it connects (t192): a slow terminal does not hold up the others.
        if (s.connecting) tab.connecting = true;
        render();
        // failed means a tab from the file did not start again (terminals.js, pickSaved): it shows "failed to start" with a reason, not "exited" (t349).
        if (!s.alive) { tab.alive = false; if (s.failed) tab.failed = s.notice; tab.x.notice(s.notice); continue; }
        const a = await t.term.attach(s.sid, tab.x.term.cols, tab.x.term.rows);
        if (a.error) { tab.alive = false; tab.x.notice(a.error); }
      }
      // A tab started again arrives under a new id: the "connecting" tab with the old id is replaced by it (t192).
      // The terminal order is as in the list (by file), not by arrival time.
      let swapped = -1;
      /** The layout (t397): parts where a replaced tab stood, as a part index and its key without sid (kind and index, t398). @type {[number, any][]} */
      const swapParts = [];
      /** The tab that took the focused part in place of a replaced one: it gets input focus, as show() gives in "Single" (t399). */
      let focusNew = '';
      // Keys are taken before deletion: the index of a tab among its kind is counted over the strip where all the replaced tabs still stand.
      const keys = new Map([...tabs.keys()].map((sid) => [sid, keyOf(sid)]));
      for (const [sid, tab] of [...tabs]) {
        if (!tab.connecting || have.has(sid)) continue;
        // In a layout the focused part is also found by key: by place in the strip the replacement could be the one that already took a neighbouring part, and focus went there (t398).
        if (lay && lay.parts.includes(sid)) { const k = keys.get(sid); const j = lay.parts.indexOf(sid); lay.parts[j] = ''; swapParts.push([j, k ? { kind: k.kind, n: k.n } : null]); }
        else if (sid === active) swapped = ordered().findIndex((x) => x.sid === sid);
        tab.x.term.dispose();
        tab.pane.remove();
        tabs.delete(sid);
        recent = recent.filter((x) => x !== sid);
        if (sid === active) active = '';
      }
      const byList = new Map(r.sessions.map((/** @type {any} */ s, /** @type {number} */ i) => [s.sid, i]));
      const terms = [...tabs.values()].filter((x) => !x.page).sort((a, b) => (byList.has(a.sid) ? byList.get(a.sid) : 1e9) - (byList.has(b.sid) ? byList.get(b.sid) : 1e9));
      for (const x of terms) { tabs.delete(x.sid); }
      const rest = new Map(tabs);
      tabs.clear();
      for (const x of terms) tabs.set(x.sid, x);
      for (const [k, x] of rest) tabs.set(k, x);
      // A tab requested by the main part of a plugin (term:show, t253) arrived in the list: switch to it.
      if (wantShow && tabs.has(wantShow)) { const sid = wantShow; wantShow = ''; show(sid); }
      // The new tab has not arrived yet (it will come with the next list): the key waits in restoring, and the part is not lost (t398).
      for (const [j, k] of swapParts) {
        if (!lay || !k) continue;
        const sid = findKey(k);
        if (sid) { lay.parts[j] = sid; if (j === lay.focus) { active = sid; focusNew = sid; recent = [...recent.filter((x) => x !== sid), sid]; } continue; }
        if (!restoring) restoring = new Array(lay.parts.length).fill(null);
        restoring[j] = k;
        restoreUntil = Date.now() + 5000;
      }
      if (swapped >= 0 && !active) { const o = ordered()[Math.min(swapped, tabs.size - 1)]; if (o) show(o.sid); }
      // The terminal opens first: site tabs may have appeared before the terminal list.
      // In a layout (t397) the program does not fill an empty focused part itself: it shows a list of tabs to choose from.
      if (!active && tabs.size && !lay) show((ordered().find((x) => !x.page) || ordered()[0]).sid);
      else render();
      // A tab that took a part in place of a replaced one was created at the full width of #panes (t398): it is fitted to the part, and the size goes to the daemon.
      if (lay && (swapParts.length || swapped >= 0)) fitVisible();
      const fn = focusNew && tabs.get(focusNew);
      if (fn && fn.sid === active) { if (fn.x) fn.x.focus(); else if (fn.page) fn.page.focus(); }
    } finally {
      syncing = false;
      if (dirty && !creating) { dirty = false; syncSoon(); }
    }
  }

  /**
   * A list refresh on an event happens at most once per SYNC_GAP ms, like the redraw of the "Projects" window (t63, refreshSoon in projects-page.js).
   * Claude topic changes and agent states (t13) come in bursts, up to 20 per second: without a pause the term:list requests would go one after another.
   * The first event after quiet goes at once; events during the pause merge into one refresh, and the last one is not lost.
   * Replies do not overtake each other: the next request goes only after the previous one (syncing), so a stale list is not drawn.
   */
  const SYNC_GAP = 250;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let syncTimer = 0;
  function syncSoon() {
    if (creating || syncing) { dirty = true; return; }
    if (syncTimer) return;
    syncTimer = setTimeout(() => { syncTimer = 0; sync(); }, Math.max(0, lastSync + SYNC_GAP - Date.now()));
  }

  // Subscriptions are set before the first connection: the screen snapshot arrives before the reply.
  t.term.onData((/** @type {string} */ sid, /** @type {string} */ data) => {
    if (closing.has(sid)) return;
    const tab = tabs.get(sid);
    if (tab) { tab.x.write(data); return; }
    const q = pending.get(sid);
    if (q) q.push(data); else pending.set(sid, [data]);
  });
  t.term.onExit((/** @type {string} */ sid, /** @type {number} */ code, /** @type {string | undefined} */ state) => {
    const tab = tabs.get(sid);
    if (!tab || closing.has(sid)) return;
    tab.alive = false;
    // If it exited with an error, the "error" label shows at once, not after the next list (t281). An old main process does not send state, which behaves as before.
    if (state) tab.state = state;
    tab.x.notice(I18n.t('page.zavershilsyaKod', '{title} завершился, код {code}', { title: tab.title, code: code }));
    render();
  });
  t.term.onChanged(() => syncSoon());
  // The language changed (t184): the labels drawn by JS are drawn again.
  // The t2108 frame: the header sections and the right panel tabs ("Files", "More", "Expand", "Close") are drawn again too (t2113). On the next pass, so the plugin rows are already in the new language by then.
  I18n.onChange(() => { render(); paintBg(); setTimeout(() => { paintNav(); paintR(); }, 0); });
  // The own svg icons changed in any window (t2117): the tabs in the list on the left and in the hidden strip are drawn again.
  window.addEventListener('kermach-icons', () => render());
  // The main part of a plugin opened a tab (ctx.openTab, t253): it arrives through term:changed; if it already exists, switch to it at once, otherwise after the list.
  t.term.onShow((/** @type {string} */ sid) => { hiding.delete(sid); if (tabs.has(sid)) show(sid); else { wantShow = sid; syncSoon(); } });
  // A tab was hidden (d307): it leaves the strip, while the terminal lives in the daemon and the "in background" list will show it. The main process removed the output subscription.
  if (t.term.onHide) t.term.onHide((/** @type {string} */ sid) => {
    if (!tabs.has(sid)) return;
    hiding.add(sid);
    pending.delete(sid);
    dropTab(sid);
    syncSoon();
  });
  t.term.onLost(() => {
    // The window lost the channel, but terminals may still live in the daemon: the label is "no link", not "exited". When the link returns, the list decides everything (syncTabs).
    for (const tab of tabs.values()) if (tab.alive && tab.x) { tab.lost = true; tab.x.notice(I18n.t('page.svyazSDemonomTerminalov', 'связь с демоном терминалов потеряна — ждём, пока вернётся')); }
    render();
  });

  // One place for all tabs means one size observer. All are fitted: hidden ones use visibility:hidden and keep the same size.
  new ResizeObserver(() => { for (const tab of tabs.values()) if (tab.x) tab.x.fit(); }).observe($('panes'));

  /** Window places for page tabs: the built-in "Browser" takes them directly, and plugins go through host.pages (t220). */
  const pageApi = {
    addTab: addPageTab,
    /** Close a site tab when a plugin stops: no question, and it does not touch the daemon. @param {string} sid */
    removeTab: (sid) => { const x = tabs.get(sid); if (x && x.page) { x.page.close(); dropTab(sid); } },
    removeButton: (/** @type {string} */ id) => {
      const b = document.getElementById(id);
      if (b) b.remove();
      if (id === 'addBrowser') $('tbBrowser').hidden = true;
      if (!$('adds').querySelector(':scope > .item:not(#addClaude):not(#addCodex):not(#addShell):not([hidden])')) $('addsSep').hidden = true;
    },
    /** busy (t1961) means an agent is working in the tab: the icon blinks. @param {string} sid @param {{ title?: string, url?: string, color?: string, icon?: string, busy?: boolean }} f */
    setTab: (sid, f) => {
      const x = tabs.get(sid);
      if (!x || !x.page) return;
      let changed = false;
      if (f.title && f.title !== x.title) { x.title = f.title; changed = true; }
      if (typeof f.url === 'string' && f.url !== x.url) { x.url = f.url; changed = true; }
      if (f.color && colorOf(f.color) !== x.color) { x.color = colorOf(f.color); changed = true; }
      if (f.icon && f.icon !== x.icon) { x.icon = f.icon; changed = true; }
      if (typeof f.busy === 'boolean' && f.busy !== !!x.busy) { x.busy = f.busy; changed = true; }
      if (changed) render();
    },
    // A plugin asks to show an agent tab after a snapshot or an element choice: the focused page stays in view (t398).
    // The agent includes a terminal where a receiving agent was started by hand (t417): otherwise it would take the place of the page.
    show: (/** @type {string} */ sid) => { const x = tabs.get(sid); show(sid, false, !!(x && isAgent(x))); },
    isActive: (/** @type {string} */ sid) => active === sid,
    /**
     * An item of the "+" menu after the divider (t199). If an item with this id exists, the new caption and action take the same place (t304): this is how a plugin changes the item language.
     * @param {string} id @param {string} label @param {() => void} onClick @param {{ icon?: string, color?: string }} [look]
     */
    addButton: (id, label, onClick, look) => {
      const had = document.getElementById(id);
      if (had && had.parentElement === $('adds')) {
        /** @type {HTMLElement} */ (had.lastElementChild).textContent = label.replace(/^\+\s*/, '');
        had.onclick = () => { closeMenu(); onClick(); };
        return;
      }
      const b = document.createElement('div');
      b.id = id;
      b.className = 'item';
      b.dataset.icon = (look && look.icon) || 'plus';
      b.dataset.color = (look && look.color) || '#8D91A5';
      b.textContent = label.replace(/^\+\s*/, '');
      wireItem(b, onClick);
      // "Browser" is always first after the divider (t1121): the plugin adds the item after its requests are answered, and without this the place depended on whether
      // Markdown and "Prompts" had finished earlier.
      // The others go before the "Agents..." divider (d177): that item is always last, otherwise without "Browser" two dividers would stand in a row.
      if (id === 'addBrowser') $('addsAgents').after(b); else $('addsDlgSep').before(b);
      $('addsSep').hidden = false;
      if (id === 'addBrowser') $('tbBrowser').hidden = false;
    },
  };

  // Plugins (main\plugins.js) load as <script> tags, in parallel with the terminals. The first terminal request waits for their code to load
  // for at most PLUGINS_WAIT_MS (t277): "Limits" shows the bottom line at once, and the place measurement for the daemon must account for it.
  // Plugin code calls kermachPlugin((host) => ...) and gets its own places in the window and the terminal list:
  //   host.bottom is the bottom line, host.right is the right panel, host.side is the bottom of the left panel (t252); all are hidden, and the plugin removes hidden itself;
  //   host.terminals() are the window terminals: { sid, kind, title, color, icon, alive, state, claudeSessionId, codexSessionId }, where state is a code from STATES or '';
  //   the Codex conversation id exists only on a resumed tab (t768);
  //   host.onTerminals(cb) fires when the list changed;
  //   host.project is { id, name, path, color, icon }; host.log(text) writes a line to main.log;
  //   host.caps are the capabilities of docs/main-design.md §8.1 (links, settings, clipboard, projects, tabs.closeSilently that also removes the tab from the strip, t705, agents); host.pages has addTab, removeTab, setTab, show, isActive, addButton, removeButton (a page tab in the shared strip and an item of the "+" menu, t220).
  //   host.call(cmd, ...args) calls its own main part (the main field in plugin.json, t256) and returns a reply or { error };
  //   host.on(event, cb) subscribes to its ctx.send events; subscriptions are removed when the plugin is turned off.
  // This is the host of a built-in plugin. A user plugin (a user folder) runs in a Web Worker, loadOwn below (t1289): it has log, project, terminals,
  // onTerminals, call, on and show (a text line or a button); no bridge, pages, openTab or DOM. Its main part exists only with a checkbox (t1384).
  /** A plugin code address -> its name: an error in plugin code reaches the journal with the name. @type {Map<string, string>} */
  const pluginUrls = new Map();
  /** How long the first terminal request waits for plugin code (t277): code from disk loads in tens of ms. */
  const PLUGINS_WAIT_MS = 500;
  /** Connected plugins: id -> { setup, stop, on, worker }; setup is remembered so the plugin can be turned on again without reloading code; worker marks a user plugin in a Worker (t1289). @type {Map<string, { setup: any, stop: (() => void) | null, on: boolean, worker?: boolean }>} */
  const plugins = new Map();
  /** Whether a plugin is on by the latest settings: id -> yes/no (with no record, as in plugin.json, t220: "enabled": false means off). @type {Map<string, boolean>} */
  const want = new Map();
  /** Whether a plugin is on while settings have no record: id -> the flag from plugin.json. @type {Map<string, boolean>} */
  const defaultOn = new Map();
  /** Plugins with a load error: there will be no "loaded" line after the error line. @type {Set<string>} */
  const pluginFailed = new Set();
  /** host.on subscriptions of an enabled plugin: id -> removal functions (t256). @type {Map<string, (() => void)[]>} */
  const pluginOffs = new Map();
  /** User plugins (a user folder, main\plugins.js own) while off: the code is not loaded at all, and the tag is added when the person turns the plugin on (t855). @type {Map<string, { id: string, url: string }>} */
  const ownLater = new Map();
  /**
   * The <script> tags inserted by the window itself (loadPlugin) -> the plugin id from the plugins.list list (t1671, d530).
   * kermachPlugin takes the id from here, not from data-plugin: a foreign tag with any data-plugin will not get the host of a built-in plugin.
   * @type {WeakMap<HTMLScriptElement, string>}
   */
  const ownTags = new WeakMap();
  /** The <script> tag of plugin code; it resolves when the code ran or failed to load. @param {{ id: string, url: string }} pl @returns {Promise<null>} */
  const loadPlugin = (pl) => {
    const s = document.createElement('script');
    s.src = pl.url;
    // Scripts run in list order, not load order: the rows at the bottom of the left panel always keep the same order (t520).
    s.async = false;
    s.dataset.plugin = pl.id;
    ownTags.set(s, pl.id);
    const r = new Promise((done) => {
      s.onload = () => { if (!pluginFailed.has(pl.id)) t.log(`плагин ${pl.id}: загружен`); done(null); };
      s.onerror = () => { t.log(`плагин ${pl.id}: не загрузился (${pl.url})`); done(null); };
    });
    document.body.appendChild(s);
    return /** @type {Promise<null>} */ (r);
  };
  /** How many show rows one user plugin may hold in the window (M2 of review 2710b). */
  const SHOW_MAX = 20;
  /** The blob: address for user plugin Workers: one per window, created for the first user plugin (t1400). @type {string} */
  let ownWorkerUrl = '';
  /**
   * The code of a user plugin (own, a user folder) runs in the Web Worker plugin-worker.js, not as a <script> tag (t1289): it cannot see window.kermach
   * and does not write to terminals. Only what the window does on its behalf goes outside: a journal line, the terminal list, its own main part
   * (call, on; the part itself loads only with the "main part" checkbox in "Settings", t1384, main\plugin-bridge.js)
   * and lines of text or buttons in the bottom line, the right panel and the bottom of the left panel (show). Each Worker message is checked, since it is foreign code.
   * @param {{ id: string, url: string }} pl @returns {Promise<null>}
   */
  const loadOwn = (pl) => new Promise((done) => {
    const id = pl.id;
    // The Worker is made from a blob:, not a file (t1400): such a Worker lives under the window CSP (index.html), and the plugin import() over the network and of .json from disk is refused.
    // A Worker from file:// has no policy of its own, so import() loaded any address. Inside the blob there is one line: connect plugin-worker.js.
    // The window is opened from its own scheme kermach-app (t1404, main\app-scheme.js): 'self' covers only its files, and import(file://...) from disk is refused too.
    if (!ownWorkerUrl) ownWorkerUrl = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(new URL('plugin-worker.js', location.href).href)});`], { type: 'text/javascript' }));
    const wk = new Worker(ownWorkerUrl);
    /** Plugin rows in window places: key -> element. @type {Map<string, HTMLElement>} */
    const shown = new Map();
    /** The host of the current activation; null means the plugin is off and its requests are not carried out. @type {any} */
    let host = null;
    const places = /** @type {Record<string, string>} */ ({ bottom: 'bottom', right: 'right', side: 'sideFoot' });
    /** The line about the SHOW_MAX limit is already in the journal. */
    let showFull = false;
    /** The "loaded" line waits for the first successful setup. */
    let loadedLater = false;
    const send = (/** @type {any} */ m) => { try { wk.postMessage(m); } catch (e) { t.log(`плагин ${id}: не отправлено в Worker: ${e}`); } };
    const sendTerms = () => { if (host) send({ t: 'terms', list: host.terminals() }); };
    const fail = (/** @type {string} */ why) => { pluginFailed.add(id); t.log(`плагин ${id}: ${why}`); done(null); };
    wk.onerror = (ev) => { ev.preventDefault(); fail(`ошибка в коде: ${ev.message} (строка ${ev.lineno})`); };
    wk.onmessage = (ev) => {
      const d = ev.data && typeof ev.data === 'object' ? ev.data : {};
      if (d.t === 'failed') fail('не загрузился');
      else if (d.t === 'log') t.log(`плагин ${id}: ${String(d.m).slice(0, 2000)}`);
      else if (d.t === 'started') {
        // "enabled" is written only when setup in the Worker has run (M1 of review 2710b): startPlugin does not write this line for a user plugin.
        const entry = plugins.get(id);
        // "loaded" is written after the first successful setup: in a Worker, loading and setup are separate, and a plugin that crashed must not get this line.
        if (d.ok === true && loadedLater) { loadedLater = false; if (!pluginFailed.has(id)) t.log(`плагин ${id}: загружен`); }
        if (d.ok === true) t.log(`плагин ${id}: включён`);
        else if (entry && entry.on) { entry.on = false; entry.stop = null; host = null; pluginFailed.add(id); t.log(`плагин ${id}: не включён — ошибка при запуске`); }
      }
      else if (d.t === 'ready') {
        if (d.setup !== true && !pluginFailed.has(id)) t.log(`плагин ${id}: загружен`);
        loadedLater = d.setup === true;
        if (d.setup === true) {
          const entry = plugins.get(id) || { setup: null, stop: null, on: false };
          plugins.set(id, entry);
          entry.worker = true;
          entry.setup = (/** @type {any} */ h) => {
            host = h;
            h.onTerminals(sendTerms);
            send({ t: 'start' });
            sendTerms();
            return () => {
              host = null;
              send({ t: 'stop' });
              for (const el of shown.values()) el.remove();
              shown.clear();
              showFull = false;
            };
          };
          if (want.get(id) !== false) startPlugin(id);
        } else t.log(`плагин ${id}: kermachPlugin не вызван — не запущен`);
        done(null);
      } else if (!host) {
        if (d.t === 'call') send({ t: 'reply', n: d.n, value: { error: I18n.t('page.pluginOff', 'плагин выключен') } });
      } else if (d.t === 'call' && typeof d.cmd === 'string' && Array.isArray(d.args)) {
        const n = d.n;
        Promise.resolve(host.call(d.cmd, ...d.args)).then((v) => send({ t: 'reply', n, value: v }), (e) => send({ t: 'reply', n, value: { error: String(e) } }));
      } else if (d.t === 'on' && typeof d.event === 'string') {
        host.on(d.event, (/** @type {any} */ payload) => send({ t: 'event', event: d.event, payload }));
      } else if (d.t === 'show' && typeof d.key === 'string' && Object.hasOwn(places, d.place)) {
        const box = $(places[d.place]);
        let el = shown.get(d.key);
        if (!d.text) { if (el) el.remove(); shown.delete(d.key); }
        else {
          if (!el && shown.size >= SHOW_MAX) {
            // The number of rows of one plugin is limited (M2 of review 2710b): a plugin looping with new keys cannot flood the window.
            if (!showFull) { showFull = true; t.log(`плагин ${id}: больше ${SHOW_MAX} строк в окне — новые не показаны`); }
            return;
          }
          if (!el || el.parentElement !== box) {
            if (el) el.remove();
            el = document.createElement('div');
            el.dataset.plugin = id;
            el.dataset.key = d.key.slice(0, 64);
            el.style.padding = '2px 8px';
            box.appendChild(el);
            shown.set(d.key, el);
          }
          el.textContent = String(d.text).slice(0, 500);
          const key = d.key;
          el.onclick = d.button === true ? () => send({ t: 'click', key }) : null;
          el.style.cursor = d.button === true ? 'pointer' : '';
          box.hidden = false;
        }
        for (const b of [$('bottom'), $('right'), $('sideFoot')]) b.hidden = ![...b.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
      }
    };
    send({ t: 'load', url: pl.url, project: { id: p.id, name: p.name, path: p.path, color: p.color, icon: p.icon } });
  });
  w.kermachPlugin = (/** @type {(host: any) => void} */ setup) => {
    const s = /** @type {HTMLScriptElement | null} */ (document.currentScript);
    if (!s || !s.dataset.plugin) { t.log('kermachPlugin вызван не из кода плагина при загрузке — пропущен'); return; }
    // The tag was not inserted by the window (t1671, d530): the id from data-plugin is not checked against the plugin list, so we do not run it and do not give it a host.
    const id = ownTags.get(s);
    if (!id) { t.log(`kermachPlugin: тег ${String(s.dataset.plugin).slice(0, 64)} вставлен не окном — пропущен`); return; }
    const entry = plugins.get(id) || { setup: null, stop: null, on: false };
    plugins.set(id, entry);
    entry.setup = setup;
    if (want.get(id) !== false) startPlugin(id);
  };
  // The old name from before t1307: the person's plugins call terminalusPlugin(setup). Part of plugin interface v1,
  // deprecated (ADR 0008): it works as long as v1 does and may go only with apiVersion 2.
  w.terminalusPlugin = w.kermachPlugin;
  /**
   * The capabilities of the built-in plugins (docs/main-design.md §8.1), the ones moved so far: each is a thin function over today's member of window.kermach,
   * with today's answer. offs collects the unsubscribes of one activation (pluginOffs), or is null for kermachPluginCore, called once per page.
   * @param {string} id @param {boolean} once
   */
  const makeCaps = (id, once) => {
    const keep = (/** @type {() => void} */ off) => {
      if (!once) { const offs = pluginOffs.get(id) || []; offs.push(off); pluginOffs.set(id, offs); }
      return off;
    };
    return {
      links: {
        open: (/** @type {string} */ target, /** @type {string=} */ from) => t.openLink(target, from),
        has: (/** @type {string} */ target) => t.linkHas(target),
      },
      settings: {
        get: () => t.settings.get(),
        set: (/** @type {any} */ patch) => t.settings.set(patch),
        onChanged: (/** @type {(s: any) => void} */ cb) => keep(t.settings.onChanged(cb)),
      },
      clipboard: {
        write: (/** @type {string} */ text) => t.clipWrite(text),
      },
      projects: {
        list: () => t.projects.list(),
        open: (/** @type {string} */ pid) => t.projects.open(pid),
        copy: (/** @type {string} */ pid) => t.projects.copy(pid),
        removeCopy: (/** @type {string} */ pid, /** @type {boolean} */ force) => t.projects.removeCopy(pid, force),
        update: (/** @type {string} */ pid, /** @type {any} */ look) => t.projects.update(pid, look),
      },
      // The t705 close: no question, and the tab leaves the strip (closeFromPlugin).
      tabs: {
        closeSilently: (/** @type {string} */ sid) => closeFromPlugin(sid),
      },
      agents: {
        list: () => t.agents.list(),
      },
      // Since S6 the preload's project.onChanged, win.onBlur and win.onFocus return the real unsubscribe (docs/main-design.md §1.4, §8.1 "Order matters here"):
      // it is the capability's answer, and an activation's subscriptions are removed with the plugin's other ones (keep, pluginOffs).
      project: {
        info: () => t.project.info(),
        onChanged: (/** @type {() => void} */ cb) => keep(t.project.onChanged(cb)),
      },
      window: {
        onBlur: (/** @type {() => void} */ cb) => keep(t.win.onBlur(cb)),
        onFocus: (/** @type {() => void} */ cb) => keep(t.win.onFocus(cb)),
      },
    };
  };
  /**
   * The second hook of the built-in plugins (docs/main-design.md §8.1): called at load, whether the plugin is on or not, for helpers that work while it is off
   * (markdown's KermachMarkdownOff and KermachMarkdownHas). core has the capabilities and call to the plugin's own main part. Checked by the tag like kermachPlugin.
   */
  w.kermachPluginCore = (/** @type {(core: any) => void} */ setup) => {
    const s = /** @type {HTMLScriptElement | null} */ (document.currentScript);
    if (!s || !s.dataset.plugin) { t.log('kermachPluginCore вызван не из кода плагина при загрузке — пропущен'); return; }
    const id = ownTags.get(s);
    if (!id) { t.log(`kermachPluginCore: тег ${String(s.dataset.plugin).slice(0, 64)} вставлен не окном — пропущен`); return; }
    try { setup({ id, caps: makeCaps(id, true), call: (/** @type {string} */ cmd, /** @type {any[]} */ ...args) => t.plugin.call(id, cmd, ...args) }); }
    catch (e) { t.log(`плагин ${id}: ошибка в kermachPluginCore: ${/** @type {any} */ (e).stack || e}`); }
  };
  /** The plugin places in the window: each activation gets its own host. @param {string} id */
  const makeHost = (id) => {
    const host = {
      id,
      project: { id: p.id, name: p.name, path: p.path, color: p.color, icon: p.icon },
      bottom: $('bottom'),
      right: $('right'),
      side: $('sideFoot'),
      terminals: () => [...tabs.values()].filter((x) => !x.sid.startsWith('-') && !x.page)
        .map((x) => ({ sid: x.sid, kind: x.kind, title: x.title, color: x.color, icon: x.icon, alive: x.alive, state: stateOf(x), claudeSessionId: x.claudeSessionId, codexSessionId: x.codexSessionId })),
      onTerminals: (/** @type {() => void} */ cb) => { if (typeof cb === 'function') watchers.push({ id, cb }); },
      log: (/** @type {string} */ m) => t.log(`плагин ${id}: ${m}`),
      /** The capabilities (docs/main-design.md §8.1): the built-in plugins reach the window bridge only through them; host.bridge is gone (§8.4 item 10). */
      caps: makeCaps(id, false),
      pages: pageApi,
      call: (/** @type {string} */ cmd, /** @type {any[]} */ ...args) => t.plugin.call(id, cmd, ...args),
      /**
       * Open a tab and switch to it at once (t253): { kind, args, cwd, env, title, prompt, focus, agent, resume }. kind is claude, codex, shell or agent:<id>;
       * prompt is the first message as a command line argument; focus: false means no switch to it (t706).
       * resume is a Claude or Codex conversation id: claude --resume or codex resume, and if there is no conversation on disk, { error } (t768).
       * The main process checks it (terminals.js, checkExtra). The reply is { session } or { error }.
       */
      openTab: async (/** @type {any} */ o) => {
        if (!o || typeof o !== 'object') return { error: I18n.t('page.opentabZhdalObektKind', 'openTab: ждал объект { kind, ... }') };
        const { kind, focus, ...rest } = o;
        // "No permission questions" (t851) is only the person's choice: the human and bypass fields are not given to a plugin.
        if ('human' in rest || 'bypass' in rest) return { error: I18n.t('page.bypassHuman', 'Режим «без вопросов о разрешениях» включает только человек: пункт меню «+» или настройка проекта') };
        return create(String(kind), rest, true, focus !== false);
      },
      on: (/** @type {string} */ event, /** @type {(payload: any) => void} */ cb) => {
        const off = t.plugin.on(id, event, cb);
        const offs = pluginOffs.get(id) || [];
        offs.push(off);
        pluginOffs.set(id, offs);
        return off;
      },
    };
    return host;
  };
  /** Start a plugin: setup may return a stop function. @param {string} id */
  const startPlugin = (id) => {
    const entry = plugins.get(id);
    if (!entry || !entry.setup || entry.on) return;
    entry.on = true;
    try {
      const stop = entry.setup(makeHost(id));
      entry.stop = typeof stop === 'function' ? stop : null;
      // A user plugin in a Worker (t1289) writes "enabled" itself, on the started reply: setup here only sent start.
      if (!entry.worker) t.log(`плагин ${id}: включён`);
    } catch (e) { entry.on = false; pluginFailed.add(id); t.log(`плагин ${id}: ошибка при запуске: ${/** @type {any} */ (e).stack || e}`); }
  };
  /** Stop a plugin on the fly: its stop function removes its own things from the window, and terminal subscriptions are removed here. @param {string} id */
  const stopPlugin = (id) => {
    const entry = plugins.get(id);
    if (!entry || !entry.on) return;
    entry.on = false;
    try { if (entry.stop) entry.stop(); } catch (e) { t.log(`плагин ${id}: ошибка при остановке: ${/** @type {any} */ (e).stack || e}`); }
    entry.stop = null;
    for (let i = watchers.length - 1; i >= 0; i--) if (watchers[i].id === id) watchers.splice(i, 1);
    for (const off of pluginOffs.get(id) || []) off();
    pluginOffs.delete(id);
    // Empty window places are hidden again: the bottom line and the right panel.
    for (const el of [$('bottom'), $('right'), $('sideFoot')]) el.hidden = ![...el.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
    t.log(`плагин ${id}: выключен`);
  };
  SD.onSettings((/** @type {any} */ s) => {
    // A user plugin was turned on (t855): only now is its code loaded, as a <script> tag, and setup will start by itself (want is already yes).
    for (const [id, pl] of ownLater) {
      if (!(s.plugins && s.plugins[id] === true)) continue;
      ownLater.delete(id);
      want.set(id, true);
      loadOwn(pl);
    }
    for (const id of plugins.keys()) {
      const on = s.plugins && typeof s.plugins[id] === 'boolean' ? s.plugins[id] : defaultOn.get(id) !== false;
      want.set(id, on);
      if (on) startPlugin(id); else stopPlugin(id);
    }
  });
  window.addEventListener('error', (ev) => {
    const id = pluginUrls.get(ev.filename);
    if (id) { pluginFailed.add(id); t.log(`плагин ${id}: ошибка в коде: ${ev.message} (строка ${ev.lineno})`); }
  });
  /** Plugin code loaded or failed to load: all <script> tags have finished (t277). @type {Promise<unknown>} */
  const pluginsLoaded = t.plugins.list().then((/** @type {{ id: string, name: string, url: string, enabled?: boolean, defaultOn?: boolean, own?: boolean }[]} */ list) => {
    const loads = [];
    for (const pl of list) {
      want.set(pl.id, pl.enabled !== false);
      defaultOn.set(pl.id, pl.defaultOn !== false);
      pluginUrls.set(pl.url, pl.id);
      if (pl.own && pl.enabled === false) { ownLater.set(pl.id, pl); t.log(`плагин ${pl.id}: свой, выключен — код не загружен`); continue; }
      loads.push(pl.own ? loadOwn(pl) : loadPlugin(pl));
    }
    return Promise.all(loads);
  }).catch((/** @type {any} */ e) => t.log(`список плагинов не получен: ${e}`));

  // The built-in browser (plugins\browser\window.js): site tabs in the shared strip, and a "+ Browser" button under the terminal buttons.
  // It runs in parallel with the terminals: site tabs take their places in the strip (t133), but a terminal still opens first.
  if (typeof w.KermachBrowser === 'function') {
    // The switch (t188): "Browser" is connected the same way as plugins: setup is remembered, and start and stop follow the "Browser" setting.
    // The first start happens when settings arrive: a turned-off "Browser" does not open site tabs even for a moment.
    plugins.set('browser', { stop: null, on: false, setup: () => w.KermachBrowser({
        // The capabilities (docs/main-design.md §8.1) in place of the whole bridge; the browser keeps its own log prefix «браузер:».
        caps: makeCaps('browser', false),
        // The browser's main part is a core part behind plugin:call (docs/main-design.md §8.3): host.call('browser:list'), host.on('views', cb).
        // The browser keeps the unsubscribes of host.on itself and removes them when it is turned off (t195).
        call: (/** @type {string} */ cmd, /** @type {any[]} */ ...args) => t.plugin.call('browser', cmd, ...args),
        on: (/** @type {string} */ event, /** @type {(payload: any) => void} */ cb) => t.plugin.on('browser', event, cb),
        icons: w.Icons,
        ...pageApi,
        agentTarget,
        // 'close' closes the tab whose page sent the key (sid), not the active one: in a layout with parts, focus and active may be in different parts.
        tabKey: (/** @type {string} */ kind, /** @type {boolean} */ shift, /** @type {string=} */ sid) => (kind === 'close' ? tabCommand('close', tabs.get(sid || '') || tabs.get(active)) : kind === 'recent' ? walkRecent(shift ? -1 : 1) : kind === 'up' ? walkCommit() : kind === 'cancel' ? walkCancel() : stepTab(kind === 'next' ? 1 : -1)),
        /** An image path goes into the agent terminal inside bracketed paste, like an image from the clipboard (terminal.js): Claude Code will attach it. Enter is not pressed. */
        // The main process cleans the text and checks that the agent is still in the terminal (terminals.js, term:paste): the reply is a Promise<boolean>.
        pastePath: async (/** @type {string} */ sid, /** @type {string} */ file) => {
          const x = tabs.get(sid);
          if (!x || !x.x || !x.alive) return false;
          return !!(await t.term.paste(sid, String(file), 'path').catch(() => false));
        },
        /** An element description (t39) goes into the agent terminal inside bracketed paste, and Enter is not pressed. Line breaks are CR, and in a plain terminal they are spaces. */
        pasteText: async (/** @type {string} */ sid, /** @type {string} */ text) => {
          const x = tabs.get(sid);
          if (!x || !x.x || !x.alive) return false;
          return !!(await t.term.paste(sid, String(text), 'text').catch(() => false));
        },
        /** Annotations (t1474): live agents open in the window that understand images (pics), in strip order, for the "Send to agent" menu. */
        agents: () => ordered().filter((x) => !x.page && !!x.x && x.alive && isAgent(x)).map((x) => ({ sid: x.sid, title: x.title })),
        /**
         * Annotations (t1474): "New Claude Code" / "New Codex" open an agent tab and wait until it is ready to accept input.
         * A paste during startup is lost (Orca 1.4.241), so the reply is a sid only after agentReady; if not reached, ''.
         * @param {string} kind
         */
        newAgent: async (kind) => {
          if (kind !== 'claude' && kind !== 'codex') return '';
          const r = await create(kind, {}, false, true);
          const sid = r && !r.error && r.session ? String(r.session.sid) : '';
          if (!sid) return '';
          return (await agentReady(sid)) ? sid : '';
        },
        /** The tab list changed: an agent opened, closed or exited. @param {() => void} cb */
        onChange: (cb) => watchers.push({ id: 'browser', cb }),
        log: (/** @type {string} */ m) => t.log(`браузер: ${m}`),
    }) });
    SD.watch(t).then((/** @type {any} */ s) => {
      want.set('browser', !(s && s.plugins && s.plugins.browser === false));
      if (want.get('browser')) startPlugin('browser');
    }).catch((/** @type {any} */ e) => t.log(`браузер не запустился: настройки не получены (${e})`));
  }

  // When the window opens: tabs from the file with no live terminal are started again (Claude with its previous conversation),
  // live project terminals become tabs; if there are neither, the "What to run?" buttons appear (t360): a needless Claude does not spend the limit
  // when the project was opened just to look at files. With KERMACH_AUTOSTART (claude, codex, shell) an empty window opens it by itself, as before t360.
  // The size for the daemon (size()) is taken after the plugin code: their rows and panels already took space (t277). A hung plugin delays this for at most PLUGINS_WAIT_MS.
  await SD.watch(t);
  await Promise.race([pluginsLoaded, new Promise((r) => setTimeout(r, PLUGINS_WAIT_MS))]);
  const first = await t.term.list({ open: true, ...size() });
  if (first.error) errorTab(first.error);
  else if (!first.sessions.length) {
    const auto = await t.app.autostart().catch(() => '');
    if (typeof auto === 'string' && auto) await create(auto);
  } else await sync();
  listed = true;
  render();
  mainAsk();
  // Tabs from the layout file that never arrived (closed, failed to start) do not hold their parts: after 5 s the parts become empty and show a list.
  // Their keys do not disappear (t398): they keep being written to the file until the person puts another tab into the part.
  restoreUntil = Date.now() + 5000;
})();
