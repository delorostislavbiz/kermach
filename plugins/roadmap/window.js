// @ts-check
// Plugin "Roadmap" (t511), window part: a "Roadmap" row at the bottom of the left panel (host.side), a click opens the project board in the right panel.
// The data are the files .kermach\roadmap\ of the project (board.js, the FORMAT.md format next to it): the main part reads the board and watches the folder,
// an outside edit arrives as the board event, the panel redraws without reopening the window.
// A click on a card row opens the card across the whole panel (t512): fields are editable, "Save" writes only the touched fields into the file (board.update).
// If the card file was edited outside while it is open: untouched fields update, touched ones are not overwritten; the person sees a note and decides.
// "Show prompt" (t514) is the card prompt across the whole panel, read only: five labeled parts, the text is assembled by the main part (prompt.js) from files.
// "Run" (t515) is the card agent tab in the top strip, the first message is the same prompt; the card status then follows the tab (main.js, sync).
// The window calls sync on every change of the tab list: so "pause" arrives as soon as a tab is closed.
// A wave (t687): in the phase header the ready cards, all of them or the selected ones; the queue is led by the main part, the window draws the wave rows and card marks ("waits for a slot").
// "Stop" closes the wave tabs from here (the waveClose event → term.close): the main part has no such command.
// Selection (t688) is within one phase only: Ctrl+click, Shift+click, a mouse frame; Esc or a click on an empty place clears it. A plain click opens the card.
// The project session limit (t689) is a row above the phases, the value is in the main part bag.
// The "Command center" and "Compose a roadmap" icons in the header are inactive, with a hint. On an empty project the "Compose a roadmap" button (t519) opens a Claude tab with the task.
// The project passport (t569, screen 15): a row under "Inbox" if passport.md exists; a click opens nine sections across the whole panel. An empty section has a yellow frame.
// Sections are edited in fields (t513): "Save" writes only the touched sections into passport.md; an outside edit is shown with a note, as for a card.
// A phase across the whole panel (t513, screen 12): a click on the phase name shows the goal, the readiness signs, health, progress and the phase cards.
// A sign is checked with a click and written at once into the phase file as one line. A phase is "done" when all signs are checked; with no signs it follows the status in the file.
// Next to "Files" and Git: the panels are in one column, each its own row; "Roadmap" is under "Files", above the Git list.
// "Whole window" (t526, screen 17): the same panel moves into the tab "Roadmap · project" of the top strip (host.pages), with the open card and input.
// If the tab is closed or "collapse" is pressed, the panel returns to the column in its place. There is one tab: a second call shows it.
// At 480 px and narrower a card row becomes two lines (container query): the title, under it status · agent · time. Nothing hides behind hover.
// Colors are the window theme variables; the theme has no green or violet, so they are fallback values.
/** The card status icon and its color, by the prototype legend (screen 19). */
const RM_STATUS = {
  'в очереди': { icon: '·', tone: 'muted', key: 'queue', en: 'queued' },
  'в работе': { icon: '↻', tone: 'info', key: 'work', en: 'in progress' },
  'ждёт ответа': { icon: '?', tone: 'warn', key: 'ask', en: 'needs answer' },
  'на проверке': { icon: '◐', tone: 'info', key: 'check', en: 'testing' },
  'на ревью': { icon: '◉', tone: 'review', key: 'review', en: 'in review' },
  'пауза': { icon: '‖', tone: 'muted', key: 'pause', en: 'paused' },
  'готово': { icon: '✓', tone: 'ok', key: 'done', en: 'done' },
};
/** A "done" card that the checker is still checking (t1633, c.grading from main.js): the file does not change, the window shows "checking". */
const RM_GRADING = { icon: '◐', tone: 'info' };
/** A card is finished for the window: "done" and the check is over; the wave counts it the same way. @param {any} c */
const rmDone = (c) => c.status === 'готово' && !c.grading;
/** What comes after it may start: its check does not wait for the person either (c.stand from main.js). */
const rmFree = (c) => rmDone(c) && !['press', 'ask', 'list', 'bad'].includes(c.stand);
/** Card body fields (board.js keys): the label; mono means monospaced, for paths and commands. */
const RM_TEXT = [
  { key: 'what', en: 'what to do' }, { key: 'why', en: 'why' }, { key: 'files', en: 'files', mono: true },
  { key: 'check', en: 'how to check', mono: true }, { key: 'notes', en: 'special notes' },
];
const RM_CLOSE = [
  { key: 'done', en: 'what was done', hint: 'the agent fills this in when closing' },
  { key: 'proof', en: 'proof', hint: 'command output · commit · file and line — appear when closing' },
];
const RM_HUMAN = { 'без человека': 'no', 'нужен человек': 'yes' };
const RM_HUMAN_EN = { no: 'no human', yes: 'human needed' };
/** The efforts by the label key (agents.js EFFORT). @type {Record<string, string>} */
const RM_EFFORT = { minimal: 'minimal', low: 'low', mid: 'medium', high: 'high', xhigh: 'very high', max: 'maximum' };
/** Work kinds (the kind field, prompt.md templates) → the label key in the dictionary. */
const RM_KIND = { 'сделать': 'do', 'ревью': 'review', 'разведка': 'scout' };
/** All card form fields: first the header keys, then the body. */
const RM_KEYS = ['status', 'agent', 'model', 'effort', 'human', ...RM_TEXT.map((f) => f.key), ...RM_CLOSE.map((f) => f.key)];
/** Passport sections (board.js PASSPORT keys) in FORMAT.md order: the label; mono means commands and paths. */
const RM_PASSPORT = [
  { key: 'transport', en: 'transport and server' }, { key: 'tools', en: 'project tools' },
  { key: 'check', en: 'check command and expected result', mono: true }, { key: 'cache', en: 'cache after an edit' },
  { key: 'disconnect', en: 'connection loss' }, { key: 'samples', en: 'where the samples and canon are' }, { key: 'keep', en: 'do not touch' },
  { key: 'required', en: 'what else is required besides a green check' }, { key: 'journal', en: 'log' },
];

/** The picture of the board, next to this file; the address is known only while the script runs. */
const RM_VIEW = document.currentScript ? new URL('board-view.js', /** @type {HTMLScriptElement} */ (document.currentScript).src).href : 'board-view.js';
/** The check command of a card, next to it as well. */
const RM_CHECK = RM_VIEW.replace(/board-view\.js$/, 'check-form.js');

/** @param {any} host */
function roadmapSetup(host) {
  const w = /** @type {any} */ (window);
  const T = (/** @type {string} */ k, /** @type {string} */ en, /** @type {any} */ v) => I18n.t(`roadmap.${k}`, en, v);
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  /** The label of record d<N> (t833): the class and the label by type. @param {any} d */
  const dLabel = (d) => (d.type === 'тупик' ? ['dead', T('dDead', 'DEAD END')] : d.type === 'договорённость' ? ['pact', T('dPact', 'AGREEMENT')]
    : d.type === 'паттерн' ? ['patt', T('dPatt', 'PATTERN')] : d.type === 'заметка' ? ['note', T('dNote', 'NOTE')] : ['', T('dDec', 'DECISION')]);
  /** The record text for the screen (t1291): an unfilled "Error text:" (empty, a dash or a hyphen) is not shown, the record file does not change. @param {any} d */
  const shownText = (d) => String(d.text || '').replace(/^[ \t]*Текст ошибки:[ \t]*[—-]?[ \t]*(?:\r?\n|$)/gm, '').trim();
  /**
   * Record marks (t833): a guess, cancelled, term expired: a cancelled and an expired one are not given to the card agent; repeats are cards where the cause met again (t835).
   * fmt is the date form: the card form gives a short "15.10" (t859), otherwise YYYY-MM-DD. full is the reviews in words, for a hint (t1009).
   * @param {any} d @param {(s: string) => string} [fmt] @param {boolean} [full]
   */
  const dMarks = (d, fmt = (s) => s, full = false) => {
    const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return [d.how === 'догадка' ? T('dGuess', 'guess') : '', d.cancelled ? T('dCancelled', 'cancelled {d}', { d: fmt(d.cancelled) }) : '',
      !d.cancelled && d.until && d.until < today ? T('dExpired', 'expired {d}', { d: fmt(d.until) }) : '',
      d.repeats && d.repeats.length ? T('dRepeats', 'repeats: {list}', { list: d.repeats.join(', ') }) : '',
      d.wrong && d.wrong.length ? T('dWrong', 'wrong: {list}', { list: d.wrong.join(', ') }) : '', useMark(d, full)].filter(Boolean);
  };
  /** @type {WeakMap<object, any>} */
  const useMemo = new WeakMap();
  /**
   * Usefulness counters (t837) by the used field of cards (t836), for all time. For a record: how many cards said "helped", "was not needed", "wrong", "did not open" (per[id][3]).
   * On the board: given are records from the card served (t1008) and the used reviews; unmerged repeats are the "similar to dN" marks (alikeD, t835); a missed repeat is when a new record
   * of card tN is similar to dN, but dN is not in served of tN: the selection did not give it (an old one is not a note, not cancelled, not expired, written by another card, t1599); reach is the pairs where at least one record is not a note. dN in an approved pattern dM (alikeP, t1030) counts as given if dM is given.
   * A card without served (launched before t1008) goes by used, as before; without both it is not counted.
   * @param {any} b
   */
  const useOf = (b) => {
    if (useMemo.has(b)) return useMemo.get(b);
    /** @type {Record<string, number[]>} */
    const per = {};
    const u = { per, given: 0, ok: 0, bad: 0, unmerged: 0, reach: 0, missed: 0 };
    const cards = new Map((b.cards || []).map((/** @type {any} */ c) => [c.id, c]));
    for (const c of cards.values()) {
      // s<N> in used is a review of a record of the shared base (t698): the base state.json counts it, the board statistics only its own d<N>.
      const own = Object.entries(c.used || {}).filter(([id]) => id[0] === 'd');
      u.given += new Set([...(Array.isArray(c.served) ? c.served : []), ...own.map(([id]) => id)]).size;
      for (const [id, v] of own) {
        const i = ['помогла', 'не пригодилась', 'неверна', 'не открывал'].indexOf(String(v));
        if (i < 0) continue;
        (per[id] = per[id] || [0, 0, 0, 0])[i]++;
        if (i === 0) u.ok++;
        if (i === 2) u.bad++;
      }
    }
    const decs = new Map((b.decisions || []).map((/** @type {any} */ d) => [d.id, d]));
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    for (const d of b.decisions || []) {
      const to = got(b.alikeD, d.id);
      if (!to) continue;
      u.unmerged++;
      const old = decs.get(to);
      if (d.type !== 'заметка' || (old && old.type !== 'заметка')) u.reach++;
      // A miss only if the selection could have given the old record to the card (t1599): the pool filter in notes() of prompt.js; and the old one was written by another card.
      if (!old || old.type === 'заметка' || old.type === 'договорённость' || old.type === 'паттерн' || old.cancelled
        || (old.wrong && old.wrong.length) || (old.until && old.until < today) || (old.card && old.card === d.card)) continue;
      const c = d.card && cards.get(d.card);
      if (!c) continue;
      const sv = Array.isArray(c.served) && c.served.length ? c.served : null;
      const pat = got(b.alikeP, d.id);
      if (sv ? !sv.includes(to) && !(pat && sv.includes(pat)) : Object.keys(c.used || {}).length && !got(c.used, to)) u.missed++;
    }
    useMemo.set(b, u);
    return u;
  };
  /**
   * The review mark of a record (t837): empty if there are none. In a line it is the short "reviews 1/0/1", otherwise an ellipsis cuts it in a narrow window (t1009);
   * full is the explanation for a hint. @param {any} d @param {boolean} [full]
   */
  const useMark = (d, full = false) => {
    const n = last && got(useOf(last).per, d.id);
    if (!n) return '';
    const v = { ok: n[0], no: n[1], bad: n[2] };
    const shut = n[3] ? ` · ${T('dUseN', 'not opened {n}', { n: n[3] })}` : '';
    return (full ? T('dUse', 'feedback: helped {ok}, not needed {no}, wrong {bad}', v) : T('dUseS', 'feedback {ok}/{no}/{bad}', v)) + shut;
  };
  /** Waits for a person (t987): an agent marked it "wrong" with a reason (t836), the record is not cancelled, and it is not given to agents. @param {any} d */
  const isWrong = (d) => !!(d.wrong && d.wrong.length && !d.cancelled);
  /** A value by key from the card file: only the own object field, not constructor and not __proto__ (t544, the decisions file). @param {any} o @param {string} k */
  const got = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);
  const ICON = (/** @type {string} */ d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I_BOARD = '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M4 14h16M9 9v11"/>';
  const I_NEWCARD = '<path d="M12 5v14M5 12h14"/>';
  /** "New main session" (t1423, D8): a person and shoulders. */
  const I_ORCH = '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>';
  const I_FIND = '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>';
  const I_FULL = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  const I_SHRINK = '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';
  /** The color of the "Roadmap · project" tab: blue from the status legend (rm-info). */
  const TAB_COLOR = '#5B8DEF';
  const chevron = (/** @type {boolean} */ open) => `<svg width="10" height="10" viewBox="0 0 10 10" style="flex-shrink:0;transform:rotate(${open ? 90 : 0}deg)"><path d="M3 1.5L6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;

  const style = document.createElement('style');
  style.id = 'plugin-roadmap-style';
  style.textContent = `
    #plugin-roadmap-panel { --rm-ok: var(--ok, #3fb37f); --rm-review: var(--review, #a78bfa); --rm-info: var(--info, #5b8def); --rm-warn: var(--warn, #e3b341); --rm-bad: var(--danger, #e5534b);
      flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; font-size: 12.5px; color: var(--text); container: rmp / inline-size; }
    #plugin-roadmap-panel[hidden], #plugin-roadmap-panel [hidden] { display: none !important; }
    #plugin-roadmap-panel .rh { height: 36px; flex-shrink: 0; display: flex; align-items: center; gap: 6px; padding: 0 6px 0 14px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); white-space: nowrap; }
    #plugin-roadmap-panel .rh .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .rh .t b { font-weight: 600; }
    #plugin-roadmap-panel .rh .t span { color: var(--muted); }
    #plugin-roadmap-panel .rh label { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; flex-shrink: 0; }
    #plugin-roadmap-panel .rbtn { width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; border-radius: 4px; color: var(--muted); flex-shrink: 0; }
    #plugin-roadmap-panel .rbtn[aria-disabled="true"] { color: var(--disabled, var(--muted)); opacity: .55; }
    #plugin-roadmap-panel .rbtn[data-act="full"], #plugin-roadmap-panel .rbtn[data-act="newcard"] { cursor: pointer; }
    #plugin-roadmap-panel .rbtn[data-act="full"]:hover, #plugin-roadmap-panel .rbtn[data-act="newcard"]:not([aria-disabled="true"]):hover { background: var(--hover); color: var(--text); }
    #plugin-roadmap-panel .rbtn[data-act="newcard"][aria-disabled="true"] { cursor: default; }
    #plugin-roadmap-panel .rbtn[data-act="orch"] { cursor: pointer; }
    #plugin-roadmap-panel .rbtn[data-act="orch"]:not([aria-disabled="true"]):hover { background: var(--hover); color: var(--text); }
    #plugin-roadmap-panel .rbtn[data-act="orch"][aria-disabled="true"] { cursor: default; }
    /* Во вкладке (t526): панель — всё место вкладки, без рамки фокуса. */
    .pane.page > #plugin-roadmap-panel { outline: 0; }
    #plugin-roadmap-panel .rbody { flex: 1; min-height: 0; overflow: auto; padding: 8px 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    /* t1098: блоки .rbody не сжимаются — иначе min-height .inbox режет вторую строку, и она вылезает из рамки. */
    #plugin-roadmap-panel .rbody > * { flex-shrink: 0; }
    #plugin-roadmap-panel .box { border: 1px solid var(--line, rgba(141,145,165,.14)); border-radius: 6px; background: var(--raised, transparent); }
    #plugin-roadmap-panel .inbox { min-height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 12px; font-weight: 600; }
    /* Польза заметок (t837): две части в строку, на узкой панели — в две строки; 3 пропущенных повтора — цветом предупреждения. */
    #plugin-roadmap-panel .inbox.use { flex-wrap: wrap; gap: 2px 10px; padding-top: 6px; padding-bottom: 6px; }
    #plugin-roadmap-panel .inbox.use .uq { font-weight: 400; color: var(--muted); }
    #plugin-roadmap-panel .inbox.use.fix .uq { color: var(--rm-warn); }
    #plugin-roadmap-panel .badge { min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--hover); color: var(--muted); font-size: 11px; font-weight: 600; text-align: center; line-height: 18px; }
    #plugin-roadmap-panel .grow { flex: 1; }
    #plugin-roadmap-panel .composing { font-weight: 400; cursor: pointer; white-space: nowrap; }
    #plugin-roadmap-panel .composing:hover { background: var(--hover); }
    #plugin-roadmap-panel .composing .ctab { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .spin { width: 12px; height: 12px; flex-shrink: 0; border-radius: 50%; border: 2px solid var(--hover); border-top-color: var(--rm-info); animation: rm-spin 1s linear infinite; }
    @keyframes rm-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { #plugin-roadmap-panel .spin { animation: none; } }
    #plugin-roadmap-panel .errs { padding: 6px 12px; border-color: rgba(var(--danger-rgb, 229,83,75), .45); }
    #plugin-roadmap-panel .errs .cap { font-weight: 600; color: var(--rm-bad); padding: 2px 0 4px; }
    #plugin-roadmap-panel .errs .e { padding: 2px 0; line-height: 17px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .errs .e b { font-weight: 600; }
    #plugin-roadmap-panel .ph { min-height: 38px; display: flex; align-items: center; gap: 8px; padding: 0 12px; white-space: nowrap; }
    #plugin-roadmap-panel .ph .n { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
    #plugin-roadmap-panel .ph .s { color: var(--muted); flex-shrink: 0; }
    #plugin-roadmap-panel .ph .h { flex-shrink: 0; }
    #plugin-roadmap-panel .ph .c { color: var(--muted); flex-shrink: 0; font-variant-numeric: tabular-nums; }
    /* t1132: имя и счёт фазы — одна строка: имя с нулевой основой не выталкивает счёт. */
    #plugin-roadmap-panel .ph { flex-wrap: wrap; row-gap: 4px; padding-top: 4px; padding-bottom: 4px; box-sizing: border-box; }
    #plugin-roadmap-panel .ph .n { flex: 1 1 0; }
    #plugin-roadmap-panel .ph .grow { display: none; }
    #plugin-roadmap-panel .ph .seln { color: var(--rm-info); flex-shrink: 0; font-size: 11.5px; }
    #plugin-roadmap-panel .wnote .btn { margin-left: 6px; }
    #plugin-roadmap-panel .wnote { padding: 0 12px 6px; font-size: 11.5px; line-height: 16px; color: var(--rm-warn); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .wave { margin: 2px 8px 4px; padding: 5px 8px; border-radius: 5px; background: color-mix(in srgb, var(--rm-info) 8%, transparent); display: flex; flex-direction: column; gap: 3px; }
    #plugin-roadmap-panel .wave .wl { display: flex; align-items: center; gap: 6px; white-space: nowrap; min-height: 22px; }
    #plugin-roadmap-panel .wave .wl b { font-weight: 600; }
    #plugin-roadmap-panel .wave .wl .ws { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .wave.run .wl .ws { color: var(--rm-info); }
    #plugin-roadmap-panel .wave.stopped { background: color-mix(in srgb, var(--rm-warn) 9%, transparent); }
    #plugin-roadmap-panel .wave.stopped .wl .ws { color: var(--rm-warn); }
    #plugin-roadmap-panel .wave.cut { background: color-mix(in srgb, var(--rm-warn) 9%, transparent); }
    #plugin-roadmap-panel .wave.cut .wl .ws { color: var(--rm-warn); white-space: normal; }
    /* t1422: две кнопки прерванной волны — второй строкой, иначе узкая панель режет «сделано N из M». */
    #plugin-roadmap-panel .wave.cut .wb { display: flex; justify-content: flex-end; gap: 6px; }
    /* t1437: заголовок строки проверки роадмапа длинный — переносится, а не уходит за край панели. */
    #plugin-roadmap-panel .wave.chk .wl { white-space: normal; }
    #plugin-roadmap-panel .wave.chk .wl b { min-width: 0; overflow-wrap: anywhere; color: var(--rm-warn); }
    #plugin-roadmap-panel .wave .bar { margin: 0; }
    #plugin-roadmap-panel .wave .wx { color: var(--muted); font-size: 11.5px; line-height: 16px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .wave .wx.warn { color: var(--rm-warn); }
    #plugin-roadmap-panel .wave button { height: 22px; padding: 0 8px; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 4px; background: transparent; color: var(--text); font: inherit; font-size: 11.5px; cursor: pointer; flex-shrink: 0; }
    #plugin-roadmap-panel .wave button[data-wave="stop"] { color: var(--rm-bad); border-color: color-mix(in srgb, var(--rm-bad) 50%, transparent); }
    #plugin-roadmap-panel .wave button[data-wave="stop"].sure { background: var(--rm-bad); color: var(--on-accent, #fff); }
    #plugin-roadmap-panel .lim { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 0 4px; color: var(--muted); font-size: 11.5px; min-width: 0; }
    #plugin-roadmap-panel .lim > select, #plugin-roadmap-panel .lim > .bgx { white-space: nowrap; }
    #plugin-roadmap-panel .lim > span:first-child { margin-right: -6px; }
    #plugin-roadmap-panel .lim .bgx { display: inline-flex; align-items: center; gap: 3px; cursor: pointer; }
    #plugin-roadmap-panel .bgl { display: flex; flex-direction: column; gap: 2px; padding: 0 4px; font-size: 11.5px; }
    #plugin-roadmap-panel .bgl-h { color: var(--muted); font-weight: 600; }
    #plugin-roadmap-panel .bgl-e { color: var(--muted); }
    #plugin-roadmap-panel .bgr { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; padding: 3px 0; white-space: nowrap; }
    #plugin-roadmap-panel .bgr .bn { flex: 1 0 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .bgr .bm { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
    #plugin-roadmap-panel .bgr .bs.wait { color: var(--rm-warn); }
    #plugin-roadmap-panel .bgr .bs.ask { color: var(--rm-warn); font-weight: 600; }
    #plugin-roadmap-panel .bgr .bs.ask::before { content: "? "; }
    #plugin-roadmap-panel .bgr .bs.askmain { color: var(--rm-info); }
    #plugin-roadmap-panel .bgr .bs.stuck { color: var(--rm-bad); }
    #plugin-roadmap-panel .bgr .bs.stuck::before { content: "⚠ "; }
    #plugin-roadmap-panel .bgr .bs.stuck::after { content: var(--rm-note, " — вопроса нет"); }
    #plugin-roadmap-panel .bgr .bs.error { color: var(--rm-bad); }
    #plugin-roadmap-panel .bgr .bs.done { color: var(--rm-ok); }
    #plugin-roadmap-panel .bgr .bs.doneask { color: var(--rm-warn); font-weight: 600; }
    #plugin-roadmap-panel .bgr .bt { color: var(--muted); }
    #plugin-roadmap-panel .bgr .btn { height: 22px; padding: 0 8px; }
    #plugin-roadmap-panel .lim select { height: 22px; padding: 0 2px; background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 4px; font-size: 11.5px; }
    /* Выделение (t688): карта подсвечена, рамка мышью — поверх панели. */
    #plugin-roadmap-panel .card.sel { background: color-mix(in srgb, var(--rm-info) 16%, transparent); box-shadow: inset 2px 0 0 var(--rm-info); }
    #plugin-roadmap-panel .card.sel:hover { background: color-mix(in srgb, var(--rm-info) 22%, transparent); }
    #plugin-roadmap-panel .phase .cards { user-select: none; }
    #plugin-roadmap-panel .band { position: fixed; z-index: 5; pointer-events: none; border: 1px solid var(--rm-info); background: color-mix(in srgb, var(--rm-info) 12%, transparent); }
    #plugin-roadmap-panel .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; border: 2px solid var(--muted); box-sizing: border-box; }
    #plugin-roadmap-panel .dot.g { background: var(--rm-ok); border-color: var(--rm-ok); }
    #plugin-roadmap-panel .dot.y { background: var(--rm-warn); border-color: var(--rm-warn); }
    #plugin-roadmap-panel .dot.r { background: var(--rm-bad); border-color: var(--rm-bad); }
    #plugin-roadmap-panel .h.g { color: var(--rm-ok); } #plugin-roadmap-panel .h.y { color: var(--rm-warn); } #plugin-roadmap-panel .h.r { color: var(--rm-bad); }
    #plugin-roadmap-panel .why { padding: 0 12px 6px 30px; color: var(--muted); font-size: 11.5px; line-height: 16px; }
    #plugin-roadmap-panel .bar { height: 3px; margin: 0 12px 4px; border-radius: 2px; background: var(--hover); overflow: hidden; }
    #plugin-roadmap-panel .bar i { display: block; height: 100%; background: var(--rm-ok); }
    #plugin-roadmap-panel .cards { padding: 2px 0 4px; }
    #plugin-roadmap-panel .card { min-height: 30px; display: flex; align-items: center; gap: 8px; padding: 3px 12px; white-space: nowrap; border-top: 1px solid var(--line, rgba(141,145,165,.10)); }
    #plugin-roadmap-panel .card:first-child { border-top: 0; }
    #plugin-roadmap-panel .card .num { color: var(--muted); flex-shrink: 0; font-variant-numeric: tabular-nums; }
    #plugin-roadmap-panel .card .tt { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .card .meta { margin-left: auto; padding-left: 8px; color: var(--muted); font-size: 11.5px; flex-shrink: 0; }
    #plugin-roadmap-panel .card .meta.says { flex-shrink: 1; max-width: 60%; white-space: normal; overflow-wrap: anywhere; }
    /* t1522: карты на кредитах — значок на строке, плашка в шапке, форма в карте, окно фазы. */
    #plugin-roadmap-panel .crb { margin-left: 6px; padding: 0 6px; height: 18px; line-height: 16px; border: 1px solid color-mix(in srgb, var(--rm-info) 50%, transparent); border-radius: 9px; color: var(--rm-info); font-size: 11px; flex-shrink: 0; cursor: pointer; white-space: nowrap; }
    #plugin-roadmap-panel .crb.run { color: var(--rm-ok); border-color: color-mix(in srgb, var(--rm-ok) 50%, transparent); }
    #plugin-roadmap-panel .crb.bad { color: var(--rm-bad); border-color: color-mix(in srgb, var(--rm-bad) 50%, transparent); max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .rh .crbar { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; padding: 0 8px; height: 22px; line-height: 20px; border: 1px solid color-mix(in srgb, var(--rm-info) 45%, transparent); border-radius: 11px; color: var(--rm-info); font-size: 11.5px; cursor: pointer; }
    #plugin-roadmap-panel .crform { margin: 8px 0 0; padding: 10px; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 6px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .crform .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    #plugin-roadmap-panel .crform label { display: flex; flex-direction: column; gap: 3px; color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .crform select, #plugin-roadmap-panel .crform input, #plugin-roadmap-panel .rcrd select, #plugin-roadmap-panel .rcrd input[type=text] { height: 24px; background: var(--bg, transparent); color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.3)); border-radius: 4px; font: inherit; font-size: 12px; }
    #plugin-roadmap-panel .crform input, #plugin-roadmap-panel .rcrd input[type=text] { width: 64px; padding: 0 6px; }
    #plugin-roadmap-panel .crform .tx, #plugin-roadmap-panel .rcrd .tx { color: var(--muted); font-size: 11.5px; line-height: 16px; }
    #plugin-roadmap-panel .crform [data-cr="check"] { min-width: 0; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .crform .cmd { white-space: pre-wrap; }
    #plugin-roadmap-panel .crform .never { padding: 0; }
    #plugin-roadmap-panel .crform .err, #plugin-roadmap-panel .rcrd .err { color: var(--rm-bad); font-size: 11.5px; }
    #plugin-roadmap-panel .rcrd { flex: 1; min-height: 0; overflow: auto; padding: 8px 8px 12px; display: flex; flex-direction: column; gap: 10px; }
    #plugin-roadmap-panel .rcrd .ttl { font-weight: 600; color: var(--text); }
    #plugin-roadmap-panel .rcrd .tw { flex: none; overflow-x: auto; }
    #plugin-roadmap-panel .rcrd table { border-collapse: collapse; width: 100%; font-size: 12px; }
    #plugin-roadmap-panel .rcrd td, #plugin-roadmap-panel .rcrd th { padding: 4px 6px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); text-align: left; vertical-align: middle; }
    #plugin-roadmap-panel .rcrd th { color: var(--muted); font-weight: 500; font-size: 11px; }
    #plugin-roadmap-panel .rcrd tr[data-cid] td { padding-bottom: 0; border-bottom: 0; }
    /* The command is as wide as what is seen of the table, whatever the table takes: it is cut at that edge, the whole one is in the hint. */
    #plugin-roadmap-panel .rcrd .tw { container-type: inline-size; }
    #plugin-roadmap-panel .rcrd .cmd { position: sticky; left: 6px; box-sizing: border-box; width: calc(100cqw - 14px); padding-left: 24px; overflow: hidden; text-overflow: ellipsis; white-space: pre; font-size: 11px; }
    #plugin-roadmap-panel .rcrd .cmd.none { white-space: normal; }
    #plugin-roadmap-panel .rcrd .never { position: sticky; left: 6px; box-sizing: border-box; width: calc(100cqw - 14px); padding: 0 0 0 24px; }
    #plugin-roadmap-panel .rcrd .cmd .k { color: var(--muted); }
    #plugin-roadmap-panel .rcrd .cmd bdi, #plugin-roadmap-panel .crform .cmd bdi { font-family: var(--font-mono, Consolas, ui-monospace, monospace); }
    #plugin-roadmap-panel .rcrd tr.off td { color: var(--muted); }
    #plugin-roadmap-panel .rcrd .why, #plugin-roadmap-panel .crform .never { color: var(--rm-warn); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .dep { color: var(--muted); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .tiles { display: flex; flex-wrap: wrap; gap: 8px; }
    #plugin-roadmap-panel .rcrd .tile { flex: 1 1 140px; min-width: 0; padding: 8px 10px; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 6px; }
    #plugin-roadmap-panel .rcrd .tile .k { color: var(--muted); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .tile .v { font-weight: 600; font-size: 14px; margin-top: 2px; }
    #plugin-roadmap-panel .rcrd .tile .s { color: var(--muted); font-size: 11px; margin-top: 2px; }
    #plugin-roadmap-panel .rcrd .foot { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    #plugin-roadmap-panel .si { width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; line-height: 1; }
    #plugin-roadmap-panel .si.muted { color: var(--muted); background: rgba(var(--muted-rgb, 141,145,165), .16); }
    #plugin-roadmap-panel .si.info { color: var(--rm-info); background: color-mix(in srgb, var(--rm-info) 18%, transparent); }
    #plugin-roadmap-panel .si.warn { color: var(--rm-warn); background: color-mix(in srgb, var(--rm-warn) 18%, transparent); }
    #plugin-roadmap-panel .si.review { color: var(--rm-review); background: color-mix(in srgb, var(--rm-review) 18%, transparent); }
    #plugin-roadmap-panel .si.ok { color: var(--rm-ok); background: color-mix(in srgb, var(--rm-ok) 18%, transparent); }
    #plugin-roadmap-panel .meta.warn { color: var(--rm-warn); }
    #plugin-roadmap-panel .meta.info { color: var(--rm-info); }
    #plugin-roadmap-panel .ph.fold, #plugin-roadmap-panel .card.fold { cursor: default; }
    #plugin-roadmap-panel .empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px 22px 60px; text-align: center; color: var(--muted); line-height: 18px; }
    #plugin-roadmap-panel .empty .ic { width: 44px; height: 44px; border-radius: 10px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--line, rgba(141,145,165,.14)); background: var(--raised, transparent); color: var(--rm-info); }
    #plugin-roadmap-panel .empty button { min-height: 32px; padding: 6px 18px; border: 0; border-radius: 6px; background: var(--accent); color: var(--on-accent, #fff); font: inherit; font-weight: 600; cursor: pointer; }
    #plugin-roadmap-panel .empty button:disabled { opacity: .55; cursor: default; }
    #plugin-roadmap-panel .empty .ebtns { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
    #plugin-roadmap-panel .empty button.alt { background: transparent; color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.14)); font-weight: 400; }
    #plugin-roadmap-panel .empty .cnote { color: var(--text); }
    #plugin-roadmap-panel .empty .cnote.bad { color: var(--rm-bad); }
    #plugin-roadmap-panel .ncnote { padding: 6px 10px; color: var(--text); line-height: 18px; }
    #plugin-roadmap-panel .ncnote.bad { color: var(--rm-bad); }
    #plugin-roadmap-panel .card[data-id]:hover { background: var(--hover); }
    #plugin-roadmap-panel .rcard { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .ctop { position: sticky; top: 0; z-index: 1; background: var(--bg); padding-top: 8px; display: flex; flex-direction: column; gap: 6px; }
    #plugin-roadmap-panel .cbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 28px; }
    #plugin-roadmap-panel .cbar .back { color: var(--muted); padding: 2px 4px; border-radius: 4px; white-space: nowrap; }
    #plugin-roadmap-panel .cbar .back:hover { color: var(--text); background: var(--hover); }
    #plugin-roadmap-panel .cbar .crumb { color: var(--muted); min-width: 0; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .cbar .saved { color: var(--muted); font-size: 11.5px; white-space: nowrap; }
    #plugin-roadmap-panel .cbar .plang { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); font-size: 11.5px; white-space: nowrap; }
    #plugin-roadmap-panel .cbar .grow { flex: 1 0 0; }
    /* The buttons go to a line of their own together; when four of them do not fit there either, the last ones go on, so that "Save" is never cut; it does not go alone. */
    #plugin-roadmap-panel .cbar .cbtns { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-left: auto; }
    #plugin-roadmap-panel .cbar .cbtns .two { display: flex; gap: 6px; }
    #plugin-roadmap-panel .btn { height: 26px; padding: 0 10px; border: 0; border-radius: 5px; background: var(--hover); color: var(--text); font: inherit; font-weight: 600; white-space: nowrap; }
    #plugin-roadmap-panel .btn.pri { background: var(--accent); color: var(--on-accent, #fff); }
    #plugin-roadmap-panel .btn[disabled], #plugin-roadmap-panel .btn[aria-disabled="true"] { opacity: .5; }
    /* Промпт карты (t514): части одна под другой, текст как уйдёт агенту — моноширинным, с переносом длинных строк. */
    #plugin-roadmap-panel .rprompt { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .psec { display: flex; flex-direction: column; gap: 6px; }
    #plugin-roadmap-panel .phd { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 8px; }
    #plugin-roadmap-panel details.psec > summary { cursor: pointer; list-style: none; }
    #plugin-roadmap-panel details.psec > summary::before { content: ''; width: 8px; height: 8px; background: currentColor; mask: var(--sign-r) center / contain no-repeat; color: var(--muted); align-self: center; }
    #plugin-roadmap-panel details[open].psec > summary::before { mask-image: var(--sign-d); }
    @media (forced-colors: active) { #plugin-roadmap-panel details.psec > summary::before { forced-color-adjust: none; background: CanvasText; } }
    #plugin-roadmap-panel .phd .pn { min-width: 16px; height: 16px; border-radius: 3px; text-align: center; line-height: 16px; font-size: 11px; font-weight: 700; color: var(--rm-info); background: color-mix(in srgb, var(--rm-info) 18%, transparent); font-variant-numeric: tabular-nums; }
    #plugin-roadmap-panel .phd .pt { color: var(--muted); font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
    #plugin-roadmap-panel .phd .pnote { margin-left: auto; color: var(--muted); font-size: 11.5px; text-align: right; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .psec pre { margin: 0; padding: 8px 10px; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
    #plugin-roadmap-panel .pinfo { color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .note { border-radius: 6px; padding: 7px 10px; line-height: 17px; overflow-wrap: anywhere; border: 1px solid; }
    #plugin-roadmap-panel .note.warn { color: var(--rm-warn); border-color: color-mix(in srgb, var(--rm-warn) 55%, transparent); background: color-mix(in srgb, var(--rm-warn) 10%, var(--bg)); }
    #plugin-roadmap-panel .note.info { color: var(--rm-info); border-color: color-mix(in srgb, var(--rm-info) 50%, transparent); background: color-mix(in srgb, var(--rm-info) 9%, var(--bg)); }
    #plugin-roadmap-panel .note.bad { color: var(--rm-bad); border-color: color-mix(in srgb, var(--rm-bad) 55%, transparent); background: color-mix(in srgb, var(--rm-bad) 9%, var(--bg)); }
    #plugin-roadmap-panel .note .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    #plugin-roadmap-panel .cbox { padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .chead { display: flex; align-items: baseline; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    #plugin-roadmap-panel .chead .num { color: var(--muted); font-variant-numeric: tabular-nums; }
    #plugin-roadmap-panel .chead .ttl { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    #plugin-roadmap-panel .pill { display: inline-flex; align-items: center; gap: 5px; min-height: 22px; padding: 0 8px; border-radius: 11px; border: 1px solid var(--line, rgba(141,145,165,.2)); color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .pill.dep, #plugin-roadmap-panel .pill.rdep { display: inline-block; padding: 2px 8px; line-height: 17px; }
    #plugin-roadmap-panel .pill .lnk { color: var(--text); border-radius: 3px; }
    #plugin-roadmap-panel .pill .dw { white-space: nowrap; }
    #plugin-roadmap-panel .pill .lnk:hover { background: var(--hover); }
    #plugin-roadmap-panel .pill.st { padding-left: 3px; color: var(--text); }
    #plugin-roadmap-panel .pill.st select { height: 20px; border: 0; background: transparent; padding: 0 2px; font-weight: 600; }
    #plugin-roadmap-panel .pill.st .si { width: 16px; height: 16px; font-size: 10px; }
    #plugin-roadmap-panel .cap { color: var(--muted); font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
    #plugin-roadmap-panel .f { display: grid; grid-template-columns: minmax(84px, 30%) minmax(0, 1fr); gap: 8px; align-items: start; }
    #plugin-roadmap-panel .f .lb { color: var(--muted); padding-top: 6px; line-height: 16px; }
    #plugin-roadmap-panel .f.clash .lb { color: var(--rm-warn); }
    #plugin-roadmap-panel .f .v { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    #plugin-roadmap-panel .rcard .step { color: var(--muted); font-size: 11.5px; line-height: 16px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    #plugin-roadmap-panel .rcard .step[hidden] { display: none; }
    #plugin-roadmap-panel .rcard .ans { margin: 6px 0; padding: 6px 8px; border: 1px solid var(--rm-warn); border-radius: 6px; display: flex; flex-direction: column; gap: 4px; }
    #plugin-roadmap-panel .rcard .ans[hidden] { display: none; }
    #plugin-roadmap-panel .rcard .ans .anscap { color: var(--rm-warn); font-weight: 600; }
    #plugin-roadmap-panel .rcard .ans .ansv { width: 100%; box-sizing: border-box; resize: vertical; }
    #plugin-roadmap-panel .rcard .ext { color: var(--rm-warn); font-size: 11.5px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
    #plugin-roadmap-panel textarea, #plugin-roadmap-panel select { color-scheme: var(--scheme, dark); font: inherit; color: var(--text); }
    #plugin-roadmap-panel textarea { box-sizing: border-box; width: 100%; min-height: 30px; resize: none; overflow: hidden; padding: 6px 8px; line-height: 17px;
      background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; }
    #plugin-roadmap-panel textarea.mono { font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
    #plugin-roadmap-panel textarea::placeholder { color: var(--faint, var(--muted)); }
    #plugin-roadmap-panel textarea:focus, #plugin-roadmap-panel .sels select:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .f.clash textarea, #plugin-roadmap-panel .f.clash select { border-color: var(--rm-warn); }
    #plugin-roadmap-panel .sels { display: flex; flex-wrap: wrap; gap: 6px; }
    #plugin-roadmap-panel .sels select { flex: 0 0 auto; max-width: 100%; height: 28px; padding: 0 4px; background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; }
    /* t991, t1023: overflow: hidden снимает нижний предел высоты — в колонке flex на длинном списке .seg сжимался до 2 px; не сжимается нигде. */
    #plugin-roadmap-panel .seg { display: inline-flex; flex-wrap: wrap; flex-shrink: 0; align-self: flex-start; max-width: 100%; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; overflow: hidden; }
    #plugin-roadmap-panel .seg button { height: 26px; padding: 0 10px; border: 0; background: transparent; color: var(--muted); font: inherit; white-space: nowrap; }
    #plugin-roadmap-panel .seg button.on { background: var(--accent); color: var(--on-accent, #fff); font-weight: 600; }
    /* Запись в форме карты — одной строкой (t859): длинные тема и пометки обрезаются многоточием, целиком — в подсказке. */
    #plugin-roadmap-panel .dec { display: flex; align-items: baseline; gap: 8px; line-height: 17px; cursor: pointer; min-width: 0; }
    #plugin-roadmap-panel .dec:hover .dx { text-decoration: underline; }
    #plugin-roadmap-panel .dec .dt { flex-shrink: 0; font-size: 11px; font-weight: 700; color: var(--rm-info); }
    #plugin-roadmap-panel .dec .dt.dead { color: var(--rm-warn); }
    #plugin-roadmap-panel .dec .dt.pact { color: var(--rm-ok); }
    #plugin-roadmap-panel .dec .dt.patt { color: var(--rm-info); }
    #plugin-roadmap-panel .dec .dx { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .dec .dm { flex: 0 1 auto; max-width: 45%; min-width: 0; color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .none { color: var(--muted); }
    /* Паспорт (t569): строка на доске и разделы во всю панель — разметка частей промпта, пустой раздел жёлтый. */
    #plugin-roadmap-panel .pass { cursor: pointer; white-space: nowrap; }
    #plugin-roadmap-panel .pass:hover { background: var(--hover); }
    #plugin-roadmap-panel .pass > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .badge.warn { color: var(--rm-warn); background: color-mix(in srgb, var(--rm-warn) 18%, transparent); }
    #plugin-roadmap-panel .rpass { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .rpass .ttl { font-weight: 600; color: var(--text); }
    #plugin-roadmap-panel .rpass .psec { padding: 8px 10px; }
    #plugin-roadmap-panel .rpass .psec.empty-sec { border-color: color-mix(in srgb, var(--rm-warn) 55%, transparent); background: color-mix(in srgb, var(--rm-warn) 7%, var(--bg)); }
    #plugin-roadmap-panel .rpass .psec .pnote.warn { color: var(--rm-warn); }
    #plugin-roadmap-panel .rpass .psec .pv { margin: 0; line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
    #plugin-roadmap-panel .rpass .psec .pv.mono { font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; }
    #plugin-roadmap-panel .rpass .psec .pv.none { color: var(--muted); }
    /* Правка паспорта (t513, экран 15): раздел — поле ввода; пустой — жёлтой рамкой и подсказкой в поле; значение файла при расхождении — под полем. */
    #plugin-roadmap-panel .rpass .psec textarea::placeholder { color: var(--muted); }
    #plugin-roadmap-panel .rpass .psec.clash textarea { border-color: var(--rm-warn); }
    #plugin-roadmap-panel .rpass .ext { color: var(--rm-warn); font-size: 11.5px; line-height: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
    /* Фаза во всю панель (t513, экран 12): имя фазы в списке открывает вид; признак — строка-кнопка с отметкой. */
    #plugin-roadmap-panel .ph .n[data-ophase] { cursor: pointer; border-radius: 3px; }
    #plugin-roadmap-panel .ph .n[data-ophase]:hover { text-decoration: underline; }
    #plugin-roadmap-panel .rphase { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .rphase .ttl { font-weight: 600; color: var(--text); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rphase .pill.fst { color: var(--rm-info); border-color: color-mix(in srgb, var(--rm-info) 50%, transparent); }
    #plugin-roadmap-panel .rphase .pill.fst.ok { color: var(--rm-ok); border-color: color-mix(in srgb, var(--rm-ok) 50%, transparent); }
    #plugin-roadmap-panel .rphase .f .tx { padding-top: 6px; line-height: 17px; overflow-wrap: anywhere; white-space: pre-wrap; }
    #plugin-roadmap-panel .rphase .crit { display: flex; align-items: flex-start; gap: 8px; padding: 4px 4px; border-radius: 4px; line-height: 17px; cursor: pointer; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rphase .crit:hover { background: var(--hover); }
    #plugin-roadmap-panel .rphase .crit[aria-disabled="true"] { cursor: default; opacity: .6; }
    #plugin-roadmap-panel .rphase .crit .si { margin-top: -1px; }
    #plugin-roadmap-panel .rphase .crit:not(.on) .ct { color: var(--muted); }
    #plugin-roadmap-panel .rphase .hl { display: flex; align-items: center; gap: 6px; padding-top: 5px; font-weight: 600; }
    #plugin-roadmap-panel .rphase .hwhy { color: var(--text); font-size: 11.5px; line-height: 16px; }
    #plugin-roadmap-panel .rphase .hby { color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .rphase .prog { display: flex; align-items: center; gap: 10px; padding-top: 6px; color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .rphase .prog .bar { flex: 1; margin: 0; }
    #plugin-roadmap-panel .rphase .cards { padding: 0; }
    /* «Входящие» во всю панель (t516, экран 11): карта — номер, заголовок, «похоже на», кто завёл; фаза, «перенести в фазу», «закрыть». */
    #plugin-roadmap-panel .ibx { cursor: pointer; white-space: nowrap; }
    #plugin-roadmap-panel .ibx:hover { background: var(--hover); }
    #plugin-roadmap-panel .rinbox { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .rinbox .ttl { font-weight: 600; color: var(--text); }
    #plugin-roadmap-panel .rinbox .ibox { padding: 9px 12px; display: flex; flex-direction: column; gap: 6px; }
    #plugin-roadmap-panel .rinbox .ih { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    #plugin-roadmap-panel .rinbox .ih .num { color: var(--muted); flex-shrink: 0; font-variant-numeric: tabular-nums; }
    #plugin-roadmap-panel .rinbox .ih .tt { min-width: 0; font-weight: 600; overflow-wrap: anywhere; cursor: pointer; }
    #plugin-roadmap-panel .rinbox .ih .tt:hover { text-decoration: underline; }
    #plugin-roadmap-panel .rinbox .like { margin-left: auto; flex-shrink: 0; padding: 0 7px; border-radius: 9px; line-height: 18px; font-size: 11px; white-space: nowrap;
      color: var(--rm-warn); background: color-mix(in srgb, var(--rm-warn) 16%, transparent); }
    #plugin-roadmap-panel .rinbox .src { color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rinbox .lost { color: var(--rm-warn); font-size: 11.5px; line-height: 16px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rinbox .iacts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    #plugin-roadmap-panel .rinbox .iacts select { height: 26px; min-width: 0; max-width: 100%; padding: 0 4px; font-weight: 600; background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; }
    #plugin-roadmap-panel .rinbox .iacts select:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rinbox .iacts .cl { margin-left: auto; background: transparent; border: 1px solid var(--line, rgba(141,145,165,.2)); color: var(--muted); font-weight: 400; }
    #plugin-roadmap-panel .rinbox .moved { padding: 0 4px; color: var(--muted); font-size: 11.5px; line-height: 16px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rinbox .moved b { color: var(--rm-ok); font-weight: 400; }
    #plugin-roadmap-panel .rinbox .none { padding: 4px; color: var(--muted); }
    #plugin-roadmap-panel .rinbox .idone .card { cursor: pointer; }
    #plugin-roadmap-panel .rnotes .nth { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex-shrink: 0; }
    #plugin-roadmap-panel .rnotes .ih { align-items: flex-start; }
    #plugin-roadmap-panel .rnotes .ih input[type="checkbox"] { flex-shrink: 0; margin: 2px 0 0; cursor: pointer; }
    #plugin-roadmap-panel .rnotes .ntx { line-height: 17px; max-height: 51px; overflow: hidden; overflow-wrap: anywhere; white-space: pre-wrap; }
    #plugin-roadmap-panel .rnotes .ntx.all { max-height: none; }
    #plugin-roadmap-panel .rnotes .nmark { color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rnotes .nmark .lnk { color: var(--rm-info); cursor: pointer; }
    #plugin-roadmap-panel .rnotes .nmark .lnk:hover { text-decoration: underline; }
    #plugin-roadmap-panel .rnotes .iacts input[type="text"] { flex: 1 1 140px; min-width: 0; height: 26px; padding: 0 6px; color: var(--text); background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 4px; font: inherit; }
    #plugin-roadmap-panel .rnotes .iacts input[type="text"]:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rhuman .hmph { padding: 4px 4px 0; color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rhuman .hmtx { min-width: 0; overflow-wrap: anywhere; line-height: 18px; }
    #plugin-roadmap-panel .rhuman .hmshut { color: var(--muted); }
    #plugin-roadmap-panel .rhuman .hmmark { color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rhuman .iacts input[type="text"] { flex: 1 1 140px; min-width: 0; height: 26px; padding: 0 6px; color: var(--text); background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 6px; }
    #plugin-roadmap-panel .rhuman .iacts input[type="text"]:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rinbox .idone .card .tt { color: var(--muted); }
    /* «Решения и тупики» во всю панель (t517, экран 16): фильтр по карте и файлу, «все / решения / тупики»; запись — вид, тема, дата · агент, суть, карта и файлы. */
    /* Поиск (t1100): поле над доской; пока в нём текст — список найденного вместо фаз. Поле видно только на доске и в списке найденного. */
    #plugin-roadmap-panel .rsearch { flex-shrink: 0; display: flex; align-items: center; gap: 6px; margin: 8px 8px 0; padding: 0 8px; height: 28px; color: var(--muted);
      background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; }
    #plugin-roadmap-panel .rsearch:focus-within { border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rsearch input { flex: 1; min-width: 0; height: 100%; padding: 0; color: var(--text); font: inherit; background: transparent; border: 0; outline: 0; }
    #plugin-roadmap-panel:has(> .rbody[hidden]):has(> .rfound[hidden]) > .rsearch { display: none; }
    #plugin-roadmap-panel .rfound { flex: 1; min-height: 0; overflow: auto; padding: 8px 8px 12px; display: flex; flex-direction: column; gap: 4px; }
    #plugin-roadmap-panel .rfound .cap { padding: 6px 4px 2px; color: var(--muted); font-size: 11.5px; }
    #plugin-roadmap-panel .rfound .hit { padding: 6px 10px; display: flex; flex-direction: column; gap: 3px; cursor: pointer; }
    #plugin-roadmap-panel .rfound .hit:hover, #plugin-roadmap-panel .rfound .hit:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rfound .hh { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    #plugin-roadmap-panel .rfound .hh .num { color: var(--muted); flex-shrink: 0; font-variant-numeric: tabular-nums; }
    #plugin-roadmap-panel .rfound .hh .tt { min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rfound .hm { color: var(--muted); font-size: 11.5px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rfound .hm .dt { display: inline-block; border: 0; margin: 0; }
    #plugin-roadmap-panel .rfound .hs { color: var(--muted); font-size: 11.5px; line-height: 16px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rfound mark { background: rgba(227,179,65,.32); color: inherit; border-radius: 2px; }
    #plugin-roadmap-panel .rfound .none { padding: 4px; color: var(--muted); }
    #plugin-roadmap-panel .rdecs { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .rdecs .ttl { font-weight: 600; color: var(--text); }
    #plugin-roadmap-panel .rdecs .dflt { display: flex; flex-wrap: wrap; gap: 6px; }
    #plugin-roadmap-panel .rdecs .dflt input { flex: 1 1 120px; min-width: 0; height: 26px; padding: 0 8px; color: var(--text); font: inherit;
      background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 5px; }
    #plugin-roadmap-panel .rdecs .dflt input:focus { outline: 0; border-color: var(--focus, var(--rm-info)); }
    #plugin-roadmap-panel .rdecs .dlist { display: flex; flex-direction: column; gap: 8px; }
    #plugin-roadmap-panel .rdecs .drec { padding: 9px 12px; display: flex; flex-direction: column; gap: 6px; }
    #plugin-roadmap-panel .rdecs .dh { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
    #plugin-roadmap-panel .rdecs .dt, #plugin-roadmap-panel .rfound .dt { flex-shrink: 0; padding: 0 6px; border-radius: 4px; line-height: 18px; font-size: 11px; font-weight: 700;
      color: var(--rm-info); background: color-mix(in srgb, var(--rm-info) 16%, transparent); }
    #plugin-roadmap-panel .rdecs .dt.dead, #plugin-roadmap-panel .rfound .dt.dead { color: var(--rm-bad, var(--rm-warn)); background: color-mix(in srgb, var(--rm-bad, var(--rm-warn)) 16%, transparent); }
    #plugin-roadmap-panel .rdecs .dt.pact, #plugin-roadmap-panel .rfound .dt.pact { color: var(--rm-ok); background: color-mix(in srgb, var(--rm-ok) 16%, transparent); }
    #plugin-roadmap-panel .rdecs .dt.patt, #plugin-roadmap-panel .rfound .dt.patt { color: var(--rm-info); background: color-mix(in srgb, var(--rm-info) 16%, transparent); }
    /* Шапка записи — одной строкой, как в форме карты (t859): тема и пометки обрезаются многоточием, целиком — в подсказке. */
    #plugin-roadmap-panel .rdecs .dh .tt { flex: 1 1 0; min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .rdecs .dh .dm { flex: 0 1 auto; max-width: 45%; min-width: 0; color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .rdecs .dtx { line-height: 17px; overflow-wrap: anywhere; white-space: pre-wrap; }
    #plugin-roadmap-panel .rdecs .dref { display: flex; flex-wrap: wrap; gap: 4px 10px; font-family: var(--font-mono, Consolas, ui-monospace, monospace); font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rdecs .dref .lnk { color: var(--rm-info); cursor: pointer; }
    #plugin-roadmap-panel .rdecs .dref .lnk:hover { text-decoration: underline; }
    /* Повтор старой записи (t835): «похожа на dN» и кнопка «объединить»; второй щелчок за 3 с объединяет. Ниже — «Причина:» обеих (t937). */
    #plugin-roadmap-panel .rdecs .dlike { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 11.5px; color: var(--rm-warn); }
    #plugin-roadmap-panel .rdecs .dlike .lt { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-roadmap-panel .rdecs .dlike .dinp { flex: none; font-weight: 600; }
    #plugin-roadmap-panel .rdecs .dlike button { height: 22px; padding: 0 8px; border: 1px solid color-mix(in srgb, var(--rm-warn) 50%, transparent); border-radius: 4px; background: transparent; color: var(--rm-warn); font: inherit; cursor: pointer; flex-shrink: 0; }
    #plugin-roadmap-panel .rdecs .dlike button.sure { background: var(--rm-warn); color: var(--on-accent, #fff); }
    #plugin-roadmap-panel .rdecs .dlike button:disabled { opacity: .55; cursor: default; }
    #plugin-roadmap-panel .rdecs .dlike button.dnot { border-color: color-mix(in srgb, var(--muted) 50%, transparent); color: var(--muted); }
    #plugin-roadmap-panel .rdecs .dwhy { display: flex; flex-direction: column; gap: 2px; padding-left: 8px; border-left: 2px solid color-mix(in srgb, var(--rm-warn) 40%, transparent); font-size: 11.5px; line-height: 16px; color: var(--muted); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rdecs .dwhy b { font-weight: 600; color: var(--text); margin-right: 4px; }
    #plugin-roadmap-panel .rdecs .dwhy .alt { font-style: italic; }
    /* «Правило работы: …» (t960): тип меняет человек одной кнопкой. */
    #plugin-roadmap-panel .rdecs .dpact button { height: 22px; padding: 0 8px; border: 1px solid color-mix(in srgb, var(--rm-ok) 50%, transparent); border-radius: 4px; background: transparent; color: var(--rm-ok); font: inherit; font-size: 11.5px; cursor: pointer; }
    #plugin-roadmap-panel .rdecs .dpact button:disabled { opacity: .55; cursor: default; }
    /* «Переносимый вывод» (t990): что пригодится в другом проекте с тем же стеком. */
    #plugin-roadmap-panel .rdecs .dport { display: flex; flex-direction: column; gap: 2px; padding-left: 8px; border-left: 2px solid color-mix(in srgb, var(--rm-info) 50%, transparent); font-size: 12px; line-height: 17px; overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rdecs .dport .dph { display: flex; flex-wrap: wrap; gap: 2px 10px; color: var(--muted); }
    #plugin-roadmap-panel .rdecs .dport .dph b { font-weight: 600; color: var(--rm-info); }
    #plugin-roadmap-panel .rdecs .dport .dph span { font-family: var(--font-mono, Consolas, ui-monospace, monospace); }
    #plugin-roadmap-panel .rdecs .dport .dpt { white-space: pre-wrap; }
    /* «Посмотреть» (t987): почему агент счёл запись неверной, и решение человека. */
    #plugin-roadmap-panel .rdecs .dwrong { display: flex; flex-direction: column; gap: 4px; padding-left: 8px; border-left: 2px solid color-mix(in srgb, var(--rm-warn) 60%, transparent); font-size: 11.5px; line-height: 16px; color: var(--rm-warn); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rdecs .dwrong .dwb { display: flex; gap: 8px; }
    #plugin-roadmap-panel .rdecs .dwrong button { height: 22px; padding: 0 8px; border: 1px solid color-mix(in srgb, var(--rm-ok) 50%, transparent); border-radius: 4px; background: transparent; color: var(--rm-ok); font: inherit; cursor: pointer; }
    #plugin-roadmap-panel .rdecs .dwrong button.dnot { border-color: color-mix(in srgb, var(--rm-warn) 50%, transparent); color: var(--rm-warn); }
    #plugin-roadmap-panel .rdecs .dwrong button:disabled { opacity: .55; cursor: default; }
    #plugin-roadmap-panel .rdecs .dpatt { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; padding-left: 8px; border-left: 2px solid color-mix(in srgb, var(--rm-info) 50%, transparent); font-size: 11.5px; line-height: 16px; color: var(--rm-info); overflow-wrap: anywhere; }
    #plugin-roadmap-panel .rdecs .dpatt.wait { border-left-color: color-mix(in srgb, var(--rm-warn) 60%, transparent); color: var(--rm-warn); }
    #plugin-roadmap-panel .rdecs .dpatt .kw { color: var(--muted); }
    #plugin-roadmap-panel .rdecs .dpatt .lnk { cursor: pointer; text-decoration: underline; }
    #plugin-roadmap-panel .rdecs .dpatt button { height: 22px; padding: 0 8px; border: 1px solid color-mix(in srgb, currentColor 50%, transparent); border-radius: 4px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
    #plugin-roadmap-panel .rdecs .dpatt button.dnot { color: var(--muted); }
    #plugin-roadmap-panel .rdecs .dpatt button:disabled { opacity: .55; cursor: default; }
    #plugin-roadmap-panel .rdecs .none { padding: 4px; color: var(--muted); }
    @container rmp (max-width: 479px) {
      #plugin-roadmap-panel .card { flex-wrap: wrap; row-gap: 1px; padding-top: 4px; padding-bottom: 4px; }
      #plugin-roadmap-panel .card .meta.says { max-width: none; }
      #plugin-roadmap-panel .card .meta { flex-basis: 100%; margin-left: 0; padding-left: 26px; white-space: normal; }
    }
    /* Узкая панель: подпись поля над значением, три списка и переключатель — на всю ширину строки. */
    @container rmp (max-width: 399px) {
      #plugin-roadmap-panel .f { grid-template-columns: minmax(0, 1fr); gap: 3px; }
      #plugin-roadmap-panel .f .lb { padding-top: 0; }
    }
    #right > #plugin-files-panel:not([hidden]) ~ #plugin-roadmap-panel:not([hidden]) { border-top: 1px solid var(--line, rgba(141,145,165,.14)); }
  `;
  document.head.appendChild(style);

  // A row in the left panel is a panel button, as for "Files".
  const row = document.createElement('div');
  row.id = 'plugin-roadmap';
  row.style.cssText = 'margin:6px 6px 0;height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--muted);font-size:12px;'
    + 'border-top:1px solid rgba(var(--muted-rgb),.14);cursor:default;flex-shrink:0';
  row.innerHTML = `${ICON(I_BOARD)}<span></span>`;
  host.side.appendChild(row);
  host.side.hidden = false;

  const panel = document.createElement('div');
  panel.id = 'plugin-roadmap-panel';
  panel.hidden = true;
  panel.innerHTML = `<div class="rh"><div class="t"><b></b><span></span></div>
    <div class="crbar" hidden></div><label class="hd"><input type="checkbox"><span></span></label>
    <div class="rbtn" data-act="newcard" hidden>${ICON(I_NEWCARD)}</div><div class="rbtn" data-act="full"></div></div>
    <label class="rsearch">${ICON(I_FIND, 13)}<input type="text" spellcheck="false"></label><div class="rfound" hidden></div>
    <div class="rbody"></div><div class="rcard" hidden></div><div class="rprompt" hidden></div><div class="rpass" hidden></div><div class="rphase" hidden></div><div class="rcrd" hidden></div><div class="rinbox" hidden></div><div class="rinbox rhuman" hidden></div><div class="rinbox rnotes" hidden></div><div class="rdecs" hidden></div>`;
  // Under "Files" if they are already in the column; the Git list (appendChild) goes below.
  const files = host.right.querySelector('#plugin-files-panel');
  host.right.insertBefore(panel, files ? files.nextSibling : host.right.firstChild);
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (panel.querySelector(s));
  // t1423 (D8): the "New main session" button is before "New card"; visible when the board exists.
  const orchBtn = document.createElement('div');
  orchBtn.className = 'rbtn';
  orchBtn.dataset.act = 'orch';
  orchBtn.hidden = true;
  orchBtn.innerHTML = ICON(I_ORCH);
  $('[data-act="newcard"]').before(orchBtn);
  const body = $('.rbody');
  const cardEl = $('.rcard');
  const promptEl = $('.rprompt');
  const passEl = $('.rpass');
  const phaseEl = $('.rphase');
  const inboxEl = $('.rinbox');
  const humanEl = $('.rhuman');
  const notesEl = $('.rnotes');
  /** Board notes (t1628), new on top: by date, on a tie by number. A new one has no taken and cancelled, as in board.noteState. @returns {any[]} */
  const notesAll = () => (last && Array.isArray(last.decisions) ? last.decisions : []).filter((/** @type {any} */ d) => d.type === 'заметка')
    .sort((/** @type {any} */ a, /** @type {any} */ z) => (z.date || '').localeCompare(a.date || '') || z.num - a.num);
  const noteNew = (/** @type {any} */ d) => !d.cancelled && !d.taken;
  /** All parts of the "Not checked by a person" lines from the board (t1644). @returns {any[]} */
  const humanAll = () => (last && Array.isArray(last.phases) ? last.phases : []).flatMap((/** @type {any} */ f) => f.human || []);
  const humanOpen = () => humanAll().filter((/** @type {any} */ h) => h.state === 'open');
  const decsEl = $('.rdecs');
  const foundEl = $('.rfound');
  const findBox = /** @type {HTMLInputElement} */ ($('.rsearch input'));
  const hideBox = /** @type {HTMLInputElement} */ ($('.hd input'));

  panel.tabIndex = -1;

  let open = false;
  /** The "whole window" tab (t526): the panel is in it now; null means the panel is in the column. @type {{ sid: string } | null} */
  let tab = null;
  let hideDone = false;
  /** The "in background" setting (t1060): from state, changed by the checkbox in the limit row. */
  let bgOn = false;
  // The main session agent (t1485): the mainAgent setting of the main part, claude by default.
  let mainAg = 'claude';
  /** t2128: the term (minutes) after which a card question from the main session goes to the person, and the list terms: from the main part state. */
  let mainAsk = 10;
  /** @type {number[]} */
  let mainAskList = [1, 2, 3, 5, 10, 15, 20, 30, 60];
  let stopped = false;
  /** The last board from the main part. @type {any} */
  let last = null;
  /** "Compose a roadmap" (t519): busy means the tab is opening, note is the line under the button. Kept here: draw rebuilds the empty screen on every board event. */
  const comp = { busy: false, /** @type {{ bad: boolean, text: string } | null} */ note: null, sid: '', shown: '', how: 'compose' };
  // sid is the tab from the compose answer until the board sends its own record (t568); shown is the tab title in the drawn "composing…" line.
  /** "New card" (t818): busy means the tab is opening, note is the line above the board; timer removes it. */
  const nc = { busy: false, /** @type {{ bad: boolean, text: string } | null} */ note: null, /** @type {any} */ timer: null };
  /** "New main session" (t1423): busy means the tab is opening; the line above the board is the same nc.note. */
  const oc = { busy: false };
  /** The last call error: a journal line is not repeated on every redraw. */
  let said = '';
  /** Phases and "done" rows that the person expanded or collapsed: id → expanded. Lives until the window closes. @type {Map<string, boolean>} */
  const folds = new Map();
  /** Selected cards (t688): only in one phase; anchor is the card of the last Ctrl-click, from which Shift takes a range. Lives until the window closes. */
  const sel = { phase: '', /** @type {Set<string>} */ ids: new Set(), anchor: '' };
  /** The refusal of the last wave button (t687): a line under the phase header until the next press. @type {{ phase: string, text: string } | null} */
  let waveNote = null;
  /** t1725: the phase for which the load flag warning is shown; the next press of "Result by agent" runs anyway. */
  let sumAsk = '';
  /** t1865: the load flag warning is shown at the button: the next press opens the tab anyway (without loadAsk). */
  const flagAsk = { compose: false, newcard: false, orch: false };
  /** Whether to ask the main part about the load flag at this press: yes if the warning is not shown yet. @param {'compose' | 'newcard' | 'orch'} b */
  const askFlag = (b) => { const ask = !flagAsk[b]; flagAsk[b] = false; return { loadAsk: ask }; };
  /** A card → its place in a wave (st, why, letter): the last wave with the card; a running one outranks a finished one. Built by draw. @type {Map<string, any>} */
  let wItems = new Map();
  /** "Stop" pressed once: a second click before until stops the wave. @type {{ id: string, until: number } | null} */
  let stopAsk = null;
  /** "Merge" pressed once (t835): a second click before until merges; busy means the command went; err is the refusal of the last one. @type {{ id: string, until: number, busy?: boolean } | null} */
  let mergeAsk = null;
  let mergeErr = '';
  /** "Not similar" (t969): the record for which the differ command went and there is no answer yet. */
  let differBusy = '';
  /** "Make an agreement" (t960): the record for which the pact command went and there is no answer yet. */
  let pactBusy = '';
  /** "Right" / "cancel" (t987): the record for which the command went and there is no answer yet. */
  let wrongBusy = '';
  /** "Collect into a pattern" / "not a pattern" / "approve" (t1005): the record for which the command went and there is no answer yet. */
  let pattBusy = '';
  /**
   * The lists "agent · model · effort" come from the main part (agents.js, the lists command): the same ones the tab launch (t515) takes.
   * Until they arrive, only agents; a value from the file that is not in the list is put into the list as it is (FORMAT.md: model and effort are free-form).
   * READY (t576) are the agents found and enabled in the system (ctx.agents); null means the core gives no list and there is no "installed" check.
   * TUNE is for which agents the program passes model and effort; for the others the fields show "not passed".
   * @type {{ AGENTS: string[], MODELS: Record<string, string[]>, EFFORT: Record<string, { flag: string, key: string }>, EFFORTS: Record<string, string[]>,
   *   TUNE: Record<string, { model: boolean, effort: boolean }>, READY: { id: string, title: string, prompt: boolean }[] | null }}
   */
  let lists = { AGENTS: ['claude', 'codex'], MODELS: {}, EFFORT: {}, EFFORTS: {}, TUNE: { claude: { model: true, effort: true }, codex: { model: true, effort: true } }, READY: null };
  /** An agent in the program list: { title, prompt }; none means not installed or disabled. A core without a list counts the built-in ones as ready. @param {string} a */
  const readyOf = (a) => (lists.READY ? lists.READY.find((x) => x.id === a) : lists.AGENTS.includes(a) ? { id: a, title: a, prompt: true } : undefined);
  /** What an agent takes from a card: model, effort. @param {string} a */
  const tuneOf = (a) => got(lists.TUNE, a) || { model: false, effort: false };
  /** The open card prompt: the card number and the last prompt answer; tpl means the work kind template is shown (t604); null means the prompt is not open. @type {{ id: string, r: any, copied: string, at: string, tpl?: boolean } | null} */
  let pv = null;

  const api =(/** @type {string} */ cmd, /** @type {any[]} */ ...a) => host.call(cmd, ...a).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));

  const statusWord = (/** @type {string} */ s) => { const m = got(RM_STATUS, s); return m ? T(`st.${m.key}`, m.en) : s; };
  /** The card status word for display (t1633): "done" on a check shows "checking". @param {any} c */
  const shownWord = (c) => (c.grading ? T('st.grading', 'under review') : statusWord(c.status));
  /** The sum of the card check prices (t1633). @param {{ sum: number }} g */
  const costText = (g) => `$${(Number(g.sum) || 0).toFixed(2).replace('.', ',')}`;
  const phaseWord = (/** @type {string} */ s) => (s === 'идёт' ? T('ph.run', 'active') : s === 'готова' ? T('ph.done', 'done') : T('ph.plan', 'planned'));
  /** The phase is done (t513, FORMAT.md): with signs, when all are checked and the check of the whole project does not hold it; with no signs, by the status in the file. @param {any} f */
  const phDone = (f) => (f.criteria && f.criteria.length ? !!f.ready && !unchecked(f) : f.status === 'готова');
  /** All cards are done, but the check of the whole project has not passed, and the person has not accepted the phase without it. A phase with the status "done" in its file is not among phaseChecks: it was accepted. @param {any} f */
  const unchecked = (f) => { const s = last && last.phaseChecks && last.phaseChecks[f.id]; return !!s && s.st !== 'passed' && !s.skipped; };
  /** The phase status for display: "done" only by phDone; if the file says "done" but not all signs are checked, "in progress". The file does not change. @param {any} f */
  const phStatus = (f) => (phDone(f) ? 'готова' : f.status === 'готова' ? 'идёт' : f.status);
  const HEALTH = { 'зелёный': ['g', 'zel', 'green'], 'жёлтый': ['y', 'zhel', 'yellow'], 'красный': ['r', 'kras', 'red'] };
  /** "YYYY-MM-DD[ HH:MM]" from the file (closed) → ms by local time; none or not a time means 0. @param {string} s */
  const stampAt = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || '').trim());
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime() : 0;
  };
  /** The time for a card row: today HH:MM, earlier DD.MM. @param {number} at */
  const when = (at) => {
    if (!at) return '';
    const d = new Date(at);
    const p2 = (/** @type {number} */ n) => String(n).padStart(2, '0');
    return d.toDateString() === new Date().toDateString() ? `${p2(d.getHours())}:${p2(d.getMinutes())}` : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}`;
  };
  /** How long a tab of the "In background" list has been running (t1073): "5 min", "2 h 10 min". @param {number} at */
  const lasted = (at) => {
    if (!at) return '';
    const m = Math.max(0, Math.floor((Date.now() - at) / 60000));
    return m < 60 ? T('bgl.min', '{m} min', { m }) : T('bgl.hour', '{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 });
  };
  /** The state word of an "In background" row: st from the main part is work, wait, done, error, start. @param {string} st */
  const bgWord = (st) => (st === 'work' ? T('bgl.work', 'working') : st === 'wait' ? T('bgl.wait', 'waiting for reply') : st === 'ask' ? T('bgl.wait', 'waiting for reply')
    : st === 'stuck' ? T('bgl.wait', 'waiting for reply') : st === 'done' ? T('bgl.done', 'finished')
    : st === 'askmain' ? T('bgl.askMain', 'waiting for the main session')
    : st === 'doneask' ? T('bgl.doneAsk', 'card done, agent is asking')
    : st === 'error' ? T('bgl.error', 'crashed') : T('bgl.start', 'starting'));
  /** The "In background" section (t1073): a row per hidden tab, buttons by tab number. @param {any[]} rows */
  const bgHtml = (rows, revs = [], grades = []) => {
    /** The card check state (t1633): main.js gradeRows. @param {any} g */
    const gradeWord = (g) => (g.st === 'run' ? T('bgl.gradeRun', 'reviewing')
      : g.st === 'queue' ? T('bgl.gradeQueue', 'waiting for a slot · ahead: {n}', { n: g.ahead || 0 })
        : g.st === 'limit' ? T('bgl.gradeLimit', 'waiting for limit reset · until {t}', { t: when(g.until) })
          : g.st === 'retry' ? T('bgl.gradeRetry', 'retry at {t}', { t: when(g.until) })
            : g.st === 'load' ? T('bgl.gradeLoad', 'waiting for the load flag to be removed')
              : g.st === 'trust' ? T('bgl.gradeTrust', 'waiting until you trust the folder')
              : g.st === 'send' ? T('bgl.gradeSend', 'remarks waiting for the agent tab') : bgWord('start'));
    // The card checker (t1633): claude -p without a tab: a row without buttons, there is nowhere to bring them.
    const gr = grades.map((/** @type {any} */ g) => `<div class="bgr gr" data-grade="${esc(g.card)}">`
      + `<span class="bn"><b>${esc(g.card)}</b> ${esc(g.title || '')} · ${esc(T('bgl.gradeWho', 'reviewer'))} · ${esc(T('bgl.revRound', 'round {n} of {m}', { n: g.round, m: g.rounds }))}</span>`
      + `<span class="bm">${esc(T('bgl.revWho', 'claude {model}, read-only', { model: g.model }))}</span>`
      + `<span class="bs ${g.st === 'run' ? 'work' : 'wait'}">${esc(gradeWord(g))}</span><span class="bt" data-since="${Number(g.since) || 0}">${esc(lasted(Number(g.since) || 0))}</span></div>`).join('');
    /** The effort in the card is written in Russian: shown as a word of the window language, like the card field. @param {any} r */
    const ame = (r) => { const e = r.effort && got(lists.EFFORT, r.effort); return [r.agent, r.model, e ? T(`eff.${e.key}`, RM_EFFORT[e.key] || r.effort) : r.effort].filter(Boolean).join(' '); };
    const head = `<div class="bgl-h" title="${esc(T('bgl.title', 'Agents in hidden tabs of the project. How many — see the “in background: N” button next to “+” above the tabs'))}">${esc(T('bgl.cap', 'In background'))}</div>`;
    // A roadmap or phase check (t1571): claude -p without a tab: a row without buttons, it goes away when the round ends.
    const rv = revs.map((/** @type {any} */ v) => `<div class="bgr rv" data-review="${esc(v.phase || 'roadmap')}">`
      + `<span class="bn">${esc(v.kind === 'phase' ? T('bgl.revPhase', 'Phase review {ph}', { ph: v.phase }) : T('bgl.revRoadmap', 'Roadmap review'))}`
      + ` · ${esc(T('bgl.revRound', 'round {n} of {m}', { n: v.round, m: v.rounds }))} · ${esc(T('bgl.revSince', 'running since {t}', { t: when(Number(v.since) || 0) }))}</span>`
      + `<span class="bm">${esc(T('bgl.revWho', 'claude {model}, read-only', { model: v.model }))}</span>`
      + `<span class="bs ${v.load || v.trust ? 'wait' : 'work'}">${esc(v.load ? T('bgl.gradeLoad', 'waiting for the load flag to be removed') : v.trust ? T('bgl.gradeTrust', 'waiting until you trust the folder') : bgWord('work'))}</span><span class="bt" data-since="${Number(v.since) || 0}">${esc(lasted(Number(v.since) || 0))}</span></div>`).join('');
    if (!rows.length && !rv && !gr) return `<div class="bgl">${head}<div class="bgl-e">${esc(T('bgl.empty', 'nobody in background'))}</div></div>`;
    return `<div class="bgl">${head}${rv}${gr}${rows.map((r) => `<div class="bgr" data-bgsid="${esc(r.sid)}">`
      + `<span class="bn">${r.card ? `<b>${esc(r.card)}</b> ` : ''}${esc(r.title || r.sid)}</span>`
      + `<span class="bm" title="${esc(ame(r))}">${esc(ame(r))}</span>`
      + `<span class="bs ${esc(r.st)}"${r.st === 'stuck' ? ` title="${esc(T('bgl.stuckTitle', 'The agent went quiet, and the card has no open “## Question”: it looks stuck. Check the tab — “Show”'))}" style="--rm-note:${esc(JSON.stringify(` — ${T('bgl.noQuestion', 'no question')}`))}"` : r.st === 'ask' ? ` title="${esc(T('bgl.askTitle', 'The card is waiting for your answer: open the card and answer in the field'))}"` : r.st === 'askmain' ? ` title="${esc(T('bgl.askMainTitle', 'The card asked the main session: it will answer by itself. The question comes to you if there is no main session, it does not answer in {min} min, or it hands the question over to you', { min: mainAsk }))}"` : r.st === 'doneask' ? ` title="${esc(T('bgl.doneAskTitle', 'The card is done, but the agent is asking something in its tab. “Show” — look and answer, “Stop” — close the tab'))}"` : ''}>${esc(bgWord(r.st))}</span><span class="bt" data-since="${Number(r.since) || 0}">${esc(lasted(Number(r.since) || 0))}</span>`
      + `<button type="button" class="btn" data-bg="show">${esc(T('show', 'Show'))}</button>`
      + `<button type="button" class="btn" data-bg="stop" title="${esc(T('bgl.stopTitle', 'Stop the agent and close its tab without asking — like kermach tab close --force'))}">${esc(T('bgl.stop', 'Stop'))}</button></div>`).join('')}</div>`;
  };

  const labels = () => {
    /** @type {HTMLElement} */ (row.lastElementChild).textContent = I18n.t('plugin.roadmap', 'Roadmap');
    row.title = T('sideTitle', 'Project roadmap: phases and cards from the .kermach\\roadmap folder');
    $('.rh .t b').textContent = I18n.t('plugin.roadmap', 'Roadmap');
    $('.rh .t span').textContent = ` · ${host.project.name || ''}`;
    $('.rh .t').title = host.project.path;
    $('.hd span').textContent = T('hideDone', 'hide done');
    findBox.placeholder = T('find.ph', 'Search: number or words');
    findBox.title = T('find.title', 'Cards and entries — by number, title and text. Ctrl+F — here, Esc — clear');
    if (!foundEl.hidden) paintFound();
    $('[data-act="newcard"]').title = T('newcardTip', 'New card — opens a Claude tab: the agent asks what to do, studies the project and proposes a card');
    orchBtn.title = T('orchTip', 'New main session — opens a Claude tab: it reads the log and the board, says where we are and what comes next');
    paintFull();
    if (tab) host.pages.setTab(tab.sid, { title: tabTitle() });
  };
  const tabTitle = () => `${I18n.t('plugin.roadmap', 'Roadmap')} · ${host.project.name || ''}`;
  /** The header button: in the column it is "whole window", in the tab "collapse". A core without host.pages has no button. */
  const paintFull = () => {
    const b = $('[data-act="full"]');
    b.hidden = !host.pages;
    b.innerHTML = ICON(tab ? I_SHRINK : I_FULL);
    b.title = tab ? T('fullBack', 'Collapse back to the right column') : T('full', 'Full window — the board as a tab in the top strip');
  };
  const paintRow = () => {
    const on = open || !!tab;
    row.classList.toggle('on', on); row.style.background = on ? 'var(--hover)' : ''; row.style.color = on ? 'var(--text)' : 'var(--muted)';
  };
  row.onmouseenter = () => { row.style.background = 'var(--hover)'; row.style.color = 'var(--text)'; };
  row.onmouseleave = paintRow;

  /** A card row; pick is a board row where the card can be selected (t688). @param {any} c @param {Map<string, any>} byId @param {boolean} [pick] */
  /** t1522: the icon of a card job on credits; a click opens the job in the "Credits" panel. @param {any} c */
  const crBadge = (c) => {
    const j = last && last.creditJobs ? last.creditJobs[c.id] : null;
    if (!j) return '';
    // The card was already accepted or returned to the queue: the old job icon is not needed.
    if (c.status === 'готово' && j.status === 'прошло' || c.status === 'в очереди' && !['в очереди', 'идёт'].includes(j.status)) return '';
    const money = (/** @type {string} */ v) => `$${(Number(v) || 0).toFixed(2).replace('.', ',')}`;
    const txt = j.status === 'в очереди' ? T('cr.queued', 'credits · queued')
      : j.status === 'идёт' ? T('cr.going', 'credits · running · {cost}', { cost: money(j.cost) })
        : j.status === 'не прошло' ? T('cr.failed', 'credits · failed: {why}', { why: String(j.result || '').slice(0, 80) })
          : j.wait ? T('cr.held', 'credits · waits for you')
            : T('cr.passed', 'credits · passed · {cost}', { cost: money(j.cost) });
    const cls = j.status === 'идёт' ? ' run' : j.status === 'не прошло' ? ' bad' : '';
    return `<span class="crb${cls}" data-crb="${esc(j.id)}" title="${esc(T('cr.badgeTitle', 'Task {id} of the «Credits» plugin — open in the panel', { id: j.id }))}">${esc(txt)}</span>`;
  };
  /**
   * What the person does for the cards these ids name, so that what waits for them goes on: which card and what to do; rest: the others, there is nothing to do for them.
   * @param {string[]} ids @param {Map<string, any>} byId
   */
  const standText = (ids, byId) => {
    const of = (/** @type {string} */ s) => ids.filter((d) => (byId.get(d) || {}).stand === s).join(', ');
    const press = of('press'), ask = of('ask'), trust = of('trust'), list = of('list'), bad = of('bad');
    const text = [press && T('stand.press', 'waits for {ids}: press “Check” in the card', { ids: press }), ask && T('stand.ask', 'waits for {ids}: give your consent in the card', { ids: ask }),
      trust && T('stand.trust', 'waits for {ids}: answer the question about the folder', { ids: trust }),
      list && T('stand.list', 'waits for {ids}: the list of consents cannot be read, the card says what to do', { ids: list }),
      bad && T('stand.bad', 'waits for {ids}: the program never runs such a check command, mend it in the file of the card', { ids: bad })].filter(Boolean).join(' · ');
    return { text, rest: ids.filter((d) => !(byId.get(d) || {}).stand) };
  };
  /** What a card of a wave waits for that may not start in the folder. @param {string} [why] why of the answer (folder-trust.ts) */
  const trustText = (why) => (why === 'offline' ? T('wave.trustOffline', 'waiting: the server of the folder does not answer')
    : why === 'list' ? T('wave.trustList', 'waiting: the list of trusted folders cannot be used')
      : why === 'damaged' ? T('wave.trustDamaged', 'waiting: the answer about the folder cannot be read')
        : T('bgl.gradeTrust', 'waiting until you trust the folder'));
  /** The same in the line of the wave, in the words of the line above the terminals, and what to do. @param {any[]} items */
  const waveTrust = (items) => {
    const held = items.filter((x) => x.st === 'trust');
    if (!held.length) return '';
    const { why } = held[0];
    const ids = held.map((x) => x.id).join(', ');
    const says = why === 'offline' ? I18n.t('trust.barOffline', 'The server of this folder does not answer: agents and git are not started in it')
      : why === 'list' ? I18n.t('trust.barList', 'Kermach cannot read or write the list of trusted folders: agents and git are not started. Check that the disk is not full and restart Kermach')
        : why === 'damaged' ? I18n.t('trust.damaged', 'The earlier answer about this folder cannot be read, so Kermach asks again.')
          : I18n.t('trust.bar', 'This folder is not trusted: agents and git are not started in it');
    const then = why === 'offline' || why === 'list' ? T('wave.trustWait', 'The wave waits: {ids}', { ids })
      : T('wave.trustPress', 'Press “Trust” above the terminals and the wave continues by itself. Waiting: {ids}', { ids });
    return `<div class="wx warn trust">${esc(`${says.replace(/\.$/, '')}. ${then}`)}</div>`;
  };
  /** "waits for t1", and what to do there if it is for the person. @param {string[]} ids @param {Map<string, any>} byId */
  const waitsText = (ids, byId) => { const { text, rest } = standText(ids, byId); return [text, rest.length ? T('waits', 'waits for {ids}', { ids: rest.join(', ') }) : ''].filter(Boolean).join(' · '); };
  const cardRow = (c, byId, pick = false) => {
    const m = c.grading ? RM_GRADING : got(RM_STATUS, c.status) || RM_STATUS['в очереди'];
    let meta = shownWord(c);
    let tone = '';
    /** The row names what the person has to do: the words are long and go on in the next line. */
    let says = '';
    // A draft of a far phase (t1325, the "draft" field set to yes): the "all" and "independent" waves do not take it until "How to check" is filled in on the check.
    if (c.status !== 'готово' && c.draft) meta += ` · ${T('draft', 'draft')}`;
    // The place in a wave (t687): "waits for a slot" before the start; "tab closed, card not done" and "not launched" after.
    const wi = wItems.get(c.id);
    if (wi && wi.st === 'closed' && c.status !== 'готово') { meta += ` · ${T('wave.closed', 'tab closed, card not done')}`; tone = ' warn'; }
    if (wi && wi.st === 'fail') { meta += ` · ${T('wave.fail', 'not started: {why}', { why: wi.why })}`; tone = ' warn'; }
    // Launched by the button while it waited in a wave (t728): the wave "stop" will not close its tab.
    if (wi && wi.manual && wi.st === 'run' && ['в работе', 'ждёт ответа'].includes(c.status)) meta += ` · ${T('wave.manual', 'started manually')}`;
    if (c.status === 'в очереди') {
      const wait = c.depends.filter((/** @type {string} */ d) => { const x = byId.get(d); return !x || !rmFree(x); });
      if (standText(wait.length ? wait : wi && wi.st === 'file' ? [wi.why] : [], byId).text) says = ' says';
      if (wait.length) meta += ` · ${waitsText(wait, byId)}`;
      else if (wi && wi.st === 'file') meta += ` · ${standText([wi.why], byId).text || T('wave.file', 'waits for file: {id}', { id: wi.why })}`;
      else if (wi && wi.st === 'load') meta += ` · ${T('wave.load', 'waiting: load flag')}`;
      else if (wi && wi.st === 'trust' && wi.state === 'run') meta += ` · ${trustText(wi.why)}`;
      else if (wi && wi.st === 'slot') meta += ` · ${T('wave.slot', 'waits for a slot')}`;
    } else {
      if (c.agent) meta += ` · ${c.agent}`;
      // "Done" is closed from the file (t537): the file time after git clone is the same for all, with no closed there is no time.
      // Launched by the button (t515): the launch time from the bag; otherwise no time (t605): the file edit time after git clone is false.
      const t = c.status === 'готово' ? when(stampAt(c.closed)) : when(c.run && c.run.started ? c.run.started : 0);
      if (t) meta += ` · ${t}`;
    }
    // t2019: a question to the main session has a calm color and the words "waits for the main session"; orange is only for a question to the person.
    if (c.status === 'ждёт ответа') tone = c.askMain ? ' info' : ' warn';
    if (c.status === 'ждёт ответа' && c.askMain) meta = meta.replace(shownWord(c), T('bgl.askMain', 'waiting for the main session'));
    // #425: the question the agent itself shows in its tab, in its own words.
    if (c.askScreen) meta += ` · ${c.askScreen}`;
    // t1633: the price of a finished check is the word "estimate": on a subscription no money is charged.
    if (c.gradeCost && !c.grading) meta += ` · ${T('gradeCost', 'review ≈{cost}, estimate', { cost: costText(c.gradeCost) })}`;
    // The mark of the check command (check-form.js has its words).
    const mk = c.chk && w.kermachCheckForm ? w.kermachCheckForm.mark(c.chk) : null;
    if (mk) { meta += ` · ${mk.text}`; if (mk.tone !== 'quiet' && !(c.askMain && c.status === 'ждёт ответа')) tone = ' warn'; }
    // t1215 (d333): the "waits for an answer" or "done" line did not reach the tab that called kermach roadmap run: say so here.
    if (c.untold) { meta += ` · ⚠ ${T('untold', 'no one to tell')}`; tone = ' warn'; }
    const on = pick && sel.ids.has(c.id) ? ' sel' : '';
    return `<div class="card${on}" data-id="${esc(c.id)}"><span class="si ${c.askMain && c.status === 'ждёт ответа' ? 'info' : m.tone}">${esc(m.icon)}</span><span class="num">${esc(c.id)}</span>`
      + `<span class="tt">${esc(c.title || c.id)}</span>${crBadge(c)}<span class="meta${tone || (says && ' warn')}${says}"${c.untold ? ` title="${esc(T('untoldHint', 'The “[Roadmap]” line about this card did not reach the tab it was started from ({why}) and went out as a Windows notification. Open the card and the mark goes away; it also goes away after the next message to that tab', { why: c.untold }))}"` : ''}>${esc(meta)}</span></div>`;
  };

  /** A live composing tab in this window (t568): the number is from the board (the main part bag) or from the compose answer. @returns {any} */
  const composeTab = () => {
    const ids = [last && last.compose && last.compose.sid, comp.sid].filter(Boolean);
    if (!ids.length) return null;
    return host.terminals().find((/** @type {any} */ t) => t.alive && ids.includes(t.sid)) || null;
  };
  /** The "composing…" line on an empty screen while there is no board (screen 02, t583): a click goes to the tab. @param {any} t */
  const composeLine = (t) => `<div class="box inbox composing" data-do="toTab" data-sid="${esc(t.sid)}"><span class="spin"></span><span>${esc(T('composing', 'composing…'))}</span>`
    + `<span class="grow"></span><span class="ctab">${esc(T('composingTab', 'tab “{title}”', { title: t.title || '' }))}</span></div>`;

  /** Passport sections without text: an empty heading or no section in the file at all. @param {any} p */
  const passEmpty = (p) => RM_PASSPORT.filter((s) => { const x = got(p.sections, s.key); return !x || x.empty; }).length;
  /** @param {any} p */
  const passBadge = (p) => {
    const n = passEmpty(p);
    return n ? `<span class="badge warn">${esc(I18n.n('roadmap.passEmpty', n, ['{n} section not filled in', '{n} sections not filled in', '{n} sections not filled in']))}</span>`
      : `<span class="badge">${esc(T('passFull', 'filled in'))}</span>`;
  };
  /** A card in "Inbox": without a phase or with a phase that is not on the board (board.read puts such a one in the inbox too). @param {any} c */
  const inInbox = (c) => !c.phase || (!!last && Array.isArray(last.inbox) && last.inbox.includes(c.id));
  /** Open "Inbox" cards (t516), new on top, as on screen 11. @returns {any[]} */
  const inboxCards = () => {
    if (!last || !Array.isArray(last.cards) || !Array.isArray(last.inbox)) return [];
    const ids = new Set(last.inbox);
    return last.cards.filter((/** @type {any} */ c) => ids.has(c.id) && c.status !== 'готово').reverse();
  };

  /** "Report" is a document tab (the "Markdown" plugin); if it is missing or refused, the default program. @param {string} ph */
  const reportOpen = async (ph) => {
    const r = last && last.reports && last.reports[ph];
    if (!r) return;
    const w = /** @type {any} */ (window);
    const toDoc = typeof w.KermachMarkdownOpen === 'function' ? w.KermachMarkdownOpen : w.KermachMarkdownOff;
    if (typeof toDoc === 'function') {
      const d = await Promise.resolve(toDoc(r.full)).catch(() => null);
      if (d && d.ok) return;
    }
    const o = host.caps ? await host.caps.links.open(r.full).catch((/** @type {any} */ e) => ({ error: String(e && e.message || e) })) : { error: '?' };
    if (o && o.error) { waveNote = { phase: ph, text: T('report.openFail', 'Report did not open: {why}', { why: o.error }) }; host.log(`отчёт ${ph}: не открылся: ${o.error}`); draw(); }
  };
  /** The line under a phase by the result tab state (t1182). @param {string} st */
  const sumWord = (st) => st === 'done' ? T('report.sumDone', 'Summary written — the section is at the end of the report')
    : st === 'lost' ? T('report.sumLost', 'Summary not written: the tab was closed')
      : T('report.sumOpened', 'The agent is writing the summary in a tab: the section will appear at the end of the report');
  /** "Result by agent": an agent tab; an error answer is a line under the phase. @param {HTMLButtonElement} btn */
  const sumClick = (btn) => {
    const ph = btn.dataset.sum || '';
    // t1725: after the load flag warning the second press is the person's consent, the launch goes on.
    const force = sumAsk === ph;
    sumAsk = '';
    btn.disabled = true;
    api('phaseSum', ph, force).then((/** @type {any} */ r) => {
      if (stopped) return;
      if (r && r.load) {
        sumAsk = ph;
        waveNote = { phase: ph, text: T('report.sumLoad', 'The load flag is set (СТОП-НАГРУЗКА.txt in the project folder): the laptop is overloaded, and the summary starts one more claude. Click «Agent summary» again to start it anyway') };
        host.log(`итог ${ph}: стоит флаг нагрузки — показано предупреждение`);
      } else if (!r || r.error) {
        waveNote = { phase: ph, text: T('report.sumFail', 'Summary not started: {why}', { why: (r && r.error) || '?' }) };
        host.log(`итог ${ph}: не запущен: ${(r && r.error) || '?'}`);
      } else {
        // The line "writing / written / not written" is then led by the main part with the sumSt field (t1182); until its board, "writing" here.
        if (waveNote && waveNote.phase === ph) waveNote = null;
        const rp = last && last.reports && last.reports[ph];
        if (rp) rp.sumSt = 'run';
      }
      draw();
    });
  };
  /** Reasons why a wave did not take a card (a code from the main part) → words. @param {any} x */
  const skipWhy = (x) => {
    if (x.why === 'status') return statusWord(x.st || '');
    /** @type {Record<string, string>} */
    const WHY = { human: T('wave.why.human', 'needs a person'), inbox: T('wave.why.inbox', 'in the Inbox'), running: T('wave.why.running', 'already running'),
      wave: T('wave.why.wave', 'already in another wave'), phase: T('wave.why.phase', 'not in this phase'), agent: T('wave.why.agent', 'different agent'),
      draft: T('wave.why.draft', 'draft'), credits: T('grp.credits', 'on credits') };
    // Skips of the continuation of an interrupted wave (t1422).
    Object.assign(WHY, { changed: T('wave.why.changed', 'changed after the stop'), gone: T('wave.why.gone', 'card is not on the board') });
    return got(WHY, x.why) || x.why;
  };
  /** What a wave waits for from the person: which card and what to do there. @param {any} wv */
  const waveStands = (wv) => {
    const list = Array.isArray(wv.stands) ? wv.stands : [];
    const { text } = standText(list.map((/** @type {any} */ x) => x.id), new Map(list.map((/** @type {any} */ x) => [x.id, x])));
    return text ? `<div class="wx warn">${esc(text)}</div>` : '';
  };
  /** The cards the wave goes on without: they came done from elsewhere, and there is nothing to press for them. @param {any} wv */
  const waveAway = (wv) => {
    const of = (/** @type {string} */ why) => (Array.isArray(wv.away) ? wv.away : []).filter((/** @type {any} */ x) => x.why === why).map((/** @type {any} */ x) => x.id).join(', ');
    const done = of('done'), bad = of('bad');
    const text = [done && T('wave.away', '{ids}: finished elsewhere, the wave does not wait', { ids: done }),
      bad && T('wave.awayBad', '{ids}: the program never runs such a check command, the wave does not wait', { ids: bad })].filter(Boolean).join(' · ');
    return text ? `<div class="wx away">${esc(text)}</div>` : '';
  };
  /** A wave row in a phase (t687): a letter and a kind, "running · N of M" / "finished" / "stopped by a person · time", a bar, skips and closed tabs. @param {any} wv */
  const waveLine = (wv) => {
    const mode = got({ free: T('wave.mode.free', 'ready'), all: T('wave.mode.all', 'all'), sel: T('wave.mode.sel', 'selected') }, wv.mode) || wv.mode;
    const st = wv.state === 'run' ? T('wave.run', 'running · {done} of {all}', { done: wv.done, all: wv.all })
      : wv.state === 'stopped' ? T('wave.stopped', 'stopped by a person · {at}', { at: when(wv.ended) })
        : T('wave.done', 'finished · {done} of {all}', { done: wv.done, all: wv.all });
    const sure = !!stopAsk && stopAsk.id === wv.id && stopAsk.until > Date.now();
    const btn = wv.state === 'run'
      ? `<button type="button" data-wave="stop" data-wid="${esc(wv.id)}" class="${sure ? 'sure' : ''}" title="${esc(T('wave.stopTitle', 'Stop the wave: nothing new starts, tabs of the cards the wave opened close. Cards started manually stay.'))}">${esc(sure ? T('wave.stopSure', 'stop for sure?') : `■ ${T('wave.stop', 'stop')}`)}</button>`
      : `<button type="button" data-wave="drop" data-wid="${esc(wv.id)}" title="${esc(T('wave.dropTitle', 'Remove the wave line'))}">${esc(T('wave.drop', 'remove'))}</button>`;
    let html = `<div class="wave ${esc(wv.state)}" data-wid="${esc(wv.id)}"><div class="wl"><b>${esc(T('wave.name', 'Wave {letter}', { letter: wv.letter }))}</b>`
      + `<span class="ws">${esc(`${mode} · ${st}`)}</span><span class="grow"></span>${btn}</div>`;
    if (wv.state === 'run') html += `<div class="bar"><i style="width:${wv.all ? Math.round((wv.done / wv.all) * 100) : 0}%"></i></div>`;
    const skip = (Array.isArray(wv.skipped) ? wv.skipped : []).map((/** @type {any} */ x) => `${x.id} — ${skipWhy(x)}`);
    if (skip.length) html += `<div class="wx">${esc(T('wave.skipped', 'skipped: {list}', { list: skip.join(', ') }))}</div>`;
    const closed = wv.items.filter((/** @type {any} */ x) => x.st === 'closed').map((/** @type {any} */ x) => x.id);
    if (closed.length) html += `<div class="wx warn">${esc(T('wave.closedList', 'tab closed, card not done: {ids}', { ids: closed.join(', ') }))}</div>`;
    // t1682: the wave stands because of the flag: the line names the cause and what to do, not just "running · 0 of N".
    const held = wv.state === 'run' ? wv.items.filter((/** @type {any} */ x) => x.st === 'load').map((/** @type {any} */ x) => x.id) : [];
    if (held.length) html += `<div class="wx warn load">${esc(T('wave.loadLine', 'load flag is set (СТОП-НАГРУЗКА.txt in the project folder): not starting new cards, waiting: {ids}. Remove the file and the wave continues by itself', { ids: held.join(', ') }))}</div>`;
    if (wv.state === 'run') html += waveTrust(wv.items) + waveStands(wv) + waveAway(wv);
    return `${html}</div>`;
  };
  /**
   * A row of an interrupted wave (t1422, B2): the window was closed while the wave ran. It does not continue by itself: the window could have been closed on purpose.
   * Younger than a day: "continue" (a check against the board in main.js) and "remove"; older: "was interrupted" and only "remove" (D9). @param {any} wv
   */
  const cutLine = (wv) => {
    const st = wv.stale ? T('wave.cutOld', 'was interrupted · {at}', { at: when(wv.closedAt) })
      : T('wave.cut', 'interrupted · {done} of {all} done · {at}', { done: wv.done, all: wv.all, at: when(wv.closedAt) });
    const go = wv.stale ? ''
      : `<button type="button" data-wave="resume" data-wid="${esc(wv.id)}" data-ph="${esc(wv.phase)}" title="${esc(T('wave.resumeTitle', 'Resume the wave: cards that are done, cancelled or changed after the stop are skipped; cards already started are not started again'))}">▶ ${esc(T('wave.resume', 'resume'))}</button>`;
    return `<div class="wave cut" data-wid="${esc(wv.id)}"><div class="wl"><b>${esc(T('wave.name', 'Wave {letter}', { letter: wv.letter }))}</b>`
      + `<span class="ws">${esc(st)}</span></div>${wv.stale ? '' : waveStands(wv) + waveAway(wv)}<div class="wb">${go}`
      + `<button type="button" data-wave="drop" data-wid="${esc(wv.id)}" title="${esc(T('wave.dropTitle', 'Remove the wave line'))}">${esc(T('wave.drop', 'remove'))}</button></div></div>`;
  };

  /** One roadmap check error (t1437) in window words; the code is from board.checkBoard. @param {any} x */
  const checkWhy = (x) => {
    const v = { phase: x.phase, id: x.id, dep: x.dep || '', ring: Array.isArray(x.ring) ? [...x.ring, x.ring[0]].join(' → ') : '', n: x.n || 0, all: x.all || 0 };
    /** @type {Record<string, string>} */
    const W = { noReview: T('check.noReview', 'phase {phase}: no review card', v), noCriteria: T('check.noCriteria', 'phase {phase}: no done criteria', v),
      noCheck: T('check.noCheck', '{id}: no “How to check”', v), noFiles: T('check.noFiles', '{id}: no “Files”', v),
      noCheckRun: T('check.noCheckRun', '{id}: no check command (check_run) and no reason why a command cannot check it (check_by)', v),
      reviewCrit: T('check.reviewCrit', '{id} (review): “How to check” lacks {n} of {all} phase criteria', v),
      dependsGone: T('check.dependsGone', '{id}: depends on {dep}, but there is no such card', v), cycle: T('check.cycle', 'dependency cycle: {ring}', v) };
    return got(W, x.code) || String(x.reason || x.code);
  };
  /**
   * The roadmap check row under a phase (t1437): errors as a list. A wave did not start because of them (why: wave): "run anyway" (the person decides) and "remove";
   * a check after the builder (compose) has only "remove". If the cards are fixed, the main part removes the row itself. @param {any} e
   */
  const checkLine = (e) => {
    const list = Array.isArray(e.list) ? e.list : [];
    const head = e.why === 'wave' ? T('check.headWave', 'Wave not started: roadmap check found errors ({n})', { n: list.length })
      : T('check.head', 'Roadmap check found errors ({n})', { n: list.length });
    const go = e.why === 'wave'
      ? `<button type="button" data-wave="force" data-ph="${esc(e.phase)}" title="${esc(T('check.forceTitle', 'Start the wave with these errors — the same one you clicked, without the check'))}">▶ ${esc(T('check.force', 'run anyway'))}</button>` : '';
    return `<div class="wave cut chk" data-chk="${esc(e.phase)}"><div class="wl"><b>${esc(head)}</b></div>`
      + list.map((/** @type {any} */ x) => `<div class="wx warn">${esc(checkWhy(x))}</div>`).join('')
      + `<div class="wb">${go}<button type="button" data-wave="checkDrop" data-ph="${esc(e.phase)}" title="${esc(T('check.dropTitle', 'Hide the check line: the errors stay, the wave will check the phase again'))}">${esc(T('wave.drop', 'remove'))}</button></div></div>`;
  };

  /** t1522: the "Credits: $X · expire DD.MM · in queue N" plate, when there is an accrual or jobs. */
  const paintCrBar = () => {
    const el = $('.crbar');
    const cb = last && !last.error ? last.creditsBar : null;
    const n = cb && cb.nearest;
    el.hidden = !cb || (!n && !cb.queued && !cb.going);
    if (el.hidden) return;
    const parts = [];
    if (n) parts.push(T('cr.bar', 'Credits: {left} · expire {date}', { left: crMoney(n.left), date: crDate(n.expires) }));
    else parts.push(T('cr.barNone', 'Credits: no grants'));
    if (cb.queued) parts.push(T('cr.barQueue', 'queued {n}', { n: cb.queued }));
    if (cb.going) parts.push(T('cr.barGoing', 'running {n}', { n: cb.going }));
    el.textContent = parts.join(' · ');
    el.title = T('cr.barTitle', 'Balance of the nearest grant and queued tasks. Click — the «Credits» panel');
  };
  /** @param {any} v */
  const crMoney = (v) => `$${(Number(v) || 0).toFixed(2).replace('.', ',')}`;
  /** «2026-12-02» → «02.12». @param {string} d */
  const crDate = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(d || '')); return m ? `${m[3]}.${m[2]}` : String(d || ''); };
  /** The "Credits" panel (the "Credits" plugin): the row on the left opens it; id selects a job. @param {string} [id] */
  const openCredits = (id) => {
    const row = /** @type {HTMLElement | null} */ (document.querySelector('#plugin-credits'));
    if (!row) { host.log('кредиты: плагина «Кредиты» нет в окне'); return; }
    row.click();
    if (!id) return;
    let n = 0;
    const pick = () => {
      const r = /** @type {HTMLElement | null} */ (document.querySelector(`#plugin-credits-panel .cr-row[data-id="${id}"]`));
      // The "Credits" panel selects a job by a click on [data-act="select"]; a second click would deselect an already selected one.
      const t = r && /** @type {HTMLElement | null} */ (r.querySelector('[data-act="select"]'));
      if (r && t) { if (!r.classList.contains('sel')) t.click(); r.scrollIntoView({ block: 'nearest' }); return; }
      if (++n < 20) setTimeout(pick, 100);
    };
    setTimeout(pick, 50);
  };
  const untoldHint = (/** @type {string} */ why) => T('untoldHint', 'The “[Roadmap]” line about this card did not reach the tab it was started from ({why}) and went out as a Windows notification. Open the card and the mark goes away; it also goes away after the next message to that tab', { why });
  // ——— The picture of the board: board-view.js, loaded once per window ———
  /** @type {any} */
  let bv = null;
  /** Why board-view.js is not here; empty while it is loading. */
  let bvFail = '';
  /** Two rows of the materials that are only read. */
  const useRows = () => {
    const b = last;
    let html = '';
    // The usefulness of notes (t837): used reviews of cards for all time and two quality counters. No reviews and no repeats means no row.
    // 3 missed repeats or more is a reason to review the selection (the 14.10 memory conclusions, question 3): the row is labeled so.
    const use = useOf(b);
    if (use.given || use.unmerged) {
      html += `<div class="box inbox use${use.missed >= 3 ? ' fix' : ''}" title="${esc(T('use.title', 'Agents\' feedback on the notes they were given — the used field of cards, for all time. Not merged — records marked “similar to dN”: the same cause was written down again. Missed repeat — a card\'s new record is similar to an old one, but the old one was not given to this card. Notes are not counted as missed. Three such cases are a reason to look into how notes are picked'))}">`
        + `<span>${esc(T('use.cap', 'Notes for agents: given {n}, helped {ok}, wrong {bad}', { n: use.given, ok: use.ok, bad: use.bad }))}</span>`
        + `<span class="uq">${esc(T('use.q', 'not merged: {u} (reach agents: {r}), missed repeat: {m}', { u: use.unmerged, r: use.reach, m: use.missed }))}`
        + `${use.missed >= 3 ? esc(T('use.fix', ' — look into picking')) : ''}</span></div>`;
    }
    // "By meaning" queries (t842, the 14.10 decision): an agent called kermach code meaning: the counter is from the journal next to the code map. If there were no queries, no row.
    if (b.asked && b.asked.asked > 0) html += `<div class="box inbox asked" title="${esc(T('asked.title', 'Agents searched the code with kermach code meaning. Search by meaning is not connected yet, so they searched by words. “Not found” means the answer was empty or weak: the query words are not in the code, or the best place matched half of the words or fewer. If “not found” grows, it is time to return to search by meaning. Queries are in {file}', { file: b.asked.file }))}">`
      + `<span>${esc(T('asked.cap', 'Search by meaning: asked {n}, not found {m}', { n: b.asked.asked, m: b.asked.missed }))}</span></div>`;
    return html;
  };
  /** What stands in the way of the whole board: only these two lines of the warnings reach the person. */
  const warnings = () => {
    const b = last;
    let html = '';
    // t1632: the checker is broken and the main session could not be told: this is the only thing a person sees from that data.
    // t2080: a card state write is rejected (main.js put): the person sees it here, not only in main.log.
    if (b.writeRefused) html += `<div class="note warn writerefused">${esc(T('writeRefused', 'The program cannot save the card state since {at}: the state file is over the limit. Until this is fixed, new cards do not start, and marks about runs and checks are not saved. The program retries every {sec} s. What to do: tell the main session — it needs the file {file} and the lines in main.log saying that the card state was not saved.', b.writeRefused))}</div>`;
    if (b.graderDown) html += `<div class="note warn graderdown">${esc(T('graderDown', 'The cards have not been checked since {at}: the checker does not start. The program retries every {min} min. The main session could not be told.', b.graderDown))}</div>`;
    return html;
  };
  /** The fields of the launch settings. */
  const settingsHtml = () => {
    const b = last;
    const opts = Array.from({ length: Number(b.slots.top) || 8 }, (_, i) => i + 1).map((n) => `<option value="${n}"${n === b.slots.max ? ' selected' : ''}>${n}</option>`).join('');
    // "In background" (t1060): card agents are in hidden tabs, a card has "Show", a finished one closes itself, the screen is in .kermach/runs/<card>-<time>.log.
    const rest = `<label class="bgx" title="${esc(T('bg.title', 'The card agent starts in a hidden tab: it is not in the strip, the card gets a “Show” button. When the card is “done”, the tab closes by itself, the screen stays in .kermach/runs/<card>-<time>.log'))}">`
      + `<input type="checkbox" data-do="bg"${bgOn ? ' checked' : ''}><span>${esc(T('bg.cap', 'in background'))}</span></label>`
      // "Main session agent" (t1485): kermach roadmap start and the "New main session" button open the main tab on it.
      + `<label class="bgx" title="${esc(T('mainAgent.title', 'Which agent opens the main session: kermach roadmap start and the “New main session” button. Card messages go to the tab marked “Main” — you can move the mark from the tab menu'))}">`
      + `<span>${esc(T('mainAgent.cap', 'main:'))}</span><select data-do="magent">${(lists.AGENTS || ['claude', 'codex']).map((/** @type {string} */ a) => `<option value="${esc(a)}"${a === mainAg ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>`
      // t2128: the term after which a card question from the main session goes to the person. A saved term outside the list gets its own row.
      + `<label class="bgx" title="${esc(T('mainAsk.title', 'A card\'s question goes to the main session first. If it does not answer within this time, the question comes to you: a notification and Telegram. The main session gets a reminder at half this time'))}">`
      + `<span>${esc(T('mainAsk.cap', 'question to me after:'))}</span><select data-do="mainask">${[...new Set([...mainAskList, mainAsk])].sort((x, y) => x - y).map((n) => `<option value="${n}"${n === mainAsk ? ' selected' : ''}>${esc(T('mainAsk.opt', '{n} min', { n }))}</option>`).join('')}</select></label>`;
    return { bg: bgOn, mainAg, mainAsk, rest, limSelect: `<select data-do="lim">${opts}</select>` };
  };
  /** The numbers of the materials. The inbox counts open cards, like its own screen (t516); notes and lines for the person have no row on a board without them. */
  const materials = () => ({
    inbox: inboxCards().length,
    notes: notesAll().length ? { fresh: notesAll().filter(noteNew).length } : null,
    human: humanAll().length ? { open: humanOpen().length } : null,
    passEmpty: last.passport ? passEmpty(last.passport) : 0,
    decs: last.decisions.filter((/** @type {any} */ d) => d.type !== 'заметка').length,
    wrong: last.decisions.filter(isWrong).length,
  });
  const bvStart = () => {
    bv = w.kermachRoadmapView({ body, esc, got, chevron, lasted, when, crBadge, cardRow, standText, trustText, phDone, phStatus, phaseWord, statusWord, HEALTH, sumWord, cutLine, checkLine, phaseCheck: (/** @type {any} */ f) => (allCheck(f) ? ckAll.row(allCheck(f), f.id) : ''), checkMark: (/** @type {string} */ code) => (w.kermachCheckForm ? w.kermachCheckForm.mark(code) : null), waveLine, bgHtml, materials, useRows, warnings, api,
      healthWord: (/** @type {string[]} */ h) => T(`health.${h[1]}`, h[2]),
      settings: settingsHtml, draw: () => draw(), openInbox: () => openInbox(), newcard: () => newcardRun(), log: (/** @type {string} */ m) => host.log(m), untoldHint,
      note: (/** @type {string} */ phase, /** @type {string} */ text) => { if (text) waveNote = { phase, text }; else if (waveNote && waveNote.phase === phase) waveNote = null; },
      openCard: (/** @type {string} */ id, /** @type {boolean} */ answer) => {
        openCard(id);
        const box = answer ? /** @type {HTMLTextAreaElement | null} */ (cardEl.querySelector('.ansv')) : null;
        if (box) { box.focus(); box.scrollIntoView({ block: 'center' }); }
      },
      st: () => ({ board: last, sel, folds, wItems, hideDone, waveNote, ncNote: nc.note, ncBusy: nc.busy }) });
    style.textContent += w.kermachRoadmapView.css;
    bv.size(panel.clientWidth);
    if (open) draw();
  };
  if (typeof w.kermachRoadmapView === 'function') setTimeout(() => { if (!stopped) bvStart(); }, 0);
  else {
    const tag = document.createElement('script');
    tag.src = RM_VIEW;
    tag.onload = () => { if (!stopped) bvStart(); };
    tag.onerror = () => { bvFail = 'board-view.js'; host.log('доска: board-view.js не загрузился'); if (!stopped && open) draw(); };
    document.head.appendChild(tag);
  }
  // ——— The check command of the open card: check-form.js, loaded the same way ———
  /** @type {any} */
  let ckf = null;
  /** The same form for the command of the passport, and the words for the check of the whole project. @type {any} */
  let ckp = null, ckAll = null;
  /** How the check of the whole project stands for a phase. @param {any} f */
  const allCheck = (f) => (ckAll && last && last.phaseChecks && last.phaseChecks[f.id]) || null;
  const ckStart = () => {
    ckf = w.kermachCheckForm({ esc, api, card: () => (cur && !stopped ? cur.id : ''), box: () => cardEl.querySelector('.chk') });
    style.textContent += w.kermachCheckForm.css;
    ckp = w.kermachCheckForm({ esc, api, whole: true, card: () => (ps && !stopped ? 'passport' : ''), box: () => passEl.querySelector('.chk') });
    ckAll = w.kermachCheckForm.phase({ esc });
    void ckf.refresh();
    void ckp.refresh();
    if (open) draw();
    paintPhase();
  };
  if (typeof w.kermachCheckForm === 'function') setTimeout(() => { if (!stopped) ckStart(); }, 0);
  else {
    const tag = document.createElement('script');
    tag.src = RM_CHECK;
    tag.onload = () => { if (!stopped) ckStart(); };
    tag.onerror = () => host.log('карта: check-form.js не загрузился');
    document.head.appendChild(tag);
  }
  const draw = () => {
    if (stopped) return;
    const b = last;
    paintCrBar();
    // The "composing…" line is only on an empty screen (t583); on a board shown is empty, and a change of the composing tab does not redraw it.
    const ct = b && !b.error && !b.exists ? composeTab() : null;
    comp.shown = ct ? `${ct.sid} ${ct.title}` : '';
    hideBox.checked = hideDone;
    const label = /** @type {HTMLElement} */ ($('.hd'));
    // "New card" (t818) only when the board exists: on an empty project it is "Compose a roadmap".
    const newcard = $('[data-act="newcard"]');
    newcard.hidden = !(b && !b.error && b.exists);
    // Search (t1100) only when the board exists: on an empty project and on a read error there is nothing to search.
    $('.rsearch').hidden = !(b && !b.error && b.exists);
    newcard.setAttribute('aria-disabled', String(nc.busy));
    orchBtn.hidden = !(b && !b.error && b.exists);
    orchBtn.setAttribute('aria-disabled', String(oc.busy));
    if (bv) bv.off();
    if (!b) { body.textContent = ''; return; }
    if (b.error) { body.innerHTML = `<div class="box errs"><div class="e">${esc(T('readFail', 'Board not read: {why}', { why: b.error }))}</div></div>${(b.waves || []).filter((/** @type {any} */ x) => x.state === 'run').map(waveLine).join('')}`; return; }
    if (!b.exists) {
      // Screen 01: an empty project has three buttons (t519, t1603) and two hint lines: the first is how the three paths differ. Its own data-do name: data-act="compose" belonged to the header icon (removed in t823).
      label.hidden = true;
      const n = comp.note;
      const off = comp.busy ? ' disabled' : '';
      const busyText = esc(T('composeBusy', 'Opening the tab…'));
      body.innerHTML = `${ct ? composeLine(ct) : ''}<div class="empty"><div class="ic">${ICON(I_BOARD, 20)}</div><div class="ebtns">`
        + `<button type="button" data-do="compose"${off}>${comp.busy && comp.how === 'compose' ? busyText : esc(T('compose', 'Compose a roadmap'))}</button>`
        + `<button type="button" class="alt" data-do="adopt"${off}>${comp.busy && comp.how === 'adopt' ? busyText : esc(T('adopt', 'Use existing'))}</button>`
        + `<button type="button" class="alt" data-do="pickPlan"${off}>${esc(T('pickPlan', 'Choose file…'))}</button></div>`
        + `<div>${esc(T('emptyHint1', 'Compose — the agent writes a plan from scratch. Use existing — it finds a ready plan in the project itself. Choose file — it takes the plan from the file you point to.'))}<br>`
        + `${esc(T('emptyHint2', 'A Claude tab will open. The passport, phases and cards will appear here, and you can edit them before the start.'))}</div>`
        + `${n ? `<div class="cnote${n.bad ? ' bad' : ''}">${esc(n.text)}</div>` : ''}</div>`;
      return;
    }
    // The board appeared: the line under the button has served: if the empty screen returns (the folder was deleted), there is no old line.
    comp.note = null;
    label.hidden = false;
    wItems = new Map();
    for (const wv of Array.isArray(b.waves) ? b.waves : []) for (const it of wv.items) {
      const was = wItems.get(it.id);
      if (!was || wv.state === 'run' || was.state !== 'run') wItems.set(it.id, { ...it, state: wv.state, letter: wv.letter });
    }
    // The selected card is no longer in its phase (moved, deleted): the selection is cleared from it.
    if (sel.ids.size) {
      const fz = b.phases.find((/** @type {any} */ x) => x.id === sel.phase);
      for (const id of [...sel.ids]) if (!fz || !fz.cards.includes(id)) sel.ids.delete(id);
    }
    // The picture of the board is board-view.js. A board without the groups is a shot of an older version, the fresh one is on its way.
    if (bv && b.view) { bv.size(panel.clientWidth); bv.paint(b); } else body.innerHTML = bvFail ? `<div class="box errs"><div class="e">${esc(T('readFail', 'Board not read: {why}', { why: bvFail }))}</div></div>` : '';
  };

  // ——— A card across the whole panel (t512) ———
  /**
   * The open card. base is the field values from the file that the form stands on (at open, after "Save", after an outside edit of an untouched field).
   * ext is the value in the file that diverged from the person edit: the field is touched and the file was changed outside. While ext is not empty, "Save" does not write.
   * notes are marks above the card: clash and upd (the file changed outside), err (the write was not accepted), gone (no file or it has an error), leave (leave with unsaved changes),
   * run is the "Run" result (t515): bad means the tab did not open, otherwise the effort is skipped. starting means the launch is going, the button is inactive.
   * @type {null | { id: string, file: string, base: Record<string, string>, ext: Record<string, string>,
   *   notes: { clash: string[], upd: string[], err: string, gone: string, leave: null | (() => void), run: { bad: boolean, text: string } | null }, saved: string, busy: boolean, starting: boolean }}
   */
  let cur = null;
  /**
   * Code block lines ```: a copy of fences() from board.js (the window cannot require it), the same rule: a block is closed by ``` no shorter than the opening one, an unclosed one is not a block.
   * It must not diverge from board.js: the probe spikes\t621-save\probe checks both on one set. @param {string[]} lines
   */
  const codeLines = (lines) => {
    const out = lines.map(() => false);
    let open = -1, len = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = /^ {0,3}(`{3,})(?![^`]*`)/.exec(lines[i]);
      if (open < 0) { if (m) { open = i; len = m[1].length; } continue; }
      if (m && m[1].length >= len && !lines[i].slice(lines[i].indexOf(m[1]) + m[1].length).trim()) {
        for (let k = open; k <= i; k++) out[k] = true;
        open = -1;
      }
    }
    return out;
  };
  /** Without empty lines at the edges and trailing spaces, the indent of the first line stays, like edges() in board.js (t616). @param {string} s */
  const edges = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
  /**
   * The value as it will be read after writing (board.sameField, t621): lines of a ``` block with indent and empty ones, the others without edge spaces,
   * empty ones outside a block removed, a dash means empty. "Save" is lit only when the file will change. A lone \r is like \n: the input field itself turns it into \n (t636). @param {unknown} v
   */
  const nv = (v) => {
    const raw = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').split('\n');
    const c = codeLines(raw);
    const s = raw.map((l, i) => (c[i] ? l : l.trim())).filter((l, i) => l || c[i]).join('\n');
    return /^[—–-]?$/.test(s.trim()) ? '' : edges(s);
  };
  /** The field value in a card from board.js. @param {any} c @param {string} k */
  const fileVal = (c, k) => String((RM_TEXT.some((f) => f.key === k) || RM_CLOSE.some((f) => f.key === k) ? c.fields[k] : c[k]) || '');
  const fieldName = (/** @type {string} */ k) => {
    if (k === 'status') return T('f.status', 'status');
    if (k === 'agent' || k === 'model' || k === 'effort') return T(`f.${k}`, k);
    if (k === 'human') return T('f.human', 'human');
    const f = [...RM_TEXT, ...RM_CLOSE].find((x) => x.key === k);
    return f ? T(`f.${k}`, f.en) : k;
  };
  const quote = (/** @type {string[]} */ ks) => ks.map((k) => `«${fieldName(k)}»`).join(', ');
  /** Reasons for board.js refusals by code: pe is a passport section, ce is a card field (t607, t610). Parts of one refuse message (t623); one field is singular, two or more plural (t630). @type {Record<string, Record<string, (f: string, many: boolean) => string>>} */
  const REFUSE = {
    pe: {
      fence: (fields, many) => (many ? T('pe.fenceOpenMany', '``` code blocks are not closed in sections {fields} — close them', { fields })
        : T('pe.fenceOpen', 'a ``` code block is not closed in section {fields} — close it', { fields })),
      heading: (fields, many) => (many ? T('pe.headingMany', 'sections {fields} have lines with # or ## outside a ``` code block — remove them or put them in a code block', { fields })
        : T('pe.heading', 'section {fields} has a line with # or ## outside a ``` code block — remove it or put it in a code block', { fields })),
      hidden: (fields, many) => (many ? T('pe.hiddenMany', 'sections {fields} ended up inside a code block — there is an unpaired ``` above them in passport.md, close the block in the file', { fields })
        : T('pe.hidden', 'section {fields} ended up inside a code block — there is an unpaired ``` above it in passport.md, close the block in the file', { fields })),
      // A section only inside a ``` block in a pair (t622): there is no unpaired ```, the advice is different.
      boxed: (fields, many) => (many ? T('pe.boxedMany', 'sections {fields} in passport.md are only inside a ``` code block — if it is not an example, remove the ``` around them in the file', { fields })
        : T('pe.boxed', 'section {fields} in passport.md is only inside a ``` code block — if it is not an example, remove the ``` around it in the file', { fields })),
    },
    ce: {
      fence: (fields, many) => (many ? T('ce.fenceOpenMany', 'fields {fields} have unclosed ``` code blocks — close them', { fields })
        : T('ce.fenceOpen', 'field {fields} has an unclosed ``` code block — close it', { fields })),
      heading: (fields, many) => (many ? T('ce.headingMany', 'fields {fields} have lines with # or a field label outside a ``` code block — remove them or put them in a code block', { fields })
        : T('ce.heading', 'field {fields} has a line with # or a field label outside a ``` code block — remove it or put it in a code block', { fields })),
      hidden: (fields, many) => (many ? T('ce.hiddenMany', 'fields {fields} ended up inside a code block — there is an unpaired ``` above them in the file, close the block in the file', { fields })
        : T('ce.hidden', 'field {fields} ended up inside a code block — there is an unpaired ``` above it in the file, close the block in the file', { fields })),
      boxed: (fields, many) => (many ? T('ce.boxedMany', 'fields {fields} are only inside a ``` code block in the file — if it is not an example, remove the ``` around them', { fields })
        : T('ce.boxed', 'field {fields} is only inside a ``` code block in the file — if it is not an example, remove the ``` around it', { fields })),
    },
  };
  /**
   * A board.js refusal with code: one message in the program language: all bad fields by kind separated by ";", the tail once (t615, t623); a refusal without code is null.
   * Fields of one kind are listed in quotes with "and" before the last (t630).
   * @param {any} r @param {'pe' | 'ce'} pre @param {(ks: string[]) => string} q
   */
  const refusal = (r, pre, q) => {
    const list = r && r.code ? (Array.isArray(r.problems) ? r.problems : [{ code: r.code, fields: [r.field] }]) : [];
    const names = (/** @type {string[]} */ ks) => (ks.length > 1 ? `${q(ks.slice(0, -1))}${T('and', ' and ')}${q(ks.slice(-1))}` : q(ks));
    const out = list.map((/** @type {any} */ x) => {
      const ks = (x.fields || []).filter(Boolean);
      return Object.hasOwn(REFUSE[pre], x.code) ? REFUSE[pre][x.code](names(ks), ks.length > 1) : '';
    }).filter(Boolean);
    return out.length ? T('refuse', 'Not saved: {list}. Your input is kept — fix it and save again.', { list: out.join('; ') }) : null;
  };
  const inp =(/** @type {string} */ k) => /** @type {any} */ (cardEl.querySelector(`[data-k="${k}"]`));
  const getV = (/** @type {string} */ k) => { const e = inp(k); return k === 'human' ? e.dataset.v || '' : e.value; };
  const dirty = (/** @type {string} */ k) => !!cur && nv(getV(k)) !== nv(cur.base[k]);
  /** The field height by text: no own scroll, the text is fully visible. @param {HTMLTextAreaElement} e */
  const grow = (e) => { e.style.height = 'auto'; if (e.scrollHeight) e.style.height = `${e.scrollHeight + 2}px`; };
  const growAll = () => { for (const e of cardEl.querySelectorAll('textarea')) grow(/** @type {HTMLTextAreaElement} */ (e)); };

  /** A list item label. @param {string} k @param {string} v */
  const optText = (k, v) => {
    if (k === 'status') return got(RM_STATUS, v) ? statusWord(v) : v;
    if (k === 'agent') {
      if (!v) return T('agentNone', 'no agent set');
      const a = readyOf(v);
      if (!a) return T('agentMissing', '{a} — not installed', { a: v });
      return a.prompt ? a.title : T('agentNoPrompt', '{a} — doesn\'t take a task at launch', { a: a.title });
    }
    const a = getV('agent');
    const off = !!a && !tuneOf(a)[k];
    if (k === 'model') return !v ? (off ? T('modelOff', 'model not passed') : T('modelDefault', 'default model')) : off ? T('offValue', '{v} — not passed', { v }) : v;
    if (k === 'effort') {
      const e = got(lists.EFFORT, v);
      const w = e ? T(`eff.${e.key}`, RM_EFFORT[e.key] || v) : v;
      return !v ? (off ? T('effortOff', 'effort not passed') : T('effortDefault', 'default effort')) : off ? T('offValue', '{v} — not passed', { v: w }) : w;
    }
    return v;
  };
  /** List items: own values plus values from the file and the form that are not in the list. @param {string} k @param {string[]} vals */
  const fillOpts = (k, vals) => {
    const e = /** @type {HTMLSelectElement} */ (inp(k));
    const keep = e.value;
    const all = [...vals];
    for (const v of [keep, cur ? cur.base[k] : '', cur ? cur.ext[k] : undefined]) if (v !== undefined && !all.includes(v) && (v || k !== 'status')) all.push(v);
    // An agent without a task at launch: the item is inactive (t576): it cannot be chosen. An agent from the card file and the one chosen now are active, the value is visible as it is.
    const dis = (/** @type {string} */ v) => (k === 'agent' && v && v !== keep && !(cur && cur.base[k] === v) && readyOf(v) && !(/** @type {any} */ (readyOf(v))).prompt ? ' disabled' : '');
    e.innerHTML = all.map((v) => `<option value="${esc(v)}"${dis(v)}>${esc(optText(k, v))}</option>`).join('');
    e.value = keep;
  };
  /** List agents: built-in and all ready from the system, in the core order. */
  const agentList = () => [...new Set([...lists.AGENTS, ...(lists.READY || []).map((a) => a.id)])];
  /** Agent models; if no model is passed to it, only the empty value (t576). @param {string} agent */
  const modelList = (agent) => ['', ...(agent && !tuneOf(agent).model ? [] : got(lists.MODELS, agent) || [])];
  /** Agent efforts; if the agent is not set, all the program knows; if effort is not passed, only the empty one. @param {string} agent */
  const effortList = (agent) => ['', ...(agent && !tuneOf(agent).effort ? [] : got(lists.EFFORTS, agent) || Object.keys(lists.EFFORT))];
  const paintOpts = () => {
    fillOpts('status', Object.keys(RM_STATUS));
    fillOpts('agent', agentList());
    fillOpts('model', modelList(getV('agent')));
    fillOpts('effort', effortList(getV('agent')));
  };
  /** @param {string} k @param {string} v */
  const setV = (k, v) => {
    const e = inp(k);
    if (k === 'human') { e.dataset.v = v; for (const b of e.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === v); return; }
    if (e.tagName === 'SELECT') {
      if (![...e.options].some((/** @type {HTMLOptionElement} */ o) => o.value === v)) e.insertAdjacentHTML('beforeend', `<option value="${esc(v)}">${esc(optText(k, v))}</option>`);
      e.value = v;
      if (k === 'agent') { fillOpts('model', modelList(v)); fillOpts('effort', effortList(v)); }
      return;
    }
    e.value = v;
    grow(e);
  };

  const cardHtml = () => {
    const lab = (/** @type {string} */ k) => `<span class="lb" data-lb="${k}"></span>`;
    const ext = (/** @type {string} */ k) => `<div class="ext" data-ext="${k}" hidden></div>`;
    const text = (/** @type {{ key: string, mono?: boolean, hint?: string }} */ f) => `<div class="f" data-f="${f.key}">${lab(f.key)}<div class="v">`
      + `<textarea data-k="${f.key}" rows="1" spellcheck="false"${f.mono ? ' class="mono"' : ''}${f.hint ? ` data-hint="${f.key}"` : ''}></textarea>${ext(f.key)}</div></div>`;
    return `<div class="ctop"><div class="cbar"><span class="back" data-act="back"></span><span class="crumb"></span><span class="grow"></span><span class="saved"></span>`
      + `<span class="cbtns"><button type="button" class="btn" data-act="prompt"></button><button type="button" class="btn" data-act="show" hidden></button><button type="button" class="btn" data-act="run"></button><button type="button" class="btn" data-act="credits" hidden></button><span class="two"><button type="button" class="btn" data-act="toCredits" hidden></button><button type="button" class="btn pri" data-act="save"></button></span></span></div>`
      + '<div class="crform" hidden></div><div class="crform crheld" hidden></div><div class="crform first" hidden></div><div class="notes"></div></div>'
      + '<div class="box cbox"><div class="chead"><span class="num"></span><span class="ttl"></span></div>'
      + '<div class="pills"><label class="pill st"><span class="si"></span><select data-k="status"></select></label><span class="pill wait" hidden></span>'
      + `<span class="pill dep"></span><span class="pill rdep"></span></div>${ext('status')}`
      + '<div class="ans" hidden><div class="anscap"></div><textarea class="ansv" rows="2" spellcheck="false"></textarea><div class="step"><button type="button" class="btn pri" data-act="answer"></button><span class="ansm"></span></div></div>'
      + RM_TEXT.map(text).join('')
      + `<div class="f" data-f="agent" data-also="model effort">${lab('ame')}<div class="v"><div class="sels"><select data-k="agent"></select><select data-k="model"></select><select data-k="effort"></select></div>`
      + `${ext('agent')}${ext('model')}${ext('effort')}`
      + '<div class="step" data-step="next" hidden></div><div class="step" data-step="pick" hidden><span></span><button type="button" class="btn" data-act="unpick"></button></div></div></div>'
      + `<div class="f" data-f="human">${lab('human')}<div class="v"><div class="seg" data-k="human">`
      + Object.keys(RM_HUMAN).map((v) => `<button type="button" data-v="${esc(v)}"></button>`).join('') + `</div>${ext('human')}</div></div></div>`
      + '<div class="box cbox chk" hidden></div>'
      + `<div class="box cbox"><div class="cap" data-cap="close"></div>${RM_CLOSE.map(text).join('')}</div>`
      + '<div class="box cbox"><div class="cap" data-cap="decs"></div><div class="decs"></div></div>';
  };
  const cardLabels = () => {
    if (!cur) return;
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (cardEl.querySelector(s));
    // The label is where "back" leads (t748): a phase, "Inbox", "Decisions and dead ends" or the board.
    q('[data-act="back"]').textContent = `‹ ${srBack ? T('find.back', 'search') : fzBack || (ibBack ? T('inbox', 'Inbox') : ntBack ? T('nt.title', 'Notes') : dcBack ? T('decs', 'Decisions, dead ends, agreements') : T('back', 'roadmap'))}`;
    q('[data-act="back"]').title = srBack || fzBack || ibBack || ntBack || dcBack ? '' : T('backTitle', 'Back to phases and cards');
    q('[data-act="prompt"]').textContent = T('prompt', 'Show prompt');
    q('[data-act="prompt"]').title = T('promptTitle', 'The text the agent gets: general rules, project passport, work type template, the card and fresh notes. Built from the files, read only');
    q('[data-act="run"]').textContent = T('run', 'Run');
    q('[data-act="credits"]').textContent = T('runCredits', 'Run on credits');
    q('[data-act="toCredits"]').textContent = T('cr.card', 'On credits');
    q('[data-act="show"]').textContent = T('show', 'Show');
    q('[data-act="show"]').title = T('showTitle', 'The card agent runs in the background: show its tab in the top strip');
    q('[data-act="save"]').textContent = T('save', 'Save');
    q('[data-act="save"]').title = T('saveTitle', 'Write the fields you changed to the card file. Other lines of the file stay as they are');
    for (const e of cardEl.querySelectorAll('[data-lb]')) {
      const k = /** @type {HTMLElement} */ (e).dataset.lb || '';
      e.textContent = k === 'ame' ? T('f.ame', 'agent · model · effort') : fieldName(k);
    }
    for (const e of cardEl.querySelectorAll('textarea[data-hint]')) {
      const f = RM_CLOSE.find((x) => x.key === /** @type {HTMLElement} */ (e).dataset.hint);
      if (f) /** @type {HTMLTextAreaElement} */ (e).placeholder = T(`hint.${f.key}`, f.hint || '');
    }
    for (const b of cardEl.querySelectorAll('.seg button')) { const h = /** @type {'no' | 'yes'} */ (/** @type {any} */ (RM_HUMAN)[/** @type {HTMLElement} */ (b).dataset.v || '']); b.textContent = T(`human.${h}`, RM_HUMAN_EN[h]); }
    q('[data-cap="close"]').textContent = T('capClose', 'On closing');
    q('[data-cap="decs"]').textContent = T('capDecs', 'Decisions, dead ends and agreements on this card');
    paintOpts();
  };

  /** The card header, status and dependency marks, decisions: from the last board. @param {any} c */
  const paintCard = (c) => {
    if (!cur) return;
    const b = last && last.cards ? last : { cards: [], phases: [], decisions: [] };
    /** @type {Map<string, any>} */
    const byId = new Map(b.cards.map((/** @type {any} */ x) => [x.id, x]));
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (cardEl.querySelector(s));
    q('.chead .num').textContent = cur.id;
    q('.chead .ttl').textContent = (c && c.title) || cur.id;
    const ph = c && c.phase ? b.phases.find((/** @type {any} */ f) => f.id === c.phase) : null;
    q('.crumb').textContent = `/ ${ph ? `${T('phase', 'Phase {n}', { n: ph.num })} · ${ph.title || ph.id}` : c && c.phase ? c.phase : T('inbox', 'Inbox')}`;
    const st = getV('status');
    // t1633: "done" on a check: the list item and the icon say "checking". The item value is the same: the card file does not change.
    const grading = !!(c && c.grading && st === 'готово');
    const m = grading ? RM_GRADING : got(RM_STATUS, st) || RM_STATUS['в очереди'];
    const si = q('.pill.st .si');
    si.className = `si ${m.tone}`;
    si.textContent = m.icon;
    const doneOpt = /** @type {HTMLOptionElement | null} */ (inp('status').querySelector('option[value="готово"]'));
    if (doneOpt) doneOpt.textContent = grading ? T('st.grading', 'under review') : statusWord('готово');
    const deps = c ? c.depends : [];
    const wait = deps.filter((/** @type {string} */ d) => { const x = byId.get(d); return !x || !rmFree(x); });
    const w = q('.pill.wait');
    w.hidden = !(st === 'в очереди' && wait.length);
    w.textContent = waitsText(wait, byId);
    const link = (/** @type {string} */ id) => { const x = byId.get(id); return `<span class="dw"><span class="lnk" data-open="${esc(id)}">${esc(id)}</span>${x ? ` (${esc(shownWord(x))})` : ` (${esc(T('noCard', 'no such card'))})`}</span>`; };
    // t1375: an answer to a card question "waits for an answer" is the same plugin answer command as kermach roadmap answer: a section in the card and a fingerprint for the checker.
    const ans = q('.ans');
    ans.hidden = !(c && c.status === 'ждёт ответа');
    q('.anscap').textContent = T('ans.cap', 'Answer to the card’s question');
    /** @type {HTMLTextAreaElement} */ (q('.ansv')).placeholder = T('ans.ph', 'Answer text — it is added to the card as the “Human answer” section');
    const ab = /** @type {HTMLButtonElement} */ (q('[data-act="answer"]'));
    ab.textContent = T('ans.btn', 'Answer');
    ab.disabled = !!cur.answering;
    q('.ansm').textContent = cur.ansMsg || '';
    q('.pill.dep').innerHTML = `${esc(T('dependsOn', 'depends on:'))} ${deps.length ? deps.map(link).join(', ') : '—'}`;
    const rev = b.cards.filter((/** @type {any} */ x) => x.depends.includes(cur && cur.id)).map((/** @type {any} */ x) => x.id);
    // The step of the next launch (t832): main.js counts it with the same function as the launch; the window only shows c.next.
    const nx = q('[data-step="next"]');
    const next = c && c.next && !(c.run && !c.run.gone) ? c.next : null;
    // t1633: the check price is there too, when there is no next launch line.
    const gcost = !next && c && c.gradeCost && !c.grading ? T('gradeCostFull', 'Reviewer: total ≈{cost}, replies {n}. On a subscription this is an estimate, not a charge', { cost: costText(c.gradeCost), n: c.gradeCost.n }) : '';
    nx.hidden = !next && !gcost;
    nx.textContent = next ? T('nextRun', 'next run — attempt {n}, {m} {e}', { n: next.tries, m: next.model, e: optText('effort', next.effort) }) : gcost;
    // pick: human (t830): the model was named by a person, a retry does not raise it. Cleared by a button, without editing the file.
    const pk = q('[data-step="pick"]');
    const pick = !!c && String((c.extra && c.extra.pick) || '').trim().toLowerCase() === 'человек';
    pk.hidden = !pick;
    /** @type {HTMLElement} */ (pk.firstElementChild).textContent = T('pickHuman', 'model chosen by hand, no step-up');
    const ub = /** @type {HTMLButtonElement} */ (pk.querySelector('[data-act="unpick"]'));
    ub.textContent = T('unpick', 'Allow step-up');
    ub.title = T('unpickTitle', 'Remove the manual-choice mark (pick) from the card. A repeat run after «needs answer» will again go one step higher');
    ub.disabled = cur.busy;
    q('.pill.rdep').innerHTML = `${esc(T('dependants', 'needed by:'))} ${rev.length ? rev.map(link).join(', ') : '—'}`;
    const decs = (b.decisions || []).filter((/** @type {any} */ d) => d.card === (cur && cur.id));
    const day = (/** @type {string} */ s) => { const x = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return x ? `${x[3]}.${x[2]}` : s || ''; };
    // The line is cut with an ellipsis (t859): marks go right after the number so they are not lost first; the topic, marks and gist in full are in the hint.
    q('.decs').innerHTML = decs.length
      ? decs.map((/** @type {any} */ d) => {
        const dm = [d.id, ...dMarks(d, day), day(d.date), d.agent].filter(Boolean).join(' · ');
        const dmFull = [d.id, ...dMarks(d, day, true), day(d.date), d.agent].filter(Boolean).join(' · ');
        return `<div class="dec" data-dec="${esc(d.id)}" title="${esc([d.title || d.id, dmFull, shownText(d), d.stack && d.stack.length ? `stack: ${d.stack.join(', ')}` : '', d.portable ? `${T('dc.portable', 'Portable conclusion')}:\n${d.portable}` : ''].filter(Boolean).join('\n'))}"><span class="dt ${dLabel(d)[0]}">${esc(dLabel(d)[1])}</span>`
          + `<span class="dx">${esc(d.title || d.id)}</span><span class="dm">${esc(dm)}</span></div>`;
      }).join('')
      : `<div class="none">${esc(T('noDecs', 'none yet'))}</div>`;
  };

  const paintNotes = () => {
    if (!cur) return;
    const n = cur.notes;
    let html = '';
    const acts = (/** @type {[string, string][]} */ list) => `<div class="acts">${list.map(([a, t]) => `<button type="button" class="btn" data-note="${a}">${esc(t)}</button>`).join('')}</div>`;
    if (n.gone) html += `<div class="note bad">${esc(n.gone)}</div>`;
    if (n.err) html += `<div class="note bad" data-n="err">${esc(n.err)}</div>`;
    if (n.run) html += `<div class="note ${n.run.bad ? 'bad' : 'warn'}" data-n="run">${esc(n.run.text)}</div>`;
    if (n.clash.length) {
      html += `<div class="note warn" data-n="clash">! ${esc(T('clash', 'The card file changed outside. You edited {fields}, and the file now has something else — shown under the field.', { fields: quote(n.clash) }))}`
        + `${n.upd.length ? ` ${esc(T('updAlso', 'Untouched fields were updated: {fields}.', { fields: quote(n.upd) }))}` : ''}`
        + acts([['take', T('takeFile', 'Take from file')], ['mine', T('keepMine', 'Keep mine')]]) + '</div>';
    } else if (n.upd.length) {
      html += `<div class="note info" data-n="upd">${esc(T('upd', 'The card file changed outside: updated {fields}.', { fields: quote(n.upd) }))}${acts([['ok', T('gotIt', 'Got it')]])}</div>`;
    }
    if (n.leave) {
      const ks = RM_KEYS.filter(dirty);
      html += `<div class="note warn" data-n="leave">${esc(T('leave', 'Not saved: {fields}.', { fields: quote(ks) }))}`
        + acts([['drop', T('dropLeave', 'Leave without saving')], ['stay', T('stay', 'Stay')]]) + '</div>';
    }
    /** @type {HTMLElement} */ (cardEl.querySelector('.notes')).innerHTML = html;
    for (const k of RM_KEYS) {
      const e = /** @type {HTMLElement} */ (cardEl.querySelector(`[data-ext="${k}"]`));
      const has = k in cur.ext;
      e.hidden = !has;
      e.textContent = has ? T('inFile', 'in file: {v}', { v: optText(k, cur.ext[k]) || '—' }) : '';
    }
    for (const f of cardEl.querySelectorAll('.f')) {
      const el = /** @type {HTMLElement} */ (f);
      const ks = [el.dataset.f || '', ...(el.dataset.also || '').split(' ').filter(Boolean)];
      el.classList.toggle('clash', ks.some((k) => cur && k in cur.ext));
    }
    paintSave();
  };
  const paintSave = () => {
    if (!cur) return;
    const any = RM_KEYS.some(dirty);
    /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="save"]')).disabled = cur.busy || !any;
    /** @type {HTMLElement} */ (cardEl.querySelector('.saved')).textContent = any ? '' : cur.saved;
    paintRun();
  };
  /** Why "Run" is inactive; empty means it can run. The card is from the last board: the status and launch as in the file, not as in the form. */
  const runBlock = () => {
    if (!cur) return '-';
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === (cur && cur.id)) : null;
    if (!c) return T('runNoCard', 'The card is not on the board');
    if (cur.starting) return T('runStarting', 'Opening the tab…');
    if (inInbox(c)) return T('runInbox', 'Inbox cards are not run: move the card to a phase first');
    if (c.status === 'готово') return T('runDone', 'The card is done');
    // The agent from the card file (t576): not installed or disabled, does not take a task at launch: the launch will not open a tab, the reason is visible in advance.
    const ag = c.agent || 'claude';
    const ra = readyOf(ag);
    if (!ra) return T('runNoAgent', 'Agent {a} is not installed or is turned off: Settings → Agents…', { a: ag });
    if (!ra.prompt) return T('runNoPrompt', '{a} doesn\'t take a task at launch: choose another agent', { a: ra.title });
    if (c.run && !c.run.gone) return c.run.hidden ? T('runLiveBg', 'The card is already running in the background: “Show” opens its tab') : T('runLive', 'The card is already running: its tab is in the top strip');
    if (RM_KEYS.some(dirty)) return T('runUnsaved', 'Save first: the agent gets the prompt from the card file');
    return '';
  };
  const paintRun = () => {
    if (!cur) return;
    const b = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="run"]'));
    const why = runBlock();
    // An "Inbox" card is not launched (t516): there is no button at all, not a grey one. If moved into a phase, the button appears.
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === (cur && cur.id)) : null;
    b.hidden = !!c && inInbox(c);
    b.disabled = !!why;
    // A hidden card tab in work (t1060): "Show" instead of looking for it in the strip.
    const sh = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="show"]'));
    if (sh) sh.hidden = !(c && c.run && !c.run.gone && c.run.hidden);
    b.title = why || T('runTitle', 'Open the card\'s agent tab in the project folder. The first message is the card prompt, as in «Show prompt»');
    // "Run on credits" (t1358): only with a saved "API credits" key (credits of the board) and only for Claude: the tab wrapper runs claude.
    const cr = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="credits"]'));
    if (cr) {
      cr.hidden = b.hidden || !(last && last.credits) || (getV('agent') || 'claude') !== 'claude';
      cr.disabled = !!why;
      cr.title = why || T('runCreditsTitle', 'Like «Run», but in a «Claude Agent · credits» tab: API credits pay, model and cap come from «Settings» → «API credits»');
    }
    // t1522: "To credits" is a card "in queue" of the claude agent, when the "Credits" plugin exists.
    const tc = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="toCredits"]'));
    if (tc) {
      const j = c && last.creditJobs ? last.creditJobs[c.id] : null;
      const busy = !!j && ['в очереди', 'идёт'].includes(j.status);
      tc.hidden = b.hidden || !(last && last.creditsBar) || (getV('agent') || 'claude') !== 'claude' || !c || c.status !== 'в очереди';
      tc.disabled = busy;
      tc.title = busy ? T('cr.cardBusy', 'The card is already on credits: task {id}', { id: j.id }) : T('cr.cardTitle', 'Put the card into the «Credits» plugin queue as an «agent» task: claude works on API credits in its own copy of the project, without a tab');
      if (tc.hidden) /** @type {HTMLElement} */ (cardEl.querySelector('.crform')).hidden = true;
    }
    paintHeld(c);
    paintFirst(c);
  };
  /** A card that was not finished here: why it is not checked, and "Check". @param {any} c */
  const paintFirst = (c) => {
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.first'));
    const on = !!(c && last && last.firstSight && last.firstSight[c.id]);
    f.hidden = !on;
    if (!on) { f.dataset.of = ''; return; }
    const title = T('first.title', 'This card waits for a check');
    // The title too: the language may have changed. An error under the button stays until then.
    if (f.dataset.of === `${c.id} ${title}`) return;
    f.dataset.of = `${c.id} ${title}`;
    f.innerHTML = `<b>${esc(title)}</b>`
      + `<div class="tx">${esc(T('first.text', 'It was finished elsewhere, or before this project was first opened on this computer, so Kermach has not started the check by itself. Press “Check” if you want one: the checker is Claude, and it uses your limits.'))}</div>`
      + `<div class="err" hidden></div><div class="row"><button type="button" class="btn pri" data-act="firstGo">${esc(T('first.go', 'Check'))}</button></div>`;
  };
  const firstGo = async () => {
    if (!cur) return;
    const id = cur.id;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.first'));
    const go = /** @type {HTMLButtonElement} */ (f.querySelector('[data-act="firstGo"]'));
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    go.disabled = true;
    const r = await api('firstCheck', id);
    if (!cur || cur.id !== id) return;
    go.disabled = false;
    err.textContent = (r && r.error) || '';
    err.hidden = !(r && r.error);
    if (r && !r.error) f.hidden = true;
  };
  /** A job that says "passed" but does not go on by itself (credWait in main.js): why the card waits, and the button. @param {any} c */
  const paintHeld = (c) => {
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crheld'));
    const j = c && last && last.creditJobs ? last.creditJobs[c.id] : null;
    const w = j ? j.wait : null;
    f.hidden = !w;
    if (!w) { f.dataset.seen = ''; return; }
    const title = T('cr.heldTitle', 'The credits job {id} waits for you', { id: j.id });
    // The title too: the language may have changed.
    if (f.dataset.seen === w.seen && f.dataset.title === title) return;
    // "why job": with the same job only the reason is another one.
    const jobOf = (/** @type {string} */ seen) => seen.split(' ').pop();
    const other = !!f.dataset.seen && jobOf(f.dataset.seen) !== jobOf(w.seen) && f.dataset.job === j.id;
    f.dataset.title = title;
    f.dataset.seen = w.seen;
    f.dataset.job = j.id;
    const row = (/** @type {string} */ name, /** @type {string} */ v) => `<div class="tx">${esc(name)}: ${esc(v || '—')}</div>`;
    f.innerHTML = `<b>${esc(title)}</b>`
      + `<div class="tx">${esc(w.why === 'copy' ? T('cr.heldOther', 'The folder in the job is not a copy of this project made for this job. Kermach does nothing with it: no check, no rework. Press “Back to the queue”: the card can then be started anew. The job and the folder stay as they are.')
        : T('cr.heldText', 'The job says “passed”, but Kermach has no record that it was sent and finished on this computer, or its file has changed since. Look through the job. If it is yours, press “Continue”: the checker will look at the copy of the project, and its remarks will go to a rework paid by your credits.'))}</div>`
      + row(w.why === 'copy' ? T('cr.heldFolder', 'Folder in the job') : T('cr.heldCopy', 'Copy of the project'), w.copy) + row(T('cr.budget', 'Cap, $'), w.budget) + row(T('cr.heldCheck', 'Check command'), w.check)
      + `<div class="err"${other ? '' : ' hidden'}>${other ? esc(T('creditsStale', 'The job {job} has changed while the card was open. Look through it once more', { job: j.id })) : ''}</div><div class="row"><button type="button" class="btn pri" data-act="crHeldGo">${esc(w.why === 'copy' ? T('cr.heldBack', 'Back to the queue') : T('cr.heldGo', 'Continue'))}</button><button type="button" class="btn" data-act="crHeldShow">${esc(T('cr.heldShow', 'Show the job'))}</button></div>`;
  };
  const heldGo = async () => {
    if (!cur) return;
    const id = cur.id;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crheld'));
    const go = /** @type {HTMLButtonElement} */ (f.querySelector('[data-act="crHeldGo"]'));
    go.disabled = true;
    const r = await api('creditsGo', id, f.dataset.job || '', f.dataset.seen || '');
    if (!cur || cur.id !== id) return;
    go.disabled = false;
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    err.textContent = (r && r.error) || '';
    err.hidden = !(r && r.error);
    if (r && !r.error) f.hidden = true;
  };
  /** Model and effort for the "To credits" forms: the value "model|effort". */
  const crEffName = (/** @type {string} */ e) => ({ низкое: T('eff.low', 'low'), среднее: T('eff.mid', 'medium'), высокое: T('eff.high', 'high') })[/** @type {'низкое'} */ (e)] || e;
  const CR_PAIRS = [['sonnet', 'низкое'], ['sonnet', 'среднее'], ['sonnet', 'высокое'], ['opus', 'среднее'], ['opus', 'высокое'], ['haiku', 'низкое']];
  /** @param {string} model @param {string} effort */
  const crOptions = (model, effort) => {
    const name = (/** @type {string} */ m) => m === 'opus' ? 'Opus 5.5' : m === 'haiku' ? 'Haiku 5.5' : 'Sonnet 5.5';
    const has = CR_PAIRS.some(([m, e]) => m === model && e === effort);
    const list = has ? CR_PAIRS : [[model, effort], ...CR_PAIRS];
    return list.map(([m, e]) => `<option value="${esc(`${m}|${e}`)}"${m === model && e === effort ? ' selected' : ''}>${esc(`${name(m)} · ${crEffName(e)}`)}</option>`).join('');
  };
  /** What the form has shown of the check command (credCheck in main.js): the card goes only with that. @type {any} */
  let crShown = null;
  /** @param {any} r */
  const crFormShow = (r) => {
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    const row = f.querySelector('[data-cr="check"]');
    if (!row) return;
    crShown = r;
    row.innerHTML = crCheck(r);
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    err.textContent = '';
    err.hidden = true;
    /** @type {HTMLButtonElement} */ (f.querySelector('[data-act="crGo"]')).disabled = false;
  };
  /**
   * The command that will check the work of the job stands in the form before the card can be sent. While the file of the card cannot be read, the form says so and
   * asks again. A command that is shown stays until the press: a new one is told of then (creditsSend), so nothing goes that has just come under the hand.
   */
  const crFormCheck = async () => {
    if (!cur) return;
    const id = cur.id;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    const row = f.querySelector('[data-cr="check"]');
    const r = await api('creditsCheck', id);
    // Closed, or opened anew: that one asks for itself.
    if (stopped || f.hidden || !row || !row.isConnected) return;
    if (r && !r.error) { crFormShow(r); return; }
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    err.textContent = T('cr.unread', 'The file of card {id} cannot be read right now, so its check command is not shown. Kermach keeps trying.', { id });
    err.hidden = false;
    setTimeout(() => { if (!stopped && !f.hidden && row.isConnected) void crFormCheck(); }, 1000);
  };
  /** The "Put on credits" form in a card: model and effort, a ceiling, the check command. */
  const crFormOpen = () => {
    if (!cur) return;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    if (!f.hidden) { f.hidden = true; return; }
    const big = /opus/i.test(getV('model') || '') || /высок|максим/.test(getV('effort') || '');
    const m = big ? 'opus' : 'sonnet';
    const e = big ? 'среднее' : 'низкое';
    f.innerHTML = `<b>${esc(T('cr.formTitle', 'Put on credits'))}</b>`
      + `<div class="row"><label>${esc(T('cr.model', 'Model and effort'))}<select data-cr="me">${crOptions(m, e)}</select></label>`
      + `<label>${esc(T('cr.budget', 'Cap, $'))}<input type="text" data-cr="budget" value="${big ? '6' : '3'}" spellcheck="false"></label></div>`
      + '<div class="tx" data-cr="check"></div>'
      + `<div class="tx">${esc(T('cr.formText', 'The card goes as an «agent» task: claude works in its own copy of the project, «Accept» in the «Credits» panel carries the edits over. After the work the reviewer checks the card, as now.'))}</div>`
      + `<div class="err" hidden></div><div class="row"><button type="button" class="btn pri" data-act="crGo" disabled>${esc(T('cr.go', 'Add to queue'))}</button><button type="button" class="btn" data-act="crNo">${esc(T('cr.cancel', 'Cancel'))}</button></div>`;
    f.hidden = false;
    crShown = null;
    void crFormCheck();
  };
  const crFormGo = async () => {
    if (!cur || !crShown) return;
    const id = cur.id;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    const [model, effort] = String(/** @type {HTMLSelectElement} */ (f.querySelector('[data-cr="me"]')).value).split('|');
    const budget = String(/** @type {HTMLInputElement} */ (f.querySelector('[data-cr="budget"]')).value).trim();
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    const go = /** @type {HTMLButtonElement} */ (f.querySelector('[data-act="crGo"]'));
    go.disabled = true;
    const r = await api('creditsSend', id, { model, effort, budget, check: crShown.check, checkNever: crShown.checkNever });
    if (!cur || cur.id !== id) return;
    go.disabled = false;
    if (r && r.now) crFormShow(r.now);
    if (r && r.error) { err.textContent = r.error; err.hidden = false; return; }
    f.hidden = true;
    host.log(`${id}: на кредиты — задание ${r.id}`);
  };

  /**
   * New values from the file: an untouched field takes them, a touched one stays as the person typed, and the file value goes into ext.
   * If the file matches the input, the field is no longer touched. @param {any} c
   */
  const sync = (c) => {
    if (!cur) return;
    const n = cur.notes;
    for (const k of RM_KEYS) {
      const fv = fileVal(c, k);
      if (nv(fv) === nv(cur.base[k])) { if (k in cur.ext) delete cur.ext[k]; continue; }
      if (!dirty(k)) {
        cur.base[k] = fv;
        delete cur.ext[k];
        setV(k, fv);
        // The status was written by the program itself from the launch tab (t551): it is not an outside edit, no mark.
        const own = k === 'status' && c.run && c.run.st === fv && c.run.at === c.at;
        if (!own && !n.upd.includes(k)) n.upd.push(k);
      } else if (nv(fv) === nv(getV(k))) {
        cur.base[k] = fv;
        delete cur.ext[k];
      } else cur.ext[k] = fv;
    }
    n.clash = RM_KEYS.filter((k) => k in /** @type {any} */ (cur).ext);
    n.upd = n.upd.filter((k) => !n.clash.includes(k));
  };

  /** The board arrived again: if the card is in place, compare fields; if it vanished, a mark, the input stays. */
  const refreshCard = () => {
    if (!cur || !last || !last.cards) return;
    const c = last.cards.find((/** @type {any} */ x) => x.id === (cur && cur.id));
    if (c) {
      cur.file = c.file;
      cur.notes.gone = '';
      sync(c);
    } else {
      const e = last.errors.find((/** @type {any} */ x) => x.file === (cur && cur.file));
      cur.notes.gone = e ? T('goneBad', 'File {file} has an error: {why}. Your edits are kept; you can save once the file is fixed.', { file: cur.file, why: e.reason })
        : T('goneNone', 'File {file} is no longer in the board folder. Your edits are kept, but there is nowhere to save them.', { file: cur.file });
    }
    paintCard(c);
    paintNotes();
    if (ckf) void ckf.refresh();
  };

  /** @param {string} id */
  const openCard = (id) => {
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null;
    if (!c) return;
    cur = { id, file: c.file, base: {}, ext: {}, notes: { clash: [], upd: [], err: '', gone: '', leave: null, run: null }, saved: '', busy: false, starting: false, answering: false, ansMsg: '' };
    // t1197 (d211): the main part looks at the open card file every round: an edit is visible at once, not through the polling queue of a big board.
    api('focus', id);
    cardEl.innerHTML = cardHtml();
    for (const k of RM_KEYS) cur.base[k] = fileVal(c, k);
    cardLabels();
    setV('agent', cur.base.agent);
    for (const k of RM_KEYS) setV(k, cur.base[k]);
    body.hidden = true;
    cardEl.hidden = false;
    cardEl.scrollTop = 0;
    paintCard(c);
    paintNotes();
    growAll();
    if (ckf) void ckf.refresh();
  };
  /**
   * The card prompt across the whole panel (t514), instead of the form: the number, label and mark of each part, the text as it goes to the agent.
   * The main part assembles it from files: unsaved form edits do not get into it, a mark on top says so.
   */
  const paintPrompt = () => {
    if (!pv) return;
    if (pv.tpl) { paintTemplate(); return; }
    const r = pv.r;
    const unsaved = cur ? RM_KEYS.filter(dirty) : [];
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-pact="back">‹ ${esc(T('promptBack', 'card'))}</span>`
      + `<span class="crumb">/ ${esc(pv.id)} · ${esc(T('promptCrumb', 'prompt, read only'))}</span><span class="grow"></span><span class="saved">${esc(pv.copied)}</span>`
      + `<span class="cbtns">${r && !r.error && r.template ? `<button type="button" class="btn" data-pact="template" title="${esc(T('promptTplTitle', 'The work type template is part three of the prompt. It is shared by all projects'))}">${esc(T('promptTpl', 'Open template'))}</button>` : ''}`
      + `${last && last.passport ? `<button type="button" class="btn" data-pact="passport" title="${esc(T('promptPassTitle', 'Project passport is part 2 of the prompt. Edits there reach the prompt after “Save”'))}">${esc(T('promptPass', 'Open passport'))}</button>` : ''}`
      + `<button type="button" class="btn pri" data-pact="copy"${!r || r.error ? ' disabled' : ''}>${esc(T('copy', 'Copy'))}</button></span></div><div class="notes">`;
    if (!r) html += `<div class="note info">${esc(T('promptLoading', 'Building the prompt…'))}</div>`;
    else if (r.error) html += `<div class="note bad">${esc(T('promptFail', 'Prompt not built: {why}', { why: r.error }))}</div>`;
    else {
      if (unsaved.length) html += `<div class="note warn">${esc(T('promptUnsaved', 'Not saved: {fields}. The prompt is built from the card file, these edits are not in it.', { fields: quote(unsaved) }))}</div>`;
      for (const w of r.warnings || []) html += `<div class="note warn">${esc(w)}</div>`;
      html += `<div class="pinfo">${esc(I18n.n('roadmap.promptChars', r.chars, ['{n} character · built from the files at {t}', '{n} characters · built from the files at {t}', '{n} characters · built from the files at {t}'], { t: pv.at }))}</div>`;
      if (r.templates) html += `<div class="pinfo">${esc(r.templates.own ? T('promptTplOwn', 'Templates — your copy: {file}', { file: r.templates.file }) : T('promptTplBuilt', 'Templates — built into the plugin'))}</div>`;
    }
    html += '</div></div>';
    if (r && !r.error) {
      for (const p of r.parts) {
        const kind = /** @type {any} */ (RM_KIND)[p.v.kind];
        const v = kind ? { ...p.v, kind: T(`kind.${kind}`, kind) } : p.v;
        const key = p.key === 'card' && !p.v.phase ? 'cardInbox' : p.key;
        const note = T(`pnote.${key}`, key === 'cardInbox' ? '{id} · Inbox' : p.note, v);
        html += `<div class="psec" data-part="${esc(p.key)}"><div class="phd"><span class="pn">${p.n}</span><span class="pt">${esc(T(`part.${p.key}`, p.title))}</span>`
          + `<span class="pnote">${esc(note)}</span></div><pre class="box">${esc(p.text)}</pre></div>`;
      }
    }
    promptEl.innerHTML = html;
  };
  /**
   * The work kind template of a card (t604, screen 09) in place of the prompt, read only: the section "## Template: <kind>" as in the file and the file path.
   * It is not edited here: templates are shared by all projects, an edit from one project panel would change the prompt of all; a person puts an own copy (t547).
   */
  const paintTemplate = () => {
    if (!pv) return;
    const t = pv.r && !pv.r.error ? pv.r.template : null;
    // The prompt was reassembled with an error while the template is open (t627): there is no template, go to the prompt, there is the error text, not an empty screen.
    if (!t) { pv.tpl = false; paintPrompt(); return; }
    const kind = t ? /** @type {any} */ (RM_KIND)[t.kind] : '';
    const kt = t ? (kind ? T(`kind.${kind}`, kind) : t.kind) : '';
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-pact="tback">‹ ${esc(T('passBackPrompt', 'prompt'))}</span>`
      + `<span class="crumb">/ ${esc(pv.id)} · ${esc(T('tplCrumb', 'template «{kind}», read only', { kind: kt }))}</span><span class="grow"></span></div><div class="notes">`
      + `<div class="note warn" data-n="shared">${esc(T('tplShared', 'The template is shared by all projects: editing the file changes the prompt of every card of this type in every project.'))}</div>`;
    if (t) {
      html += `<div class="pinfo">${esc(t.own ? T('promptTplOwn', 'Templates — your copy: {file}', { file: t.file }) : T('tplBuilt', 'Templates — built into the plugin: {file}', { file: t.file }))}</div>`;
      if (!t.text) html += `<div class="note warn">${esc(T('tplNone', 'The templates file has no «{head}» section.', { head: '## Шаблон: ' + t.kind }))}</div>`;
    }
    html += '</div></div>';
    // t1237 (d231): the general rules (part 1 of the prompt) as a collapsed block above the template: to compare without going back to the prompt.
    const rp = pv.r && pv.r.parts ? pv.r.parts.find((/** @type {any} */ x) => x.key === 'rules') : null;
    if (rp) html += `<details class="psec" data-part="rules"><summary class="phd"><span class="pn">${rp.n}</span><span class="pt">${esc(T('part.rules', rp.title))}</span>`
      + `<span class="pnote">${esc(T('pnote.rules', rp.note))}</span></summary><pre class="box">${esc(rp.text)}</pre></details>`;
    if (t && t.text) html += `<div class="psec" data-part="template"><div class="phd"><span class="pn">3</span><span class="pt">${esc(T('tplKind', 'Work type template'))}</span>`
      + `<span class="pnote">${esc(kt)}</span></div><pre class="box">${esc(t.text)}</pre></div>`;
    promptEl.innerHTML = html;
  };
  /**
   * Requests of the prompt preview (t2003): a new one does not go until the answer to the previous one came, and for board events no more often than once per PROMPT_GAP.
   * Before, every board event gave a request, and on a big board they went one after another and overlapped.
   * busy means a request is on its way; again means more was asked while it ran: 'now' is opening or a card change, 'soon' is a board event;
   * at is when the last request went; timer is the deferred request from board events.
   * @type {{ busy: boolean, again: '' | 'now' | 'soon', at: number, timer: any }}
   */
  const pq = { busy: false, again: '', at: 0, timer: null };
  const PROMPT_GAP = 2000;
  /** Reassemble the open card prompt at once: on open, on a card change, on reopening the panel. A request in flight: the next one right after the answer. */
  const loadPrompt = async () => {
    if (!pv || stopped) return;
    if (pq.busy) { pq.again = 'now'; return; }
    // The request goes now and will see all edits before it: the one deferred by board events is not needed.
    if (pq.timer) { clearTimeout(pq.timer); pq.timer = null; }
    pq.busy = true;
    pq.again = '';
    pq.at = Date.now();
    const id = pv.id;
    /** @type {any} */
    let r;
    try { r = await api('prompt', id); } finally { pq.busy = false; }
    if (pv && pv.id === id && !stopped) {
      const d = new Date();
      pv.r = r;
      pv.at = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      if (r && r.error) host.log(`промпт ${id} не собран: ${r.error}`);
      paintPrompt();
    }
    const again = pq.again;
    pq.again = '';
    if (again === 'now') loadPrompt();
    else if (again === 'soon') loadPromptSoon();
  };
  /** The board files changed: reassemble no more often than once per PROMPT_GAP; the last event of a batch must give a request, or the preview stays old. */
  const loadPromptSoon = () => {
    if (!pv || stopped) return;
    if (pq.busy) { if (!pq.again) pq.again = 'soon'; return; }
    if (pq.timer) return;
    const wait = pq.at + PROMPT_GAP - Date.now();
    if (wait <= 0) { loadPrompt(); return; }
    pq.timer = setTimeout(() => { pq.timer = null; loadPromptSoon(); }, wait);
  };
  const showPrompt = () => {
    if (!cur) return;
    pv = { id: cur.id, r: null, copied: '', at: '' };
    cardEl.hidden = true;
    promptEl.hidden = false;
    promptEl.scrollTop = 0;
    paintPrompt();
    loadPrompt();
  };
  const closePrompt = () => {
    pv = null;
    if (pq.timer) { clearTimeout(pq.timer); pq.timer = null; }
    promptEl.hidden = true;
    promptEl.textContent = '';
    if (cur) { cardEl.hidden = false; growAll(); }
  };
  promptEl.addEventListener('click', (ev) => {
    const a = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-pact]'));
    if (!a || !pv) return;
    if (a.dataset.pact === 'back') { closePrompt(); return; }
    // The template from the prompt screen (t604): the same panel, "‹ prompt" goes to the prompt of the same card.
    if (a.dataset.pact === 'template' || a.dataset.pact === 'tback') { pv.tpl = a.dataset.pact === 'template'; promptEl.scrollTop = 0; paintPrompt(); return; }
    // The passport from the prompt screen (t579, screen 09): the card and the prompt stay open, "back" from the passport comes here.
    if (a.dataset.pact === 'passport') { if (last && last.passport) { psBack = true; promptEl.hidden = true; openPassport(); } return; }
    if (a.dataset.pact === 'copy' && pv.r && !pv.r.error) {
      host.caps.clipboard.write(pv.r.text);
      pv.copied = T('copied', 'copied');
      paintPrompt();
    }
  });

  // ——— The passport across the whole panel (t569, screen 15): nine sections by FORMAT.md; section editing (t513) ———
  /**
   * The open passport is like a card (t512). base is the section text from the file that the form stands on; ext is the file text that diverged from the person edit.
   * notes are clash and upd (the file changed outside), err (the write was not accepted), gone (no file or it has an error), leave (leave with unsaved changes).
   * @type {null | { base: Record<string, string>, ext: Record<string, string>,
   *   notes: { clash: string[], upd: string[], err: string, gone: string, leave: null | (() => void) }, saved: string, busy: boolean,
   *   lang: { want: string, busy: boolean, note: null | { kind: string, text: string } } }}
   * lang (t1429) is the board language change: want is the language chosen before confirmation, note is the result or refusal.
   */
  let ps = null;
  /** Board languages (t1429). The fallback name is in the language itself, as in the "Program language" list; the interface dictionary may replace it. */
  const BOARD_LANGS = ['ru', 'uk', 'en', 'de'];
  const langName = (/** @type {string} */ c) => (c === 'ru' ? T('pl.ru', 'Русский') : c === 'uk' ? T('pl.uk', 'Українська') : c === 'en' ? T('pl.en', 'English') : c === 'de' ? T('pl.de', 'Deutsch') : c);
  /** The passport is opened from the card prompt screen (t579): "back" leads to the prompt, not to the board. */
  let psBack = false;
  const PASS_KEYS = RM_PASSPORT.map((s) => s.key);
  /**
   * The section text for comparison, checked the same way by main.js: without \r, empty lines at the edges and trailing spaces; empty lines inside and the indent of the first line matter (t621).
   * A lone \r is like \n: the input field itself turns it into \n, and an untouched section would otherwise count as an edit (t600).
   * @param {unknown} v
   */
  const pnv = (v) => edges(String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n'));
  /** The section text in the passport from board.js; if the section is not in the file, empty. @param {any} p @param {string} k */
  const secVal = (p, k) => { const x = got(p && p.sections, k); return x ? String(x.text || '') : ''; };
  const secName = (/** @type {string} */ k) => { const s = RM_PASSPORT.find((x) => x.key === k); return s ? T(`pass.${k}`, s.en) : k; };
  const pquote = (/** @type {string[]} */ ks) => ks.map((k) => `«${secName(k)}»`).join(', ');
  const pin = (/** @type {string} */ k) => /** @type {HTMLTextAreaElement} */ (passEl.querySelector(`textarea[data-s="${k}"]`));
  const pdirty = (/** @type {string} */ k) => !!ps && !!pin(k) && pnv(pin(k).value) !== pnv(ps.base[k]);
  /** The view frame, once at open: input lives in the fields, a redraw touches only labels and marks. */
  const passHtml = () => '<div class="ctop"><div class="cbar"><span class="back" data-sact="back"></span><span class="ttl"></span><span class="pbadge"></span>'
    + `<span class="grow"></span><label class="plang"><span></span><select data-plang>${BOARD_LANGS.map((k) => `<option value="${k}">${esc(langName(k))}</option>`).join('')}</select></label><span class="saved"></span>`
    + '<span class="cbtns"><button type="button" class="btn pri" data-sact="save"></button></span></div><div class="notes"></div></div><div class="box cbox chk" hidden></div>'
    + RM_PASSPORT.map((s, i) => `<div class="box psec" data-sec="${esc(s.key)}"><div class="phd"><span class="pn">${String(i + 1).padStart(2, '0')}</span>`
      + `<span class="pt" data-pt="${esc(s.key)}"></span><span class="pnote warn" hidden></span></div>`
      + `<textarea data-s="${esc(s.key)}" rows="1" spellcheck="false"${s.mono ? ' class="mono"' : ''}></textarea><div class="ext" hidden></div></div>`).join('');
  const paintPassport = () => {
    if (!ps) return;
    const p = last && last.passport;
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (passEl.querySelector(s));
    q('[data-sact="back"]').textContent = `‹ ${psBack ? T('passBackPrompt', 'prompt') : T('passBack', 'roadmap')}`;
    q('.cbar .ttl').textContent = T('passport', 'Project passport');
    q('.pbadge').innerHTML = p ? passBadge(p) : '';
    const any = PASS_KEYS.some(pdirty);
    const sb = /** @type {HTMLButtonElement} */ (q('[data-sact="save"]'));
    sb.textContent = T('save', 'Save');
    sb.title = T('pe.saveTitle', 'Write the sections you changed to passport.md. Other lines of the file stay as they are');
    sb.disabled = ps.busy || !any || !p;
    q('.cbar .saved').textContent = any ? '' : ps.saved;
    // Board language (t1429): a chosen but unconfirmed language stays in the list; otherwise the language from the passport.
    const pl = /** @type {HTMLSelectElement} */ (q('select[data-plang]'));
    q('.plang > span').textContent = T('pl.cap', 'Board language');
    pl.title = T('pl.title', 'In this language the program writes statuses and field labels into the board files. Cards in any of the four languages are always read');
    pl.value = ps.lang.want || (last && last.lang) || 'ru';
    pl.disabled = ps.lang.busy || !p;
    // An empty section is by what is in the field now: if cleared, yellow at once; if filled, no longer.
    for (const s of RM_PASSPORT) {
      const box = q(`[data-sec="${s.key}"]`);
      const e = pin(s.key);
      const empty = !pnv(e.value);
      const has = s.key in ps.ext;
      box.classList.toggle('empty-sec', empty);
      box.classList.toggle('clash', has);
      q(`[data-pt="${s.key}"]`).textContent = secName(s.key);
      const mark = /** @type {HTMLElement} */ (box.querySelector('.pnote'));
      // The section was hidden by an unpaired ``` (t614) or by a paired ``` around it (t622): it is in the file but inside a code block: "not filled" would be false.
      const hid = !!p && Array.isArray(p.hidden) && p.hidden.includes(s.key);
      mark.hidden = !empty && !hid;
      mark.textContent = `● ${!hid ? T('passNotFilled', 'not filled in') : p.hiddenBy === 'pair' ? T('passBoxed', 'only inside a ``` code block in the file — if it is not an example, remove the ``` around it')
        : T('passHidden', 'inside a code block in the file: unpaired ``` above')}`;
      e.placeholder = T('passEmptySec', 'section is empty — the agent will not know about this');
      const x = /** @type {HTMLElement} */ (box.querySelector('.ext'));
      x.hidden = !has;
      x.textContent = has ? T('inFile', 'in file: {v}', { v: ps.ext[s.key] || '—' }) : '';
    }
    const n = ps.notes;
    const acts = (/** @type {[string, string][]} */ list) => `<div class="acts">${list.map(([a, t]) => `<button type="button" class="btn" data-snote="${a}">${esc(t)}</button>`).join('')}</div>`;
    let html = '';
    const L = ps.lang;
    if (L.want) {
      html += `<div class="note warn" data-n="lang">${esc(T('pl.ask', 'Change the board language to «{lang}»? The program will rewrite statuses and field labels in all board files. The previous files go to a backup folder next to the board folder.', { lang: langName(L.want) }))}`
        + acts([['langOk', L.busy ? T('pl.busy', 'Rewriting…') : T('pl.ok', 'Change language')], ['langNo', T('pl.no', 'Keep')]]) + '</div>';
    }
    if (L.note) html += `<div class="note ${L.note.kind}" data-n="langNote">${esc(L.note.text)}${acts([['langGot', T('gotIt', 'Got it')]])}</div>`;
    if (n.gone) html += `<div class="note bad">${esc(n.gone)}</div>`;
    if (n.err) html += `<div class="note bad" data-n="err">${esc(n.err)}</div>`;
    if (n.clash.length) {
      html += `<div class="note warn" data-n="clash">! ${esc(T('pe.clash', 'The passport file changed outside. You edited {fields}, and the file now says something else — it is shown under the section.', { fields: pquote(n.clash) }))}`
        + `${n.upd.length ? ` ${esc(T('pe.updAlso', 'Untouched sections updated: {fields}.', { fields: pquote(n.upd) }))}` : ''}`
        + acts([['take', T('takeFile', 'Take from file')], ['mine', T('keepMine', 'Keep mine')]]) + '</div>';
    } else if (n.upd.length) {
      html += `<div class="note info" data-n="upd">${esc(T('pe.upd', 'The passport file changed outside: updated {fields}.', { fields: pquote(n.upd) }))}${acts([['ok', T('gotIt', 'Got it')]])}</div>`;
    }
    if (n.leave) {
      html += `<div class="note warn" data-n="leave">${esc(T('leave', 'Not saved: {fields}.', { fields: pquote(PASS_KEYS.filter(pdirty)) }))}`
        + acts([['drop', T('dropLeave', 'Leave without saving')], ['stay', T('stay', 'Stay')]]) + '</div>';
    }
    q('.notes').innerHTML = html;
  };
  /** A new passport from the file: an untouched section takes the file text, a touched one stays, the file text goes into ext. Like sync of a card. @param {any} p */
  const psync = (p) => {
    if (!ps) return;
    const n = ps.notes;
    for (const k of PASS_KEYS) {
      const fv = secVal(p, k);
      if (pnv(fv) === pnv(ps.base[k])) { delete ps.ext[k]; continue; }
      const e = pin(k);
      if (!pdirty(k)) {
        ps.base[k] = fv;
        delete ps.ext[k];
        e.value = fv;
        grow(e);
        if (!n.upd.includes(k)) n.upd.push(k);
      } else if (pnv(fv) === pnv(e.value)) {
        ps.base[k] = fv;
        delete ps.ext[k];
      } else ps.ext[k] = fv;
    }
    const ext = ps.ext;
    n.clash = PASS_KEYS.filter((k) => k in ext);
    n.upd = n.upd.filter((k) => !n.clash.includes(k));
  };
  const openPassport = () => {
    if (!last || !last.passport) return;
    ps = { base: {}, ext: {}, notes: { clash: [], upd: [], err: '', gone: '', leave: null }, saved: '', busy: false, lang: { want: '', busy: false, note: null } };
    passEl.innerHTML = passHtml();
    for (const k of PASS_KEYS) { ps.base[k] = secVal(last.passport, k); pin(k).value = ps.base[k]; }
    body.hidden = true;
    passEl.hidden = false;
    passEl.scrollTop = 0;
    paintPassport();
    for (const e of passEl.querySelectorAll('textarea')) grow(/** @type {HTMLTextAreaElement} */ (e));
    if (ckp) void ckp.refresh();
  };
  const closePassport = () => {
    ps = null;
    passEl.hidden = true;
    passEl.textContent = '';
    const back = psBack;
    psBack = false;
    if (back && pv) { promptEl.hidden = false; paintPrompt(); return; }
    body.hidden = false;
    draw();
  };
  /** The board arrived again: compare sections. If the file is missing or has an error: without edits back to the board, with edits a mark, input stays. */
  const refreshPassport = () => {
    if (ckp) void ckp.refresh();
    if (!ps) return;
    const p = last && last.passport;
    if (p) { ps.notes.gone = ''; psync(p); paintPassport(); return; }
    if (!PASS_KEYS.some(pdirty)) { closePassport(); return; }
    const e = last && last.errors ? last.errors.find((/** @type {any} */ x) => x.file === 'passport.md') : null;
    ps.notes.gone = e ? T('pe.goneBad', 'File passport.md has an error: {why}. Your edits are still here; you can save once the file is fixed.', { why: e.reason })
      : T('pe.goneNone', 'File passport.md is no longer in the board folder. Your edits are still here, but there is nowhere to save them.');
    paintPassport();
  };
  /** Leave the passport: if there is unsaved text, ask first with a mark. @param {() => void} then */
  const pleave = (then) => {
    if (!ps || !PASS_KEYS.some(pdirty)) { then(); return; }
    ps.notes.leave = then;
    paintPassport();
    passEl.scrollTop = 0;
  };
  /** "Save": only touched sections go into passport.md; base checks they were not changed outside. */
  const psave = async () => {
    if (!ps || ps.busy) return;
    const ks = PASS_KEYS.filter(pdirty);
    if (!ks.length) return;
    if (Object.keys(ps.ext).length) {
      ps.notes.err = T('pe.saveClash', 'Not saved: first decide what to keep in sections {fields} — from the file or yours.', { fields: pquote(Object.keys(ps.ext)) });
      paintPassport();
      return;
    }
    /** @type {Record<string, string>} */
    const changes = {};
    /** @type {Record<string, string>} */
    const base = {};
    for (const k of ks) { changes[k] = pin(k).value; base[k] = ps.base[k]; }
    ps.busy = true;
    paintPassport();
    const r = await api('update', 'passport', changes, base);
    if (!ps) return;
    ps.busy = false;
    if (r && r.clash && r.item) { psync(r.item); ps.notes.err = ''; paintPassport(); return; }
    if (!r || r.error || !r.item) {
      // A board.js refusal with code is in own words in the program language (t607), all bad sections (t615); the typed text stays in the fields.
      ps.notes.err = refusal(r, 'pe', pquote) || T('saveFail', 'Not saved: {why}. Your input is kept.', { why: (r && r.error) || '?' });
      paintPassport();
      return;
    }
    // What was written is the new base at once, before the board event: otherwise an own write would look like an outside edit.
    for (const k of ks) ps.base[k] = secVal(r.item, k);
    ps.notes.err = '';
    ps.notes.leave = null;
    psync(r.item);
    const d = new Date();
    ps.saved = T('savedAt', 'saved {t}', { t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
    if (last) last.passport = r.item;
    paintPassport();
  };
  passEl.addEventListener('input', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (t.tagName === 'TEXTAREA') grow(/** @type {HTMLTextAreaElement} */ (t));
    if (ps) { ps.saved = ''; if (ps.notes.leave && !PASS_KEYS.some(pdirty)) ps.notes.leave = null; }
    paintPassport();
  });
  passEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!ps) return;
    const a = /** @type {HTMLElement | null} */ (t.closest('[data-sact]'));
    if (a && a.dataset.sact === 'back') { pleave(closePassport); return; }
    if (a && a.dataset.sact === 'save') { psave(); return; }
    const form = /** @type {HTMLElement | null} */ (t.closest('[data-act^="chk"]'));
    if (form && ckp) { void ckp.click(form.dataset.act); return; }
    const note = /** @type {HTMLElement | null} */ (t.closest('[data-snote]'));
    if (!note) return;
    const n = ps.notes;
    const x = note.dataset.snote;
    if (x === 'take') { for (const [k, v] of Object.entries(ps.ext)) { ps.base[k] = v; const e = pin(k); e.value = v; grow(e); } ps.ext = {}; n.clash = []; n.upd = []; n.err = ''; }
    else if (x === 'mine') { for (const [k, v] of Object.entries(ps.ext)) ps.base[k] = v; ps.ext = {}; n.clash = []; n.upd = []; n.err = ''; }
    else if (x === 'ok') n.upd = [];
    else if (x === 'drop') { const then = n.leave; n.leave = null; if (then) then(); return; }
    else if (x === 'stay') n.leave = null;
    else if (x === 'langOk') { plang(); return; }
    else if (x === 'langNo') { if (ps.lang.busy) return; ps.lang.want = ''; }
    else if (x === 'langGot') ps.lang.note = null;
    paintPassport();
  });
  /** An unconfirmed language change does not go into the files: save the section edits first, the change will rewrite passport.md too. */
  const plangDirty = () => {
    if (!ps || !PASS_KEYS.some(pdirty)) return false;
    ps.lang.want = '';
    ps.lang.note = { kind: 'warn', text: T('pl.dirty', 'Save the passport edits first: changing the language rewrites its file too.') };
    return true;
  };
  passEl.addEventListener('change', (ev) => {
    const s = /** @type {HTMLElement} */ (ev.target).closest('select[data-plang]');
    if (!ps || !s || ps.lang.busy) return;
    const v = /** @type {HTMLSelectElement} */ (s).value;
    ps.lang.note = null;
    ps.lang.want = v === ((last && last.lang) || 'ru') ? '' : v;
    if (ps.lang.want) plangDirty();
    paintPassport();
  });
  /** "Change language" (t1429): main.js rewrites the format words in all board files; on refusal no file is touched. */
  const plang = async () => {
    if (!ps || ps.lang.busy || !ps.lang.want) return;
    if (plangDirty()) { paintPassport(); return; }
    ps.lang.busy = true;
    paintPassport();
    const r = await api('setLang', ps.lang.want);
    if (!ps) return;
    ps.lang.busy = false;
    ps.lang.want = '';
    if (!r || r.error) ps.lang.note = { kind: 'bad', text: T('pl.fail', 'Language not changed: {why}', { why: (r && r.error) || '?' }) };
    else {
      if (last) last.lang = r.lang === 'ru' ? '' : r.lang;
      const skip = Array.isArray(r.skipped) && r.skipped.length
        ? ` ${T('pl.skipped', 'Left untouched: {files}.', { files: r.skipped.map((/** @type {any} */ x) => `${x.file} — ${x.reason}`).join('; ') })}` : '';
      ps.lang.note = { kind: skip ? 'warn' : 'info', text: T('pl.done', 'Board language — {lang}. Files rewritten: {n}. The previous files are in {backup}.', { lang: langName(r.lang), n: r.changed.length, backup: r.backup }) + skip };
    }
    paintPassport();
  };

  // ——— A phase across the whole panel (t513, screen 12): goal, readiness signs, health, progress, phase cards ———
  /**
   * The open phase. seen is what is visible in the view, as a string: if it changed not from an own write, a upd mark.
   * A sign is written at once by a click, there is nothing unsaved. clash means the signs were changed outside before the event came: the mark is not written.
   * @type {null | { id: string, file: string, seen: string, notes: { clash: boolean, upd: boolean, err: string, gone: string }, busy: boolean, acc?: { busy: boolean, text: string, err: string } }}
   */
  let fz = null;
  /** A card is opened from the phase view: "back" from the card leads to the phase. */
  let fzBack = '';
  /** @param {any} f */
  const fzSeen = (f) => JSON.stringify([f.title, f.goal, f.status, f.health, f.healthWhy, f.healthBy, f.healthAt, f.criteria]);
  /**
   * "Accept the phase" (t1394): all cards are done but the phase is not: a button and the unchecked signs. A click gives the text of kermach roadmap accept fN for the main session.
   * The program does not set the status "done": a person or the main session sets it after acceptance. @param {any} f @param {any[]} cards @param {any[]} done
   */
  const acceptBox = (f, cards, done) => {
    if (!cards.length || done.length < cards.length) return '';
    const miss = f.criteria.filter((/** @type {any} */ c) => !c.done);
    const a = fz && fz.acc;
    const all = allCheck(f);
    // Accepted without the check a moment ago: the text for the main session is still needed.
    if (phDone(f)) return all && all.skipped && a && (a.text || a.err) ? `<div class="box cbox acc">${accText(f, a)}</div>` : '';
    if (all && all.st !== 'passed') return ckAll.box(all, a ? accText(f, a) : '');
    let h = `<div class="box cbox acc"><div class="cap">${esc(T('fz.accCap', 'All cards are done — the phase can be accepted'))}</div>`;
    h += miss.length ? `<div class="tx">${esc(T('fz.accMiss', 'Criteria not checked:'))}</div>` + miss.map((/** @type {any} */ c) => `<div class="crit"><span class="si muted">·</span><span class="ct">${esc(c.text)}</span></div>`).join('')
      : f.criteria.length ? `<div class="tx">${esc(T('fz.accAll', 'All criteria are checked — only the status “done” is left to set.'))}</div>`
        : `<div class="tx none">${esc(T('fz.accNoCrit', 'No criteria — a person decides what to accept by.'))}</div>`;
    h += `<div class="acts"><button type="button" class="btn" data-zact="accept"${a && a.busy ? ' disabled' : ''} title="${esc(T('fz.accTitle', 'Same as kermach roadmap accept {id}: phase facts and instructions for the main session', { id: f.id }))}">${esc(T('fz.accept', 'Accept phase'))}</button></div>`;
    if (a) h += accText(f, a);
    return h + '</div>';
  };
  /** What came of the click: the text for the main session or an error. @param {any} f @param {any} a */
  const accText = (f, a) => {
    if (a.err) return `<div class="note bad">${esc(a.err)}</div>`;
    return !a.text ? '' : `<div class="tx">${esc(T('fz.accHow', 'Give the main session the command kermach roadmap accept {id} or this text; the status “done” is set after acceptance.', { id: f.id }))}</div><pre class="acctx" style="white-space:pre-wrap;user-select:text;max-height:24em;overflow:auto">${esc(a.text)}</pre>`;
  };
  /** @param {boolean} [without] the person accepts without the check of the whole project */
  const acceptClick = (without = false) => {
    if (!fz || (fz.acc && fz.acc.busy)) return;
    const z = fz, id = fz.id;
    z.acc = { busy: true, text: '', err: '' };
    paintPhase();
    api('accept', id, { without }).then((/** @type {any} */ r) => {
      if (fz !== z) return;
      z.acc = r && typeof r.text === 'string' ? { busy: false, text: r.text, err: '' } : { busy: false, text: '', err: T('fz.accFail', 'Acceptance not assembled: {why}', { why: (r && r.error) || '?' }) };
      if (!r || r.error) host.log(`приёмка ${id}: ${(r && r.error) || '?'}`);
      paintPhase();
    }, (/** @type {any} */ e) => { if (fz !== z) return; z.acc = { busy: false, text: '', err: String((e && e.message) || e) }; paintPhase(); });
  };
  const fzPhase = () => { const id = fz && fz.id; return id && last && last.phases ? last.phases.find((/** @type {any} */ x) => x.id === id) : null; };
  const paintPhase = () => {
    if (!fz) return;
    const f = fzPhase();
    const n = fz.notes;
    const ok = `<div class="acts"><button type="button" class="btn" data-znote="ok">${esc(T('gotIt', 'Got it'))}</button></div>`;
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-zact="back">‹ ${esc(T('back', 'roadmap'))}</span>`;
    if (f) {
      const st = phStatus(f);
      html += `<span class="ttl">${esc(T('phase', 'Phase {n}', { n: f.num }))} · ${esc(f.title || f.id)}</span>`
        + `<span class="pill fst${st === 'готова' ? ' ok' : ''}">${st === 'идёт' ? '▶ ' : st === 'готова' ? '✓ ' : ''}${esc(phaseWord(st))}</span>`;
    }
    html += '</div><div class="notes">';
    if (n.gone) html += `<div class="note bad">${esc(n.gone)}</div>`;
    if (n.err) html += `<div class="note bad" data-n="err">${esc(n.err)}</div>`;
    if (n.clash) html += `<div class="note warn" data-n="clash">! ${esc(T('fz.clash', 'The phase criteria changed outside while you were checking. Shown as in the file; your check was not written — click again.'))}${ok}</div>`;
    else if (n.upd) html += `<div class="note info" data-n="upd">${esc(T('fz.upd', 'The phase file changed outside: shown as in the file.'))}${ok}</div>`;
    html += '</div></div>';
    if (f) {
      /** @type {Map<string, any>} */
      const byId = new Map((last && last.cards ? last.cards : []).map((/** @type {any} */ x) => [x.id, x]));
      const cards = f.cards.map((/** @type {string} */ id) => byId.get(id)).filter(Boolean);
      const done = cards.filter(rmDone);
      const hl = got(HEALTH, f.health);
      const row2 = (/** @type {string} */ lb, /** @type {string} */ v) => `<div class="f"><span class="lb">${esc(lb)}</span><div class="v">${v}</div></div>`;
      const none = (/** @type {string} */ s) => `<div class="tx none">${esc(s)}</div>`;
      const crit = f.criteria.length ? f.criteria.map((/** @type {any} */ c, /** @type {number} */ i) => `<div class="crit${c.done ? ' on' : ''}" data-crit="${i}" role="checkbox" aria-checked="${c.done}"`
        + ` aria-disabled="${fz && fz.busy}" title="${esc(T('fz.critTitle', 'Click to check or uncheck. Written to the phase file right away'))}">`
        + `<span class="si ${c.done ? 'ok' : 'muted'}">${c.done ? '✓' : '·'}</span><span class="ct">${esc(c.text)}</span></div>`).join('')
        : none(T('fz.noCrit', 'no criteria — the phase is done by the status in the file'));
      let health = hl ? `<div class="hl h ${hl[0]}"><span class="dot ${hl[0]}"></span>${esc(T(`health.${hl[1]}`, hl[2]))}</div>` : none(f.health || T('fz.noHealth', 'not set'));
      if (f.healthWhy) health += `<div class="hwhy">${esc(T('fz.why', 'why: {why}', { why: f.healthWhy }))}</div>`;
      const by = [f.healthBy ? T('fz.by', 'set by {by}', { by: f.healthBy }) : '', f.healthAt].filter(Boolean).join(' · ');
      if (by) health += `<div class="hby">${esc(by)}</div>`;
      const pct = cards.length ? Math.round((done.length / cards.length) * 100) : 0;
      html += '<div class="box cbox">'
        + row2(T('fz.goal', 'goal'), f.goal ? `<div class="tx">${esc(f.goal)}</div>` : none(T('fz.noGoal', 'not set')))
        + row2(T('fz.crit', 'readiness criteria'), crit)
        + row2(T('fz.health', 'health'), health)
        + row2(T('fz.progress', 'progress'), `<div class="prog"><div class="bar"><i style="width:${pct}%"></i></div>`
          + `<span>${esc(I18n.n('roadmap.fz.doneOf', cards.length, ['{done} of {n} card done', '{done} of {n} cards done', '{done} of {n} cards done'], { done: done.length }))}</span></div>`)
        + '</div>'
        + acceptBox(f, cards, done)
        + `<div class="box cbox"><div class="cap">${esc(T('fz.cards', 'Cards'))}</div><div class="cards">`
        + (cards.length ? cards.map((/** @type {any} */ c) => cardRow(c, byId)).join('') : `<div class="none">${esc(T('noCards', 'No cards in this phase yet'))}</div>`) + '</div></div>';
    }
    phaseEl.innerHTML = html;
  };
  /** @param {string} id */
  const openPhase = (id) => {
    const f = last && last.phases ? last.phases.find((/** @type {any} */ x) => x.id === id) : null;
    if (!f) return false;
    fz = { id, file: f.file, seen: fzSeen(f), notes: { clash: false, upd: false, err: '', gone: '' }, busy: false };
    body.hidden = true;
    phaseEl.hidden = false;
    phaseEl.scrollTop = 0;
    paintPhase();
    return true;
  };
  const hidePhase = () => { fz = null; phaseEl.hidden = true; phaseEl.textContent = ''; };
  const closePhase = () => { hidePhase(); body.hidden = false; draw(); };
  /** The board arrived again: show the phase as in the file; if it changed not from an own write, a mark. If an own write is going, its answer will compare. */
  const refreshPhase = () => {
    if (!fz) return;
    const f = fzPhase();
    if (f) {
      fz.file = f.file;
      fz.notes.gone = '';
      const s = fzSeen(f);
      if (!fz.busy && s !== fz.seen) { fz.seen = s; if (!fz.notes.clash) fz.notes.upd = true; }
    } else {
      const file = fz.file;
      const e = last && last.errors ? last.errors.find((/** @type {any} */ x) => x.file === file) : null;
      fz.notes.gone = e ? T('fz.goneBad', 'File {file} has an error: {why}', { file, why: e.reason }) : T('fz.goneNone', 'File {file} is no longer in the board folder.', { file });
    }
    paintPhase();
  };
  /** A click on a sign: the whole list goes into the phase file, board.update changes only the line with a different mark; base is the list the person saw. @param {number} i */
  const toggleCrit = async (i) => {
    const f = fzPhase();
    if (!fz || fz.busy || !f || !f.criteria[i]) return;
    const id = fz.id;
    const base = f.criteria;
    const list = base.map((/** @type {any} */ c, /** @type {number} */ j) => (j === i ? { ...c, done: !c.done } : c));
    fz.busy = true;
    fz.notes.err = '';
    fz.notes.clash = false;
    paintPhase();
    const r = await api('update', id, { criteria: list }, { criteria: base });
    if (!fz || fz.id !== id) return;
    fz.busy = false;
    // The answer is the phase after parsing the file; the phase cards are counted by the board, we do not touch them.
    const put = (/** @type {any} */ item) => { if (last && last.phases) last.phases = last.phases.map((/** @type {any} */ x) => (x.id === id ? { ...x, ...item, cards: x.cards } : x)); };
    if (r && r.clash && r.item) { put(r.item); fz.notes.clash = true; fz.notes.upd = false; }
    else if (!r || r.error || !r.item) {
      fz.notes.err = T('fz.saveFail', 'Check not written: {why}', { why: (r && r.error) || '?' });
      host.log(`${id}: признак не записан: ${(r && r.error) || '?'}`);
    } else put(r.item);
    const now = fzPhase();
    if (now) fz.seen = fzSeen(now);
    draw();
    paintPhase();
  };
  phaseEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!fz) return;
    if (t.closest('[data-zact="back"]')) { closePhase(); return; }
    if (t.closest('[data-zact="accept"]')) { acceptClick(); return; }
    if (t.closest('[data-zact="without"]')) { acceptClick(true); return; }
    if (t.closest('[data-zact="check"]')) { fz.acc = undefined; void api('phaseCheck', fz.id); return; }
    if (t.closest('[data-zact="passport"]')) { closePhase(); openPassport(); return; }
    const c =/** @type {HTMLElement | null} */ (t.closest('[data-crit]'));
    if (c) { toggleCrit(Number(c.dataset.crit)); return; }
    if (t.closest('[data-znote="ok"]')) { fz.notes.upd = false; fz.notes.clash = false; paintPhase(); return; }
    const card = /** @type {HTMLElement | null} */ (t.closest('.card[data-id]'));
    if (!card) return;
    fzBack = fz.id;
    hidePhase();
    openCard(card.dataset.id || '');
    if (!cur) { fzBack = ''; body.hidden = false; draw(); }
  });

  // ——— "Inbox" across the whole panel (t516, screen 11): cards without a phase: move into a phase (the number stays) or close ———
  /**
   * The open screen. pick is the phase chosen at a card: the board redraws the screen on every event, the choice must not reset.
   * busy are cards with a write in progress. done are the lines under the list, "→ t33 · … moved to a phase, the number is the same", while the screen is open.
   * err means the write was not accepted; clash means the card was changed outside before the event came: the action is not written. later means a board event came while the phase list is open (t711).
   * @type {null | { pick: Map<string, string>, busy: Set<string>, done: string[], err: string, clash: string, later?: boolean }}
   */
  let ib = null;
  /** A card is opened from "Inbox": "back" from the card leads there, with the same choice of phases and lines under the list. @type {typeof ib} */
  let ibBack = null;
  const phaseName = (/** @type {any} */ f) => `${T('phase', 'Phase {n}', { n: f.num })} · ${f.title || f.id}`;
  /** The default phase in the list: the one in progress; if none, the first not done; if all are done, the first. */
  const defPhase = () => {
    const ps = last && last.phases ? last.phases : [];
    const f = ps.find((/** @type {any} */ x) => phStatus(x) === 'идёт') || ps.find((/** @type {any} */ x) => phStatus(x) !== 'готова') || ps[0];
    return f ? f.id : '';
  };
  /** "2026-10-12 11:20" → "12.10 11:20", as in the line "found by claude in session t15 · 12.10 11:20". @param {string} s */
  const madeAt = (s) => { const x = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d:\d\d))?/.exec(s || ''); return x ? `${x[3]}.${x[2]}${x[4] ? ` ${x[4]}` : ''}` : s || ''; };
  const paintInbox = () => {
    const st = ib;
    if (!st) return;
    const list = inboxCards();
    const ps = last && last.phases ? last.phases : [];
    /** @type {Map<string, any>} */
    const byId = new Map((last && last.cards ? last.cards : []).map((/** @type {any} */ x) => [x.id, x]));
    const ok = `<div class="acts"><button type="button" class="btn" data-inote="ok">${esc(T('gotIt', 'Got it'))}</button></div>`;
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-iact="back">‹ ${esc(T('back', 'roadmap'))}</span><span class="ttl">${esc(T('inbox', 'Inbox'))}</span>`
      + `<span class="crumb">${esc(I18n.n('roadmap.ib.count', list.length, ['{n} card without a phase', '{n} cards without a phase', '{n} cards without a phase']))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    if (st.clash) html += `<div class="note warn" data-n="clash">! ${esc(st.clash)}${ok}</div>`;
    html += '</div></div>';
    if (!list.length) html += `<div class="none">${esc(T('ib.empty', 'No cards without a phase. A card created without a phase will appear here.'))}</div>`;
    const pick = defPhase();
    for (const c of list) {
      const id = esc(c.id);
      const like = got(last.alike, c.id);
      const lc = like ? byId.get(like) : null;
      const busy = st.busy.has(c.id) ? ' disabled' : '';
      const mine = st.pick.get(c.id);
      // The card phase file has an error (t709): its own phase is not in the list, by default nothing is chosen, "move" waits for an explicit choice.
      const lost = got(last.lost, c.id);
      const sel = ps.some((/** @type {any} */ f) => f.id === mine) ? mine : lost ? '' : pick;
      const src = [c.source, madeAt(c.created)].filter(Boolean).join(' · ');
      html += `<div class="box ibox" data-id="${id}"><div class="ih"><span class="num">${id}</span>`
        + `<span class="tt" data-iopen="${id}" title="${esc(T('ib.openTitle', 'Open the card: all fields'))}">${esc(c.title || c.id)}</span>`
        + (like ? `<span class="like" title="${esc(T('ib.likeTitle', 'Similar title at {id}: “{title}”. It may be the same task', { id: like, title: lc ? lc.title : '' }))}">`
          + `${esc(T('ib.like', 'similar to {id}', { id: like }))}</span>` : '')
        + `</div>${src ? `<div class="src">${esc(src)}</div>` : ''}`
        + (lost ? `<div class="lost">${esc(T('ib.lost', 'Phase {phase} can\'t be read: {phase}.md has an error. Fix the file and the card returns to its phase', { phase: lost }))}</div>` : '')
        + '<div class="iacts">'
        + (ps.length ? `<select data-ipick="${id}"${busy}>${lost && !sel ? `<option value="" selected disabled>${esc(T('ib.lostPick', '{phase} — choose a phase', { phase: lost }))}</option>` : ''}${ps.map((/** @type {any} */ f) => `<option value="${esc(f.id)}"${f.id === sel ? ' selected' : ''}>${esc(phaseName(f))}</option>`).join('')}</select>` : '')
        + `<button type="button" class="btn" data-imove="${id}"${ps.length && sel ? busy : ' disabled'} title="${esc(ps.length ? T('ib.moveTitle', 'Write the phase into the card file. The card number does not change')
          : T('ib.noPhase', 'No phases yet: nowhere to move'))}">${esc(T('ib.move', 'move to phase'))}</button>`
        + `<button type="button" class="btn cl" data-iclose="${id}"${busy} title="${esc(T('ib.closeTitle', 'Set the card status to “done”. The file and the number stay'))}">${esc(T('ib.close', 'close'))}</button></div></div>`;
    }
    // Closed from "Inbox" (t685): grey lines under the list, like the done cards of a phase; "hide done" hides them. Counters are only open ones (t516).
    if (last && Array.isArray(last.cards) && Array.isArray(last.inbox)) {
      const ids = new Set(last.inbox);
      // t1633: a card on a check is not hidden by the checkbox.
      const shut = last.cards.filter((/** @type {any} */ c) => ids.has(c.id) && c.status === 'готово' && (!hideDone || c.grading)).reverse();
      if (shut.length) html += `<div class="box idone"><div class="cards">${shut.map((/** @type {any} */ c) => cardRow(c, byId)).join('')}</div></div>`;
    }
    for (const d of st.done) html += `<div class="moved"><b>→</b> ${esc(d)}</div>`;
    inboxEl.innerHTML = html;
  };
  /** @param {typeof ib} [st] the previous screen state, on return from a card */
  const openInbox = (st = null) => {
    ib = st || { pick: new Map(), busy: new Set(), done: [], err: '', clash: '' };
    body.hidden = true;
    inboxEl.hidden = false;
    inboxEl.scrollTop = 0;
    paintInbox();
  };
  const hideInbox = () => { ib = null; inboxEl.hidden = true; inboxEl.textContent = ''; };
  const closeInbox = () => { hideInbox(); body.hidden = false; draw(); };
  /**
   * Move and close: a write through update with a base check, like the card form: if the card was changed outside, we do not write (clash).
   * Then the board again: the card leaves the list, the counter drops. @param {string} id @param {Record<string, string>} changes @param {Record<string, string>} base @param {string} done
   */
  const ibWrite = async (id, changes, base, done) => {
    if (!ib || ib.busy.has(id)) return;
    const st = ib;
    st.busy.add(id);
    st.err = '';
    st.clash = '';
    paintInbox();
    const r = await api('update', id, changes, base);
    st.busy.delete(id);
    if (r && r.clash) st.clash = T('ib.clash', 'Card {id} was changed outside: shown as in the file, the action was not written. Do it again.', { id });
    else if (!r || r.error || !r.item) {
      st.err = T('ib.fail', '{id}: not written: {why}', { id, why: (r && r.error) || '?' });
      host.log(`${id}: во «Входящих» не записано: ${(r && r.error) || '?'}`);
    } else { st.done.push(done); if (r.warn) st.done.push(r.warn); }
    await load();
  };
  const ibMove = (/** @type {string} */ id) => {
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null;
    const ps = last && last.phases ? last.phases : [];
    const sel = ib && ib.pick.get(id);
    // A card of a broken phase (t709) goes only into an explicitly chosen one: the default phase would silently rewrite its phase.
    const f = ps.find((/** @type {any} */ x) => x.id === sel) || (got(last && last.lost, id) ? null : ps.find((/** @type {any} */ x) => x.id === defPhase()));
    if (!c || !f) return;
    // base is the phase from the file as is: a card with a nonexistent phase (f9) has a non-empty one.
    ibWrite(id, { phase: f.id }, { phase: c.phase }, T('ib.moved', '{id} · {title} moved to “{phase}”, same number', { id, title: c.title || id, phase: phaseName(f) }));
  };
  const ibClose = (/** @type {string} */ id) => {
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null;
    if (!c) return;
    // closed is set by the main part (update with status "done").
    ibWrite(id, { status: 'готово' }, { status: c.status }, T('ib.closed', '{id} · {title} closed', { id, title: c.title || id }));
  };
  inboxEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!ib) return;
    if (t.closest('[data-iact="back"]')) { closeInbox(); return; }
    if (t.closest('[data-inote="ok"]')) { ib.clash = ''; paintInbox(); return; }
    const mv = /** @type {HTMLElement | null} */ (t.closest('[data-imove]'));
    if (mv) { ibMove(mv.dataset.imove || ''); return; }
    const cl = /** @type {HTMLElement | null} */ (t.closest('[data-iclose]'));
    if (cl) { ibClose(cl.dataset.iclose || ''); return; }
    // The card is by the title of an open one or by the grey line of a closed one (t685).
    const op = /** @type {HTMLElement | null} */ (t.closest('[data-iopen], .idone .card[data-id]'));
    if (!op) return;
    ibBack = ib;
    hideInbox();
    openCard(op.dataset.iopen || op.dataset.id || '');
    if (!cur) { const st = ibBack; ibBack = null; openInbox(st); }
  });
  inboxEl.addEventListener('change', (ev) => {
    const s = /** @type {HTMLSelectElement} */ (ev.target);
    if (!ib || !s.dataset || !s.dataset.ipick) return;
    ib.pick.set(s.dataset.ipick, s.value);
    const mv = /** @type {HTMLButtonElement | null} */ (inboxEl.querySelector(`[data-imove="${CSS.escape(s.dataset.ipick)}"]`));
    if (mv && s.value && !ib.busy.has(s.dataset.ipick)) mv.disabled = false;
  });
  // The phase list is open (t711): the board with an event does not redraw the screen, or the list would close and reset focus.
  // The deferred is drawn when focus left the list but not in the middle of a click: a new button under the mouse would eat the click.
  let ibDown = false;
  const inboxSoft = () => {
    const a = document.activeElement;
    if (ib && a && a.tagName === 'SELECT' && inboxEl.contains(a)) { ib.later = true; return; }
    paintInbox();
  };
  const ibFlush = () => { if (ib && ib.later && !ibDown) { ib.later = false; paintInbox(); } };
  inboxEl.addEventListener('focusout', () => setTimeout(ibFlush, 0));
  inboxEl.addEventListener('pointerdown', () => { ibDown = true; });
  // The same button release also clears the board delay (t722, drawSoft below).
  const ibUp = () => {
    if (ibDown) setTimeout(() => { ibDown = false; ibFlush(); }, 0);
    if (bodyDown) setTimeout(() => { bodyDown = false; drawFlush(); }, 0);
  };
  document.addEventListener('pointerup', ibUp);
  document.addEventListener('pointercancel', ibUp);

  // ——— "Check by a person" across the whole panel (t1644): parts of the "Not checked by a person" lines of phase files. The source is the phase file, there is no second storage ———
  /** @type {null | { ask: string, why: string, busy: Set<string>, err: string, later: boolean }} */
  let hm = null;
  let hmDown = false;
  /** The typed reason is not erased by a board event: while focus is in the field, the redraw waits, the value lives in hm.why. */
  const paintHuman = () => {
    if (!hm) return;
    const st = hm;
    const list = last && Array.isArray(last.phases) ? last.phases : [];
    const open = humanOpen().length;
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-hact="back">‹ ${esc(T('back', 'roadmap'))}</span><span class="ttl">${esc(T('hm.title', 'For a human to check'))}</span>`
      + `<span class="crumb">${esc(T('hm.open', 'open: {n}', { n: open }))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    html += '</div></div>';
    if (!open) html += `<div class="none">${esc(T('hm.empty', 'Nothing open. A “Not checked by a human” line from a phase file will appear here.'))}</div>`;
    for (const f of list) {
      const rows = (f.human || []).filter((/** @type {any} */ h) => !hideDone || h.state === 'open');
      if (!rows.length) continue;
      html += `<div class="hmph">${esc(phaseName(f))}</div>`;
      for (const h of rows) {
        const id = esc(h.id);
        if (h.state !== 'open') {
          const mark = h.state === 'skip' ? T('hm.skipAt', 'not needed {date}: {why}', { date: h.date, why: h.why }) : T('hm.doneAt', 'checked {date}', { date: h.date });
          html += `<div class="box ibox" data-hid="${id}"><div class="ih"><span class="num">${id}</span><span class="hmtx hmshut">${esc(h.text)}</span></div><div class="hmmark">${esc(mark)}</div></div>`;
          continue;
        }
        const busy = st.busy.has(h.id) ? ' disabled' : '';
        html += `<div class="box ibox" data-hid="${id}"><div class="ih"><span class="num">${id}</span><span class="hmtx">${esc(h.text)}</span></div><div class="iacts">`
          + (st.ask === h.id
            ? `<input type="text" data-hwhy="${id}" spellcheck="false" placeholder="${esc(T('hm.why', 'Why it is not needed'))}"><button type="button" class="btn" data-hsave="${id}"${busy}>${esc(T('hm.save', 'save'))}</button>`
              + `<button type="button" class="btn cl" data-hact="cancel">${esc(T('hm.cancel', 'cancel'))}</button>`
            : `<button type="button" class="btn" data-hdone="${id}"${busy} title="${esc(T('hm.doneTitle', 'Add a dated mark to the line in the phase file. The line stays'))}">${esc(T('hm.done', 'checked'))}</button>`
              + `<button type="button" class="btn cl" data-hskip="${id}"${busy} title="${esc(T('hm.skipTitle', 'Add a mark with the date and reason to the line in the phase file. The line stays'))}">${esc(T('hm.skip', 'not needed'))}</button>`)
          + '</div></div>';
      }
    }
    humanEl.innerHTML = html;
    const box = /** @type {HTMLInputElement | null} */ (humanEl.querySelector('[data-hwhy]'));
    if (box) box.value = st.why;
  };
  const openHuman = () => {
    hm = { ask: '', why: '', busy: new Set(), err: '', later: false };
    body.hidden = true;
    humanEl.hidden = false;
    humanEl.scrollTop = 0;
    paintHuman();
  };
  const closeHuman = () => { hm = null; humanEl.hidden = true; humanEl.textContent = ''; body.hidden = false; draw(); };
  const humanSoft = () => {
    const a = document.activeElement;
    if (hm && a && a.tagName === 'INPUT' && /** @type {HTMLInputElement} */ (a).type === 'text' && humanEl.contains(a)) { hm.later = true; return; }
    paintHuman();
  };
  const hmFlush = () => {
    if (!hm || !hm.later || hmDown) return;
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && humanEl.contains(a)) return;
    hm.later = false;
    paintHuman();
  };
  /** The part text goes with a mark: if the file changed and another part is under the number, the main part will refuse. @param {string} id @param {'done' | 'skip'} action @param {string} why */
  const humanWrite = async (id, action, why) => {
    const st = hm;
    const h = humanAll().find((/** @type {any} */ x) => x.id === id);
    if (!st || !h || st.busy.has(id)) return;
    st.busy.add(id);
    st.err = '';
    paintHuman();
    const r = await api('humanMark', id, action, why, h.text);
    st.busy.delete(id);
    if (!r || r.error) {
      st.err = T('hm.fail', '{id}: not saved: {why}', { id, why: (r && r.error) || '?' });
      host.log(`${id}: в «Проверить человеку» не записано: ${(r && r.error) || '?'}`);
    } else { st.ask = ''; st.why = ''; }
    st.later = false;
    await load();
  };
  const humanSave = (/** @type {string} */ id) => {
    if (!hm) return;
    if (!hm.why.trim()) { const b = /** @type {HTMLInputElement | null} */ (humanEl.querySelector('[data-hwhy]')); if (b) b.focus(); return; }
    humanWrite(id, 'skip', hm.why);
  };
  humanEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!hm) return;
    if (t.closest('[data-hact="back"]')) { closeHuman(); return; }
    if (t.closest('[data-hact="cancel"]')) { hm.ask = ''; hm.why = ''; paintHuman(); return; }
    const d = /** @type {HTMLElement | null} */ (t.closest('[data-hdone]'));
    if (d) { humanWrite(d.dataset.hdone || '', 'done', ''); return; }
    const k = /** @type {HTMLElement | null} */ (t.closest('[data-hskip]'));
    if (k) {
      hm.ask = k.dataset.hskip || '';
      hm.why = '';
      paintHuman();
      const b = /** @type {HTMLInputElement | null} */ (humanEl.querySelector('[data-hwhy]'));
      if (b) b.focus();
      return;
    }
    const sv = /** @type {HTMLElement | null} */ (t.closest('[data-hsave]'));
    if (sv) humanSave(sv.dataset.hsave || '');
  });
  humanEl.addEventListener('input', (ev) => { if (hm && /** @type {HTMLElement} */ (ev.target).dataset.hwhy) hm.why = /** @type {HTMLInputElement} */ (ev.target).value; });
  humanEl.addEventListener('keydown', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!hm || !t.dataset.hwhy) return;
    if (ev.key === 'Enter') { ev.preventDefault(); humanSave(t.dataset.hwhy); }
    if (ev.key === 'Escape') { ev.stopPropagation(); hm.ask = ''; hm.why = ''; paintHuman(); }
  });
  humanEl.addEventListener('focusout', () => setTimeout(hmFlush, 0));
  humanEl.addEventListener('pointerdown', () => { hmDown = true; });
  const hmUp = () => { if (hmDown) setTimeout(() => { hmDown = false; hmFlush(); }, 0); };
  document.addEventListener('pointerup', hmUp);
  document.addEventListener('pointercancel', hmUp);

  // ——— "Notes" across the whole panel (t1628): new on top, taken and dropped by a filter. "To card" creates a card in "Inbox" and writes its number into the note ———
  /**
   * The open screen. type is the filter: new, taken, dropped, all. sel are the notes marked for one card. ask is the note for which we ask the reason, why is its text.
   * open are notes with expanded text. made are the lines "→ d1: card t2 in Inbox" while the screen is open. later means a board event came while focus is in the reason field.
   * @type {null | { type: string, sel: Set<string>, ask: string, why: string, open: Set<string>, busy: boolean, err: string, made: string[], later: boolean }}
   */
  let nt = null;
  /** A card is opened from "Notes": "back" from the card leads there, with the same filter. @type {typeof nt} */
  let ntBack = null;
  let ntDown = false;
  const NT_TYPES = [['new', 'nt.new', 'new'], ['taken', 'nt.taken', 'taken'], ['dropped', 'nt.dropped', 'dropped'], ['all', 'nt.all', 'all']];
  /** The note text without an empty "Error text: —" and without the reason line: the reason is shown separately. @param {any} d */
  const noteText = (d) => shownText(d).split('\n').filter((l) => !/^Снята \(\d{4}-\d\d-\d\d\):/.test(l)).join('\n').trim();
  const paintNoteList = () => {
    if (!nt) return;
    const st = nt;
    const all = notesAll();
    const fresh = all.filter(noteNew);
    const list = st.type === 'new' ? fresh : st.type === 'taken' ? all.filter((d) => !d.cancelled && d.taken) : st.type === 'dropped' ? all.filter((d) => d.cancelled) : all;
    // The note left the new ones (another tab, an agent): the mark is removed from it, otherwise a card would be created from it too.
    for (const id of [...st.sel]) if (!fresh.some((d) => d.id === id)) st.sel.delete(id);
    const off = st.busy ? ' disabled' : '';
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-nact="back">‹ ${esc(T('back', 'roadmap'))}</span><span class="ttl">${esc(T('nt.title', 'Notes'))}</span>`
      + `<span class="crumb">${esc(T('nt.count', 'new: {n}, total: {all}', { n: fresh.length, all: all.length }))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    html += '</div></div>';
    html += `<div class="nth"><div class="seg">${NT_TYPES.map(([v, k, en]) => `<button type="button" data-ntype="${esc(v)}" class="${v === st.type ? 'on' : ''}">${esc(T(k, en))}</button>`).join('')}</div>`
      + (st.sel.size ? `<button type="button" class="btn" data-ntakesel="1"${off} title="${esc(T('nt.takeSelTitle', 'Create one card from the ticked notes'))}">${esc(T('nt.takeSel', 'one card from ticked: {n}', { n: st.sel.size }))}</button>` : '')
      + '</div>';
    for (const m of st.made) html += `<div class="moved"><b>→</b> ${esc(m)}</div>`;
    if (!list.length) html += `<div class="none">${esc(st.type === 'new' ? T('nt.empty', 'No new notes. A note recorded by an agent will appear here.') : T('nt.none', 'No such notes.'))}</div>`;
    for (const d of list) {
      const id = esc(d.id);
      const text = noteText(d);
      const meta = [d.card, madeAt(d.date), (d.files || []).join(', ')].filter(Boolean).join(' · ');
      html += `<div class="box ibox" data-nid="${id}"><div class="ih">`
        + (noteNew(d) ? `<input type="checkbox" data-nsel="${id}"${st.sel.has(d.id) ? ' checked' : ''}${off} title="${esc(T('nt.selTitle', 'Tick: several notes can make one card'))}">` : '')
        + `<span class="num">${id}</span><span class="tt" data-nopen="${id}" title="${esc(T('nt.openTitle', 'Show or collapse the whole text'))}">${esc(d.title || d.id)}</span></div>`
        + (meta ? `<div class="src">${esc(meta)}</div>` : '')
        + (text ? `<div class="ntx${st.open.has(d.id) ? ' all' : ''}">${esc(text)}</div>` : '');
      if (d.cancelled) html += `<div class="nmark">${esc(T('nt.droppedAt', 'dropped {date}: {why}', { date: madeAt(d.cancelled), why: d.dropWhy || '—' }))}</div>`;
      else if (d.taken) html += `<div class="nmark">${esc(T('nt.takenIn', 'taken into card'))} <span class="lnk" data-ncard="${esc(d.taken)}">${esc(d.taken)}</span></div>`;
      else {
        html += '<div class="iacts">' + (st.ask === d.id
          ? `<input type="text" data-nwhy="${id}" spellcheck="false" placeholder="${esc(T('nt.why', 'Why drop'))}"><button type="button" class="btn" data-nsave="${id}"${off}>${esc(T('nt.save', 'save'))}</button>`
            + `<button type="button" class="btn cl" data-nact="cancel">${esc(T('nt.cancel', 'cancel'))}</button>`
          : `<button type="button" class="btn" data-ntake="${id}"${off} title="${esc(T('nt.takeTitle', 'Create a card in the Inbox with the title and text of the note. The card number is written into the note'))}">${esc(T('nt.take', 'to card'))}</button>`
            + `<button type="button" class="btn cl" data-ndrop="${id}"${off} title="${esc(T('nt.dropTitle', 'Write the date and reason into the note file. The file stays'))}">${esc(T('nt.drop', 'drop'))}</button>`) + '</div>';
      }
      html += '</div>';
    }
    notesEl.innerHTML = html;
    const box = /** @type {HTMLInputElement | null} */ (notesEl.querySelector('[data-nwhy]'));
    if (box) box.value = st.why;
  };
  /** @param {typeof nt} [st] the previous screen state, on return from a card */
  const openNotes = (st = null) => {
    nt = st || { type: 'new', sel: new Set(), ask: '', why: '', open: new Set(), busy: false, err: '', made: [], later: false };
    body.hidden = true;
    notesEl.hidden = false;
    notesEl.scrollTop = 0;
    paintNoteList();
  };
  const hideNotes = () => { nt = null; notesEl.hidden = true; notesEl.textContent = ''; };
  const closeNotes = () => { hideNotes(); body.hidden = false; draw(); };
  const notesSoft = () => {
    const a = document.activeElement;
    if (nt && a && a.tagName === 'INPUT' && /** @type {HTMLInputElement} */ (a).type === 'text' && notesEl.contains(a)) { nt.later = true; return; }
    paintNoteList();
  };
  const ntFlush = () => {
    if (!nt || !nt.later || ntDown) return;
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && notesEl.contains(a)) return;
    nt.later = false;
    paintNoteList();
  };
  /** One card from notes: a second click returns the same card, there will be no new one (board.noteCard). @param {string[]} ids */
  const noteTake = async (ids) => {
    const st = nt;
    if (!st || st.busy || !ids.length) return;
    st.busy = true;
    st.err = '';
    paintNoteList();
    const r = await api('noteTake', ids);
    st.busy = false;
    if (!r || r.error || !r.card) {
      st.err = T('nt.fail', '{id}: not saved: {why}', { id: ids.join(', '), why: (r && r.error) || '?' });
      host.log(`${ids.join(', ')}: в «Заметках» не записано: ${(r && r.error) || '?'}`);
    } else {
      st.sel.clear();
      st.made.push(T('nt.made', '{ids}: card {card} in the Inbox', { ids: ids.join(', '), card: r.card }));
    }
    await load();
  };
  const noteSave = async (/** @type {string} */ id) => {
    const st = nt;
    if (!st || st.busy) return;
    if (!st.why.trim()) { const b = /** @type {HTMLInputElement | null} */ (notesEl.querySelector('[data-nwhy]')); if (b) b.focus(); return; }
    st.busy = true;
    st.err = '';
    paintNoteList();
    const r = await api('noteDrop', id, st.why);
    st.busy = false;
    if (!r || r.error) {
      st.err = T('nt.fail', '{id}: not saved: {why}', { id, why: (r && r.error) || '?' });
      host.log(`${id}: в «Заметках» не снята: ${(r && r.error) || '?'}`);
    } else { st.ask = ''; st.why = ''; }
    st.later = false;
    await load();
  };
  notesEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!nt) return;
    if (t.closest('[data-nact="back"]')) { closeNotes(); return; }
    if (t.closest('[data-nact="cancel"]')) { nt.ask = ''; nt.why = ''; paintNoteList(); return; }
    const ty = /** @type {HTMLElement | null} */ (t.closest('[data-ntype]'));
    if (ty) { nt.type = ty.dataset.ntype || 'new'; notesEl.scrollTop = 0; paintNoteList(); return; }
    const sel = /** @type {HTMLInputElement | null} */ (t.closest('[data-nsel]'));
    if (sel) { if (sel.checked) nt.sel.add(sel.dataset.nsel || ''); else nt.sel.delete(sel.dataset.nsel || ''); paintNoteList(); return; }
    if (t.closest('[data-ntakesel]')) { noteTake([...nt.sel]); return; }
    const tk = /** @type {HTMLElement | null} */ (t.closest('[data-ntake]'));
    if (tk) { noteTake([tk.dataset.ntake || '']); return; }
    const dr = /** @type {HTMLElement | null} */ (t.closest('[data-ndrop]'));
    if (dr) {
      nt.ask = dr.dataset.ndrop || '';
      nt.why = '';
      paintNoteList();
      const b = /** @type {HTMLInputElement | null} */ (notesEl.querySelector('[data-nwhy]'));
      if (b) b.focus();
      return;
    }
    const sv = /** @type {HTMLElement | null} */ (t.closest('[data-nsave]'));
    if (sv) { noteSave(sv.dataset.nsave || ''); return; }
    const op = /** @type {HTMLElement | null} */ (t.closest('[data-nopen]'));
    if (op) { const id = op.dataset.nopen || ''; if (nt.open.has(id)) nt.open.delete(id); else nt.open.add(id); paintNoteList(); return; }
    const cd = /** @type {HTMLElement | null} */ (t.closest('[data-ncard]'));
    if (cd) {
      ntBack = nt;
      hideNotes();
      openCard(cd.dataset.ncard || '');
      if (!cur) { const st = ntBack; ntBack = null; openNotes(st); }
    }
  });
  notesEl.addEventListener('input', (ev) => { if (nt && /** @type {HTMLElement} */ (ev.target).dataset.nwhy) nt.why = /** @type {HTMLInputElement} */ (ev.target).value; });
  notesEl.addEventListener('keydown', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!nt || !t.dataset.nwhy) return;
    if (ev.key === 'Enter') { ev.preventDefault(); noteSave(t.dataset.nwhy); }
    if (ev.key === 'Escape') { ev.stopPropagation(); nt.ask = ''; nt.why = ''; paintNoteList(); }
  });
  notesEl.addEventListener('focusout', () => setTimeout(ntFlush, 0));
  notesEl.addEventListener('pointerdown', () => { ntDown = true; });
  const ntUp = () => { if (ntDown) setTimeout(() => { ntDown = false; ntFlush(); }, 0); };
  document.addEventListener('pointerup', ntUp);
  document.addEventListener('pointercancel', ntUp);

  // ——— "Decisions and dead ends" across the whole panel (t517, screen 16): d<N>.md records with a filter by kind, card and file ———
  /**
   * The open screen: the kind ("all", decision, dead end, agreement), the card and file filter lines are part of a card title or path, case-insensitive.
   * The input fields are drawn once at open: on every board event only the list is redrawn, or the input loses focus.
   * from means the screen was opened by a click on a decision in a card (t690): its number and the earlier "back" of the card.
   * one, sq mean a record opened from search (t1100): only it is shown, "back" goes to the search with text sq.
   * @type {null | { type: string, card: string, file: string, one?: string, sq?: string, from?: { id: string, fz: string, ib: any, dc: any, sr?: string } }}
   */
  let dc = null;
  /** A card is opened from the decision list: "back" from the card leads there, with the same filter. @type {typeof dc} */
  let dcBack = null;
  const DC_TYPES = [['all', 'decsAll', 'all'], ['решение', 'decsDec', 'decisions'], ['тупик', 'decsDead', 'dead ends'], ['договорённость', 'decsPact', 'agreements'], ['wrong', 'decsWrong', 'to review'], ['patt', 'decsPatt', 'patterns']];
  /** A pattern candidate with center id (t1005, main.js patternC) or undefined. @param {string} id */
  const candOf = (id) => (last && Array.isArray(last.patternC) ? last.patternC : []).find((/** @type {any} */ c) => c.id === id);
  const decsShown = () => {
    const st = dc;
    if (!st) return [];
    const q = (/** @type {string} */ s) => s.trim().toLowerCase();
    const card = q(st.card), file = q(st.file);
    // A whole number ("t12" or "12", ends with a digit) means only this card, otherwise "t12" finds t120 too (t747); a part ("t", "t1-") is by inclusion.
    const whole = /\d$/.test(card), digits = /^\d+$/.test(card);
    const hit = (/** @type {string} */ c) => (!whole ? c.includes(card) : digits ? c.replace(/^\D+/, '') === card : c === card);
    return (last && last.decisions ? last.decisions : [])
      // Notes are on their own screen (t1628); here only the record by number and the records of one card.
      .filter((/** @type {any} */ d) => (d.type !== 'заметка' || st.one || card) && (!st.one || d.id === st.one) && (st.type === 'all' || d.type === st.type || (st.type === 'wrong' && isWrong(d)) ||(st.type === 'patt' && (d.type === 'паттерн' || !!candOf(d.id))))
        && (!card || hit((d.card || '').toLowerCase()))
        && (!file || d.files.some((/** @type {string} */ f) => f.toLowerCase().includes(file))))
      // New on top: by date, on a tie by number.
      .sort((/** @type {any} */ a, /** @type {any} */ z) => (z.date || '').localeCompare(a.date || '') || z.num - a.num);
  };
  /** The line "similar to dN" with a "merge" button (t835): the mark is set by the main part (alikeD), only a person merges. @param {any} d */
  const likeRow = (d) => {
    const to = got(last && last.alikeD, d.id);
    const old = to && (last.decisions || []).find((/** @type {any} */ x) => x.id === to);
    if (!old) return '';
    const pat = got(last.alikeP, d.id);
    const sure = !!mergeAsk && mergeAsk.id === d.id && mergeAsk.until > Date.now();
    const busy = sure && !!mergeAsk && !!mergeAsk.busy;
    return `<div class="dlike"><span class="lt" title="${esc(T('dc.likeTitle', 'Text is similar to {id}: “{title}”. It may be the same cause written down again', { id: to, title: old.title || to }))}">`
      + `${esc(T('dc.like', 'similar to {id}: {title}', { id: to, title: old.title || to }))}</span>`
      // t1030: dN is already in an approved pattern: the repeat is appended to the pattern, not to dN.
      + (pat ? `<span class="dinp" title="${esc(T('dc.inPatTitle', '{id} is already part of the approved pattern {p}: better add the repeat to {p}', { id: to, p: pat }))}">`
        + `${esc(T('dc.inPat', '{id} in pattern {p}', { id: to, p: pat }))}</span>` : '')
      + `<button type="button" data-dmerge="${esc(d.id)}" data-into="${esc(to)}" class="${sure ? 'sure' : ''}"${busy ? ' disabled' : ''}`
      + ` title="${esc(T('dc.mergeTitle', 'Append this note to {id}: its card goes to “repeats”, its text to the end of {id}, file {self} is deleted', { id: to, self: d.id }))}">`
      + `${esc(sure ? T('dc.mergeSure', 'merge for sure?') : T('dc.merge', 'merge'))}</button>`
      // t969: as the second button: the t835 probe takes the first. One click: writes one header line, the rollback is removing the number from differs.
      + `<button type="button" class="dnot" data-ddiffer="${esc(d.id)}" data-other="${esc(to)}"${differBusy === d.id ? ' disabled' : ''}`
      + ` title="${esc(T('dc.differTitle', 'A different cause: the mark goes away, “differs: {id}” is added to the header of {self}. To undo, remove {id} from differs in the file', { id: to, self: d.id }))}">`
      + `${esc(T('dc.differ', 'not alike'))}</button></div>`
      // t937: the "Cause:" lines of both records: half of the "similar" pairs are about different causes (t835b: 10 of 32 on t881), the title does not show it.
      + `<div class="dwhy">${[d, old].map((x) => { const [why, alt] = cause(x); return `<div data-why="${esc(x.id)}"${alt ? ` class="alt" title="${esc(T('dc.altCause', 'no cause line: another line of the note is shown'))}"` : ''}><b>${esc(x.id)}</b> ${esc(why || T('dc.noCause', 'no cause line'))}</div>`; }).join('')}</div>`;
  };
  /**
   * The "Cause:" line of a record without the label. If there is none, t966: "Symptom:" or "Error text:" with the label, otherwise the first line of the record
   * (old records have the gist in "Decision:" or without a label; on t881 16 of 90 record pairs have neither cause nor symptom). The second is "not a cause".
   * @param {any} x @returns {[string, boolean]}
   */
  const cause = (x) => {
    // t1292: an empty "Error text: —" is not a cause and not the first line (shownText, t1291); a dash in "Symptom:" too.
    const lines = shownText(x).split('\n').map((l) => l.trim()).filter((l) => l && !/^Симптом:\s*[—-]?$/.test(l));
    const why = lines.find((l) => /^Причина:\s*\S/.test(l));
    if (why) return [why.replace(/^Причина:\s*/, ''), false];
    const s = lines.find((l) => /^(?:Симптом|Текст ошибки):\s*\S/.test(l)) || lines[0] || '';
    return [s.length > CAUSE_ALT_MAX ? `${s.slice(0, CAUSE_ALT_MAX).trimEnd()}…` : s, !!s];
  };
  /** The "make an agreement" button (t960): for a decision "Working rule: …": an agent creates a rule as a decision, a person changes the type (t925). @param {any} d */
  const pactRow = (d) => (d.type !== 'решение' || !/^Правило работы:/.test(d.title || '') ? ''
    : `<div class="dpact"><button type="button" data-dpact="${esc(d.id)}"${pactBusy === d.id ? ' disabled' : ''}`
      + ` title="${esc(T('dc.pactTitle', 'Approve the rule: the header of {id} gets type: {pact} and agent: {human}, the record goes to “Fresh” of every card. To undo, set type: {dec} and agent: {agent} in the file',
        // The file field values are Russian in any window language: board.js reads them.
        { id: d.id, agent: d.agent || '—', pact: 'договорённость', human: 'человек', dec: 'решение' }))}">`
      + `${esc(T('dc.pact', 'make it an agreement'))}</button></div>`);
  /**
   * "Portable conclusion" and stack (t990): the cause is in foreign code (a theme, a plugin, a library, t988). There is no section in d.text, board.js gives it in d.portable.
   * If there is neither, there is no block. @param {any} d
   */
  const portRow = (d) => {
    const stack = Array.isArray(d.stack) ? d.stack : [];
    if (!stack.length && !d.portable) return '';
    return `<div class="dport"><div class="dph"><b>${esc(T('dc.portable', 'Portable conclusion'))}</b>`
      + (stack.length ? `<span title="${esc(T('dc.stackTitle', 'Whose code is at fault: theme, plugin or library (stack in the header)'))}">${esc(T('dc.stack', 'stack: {list}', { list: stack.join(', ') }))}</span>` : '')
      + '</div>' + (d.portable ? `<div class="dpt">${esc(d.portable)}</div>` : '') + '</div>';
  };
  /**
   * "To look at" (t987): the "Wrong (tN): …" lines of a record and the "right" / "cancel" buttons: for a record an agent marked "wrong" (t836).
   * "Right" removes wrong (the record is given to agents again), "cancel" sets cancelled. The field values in the hint are Russian: board.js reads them. @param {any} d
   */
  const wrongRow = (d) => {
    if (!isWrong(d)) return '';
    const why = String(d.text || '').split('\n').map((l) => l.trim()).filter((l) => /^Неверно \(t\d+\):/.test(l));
    const off = wrongBusy === d.id ? ' disabled' : '';
    return `<div class="dwrong">${why.map((l) => `<div>${esc(l)}</div>`).join('')}<div class="dwb">`
      + `<button type="button" data-dwok="${esc(d.id)}"${off} title="${esc(T('dc.wrongOkTitle', 'The record is correct: {list} leave “wrong” in the header of {id}, the “{bad}” lines become “{good}”, agents get it again. The previous lines are in the program log',
        // The words of the file lines are Russian in any window language: board.js writes and reads them.
        { id: d.id, list: d.wrong.join(', '), bad: 'Неверно', good: 'Проверено человеком' }))}">`
      + `${esc(T('dc.wrongOk', 'correct'))}</button>`
      + `<button type="button" class="dnot" data-dwcancel="${esc(d.id)}"${off} title="${esc(T('dc.wrongCancelTitle', 'The record is wrong: “cancelled” with today’s date goes into the header of {id}, agents no longer get it. To undo, remove cancelled in the file', { id: d.id }))}">`
      + `${esc(T('dc.wrongCancel', 'cancel'))}</button></div></div>`;
  };
  /**
   * A pattern (t1005, plan t845 section 4). A candidate has "looks like a pattern" and the buttons "collect into a pattern" (a card in Inbox, the text is written by an agent) and "not a pattern".
   * For a record of type pattern: whether a person approved it: only an approved one is given to agents (patternOk: the text fingerprint in approved.json matched).
   * The file field values in hints are Russian in any window language: board.js reads them. @param {any} d
   */
  const pattRow = (d) => {
    const off = pattBusy === d.id ? ' disabled' : '';
    if (d.type === 'паттерн') {
      if (d.cancelled || isWrong(d)) return '';
      const from = (Array.isArray(d.from) ? d.from : []).join(', ');
      const ok = !!last && Array.isArray(last.patternOk) && last.patternOk.includes(d.id);
      const st = ok ? T('dc.pOk', 'approved by a human on {d}: agents get it as the first line of the task notes', { d: d.approved })
        : d.approved ? T('dc.pEdited', 'waits for approval: the text changed after {d}, or approved: was written not by the button', { d: d.approved })
          : T('dc.pWait', 'waits for approval — not given to agents');
      return `<div class="dpatt${ok ? '' : ' wait'}" data-patt="${ok ? 'ok' : 'wait'}"><span>${esc(st)}</span>`
        + (from ? `<span class="kw">${esc(T('dc.pFrom', 'made from {list}', { list: from }))}</span>` : '')
        + (ok ? '' : `<button type="button" data-pok="${esc(d.id)}"${off} title="${esc(T('dc.pOkTitle', 'The program remembers a fingerprint of the text, {id} gets approved: today in its header. Agents get the pattern in every task of the project, and notes {list} no longer separately. Editing the text removes the approval', { id: d.id, list: from || '—' }))}">`
          + `${esc(T('dc.pApprove', 'approve'))}</button>`) + '</div>';
    }
    const c = candOf(d.id);
    if (!c) return '';
    const list = [d.id, ...c.members].join(', ');
    return `<div class="dpatt" data-pcand="${esc(d.id)}"><span title="${esc(T('dc.pCandTitle', 'These notes seem to share one cause: {list}. A pattern is one rule instead of them. An agent writes the text from a card, you approve it', { list }))}">`
      + `${esc(T('dc.pCand', 'looks like a pattern: {id} and {n} more', { id: d.id, n: c.n - 1 }))}</span>`
      + `<span class="kw">${esc([c.members.join(', '), c.repeats.length ? T('dc.pRep', 'repeats in cards: {list}', { list: c.repeats.join(', ') }) : ''].filter(Boolean).join('; '))}</span>`
      + (c.card ? `<span class="lnk" data-dopen="${esc(c.card)}">${esc(T('dc.pCard', 'being made in card {id}', { id: c.card }))}</span>`
        : `<button type="button" data-pmake="${esc(d.id)}"${off} title="${esc(T('dc.pMakeTitle', 'Add an Inbox card «{title}»: an agent reads the notes and writes the pattern. Agents get it only after «approve»', { title: `Собрать паттерн из ${list}` }))}">`
          + `${esc(T('dc.pMake', 'make a pattern'))}</button>`)
      + `<button type="button" class="dnot" data-pno="${esc(d.id)}"${off} title="${esc(T('dc.pNoTitle', 'Different causes: {id} gets pattern: {no} in its header, a pattern around {id} is no longer suggested. Undo — remove the line in the file', { id: d.id, no: 'нет' }))}">`
      + `${esc(T('dc.pNo', 'not a pattern'))}</button></div>`;
  };
  /**
   * "Collect into a pattern", "not a pattern", "approve" (t1005): a main part command, then the board again.
   * The watch is not enough: a repeated "approve" after an edit writes the same approved: into the header, the file does not change, and the approval exists only in approved.json.
   * @param {string} id @param {'patternMake' | 'patternNo' | 'patternOk'} cmd
   */
  const pattClick = async (id, cmd) => {
    if (pattBusy) return;
    pattBusy = id;
    mergeErr = '';
    paintDecs();
    const r = await api(cmd, id);
    pattBusy = '';
    mergeErr = r && r.error ? T('dc.pErr', 'Not saved: {error}', { error: r.error }) : '';
    if (stopped) return;
    if (!mergeErr) await load();
    else if (dc) paintDecs();
  };
  /** The line length instead of "Cause" (t966): the "Decision:" of old records is a paragraph of 400 characters or more. */
  const CAUSE_ALT_MAX = 200;
  const paintDecs = () => {
    const st = dc;
    if (!st) return;
    const all = last && last.decisions ? last.decisions : [];
    // "To look at" (t1153) only when there are "wrong" records; if the filter is on it and no records are left, "all".
    const anyWrong = all.some(isWrong);
    if (!anyWrong && st.type === 'wrong') st.type = 'all';
    const list = decsShown();
    const crumb = decsEl.querySelector('.crumb');
    if (crumb) crumb.textContent = I18n.n('roadmap.dc.count', list.length, ['{n} entry', '{n} entries', '{n} entries']);
    for (const b of decsEl.querySelectorAll('[data-dtype]')) b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.dtype === st.type);
    const wb = /** @type {HTMLElement | null} */ (decsEl.querySelector('[data-dtype="wrong"]'));
    if (wb) wb.hidden = !anyWrong;
    // "Patterns" (t1005) only when the board has a pattern or a candidate.
    const pb = /** @type {HTMLElement | null} */ (decsEl.querySelector('[data-dtype="patt"]'));
    if (pb) pb.hidden = !all.some((/** @type {any} */ d) => d.type === 'паттерн') && !(last && Array.isArray(last.patternC) && last.patternC.length) && st.type !== 'patt';
    /** @type {Set<string>} */
    const cards = new Set((last && last.cards ? last.cards : []).map((/** @type {any} */ x) => x.id));
    const day = (/** @type {string} */ s) => { const x = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return x ? `${x[3]}.${x[2]}` : s || ''; };
    let html = '';
    if (!list.length) html = `<div class="none">${esc(all.length ? T('dc.none', 'Nothing matches the filter.') : T('dc.empty', 'No entries yet. The agent adds them as d<N>.md files next to the cards.'))}</div>`;
    for (const d of list) {
      const [cls, label] = dLabel(d);
      const ref = (d.card ? (cards.has(d.card) ? `<span class="lnk" data-dopen="${esc(d.card)}" title="${esc(T('dc.openTitle', 'Open card {id}', { id: d.card }))}">${esc(d.card)}</span>` : `<span>${esc(d.card)}</span>`) : '')
        + d.files.map((/** @type {string} */ f) => `<span>${esc(f)}</span>`).join('');
      // Marks first (t859): the line is cut at the end, the marks must not be lost.
      const dm = [...dMarks(d, day), day(d.date), d.agent].filter(Boolean).join(' · ');
      const dmFull = [...dMarks(d, day, true), day(d.date), d.agent].filter(Boolean).join(' · ');
      html += `<div class="box drec" data-id="${esc(d.id)}"><div class="dh" title="${esc(`${d.title || d.id}\n${dmFull}`)}"><span class="dt ${cls}">${esc(label)}</span>`
        + `<span class="tt">${esc(d.title || d.id)}</span><span class="dm">${esc(dm)}</span></div>`
        + (shownText(d) ? `<div class="dtx">${esc(shownText(d))}</div>` : '') + portRow(d)
        + (ref ? `<div class="dref">${ref}</div>` : '') + wrongRow(d) + pactRow(d) + pattRow(d) + likeRow(d) + '</div>';
    }
    if (last && last.patternErr) html = `<div class="note warn" data-n="patt">${esc(T('dc.pWarn', 'Pattern approvals cannot be read: {error}. Patterns are not given to agents, their notes are given as before', { error: last.patternErr }))}</div>` + html;
    if (mergeErr) html = `<div class="note warn">${esc(mergeErr)}</div>` + html;
    /** @type {HTMLElement} */ (decsEl.querySelector('.dlist')).innerHTML = html;
  };
  /** The header, input fields and switch: once; the list is paintDecs. */
  const decsFrame = () => {
    const st = dc;
    if (!st) return;
    decsEl.innerHTML = `<div class="ctop"><div class="cbar"><span class="back" data-dact="back">‹ ${esc(st.from ? st.from.id : st.sq ? T('find.back', 'search') : T('back', 'roadmap'))}</span><span class="ttl">${esc(T('decs', 'Decisions, dead ends, agreements'))}</span>`
      + '<span class="crumb"></span></div></div>'
      + `<div class="dflt"><input type="text" data-dq="card" spellcheck="false" placeholder="${esc(T('dc.cardPh', 'card, e.g. t12'))}" value="${esc(st.card)}">`
      + `<input type="text" data-dq="file" spellcheck="false" placeholder="${esc(T('dc.filePh', 'file, e.g. delivery.ts'))}" value="${esc(st.file)}"></div>`
      + `<div class="seg">${DC_TYPES.map(([v, k, en]) => `<button type="button" data-dtype="${esc(v)}">${esc(T(k, en))}</button>`).join('')}</div>`
      + '<div class="dlist"></div>';
    paintDecs();
  };
  /** @param {typeof dc} [st] the previous filter, on return from a card */
  const openDecs = (st = null) => {
    dc = st || { type: 'all', card: '', file: '' };
    body.hidden = true;
    decsEl.hidden = false;
    decsEl.scrollTop = 0;
    decsFrame();
  };
  const hideDecs = () => { dc = null; decsEl.hidden = true; decsEl.textContent = ''; };
  const closeDecs = () => { hideDecs(); body.hidden = false; draw(); };
  /** A click on a decision in a card (t690): a screen filtered by this card; "back" goes to the card, and its "back" leads where it led before. */
  const decsOfCard = () => {
    if (!cur) return;
    const from = { id: cur.id, fz: fzBack, ib: ibBack, dc: dcBack, sr: srBack, nt: ntBack };
    if (pv) closePrompt();
    cur = null;
    cardEl.hidden = true;
    cardEl.textContent = '';
    fzBack = ''; ibBack = null; ntBack = null; dcBack = null; srBack = '';
    openDecs({ type: 'all', card: from.id, file: '', from });
  };
  /** "Back" from a screen opened from a card: the card and its "back" chain; if the card is gone, further along the chain. @param {NonNullable<NonNullable<typeof dc>['from']>} from */
  const backToCard = (from) => {
    hideDecs();
    fzBack = from.fz; ibBack = from.ib; ntBack = from.nt || null; dcBack = from.dc; srBack = from.sr || '';
    openCard(from.id);
    if (!cur) closeCard();
  };
  /** The first click is "merge for sure?" for 3 s, the second is the merge command; the board after it is sent by the watch. @param {string} id @param {string} into */
  const mergeClick = async (id, into) => {
    if (!(mergeAsk && mergeAsk.id === id && mergeAsk.until > Date.now())) {
      mergeAsk = { id, until: Date.now() + 3000 };
      mergeErr = '';
      paintDecs();
      setTimeout(() => { if (mergeAsk && mergeAsk.id === id && !mergeAsk.busy) { mergeAsk = null; if (!stopped && dc) paintDecs(); } }, 3100);
      return;
    }
    if (mergeAsk.busy) return;
    mergeAsk.busy = true;
    mergeAsk.until = Date.now() + 60000;
    paintDecs();
    const r = await api('merge', id, into);
    mergeAsk = null;
    mergeErr = r && r.error ? T('dc.mergeErr', 'Not merged: {error}', { error: r.error }) : '';
    if (!stopped && dc) paintDecs();
  };
  /** "Not similar" (t969): the differ command; the new board without the mark is sent by the watch. @param {string} id @param {string} other */
  const differClick = async (id, other) => {
    if (differBusy) return;
    differBusy = id;
    mergeErr = '';
    paintDecs();
    const r = await api('differ', id, other);
    differBusy = '';
    mergeErr = r && r.error ? T('dc.differErr', '“Not alike” not saved: {error}', { error: r.error }) : '';
    if (!stopped && dc) paintDecs();
  };
  /** "Make an agreement" (t960): the pact command; the board with the new type is sent by the watch. @param {string} id */
  const pactClick = async (id) => {
    if (pactBusy) return;
    pactBusy = id;
    mergeErr = '';
    paintDecs();
    const r = await api('pact', id);
    pactBusy = '';
    mergeErr = r && r.error ? T('dc.pactErr', 'Not made an agreement: {error}', { error: r.error }) : '';
    if (!stopped && dc) paintDecs();
  };
  /** "Right" or "cancel" (t987): the wrongOk / wrongCancel command; the new board is sent by the watch. @param {string} id @param {'wrongOk' | 'wrongCancel'} cmd */
  const wrongClick = async (id, cmd) => {
    if (wrongBusy) return;
    wrongBusy = id;
    mergeErr = '';
    paintDecs();
    const r = await api(cmd, id);
    wrongBusy = '';
    mergeErr = r && r.error ? T('dc.wrongErr', 'Not saved: {error}', { error: r.error }) : '';
    if (!stopped && dc) paintDecs();
  };
  decsEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!dc) return;
    if (t.closest('[data-dact="back"]')) { if (dc.from) backToCard(dc.from); else if (dc.sq) { const q = dc.sq; hideDecs(); openFind(q); } else closeDecs(); return; }
    const ty = /** @type {HTMLElement | null} */ (t.closest('[data-dtype]'));
    if (ty) { dc.type = ty.dataset.dtype || 'all'; dc.one = ''; paintDecs(); return; }
    const mg = /** @type {HTMLElement | null} */ (t.closest('[data-dmerge]'));
    if (mg) { mergeClick(mg.dataset.dmerge || '', mg.dataset.into || ''); return; }
    const df = /** @type {HTMLElement | null} */ (t.closest('[data-ddiffer]'));
    if (df) { differClick(df.dataset.ddiffer || '', df.dataset.other || ''); return; }
    const pc = /** @type {HTMLElement | null} */ (t.closest('[data-dpact]'));
    if (pc) { pactClick(pc.dataset.dpact || ''); return; }
    const wo = /** @type {HTMLElement | null} */ (t.closest('[data-dwok]'));
    if (wo) { wrongClick(wo.dataset.dwok || '', 'wrongOk'); return; }
    const wc = /** @type {HTMLElement | null} */ (t.closest('[data-dwcancel]'));
    if (wc) { wrongClick(wc.dataset.dwcancel || '', 'wrongCancel'); return; }
    const pm = /** @type {HTMLElement | null} */ (t.closest('[data-pmake]'));
    if (pm) { pattClick(pm.dataset.pmake || '', 'patternMake'); return; }
    const pn = /** @type {HTMLElement | null} */ (t.closest('[data-pno]'));
    if (pn) { pattClick(pn.dataset.pno || '', 'patternNo'); return; }
    const po = /** @type {HTMLElement | null} */ (t.closest('[data-pok]'));
    if (po) { pattClick(po.dataset.pok || '', 'patternOk'); return; }
    const op = /** @type {HTMLElement | null} */ (t.closest('[data-dopen]'));
    if (!op) return;
    dcBack = dc;
    hideDecs();
    openCard(op.dataset.dopen || '');
    if (!cur) { const st = dcBack; dcBack = null; openDecs(st); }
  });
  decsEl.addEventListener('input', (ev) => {
    const i = /** @type {HTMLInputElement} */ (ev.target);
    if (!dc || !i.dataset || !i.dataset.dq) return;
    if (i.dataset.dq === 'card') dc.card = i.value; else dc.file = i.value;
    dc.one = '';
    paintDecs();
  });

  // ——— Search of cards and records (t1100): a field above the board; while it has text, a list of found items instead of phases ———
  /** A card or record is opened from search: "back" leads to the found list with the same text. */
  let srBack = '';
  /** How many lines are drawn in each group: beyond that a line "first N of M shown". */
  const FIND_MAX = 100;
  /** The text for board search: once per board (a WeakMap by the last object), not per input. @type {WeakMap<any, Map<string, string>>} */
  const hayOf = new WeakMap();
  const hay = () => {
    let m = hayOf.get(last);
    if (m) return m;
    m = new Map();
    for (const c of last.cards || []) m.set(c.id, [c.title || '', ...Object.values(c.fields || {})].join('\n').toLowerCase());
    for (const d of last.decisions || []) m.set(d.id, `${d.title || ''}\n${d.text || ''}`.toLowerCase());
    hayOf.set(last, m);
    return m;
  };
  /**
   * Found: the whole number first ("142" is t142 and d142, "t142" is only the card), then all words in the title, then in the text.
   * Case-insensitive; with several words all must occur. Within a step new on top (a larger number).
   * @param {string} q @returns {{ cards: any[], decs: any[], words: string[] }}
   */
  const findAll = (q) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!last || !words.length) return { cards: [], decs: [], words };
    const h = hay();
    const num = words.length === 1 ? /^([td]?)(\d+)$/.exec(words[0]) : null;
    /** @param {any} x @param {string} kind */
    const rank = (x, kind) => {
      if (num && (!num[1] || num[1] === kind) && x.num === Number(num[2])) return 0;
      const tt = (x.title || '').toLowerCase();
      if (words.every((w) => tt.includes(w))) return 1;
      const all = h.get(x.id) || '';
      return words.every((w) => all.includes(w) || x.id === w) ? 2 : -1;
    };
    /** @param {any[]} list @param {string} kind */
    const pick = (list, kind) => list.map((x) => ({ x, r: rank(x, kind) })).filter((o) => o.r >= 0)
      .sort((a, z) => a.r - z.r || z.x.num - a.x.num).map((o) => o.x);
    return { cards: pick(last.cards || [], 't'), decs: pick(last.decisions || [], 'd'), words };
  };
  /** The text with matched words highlighted, safe for HTML. @param {string} s @param {string[]} words */
  const marked = (s, words) => {
    if (!words.length || !s) return esc(s);
    const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, z) => z.length - a.length).join('|'), 'gi');
    let out = '', at = 0;
    for (const m of s.matchAll(re)) {
      if (!m[0]) continue;
      out += `${esc(s.slice(at, m.index))}<mark>${esc(m[0])}</mark>`;
      at = (m.index || 0) + m[0].length;
    }
    return out + esc(s.slice(at));
  };
  /** A piece of text around the first match, when the word was found not in the title. @param {string} text @param {string[]} words */
  const snippet = (text, words) => {
    const flat = String(text || '').replace(/\s+/g, ' ');
    const low = flat.toLowerCase();
    const i = Math.min(...words.map((w) => { const k = low.indexOf(w); return k < 0 ? Infinity : k; }));
    if (!Number.isFinite(i)) return '';
    const from = Math.max(0, i - 40);
    return `${from ? '…' : ''}${marked(flat.slice(from, i + 110), words)}${i + 110 < flat.length ? '…' : ''}`;
  };
  const paintFound = () => {
    const q = findBox.value;
    const { cards, decs, words } = findAll(q);
    const ps = last && last.phases ? last.phases : [];
    const inTitle = (/** @type {string} */ t) => words.every((w) => t.toLowerCase().includes(w));
    let html = '';
    if (!cards.length && !decs.length) html = `<div class="none">${esc(T('find.none', 'Nothing found'))}</div>`;
    const more = (/** @type {number} */ n) => (n > FIND_MAX ? `<div class="cap">${esc(T('find.more', 'showing the first {max} of {n} — refine the query', { max: FIND_MAX, n }))}</div>` : '');
    if (cards.length) html += `<div class="cap">${esc(I18n.n('roadmap.find.cards', cards.length, ['{n} card', '{n} cards', '{n} cards']))}</div>`;
    for (const c of cards.slice(0, FIND_MAX)) {
      const f = ps.find((/** @type {any} */ x) => x.id === c.phase);
      const where = inInbox(c) ? T('inbox', 'Inbox') : f ? phaseName(f) : c.phase;
      const sn = inTitle(c.title || '') ? '' : snippet(Object.values(c.fields || {}).join(' '), words);
      html += `<div class="box hit" tabindex="0" data-fopen="${esc(c.id)}"><div class="hh"><span class="num">${marked(c.id, words)}</span><span class="tt">${marked(c.title || c.id, words)}</span></div>`
        + `<div class="hm">${esc([statusWord(c.status), where].filter(Boolean).join(' · '))}</div>${sn ? `<div class="hs">${sn}</div>` : ''}</div>`;
    }
    html += more(cards.length);
    if (decs.length) html += `<div class="cap">${esc(I18n.n('roadmap.find.decs', decs.length, ['{n} entry', '{n} entries', '{n} entries']))}</div>`;
    for (const d of decs.slice(0, FIND_MAX)) {
      const [cls, label] = dLabel(d);
      const sn = inTitle(d.title || '') ? '' : snippet(d.text, words);
      html += `<div class="box hit" tabindex="0" data-fdec="${esc(d.id)}"><div class="hh"><span class="num">${marked(d.id, words)}</span><span class="tt">${marked(d.title || d.id, words)}</span></div>`
        + `<div class="hm"><span class="dt ${cls}">${esc(label)}</span>${d.card ? ` · ${esc(d.card)}` : ''}</div>${sn ? `<div class="hs">${sn}</div>` : ''}</div>`;
    }
    html += more(decs.length);
    foundEl.innerHTML = html;
  };
  /** Text in the field: a list of found items instead of the board; empty means the usual view. */
  const runFind = () => {
    if (!findBox.value.trim()) { if (!foundEl.hidden) { foundEl.hidden = true; foundEl.textContent = ''; body.hidden = false; draw(); } return; }
    body.hidden = true;
    foundEl.hidden = false;
    paintFound();
    foundEl.scrollTop = 0;
  };
  /** Return to the search with the same text (from a card or a record). @param {string} q */
  const openFind = (q) => { findBox.value = q; runFind(); };
  /** @param {HTMLElement} el */
  const foundOpen = (el) => {
    const q = findBox.value;
    if (el.dataset.fopen) {
      foundEl.hidden = true;
      srBack = q;
      openCard(el.dataset.fopen);
      if (!cur) { srBack = ''; openFind(q); }
      return;
    }
    if (!el.dataset.fdec) return;
    foundEl.hidden = true;
    openDecs({ type: 'all', card: '', file: '', one: el.dataset.fdec, sq: q });
  };
  findBox.addEventListener('input', runFind);
  findBox.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); findBox.value = ''; runFind(); return; }
    const first = /** @type {HTMLElement | null} */ (foundEl.querySelector('.hit'));
    if (!first || foundEl.hidden) return;
    if (ev.key === 'Enter') { ev.preventDefault(); foundOpen(first); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); first.focus(); }
  });
  foundEl.addEventListener('click', (ev) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.hit'));
    if (el) foundOpen(el);
  });
  foundEl.addEventListener('keydown', (ev) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.hit'));
    if (!el) return;
    if (ev.key === 'Enter') { ev.preventDefault(); foundOpen(el); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); findBox.value = ''; runFind(); findBox.focus(); return; }
    const all = [...foundEl.querySelectorAll('.hit')];
    const i = all.indexOf(el);
    if (ev.key === 'ArrowDown' && all[i + 1]) { ev.preventDefault(); /** @type {HTMLElement} */ (all[i + 1]).focus(); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); /** @type {HTMLElement} */ (all[i - 1] || findBox).focus(); }
  });
  // Ctrl+F with focus in the panel puts the cursor in the search field; on a card and other screens there is no field, so we do not intercept it.
  panel.addEventListener('keydown', (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey || ev.code !== 'KeyF') return;
    if (body.hidden && foundEl.hidden) return;
    ev.preventDefault();
    findBox.focus();
    findBox.select();
  });

  const closeCard = () => {
    if (cur) api('focus', '');
    if (pv) closePrompt();
    cur = null;
    cardEl.hidden = true;
    cardEl.textContent = '';
    // Opened from search (t1100): to the found list with the same text.
    const sq = srBack;
    srBack = '';
    if (sq) { fzBack = ''; ibBack = null; ntBack = null; dcBack = null; openFind(sq); return; }
    // The card was opened from the phase view: back to the phase; if the phase is gone, to the board.
    const back = fzBack;
    fzBack = '';
    if (back && openPhase(back)) return;
    // Opened from "Inbox" (t516): back there, with the choice of phases and the lines under the list.
    const ibs = ibBack;
    ibBack = null;
    if (ibs) { openInbox(ibs); return; }
    const nts = ntBack;
    ntBack = null;
    if (nts) { openNotes(nts); return; }
    // Opened from "Decisions and dead ends" (t517): back there, with the same filter.
    const dcs = dcBack;
    dcBack = null;
    if (dcs) { openDecs(dcs); return; }
    body.hidden = false;
    draw();
  };
  /** Leave a card: if there is unsaved text, ask first with a mark. @param {() => void} then */
  const leave = (then) => {
    if (!cur) { then(); return; }
    if (!RM_KEYS.some(dirty)) { then(); return; }
    cur.notes.leave = then;
    paintNotes();
    cardEl.scrollTop = 0;
  };

  const save = async () => {
    if (!cur || cur.busy) return;
    const ks = RM_KEYS.filter(dirty);
    if (!ks.length) return;
    if (Object.keys(cur.ext).length) {
      cur.notes.err = T('saveClash', 'Not saved: first decide what to keep in {fields} — the file or yours.', { fields: quote(Object.keys(cur.ext)) });
      paintNotes();
      return;
    }
    /** @type {Record<string, string>} */
    const changes = {};
    for (const k of ks) changes[k] = getV(k);
    const id = cur.id;
    cur.busy = true;
    paintSave();
    /** @type {Record<string, string>} */
    const base = {};
    for (const k of ks) base[k] = cur.base[k];
    const r = await api('update', id, changes, base);
    if (!cur || cur.id !== id) return;
    cur.busy = false;
    if (r && r.clash && r.item) {
      // The file was changed outside before the watch event came: the same mark as for the event, nothing went into the file.
      sync(r.item);
      cur.notes.err = '';
      paintCard(r.item);
      paintNotes();
      return;
    }
    if (!r || r.error || !r.item) {
      // A board.js refusal with code is in own words (t610, t617); the typed text stays in the fields.
      cur.notes.err = refusal(r, 'ce', quote) || T('saveFail', 'Not saved: {why}. Your input is kept.', { why: (r && r.error) || '?' });
      paintNotes();
      return;
    }
    // What was written is the new base of the form at once, before the board event from the watch: otherwise an own write would look like an outside edit.
    for (const k of ks) {
      const fv = fileVal(r.item, k);
      cur.base[k] = fv;
      if (nv(getV(k)) === nv(fv) && getV(k) !== fv) setV(k, fv);
    }
    cur.notes.err = '';
    cur.notes.leave = null;
    sync(r.item);
    const d = new Date();
    cur.saved = T('savedAt', 'saved {t}', { t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
    // The panel list at once with the new status; the board from the watch will come next and confirm it.
    if (last && last.cards) last.cards = last.cards.map((/** @type {any} */ x) => (x.id === id ? { ...r.item, at: Date.now() } : x));
    draw();
    paintCard(r.item);
    paintNotes();
  };

  /** "Run" (t515): the main part opens the tab, the window will show it itself. The list and the card get the new status at once, before the watch event. */
  /** Cards whose answer is still being written (review 2710b, M6): survives closing and reopening a card, otherwise a second click writes the answer twice. @type {Set<string>} */
  const answering = new Set();
  /** A person answer (t1375): the main part answer command writes a section into the card and a fingerprint into answers.json; the field is emptied only after the write. */
  const answerCard = async () => {
    if (!cur || cur.answering || answering.has(cur.id)) return;
    const id = cur.id;
    const box = /** @type {HTMLTextAreaElement} */ (cardEl.querySelector('.ansv'));
    const text = box.value;
    if (!text.trim()) { cur.ansMsg = T('ans.empty', 'Write an answer'); paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null); return; }
    cur.answering = true;
    cur.ansMsg = '';
    ab0();
    answering.add(id);
    const r = await api('answer', id, text).finally(() => answering.delete(id));
    if (!cur || cur.id !== id) return;
    cur.answering = false;
    if (!r || r.error) cur.ansMsg = T('ans.fail', 'Not saved: {why}', { why: (r && r.error) || '?' });
    else {
      box.value = ''; grow(box);
      // t1664: "Run the card again" only when there is no live tab. If sent or waiting, the agent gets the answer by itself.
      // t1767: the wait reason is a code agent.code, words in the window language; without a code (an old main) the agent.why text as it is.
      const head = String(r.head || '').replace(/^## /, ''), ag = r.agent || {};
      const wy = ag.code === 'ask' ? T('ans.why.ask', 'the agent is showing a permission request or a question with options, so the answer waits: it goes to the agent once the request is answered. You can also answer in the tab itself')
        : ag.code === 'typed' ? T('ans.why.typed', 'text is typed in the agent’s tab — the answer goes out once the field is empty') : String(ag.why || '');
      // t2021: unsure means the daemon did not answer the write in time, and the answer may have arrived. Not "run again": a repeat would give it to the agent twice.
      cur.ansMsg = ag.sent ? T('ans.sent', 'The answer is saved in the card ({head}) and sent to the agent', { head })
        : ag.unsure ? T('ans.unsure', 'The answer is saved in the card ({head}). Whether it reached the agent is unknown: the tab did not confirm the write in time. Check the tab before sending again; if the answer sits in the input field unsent, press Enter there', { head })
        : ag.waiting ? T('ans.wait', 'The answer is saved in the card ({head}). No need to run the card: the agent will get it by itself{why}', { head, why: wy ? ` — ${wy}` : '' })
        : T('ans.ok', 'The answer is saved in the card ({head}). Run the card again — the agent will read it', { head });
    }
    paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null);
  };
  const ab0 = () => { const b = /** @type {HTMLButtonElement | null} */ (cardEl.querySelector('[data-act="answer"]')); if (b) b.disabled = true; };

  /** Remove pick: human (t832): update writes pick without a value, the check is by the value in the file, as for "Save". */
  const unpick = async () => {
    if (!cur || cur.busy) return;
    const id = cur.id;
    cur.busy = true;
    paintSave();
    const r = await api('update', id, { pick: '' }, { pick: 'человек' });
    if (!cur || cur.id !== id) return;
    cur.busy = false;
    if (!r || r.error || !r.item) cur.notes.err = r && r.clash ? T('unpickClash', 'Not removed: the pick line in the card file was already changed') : T('saveFail', 'Not saved: {why}. Your input is kept.', { why: (r && r.error) || '?' });
    else {
      cur.notes.err = '';
      // The card from the answer at once, before the watch event; the step (next) will come with the board.
      if (last && last.cards) last.cards = last.cards.map((/** @type {any} */ x) => (x.id === id ? { ...r.item, at: x.at, run: x.run } : x));
    }
    paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null);
    paintNotes();
  };
  /** @param {boolean} [credits] t1358: a tab on API credits */
  const launch = async (credits) => {
    if (!cur || runBlock()) return;
    const id = cur.id;
    cur.starting = true;
    cur.notes.run = null;
    paintNotes();
    const r = await api('run', id, ...(credits ? [{ credits: true }] : []));
    if (!cur || cur.id !== id) return;
    cur.starting = false;
    if (!r || r.error || !r.session) {
      cur.notes.run = { bad: true, text: T('runFail', 'Not started: {why}', { why: (r && r.error) || '?' }) };
      host.log(`${id}: не запущена: ${(r && r.error) || '?'}`);
    } else {
      cur.notes.run = r.skipped ? { bad: false, text: T('runSkipped', 'Started, but {why}', { why: r.skipped }) }
        : r.warn ? { bad: true, text: T('runNoStatus', 'The tab is open, but the status was not written: {why}', { why: r.warn }) } : null;
      if (last && last.cards) {
        last.cards = last.cards.map((/** @type {any} */ x) => (x.id === id ? { ...(r.item || x), at: Date.now(), run: { started: Date.now(), gone: false, hidden: !!r.hidden } } : x));
      }
      if (r.item) {
        // The status in the form is from the file, if the person did not touch it.
        if (!dirty('status')) { cur.base.status = r.item.status; setV('status', r.item.status); }
      }
      draw();
    }
    paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null);
    paintNotes();
  };
  /** "Show" (t1060): a hidden card tab appears in the strip; the main part answer is a new board by event. */
  const showRun = async () => {
    if (!cur) return;
    const id = cur.id;
    const r = await api('show', id);
    if (!cur || cur.id !== id) return;
    if (!r || r.error) {
      cur.notes.run = { bad: true, text: T('showFail', 'Not shown: {why}', { why: (r && r.error) || '?' }) };
      host.log(`${id}: вкладка не показана: ${(r && r.error) || '?'}`);
    } else if (last && last.cards) {
      last.cards = last.cards.map((/** @type {any} */ x) => (x.id === id && x.run ? { ...x, run: { ...x.run, hidden: false } } : x));
    }
    paintRun();
    paintNotes();
  };

  cardEl.addEventListener('input', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (t.tagName === 'TEXTAREA') grow(/** @type {HTMLTextAreaElement} */ (t));
    if (cur) { cur.saved = ''; if (cur.notes.leave && !RM_KEYS.some(dirty)) cur.notes.leave = null; }
    paintSave();
  });
  cardEl.addEventListener('change', (ev) => {
    const t = /** @type {HTMLSelectElement} */ (ev.target);
    if (!cur || t.tagName !== 'SELECT') return;
    if (t.dataset.k === 'agent') {
      // Another agent: the model and effort of the previous agent do not fit it: defaults.
      const m = getV('model');
      const e = getV('effort');
      fillOpts('model', modelList(t.value));
      fillOpts('effort', effortList(t.value));
      if (m && !modelList(t.value).includes(m)) setV('model', '');
      if (e && !effortList(t.value).includes(e)) setV('effort', '');
    }
    if (t.dataset.k === 'status') paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === (cur && cur.id)) : null);
    cur.saved = '';
    paintNotes();
  });
  // Enter that is held presses a button again and again: it would send what the first press has just drawn anew.
  cardEl.addEventListener('keydown', (ev) => {
    if (ev.repeat && ev.key === 'Enter' && /** @type {HTMLElement} */ (ev.target).closest('[data-act="crGo"]')) ev.preventDefault();
  });
  cardEl.addEventListener('click', (ev) => {
    const t = /** @type {HTMLElement} */ (ev.target);
    if (!cur) return;
    const seg = /** @type {HTMLElement | null} */ (t.closest('.seg button'));
    if (seg) { setV('human', seg.dataset.v || ''); cur.saved = ''; paintNotes(); return; }
    const open = /** @type {HTMLElement | null} */ (t.closest('[data-open]'));
    if (open) { const id = open.dataset.open || ''; if (last && last.cards && last.cards.some((/** @type {any} */ x) => x.id === id)) leave(() => openCard(id)); return; }
    if (t.closest('[data-dec]')) { leave(decsOfCard); return; }
    const act = /** @type {HTMLElement | null} */ (t.closest('[data-act]'));
    if (act && act.dataset.act === 'back') { leave(closeCard); return; }
    if (act && act.dataset.act === 'save') { save(); return; }
    if (act && act.dataset.act === 'prompt') { showPrompt(); return; }
    if (act && act.dataset.act === 'run') { launch(); return; }
    if (act && act.dataset.act === 'credits') { launch(true); return; }
    if (act && act.dataset.act === 'toCredits') { crFormOpen(); return; }
    if (act && act.dataset.act === 'crGo') {
      // The second half of a double click would send what the first has just drawn anew.
      if (ev.detail < 2) void crFormGo();
      return;
    }
    if (act && ckf && /^chk/.test(act.dataset.act || '')) { void ckf.click(act.dataset.act); return; }
    if (act && act.dataset.act === 'crNo') { /** @type {HTMLElement} */ (cardEl.querySelector('.crform')).hidden = true; return; }
    if (act && act.dataset.act === 'firstGo') { firstGo(); return; }
    if (act && act.dataset.act === 'crHeldGo') { heldGo(); return; }
    if (act && act.dataset.act === 'crHeldShow') { openCredits(/** @type {HTMLElement} */ (cardEl.querySelector('.crheld')).dataset.job || ''); return; }
    if (act && act.dataset.act === 'show') { showRun(); return; }
    if (act && act.dataset.act === 'unpick') { unpick(); return; }
    if (act && act.dataset.act === 'answer') { answerCard(); return; }
    const note = /** @type {HTMLElement | null} */ (t.closest('[data-note]'));
    if (!note) return;
    const n = cur.notes;
    const a = note.dataset.note;
    if (a === 'take') { for (const [k, v] of Object.entries(cur.ext)) { cur.base[k] = v; setV(k, v); } cur.ext = {}; n.clash = []; n.upd = []; n.err = ''; }
    else if (a === 'mine') { for (const [k, v] of Object.entries(cur.ext)) cur.base[k] = v; cur.ext = {}; n.clash = []; n.upd = []; n.err = ''; }
    else if (a === 'ok') n.upd = [];
    else if (a === 'drop') { const then = n.leave; n.leave = null; if (then) then(); return; }
    else if (a === 'stay') n.leave = null;
    paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === (cur && cur.id)) : null);
    paintNotes();
  });

  const load = async () => {
    const r = await api('board');
    if (stopped) return;
    if (r && r.error) { if (r.error !== said) { said = r.error; host.log(`доска не прочитана: ${r.error}`); } last = { error: r.error, waves: r.waves }; } else last = r;
    draw();
    refreshPassport();
    refreshPhase();
    paintInbox();
    humanSoft();
    paintDecs();
    if (cur) { refreshCard(); growAll(); }
    // The panel is open again: the template in ctx.dataDir or the board files could have changed while the watch was off (t546).
    if (pv) loadPrompt();
  };

  /** The right column is visible while it has a visible panel: its own "Roadmap" goes into a tab, so the column is recounted. */
  const paintRight = () => { host.right.hidden = ![...host.right.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden); };
  /** @param {boolean} on @param {boolean} [save] */
  const setOpen = (on, save = true) => {
    open = on;
    if (!tab) panel.hidden = !on;
    paintRight();
    paintRow();
    if (save) api('setState', { open: on });
    if (on) { if (bv) bv.fresh(); load(); }
  };
  /** The panel goes into the column: under "Files" if they are there, otherwise first; visible if open. The Git list is below. */
  const toRight = () => {
    const files = host.right.querySelector('#plugin-files-panel');
    host.right.insertBefore(panel, files ? files.nextSibling : host.right.firstChild);
    panel.hidden = !open;
  };
  /** The panel moved: the column, the row on the left, the header button; card fields by the new width. */
  const moved = () => { paintRight(); paintRow(); paintFull(); if (cur) growAll(); resized(); };
  /** One column or two, by the width of the panel: the board is drawn anew when it changes. */
  const resized = () => { if (!stopped && bv && bv.size(panel.clientWidth) && open) draw(); };
  const watchSize = new ResizeObserver(resized);
  watchSize.observe(panel);
  /** Scroll of panel parts (t601): moving a node to another place resets scrollTop: remember before the move, restore when the panel is visible again. */
  const parts = [body, cardEl, promptEl, passEl, phaseEl, inboxEl, humanEl, notesEl, decsEl];
  const scrolls = () => parts.map((el) => el.scrollTop);
  const unscroll = (/** @type {number[]} */ s) => parts.forEach((el, i) => { if (s[i]) el.scrollTop = s[i]; });
  /** "Whole window" (t526): the panel goes into the tab "Roadmap · project"; if the tab exists, show it, there will not be a second. */
  // An open tab survives a window restart (t1106, like "Prompts" in t1103): the strip place and "active" are in the window localStorage for the project.
  // sid is permanent: in a multi-part layout the window finds the tab by it (findKey). If closed by hand, the entry is removed; stopping the plugin does not touch it.
  const SAVE_KEY = `kermach.roadmapTab:${host.project && host.project.path}`;
  /** @type {any} */
  let tabObj = null;
  let savedSig = '';
  const saveTab = () => {
    if (stopped || !tabObj || !tab) return;
    const sig = JSON.stringify({ pos: Number.isInteger(tabObj.pos) ? tabObj.pos : null, active: !!host.pages.isActive(tab.sid) });
    if (sig === savedSig) return;
    savedSig = sig;
    try { localStorage.setItem(SAVE_KEY, sig); } catch (e) { host.log(`вкладка не запомнена: ${e}`); }
  };
  /** @param {{ pos?: number, select?: boolean }} [o] */
  const openFull = (o = { select: true }) => {
    if (!host.pages) return;
    if (tab) { host.pages.show(tab.sid); return; }
    const sid = `roadmap:page`;
    const t = host.pages.addTab({
      sid, kind: 'roadmap', title: tabTitle(), icon: 'grid', color: TAB_COLOR,
      pos: Number.isInteger(o.pos) ? o.pos : o.select ? undefined : Infinity,
      focus: () => panel.focus({ preventScroll: true }),
      // The tab cross, "collapse" and stopping the plugin: the panel goes back to the column, the card input with it. No question: nothing is lost.
      close: () => {
        if (tab && tab.sid === sid) { const sc = scrolls(); tab = null; tabObj = null; toRight(); moved(); unscroll(sc); }
        if (!stopped) { savedSig = ''; try { localStorage.removeItem(SAVE_KEY); } catch {} }
        return true;
      },
    });
    tab = { sid };
    tabObj = t;
    const sc = scrolls();
    t.pane.appendChild(panel);
    panel.hidden = false;
    moved();
    if (o.select) host.pages.show(sid);
    unscroll(sc);
    saveTab();
  };
  const closeFull = () => { if (tab) host.pages.removeTab(tab.sid); };
  panel.querySelector('.rh')?.addEventListener('click', (ev) => {
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-act="newcard"]')) { newcardRun(); return; }
    if (!(/** @type {HTMLElement} */ (ev.target).closest('[data-act="full"]'))) return;
    if (tab) closeFull(); else openFull();
  });
  // A tab was dragged or made active: remember it.
  if (host.pages) host.onTerminals(saveTab);
  // The board in a tab: the row on the left shows the tab, not hides the panel.
  row.onclick = () => { if (tab && host.pages) host.pages.show(tab.sid); else setOpen(!open); };
  // The "Inbox" and "Check by a person" screens too (t685, t1644): closed ones under the list hide and come back at once.
  hideBox.addEventListener('change', () => { hideDone = hideBox.checked; api('setState', { hideDone }); draw(); paintInbox(); paintHuman(); });
  /**
   * "Compose a roadmap" (t519), "Use an existing one" and "Pick a file…" (t1603): the main part opens the tab. When the board appears, the watch sends it and the empty screen goes by itself.
   * @param {'compose' | 'adopt' | 'pickPlan'} [how]
   */
  /**
   * The reason for an openTask refusal in the window language (t1610): main.js and prompt.js give why { k, v } next to the Russian error. An unknown key uses error as it is.
   * @param {any} r the api answer
   */
  const whyOf = (r) => {
    const e = (r && r.error) || '?';
    const w = r && r.why;
    if (!w || !Object.hasOwn(WHY, w.k)) return e;
    return WHY[w.k](w.v && typeof w.v === 'object' ? w.v : {});
  };
  /** The task tab name in a refusal reason (t1818): main.js sends bag (compose, newcard, orch) and the Russian of; an unknown bag uses of as it is. @param {any} v */
  const whyTab = (v) => {
    const b = String((v && v.bag) || '');
    if (b === 'compose') return T('why.ofCompose', 'roadmap composing');
    if (b === 'newcard') return T('why.ofNewcard', 'new card');
    if (b === 'orch') return T('why.ofOrch', 'main session');
    return String((v && v.of) || '');
  };
  /** The first half of longFile (t1818): c is long or cmd, what is "prompt" or "task"; an old answer without c uses the Russian cause as it is. @param {any} v */
  const whyCause = (v) => {
    const what = v.what === 'промпт' ? T('why.whatPrompt', 'prompt') : T('why.whatTask', 'task');
    if (v.c === 'long') return T('why.causeLong', '{what} of {n} characters is longer than {max}', { what, n: v.n, max: v.max });
    if (v.c === 'cmd') return T('why.causeCmd', 'the core did not pass the {what} as an argument ({err})', { what, err: v.err });
    return String(v.cause || '');
  };
  /** @type {Record<string, (v: any) => string>} */
  const WHY = {
    noBoard: (v) => T('why.noBoard', 'no board yet: use “Compose a roadmap” first', v),
    hasBoard: (v) => T('why.hasBoard', 'the board already exists: folder {dir} is set up', v),
    opening: (v) => T('why.opening', 'the tab is already opening', v),
    noDaemon: (v) => T('why.noDaemon', 'the daemon did not answer whether the {of} tab is open: {e}', { ...v, of: whyTab(v) }),
    reconnecting: (v) => T('why.reconnecting', 'the {of} tab is already open: it is still reconnecting after a restart', { ...v, of: whyTab(v) }),
    tplRead: (v) => T('why.tplRead', 'task not read: {e}', v),
    tplNoHead: (v) => T('why.tplNoHead', '{file} has no “## ” heading: the task is empty', v),
    tplBlank: (v) => T('why.tplBlank', '{file} is empty after the “## ” heading: the task is empty', v),
    orchRead: (v) => T('why.orchRead', 'main session task not read: {e}', v),
    noSection: (v) => T('why.noSection', '{file} has no “## {head}” section', v),
    planMissing: (v) => T('why.planMissing', 'plan file not found: {file}', v),
    picking: (v) => T('why.picking', 'the file picker is already open', v),
    pickFail: (v) => T('why.pickFail', 'the file picker did not open: {e}', v),
    longFile: (v) => T('why.longFile', '{cause}, and the file for it was not written: {e}', { ...v, cause: whyCause(v) }),
    tabFail: (v) => T('why.tabFail', 'the tab did not open: {e}', v),
  };
  const composeRun = async (how = 'compose') => {
    if (comp.busy) return;
    comp.busy = true; comp.note = null; comp.how = how;
    draw();
    // The window language (t1429) is the language of the new board: main.js will write it into the passport when the agent creates it.
    const r = how === 'compose' ? await api('compose', T('composeTab', 'Roadmap · compose'), I18n.lang(), askFlag('compose'))
      : how === 'adopt' ? await api('adopt', T('adoptTab', 'Roadmap · ready plan'), I18n.lang())
        : await api('pickPlan', T('adoptTab', 'Roadmap · ready plan'), I18n.lang(), T('pickPlanTitle', 'Plan file'));
    comp.busy = false;
    if (stopped) return;
    // The picker window was cancelled: no tab and no line under the buttons.
    if (r && r.canceled) { draw(); return; }
    if (r && r.load) {
      flagAsk.compose = true;
      comp.note = { bad: true, text: T('composeLoad', 'The load flag is set (СТОП-НАГРУЗКА.txt in the project folder): the laptop is overloaded, and the tab starts one more claude. Click «Compose a roadmap» again to open it anyway') };
      host.log('составить роадмап: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      // The composing tab is already open (t568): its number is in the "composing…" line, the window goes to it.
      comp.sid = String(r.sid);
      comp.note = { bad: true, text: T('composeAlready', 'The composing tab is already open — showing it.') };
      host.pages.show(comp.sid);
    } else if (!r || r.error || !r.session) {
      comp.note = { bad: true, text: T('composeFail', 'Not opened: {why}', { why: whyOf(r) }) };
      host.log(`составить роадмап: не открыто: ${(r && r.error) || '?'}`);
    } else {
      comp.sid = String(r.session.sid);
      comp.note = { bad: false, text: T('composeOpened', 'The tab is open. Answer the agent there: the board will appear here once it creates the files.') };
    }
    draw();
  };
  /** "New card" (t818): the main part opens the tab. When the agent creates a card, the watch sends the board and the card appears by itself. */
  const newcardRun = async () => {
    if (nc.busy) return;
    nc.busy = true; nc.note = null;
    draw();
    const r = await api('newcard', T('newcardTab', 'Roadmap · new card'), askFlag('newcard'));
    nc.busy = false;
    if (stopped) return;
    if (r && r.load) {
      flagAsk.newcard = true;
      nc.note = { bad: true, text: T('newcardLoad', 'The load flag is set (СТОП-НАГРУЗКА.txt in the project folder): the laptop is overloaded, and the tab starts one more claude. Click the «New card» button again to open it anyway') };
      host.log('новая карта: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      // The new card tab is already open: the window goes to it, we do not open a second.
      nc.note = { bad: true, text: T('newcardAlready', 'The new card tab is already open — showing it.') };
      host.pages.show(String(r.sid));
    } else if (!r || r.error || !r.session) {
      nc.note = { bad: true, text: T('newcardFail', 'Not opened: {why}', { why: whyOf(r) }) };
      host.log(`новая карта: не открыто: ${(r && r.error) || '?'}`);
    } else {
      nc.note = { bad: false, text: T('newcardOpened', 'Tab opened. Describe the task to the agent: the card will appear here once it creates it.') };
    }
    // The line above the board has served after 10 s: the board is redrawn on every file edit, so the line must not hang until the window closes.
    clearTimeout(nc.timer);
    nc.timer = setTimeout(() => { nc.note = null; if (!stopped && open) draw(); }, 10000);
    draw();
  };
  /** "New main session" (t1423, D8): the start command without a result: the task "New session". If the tab is already open, go to it. */
  const orchRun = async () => {
    if (oc.busy) return;
    oc.busy = true; nc.note = null;
    draw();
    const r = await api('start', T('orchTab', 'Main session'), askFlag('orch'));
    oc.busy = false;
    if (stopped) return;
    if (r && r.load) {
      flagAsk.orch = true;
      nc.note = { bad: true, text: T('orchLoad', 'The load flag is set (СТОП-НАГРУЗКА.txt in the project folder): the laptop is overloaded, and the tab starts one more agent. Click the «New main session» button again to open it anyway') };
      host.log('главная сессия: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      nc.note = { bad: true, text: T('orchAlready', 'The main session tab is already open — showing it.') };
      host.pages.show(String(r.sid));
    } else if (!r || r.error || !r.session) {
      nc.note = { bad: true, text: T('orchFail', 'Not opened: {why}', { why: whyOf(r) }) };
      host.log(`главная сессия: не открыто: ${(r && r.error) || '?'}`);
    } else {
      nc.note = { bad: false, text: T('orchOpened', 'Main session tab opened: it will read the log and the board and write where we are.') };
    }
    clearTimeout(nc.timer);
    nc.timer = setTimeout(() => { nc.note = null; if (!stopped && open) draw(); }, 10000);
    draw();
  };
  orchBtn.addEventListener('click', () => { orchRun(); });
  // ——— A wave (t687) and selection (t688) ———
  const clearSel = () => { sel.phase = ''; sel.ids = new Set(); sel.anchor = ''; };
  /** Ctrl+click puts a card into or out of the selection; Shift+click is a range from anchor in phase row order. Another phase: the selection starts anew. @param {HTMLElement} c @param {boolean} shift @param {boolean} ctrl */
  const pick = (c, shift, ctrl) => {
    const phEl = /** @type {HTMLElement | null} */ (c.closest('.phase'));
    const ph = (phEl && phEl.dataset.phase) || '';
    const id = c.dataset.id || '';
    if (!ph || !id) return;
    if (sel.phase !== ph) { clearSel(); sel.phase = ph; }
    const order = phEl ? [...phEl.querySelectorAll('.card[data-id]')].map((e) => /** @type {HTMLElement} */ (e).dataset.id || '') : [];
    const a = order.indexOf(sel.anchor);
    const z = order.indexOf(id);
    if (shift && a >= 0 && z >= 0) {
      if (!ctrl) sel.ids = new Set();
      for (let i = Math.min(a, z); i <= Math.max(a, z); i++) sel.ids.add(order[i]);
    } else {
      if (sel.ids.has(id)) sel.ids.delete(id); else sel.ids.add(id);
      sel.anchor = id;
    }
    draw();
  };
  /** The wave button: free, all, sel start a new wave; stop works on the second click within 3 s; drop removes the row of a finished wave. @param {HTMLElement} btn */
  const waveClick = (btn) => {
    const mode = btn.dataset.wave || '';
    const wid = btn.dataset.wid || '';
    if (mode === 'credits') { crPhaseOpen(btn.dataset.ph || ''); return; }
    if (mode === 'stop') {
      if (stopAsk && stopAsk.id === wid && stopAsk.until > Date.now()) {
        stopAsk = null;
        api('waveStop', wid).then((/** @type {any} */ r) => { if (r && r.error) host.log(`волна: «стоп» не принят: ${r.error}`); });
      } else {
        stopAsk = { id: wid, until: Date.now() + 3000 };
        setTimeout(() => { if (stopAsk && stopAsk.id === wid) { stopAsk = null; if (!stopped && open) draw(); } }, 3100);
      }
      draw();
      return;
    }
    if (mode === 'drop') { api('waveDrop', wid); return; }
    // The roadmap check (t1437): "run anyway" is the same wave without the check; "remove" removes the check row.
    if (mode === 'checkDrop') { api('checkDrop', btn.dataset.ph || ''); return; }
    if (mode === 'force') {
      const ph = btn.dataset.ph || '';
      waveNote = null;
      host.log(`волна ${ph}: человек нажал «запускать всё равно»`);
      api('waveForce', ph).then((/** @type {any} */ r) => {
        if (stopped || !r || !r.error) return;
        waveNote = { phase: ph, text: T('wave.failAll', 'Wave not started: {why}', { why: r.error }) };
        host.log(`волна ${ph} («запускать всё равно») не запущена: ${r.error}`);
        draw();
      });
      return;
    }
    if (mode === 'resume') {
      const ph = btn.dataset.ph || '';
      waveNote = null;
      api('waveResume', wid).then((/** @type {any} */ r) => {
        if (stopped || !r || !r.error) return;
        waveNote = { phase: ph, text: T('wave.resumeFail', 'Wave not resumed: {why}', { why: r.error }) };
        host.log(`волна ${wid} не продолжена: ${r.error}`);
        draw();
      });
      return;
    }
    const ph = btn.dataset.ph || '';
    waveNote = null;
    const ids = (mode === 'sel' || mode === 'one') && sel.phase === ph ? [...sel.ids] : [];
    (mode === 'one' ? api('runOne', ids, ph) : api('wave', ph, mode, ids)).then((/** @type {any} */ r) => {
      if (stopped) return;
      // The roadmap check refusal (t1437): the errors and buttons are the check row under the phase (b.checks), we do not write a second line.
      if (r && r.error && Array.isArray(r.check)) { host.log(`волна в ${ph} (${mode}) не запущена: проверка роадмапа нашла ${r.check.length}`); draw(); return; }
      if (!r || r.error) {
        const why = (r && r.error) || '?';
        const skip = r && Array.isArray(r.skipped) ? r.skipped.map((/** @type {any} */ x) => `${x.id} — ${skipWhy(x)}`).join(', ') : '';
        waveNote = { phase: ph, text: why === 'нечего запускать' ? `${T('wave.nothing', 'Nothing to run')}${skip ? `: ${skip}` : ''}`
          : mode === 'one' ? T('wave.oneFail', 'Batch not started: {why}', { why }) : T('wave.failAll', 'Wave not started: {why}', { why }) };
        host.log(`волна в ${ph} (${mode}) не запущена: ${why}${skip ? `; ${skip}` : ''}`);
      } else if (mode === 'sel' || (mode === 'one' && ids.length)) clearSel();
      draw();
    });
  };
  /** A mouse frame (t688): from a press in the place of the phase cards; a move over 4 px is a frame, otherwise an ordinary click. Ctrl adds to the selected. */
  /** @type {null | { x: number, y: number, phase: string, base: Set<string>, on: boolean, el: HTMLElement | null }} */
  let band = null;
  /** When the frame ended: a click right after it is the end of the frame, not opening a card or collapsing. */
  let bandEnd = 0;
  body.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const t = /** @type {HTMLElement} */ (ev.target);
    const phEl = /** @type {HTMLElement | null} */ (t.closest('.phase'));
    if (!phEl || t.closest('.ph, button, select, .wave, .wnote')) return;
    const ph = phEl.dataset.phase || '';
    band = { x: ev.clientX, y: ev.clientY, phase: ph, base: (ev.ctrlKey || ev.metaKey) && sel.phase === ph ? new Set(sel.ids) : new Set(), on: false, el: null };
  });
  /** @param {MouseEvent} ev */
  const bandMove = (ev) => {
    if (!band || stopped) return;
    if (!(ev.buttons & 1)) { bandStop(); return; }
    if (!band.on && Math.abs(ev.clientX - band.x) + Math.abs(ev.clientY - band.y) <= 4) return;
    band.on = true;
    if (!band.el) { band.el = document.createElement('div'); band.el.className = 'band'; panel.appendChild(band.el); }
    const x1 = Math.min(band.x, ev.clientX), x2 = Math.max(band.x, ev.clientX), y1 = Math.min(band.y, ev.clientY), y2 = Math.max(band.y, ev.clientY);
    Object.assign(band.el.style, { left: `${x1}px`, top: `${y1}px`, width: `${x2 - x1}px`, height: `${y2 - y1}px` });
    if (sel.phase !== band.phase) { clearSel(); sel.phase = band.phase; }
    const ids = new Set(band.base);
    for (const e of body.querySelectorAll('.phase .card[data-id]')) {
      const el = /** @type {HTMLElement} */ (e);
      const inPhase = /** @type {HTMLElement | null} */ (el.closest('.phase'))?.dataset.phase === band.phase;
      const r = el.getBoundingClientRect();
      if (inPhase && r.left < x2 && r.right > x1 && r.top < y2 && r.bottom > y1) ids.add(el.dataset.id || '');
      el.classList.toggle('sel', inPhase && ids.has(el.dataset.id || ''));
    }
    sel.ids = ids;
  };
  const bandStop = () => {
    if (!band) return;
    const was = band;
    band = null;
    if (was.el) was.el.remove();
    if (was.on) { bandEnd = Date.now(); draw(); }
  };
  document.addEventListener('mousemove', bandMove);
  document.addEventListener('mouseup', bandStop);
  /** Esc clears the selection if input is not in a field and not in a terminal (xterm has its own textarea). @param {KeyboardEvent} ev */
  const onKey = (ev) => {
    if (ev.key !== 'Escape' || stopped || panel.hidden || body.hidden || (bv && bv.escape()) || !sel.ids.size) return;
    const t = /** @type {HTMLElement | null} */ (ev.target);
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    const a = document.activeElement;
    if (a && a !== document.body && !panel.contains(a)) return;
    clearSel();
    draw();
  };
  document.addEventListener('keydown', onKey);
  body.addEventListener('change', (ev) => {
    const s = /** @type {HTMLSelectElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('select[data-do="lim"]'));
    if (s) { api('setState', { maxRuns: Number(s.value) }); limDone(); }
    const g = /** @type {HTMLInputElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('input[data-do="bg"]'));
    if (g) { bgOn = g.checked; api('setState', { bg: bgOn }); }
    const ma = /** @type {HTMLSelectElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('select[data-do="magent"]'));
    if (ma) { mainAg = ma.value; api('setState', { mainAgent: mainAg }); }
    const mk = /** @type {HTMLSelectElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('select[data-do="mainask"]'));
    if (mk && Number(mk.value) > 0) { mainAsk = Number(mk.value); api('setState', { mainAskMin: mainAsk }); draw(); }
  });
  // The limit list is open (t722): a board event does not redraw it, or the list would close and reset focus. The t711 "Inbox" technique:
  // the deferred is drawn when focus left the list but not in the middle of a click.
  let drawLater = false;
  let bodyDown = false;
  // The limit list was closed by a choice or Escape (t755), while focus stayed on it: no need to wait for focus to leave, we draw, focus goes to the new list.
  // A click on the list or a key on it means it may have been opened again: wait again, as t722.
  /** @type {Element | null} */
  let limShut = null;
  const isLim = (/** @type {EventTarget | null} */ t) => !!t && !!/** @type {HTMLElement} */ (t).closest?.('select[data-do="lim"]') && body.contains(/** @type {Node} */ (t));
  const drawSoft = () => {
    const a = document.activeElement;
    const lim = isLim(a);
    if (a && a.tagName === 'SELECT' && body.contains(a) && !(lim && limShut === a)) { drawLater = true; return; }
    drawLater = false;
    draw();
    if (lim) { limShut = body.querySelector('select[data-do="lim"]'); /** @type {HTMLElement | null} */ (limShut)?.focus({ preventScroll: true }); }
  };
  const drawFlush = () => { if (drawLater && !bodyDown && open) drawSoft(); };
  const limDone = () => { const a = document.activeElement; limShut = isLim(a) ? a : null; setTimeout(drawFlush, 0); };
  body.addEventListener('focusout', (ev) => { if (isLim(ev.target)) limShut = null; setTimeout(drawFlush, 0); });
  body.addEventListener('pointerdown', (ev) => { bodyDown = true; if (isLim(ev.target)) limShut = null; });
  body.addEventListener('keydown', (ev) => { if (isLim(ev.target) && ev.key !== 'Escape') limShut = null; });
  body.addEventListener('keyup', (ev) => { if (ev.key === 'Escape' && isLim(ev.target)) limDone(); });
  body.addEventListener('click', (ev) => {
    if (Date.now() - bandEnd < 300) return;
    if (bv && bv.click(ev)) return;
    const wb = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-wave]'));
    if (wb) { if (!(/** @type {HTMLButtonElement} */ (wb)).disabled) waveClick(wb); return; }
    // t1522: the "credits · …" icon on a card row is a job in the "Credits" panel, it does not open the card.
    const crb = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-crb]'));
    if (crb) { ev.stopPropagation(); openCredits(crb.dataset.crb || ''); return; }
    // The phase report (t701).
    const rb = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-report]'));
    if (rb) { reportOpen(rb.dataset.report || ''); return; }
    const sb = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-sum]'));
    if (sb) { if (!sb.disabled) sumClick(sb); return; }
    // "Show" and "Stop" of the "In background" list (t1073); an error answer goes to the journal, the next board will fix the row.
    const bb = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-bg]'));
    if (bb) {
      const sid = /** @type {HTMLElement} */ (bb.closest('[data-bgsid]')).dataset.bgsid || '';
      const what = bb.dataset.bg === 'stop' ? 'bgStop' : 'bgShow';
      bb.disabled = true;
      api(what, sid).then((/** @type {any} */ r) => { if (r && r.error) { host.log(`в фоне: ${what} ${sid}: ${r.error}`); bb.disabled = false; } });
      return;
    }
    const pc = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-phcheck]'));
    if (pc) { pc.disabled = true; void api('phaseCheck', pc.dataset.phcheck); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('.lim, .wave, .wnote, .bgl')) return;
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="compose"]')) { composeRun(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="adopt"]')) { composeRun('adopt'); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="pickPlan"]')) { composeRun('pickPlan'); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="passport"]')) { openPassport(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="inbox"]')) { openInbox(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="human"]')) { openHuman(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="notes"]')) { openNotes(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="decs"]')) { openDecs(); return; }
    if (/** @type {HTMLElement} */ (ev.target).closest('[data-do="decsWrong"]')) { openDecs({ type: 'wrong', card: '', file: '' }); return; }
    const op = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-ophase]'));
    if (op) { openPhase(op.dataset.ophase || ''); return; }
    const to = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-do="toTab"]'));
    if (to) { host.pages.show(to.dataset.sid || ''); return; }
    const f = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-fold]'));
    const c = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.card[data-id]'));
    if (!f && c && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) { pick(c, ev.shiftKey, ev.ctrlKey || ev.metaKey); return; }
    if (!f && c) { openCard(c.dataset.id || ''); return; }
    // A click on an empty place of the board clears the selection (t688).
    if (!f && sel.ids.size) { clearSel(); draw(); return; }
    if (!f || !last || !last.phases) return;
    const id = f.dataset.fold || '';
    if (id.endsWith(':done')) folds.set(id, !folds.get(id));
    else {
      const ph = /** @type {HTMLElement} */ (f.closest('.phase'));
      folds.set(id, !ph.querySelector('.cards'));
    }
    draw();
  });
  // The window tabs changed (a new agent state, a tab closed): the main part checks the statuses of launched cards (t515).
  // One check per batch of redraws: the window draws the list on every terminal event.
  /** @type {any} */
  let syncTimer = null;
  if (typeof host.onTerminals === 'function') host.onTerminals(() => {
    if (stopped) return;
    // The composing tab closed, appeared or changed its title: redraw the "composing…" line (t568). Other events do not change the board.
    const ct = last && !last.error && !last.exists ? composeTab() : null;
    if (open && (ct ? `${ct.sid} ${ct.title}` : '') !== comp.shown) draw();
    if (!syncTimer) syncTimer = setTimeout(() => { syncTimer = null; if (!stopped) api('sync'); }, 300);
  });
  // ——— t1522: the "Phase to credits…" window (mockup, screen 2): over the board in the same panel ———
  const crEl = $('.rcrd');
  /** @type {any} */
  let crPlan = null;
  /** @param {string} ph */
  const crPhaseOpen = async (ph) => {
    const r = await api('creditsPlan', ph);
    if (!r || r.error) { host.log(`кредиты: окно фазы ${ph}: ${r ? r.error : 'нет ответа'}`); return; }
    crPlan = r;
    crPaint();
    body.hidden = true;
    crEl.hidden = false;
  };
  const crClose = () => { crEl.hidden = true; crPlan = null; body.hidden = false; drawSoft(); };
  /** Every row as it stands in the window: the tick, the model, the ceiling and the check command it was drawn with. */
  const crRows = () => [...crEl.querySelectorAll('tr[data-cid]')].map((tr) => {
    const [model, effort] = String(/** @type {HTMLSelectElement} */ (tr.querySelector('select')).value).split('|');
    const id = /** @type {HTMLElement} */ (tr).dataset.cid || '';
    const shown = crPlan.rows.find((/** @type {any} */ x) => x.id === id);
    return { id, model, effort, budget: String(/** @type {HTMLInputElement} */ (tr.querySelector('input[type=text]')).value).trim(), check: shown.check, checkNever: shown.checkNever,
      on: /** @type {HTMLInputElement} */ (tr.querySelector('input[type=checkbox]')).checked };
  });
  /** Marked rows with their model and ceiling. */
  const crPicked = () => crRows().filter((x) => x.on).map(({ on, ...x }) => x);
  /** The check command that goes with the job of a card, for the form of the card too. Main gives it as it is to be seen (main/shown-path.ts). @param {any} x */
  const crCheck = (x) => {
    const never = T('chk.st.bad', 'The app never runs such a command.');
    const none = x.checkNever ? never : T('chk.mark.none', 'no command');
    return `<div class="cmd${x.checkShown ? `" title="${esc(x.checkShown)}"` : ' none"'}><span class="k">${esc(T('cr.heldCheck', 'Check command'))}:</span> ${x.checkShown ? `<bdi dir="ltr">${esc(x.checkShown)}</bdi>` : `<span>${esc(none)}</span>`}</div>`
      + (x.checkShown && x.checkNever ? `<div class="why never">${esc(never)}</div>` : '');
  };
  const crSum = () => {
    const p = crPicked();
    const sum = p.reduce((a, x) => a + (Number(x.budget.replace(',', '.').replace('$', '')) || 0), 0);
    const v = /** @type {HTMLElement | null} */ (crEl.querySelector('[data-tile="sum"]'));
    if (v) v.textContent = crMoney(sum);
    const go = /** @type {HTMLButtonElement | null} */ (crEl.querySelector('[data-crp="go"]'));
    if (go) { go.textContent = I18n.n('roadmap.cr.goN', p.length, ['Add {n} task', 'Add {n} tasks', 'Add {n} tasks']); go.disabled = !p.length; }
    const s = /** @type {HTMLElement | null} */ (crEl.querySelector('[data-tile="sumS"]'));
    if (s) s.textContent = I18n.n('roadmap.cr.sumN', p.length, ['{n} card', '{n} cards', '{n} cards']);
  };
  /** @param {any[]} [kept] the rows before the plan was read again: what the person has set stays, a card that has come since is not marked */
  const crPaint = (kept) => {
    const r = crPlan;
    const nr = new Map(r.rows.map((/** @type {any} */ x, /** @type {number} */ i) => [x.id, i + 1]));
    const rows = r.rows.map((/** @type {any} */ x, /** @type {number} */ i) => {
      const dep = x.depends.length ? `<span class="dep"> · ${esc(T('cr.waits', 'waiting {n}', { n: x.depends.map((/** @type {string} */ d) => nr.get(d)).join(', ') }))}</span>` : '';
      const off = !!x.why;
      const was = kept && kept.find((k) => k.id === x.id);
      const set = was || x;
      return `<tr data-cid="${esc(x.id)}"${off ? ' class="off"' : ''}><td><input type="checkbox"${(kept ? was && was.on : !off) ? ' checked' : ''}></td><td>${i + 1}</td><td>${esc(x.id)}</td>`
        + `<td>${esc(x.title)}${dep}${off ? `<div class="why">${esc(x.why)}</div>` : ''}</td>`
        + `<td><select>${crOptions(set.model, set.effort)}</select></td><td><input type="text" value="${esc(set.budget)}" spellcheck="false"></td></tr>`
        + `<tr${off ? ' class="off"' : ''}><td colspan="6">${crCheck(x)}</td></tr>`;
    }).join('');
    const n = r.bar && r.bar.nearest;
    const nx = r.bar && r.bar.next;
    const hours = n ? Math.max(0, Math.round((Date.parse(`${n.expires}T23:59:59`) - Date.now()) / 3600000)) : 0;
    crEl.innerHTML = `<div class="ttl">${esc(T('cr.phaseHead', 'Phase {ph} on credits', { ph: r.phase }))}</div>`
      + `<div class="tx">${esc(T('cr.phaseText', '«Queued» cards in dependency order. Each goes as a separate «agent» task; the queue runs top to bottom. Kermach suggests the model, effort and cap — change them where needed.'))}</div>`
      + (r.rows.length ? `<div class="tw"><table><thead><tr><th></th><th>№</th><th>${esc(T('cr.colCard', 'card'))}</th><th>${esc(T('cr.colTitle', 'title'))}</th><th>${esc(T('cr.model', 'Model and effort'))}</th><th>${esc(T('cr.colBudget', 'cap'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="tx">${esc(T('cr.phaseEmpty', 'The phase has no «queued» cards.'))}</div>`)
      + '<div class="tiles">'
      + `<div class="tile"><div class="k">${esc(T('cr.tileSum', 'Sum of caps'))}</div><div class="v" data-tile="sum"></div><div class="s" data-tile="sumS"></div></div>`
      + `<div class="tile"><div class="k">${esc(T('cr.tileNear', 'Nearest grant'))}</div><div class="v">${n ? esc(crMoney(n.left)) : '—'}</div><div class="s">${n ? esc(T('cr.tileBurn', 'expires {date}, in {h} h', { date: crDate(n.expires), h: hours })) : esc(T('cr.tileNone', 'no grants'))}</div></div>`
      + `<div class="tile"><div class="k">${esc(T('cr.tileNext', 'Next'))}</div><div class="v">${nx ? esc(crMoney(nx.left)) : '—'}</div><div class="s">${nx ? esc(T('cr.tileNextS', 'until {date}', { date: crDate(nx.expires) })) : ''}</div></div>`
      + '</div>'
      + `<div class="tx">${esc(T('cr.phaseNote', 'Unchecked — «needs a human» cards, production and heavy probes: the reason is in the row. After the work the reviewer checks each card, as now.'))}</div>`
      + `<div class="err" hidden></div><div class="foot"><button type="button" class="btn" data-crp="no">${esc(T('cr.cancel', 'Cancel'))}</button><button type="button" class="btn pri" data-crp="go"></button></div>`;
    crSum();
  };
  crEl.addEventListener('change', () => crSum());
  crEl.addEventListener('input', () => crSum());
  crEl.addEventListener('click', async (ev) => {
    const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-crp]'));
    if (!b || b.disabled) return;
    if (b.dataset.crp === 'no') { crClose(); return; }
    // The second half of a double click would send what the first has just drawn anew.
    if (ev.detail > 1) return;
    b.disabled = true;
    const r = await api('creditsPhase', crPlan.phase, crPicked());
    if (!crPlan) return;
    if (r && r.moved) {
      const kept = crRows();
      crPlan = r.plan;
      crPaint(kept);
      const said = /** @type {HTMLElement} */ (crEl.querySelector('.err'));
      // A card that has left the queue meanwhile is not in the table any more, so it is named here.
      said.innerHTML = [T('cr.moved', 'Nothing was sent: the check command is a different one now ({ids}). Read it again.', { ids: r.moved.join(', ') }), ...r.fail.map((/** @type {any} */ x) => x.error)].map((x) => `<div>${esc(x)}</div>`).join('');
      said.hidden = false;
      return;
    }
    const err = /** @type {HTMLElement} */ (crEl.querySelector('.err'));
    if (r && r.error) { err.textContent = r.error; err.hidden = false; b.disabled = false; return; }
    host.log(`кредиты: фаза ${crPlan.phase} — заданий ${r.sent.length}: ${r.sent.map((/** @type {any} */ x) => `${x.card}→${x.id}`).join(', ')}`);
    if (!r.fail.length) { crClose(); return; }
    // The cards that have gone leave the table; the others stay as they were set, with the reason under it.
    const whys = r.fail.map((/** @type {any} */ x) => x.error.startsWith(`${x.id}:`) ? x.error : `${x.id}: ${x.error}`);
    host.log(`кредиты: не ушли — ${whys.join('; ')}`);
    const kept = crRows();
    crPlan = r.plan;
    crPaint(kept);
    const left = /** @type {HTMLElement} */ (crEl.querySelector('.err'));
    left.innerHTML = [T('cr.notSent', 'These did not go on credits:'), ...whys].map((x) => `<div>${esc(x)}</div>`).join('');
    left.hidden = false;
  });
  $('.crbar').addEventListener('click', () => openCredits());
  // An outside edit of the board files: the main part sent a new board.
  host.on('board', (/** @type {any} */ b) => {
    if (stopped || !b) return;
    // The result tab changed state (t1182): the old line under the phase ("is already being written") yields to "written" / "not written".
    const sumSt = (/** @type {any} */ x, /** @type {string} */ ph) => x && x.reports && x.reports[ph] ? x.reports[ph].sumSt : undefined;
    if (waveNote && sumSt(b, waveNote.phase) && sumSt(b, waveNote.phase) !== sumSt(last, waveNote.phase)) waveNote = null;
    last = b; if (open) drawSoft(); refreshPassport(); refreshPhase(); inboxSoft(); humanSoft(); notesSoft(); paintDecs(); if (!foundEl.hidden) paintFound(); if (cur) refreshCard(); if (pv) loadPromptSoon(); });
  // A hidden "done" card tab (t1060): the main part waited out the pause, the window closes it without a question; the screen is written by the daemon into .kermach/runs/<card>-<time>.log.
  host.on('runClose', (/** @type {any} */ x) => {
    const close = host.caps && host.caps.tabs && host.caps.tabs.closeSilently;
    for (const sid of x && Array.isArray(x.sids) ? x.sids : []) {
      if (typeof close !== 'function') { host.log(`фон: вкладку ${sid} закрыть нечем — нет term.close`); continue; }
      // Then a check, as for "Stop" (t703): a hidden tab is not in the strip, and without it the "In background" row would stay until the next change.
      const what = x.why === 'sum' ? `итог: вкладка ${sid}` : `фон: скрытая вкладка ${sid}`;
      Promise.resolve(close(String(sid))).then((/** @type {any} */ r) => { host.log(r && r.error ? `${what} не закрыта: ${r.error}` : `${what} закрыта — ${x.why === 'sum' ? 'итог записан' : 'карта готова'}`); if (!stopped) api('sync'); });
    }
  });
  // "Stop" in the "In background" list (t1073): the window closes the tab without a question, like kermach tab close --force; then a check: the row goes away.
  host.on('bgStop', (/** @type {any} */ x) => {
    const close = host.caps && host.caps.tabs && host.caps.tabs.closeSilently;
    for (const sid of x && Array.isArray(x.sids) ? x.sids : []) {
      if (typeof close !== 'function') { host.log(`в фоне: вкладку ${sid} закрыть нечем — нет term.close`); continue; }
      Promise.resolve(close(String(sid))).then((/** @type {any} */ r) => {
        host.log(r && r.error ? `в фоне: вкладка ${sid} не остановлена: ${r.error}` : `в фоне: вкладка ${sid} остановлена`);
        if (!stopped) api('sync');
      });
    }
  });
  // The "how long it runs" time in the "In background" list (t1073): once a minute only the labels are rewritten; the data arrive with the board by events.
  const bgClock = setInterval(() => { if (open) for (const e of body.querySelectorAll('[data-since]')) e.textContent = lasted(Number(/** @type {HTMLElement} */ (e).dataset.since) || 0); }, 60000);
  // A wave "stop" (t687): the main part named the tabs, the window closes them without a question, like term.close; the status "pause" will be set by sync.
  host.on('waveClose', (/** @type {any} */ x) => {
    const close = host.caps && host.caps.tabs && host.caps.tabs.closeSilently;
    for (const sid of x && Array.isArray(x.sids) ? x.sids : []) {
      if (typeof close !== 'function') { host.log(`волна: вкладку ${sid} закрыть нечем — нет term.close`); continue; }
      Promise.resolve(close(String(sid))).then((/** @type {any} */ r) => host.log(r && r.error ? `волна: вкладка ${sid} не закрыта: ${r.error}` : `волна: вкладка ${sid} закрыта по «стоп»`));
    }
  });

  labels();
  paintRow();
  api('lists').then((/** @type {any} */ l) => {
    if (stopped || !l || l.error || !Array.isArray(l.AGENTS)) return;
    // The main part before t576 does not send TUNE and READY: the built-in claude and codex stay.
    lists = { ...lists, ...l, TUNE: l.TUNE || lists.TUNE, READY: Array.isArray(l.READY) ? l.READY : null };
    if (cur) { paintOpts(); paintRun(); }
  });
  api('state').then((/** @type {any} */ s) => {
    if (stopped || !s || s.error) return;
    hideDone = !!s.hideDone;
    if (bgOn !== !!s.bg) { bgOn = !!s.bg; if (open) draw(); }
    if (typeof s.mainAgent === 'string' && s.mainAgent !== mainAg) { mainAg = s.mainAgent; if (open) draw(); }
    if (Array.isArray(s.mainAskChoices) && s.mainAskChoices.length) mainAskList = s.mainAskChoices.map(Number).filter((n) => n > 0);
    if (Number(s.mainAskMin) > 0 && Number(s.mainAskMin) !== mainAsk) { mainAsk = Number(s.mainAskMin); if (open) draw(); }
    if (s.open) setOpen(true, false);
  });
  const offLang = w.I18n ? w.I18n.onChange(() => { labels(); if (open) draw(); if (cur) { cardLabels(); refreshCard(); } if (pv) paintPrompt(); paintPassport(); paintPhase(); paintInbox(); humanSoft(); notesSoft(); if (dc) decsFrame(); }) : null;
  // The tab of the previous time goes to its place; if it was active, it is active again.
  /** @type {{ pos: number | null, active?: boolean } | null} */
  let wasTab = null;
  try { wasTab = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { wasTab = null; }
  if (wasTab && !tab) openFull({ pos: wasTab.pos === null ? undefined : wasTab.pos, select: !!wasTab.active });
  return () => {
    stopped = true;
    if (syncTimer) clearTimeout(syncTimer);
    if (pq.timer) clearTimeout(pq.timer);
    clearInterval(bgClock);
    watchSize.disconnect();
    document.removeEventListener('mousemove', bandMove);
    document.removeEventListener('mouseup', bandStop);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerup', ibUp);
    document.removeEventListener('pointercancel', ibUp);
    if (offLang) offLang();
    // Remove the tab before the panel: close returns the panel to the column, and it would go below together with the column.
    closeFull();
    row.remove();
    panel.remove();
    style.remove();
  };
}

if (typeof kermachPlugin === 'function') kermachPlugin(roadmapSetup);
