// @ts-check
// The page of the "Projects" window: draws projects by group as a list or tiles, filters them by search, and adds a folder.
// Data comes from the main process through window.kermach.projects (preload.cjs). Icons come from window.Icons (icons.js), agent icons from window.AgentLogos (agent-logos.js).
(function () {
  const t = /** @type {any} */ (window).kermach;
  const { svg, projectArt, DEFAULT_COLOR } = /** @type {any} */ (window).Icons;
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

  /**
   * counts are all terminals of a project, agents are those of them that are agents (Claude, Codex, agents from the system, t330), kinds maps a terminal kind to a count
   * ({ claude: 2, 'agent:grok': 1, term: 1 }, t325); collapsed holds the keys of collapsed groups,
   * mode is the "list" or "tiles" view (both stored in projects-view.json). states is how many terminals of a project are in which state
   * (daemon code -> count, t13); an old main process does not send the field, and then there are no states and the row looks as before.
   * bg are the hidden tabs of a project (background "Roadmap" cards, t1238): id -> count; they are not in counts, agents or states.
   * @type {{ groups: { id: string, name: string }[], projects: any[], counts: Record<string, number>, agents: Record<string, number>,
   *   kinds: Record<string, Record<string, number>>, states?: Record<string, Record<string, number>>, bg?: Record<string, number>,
   *   collapsed: string[], mode: 'list' | 'tiles' }}
   */
  let state = { groups: [], projects: [], counts: {}, agents: {}, kinds: {}, states: {}, collapsed: [], mode: 'list' };
  /** A snapshot of openedAt for the "recent first" order (t2168); null means take it again on the next redraw. @type {Map<string, string> | null} */
  let sortAt = null;
  /** The key of the "No group" block in the collapsed list; "Pinned" has no key because it cannot be collapsed. */
  const NO_GROUP = '_none';
  /** The id of the project added last; its row is highlighted. */
  let fresh = '';
  /** The key of the group that was just collapsed or expanded by a click; its arrow turns with an animation (t664). */
  let turned = '';
  /** The list has been shown already: the appearing cascade plays only the first time (t664). */
  let shownOnce = false;
  /** The id of the project being dragged now (t774); while the gesture lasts a new list is not drawn, it is drawn when the gesture ends. */
  let dragId = '';
  let renderLater = false;
  /** The project highlighted with the arrow keys (d116); row() and tile() set the kb class, so the highlight survives a redraw of the list. */
  let kbSel = '';
  /**
   * The section of the left column (t2155): 'wait' is waiting for an answer, 'run' is working, 'all' is all projects, 'pin' is pinned,
   * 'g:<group id>', and 'g:_none' is "No group". It is stored in projects-view.json; with nothing stored it is "All projects".
   * The column exists only in the Kermach and Termius Dark looks; in old looks the list is always "All projects", as before.
   * When the window is narrower than 900 px (t2171) the column hides behind the #secBtn button and opens over the list; the chosen section applies there too.
   */
  let sec = 'all';
  let secLoaded = false;
  const wideMq = window.matchMedia('(min-width: 900px)');
  const secOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');

  // Names and paths come from the user's file; they reach the markup only after dangerous characters are replaced.
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  /** The three Russian forms "1 project", "2 projects", "5 projects"; in en and de it is "1 project", "2 projects" (the language rule is I18n.form, t328). @param {number} n @param {[string, string, string]} w */
  const plural = (n, w) => w[I18n.form(n)];

  // The icon colour comes from the "Themes" plugin scheme (t185, renderer\theme.js); without a theme it is the window variable --text or --muted (in Termius Dark the text is green, t753), and if that is missing, base.
  const tc = (/** @type {string} */ name, /** @type {string} */ base) => { const T = /** @type {any} */ (window).Theme; return (T && T.color(name)) || getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || base; };
  const topIcons = () => {
    $('appIcon').innerHTML = svg('terminal', tc('accent', '#21B568'), 14);
    $('searchIcon').innerHTML = svg('search', tc('muted', '#8D91A5'), 15);
    $('plusIcon').innerHTML = svg('plus', tc('accent', '#21B568'), 14);
    $('groupIcon').innerHTML = svg('plus', tc('text', '#C9D0DC'), 12);
    $('stopIcon').innerHTML = svg('power', tc('danger', '#F24E50'), 14);
    $('autosIcon').innerHTML = svg('clock', tc('accent', '#21B568'), 14);
    $('dashIcon').innerHTML = svg('grid', tc('accent', '#21B568'), 14);
    // The "Settings" icon is visible only in the new look (t663): the buttons on the right have no captions there.
    $('setIcon').innerHTML = svg('gear', tc('text', '#C9D0DC'), 14);
  };
  topIcons();
  // The arrow is one "right" path; for an expanded group the style rotates it (.group:not(.shut) .chev), and in the new look the rotation takes .25 s (t664).
  const chevron = () => `<svg class="chev" width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="${tc('muted', '#8D91A5')}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // Two arrows pointing up mean "collapse", pointing down mean "expand".
  const foldIcon = (/** @type {boolean} */ up) => `<svg width="12" height="12" viewBox="0 0 12 12"><path d="${up ? 'M3 6.5L6 3.5l3 3M3 9.5L6 6.5l3 3' : 'M3 2.5L6 5.5l3-3M3 5.5L6 8.5l3-3'}" fill="none" stroke="${tc('text', '#C9D0DC')}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  $('min').onclick = () => t.win.minimize();
  $('max').onclick = () => t.win.maximize();
  $('close').onclick = () => t.win.close();
  // macOS (t233): the window buttons are native, on the left; the style .mac hides our own (projects.html).
  document.documentElement.classList.toggle('mac', /** @type {any} */ (window).Keys.mac);

  // Agent icons (t325, variant A): an icon and "x N" when N > 1, with no text; the name is in the tooltip. The order is AgentLogos.order
  // (claude, codex, then as in CATALOG); an agent that has no icon goes after them, and a plain terminal goes last.
  // The tooltip is a count and a name, such as "2 Claude" or "1 terminal", the same as in the "Remove from list" dialog.
  const Logos = /** @type {any} */ (window).AgentLogos;
  /** The icon and name of an agent by terminal kind ('claude', 'agent:grok'); undefined if it is not in the icon list. @param {string} kind */
  const logoOf = (kind) => Logos.by[kind.replace(/^agent:/, '')];
  /** The terminal kinds of a project in display order: [kind, count], with 'term' last. @param {string} id */
  function kindsOf(id) {
    const k = state.kinds[id] || {};
    const pos = (/** @type {string} */ kind) => {
      if (kind === 'term') return 2e6;
      const i = Logos.order.indexOf(kind.replace(/^agent:/, ''));
      return i < 0 ? 1e6 : i;
    };
    return Object.keys(k).filter((kind) => k[kind] > 0).sort((a, b) => pos(a) - pos(b) || a.localeCompare(b)).map((kind) => /** @type {[string, number]} */ ([kind, k[kind]]));
  }
  /** The name of a kind: an agent is named as in CATALOG (not translated), an agent without an icon shows its id, a plain terminal shows the word "terminal" in the program language. @param {string} kind @param {number} n */
  function kindName(kind, n) {
    if (kind === 'term') return plural(n, [I18n.t('projects.terminal', 'терминал'), I18n.t('projects.terminala', 'терминала'), I18n.t('projects.terminalov', 'терминалов')]);
    const g = logoOf(kind);
    return g ? g.title : kind.replace(/^agent:/, '');
  }
  /** Who runs in the project, as icons. A plain terminal is a pale >_ icon (.term): it is not an agent. Nothing running gives an empty string. @param {string} id */
  function kindsLine(id) {
    const a = kindsOf(id).map(([kind, n]) => {
      const g = kind === 'term' ? null : logoOf(kind);
      const icon = kind === 'term' ? svg('terminal', tc('faint', '#5E6278'), 13) : g ? g.html : svg('bot', tc('muted', '#8D91A5'), 15);
      return `<span class="agi${kind === 'term' ? ' term' : ''}" data-kind="${esc(kind)}" title="${n} ${esc(kindName(kind, n))}"><span class="ag">${icon}</span>${n > 1 ? `<span class="x">×${n}</span>` : ''}</span>`;
    });
    return a.length ? `<div class="agents">${a.join('')}</div>` : '';
  }

  // Terminal states (daemon codes, t13) are a table in states.js (shared with the project window); the word forms live here.
  const { STATES, ORDER } = /** @type {any} */ (window).States;
  const glyph = (/** @type {string} */ k) => `<svg width="12" height="12" viewBox="0 0 12 12">${STATES[k].g}</svg>`;
  /** The states of a project: code -> count. Unknown codes are not drawn: statesLine takes only codes from STATES. @param {string} id */
  const statesOf = (id) => /** @type {Record<string, number>} */ ((state.states || {})[id] || {});
  /** How many terminals of a project need an answer. @param {string} id */
  const needOf = (id) => statesOf(id).waiting || 0;
  /**
   * States in words, such as "1 needs an answer  2 working"; short is for a tile, with only an icon and a number (the tooltip has the words).
   * The word is in .w: in a narrow row projects.html hides it, leaving the icon and number, as on a tile.
   * With none, an empty string. @param {string} id @param {boolean} [short]
   */
  function statesLine(id, short) {
    const st = statesOf(id);
    const keys = /** @type {string[]} */ (ORDER).filter((k) => st[k] > 0);
    return keys.map((k) => `<span class="st ${k}" style="color:${STATES[k].color}" title="${st[k]} ${plural(st[k], STATES[k].words)}">${glyph(k)}${st[k]}${short ? '' : `<span class="w"> ${plural(st[k], STATES[k].words)}</span>`}</span>`).join('');
  }

  /** Conversations of a project that are "waiting for you" (t1127, plugins/history/app.js): project id -> count; empty if the "History" plugin is off or failed. @type {Record<string, number>} */
  let waits = {};
  /** The "waiting for you" icon, in the same look as the "History" row in the project window (t1117); zero means no icon. @param {string} id */
  function waitBadge(id) {
    const n = waits[id] || 0;
    if (!n) return '';
    const title = I18n.n('history.badgeTitle', n, ['{n} разговор ждёт вашего ответа', '{n} разговора ждут вашего ответа', '{n} разговоров ждут вашего ответа']);
    return `<span class="wn" title="${esc(title)}" style="flex-shrink:0;min-width:16px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:8px;background:#F59E0B;color:#111;`
      + `font-size:10.5px;font-weight:600;line-height:16px;text-align:center">${n > 99 ? '99+' : n}</span>`;
  }

  /** A project agent is working (t2155, the "Working" section): there is a "working" state; if there are no states yet but an agent is running, that counts too. @param {string} id */
  const runOf = (id) => { const st = statesOf(id); return (st.working || 0) > 0 || (!Object.keys(st).length && (state.agents[id] || 0) > 0); };
  /** Whether a project is in section s. A pinned project is only in "Pinned", not in its own group (as in the feed). @param {string} s @param {any} p @param {Set<string>} known */
  function secHas(s, p, known) {
    if (s === 'wait') return needOf(p.id) > 0;
    if (s === 'run') return runOf(p.id);
    if (s === 'pin') return !!p.pinned;
    if (s === 'g:' + NO_GROUP) return !p.pinned && !(p.group && known.has(p.group));
    if (s.startsWith('g:')) return !p.pinned && p.group === s.slice(2);
    return true;
  }
  /** The section that is visible now: if there is no column or the group was deleted, "All projects". */
  function secNow() {
    if (!secOn()) return 'all';
    if (/^(wait|run|all|pin)$/.test(sec) || sec === 'g:' + NO_GROUP) return sec;
    return sec.startsWith('g:') && state.groups.some((g) => g.id === sec.slice(2)) ? sec : 'all';
  }
  /** The section name in the program language. @param {string} s */
  function secLabel(s) {
    if (s === 'wait') return I18n.t('projects.secWait', 'Ждут ответа');
    if (s === 'run') return I18n.t('projects.secRun', 'Работают');
    if (s === 'pin') return I18n.t('projects.zakreplennye', 'Закреплённые');
    if (s === 'g:' + NO_GROUP) return I18n.t('projects.bezGruppy', 'Без группы');
    const g = s.startsWith('g:') ? state.groups.find((x) => x.id === s.slice(2)) : null;
    return g ? g.name : I18n.t('projects.secAll', 'Все проекты');
  }
  /** The phrase of an empty section: what will appear here and how to get it. @param {string} s */
  function secEmpty(s) {
    if (s === 'wait') return I18n.t('projects.emptyWait', 'Сейчас ни один агент не ждёт ответа.');
    if (s === 'run') return I18n.t('projects.emptyRun', 'Сейчас ни один агент не работает.');
    if (s === 'pin') return I18n.t('projects.emptyPin', 'Закреплённых проектов нет. Закрепить проект — правый щелчок по нему.');
    return I18n.t('projects.emptyGroup', 'В группе нет проектов. Перетащите сюда проект из «Все проекты».');
  }

  /** The number of hidden tabs of a project (t1238). @param {string} id */
  const bgOf = (id) => (state.bg || {})[id] || 0;
  /** A "· 1 in background" suffix: hidden tabs are counted apart from visible ones (t1238); with none, an empty string. @param {number} b */
  const bgText = (b) => b ? ` · ${b} ${I18n.t('projects.vFone', 'в фоне')}` : '';

  /**
   * The table (t2164, screen 3, card 3): a project row in one line with the columns "Project", "Folder", "Waiting", "Working", "Done", "Background", "Agents".
   * Only in the Kermach and Termius Dark looks and in the "List" view; old looks keep the old row() row.
   */
  const tableOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '') && state.mode !== 'tiles';
  /**
   * The path in two parts: the beginning (.ph) shrinks with an ellipsis, the last folder (.pt) is always visible, since projects are told apart by it.
   * The text of .p as a whole is the old path (probes and the tooltip read it). @param {string} path
   */
  function pathCell(path) {
    const s = String(path || '');
    const cut = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'), -1) + 1;
    return `<span class="ph">${esc(s.slice(0, cut))}</span><span class="pt">${esc(s.slice(cut))}</span>`;
  }
  /** The column headers above the table rows; the order and widths are the same as in the row (ui-kermach-projects.css). */
  function tableHead() {
    // A word (.hw) and a sign (.hg): in a narrow list (t2171) the sign is visible and the word is in the tooltip. The cell text is still the word (the sign is an svg with no text).
    const G = /** @type {Record<string, string>} */ ({ cw: glyph('waiting'), cr: glyph('working'), cd: glyph('done'), cb: svg('eye', tc('muted', '#8D91A5'), 12), ca: svg('bot', tc('muted', '#8D91A5'), 13) });
    const c = (/** @type {string} */ cls, /** @type {string} */ key, /** @type {string} */ ru) => `<span class="c ${cls}" title="${esc(I18n.t(key, ru))}"><span class="hw">${esc(I18n.t(key, ru))}</span><span class="hg">${G[cls]}</span></span>`;
    return `<div class="thead" aria-hidden="true"><div class="tpic"></div><div class="text"><div class="nc">${esc(I18n.t('projects.colProject', 'Проект'))}</div><div class="p">${esc(I18n.t('projects.colFolder', 'Папка'))}</div></div>`
      + `<div class="right">${c('cw', 'projects.colWait', 'Ждёт')}${c('cr', 'projects.colRun', 'Работают')}${c('cd', 'projects.colDone', 'Готовы')}${c('cb', 'projects.colBg', 'В фоне')}${c('ca', 'projects.colAgents', 'Агенты')}</div></div>`;
  }
  /**
   * A table row. The classes inside are the old ones (.text .n, .p, .right, .states .st, .status, .bg, .agents .agi): probes check against them, and the text is the same.
   * .states and .status are display: contents, and their children are laid out into the .c cells: "Waiting" is needs-an-answer and error, "Working", "Done" is done and exited,
   * "Background", "Agents". The order of states in the markup is the old ORDER. An empty cell stays empty; if nothing runs, the right side is an empty space of the same width (.cols0).
   * @param {any} p
   */
  function trow(p) {
    const n = state.counts[p.id] || 0;
    const st = statesOf(p.id);
    // The number sits in its own .k (a fixed-width slot): the numbers of a column line up whatever word follows them. The .st text is unchanged.
    const one = (/** @type {string} */ k) => st[k] > 0 ? `<span class="st ${k}" style="color:${STATES[k].color}" title="${st[k]} ${esc(plural(st[k], STATES[k].words))}">${glyph(k)}<span class="k">${st[k]}</span><span class="w"> ${plural(st[k], STATES[k].words)}</span></span>` : '';
    const cell = (/** @type {string} */ cls, /** @type {string} */ inner, style = '') => inner ? `<span class="c ${cls}"${style ? ` style="${style}"` : ''}>${inner}</span>` : '';
    const b = bgOf(p.id);
    const sl = /** @type {string[]} */ (ORDER).some((k) => st[k] > 0);
    const bgCell = (/** @type {boolean} */ dot) => b ? `<span class="c cb" title="${b} ${esc(I18n.t('projects.vFone', 'в фоне'))}"><span class="bg">${dot ? '<span class="sep"> · </span>' : ''}<span class="k">${b}</span><span class="w"> ${I18n.t('projects.vFone', 'в фоне')}</span></span></span>` : '';
    // Terminals with no states go into "Working" in the colour of the "working" state, like the neighbouring rows of this column.
    // Two states in one cell get the two class (the words hide, otherwise they do not fit); "Working" with no states gets the cs class.
    const two = (/** @type {string} */ a, /** @type {string} */ b) => st[a] > 0 && st[b] > 0 ? ' two' : '';
    const top = sl ? `<div class="states">${cell('cw' + two('waiting', 'error'), one('waiting') + one('error'))}${cell('cr', one('working'))}${cell('cd' + two('done', 'exited'), one('done') + one('exited'))}${bgCell(true)}</div>`
      : n ? `<div class="status">${cell('cr cs', `<i></i><span class="k">${n}</span><span class="w"> ${I18n.form(n) === 0 ? I18n.t('projects.rabotaet', 'работает') : I18n.t('projects.rabotayut', 'работают')}</span>`, `color:${STATES.working.color}`)}${bgCell(true)}</div>`
        : `<div class="status">${bgCell(false)}</div>`;
    const ag = kindsLine(p.id);
    const right = n || sl || b ? `<div class="right">${top}${ag ? `<span class="c ca">${ag}</span>` : ''}</div>` : '<div class="cols0"></div>';
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    const err = !needOf(p.id) && (st.error || 0) > 0;
    return `<div class="row trow${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${err ? ' err' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}">
      <div class="pic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 16)}</div>
      <div class="text"><div class="nc"><div class="n" title="${esc(p.name)}">${esc(p.name)}</div>${waitBadge(p.id)}</div><div class="p" title="${esc(p.path)}">${pathCell(p.path)}</div></div>${right}</div>`;
  }

  /** @param {any} p */
  function row(p) {
    if (tableOn()) return trow(p);
    const n = state.counts[p.id] || 0;
    // On the right there are two lines, like the name and path on the left: states on top, who is running below (sample t27).
    // If there are no states yet (the agent has not answered yet, a plain terminal, an old main process), the old "N working" line is on top.
    const sl = statesLine(p.id);
    const b = bgOf(p.id);
    const bgSpan = b ? `<span class="bg">${bgText(b)}</span>` : '';
    const top = sl ? `<div class="states">${sl}${bgSpan}</div>` : n ? `<div class="status"><i></i>${n} ${I18n.form(n) === 0 ? I18n.t('projects.rabotaet', 'работает') : I18n.t('projects.rabotayut', 'работают')}${bgSpan}</div>`
      : `<div class="status">${bgSpan.replace(' · ', '')}</div>`;
    const status = n || sl || b ? `<div class="right">${top}${kindsLine(p.id)}</div>` : '';
    // The colour must be #rrggbb, otherwise grey (svg() does the same).
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    return `<div class="row${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}">
      <div class="pic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 18)}</div>
      <div class="text"><div class="n">${esc(p.name)}</div><div class="p">${esc(p.path)}</div></div>${waitBadge(p.id)}${status}</div>`;
  }

  /** A tile: a colour stripe, an icon, the name, below the name who is running, and at the bottom the states as icons. If nothing runs, the bottom is empty (sample t27). @param {any} p */
  function tile(p) {
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    if (/^(kermach|termius)$/.test(document.documentElement.dataset.ui || '')) return ktile(p, color);
    return `<div class="tile${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}" style="--c:${color}">
      <div class="top">${projectArt(p, color, 20)}<div class="n">${esc(p.name)}</div>${waitBadge(p.id)}</div><div class="sub">${kindsLine(p.id)}</div>`
      + `<div class="bot">${statesLine(p.id, true)}${bgOf(p.id) ? `<span class="bg" title="${esc(bgText(bgOf(p.id)).slice(3))}">${bgText(bgOf(p.id))}</span>` : ''}</div></div>`;
  }

  /**
   * A tile of the new look (t2171, screen 3, fragment p03 of the layout): the project icon in place of the colour, the name, a short path (trimmed in the middle, the full one is in the tooltip),
   * and below, on one line, who is running and the states as an icon with a number. A project waiting for an answer gets a frame in the "waiting" colour, an error gets a red one.
   * The classes are the old ones (.top .n, .sub .agents, .bot .st, .bg, need, kb, fresh, --c): probes check against them. @param {any} p @param {string} color
   */
  function ktile(p, color) {
    const err = !needOf(p.id) && (statesOf(p.id).error || 0) > 0;
    const b = bgOf(p.id);
    return `<div class="tile ktile${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${err ? ' err' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}" style="--c:${color}">
      <div class="top"><div class="tpic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 16)}</div><div class="n">${esc(p.name)}</div>${waitBadge(p.id)}</div>`
      + `<div class="tpath">${pathCell(p.path)}</div>`
      + `<div class="tline"><div class="sub">${kindsLine(p.id)}</div><div class="bot">${statesLine(p.id, true)}${b ? `<span class="bg" title="${esc(bgText(b).slice(3))}">${bgText(b)}</span>` : ''}</div></div></div>`;
  }

  /** The switch in the new look is two buttons with words (layout p06); in old looks it is icons. */
  function viewsText() {
    if (!secOn()) return false;
    $('vList').innerHTML = `<span class="vw">${esc(I18n.t('projects.spisok', 'Список'))}</span>`;
    $('vTiles').innerHTML = `<span class="vw">${esc(I18n.t('projects.plitka', 'Плитка'))}</span>`;
    return true;
  }

  // The switch icons: three bars for the list, four squares for tiles. The chosen one is lighter.
  const listIcon = (/** @type {string} */ c) => `<svg width="14" height="14" viewBox="0 0 14 14"><path d="M2 3.5h10M2 7h10M2 10.5h10" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/></svg>`;

  function render() {
    const q = /** @type {HTMLInputElement} */ ($('q')).value.trim().toLowerCase();
    // The left column section (t2155). Search covers all projects whichever section is chosen: the general feed with groups is shown.
    const sNow = secNow();
    const known0 = new Set(state.groups.map((g) => g.id));
    const inSec = sNow !== 'all' && !q;
    const base = inSec ? state.projects.filter((p) => secHas(sNow, p, known0)) : state.projects;
    const shown = q ? state.projects.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)) : base;
    const total = state.projects.length;
    $('secName').textContent = q || !secOn() ? '' : secLabel(sNow);
    $('total').textContent = q ? I18n.t('projects.naydenoIz', 'найдено {length} из {total}', { length: shown.length, total: total }) : `${base.length} ${plural(base.length, [I18n.t('projects.proekt', 'проект'), I18n.t('projects.proekta', 'проекта'), I18n.t('projects.proektov', 'проектов')])}`;
    // Next to it is the total number of agents (sample t27: "32 projects · 15 agents"). It is a separate element: checks verify #total.
    const ag = base.reduce((s, p) => s + (state.agents[p.id] || 0), 0);
    $('allAgents').textContent = q ? '' : `· ${ag} ${plural(ag, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}`
      + bgText(q ? 0 : base.reduce((s, p) => s + bgOf(p.id), 0));
    // And the total that need an answer (sample t27), also a separate element: checks verify #allAgents.
    const need = base.reduce((s, p) => s + needOf(p.id), 0);
    $('allNeed').innerHTML = q || !need ? '' : `· ${glyph('waiting')}${need} ${plural(need, STATES.waiting.words)}`;
    // "Pinned" comes first: a pinned project is only here and is not repeated in its own group.
    // Then come the groups as headings in file order (first the Orca order, then changed with "Up" and "Down", t774); projects with no group come last, under "No group".
    // An empty group is visible: a just created one must be seen so that a project can be dragged into it. While searching there are no empty blocks; an empty "Pinned" and "No group" are never visible.
    // Inside a block, recently opened ones come first; never opened ones follow them, in file order (the manual Orca order).
    // A collapsed group is one heading line with a summary. While searching, what is found is shown in collapsed groups too:
    // the person searched, so wants to see it; the arrows do not work during a search, and the collapsed state is remembered as it was.
    const known = new Set(state.groups.map((g) => g.id));
    const rest = shown.filter((p) => !p.pinned);
    // The "recent first" order uses the openedAt snapshot (t2168): opening a project does not move rows while the person works in the window.
    // A project that is not in the snapshot (the first list, a just added one) enters the snapshot with the time at which it was seen.
    const snap = sortAt || (sortAt = new Map());
    for (const p of state.projects) if (!snap.has(p.id)) snap.set(p.id, p.openedAt || '');
    const at = (/** @type {any} */ p) => /** @type {string} */ (snap.get(p.id));
    const recent = (/** @type {any[]} */ items) => [...items].sort((a, b) => at(b).localeCompare(at(a)));
    const shutKeys = new Set(state.collapsed);
    // Tiles use the same blocks, order, collapsing and search; only the project card differs.
    const tiles = state.mode === 'tiles';
    const parts = [{ key: '', name: I18n.t('projects.zakreplennye', 'Закреплённые'), items: shown.filter((p) => p.pinned) },
      ...state.groups.map((g) => ({ key: g.id, name: g.name, items: rest.filter((p) => p.group === g.id) })),
      { key: NO_GROUP, name: I18n.t('projects.bezGruppy', 'Без группы'), items: rest.filter((p) => !p.group || !known.has(p.group)) }]
      .filter((g) => g.items.length || (!q && g.key && g.key !== NO_GROUP));
    // The appearing cascade of blocks (k-in, a 40 ms step) plays only on the first show and only in a visible window: render() runs on every agent reply,
    // and the list would flash; in the hidden window of the checks animation is paused, and the blocks would stay transparent in a snapshot (t664).
    // The window is shown on ready-to-show (projects-window.js), and the first list may arrive while it is still hidden; then the cascade belongs to the first list in the visible window.
    const cascade = !shownOnce && document.visibilityState === 'visible';
    if (cascade) shownOnce = true;
    // A section other than "All projects" is one card of rows with no group heading; if empty, a phrase. If there are no projects at all, it is the first run, as before.
    const secItems = inSec ? recent(shown) : [];
    const html = !total ? '' : inSec ? (secItems.length ? `<div class="gcard sec">${tiles ? `<div class="tiles">${secItems.map(tile).join('')}</div>` : secItems.map(row).join('')}</div>`
      : emptyBox(`<div class="secEmpty">${esc(secEmpty(sNow))}</div>`, `<button class="bbtn eact" data-go="all">${esc(secLabel('all'))}</button>`)) : parts.map((g, i) => {
      const shut = !q && !!g.key && shutKeys.has(g.key);
      // A collapsed group where someone needs an answer is highlighted like a row: the project inside is not visible, but it must not be left waiting.
      const need = shut && g.items.some((p) => needOf(p.id));
      const head = `<div class="group${shut ? ' shut' : ''}${need ? ' need' : ''}${g.key && g.key === turned ? ' turn' : ''}"${g.key ? ` data-key="${esc(g.key)}"` : ''}${g.key && !q ? ` title="${shut ? I18n.t('common.maximize', 'Развернуть') : I18n.t('common.minimize', 'Свернуть')}"` : ''}>`
        + `${g.key ? chevron() : svg('pin', tc('muted', '#8D91A5'), 12)}<span class="gn">${esc(g.name)}</span>${shut ? summary(g.items) : `<span class="gc">${g.items.length}</span>`}</div>`;
      // A block is a .gcard wrapper: a card in the new look, absent in old themes (display: contents). The heading is first in it: t164-pin finds the row's block through previousElementSibling.
      const open = `<div class="gcard${cascade ? ' k-in' : ''}"${cascade ? ` style="animation-delay:${i * 40}ms"` : ''}>`;
      if (shut) return `${open}${head}</div>`;
      if (!g.items.length) return `${open}${head}<div class="gempty">${I18n.t('projects.peretaschiteSyudaProekt', 'Перетащите сюда проект')}</div></div>`;
      const items = recent(g.items);
      return open + head + (tiles ? `<div class="tiles">${items.map(tile).join('')}</div>` : items.map(row).join('')) + '</div>';
    }).join('');
    turned = '';
    // The table column headers (t2164) sit above all rows, outside the group cards: probes find the row's block through previousElementSibling.
    const head = html && !tiles && tableOn() && /class="row /.test(html) ? tableHead() : '';
    // A class, not :has in styles: :has forces styles to be rechecked on every page change (t2163).
    $('list').classList.toggle('tbl', !!head);
    // A search with no results (t2171): in the new look a phrase and "Clear search"; the #empty text is the old one (step3-6 checks it).
    const none = `<div id="empty">${I18n.t('projects.nichegoNeNaydeno', 'Ничего не найдено')}</div>`;
    $('list').innerHTML = html ? head + html : (total ? (secOn() ? emptyBox(none, `<button id="emptyClear" class="bbtn">${esc(I18n.t('projects.emptyClear', 'Стереть поиск'))}</button>`) : none) : firstRun());
    const ec = $('emptyClear');
    if (ec) ec.onclick = () => { /** @type {HTMLInputElement} */ ($('q')).value = ''; kbSel = ''; render(); $('q').focus(); };
    for (const b of /** @type {NodeListOf<HTMLElement>} */ ($('list').querySelectorAll('.eact[data-go]'))) b.onclick = () => choose(/** @type {string} */ (b.dataset.go));
    const ea = $('emptyAdd'), eo = $('emptyOrca');
    if (ea) ea.onclick = () => $('add').click();
    if (eo) eo.onclick = fromOrca;
    // The button works on unpinned blocks that hold projects: if all are collapsed it says "Expand all", otherwise "Collapse unpinned".
    const keys = parts.filter((g) => g.key).map((g) => g.key);
    const allShut = keys.length > 0 && keys.every((k) => shutKeys.has(k));
    const fold = /** @type {HTMLButtonElement} */ ($('fold'));
    fold.innerHTML = `${foldIcon(!allShut)}<span>${allShut ? I18n.t('projects.razvernutVse', 'Развернуть все') : I18n.t('projects.svernutNezakreplennye', 'Свернуть незакреплённые')}</span>`;
    // What a click will do is kept as a flag on the button, not read from the caption: the caption is in the program language (t731).
    fold.dataset.allShut = allShut ? '1' : '';
    fold.disabled = !!q || !keys.length;
    fold.title = q ? I18n.t('projects.pokaIdetPoiskGruppy', 'Пока идёт поиск, группы не сворачиваются') : '';
    // There is something to collapse only in "All projects" (t2155).
    fold.hidden = sNow !== 'all';
    if (!viewsText()) {
      $('vList').innerHTML = listIcon(tiles ? tc('muted', '#8D91A5') : tc('text', '#C9D0DC'));
      $('vTiles').innerHTML = svg('grid', tiles ? tc('text', '#C9D0DC') : tc('muted', '#8D91A5'), 14);
    }
    $('list').classList.toggle('tl', tiles && secOn());
    $('secBtn').innerHTML = svg('sidebar', tc('text', '#C9D0DC'), 14);
    $('vList').classList.toggle('on', !tiles);
    $('vTiles').classList.toggle('on', tiles);
    renderSide();
  }

  /**
   * The left column (t2155): "Waiting for an answer", "Working", a divider, "All projects", "Pinned", the groups in order, "No group"; each has a project count.
   * The counts cover all projects and search does not change them. While a search runs, the chosen section is not highlighted: the feed shows results from all projects,
   * and a highlight would say that the section changed. The section is remembered and returns when the search is cleared.
   * An empty "Pinned" and "No group" are hidden, as in the feed, unless chosen. "+ New group" (#newGroup) moves to the bottom of the column.
   */
  // When narrower than 900 px (t2171) the column is behind a button, and "New group" stays in the count row, in view, as before.
  function placeNewGroup() {
    const ng = $('newGroup');
    if (!secOn() || !wideMq.matches) { if (ng.parentElement !== $('count')) $('fold').before(ng); }
    else if (ng.parentElement !== $('secs')) $('secs').appendChild(ng);
  }
  function renderSide() {
    placeNewGroup();
    if (!secOn()) return;
    const box = $('secList');
    const focused = /** @type {HTMLElement | null} */ (document.activeElement && box.contains(document.activeElement) ? document.activeElement.closest('.si') : null);
    const keepFocus = focused ? focused.dataset.sec : '';
    const q = searching();
    const cur = secNow();
    const known = new Set(state.groups.map((g) => g.id));
    const of = (/** @type {string} */ s) => state.projects.filter((p) => secHas(s, p, known));
    const agOf = (/** @type {any[]} */ items) => items.reduce((n, p) => n + (state.agents[p.id] || 0), 0);
    const agWord = (/** @type {number} */ n) => `${n} ${plural(n, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}`;
    const tabTo = q ? 'all' : cur;
    /** @param {string} key @param {string} icon @param {string} name @param {any[]} items @param {{ cls?: string, gid?: string, drop?: boolean, more?: boolean, dot?: boolean }} [o] */
    const item = (key, icon, name, items, o = {}) => {
      const on = !q && key === cur;
      const title = o.gid || key === 'g:' + NO_GROUP || key === 'pin' ? `${name} · ${agWord(agOf(items))}` : name;
      return `<div class="si${o.cls ? ' ' + o.cls : ''}${on ? ' on' : ''}" role="option" aria-selected="${on}" tabindex="${key === tabTo ? 0 : -1}" data-sec="${esc(key)}"`
        + `${o.gid ? ` data-gid="${esc(o.gid)}"` : ''}${o.drop ? ' data-drop="1"' : ''} title="${esc(title)}">`
        + `<span class="ic">${icon}</span><span class="nm">${esc(name)}</span>${o.dot ? '<i class="nd"></i>' : ''}<span class="cn">${items.length}</span>`
        + `${o.more ? `<span class="more" role="button" title="${esc(I18n.t('projects.secMore', 'Меню группы'))}">⋯</span>` : ''}</div>`;
    };
    const parts = [
      item('wait', glyph('waiting'), secLabel('wait'), of('wait'), { cls: 'wait' }),
      item('run', glyph('working'), secLabel('run'), of('run')),
      '<div class="sep" role="separator"></div>',
      item('all', svg('layers', tc('muted', '#8D91A5'), 14), secLabel('all'), state.projects),
    ];
    const pins = of('pin');
    if (pins.length || cur === 'pin') parts.push(item('pin', svg('pin', tc('muted', '#8D91A5'), 14), secLabel('pin'), pins));
    for (const g of state.groups) {
      const items = of('g:' + g.id);
      parts.push(item('g:' + g.id, svg('folder', tc('muted', '#8D91A5'), 14), g.name, items, { cls: 'grp', gid: g.id, drop: true, more: true, dot: items.some((p) => needOf(p.id)) }));
    }
    const none = of('g:' + NO_GROUP);
    if (none.length || cur === 'g:' + NO_GROUP) parts.push(item('g:' + NO_GROUP, svg('folder', tc('faint', '#5E6278'), 14), secLabel('g:' + NO_GROUP), none, { drop: true }));
    box.innerHTML = parts.join('');
    if (keepFocus) /** @type {HTMLElement | null} */ (box.querySelector(`.si[data-sec="${CSS.escape(keepFocus)}"]`))?.focus();
  }

  /** A project was added or created, and it must be visible (t2155): the chosen section, unless it is "All projects", may not show it. */
  function toAll() {
    if (sec === 'all') return;
    sec = 'all';
    t.projects.setSection('all').catch(() => null);
  }
  /** Choose a section and remember it. A choice during a search clears the search: the person left the results for a section. @param {string} s */
  async function choose(s) {
    const qi = /** @type {HTMLInputElement} */ ($('q'));
    if (s === sec && !qi.value) return;
    qi.value = '';
    sec = s;
    kbSel = '';
    render();
    $('list').scrollTop = 0;
    const r = await t.projects.setSection(s).catch(() => null);
    if (r && r.error) showError(r.error);
  }

  /** The summary of a collapsed group: "16 projects · 4 agents", and if there is one, "1 needs an answer". Agents are live Claude, Codex and agents from the system (t330). @param {any[]} items */
  function summary(items) {
    const ag = items.reduce((s, p) => s + (state.agents[p.id] || 0), 0);
    const need = items.reduce((s, p) => s + needOf(p.id), 0);
    // The number that need an answer is a separate .need element: the checks of t28 verify the .sum text.
    return `<span class="sum">${items.length} ${plural(items.length, [I18n.t('projects.proekt', 'проект'), I18n.t('projects.proekta', 'проекта'), I18n.t('projects.proektov', 'проектов')])} · ${ag} ${plural(ag, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}</span>`
      + (need ? `<span class="need">${glyph('waiting')}${need} ${plural(need, STATES.waiting.words)}</span>` : '');
  }

  /** A search is running: the field has text (like q in render). */
  const searching = () => !!(/** @type {HTMLInputElement} */ ($('q')).value.trim());
  /** Collapse or expand groups and remember it. @param {string[]} keys @param {boolean} shut */
  async function collapse(keys, shut) {
    const r = await t.projects.collapse(keys, shut);
    if (r.error) return showError(r.error);
    state.collapsed = r.collapsed;
    // One group (a click on its heading): its arrow turns with an animation, because the list is redrawn and a transition would not play.
    turned = keys.length === 1 ? keys[0] : '';
    render();
  }

  /** Switch the view and remember it. @param {'list' | 'tiles'} mode */
  async function setMode(mode) {
    if (state.mode === mode) return;
    const r = await t.projects.setMode(mode);
    if (r.error) return showError(r.error);
    state.mode = r.mode;
    render();
  }

  // The list request number: a reply older than the one already shown is not drawn, because a direct refresh() and a delayed one may return out of order.
  let asked = 0, applied = 0;
  // The scheme changed (t185): icons and the list are redrawn in its colours; before the first list there is nothing to draw.
  if (/** @type {any} */ (window).Theme) /** @type {any} */ (window).Theme.onChange(() => { topIcons(); if (applied) render(); });
  // An empty list is the first run (t1266): what a project is, "Add folder", where the guide is; if Orca exists, a button moves its projects.
  // A clean data folder does not read Orca by itself (t1206), so the move happens only on request.
  let orcaHas = false;
  t.projects.orcaHas().then((/** @type {boolean} */ v) => { orcaHas = v === true; if (!state.projects.length) render(); }, () => {});
  /** An empty place modelled on EmptyState (t2171): an empty-place sign, a phrase, one button saying what to do. @param {string} text phrase markup @param {string} action button markup */
  const emptyBox = (text, action) => `<div class="emptyBox"><div class="epic"></div>${text}${action}</div>`;
  const firstRun = () => `<div id="empty" class="first"><div class="epic"></div>`
    + `<div class="ask">${I18n.t('projects.firstTitle', 'Проектов пока нет')}</div>`
    + `<p>${I18n.t('projects.firstWhat', 'Проект — это папка на диске. В его окне терминалы и агенты (Claude Code, Codex) работают в этой папке, а вкладки сохраняются до следующего раза.')}</p>`
    + `<div class="btns"><button id="emptyAdd" class="bbtn">${I18n.t('projects.dobavitPapku', 'Добавить папку')}</button>`
    + (orcaHas ? `<button id="emptyOrca" class="bbtn">${I18n.t('projects.orcaImport', 'Перенести проекты из Орки')}</button>` : '') + `</div>`
    + `<p class="guide">${I18n.t('projects.firstGuide', 'Подробнее — в руководстве, глава «Проекты». Руководство лежит рядом с установщиком Kermach.')}</p></div>`;
  async function fromOrca() {
    showError('');
    const r = await t.projects.orcaImport();
    if (r.error) return showError(r.error);
    await refresh();
  }

  async function refresh() {
    const my = ++asked;
    const s = await t.projects.list();
    if (my < applied) return;
    applied = my;
    state = s;
    if (!secLoaded) { secLoaded = true; if (typeof s.section === 'string') sec = s.section; }
    if (dragId) renderLater = true; else render();
  }

  // Daemon events (terminal theme change, opened, closed) come in bursts: the whole list is not redrawn for each one (t63).
  // At most once per GAP ms and not before the previous request returned. The first event after quiet goes at once, and the last one in a burst
  // is not lost: the request goes after it and sees the final state. This is how Orca refreshes the project list (runtime-project-refresh-scheduler, 250 ms).
  const GAP = 250;
  let busy = false, again = false, lastAt = 0;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let timer = 0;
  function refreshSoon() {
    if (busy) { again = true; return; }
    if (timer) return;
    timer = setTimeout(async () => {
      timer = 0;
      busy = true;
      lastAt = Date.now();
      try { await refresh(); } finally {
        busy = false;
        if (again) { again = false; refreshSoon(); }
      }
    }, Math.max(0, lastAt + GAP - Date.now()));
  }

  // The "waiting for you" icons (t1127): a journal was appended to or a mark was set (history:changed); a tab waits or works (a daemon event, refreshSoon).
  // At most once per WAITS_MS: the main part scans the database of all conversations. When the reply arrives, redraw if the numbers changed.
  const WAITS_MS = 1500;
  let waitsBusy = false, waitsAgain = false;
  /** @type {ReturnType<typeof setTimeout> | 0} */ let waitsTimer = 0;
  async function loadWaits(fresh = false) {
    if (waitsBusy) { waitsAgain = true; return; }
    waitsBusy = true;
    const r = await t.plugin.call('history', 'history:waits', !!fresh).catch(() => null);
    waitsBusy = false;
    const next = r && r.counts && typeof r.counts === 'object' ? r.counts : {};
    if (JSON.stringify(next) !== JSON.stringify(waits)) { waits = next; if (applied && !dragId) render(); }
    if (waitsAgain) { waitsAgain = false; waitsSoon(); }
  }
  function waitsSoon(fresh = false) {
    if (waitsTimer) return;
    waitsTimer = setTimeout(() => { waitsTimer = 0; loadWaits(fresh); }, WAITS_MS);
  }

  /** @param {string} msg */
  // In the new look (t2171, modelled on Notice) it is a bar with a ✕ sign and a "Close" cross; the #error text is the message itself, and the cross has no text (probes check the text).
  const showError = (msg) => {
    const e = $('error');
    e.textContent = msg;
    e.style.display = msg ? (secOn() ? 'flex' : 'block') : 'none';
    if (!msg) return;
    const x = document.createElement('button');
    x.id = 'errorX';
    x.title = I18n.t('common.close', 'Закрыть');
    x.innerHTML = svg('close', tc('muted', '#8D91A5'), 12);
    x.onclick = () => showError('');
    e.appendChild(x);
  };

  // Focus goes to search at once, from code. Chromium applies the autofocus attribute only at the nearest frame: a window opened earlier
  // already holds focus, and the console shows "Autofocus processing was blocked" (t897).
  $('q').focus();
  $('q').addEventListener('input', () => { kbSel = ''; render(); });
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Escape') { /** @type {HTMLInputElement} */ ($('q')).value = ''; kbSel = ''; render(); } });
  // Arrows and Enter (d116): focus stays in search, so the query can still be typed. Down from search goes to the first found project,
  // up and down go to the neighbouring row (in tiles, the tile below or above, the nearest horizontally), and in tiles left and right go to the neighbouring tile.
  // Up from the first one clears the highlight and returns to search. Enter opens the highlighted one. While a dialog (menu, settings) is open, the keys belong to it.
  document.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.querySelector('.dlg, .dlg-menu') || drag) return;
    const tgt = /** @type {HTMLElement} */ (e.target);
    if (tgt !== document.body && tgt !== $('q') && !$('list').contains(tgt)) return;
    const items = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#list .row, #list .tile')]);
    const i = items.findIndex((el) => el.dataset.id === kbSel);
    if (e.key === 'Enter') {
      if (i < 0) return;
      e.preventDefault();
      t.projects.open(kbSel);
      return;
    }
    const tiles = state.mode === 'tiles';
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (!tiles || i < 0)) return;
    e.preventDefault();
    if (!items.length) return;
    /** @type {HTMLElement | null} */
    let next = null;
    if (i < 0) next = e.key === 'ArrowDown' ? items[0] : null;
    else if (e.key === 'ArrowLeft') next = items[i - 1] || items[i];
    else if (e.key === 'ArrowRight') next = items[i + 1] || items[i];
    else {
      // The nearest row below or above; in it, the element nearest by the middle. For a list this is just the neighbouring row.
      const cur = items[i].getBoundingClientRect();
      const mid = cur.left + cur.width / 2;
      const down = e.key === 'ArrowDown';
      const rowOf = items.filter((el) => { const r = el.getBoundingClientRect(); return down ? r.top >= cur.bottom - 1 : r.bottom <= cur.top + 1; });
      if (rowOf.length) {
        const edge = down ? Math.min(...rowOf.map((el) => el.getBoundingClientRect().top)) : Math.max(...rowOf.map((el) => el.getBoundingClientRect().top));
        const line = rowOf.filter((el) => Math.abs(el.getBoundingClientRect().top - edge) < 2);
        next = line.reduce((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.abs(rb.left + rb.width / 2 - mid) < Math.abs(ra.left + ra.width / 2 - mid) ? b : a; });
      } else next = down ? items[i] : null;
    }
    for (const el of items) el.classList.remove('kb');
    kbSel = next ? /** @type {string} */ (next.dataset.id) : '';
    if (next) { next.classList.add('kb'); next.scrollIntoView({ block: 'nearest' }); }
    $('q').focus();
  });
  // Ctrl K (Cmd K on macOS) goes to search with the text selected (t679). While a dialog (settings, menu, question) is open, the key belongs to it, not to search.
  const mac = /** @type {any} */ (window).Keys.mac;
  $('qKbd').textContent = mac ? '⌘K' : 'Ctrl K';
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyK' || e.shiftKey || !/** @type {any} */ (window).Keys.mod(e, mac) || document.querySelector('.dlg, .dlg-menu')) return;
    e.preventDefault();
    const q = /** @type {HTMLInputElement} */ ($('q'));
    q.focus();
    q.select();
  });
  // The "Automations N" button (t252): the automations window; the number is the user's own automations, and green means there is a run that was not opened.
  // If the plugin is off in "Settings", there is no button, and the Scheduler tasks remain. The caption is set from code: markup that JS changes is not translated by data-i18n (t287).
  $('autos').onclick = () => t.plugin.call('automations', 'auto:open', {});
  // The "Dashboard" button (t1402): the window with a map of pinned projects (main\dashboard-window.js, a core part behind plugin:call). With no bridge there is no button.
  $('dash').hidden = !(t.plugin && t.plugin.call);
  $('dash').onclick = () => t.plugin.call('dashboard', 'dashboard:open');
  const autosText = () => {
    $('autosName').textContent = I18n.t('auto.name', 'Автоматизации');
    $('autos').title = I18n.t('auto.buttonTitle', 'Задания для агента по расписанию');
  };
  const autos = async () => {
    const s = await t.plugin.call('automations', 'auto:summary', '');
    $('autos').hidden = !s || !!s.error || !!s.off;
    if (!s || s.error || s.off) return void fitSoon();
    $('autosN').textContent = String(s.n);
    $('autosN').classList.toggle('new', !!s.unseen);
    fitSoon();
  };
  autosText();
  autos();
  // The header in one line (t2153, screen 3): only in the Kermach and Termius Dark looks; old looks keep the old header.
  const frameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');
  // What does not fit is hidden one item at a time: "Kermach", "Projects" (the window is already open), then the sections, into the "..." menu, the rare ones first.
  // Search is not narrower than 160 px (style), and the "Ctrl K" hint stays while search has room. Words have different lengths, so the width is measured, not set by a number.
  const FOLD = ['autos', 'settings', 'navTasks', 'dash'];
  const bar = $('bar');
  function fit() {
    const all = ['navProjects', ...FOLD];
    document.body.classList.remove('nobrand');
    bar.classList.remove('nokbd');
    for (const id of all) $(id).classList.remove('away');
    $('navMore').hidden = true;
    if (!frameOn()) return;
    const over = () => bar.scrollWidth > bar.clientWidth;
    // The hint does not stop search from shrinking, but the text in the field matters more: the hint needs 240 px or more.
    if (over()) document.body.classList.add('nobrand');
    if (over()) $('navProjects').classList.add('away');
    for (const id of FOLD) {
      if (!over()) break;
      if ($(id).hidden) continue;
      $('navMore').hidden = false;
      $(id).classList.add('away');
    }
    $('navMore').classList.toggle('new', $('autos').classList.contains('away') && $('autosN').classList.contains('new'));
    bar.classList.toggle('nokbd', $('search').clientWidth < 240);
  }
  // A timer, not a frame: a hidden window has no frames (d1052).
  /** @type {ReturnType<typeof setTimeout> | 0} */ let fitTimer = 0;
  const fitSoon = () => { if (!fitTimer) fitTimer = setTimeout(() => { fitTimer = 0; fit(); }, 0); };
  const headText = () => {
    /** @type {HTMLInputElement} */ ($('q')).placeholder = frameOn() ? I18n.t('projects.findHint', 'Найти проект или путь…') : I18n.t('projects.poiskPoImeniIli', 'Поиск по имени или пути');
    $('addMenuName').textContent = I18n.t('projects.addMenu', '+ Проект');
    $('navMore').title = I18n.t('projects.navMore', 'Остальные разделы');
    $('navTasks').title = I18n.t('projects.tasksTitle', 'Дела всех проектов: число — на сегодня и просроченные');
    fitSoon();
  };
  $('addMenu').onclick = async () => {
    const r = $('addMenu').getBoundingClientRect();
    const id = await D.menu(r.left, r.bottom + 4, [
      { id: 'new', label: I18n.t('projects.newProject', 'Новый проект'), icon: 'plus' },
      { id: 'add', label: I18n.t('projects.dobavitPapku', 'Добавить папку'), icon: 'folder' },
    ]);
    if (id === 'new') newBtn.click();
    if (id === 'add') $('add').click();
  };
  $('navMore').onclick = async () => {
    const r = $('navMore').getBoundingClientRect();
    const label = (/** @type {string} */ id) => {
      const n = id === 'autos' ? $('autosN').textContent : id === 'navTasks' ? ($('navTasksN').textContent || '').replace(/\D/g, '') : '';
      return ($(id).querySelector('.lbl')?.textContent || '') + (n ? ' · ' + n : '');
    };
    const ids = ['dash', 'navTasks', 'autos', 'settings'].filter((id) => !$(id).hidden && $(id).classList.contains('away'));
    const id = await D.menu(r.left, r.bottom + 4, ids.map((x) => ({ id: x, label: label(x) })));
    if (id) $(id).click();
  };
  // "Tasks · N": the number is as in the row of the project window, but across all projects. The main process reads the task files, so it runs at most once per 30 s and not in a minimised window.
  $('navTasks').onclick = async () => {
    showError('');
    const r = await t.plugin.call('tasks', 'tasks:open');
    if (r && r.error) showError(r.error);
  };
  const tasks = async () => {
    if (!t.plugin) return;
    const s = await t.plugin.call('tasks', 'tasks:summary').catch(() => null);
    $('navTasks').hidden = !!(s && s.off);
    if (s && !s.off && !s.error) $('navTasksN').textContent = s.n ? ' · ' + s.n : '';
    fitSoon();
  };
  headText();
  tasks();
  setInterval(() => { if (!document.hidden) tasks(); }, 30000);
  window.addEventListener('focus', () => tasks());
  // A new "recent first" order (t2168) is taken when the window came to the front again after another window (by keys, by the taskbar)
  // and the mouse was not pressed in the window for half a second after that. If the window was brought forward by a click, the order does not change: the click went into a row,
  // and the row must not move out from under the cursor. If the window is hidden or minimised, the order updates at once: nobody sees it.
  const RESORT_QUIET = 500;
  let mouseDown = false, lastPress = 0;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let resortTimer = 0;
  const resortNow = () => {
    if (resortTimer) clearTimeout(resortTimer);
    resortTimer = 0;
    if (!sortAt) return;
    sortAt = null;
    if (dragId) renderLater = true; else render();
  };
  window.addEventListener('pointerdown', () => { mouseDown = true; lastPress = Date.now(); if (resortTimer) clearTimeout(resortTimer); resortTimer = 0; }, true);
  window.addEventListener('pointerup', () => { mouseDown = false; lastPress = Date.now(); }, true);
  window.addEventListener('focus', () => {
    if (!sortAt || mouseDown || Date.now() - lastPress < RESORT_QUIET) return;
    if (resortTimer) clearTimeout(resortTimer);
    resortTimer = setTimeout(() => { resortTimer = 0; if (!mouseDown && Date.now() - lastPress >= RESORT_QUIET) resortNow(); }, RESORT_QUIET);
  });
  window.addEventListener('blur', () => { mouseDown = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) resortNow(); });
  t.settings.onChanged(tasks);
  window.addEventListener('resize', fitSoon);
  new ResizeObserver(fitSoon).observe(bar);
  new MutationObserver(() => { headText(); if (applied) render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
  // When the window becomes wider or narrower than 900 px, the column appears or hides (t2155), and the list follows the visible section.
  // A matchMedia change event in a hidden window arrives only with a frame (t2171: "New group" stayed in the count row), so the same check also runs on resize.
  let lastWide = wideMq.matches;
  const onWide = () => { if (wideMq.matches === lastWide) return; lastWide = wideMq.matches; secsOpen(false); if (applied) render(); else placeNewGroup(); };
  wideMq.addEventListener('change', onWide);
  window.addEventListener('resize', onWide);
  I18n.onChange(() => setTimeout(headText, 0));
  t.plugin.on('automations', 'changed', () => autos());
  t.settings.onChanged(autos);
  I18n.onChange(autosText);
  $('add').onclick = async () => {
    showError('');
    const dir = await t.projects.pickFolder();
    if (!dir) return;
    const r = await t.projects.add(dir);
    if (r.error) return showError(r.error);
    fresh = r.project.id;
    toAll();
    /** @type {HTMLInputElement} */ ($('q')).value = '';
    // If the block the project landed in is collapsed, expand it, otherwise the added project is not visible.
    const known = state.groups.some((g) => g.id === r.project.group);
    const key = r.project.pinned ? '' : known ? r.project.group : NO_GROUP;
    if (key && state.collapsed.includes(key)) await t.projects.collapse([key], false);
    await refresh();
    document.querySelector(`#list [data-id="${fresh}"]`)?.scrollIntoView({ block: 'nearest' });
    // A just added folder gets "Colour, icon and name" at once (d150): earlier the colour and icon were hidden in the right click, and the name could not be changed.
    // On cancel the project keeps the folder name and the grey colour. If the folder was already in the list, there is no dialog.
    if (!r.added) return;
    const p = r.project;
    const look = await D.colorIcon({ name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image || '', rename: true });
    if (!look) return;
    const u = await t.projects.update(p.id, look);
    if (u.error) return showError(u.error);
    await refresh();
  };
  // "New project" (t1174, the git design document item (g), layout spikes\t1165-git-design new-*.png): a button before "Add folder".
  // A choice of variant by tile, a name, a folder (by default <new projects folder>\<name> until it is edited by hand), and a history checkbox.
  // The dialog is its own markup on the classes dlg-back / dlg / .field / .btns: themes style it like the dialogs.js dialogs.
  const newBtn = document.createElement('button');
  newBtn.id = 'newProj';
  newBtn.className = 'bbtn';
  newBtn.innerHTML = '<span id="newIcon"></span><span id="newName"></span>';
  $('add').before(newBtn);
  const newText = () => {
    $('newIcon').innerHTML = svg('plus', tc('accent', '#21B568'), 14);
    $('newName').textContent = I18n.t('projects.newProject', 'Новый проект');
  };
  newText();
  I18n.onChange(newText);
  const npStyle = document.createElement('style');
  npStyle.textContent = `
    .dlg.np .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .dlg.np .tl { display: flex; gap: 10px; padding: 10px 12px; border: 1px solid rgba(var(--muted-rgb),.22); border-radius: 8px; background: var(--hover); cursor: default; }
    .dlg.np .tl.on { border-color: var(--focus); box-shadow: 0 0 0 1px var(--focus); }
    .dlg.np .tl .ti { width: 30px; height: 30px; border-radius: 7px; display: grid; place-items: center; flex: none; }
    .dlg.np .tl b { display: block; font-weight: 600; }
    .dlg.np .tl span.d { font-size: 12px; color: var(--muted); }
    .dlg.np .lead { color: var(--muted); }
    .dlg.np .fl { display: flex; flex-direction: column; gap: 4px; }
    .dlg.np .fl .cap { font-size: 12px; color: var(--muted); }
    .dlg.np .field { flex: none; height: 34px; box-sizing: border-box; }
    .dlg.np .row2 { display: flex; gap: 6px; }
    .dlg.np .row2 .field { flex: 1; }
    .dlg.np .pick { width: 34px; display: grid; place-items: center; border: 1px solid rgba(var(--muted-rgb),.18); border-radius: 4px; background: var(--hover); cursor: default; }
    .dlg.np .err { color: var(--danger); font-size: 12px; min-height: 0; }
    .dlg.np .err:empty { display: none; }
    .dlg.np .chk { display: flex; gap: 9px; align-items: flex-start; }
    .dlg.np .chk input { width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--button, var(--accent)); flex: none; }
    .dlg.np .hint { font-size: 12px; color: var(--muted); }`;
  document.head.appendChild(npStyle);
  newBtn.onclick = async () => {
    showError('');
    if (document.querySelector('.dlg')) return;
    const r = await t.projects.presets();
    if (!r || r.error) return showError((r && r.error) || I18n.t('projects.noPresets', 'нет вариантов'));
    /** @type {{ name: string, desc: string, icon: string, color: string, git: boolean, files: number }[]} */
    const list = r.presets;
    const sep = /^[a-zA-Z]:\\|\\\\/.test(r.base) ? '\\' : '/';
    let sel = list[0];
    let dirTouched = false;
    const tl = (/** @type {typeof sel} */ p, /** @type {number} */ i) => `<div class="tl${p === sel ? ' on' : ''}" data-i="${i}"><div class="ti" style="background:${esc(p.color)}">${svg(p.icon, '#FFFFFF', 17)}</div><div><b>${esc(p.name)}</b><span class="d">${esc(p.desc)}</span></div></div>`;
    const back = document.createElement('div');
    back.className = 'dlg-back';
    back.innerHTML = `<div class="dlg np" tabindex="-1" style="--w:640px"><div class="dlg-title"><div class="t">${esc(I18n.t('projects.newProject', 'Новый проект'))}</div><div class="x" title="${esc(I18n.t('common.close', 'Закрыть'))}">${svg('close', tc('text', '#C9D0DC'), 12)}</div></div>
      <div class="dlg-body scroll">
        <div class="lead">${esc(r.fromFile ? I18n.t('projects.newLead', 'Kermach создаст папку и заготовку: CLAUDE.md, PLAN.md, SESSION.md и папки варианта.') : I18n.t('projects.newLeadBare', 'Файла заготовок project-setup.md нет — Kermach создаст только папку.'))}</div>
        <div class="tiles">${list.map(tl).join('')}</div>
        <label class="fl"><span class="cap">${esc(I18n.t('projects.newNameCap', 'Название'))}</span><input class="field nm" spellcheck="false" maxlength="120"><span class="err e-name"></span></label>
        <div class="fl"><span class="cap">${esc(I18n.t('projects.newDirCap', 'Папка'))}</span><div class="row2"><input class="field dir" spellcheck="false"><div class="pick" title="${esc(I18n.t('projects.newPick', 'Выбрать папку'))}">${svg('folder', tc('muted', '#8D91A5'), 15)}</div></div><span class="err e-dir"></span></div>
        <label class="chk"><input type="checkbox" class="git"><div>${esc(I18n.t('projects.newGit', 'Вести историю изменений (git)'))}<div class="hint">${esc(I18n.t('projects.newGitHint', 'Точки возврата после работы агентов: что поменяли и откат одной кнопкой. У Исследования по умолчанию выключено.'))}</div></div></label>
        <span class="err e-all"></span>
        <div class="btns"><button class="cancel">${esc(I18n.t('common.cancel', 'Отмена'))}</button><button class="ok">${esc(I18n.t('projects.newCreate', 'Создать'))}</button></div>
      </div></div>`;
    document.body.appendChild(back);
    const dlg = /** @type {HTMLElement} */ (back.firstElementChild);
    const q = (/** @type {string} */ s) => /** @type {HTMLInputElement} */ (dlg.querySelector(s));
    const nm = q('.nm'), dir = q('.dir'), git = q('.git'), okBtn = /** @type {HTMLButtonElement} */ (/** @type {unknown} */ (q('.btns .ok')));
    const err = (/** @type {string} */ field, /** @type {string} */ msg) => { for (const f of ['name', 'dir', 'all']) q(`.e-${f}`).textContent = f === field ? msg : ''; };
    const follow = () => { if (!dirTouched) dir.value = nm.value.trim() ? `${r.base}${r.base.endsWith(sep) ? '' : sep}${nm.value.trim()}` : ''; };
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); };
    let busy = false;
    const create = async () => {
      if (busy) return;
      busy = true;
      okBtn.disabled = true;
      err('', '');
      try {
        const res = await t.projects.create({ name: nm.value, dir: dir.value, preset: sel.name, git: git.checked });
        if (!res || res.error) return err(res && res.field ? res.field : 'all', (res && res.error) || I18n.t('projects.notCreated', 'не создан'));
        close();
        fresh = res.project.id;
        toAll();
        /** @type {HTMLInputElement} */ ($('q')).value = '';
        await refresh();
        document.querySelector(`#list [data-id="${fresh}"]`)?.scrollIntoView({ block: 'nearest' });
        if (res.warn) showError(res.warn);
      } finally { busy = false; okBtn.disabled = false; }
    };
    const key = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && /** @type {HTMLElement} */ (e.target).tagName === 'INPUT') { e.preventDefault(); e.stopPropagation(); create(); }
    };
    document.addEventListener('keydown', key, true);
    /** @type {HTMLElement} */ (dlg.querySelector('.dlg-title .x')).onclick = close;
    /** @type {HTMLElement} */ (dlg.querySelector('.btns .cancel')).onclick = close;
    okBtn.onclick = create;
    /** @type {HTMLElement} */ (dlg.querySelector('.tiles')).addEventListener('click', (e) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.tl'));
      if (!el) return;
      sel = list[Number(el.dataset.i)];
      for (const x of dlg.querySelectorAll('.tl')) x.classList.toggle('on', x === el);
      git.checked = sel.git;
    });
    nm.addEventListener('input', () => { follow(); err('', ''); });
    dir.addEventListener('input', () => { dirTouched = !!dir.value.trim(); err('', ''); });
    /** @type {HTMLElement} */ (dlg.querySelector('.pick')).onclick = async () => {
      const p = await t.projects.pickFolder('new');
      if (!p) return;
      dir.value = p;
      dirTouched = true;
    };
    git.checked = sel.git;
    nm.focus();
  };
  // Groups (t774). Writing is done in the main process (projects:group*); a refusal (an empty name, a duplicate) is shown as an error line.
  /** A new group goes last; projectId moves a project into it at once ("New group..." in the project menu). @param {string} [projectId] */
  async function newGroup(projectId) {
    showError('');
    const name = await D.rename({ title: I18n.t('projects.novayaGruppa', 'Новая группа'), value: '' });
    if (!name) return;
    const r = await t.projects.groupAdd(name, projectId);
    if (r.error) return showError(r.error);
    await refresh();
  }
  /** Move a project into a group (null means "No group"). If the block it landed in is collapsed, expand it, as after "Add folder". @param {any} p @param {string | null} groupId */
  async function moveTo(p, groupId) {
    showError('');
    if ((p.group || null) === groupId) return;
    const r = await t.projects.setGroup(p.id, groupId);
    if (r.error) return showError(r.error);
    const key = p.pinned ? '' : groupId || NO_GROUP;
    if (key && state.collapsed.includes(key)) await t.projects.collapse([key], false);
    await refresh();
  }
  $('newGroup').onclick = () => newGroup();
  // "Collapse unpinned" collapses all groups and "No group", even those empty right now: only the pinned ones stay visible.
  $('fold').onclick = () => {
    const all = [...state.groups.map((g) => g.id), NO_GROUP];
    collapse(all, !$('fold').dataset.allShut);
  };
  // "Stop everything" (t147): the daemon with all tabs, and the program. If an agent is working or waiting for an answer, the main process asks the question.
  // true means the stop is under way and the window will close soon; false means the person declined; { error } means the call was rejected.
  $('stopAll').onclick = async () => {
    showError('');
    /** @type {HTMLButtonElement} */ ($('stopAll')).disabled = true;
    const r = await t.app.stopAll();
    if (r !== true) /** @type {HTMLButtonElement} */ ($('stopAll')).disabled = false;
    if (r && r.error) showError(r.error);
  };
  // Settings (t181): a dialog over the list; Ctrl+plus / minus / 0 change the window font here (this page has no terminals).
  const D = /** @type {any} */ (window).Dialogs;
  D.zoomKeys(t, () => false);
  D.watch(t);
  $('settings').onclick = () => D.settings(t);
  $('vList').onclick = () => setMode('list');
  $('vTiles').onclick = () => setMode('tiles');
  $('list').addEventListener('click', (e) => {
    const head = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.group[data-key]'));
    // During a search the heading has a key (menu and dragging, t791), while collapsing is disabled, like the "Collapse unpinned" button.
    if (head) return void (searching() || collapse([/** @type {string} */ (head.dataset.key)], !head.classList.contains('shut')));
    const el = /** @type {HTMLElement} */ (e.target).closest('.row, .tile');
    if (!el) return;
    const id = /** @type {string} */ (/** @type {HTMLElement} */ (el).dataset.id);
    // The second click of a double click opens nothing (t2168): the first already opened a project, and the row under the cursor may have changed after a redraw.
    if (e.detail >= 2) return;
    t.projects.open(id);
  });
  // Dragging a project onto a group block (t774): the block under the cursor is highlighted (.drop on .gcard), and on release the project goes into that group.
  // A block is recognised by its heading .group[data-key]; the key exists during a search too (t791). "Pinned" has no key: pinning is done by the menu.
  // It uses mouse events, like tabs in the project window (project-page.js, t211), not HTML5 drag (t803): on Windows after dragstart that one
  // runs a system loop, and a mouse check (sendInputEvent) never reaches drop. A move below DRAG_MIN is an ordinary click, and the project opens.
  /** The group block at a screen point: the wrapper and the key (a group id or NO_GROUP); null if it is not a group block. @param {number} x @param {number} y */
  const dropAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    // The second target (t2155): a group or "No group" in the left column.
    const si = /** @type {HTMLElement | null} */ (el ? el.closest('#secList .si[data-drop]') : null);
    if (si) return { card: si, key: si.dataset.gid || NO_GROUP };
    const card = el ? el.closest('#list .gcard') : null;
    const head = card && /** @type {HTMLElement | null} */ (card.querySelector(':scope > .group[data-key]'));
    return card && head ? { card, key: /** @type {string} */ (head.dataset.key) } : null;
  };
  const unlight = () => { for (const c of document.querySelectorAll('#list .drop, #secList .drop')) c.classList.remove('drop'); };
  const DRAG_MIN = 4;
  /** The gesture: the project id, the press point, the last point, whether it started (a move above DRAG_MIN), and the "ghost" under the cursor. */
  /** @type {{ id: string, x: number, y: number, lx: number, ly: number, on: boolean, ghost: HTMLElement | null } | null} */
  let drag = null;
  /** The click that ended a gesture does not open a project or collapse a group. After a cancel (Esc) this holds until the button is released; the next press resets it. */
  let dragged = false;
  /** Highlight the block under a point; null clears the highlight. @param {number} x @param {number} y */
  const light = (x, y) => {
    const d = dropAt(x, y);
    if (d && d.card.classList.contains('drop')) return d;
    unlight();
    if (d) d.card.classList.add('drop');
    return d;
  };
  /** The end of a gesture. ev is the release: the block is taken by its point; without it, this is a cancel. @param {MouseEvent} [ev] */
  function endDrag(ev) {
    const d = drag;
    drag = null;
    if (!d || !d.on) return;
    dragId = '';
    dragged = true;
    if (ev) setTimeout(() => { dragged = false; }, 80);
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('drag-on');
    const to = ev ? dropAt(ev.clientX, ev.clientY) : null;
    unlight();
    for (const el of document.querySelectorAll('#list .dragging')) el.classList.remove('dragging');
    if (renderLater) { renderLater = false; render(); }
    const p = to && state.projects.find((x) => x.id === d.id);
    if (p && to) moveTo(p, to.key === NO_GROUP ? null : to.key);
  }
  $('list').addEventListener('mousedown', (e) => {
    if (drag && drag.on) endDrag();
    drag = null;
    dragged = false;
    if (e.button !== 0) return;
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.row, .tile'));
    if (el && el.dataset.id) drag = { id: el.dataset.id, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, on: false, ghost: null };
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    // The button was released outside the window and the mouse came back: the gesture is cancelled and the project goes nowhere.
    if (!(e.buttons & 1)) return void endDrag();
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_MIN) return;
      const el = /** @type {HTMLElement | null} */ (document.querySelector(`#list [data-id="${CSS.escape(drag.id)}"]`));
      const p = state.projects.find((x) => x.id === drag?.id);
      if (!el || !p) { drag = null; return; }
      drag.on = true;
      dragId = drag.id;
      el.classList.add('dragging');
      document.body.classList.add('drag-on');
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'dghost';
      drag.ghost.textContent = p.name;
      document.body.appendChild(drag.ghost);
    }
    drag.lx = e.clientX;
    drag.ly = e.clientY;
    if (drag.ghost) drag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    light(e.clientX, e.clientY);
  });
  // The wheel during a gesture moves the list under a still mouse, so the block under the cursor is another one; the highlight follows the last point.
  $('list').addEventListener('scroll', () => { if (drag && drag.on) light(drag.lx, drag.ly); });
  document.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    if (drag) endDrag(drag.on ? e : undefined);
    else if (dragged) setTimeout(() => { dragged = false; }, 80);
  });
  window.addEventListener('blur', () => endDrag());
  // Esc during a gesture cancels it: the project stays in its group.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !drag || !drag.on) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag();
  }, true);
  document.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  // A right click on a group heading (t774): "Rename", "Up", "Down", "Delete group". "No group" and "Pinned" have no menu.
  /** The group menu at point x, y: a right click on a heading in the feed, on a group row on the left, or on the "..." on it (t2155). @param {number} x @param {number} y @param {string} id */
  async function groupMenu(x, y, id) {
    const i = state.groups.findIndex((g) => g.id === id);
    const g = state.groups[i];
    if (!g) return;
    showError('');
    const pick = await D.menu(x, y, [
      ...(secOn() ? [{ head: I18n.t('projects.menuGroup', 'Группа') }] : []),
      { id: 'rename', label: I18n.t('common.rename', 'Переименовать'), icon: 'pen' },
      ...(i > 0 ? [{ id: 'up', label: I18n.t('projects.vyshe', 'Выше'), icon: 'up' }] : []),
      ...(i < state.groups.length - 1 ? [{ id: 'down', label: I18n.t('projects.nizhe', 'Ниже'), icon: 'down' }] : []),
      '-',
      { id: 'remove', label: I18n.t('projects.udalitGruppu', 'Удалить группу'), icon: 'trash', danger: true },
    ]);
    /** @type {any} */
    let r = null;
    if (pick === 'rename') {
      const name = await D.rename({ title: I18n.t('projects.pereimenovatGruppu', 'Переименовать группу'), value: g.name, icon: 'layers' });
      if (!name) return;
      r = await t.projects.groupRename(g.id, name);
    } else if (pick === 'up' || pick === 'down') {
      r = await t.projects.groupMove(g.id, pick === 'up' ? -1 : 1);
    } else if (pick === 'remove') {
      // The projects of a group are not deleted: they stay in the list, under "No group" (this is the Orca default).
      const n = state.projects.filter((p) => p.group === g.id).length;
      const ok = await D.confirm({
        title: I18n.t('projects.udalitGruppu', 'Удалить группу'),
        text: I18n.t('projects.udalitGruppuName', 'Удалить группу «{name}»?', { name: g.name }),
        note: n ? I18n.t('projects.proektyOstanutsya', 'Проекты останутся в списке, в «Без группы»: {n}.', { n }) : I18n.t('projects.vGruppeNetProektov', 'В группе нет проектов.'),
        ok: I18n.t('projects.udalit', 'Удалить'),
        danger: true,
      });
      if (!ok) return;
      r = await t.projects.groupRemove(g.id);
    } else return;
    if (r.error) return showError(r.error);
    await refresh();
  }
  // A right click on a project (a row or a tile): "Pin" / "Unpin", "Colour and icon", "To group >", "New group...", "Remove from list". The dialogs come from dialogs.js, inside the page.
  $('list').addEventListener('contextmenu', async (e) => {
    const head = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.group[data-key]'));
    if (head) {
      e.preventDefault();
      if (head.dataset.key !== NO_GROUP) groupMenu(e.clientX, e.clientY, /** @type {string} */ (head.dataset.key));
      return;
    }
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.row, .tile'));
    if (!el) return;
    e.preventDefault();
    const p = state.projects.find((x) => x.id === el.dataset.id);
    if (!p) return;
    showError('');
    // "Create copy" exists only for projects under git (t916).
    const canCopy = (await t.projects.canCopy(p.id)) === true;
    // "Delete copy" (t1071) exists only for a copy (a folder in "<Project>-copies", where the suffix is the Russian word for copies).
    const isCopy = (await t.projects.isCopy(p.id)) === true;
    // "Turn on change history" (t1171) shows while the project has no restore points; { git } means the project has its own git.
    const hist = await t.projects.canHistory(p.id);
    // Captions of item groups (t2171, the README section on menus with items in captioned groups) appear only in the new look; old looks keep the old menu.
    const hd = (/** @type {string} */ key, /** @type {string} */ ru) => (secOn() ? [{ head: I18n.t(key, ru) }] : []);
    const gitItems = [
      ...(canCopy ? [{ id: 'copy', label: I18n.t('projects.sozdatKopiyu', 'Создать копию (git worktree)'), icon: 'layers' }] : []),
      ...(hist ? [{ id: 'history', label: I18n.t('projects.history', 'Включить историю изменений'), icon: 'clock' }] : []),
    ];
    const pick = await D.menu(e.clientX, e.clientY, [
      ...hd('projects.menuProject', 'Проект'),
      { id: 'pin', label: p.pinned ? I18n.t('projects.otkrepit', 'Открепить') : I18n.t('projects.zakrepit', 'Закрепить'), icon: 'pin' },
      { id: 'look', label: I18n.t('projects.cvetIZnachok', 'Цвет и значок'), icon: 'palette' },
      // A project setting (t851): all new Claude tabs start with --dangerously-skip-permissions. When it is on, there is a check mark.
      { id: 'bypass', label: I18n.t('projects.bypass', 'Claude без вопросов о разрешениях'), icon: p.bypass ? 'check' : 'bolt' },
      ...hd('projects.menuGroup', 'Группа'),
      { id: 'move', label: I18n.t('projects.vGruppu', 'В группу ▸'), icon: 'layers' },
      { id: 'newGroup', label: I18n.t('projects.novayaGruppaMenu', 'Новая группа…'), icon: 'plus' },
      ...(gitItems.length ? hd('projects.menuGit', 'Git') : []),
      ...gitItems,
      '-',
      ...(isCopy ? [{ id: 'removeCopy', label: I18n.t('projects.removeCopy', 'Удалить копию'), icon: 'trash', danger: true }] : []),
      { id: 'remove', label: I18n.t('projects.ubratIzSpiska', 'Убрать из списка'), icon: 'trash', danger: true },
    ]);
    if (pick === 'move') {
      // dialogs.js has no submenus, so a second menu opens at the same point: the groups (the current one with a check mark), "No group", "New group...".
      const cur = state.groups.some((g) => g.id === p.group) ? p.group : null;
      const to = await D.menu(e.clientX, e.clientY, [
        ...state.groups.map((g) => ({ id: `g:${g.id}`, label: g.name, icon: g.id === cur ? 'check' : 'folder' })),
        { id: 'g:', label: I18n.t('projects.bezGruppy', 'Без группы'), icon: cur ? 'folder' : 'check' },
        '-',
        { id: 'new', label: I18n.t('projects.novayaGruppaMenu', 'Новая группа…'), icon: 'plus' },
      ]);
      if (to === 'new') return newGroup(p.id);
      if (to) return moveTo(p, to.slice(2) || null);
    } else if (pick === 'newGroup') {
      return newGroup(p.id);
    } else if (pick === 'bypass') {
      // Turning it on asks a question first, since the mode is dangerous. Turning it off is immediate. Open tabs do not change, and revive repeats the mode they were opened with.
      if (!p.bypass) {
        const ok = await D.confirm({
          title: I18n.t('projects.bypass', 'Claude без вопросов о разрешениях'),
          text: I18n.t('projects.bypassAsk', 'Новые вкладки Claude в «{name}» будут работать без вопросов о разрешениях?', { name: p.name }),
          note: I18n.t('projects.bypassNote', 'Claude сам правит файлы и запускает команды, ничего не спрашивая. Открытые вкладки не меняются.'),
          ok: I18n.t('projects.bypassOk', 'Включить'),
          danger: true,
        });
        if (!ok) return;
      }
      const r = await t.projects.update(p.id, { bypass: !p.bypass });
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'pin') {
      const r = await t.projects.update(p.id, { pinned: !p.pinned });
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'look') {
      // The name field (t1761): a project can be renamed right here. If the name did not change, it is not sent, otherwise the journal would log a rename on every colour change.
      const look = await D.colorIcon({ name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image || '', rename: true });
      if (!look) return;
      if (look.name === p.name) delete look.name;
      const r = await t.projects.update(p.id, look);
      if (r.error) return showError(r.error);
      if (look.name) p.name = look.name;
      p.color = look.color;
      p.icon = look.icon;
      if (look.image) p.image = look.image; else delete p.image;
      render();
    } else if (pick === 'copy') {
      const r = await t.projects.copy(p.id);
      if (r.error) return showError(r.error);
      await refresh();
      // git sees settings files in the copy (as `kermach copy new` says it): the person reads about it first, then the copy opens.
      const go = !r.seen || await D.confirm({
        title: I18n.t('projects.copyMade', 'Копия создана'),
        text: I18n.t('projects.copySeen', 'git в копии видит {files}', { files: r.seen }),
        note: I18n.t('projects.copySeenNote', 'В git не добавляйте: внесите в .gitignore и закоммитьте .gitignore, иначе копия не вольётся.'),
        ok: I18n.t('projects.copyOpen', 'Открыть копию'),
      });
      if (!go) return;
      t.projects.open(r.project.id);
    } else if (pick === 'history') {
      // The confirmation dialog per the spec, item (b), step 2; for a project with its own git it says that the branch and commits do not change (answer 1a).
      const ok = await D.confirm({
        title: I18n.t('projects.history', 'Включить историю изменений'),
        text: I18n.t('projects.historyAsk', 'Вести историю изменений в «{name}»? После работы агентов появятся точки возврата.', { name: p.name }),
        note: hist.git
          ? I18n.t('projects.historyNoteOwn', 'У проекта свой git. Точки возврата хранятся отдельно: ветка, коммиты и .gitignore не меняются.')
          : I18n.t('projects.historyNote', 'Будет создана папка .git. Видео, архивы, node_modules и дампы баз в историю не попадут. Список — в файле .gitignore.'),
        ok: I18n.t('projects.historyOk', 'Включить'),
      });
      if (!ok) return;
      const r = await t.projects.enableHistory(p.id);
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'removeCopy') {
      const ok = await D.confirm({
        title: I18n.t('projects.removeCopy', 'Удалить копию'),
        text: I18n.t('projects.removeCopyAsk', 'Удалить копию «{name}» с диска?', { name: p.name }),
        note: I18n.t('projects.removeCopyNote', 'Папка: {path}\nВкладки копии будут остановлены. Ветка git без слияния останется в основном проекте.', { path: p.path }),
        ok: I18n.t('projects.removeCopyOk', 'Удалить'),
        danger: true,
      });
      if (!ok) return;
      let r = await t.projects.removeCopy(p.id, false);
      if (r.error && r.dirty) {
        // The changes as a list (the first 20): without force the copy is not deleted and the tabs are not stopped.
        const list = r.dirty.slice(0, 20).join('\n') + (r.dirty.length > 20 ? `\n… ${r.dirty.length - 20}` : '');
        const force = await D.confirm({
          title: I18n.t('projects.removeCopy', 'Удалить копию'),
          text: I18n.t('projects.removeCopyDirty', 'В копии есть несохранённые правки'),
          note: list,
          ok: I18n.t('projects.removeCopyForce', 'Удалить всё равно'),
          danger: true,
        });
        if (!force) return;
        r = await t.projects.removeCopy(p.id, true);
      }
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'remove') {
      // Who will keep running is written in words, in the order of the row icons: the dialog shows only text, and here it matters to read whom it will not stop.
      const who = kindsOf(p.id).map(([kind, n]) => `${n} ${kindName(kind, n)}`).join(' · ');
      const ok = await D.confirm({
        title: I18n.t('projects.ubratIzSpiska', 'Убрать из списка'),
        text: I18n.t('projects.ubratIzSpiskaProektov', 'Убрать «{name}» из списка проектов?', { name: p.name }),
        note: I18n.t('projects.papkaOstanetsyaNaDiske', 'Папка останется на диске: {path}{v2}', { path: p.path, v2: who ? I18n.t('projects.prodolzhatRabotat', '\nПродолжат работать: {who}.', { who: who }) : '' }),
        ok: I18n.t('projects.ubrat', 'Убрать'),
        danger: true,
      });
      if (!ok) return;
      const r = await t.projects.remove(p.id);
      if (r.error) return showError(r.error);
      await refresh();
    }
  });
  // The left column (t2155): a click chooses a section, "..." and a right click on a group open its menu, and the keys are the arrows, Home, End, Enter, Space, Shift+F10.
  const side = $('secList');
  side.addEventListener('click', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el) return;
    const more = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.more'));
    if (more && el.dataset.gid) {
      const r = more.getBoundingClientRect();
      return void groupMenu(r.left, r.bottom + 4, el.dataset.gid);
    }
    choose(/** @type {string} */ (el.dataset.sec));
    secsOpen(false);
    // After choosing a section with the mouse, focus goes to search: arrows move through projects and typing searches, as before the column. From the keyboard (Enter, Space) focus stays in the column.
    if (e.detail > 0) $('q').focus();
  });
  side.addEventListener('contextmenu', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el) return;
    e.preventDefault();
    if (el.dataset.gid) groupMenu(e.clientX, e.clientY, el.dataset.gid);
  });
  side.addEventListener('keydown', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = /** @type {HTMLElement[]} */ ([...side.querySelectorAll('.si')]);
    const i = all.indexOf(el);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // A column over the list (a narrow window) closes on a choice, and focus goes to search: the column where it stood is no longer visible.
      const was = document.body.classList.contains('secsOpen');
      choose(/** @type {string} */ (el.dataset.sec));
      if (was) { secsOpen(false); $('q').focus(); }
      return;
    }
    if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && el.dataset.gid) {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      return void groupMenu(r.left + 16, r.bottom, el.dataset.gid);
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const to = e.key === 'ArrowDown' ? all[i + 1] : e.key === 'ArrowUp' ? all[i - 1] : e.key === 'Home' ? all[0] : all[all.length - 1];
    if (!to) return;
    for (const x of all) x.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  });
  // A narrow window (t2171): the section column sits behind the #secBtn button next to the section title and opens over the list.
  // It closes on a section choice, on Esc (search is not cleared then), on a click outside, and when the window gets wider than 900 px.
  /** @param {boolean} on */
  function secsOpen(on) {
    const was = document.body.classList.contains('secsOpen');
    on = on && secOn() && !wideMq.matches;
    if (on === was) return;
    document.body.classList.toggle('secsOpen', on);
    $('secBtn').setAttribute('aria-expanded', String(on));
    if (on) /** @type {HTMLElement | null} */ (side.querySelector('.si[tabindex="0"]') || side.querySelector('.si'))?.focus();
  }
  $('secBtn').onclick = () => secsOpen(!document.body.classList.contains('secsOpen'));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.body.classList.contains('secsOpen') || document.querySelector('.dlg, .dlg-menu') || gdrag || drag) return;
    e.preventDefault();
    e.stopPropagation();
    secsOpen(false);
    $('q').focus();
  }, true);
  document.addEventListener('mousedown', (e) => {
    const tg = /** @type {HTMLElement} */ (e.target);
    if (document.body.classList.contains('secsOpen') && !tg.closest('#secs, #secBtn, .dlg-menu-back, .dlg-back')) secsOpen(false);
  }, true);
  // The group order is changed by dragging in the column (t2155): a group is dropped into the place of another; the list is not redrawn during the gesture.
  /** @type {{ id: string, x: number, y: number, on: boolean, ghost: HTMLElement | null } | null} */
  let gdrag = null;
  const gunlight = () => { for (const c of side.querySelectorAll('.gdrop')) c.classList.remove('gdrop'); };
  /** The group row under a point, except the one being carried. @param {number} x @param {number} y */
  const gAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    const si = /** @type {HTMLElement | null} */ (el ? el.closest('#secList .si[data-gid]') : null);
    return si && gdrag && si.dataset.gid !== gdrag.id ? si : null;
  };
  /** The end of a gesture with a group. ev is the release; without it, a cancel. @param {MouseEvent} [ev] */
  function gEnd(ev) {
    const d = gdrag;
    const to = d && d.on && ev ? gAt(ev.clientX, ev.clientY) : null;
    gdrag = null;
    if (!d || !d.on) return;
    dragId = '';
    dragged = true;
    setTimeout(() => { dragged = false; }, 80);
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('drag-on');
    gunlight();
    if (renderLater) { renderLater = false; render(); }
    if (!to) return;
    const index = state.groups.findIndex((g) => g.id === to.dataset.gid);
    showError('');
    t.projects.groupPlace(d.id, index).then((/** @type {any} */ r) => { if (r && r.error) showError(r.error); else refresh(); });
  }
  side.addEventListener('mousedown', (e) => {
    dragged = false;
    if (e.button !== 0 || /** @type {HTMLElement} */ (e.target).closest('.more')) return;
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si[data-gid]'));
    if (el && el.dataset.gid) gdrag = { id: el.dataset.gid, x: e.clientX, y: e.clientY, on: false, ghost: null };
  });
  document.addEventListener('mousemove', (e) => {
    if (!gdrag) return;
    if (!(e.buttons & 1)) return void gEnd();
    if (!gdrag.on) {
      if (Math.hypot(e.clientX - gdrag.x, e.clientY - gdrag.y) < DRAG_MIN) return;
      const g = state.groups.find((x) => x.id === gdrag?.id);
      if (!g) { gdrag = null; return; }
      gdrag.on = true;
      dragId = 'g:' + g.id;
      document.body.classList.add('drag-on');
      gdrag.ghost = document.createElement('div');
      gdrag.ghost.className = 'dghost';
      gdrag.ghost.textContent = g.name;
      document.body.appendChild(gdrag.ghost);
    }
    if (gdrag.ghost) gdrag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    const to = gAt(e.clientX, e.clientY);
    if (to && to.classList.contains('gdrop')) return;
    gunlight();
    if (to) to.classList.add('gdrop');
  });
  document.addEventListener('mouseup', (e) => { if (e.button === 0 && gdrag) gEnd(gdrag.on ? e : undefined); });
  window.addEventListener('blur', () => gEnd());
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !gdrag || !gdrag.on) return;
    e.preventDefault();
    e.stopPropagation();
    gEnd();
  }, true);
  t.projects.onChanged(() => { refreshSoon(); waitsSoon(true); });
  t.plugin.on('history', 'changed', () => waitsSoon());
  t.settings.onChanged(() => waitsSoon());
  // The language changed (t184): the labels drawn by JS are drawn again.
  I18n.onChange(() => render());
  // The own svg icons changed (t2117): the project icons are drawn again.
  window.addEventListener('kermach-icons', () => render());
  refresh();
  loadWaits();
})();
