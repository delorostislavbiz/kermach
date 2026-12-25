// @ts-check
// Plugin "Roadmap" (t511), window part: a "Roadmap" row at the bottom of the left panel (host.side), a click opens the project board in the right panel.
// The data are the files .kermach\roadmap\ of the project (board.js, the FORMAT.md format next to it): the main part reads the board and watches the folder,
// an outside edit arrives as the board event, the panel redraws without reopening the window.
// A click on a card row opens the card across the whole panel (t512): fields are editable, "Save" writes only the touched fields into the file (board.update).
// If the card file was edited outside while it is open: untouched fields update, touched ones are not overwritten; the person sees a note and decides.
// "Show prompt" (t514) is the card prompt across the whole panel, read only: five labeled parts, the text is assembled by the main part (prompt.js) from files.
// "Run" (t515) is the card agent tab in the top strip, the first message is the same prompt; the card status then follows the tab (main.js, sync).
// The window calls sync on every change of the tab list: so "pause" arrives as soon as a tab is closed.
// A wave (t687): in the phase header "Independent", "All", "Selected"; the queue is led by the main part, the window draws the wave rows and card marks ("waits for a slot").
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
  'в очереди': { icon: '·', tone: 'muted', key: 'queue' },
  'в работе': { icon: '↻', tone: 'info', key: 'work' },
  'ждёт ответа': { icon: '?', tone: 'warn', key: 'ask' },
  'на проверке': { icon: '◐', tone: 'info', key: 'check' },
  'на ревью': { icon: '◉', tone: 'review', key: 'review' },
  'пауза': { icon: '‖', tone: 'muted', key: 'pause' },
  'готово': { icon: '✓', tone: 'ok', key: 'done' },
};
/** A "done" card that the checker is still checking (t1633, c.grading from main.js): the file does not change, the window shows "checking". */
const RM_GRADING = { icon: '◐', tone: 'info' };
/** A card is finished for the window: "done" and the check is over; the wave counts it the same way. @param {any} c */
const rmDone = (c) => c.status === 'готово' && !c.grading;
/** Card statuses at which work goes on for the card: a phase with such a card is expanded. */
const RM_ACTIVE = new Set(['в работе', 'ждёт ответа', 'на проверке', 'на ревью', 'пауза']);
/** Card body fields (board.js keys): the label; mono means monospaced, for paths and commands. */
const RM_TEXT = [
  { key: 'what', ru: 'что сделать' }, { key: 'why', ru: 'зачем' }, { key: 'files', ru: 'файлы', mono: true },
  { key: 'check', ru: 'как проверить', mono: true }, { key: 'notes', ru: 'особые указания' },
];
const RM_CLOSE = [
  { key: 'done', ru: 'что сделано', hint: 'заполнит агент при закрытии' },
  { key: 'proof', ru: 'доказательство', hint: 'вывод команды · коммит · файл и строка — появятся при закрытии' },
];
const RM_HUMAN = { 'без человека': 'no', 'нужен человек': 'yes' };
/** Work kinds (the kind field, prompt.md templates) → the label key in the dictionary. */
const RM_KIND = { 'сделать': 'do', 'ревью': 'review', 'разведка': 'scout' };
/** All card form fields: first the header keys, then the body. */
const RM_KEYS = ['status', 'agent', 'model', 'effort', 'human', ...RM_TEXT.map((f) => f.key), ...RM_CLOSE.map((f) => f.key)];
/** Passport sections (board.js PASSPORT keys) in FORMAT.md order: the label; mono means commands and paths. */
const RM_PASSPORT = [
  { key: 'transport', ru: 'транспорт и сервер' }, { key: 'tools', ru: 'инструменты проекта' },
  { key: 'check', ru: 'команда проверки и ожидаемый итог', mono: true }, { key: 'cache', ru: 'кэш после правки' },
  { key: 'disconnect', ru: 'обрыв соединения' }, { key: 'samples', ru: 'где образцы и канон' }, { key: 'keep', ru: 'что не трогать' },
  { key: 'required', ru: 'что ещё обязано быть, кроме зелёной проверки' }, { key: 'journal', ru: 'журнал' },
];

/** @param {any} host */
function roadmapSetup(host) {
  const w = /** @type {any} */ (window);
  const T = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => I18n.t(`roadmap.${k}`, ru, v);
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  /** The label of record d<N> (t833): the class and the label by type. @param {any} d */
  const dLabel = (d) => (d.type === 'тупик' ? ['dead', T('dDead', 'ТУПИК')] : d.type === 'договорённость' ? ['pact', T('dPact', 'ДОГОВОРЁННОСТЬ')]
    : d.type === 'паттерн' ? ['patt', T('dPatt', 'ПАТТЕРН')] : d.type === 'заметка' ? ['note', T('dNote', 'ЗАМЕТКА')] : ['', T('dDec', 'РЕШЕНИЕ')]);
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
    return [d.how === 'догадка' ? T('dGuess', 'догадка') : '', d.cancelled ? T('dCancelled', 'отменена {d}', { d: fmt(d.cancelled) }) : '',
      !d.cancelled && d.until && d.until < today ? T('dExpired', 'срок вышел {d}', { d: fmt(d.until) }) : '',
      d.repeats && d.repeats.length ? T('dRepeats', 'повторы: {list}', { list: d.repeats.join(', ') }) : '',
      d.wrong && d.wrong.length ? T('dWrong', 'неверна: {list}', { list: d.wrong.join(', ') }) : '', useMark(d, full)].filter(Boolean);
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
    const shut = n[3] ? ` · ${T('dUseN', 'не открывал {n}', { n: n[3] })}` : '';
    return (full ? T('dUse', 'отзывы: помогла {ok}, не пригодилась {no}, неверна {bad}', v) : T('dUseS', 'отзывы {ok}/{no}/{bad}', v)) + shut;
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
    /* Волна (t687): кнопки в заголовке фазы. t1132: имя и счёт — первая строка (имя с нулевой основой не выталкивает счёт),
       кнопки — всегда второй строкой и переносятся внутри рамки, на любой ширине панели. */
    #plugin-roadmap-panel .ph { flex-wrap: wrap; row-gap: 4px; padding-top: 4px; padding-bottom: 4px; box-sizing: border-box; }
    #plugin-roadmap-panel .ph .n { flex: 1 1 0; }
    #plugin-roadmap-panel .ph .grow { display: none; }
    #plugin-roadmap-panel .ph .wbtns { display: flex; flex-wrap: wrap; gap: 4px; flex: 1 0 100%; min-width: 0; }
    #plugin-roadmap-panel .ph .wbtns .wlabel { align-self: center; font-size: 11.5px; color: var(--muted); white-space: nowrap; }
    #plugin-roadmap-panel .ph .wbtns button { height: 22px; padding: 0 8px; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 4px; background: transparent; color: var(--text); font: inherit; font-size: 11.5px; white-space: nowrap; cursor: pointer; }
    #plugin-roadmap-panel .ph .wbtns button:hover:not(:disabled) { background: var(--hover); }
    #plugin-roadmap-panel .ph .wbtns button:disabled { color: var(--muted); opacity: .55; cursor: default; }
    #plugin-roadmap-panel .ph .seln { color: var(--rm-info); flex-shrink: 0; font-size: 11.5px; }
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
    /* t1098: «Сессий одновременно» и «В фоне» — одним блоком в рамке, как соседние .box. */
    #plugin-roadmap-panel .sess { display: flex; flex-direction: column; gap: 6px; padding: 6px 12px; }
    #plugin-roadmap-panel .sess { border-color: var(--accent, #21B568); }  /* t1631: рамка ярче соседних, цвет из темы */
    #plugin-roadmap-panel .sess .lim, #plugin-roadmap-panel .sess .bgl { padding: 0; }
    #plugin-roadmap-panel .sess .lim + .bgl { border-top: 1px solid var(--line, rgba(141,145,165,.14)); padding-top: 6px; }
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
    #plugin-roadmap-panel .crform .err, #plugin-roadmap-panel .rcrd .err { color: var(--rm-bad); font-size: 11.5px; }
    #plugin-roadmap-panel .rcrd { flex: 1; min-height: 0; overflow: auto; padding: 8px 8px 12px; display: flex; flex-direction: column; gap: 10px; }
    #plugin-roadmap-panel .rcrd .ttl { font-weight: 600; color: var(--text); }
    #plugin-roadmap-panel .rcrd .tw { overflow-x: auto; }
    #plugin-roadmap-panel .rcrd table { border-collapse: collapse; width: 100%; font-size: 12px; }
    #plugin-roadmap-panel .rcrd td, #plugin-roadmap-panel .rcrd th { padding: 4px 6px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); text-align: left; vertical-align: middle; }
    #plugin-roadmap-panel .rcrd th { color: var(--muted); font-weight: 500; font-size: 11px; }
    #plugin-roadmap-panel .rcrd tr.off td { color: var(--muted); }
    #plugin-roadmap-panel .rcrd .why { color: var(--rm-warn); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .dep { color: var(--muted); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .tiles { display: flex; flex-wrap: wrap; gap: 8px; }
    #plugin-roadmap-panel .rcrd .tile { flex: 1 1 140px; min-width: 0; padding: 8px 10px; border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: 6px; }
    #plugin-roadmap-panel .rcrd .tile .k { color: var(--muted); font-size: 11px; }
    #plugin-roadmap-panel .rcrd .tile .v { font-weight: 600; font-size: 14px; margin-top: 2px; }
    #plugin-roadmap-panel .rcrd .tile .s { color: var(--muted); font-size: 11px; margin-top: 2px; }
    #plugin-roadmap-panel .rcrd .foot { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    #plugin-roadmap-panel .card.done-row .tt { color: var(--text); }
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
    #plugin-roadmap-panel .empty button { height: 32px; padding: 0 18px; border: 0; border-radius: 6px; background: var(--accent); color: var(--on-accent, #fff); font: inherit; font-weight: 600; cursor: pointer; }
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
    /* Две кнопки переносятся вместе: «Сохранить» не уходит на строку одна. */
    #plugin-roadmap-panel .cbar .cbtns { display: flex; gap: 6px; margin-left: auto; }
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
      #plugin-roadmap-panel .card:not(.done-row) { flex-wrap: wrap; row-gap: 1px; padding-top: 4px; padding-bottom: 4px; }
      #plugin-roadmap-panel .card:not(.done-row) .meta { flex-basis: 100%; margin-left: 0; padding-left: 26px; white-space: normal; }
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

  const statusWord = (/** @type {string} */ s) => { const m = got(RM_STATUS, s); return m ? T(`st.${m.key}`, s) : s; };
  /** The card status word for display (t1633): "done" on a check shows "checking". @param {any} c */
  const shownWord = (c) => (c.grading ? T('st.grading', 'проверяется') : statusWord(c.status));
  /** The sum of the card check prices (t1633). @param {{ sum: number }} g */
  const costText = (g) => `$${(Number(g.sum) || 0).toFixed(2).replace('.', ',')}`;
  const phaseWord = (/** @type {string} */ s) => T(`ph.${s === 'идёт' ? 'run' : s === 'готова' ? 'done' : 'plan'}`, s);
  /** The phase is done (t513, FORMAT.md): with signs, when all are checked; with no signs, by the status in the file. @param {any} f */
  const phDone = (f) => (f.criteria && f.criteria.length ? !!f.ready : f.status === 'готова');
  /** The phase status for display: "done" only by phDone; if the file says "done" but not all signs are checked, "in progress". The file does not change. @param {any} f */
  const phStatus = (f) => (phDone(f) ? 'готова' : f.status === 'готова' ? 'идёт' : f.status);
  const HEALTH = { 'зелёный': ['g', 'zel', 'зелёная'], 'жёлтый': ['y', 'zhel', 'жёлтая'], 'красный': ['r', 'kras', 'красная'] };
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
    return m < 60 ? T('bgl.min', '{m} мин', { m }) : T('bgl.hour', '{h} ч {m} мин', { h: Math.floor(m / 60), m: m % 60 });
  };
  /** The state word of an "In background" row: st from the main part is work, wait, done, error, start. @param {string} st */
  const bgWord = (st) => (st === 'work' ? T('bgl.work', 'работает') : st === 'wait' ? T('bgl.wait', 'ждёт ответа') : st === 'ask' ? T('bgl.wait', 'ждёт ответа')
    : st === 'stuck' ? T('bgl.wait', 'ждёт ответа') : st === 'done' ? T('bgl.done', 'закончил')
    : st === 'askmain' ? T('bgl.askMain', 'ждёт главную сессию')
    : st === 'doneask' ? T('bgl.doneAsk', 'карта готова, агент спрашивает')
    : st === 'error' ? T('bgl.error', 'упал') : T('bgl.start', 'запускается'));
  /** The "In background" section (t1073): a row per hidden tab, buttons by tab number. @param {any[]} rows */
  const bgHtml = (rows, revs = [], grades = []) => {
    /** The card check state (t1633): main.js gradeRows. @param {any} g */
    const gradeWord = (g) => (g.st === 'run' ? T('bgl.gradeRun', 'проверяет')
      : g.st === 'queue' ? T('bgl.gradeQueue', 'ждёт места · впереди: {n}', { n: g.ahead || 0 })
        : g.st === 'limit' ? T('bgl.gradeLimit', 'ждёт сброса лимита · до {t}', { t: when(g.until) })
          : g.st === 'retry' ? T('bgl.gradeRetry', 'повтор в {t}', { t: when(g.until) })
            : g.st === 'load' ? T('bgl.gradeLoad', 'ждёт снятия флага нагрузки')
              : g.st === 'send' ? T('bgl.gradeSend', 'замечания ждут вкладку агента') : bgWord('start'));
    // The card checker (t1633): claude -p without a tab: a row without buttons, there is nowhere to bring them.
    const gr = grades.map((/** @type {any} */ g) => `<div class="bgr gr" data-grade="${esc(g.card)}">`
      + `<span class="bn"><b>${esc(g.card)}</b> ${esc(g.title || '')} · ${esc(T('bgl.gradeWho', 'проверяющий'))} · ${esc(T('bgl.revRound', 'круг {n} из {m}', { n: g.round, m: g.rounds }))}</span>`
      + `<span class="bm">${esc(T('bgl.revWho', 'claude {model}, только читает', { model: g.model }))}</span>`
      + `<span class="bs ${g.st === 'run' ? 'work' : 'wait'}">${esc(gradeWord(g))}</span><span class="bt" data-since="${Number(g.since) || 0}">${esc(lasted(Number(g.since) || 0))}</span></div>`).join('');
    /** The effort in the card is written in Russian: shown as a word of the window language, like the card field. @param {any} r */
    const ame = (r) => { const e = r.effort && got(lists.EFFORT, r.effort); return [r.agent, r.model, e ? T(`eff.${e.key}`, r.effort) : r.effort].filter(Boolean).join(' '); };
    const head = `<div class="bgl-h" title="${esc(T('bgl.title', 'Агенты в скрытых вкладках проекта. Сколько их — на кнопке «в фоне: N» рядом с «+» над вкладками'))}">${esc(T('bgl.cap', 'В фоне'))}</div>`;
    // A roadmap or phase check (t1571): claude -p without a tab: a row without buttons, it goes away when the round ends.
    const rv = revs.map((/** @type {any} */ v) => `<div class="bgr rv" data-review="${esc(v.phase || 'roadmap')}">`
      + `<span class="bn">${esc(v.kind === 'phase' ? T('bgl.revPhase', 'Проверка фазы {ph}', { ph: v.phase }) : T('bgl.revRoadmap', 'Проверка роадмапа'))}`
      + ` · ${esc(T('bgl.revRound', 'круг {n} из {m}', { n: v.round, m: v.rounds }))} · ${esc(T('bgl.revSince', 'идёт с {t}', { t: when(Number(v.since) || 0) }))}</span>`
      + `<span class="bm">${esc(T('bgl.revWho', 'claude {model}, только читает', { model: v.model }))}</span>`
      + `<span class="bs ${v.load ? 'wait' : 'work'}">${esc(v.load ? T('bgl.gradeLoad', 'ждёт снятия флага нагрузки') : bgWord('work'))}</span><span class="bt" data-since="${Number(v.since) || 0}">${esc(lasted(Number(v.since) || 0))}</span></div>`).join('');
    if (!rows.length && !rv && !gr) return `<div class="bgl">${head}<div class="bgl-e">${esc(T('bgl.empty', 'в фоне никого'))}</div></div>`;
    return `<div class="bgl">${head}${rv}${gr}${rows.map((r) => `<div class="bgr" data-bgsid="${esc(r.sid)}">`
      + `<span class="bn">${r.card ? `<b>${esc(r.card)}</b> ` : ''}${esc(r.title || r.sid)}</span>`
      + `<span class="bm" title="${esc(ame(r))}">${esc(ame(r))}</span>`
      + `<span class="bs ${esc(r.st)}"${r.st === 'stuck' ? ` title="${esc(T('bgl.stuckTitle', 'Агент замолчал, а открытого «## Вопрос» в карте нет: похоже, застрял. Посмотрите вкладку — «Показать»'))}" style="--rm-note:${esc(JSON.stringify(` — ${T('bgl.noQuestion', 'вопроса нет')}`))}"` : r.st === 'ask' ? ` title="${esc(T('bgl.askTitle', 'Карта ждёт вашего ответа: откройте карту и ответьте в поле'))}"` : r.st === 'askmain' ? ` title="${esc(T('bgl.askMainTitle', 'Вопрос карты к главной сессии: она ответит сама. Вам он придёт, если главной нет, она не ответит за {min} мин или передаст его вам', { min: mainAsk }))}"` : r.st === 'doneask' ? ` title="${esc(T('bgl.doneAskTitle', 'Карта готова, но агент что-то спрашивает во вкладке. «Показать» — посмотреть и ответить, «Остановить» — закрыть вкладку'))}"` : ''}>${esc(bgWord(r.st))}</span><span class="bt" data-since="${Number(r.since) || 0}">${esc(lasted(Number(r.since) || 0))}</span>`
      + `<button type="button" class="btn" data-bg="show">${esc(T('show', 'Показать'))}</button>`
      + `<button type="button" class="btn" data-bg="stop" title="${esc(T('bgl.stopTitle', 'Остановить агента и закрыть его вкладку, без вопроса — как kermach tab close --force'))}">${esc(T('bgl.stop', 'Остановить'))}</button></div>`).join('')}</div>`;
  };

  const labels = () => {
    /** @type {HTMLElement} */ (row.lastElementChild).textContent = I18n.t('plugin.roadmap', 'Роадмап');
    row.title = T('sideTitle', 'Роадмап проекта: фазы и карты из папки .kermach\\roadmap');
    $('.rh .t b').textContent = I18n.t('plugin.roadmap', 'Роадмап');
    $('.rh .t span').textContent = ` · ${host.project.name || ''}`;
    $('.rh .t').title = host.project.path;
    $('.hd span').textContent = T('hideDone', 'скрыть сделанное');
    findBox.placeholder = T('find.ph', 'Поиск: номер или слова');
    findBox.title = T('find.title', 'Карты и записи — по номеру, заголовку и тексту. Ctrl+F — сюда, Esc — очистить');
    if (!foundEl.hidden) paintFound();
    $('[data-act="newcard"]').title = T('newcardTip', 'Новая карта — откроется вкладка Claude: агент спросит, что сделать, изучит проект и предложит карту');
    orchBtn.title = T('orchTip', 'Новая главная сессия — откроется вкладка Claude: она прочитает журнал и доску, скажет, где мы и что дальше');
    paintFull();
    if (tab) host.pages.setTab(tab.sid, { title: tabTitle() });
  };
  const tabTitle = () => `${I18n.t('plugin.roadmap', 'Роадмап')} · ${host.project.name || ''}`;
  /** The header button: in the column it is "whole window", in the tab "collapse". A core without host.pages has no button. */
  const paintFull = () => {
    const b = $('[data-act="full"]');
    b.hidden = !host.pages;
    b.innerHTML = ICON(tab ? I_SHRINK : I_FULL);
    b.title = tab ? T('fullBack', 'Свернуть в колонку справа') : T('full', 'Во всё окно — доска вкладкой в верхней полосе');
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
    const txt = j.status === 'в очереди' ? T('cr.queued', 'кредиты · в очереди')
      : j.status === 'идёт' ? T('cr.going', 'кредиты · идёт · {cost}', { cost: money(j.cost) })
        : j.status === 'не прошло' ? T('cr.failed', 'кредиты · не прошло: {why}', { why: String(j.result || '').slice(0, 80) })
          : T('cr.passed', 'кредиты · прошло · {cost}', { cost: money(j.cost) });
    const cls = j.status === 'идёт' ? ' run' : j.status === 'не прошло' ? ' bad' : '';
    return `<span class="crb${cls}" data-crb="${esc(j.id)}" title="${esc(T('cr.badgeTitle', 'Задание {id} плагина «Кредиты» — открыть в панели', { id: j.id }))}">${esc(txt)}</span>`;
  };
  const cardRow = (c, byId, pick = false) => {
    const m = c.grading ? RM_GRADING : got(RM_STATUS, c.status) || RM_STATUS['в очереди'];
    let meta = shownWord(c);
    let tone = '';
    // A draft of a far phase (t1325, the "draft" field set to yes): the "all" and "independent" waves do not take it until "How to check" is filled in on the check.
    if (c.status !== 'готово' && String((c.extra && c.extra.draft) || '').trim().toLowerCase() === 'да') meta += ` · ${T('draft', 'черновик')}`;
    // The place in a wave (t687): "waits for a slot" before the start; "tab closed, card not done" and "not launched" after.
    const wi = wItems.get(c.id);
    if (wi && wi.st === 'closed' && c.status !== 'готово') { meta += ` · ${T('wave.closed', 'вкладка закрыта, карта не готова')}`; tone = ' warn'; }
    if (wi && wi.st === 'fail') { meta += ` · ${T('wave.fail', 'не запущена: {why}', { why: wi.why })}`; tone = ' warn'; }
    // Launched by the button while it waited in a wave (t728): the wave "stop" will not close its tab.
    if (wi && wi.manual && wi.st === 'run' && ['в работе', 'ждёт ответа'].includes(c.status)) meta += ` · ${T('wave.manual', 'запущена вручную')}`;
    if (c.status === 'в очереди') {
      const wait = c.depends.filter((/** @type {string} */ d) => { const x = byId.get(d); return !x || !rmDone(x); });
      if (wait.length) meta += ` · ${T('waits', 'ждёт {ids}', { ids: wait.join(', ') })}`;
      else if (wi && wi.st === 'file') meta += ` · ${T('wave.file', 'ждёт файл: {id}', { id: wi.why })}`;
      else if (wi && wi.st === 'load') meta += ` · ${T('wave.load', 'ждёт: флаг нагрузки')}`;
      else if (wi && wi.st === 'slot') meta += ` · ${T('wave.slot', 'ждёт места')}`;
    } else {
      if (c.agent) meta += ` · ${c.agent}`;
      // "Done" is closed from the file (t537): the file time after git clone is the same for all, with no closed there is no time.
      // Launched by the button (t515): the launch time from the bag; otherwise no time (t605): the file edit time after git clone is false.
      const t = c.status === 'готово' ? when(stampAt(c.closed)) : when(c.run && c.run.started ? c.run.started : 0);
      if (t) meta += ` · ${t}`;
    }
    // t2019: a question to the main session has a calm color and the words "waits for the main session"; orange is only for a question to the person.
    if (c.status === 'ждёт ответа') tone = c.askMain ? ' info' : ' warn';
    if (c.status === 'ждёт ответа' && c.askMain) meta = meta.replace(shownWord(c), T('bgl.askMain', 'ждёт главную сессию'));
    // #425: the question the agent itself shows in its tab, in its own words.
    if (c.askScreen) meta += ` · ${c.askScreen}`;
    // t1633: the price of a finished check is the word "estimate": on a subscription no money is charged.
    if (c.gradeCost && !c.grading) meta += ` · ${T('gradeCost', 'проверка ≈{cost}, оценка', { cost: costText(c.gradeCost) })}`;
    // t1215 (d333): the "waits for an answer" or "done" line did not reach the tab that called kermach roadmap run: say so here.
    if (c.untold) { meta += ` · ⚠ ${T('untold', 'некому сообщить')}`; tone = ' warn'; }
    const on = pick && sel.ids.has(c.id) ? ' sel' : '';
    return `<div class="card${on}" data-id="${esc(c.id)}"><span class="si ${c.askMain && c.status === 'ждёт ответа' ? 'info' : m.tone}">${esc(m.icon)}</span><span class="num">${esc(c.id)}</span>`
      + `<span class="tt">${esc(c.title || c.id)}</span>${crBadge(c)}<span class="meta${tone}"${c.untold ? ` title="${esc(T('untoldHint', 'Строка «[Роадмап]» об этой карте не дошла до вкладки, из которой её запустили ({why}), и ушла уведомлением Windows. Откройте карту — пометка снимется; снимется и после следующего сообщения в ту вкладку', { why: c.untold }))}"` : ''}>${esc(meta)}</span></div>`;
  };

  /** A live composing tab in this window (t568): the number is from the board (the main part bag) or from the compose answer. @returns {any} */
  const composeTab = () => {
    const ids = [last && last.compose && last.compose.sid, comp.sid].filter(Boolean);
    if (!ids.length) return null;
    return host.terminals().find((/** @type {any} */ t) => t.alive && ids.includes(t.sid)) || null;
  };
  /** The "composing…" line on an empty screen while there is no board (screen 02, t583): a click goes to the tab. @param {any} t */
  const composeLine = (t) => `<div class="box inbox composing" data-do="toTab" data-sid="${esc(t.sid)}"><span class="spin"></span><span>${esc(T('composing', 'составляется…'))}</span>`
    + `<span class="grow"></span><span class="ctab">${esc(T('composingTab', 'вкладка «{title}»', { title: t.title || '' }))}</span></div>`;

  /** Passport sections without text: an empty heading or no section in the file at all. @param {any} p */
  const passEmpty = (p) => RM_PASSPORT.filter((s) => { const x = got(p.sections, s.key); return !x || x.empty; }).length;
  /** @param {any} p */
  const passBadge = (p) => {
    const n = passEmpty(p);
    return n ? `<span class="badge warn">${esc(I18n.n('roadmap.passEmpty', n, ['{n} раздел не заполнен', '{n} раздела не заполнены', '{n} разделов не заполнено']))}</span>`
      : `<span class="badge">${esc(T('passFull', 'заполнен'))}</span>`;
  };
  /** A card in "Inbox": without a phase or with a phase that is not on the board (board.read puts such a one in the inbox too). @param {any} c */
  const inInbox = (c) => !c.phase || (!!last && Array.isArray(last.inbox) && last.inbox.includes(c.id));
  /** Open "Inbox" cards (t516), new on top, as on screen 11. @returns {any[]} */
  const inboxCards = () => {
    if (!last || !Array.isArray(last.cards) || !Array.isArray(last.inbox)) return [];
    const ids = new Set(last.inbox);
    return last.cards.filter((/** @type {any} */ c) => ids.has(c.id) && c.status !== 'готово').reverse();
  };

  /**
   * Wave buttons in the phase header (t687): the phase is not done and has a card "in queue". "Selected" is inactive while nothing is selected in this phase.
   * @param {any} f @param {any[]} cards @param {number} nsel
   */
  const waveButtons = (f, cards, nsel) => {
    if (phDone(f) || !cards.some((c) => c.status === 'в очереди')) return '';
    const b = (/** @type {string} */ mode, /** @type {string} */ text, /** @type {string} */ title, off = false) =>
      `<button type="button" data-wave="${mode}" data-ph="${esc(f.id)}" title="${esc(title)}"${off ? ' disabled' : ''}>${esc(text)}</button>`;
    return `<span class="wbtns"><span class="wlabel">${esc(T('wave.label', 'Волна:'))}</span>${b('free', T('wave.free', 'Независимые'), T('wave.freeTitle', 'Запустить независимые: карты «в очереди», у которых все зависимости готовы'))}`
      + b('all', T('wave.all', 'Все'), T('wave.allTitle', 'Запустить все карты фазы «в очереди»: у кого зависимости не готовы — ждут и стартуют сами'))
      + b('sel', nsel ? T('wave.selN', 'Выделенные · {n}', { n: nsel }) : T('wave.sel', 'Выделенные'), T('wave.selTitle', 'Запустить выделенные карты. Выделить: Ctrl+щелчок, Shift+щелчок, рамка мышью; снять — Esc'), !nsel)
      // t703: a batch by one agent: the selected cards, and with no selection the phase cards "in queue", up to 5.
      + b('one', T('wave.one', 'Одним агентом'), T('wave.oneTitle', 'Выполнить одним агентом: один промпт и одна вкладка на до 5 карт «в очереди» по порядку — выделенные, а без выделения карты фазы. Карта, которую агент не взял, после закрытия вкладки вернётся в очередь'))
      // t1522: the "Credits" plugin exists: the phase cards as jobs in the depends order.
      + (last && last.creditsBar ? `<span class="wlabel">·</span>${b('credits', T('cr.phase', 'Фазу на кредиты…'), T('cr.phaseTitle', 'Положить карты фазы «в очереди» на кредиты: каждая — отдельное задание «агент», по порядку зависимостей. Сначала окно — что уйдёт и сколько стоит'))}` : '')
      + '</span>';
  };
  /**
   * The phase report (t701): for a phase where all cards are done and the file is assembled: "Report" (a document) and "Result by agent". If the result is already appended: the "Result again" button.
   * @param {any} f @param {any} b
   */
  const reportButtons = (f, b) => {
    const r = b.reports && b.reports[f.id];
    if (!r) return '';
    return `<span class="wbtns"><button type="button" data-report="${esc(f.id)}" title="${esc(T('report.openTitle', 'Отчёт фазы: что сделано и чем доказано по каждой карте, записи фазы — {file}', { file: r.file }))}">${esc(T('report.open', 'Отчёт'))}</button>`
      + `<button type="button" data-sum="${esc(f.id)}" title="${esc(T('report.sumTitle', 'Агент дописывает в отчёт вывод простыми словами и записи, которые пригодятся в других проектах'))}">${esc(r.sum ? T('report.sumAgain', 'Итог заново') : T('report.sum', 'Итог агентом'))}</button></span>`;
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
    if (o && o.error) { waveNote = { phase: ph, text: T('report.openFail', 'Отчёт не открылся: {why}', { why: o.error }) }; host.log(`отчёт ${ph}: не открылся: ${o.error}`); draw(); }
  };
  /** The line under a phase by the result tab state (t1182). @param {string} st */
  const sumWord = (st) => st === 'done' ? T('report.sumDone', 'Итог записан — раздел в конце отчёта')
    : st === 'lost' ? T('report.sumLost', 'Итог не записан: вкладку закрыли')
      : T('report.sumOpened', 'Агент пишет итог во вкладке: раздел появится в конце отчёта');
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
        waveNote = { phase: ph, text: T('report.sumLoad', 'Стоит флаг нагрузки (СТОП-НАГРУЗКА.txt в папке проекта): ноутбук перегружен, итог запустит ещё один claude. Нажмите «Итог агентом» ещё раз, чтобы запустить всё равно') };
        host.log(`итог ${ph}: стоит флаг нагрузки — показано предупреждение`);
      } else if (!r || r.error) {
        waveNote = { phase: ph, text: T('report.sumFail', 'Итог не запущен: {why}', { why: (r && r.error) || '?' }) };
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
    const WHY = { human: T('wave.why.human', 'нужен человек'), inbox: T('wave.why.inbox', 'во «Входящих»'), running: T('wave.why.running', 'уже запущена'),
      wave: T('wave.why.wave', 'уже в другой волне'), phase: T('wave.why.phase', 'не в этой фазе'), agent: T('wave.why.agent', 'другой агент'),
      draft: T('wave.why.draft', 'черновик') };
    // Skips of the continuation of an interrupted wave (t1422).
    Object.assign(WHY, { changed: T('wave.why.changed', 'изменена после остановки'), gone: T('wave.why.gone', 'карты нет на доске') });
    return got(WHY, x.why) || x.why;
  };
  /** A wave row in a phase (t687): a letter and a kind, "running · N of M" / "finished" / "stopped by a person · time", a bar, skips and closed tabs. @param {any} wv */
  const waveLine = (wv) => {
    const mode = got({ free: T('wave.mode.free', 'независимые'), all: T('wave.mode.all', 'все'), sel: T('wave.mode.sel', 'выделенные') }, wv.mode) || wv.mode;
    const st = wv.state === 'run' ? T('wave.run', 'идёт · {done} из {all}', { done: wv.done, all: wv.all })
      : wv.state === 'stopped' ? T('wave.stopped', 'остановлена человеком · {at}', { at: when(wv.ended) })
        : T('wave.done', 'завершена · {done} из {all}', { done: wv.done, all: wv.all });
    const sure = !!stopAsk && stopAsk.id === wv.id && stopAsk.until > Date.now();
    const btn = wv.state === 'run'
      ? `<button type="button" data-wave="stop" data-wid="${esc(wv.id)}" class="${sure ? 'sure' : ''}" title="${esc(T('wave.stopTitle', 'Остановить волну: новых запусков не будет, вкладки карт, которые открыла волна, закроются. Запущенные вручную останутся.'))}">${esc(sure ? T('wave.stopSure', 'точно остановить?') : `■ ${T('wave.stop', 'стоп')}`)}</button>`
      : `<button type="button" data-wave="drop" data-wid="${esc(wv.id)}" title="${esc(T('wave.dropTitle', 'Убрать строку волны'))}">${esc(T('wave.drop', 'убрать'))}</button>`;
    let html = `<div class="wave ${esc(wv.state)}" data-wid="${esc(wv.id)}"><div class="wl"><b>${esc(T('wave.name', 'Волна {letter}', { letter: wv.letter }))}</b>`
      + `<span class="ws">${esc(`${mode} · ${st}`)}</span><span class="grow"></span>${btn}</div>`;
    if (wv.state === 'run') html += `<div class="bar"><i style="width:${wv.all ? Math.round((wv.done / wv.all) * 100) : 0}%"></i></div>`;
    const skip = (Array.isArray(wv.skipped) ? wv.skipped : []).map((/** @type {any} */ x) => `${x.id} — ${skipWhy(x)}`);
    if (skip.length) html += `<div class="wx">${esc(T('wave.skipped', 'пропущены: {list}', { list: skip.join(', ') }))}</div>`;
    const closed = wv.items.filter((/** @type {any} */ x) => x.st === 'closed').map((/** @type {any} */ x) => x.id);
    if (closed.length) html += `<div class="wx warn">${esc(T('wave.closedList', 'вкладка закрыта, карта не готова: {ids}', { ids: closed.join(', ') }))}</div>`;
    // t1682: the wave stands because of the flag: the line names the cause and what to do, not just "running · 0 of N".
    const held = wv.state === 'run' ? wv.items.filter((/** @type {any} */ x) => x.st === 'load').map((/** @type {any} */ x) => x.id) : [];
    if (held.length) html += `<div class="wx warn load">${esc(T('wave.loadLine', 'стоит флаг нагрузки (СТОП-НАГРУЗКА.txt в папке проекта): новые карты не запускаю, ждут {ids}. Уберите файл — волна продолжит сама', { ids: held.join(', ') }))}</div>`;
    return `${html}</div>`;
  };
  /**
   * A row of an interrupted wave (t1422, B2): the window was closed while the wave ran. It does not continue by itself: the window could have been closed on purpose.
   * Younger than a day: "continue" (a check against the board in main.js) and "remove"; older: "was interrupted" and only "remove" (D9). @param {any} wv
   */
  const cutLine = (wv) => {
    const st = wv.stale ? T('wave.cutOld', 'была прервана · {at}', { at: when(wv.closedAt) })
      : T('wave.cut', 'прервана · сделано {done} из {all} · {at}', { done: wv.done, all: wv.all, at: when(wv.closedAt) });
    const go = wv.stale ? ''
      : `<button type="button" data-wave="resume" data-wid="${esc(wv.id)}" data-ph="${esc(wv.phase)}" title="${esc(T('wave.resumeTitle', 'Продолжить волну: готовые, отменённые и изменённые после остановки карты пропускаются, уже запущенные второй раз не запускаются'))}">▶ ${esc(T('wave.resume', 'продолжить'))}</button>`;
    return `<div class="wave cut" data-wid="${esc(wv.id)}"><div class="wl"><b>${esc(T('wave.name', 'Волна {letter}', { letter: wv.letter }))}</b>`
      + `<span class="ws">${esc(st)}</span></div><div class="wb">${go}`
      + `<button type="button" data-wave="drop" data-wid="${esc(wv.id)}" title="${esc(T('wave.dropTitle', 'Убрать строку волны'))}">${esc(T('wave.drop', 'убрать'))}</button></div></div>`;
  };

  /** One roadmap check error (t1437) in window words; the code is from board.checkBoard. @param {any} x */
  const checkWhy = (x) => {
    const v = { phase: x.phase, id: x.id, dep: x.dep || '', ring: Array.isArray(x.ring) ? [...x.ring, x.ring[0]].join(' → ') : '', n: x.n || 0, all: x.all || 0 };
    /** @type {Record<string, string>} */
    const W = { noReview: T('check.noReview', 'фаза {phase}: нет карты-ревью', v), noCriteria: T('check.noCriteria', 'фаза {phase}: нет признаков готовности', v),
      noCheck: T('check.noCheck', '{id}: нет «Как проверить»', v), noFiles: T('check.noFiles', '{id}: нет «Файлы»', v),
      reviewCrit: T('check.reviewCrit', '{id} (ревью): в «Как проверить» нет {n} из {all} признаков фазы', v),
      dependsGone: T('check.dependsGone', '{id}: depends на {dep}, а такой карты нет', v), cycle: T('check.cycle', 'кольцо зависимостей: {ring}', v) };
    return got(W, x.code) || String(x.reason || x.code);
  };
  /**
   * The roadmap check row under a phase (t1437): errors as a list. A wave did not start because of them (why: wave): "run anyway" (the person decides) and "remove";
   * a check after the builder (compose) has only "remove". If the cards are fixed, the main part removes the row itself. @param {any} e
   */
  const checkLine = (e) => {
    const list = Array.isArray(e.list) ? e.list : [];
    const head = e.why === 'wave' ? T('check.headWave', 'Волна не запущена: проверка роадмапа нашла ошибки ({n})', { n: list.length })
      : T('check.head', 'Проверка роадмапа нашла ошибки ({n})', { n: list.length });
    const go = e.why === 'wave'
      ? `<button type="button" data-wave="force" data-ph="${esc(e.phase)}" title="${esc(T('check.forceTitle', 'Запустить волну с этими ошибками — то же, что было нажато, без проверки'))}">▶ ${esc(T('check.force', 'запускать всё равно'))}</button>` : '';
    return `<div class="wave cut chk" data-chk="${esc(e.phase)}"><div class="wl"><b>${esc(head)}</b></div>`
      + list.map((/** @type {any} */ x) => `<div class="wx warn">${esc(checkWhy(x))}</div>`).join('')
      + `<div class="wb">${go}<button type="button" data-wave="checkDrop" data-ph="${esc(e.phase)}" title="${esc(T('check.dropTitle', 'Убрать строку проверки: ошибки останутся, волна снова проверит фазу'))}">${esc(T('wave.drop', 'убрать'))}</button></div></div>`;
  };

  /** t1522: the "Credits: $X · expire DD.MM · in queue N" plate, when there is an accrual or jobs. */
  const paintCrBar = () => {
    const el = $('.crbar');
    const cb = last && !last.error ? last.creditsBar : null;
    const n = cb && cb.nearest;
    el.hidden = !cb || (!n && !cb.queued && !cb.going);
    if (el.hidden) return;
    const parts = [];
    if (n) parts.push(T('cr.bar', 'Кредиты: {left} · сгорают {date}', { left: crMoney(n.left), date: crDate(n.expires) }));
    else parts.push(T('cr.barNone', 'Кредиты: начислений нет'));
    if (cb.queued) parts.push(T('cr.barQueue', 'в очереди {n}', { n: cb.queued }));
    if (cb.going) parts.push(T('cr.barGoing', 'идёт {n}', { n: cb.going }));
    el.textContent = parts.join(' · ');
    el.title = T('cr.barTitle', 'Остаток ближайшего начисления и задания в очереди. Щелчок — панель «Кредиты»');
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
    if (!b) { body.textContent = ''; return; }
    if (b.error) { body.innerHTML = `<div class="box errs"><div class="e">${esc(T('readFail', 'Доска не прочитана: {why}', { why: b.error }))}</div></div>`; return; }
    if (!b.exists) {
      // Screen 01: an empty project has three buttons (t519, t1603) and two hint lines: the first is how the three paths differ. Its own data-do name: data-act="compose" belonged to the header icon (removed in t823).
      label.hidden = true;
      const n = comp.note;
      const off = comp.busy ? ' disabled' : '';
      const busyText = esc(T('composeBusy', 'Открываю вкладку…'));
      body.innerHTML = `${ct ? composeLine(ct) : ''}<div class="empty"><div class="ic">${ICON(I_BOARD, 20)}</div><div class="ebtns">`
        + `<button type="button" data-do="compose"${off}>${comp.busy && comp.how === 'compose' ? busyText : esc(T('compose', 'Составить роадмап'))}</button>`
        + `<button type="button" class="alt" data-do="adopt"${off}>${comp.busy && comp.how === 'adopt' ? busyText : esc(T('adopt', 'Использовать существующий'))}</button>`
        + `<button type="button" class="alt" data-do="pickPlan"${off}>${esc(T('pickPlan', 'Выбрать файл…'))}</button></div>`
        + `<div>${esc(T('emptyHint1', 'Составить — агент напишет план с нуля. Использовать существующий — сам найдёт готовый план в проекте. Выбрать файл — возьмёт план из файла, который вы укажете.'))}<br>`
        + `${esc(T('emptyHint2', 'Откроется вкладка Claude. Паспорт, фазы и карты появятся здесь, и вы сможете править их до запуска.'))}</div>`
        + `${n ? `<div class="cnote${n.bad ? ' bad' : ''}">${esc(n.text)}</div>` : ''}</div>`;
      return;
    }
    // The board appeared: the line under the button has served: if the empty screen returns (the folder was deleted), there is no old line.
    comp.note = null;
    label.hidden = false;
    /** @type {Map<string, any>} */
    const byId = new Map(b.cards.map((/** @type {any} */ c) => [c.id, c]));
    // Above the board there is no "composing…" line (t583): the board exists, so composing is over, even if the tab is alive.
    // The counter is open cards, like the "Inbox" screen list (t516): a closed card leaves both the list and the number.
    let html = nc.note ? `<div class="ncnote${nc.note.bad ? ' bad' : ''}">${esc(nc.note.text)}</div>` : '';
    html += `<div class="box inbox ibx" data-do="inbox"><span>${esc(T('inbox', 'Входящие'))}</span><span class="badge">${inboxCards().length}</span><span class="grow"></span>${chevron(false)}</div>`;
    // Notes (t1628): an item next to "Inbox", the counter is only new ones. No notes on the board means no item.
    if (notesAll().length) html += `<div class="box inbox ibx" data-do="notes"><span>${esc(T('nt.title', 'Заметки'))}</span><span class="badge">${notesAll().filter(noteNew).length}</span><span class="grow"></span>${chevron(false)}</div>`;
    // What a person should check (t1644): a board without such lines has no item, like "Decisions". The counter is open ones: if all are closed, the item with zero, closed ones are visible on the screen.
    if (humanAll().length) html += `<div class="box inbox ibx" data-do="human"><span>${esc(T('hm.title', 'Проверить человеку'))}</span><span class="badge">${humanOpen().length}</span><span class="grow"></span>${chevron(false)}</div>`;
    // No passport means no row: an empty "passport" block on a board without a passport says nothing.
    if (b.passport) html += `<div class="box inbox pass" data-do="passport"><span>${esc(T('passport', 'Паспорт проекта'))}</span>${passBadge(b.passport)}<span class="grow"></span>${chevron(false)}</div>`;
    // No records means no row, as for the passport: the agent creates d<N>.md as a file, and the row appears by itself (t517).
    // Notes are counted by their own item (t1628).
    const nDecs = b.decisions.filter((/** @type {any} */ d) => d.type !== 'заметка').length;
    if (nDecs) html += `<div class="box inbox ibx" data-do="decs"><span>${esc(T('decs', 'Решения, тупики, договорённости'))}</span><span class="badge">${nDecs}</span><span class="grow"></span>${chevron(false)}</div>`;
    // "To look at" (t987): records an agent marked "wrong"; if there are none, there is no row.
    const nWrong = b.decisions.filter(isWrong).length;
    if (nWrong) html += `<div class="box inbox ibx wrongs" data-do="decsWrong" title="${esc(T('wrongBoxTitle', 'Агент отметил эти записи «неверна» и объяснил почему. Агентам они не подаются, пока вы не решите: «верна» или «отменить»'))}">`
      + `<span>${esc(T('wrongBox', 'Посмотреть: записи с отметкой «неверна»'))}</span><span class="badge">${nWrong}</span><span class="grow"></span>${chevron(false)}</div>`;
    // The usefulness of notes (t837): used reviews of cards for all time and two quality counters. No reviews and no repeats means no row.
    // 3 missed repeats or more is a reason to review the selection (the 14.10 memory conclusions, question 3): the row is labeled so.
    const use = useOf(b);
    if (use.given || use.unmerged) {
      html += `<div class="box inbox use${use.missed >= 3 ? ' fix' : ''}" title="${esc(T('use.title', 'Отзывы агентов о поданных заметках — поле used карт, за всё время. Не объединены — записи с пометкой «похожа на dN»: та же причина записана ещё раз. Пропущенный повтор — новая запись карты похожа на старую, а старую этой карте не подали. Заметки в подсчёт пропусков не входят. Три таких случая — повод разобрать подбор заметок'))}">`
        + `<span>${esc(T('use.cap', 'Заметки агентам: подано {n}, помогло {ok}, неверна {bad}', { n: use.given, ok: use.ok, bad: use.bad }))}</span>`
        + `<span class="uq">${esc(T('use.q', 'не объединены: {u} (до агентов доходят: {r}), пропущенный повтор: {m}', { u: use.unmerged, r: use.reach, m: use.missed }))}`
        + `${use.missed >= 3 ? esc(T('use.fix', ' — разобрать подбор')) : ''}</span></div>`;
    }
    // "By meaning" queries (t842, the 14.10 decision): an agent called kermach code meaning: the counter is from the journal next to the code map. If there were no queries, no row.
    if (b.asked && b.asked.asked > 0) html += `<div class="box inbox asked" title="${esc(T('asked.title', 'Агенты искали код командой kermach code meaning. Поиск по смыслу пока не подключён — искали по словам. «Не нашли» — ответ пустой или слабый: слова запроса нет в коде или у лучшего места совпала половина слов и меньше. Растёт «не нашли» — пора вернуться к поиску по смыслу. Запросы — в {file}', { file: b.asked.file }))}">`
      + `<span>${esc(T('asked.cap', 'Поиск по смыслу: просили {n}, не нашли {m}', { n: b.asked.asked, m: b.asked.missed }))}</span></div>`;
    // The project session limit (t689): busy now and the list 1…top. The main part did not send slots before t689, so no row.
    const sessAt = html.length;
    if (b.slots && b.phases.length) {
      const opts = Array.from({ length: Number(b.slots.top) || 8 }, (_, i) => i + 1).map((n) => `<option value="${n}"${n === b.slots.max ? ' selected' : ''}>${n}</option>`).join('');
      html += `<div class="lim" title="${esc(T('lim.title', 'Сколько карт проекта работают одновременно — и запущенные волной, и кнопкой «Запустить». Сверх предела карты волны ждут места'))}">`
        + `<span>${esc(T('lim.cap', 'Сессий одновременно: занято {used} из', { used: b.slots.used }))}</span><select data-do="lim">${opts}</select>`
        // "In background" (t1060): card agents are in hidden tabs, a card has "Show", a finished one closes itself, the screen is in .kermach/runs/<card>-<time>.log.
        + `<label class="bgx" title="${esc(T('bg.title', 'Агент карты запускается в скрытой вкладке: в полосе её нет, у карты кнопка «Показать». Карта стала «готово» — вкладка закрывается сама, экран остаётся в .kermach/runs/<карта>-<время>.log'))}">`
        + `<input type="checkbox" data-do="bg"${bgOn ? ' checked' : ''}><span>${esc(T('bg.cap', 'в фоне'))}</span></label>`
        // "Main session agent" (t1485): kermach roadmap start and the "New main session" button open the main tab on it.
        + `<label class="bgx" title="${esc(T('mainAgent.title', 'На каком агенте открывается главная сессия: kermach roadmap start и кнопка «Новая главная сессия». Сообщения о картах идут во вкладку с пометкой «Главная» — её можно переставить из меню вкладки'))}">`
        + `<span>${esc(T('mainAgent.cap', 'главная:'))}</span><select data-do="magent">${(lists.AGENTS || ['claude', 'codex']).map((/** @type {string} */ a) => `<option value="${esc(a)}"${a === mainAg ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>`
        // t2128: the term after which a card question from the main session goes to the person. A saved term outside the list gets its own row.
        + `<label class="bgx" title="${esc(T('mainAsk.title', 'Вопрос карты сначала получает главная сессия. Не ответила за этот срок — вопрос уходит вам: уведомление и Telegram. Напоминание главной — через половину срока'))}">`
        + `<span>${esc(T('mainAsk.cap', 'вопрос мне через:'))}</span><select data-do="mainask">${[...new Set([...mainAskList, mainAsk])].sort((x, y) => x - y).map((n) => `<option value="${n}"${n === mainAsk ? ' selected' : ''}>${esc(T('mainAsk.opt', '{n} мин', { n }))}</option>`).join('')}</select></label></div>`;
    }
    // The "In background" list (t1073): who is in hidden tabs, in what state, how long it runs. The number of hidden tabs is the "in background: N" button at "+" (t1061), not repeated here.
    if (Array.isArray(b.bg) && b.phases.length) html += bgHtml(b.bg, Array.isArray(b.reviews) ? b.reviews : [], Array.isArray(b.grades) ? b.grades : []);
    if (html.length > sessAt) html = `${html.slice(0, sessAt)}<div class="box sess">${html.slice(sessAt)}</div>`;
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
    // t1075: file errors (a card is not shown) in red. t1632: warnings (b.warnings) do not go to the screen, the main session triages them at acceptance.
    if (b.errors.length) {
      html += `<div class="box errs"><div class="cap">${esc(T('errsCap', 'Файлы с ошибкой — не показаны: {n}', { n: b.errors.length }))}</div>`;
      for (const p of b.errors) html += `<div class="e"><b>${esc(p.file)}</b> — ${esc(p.reason)}</div>`;
      html += '</div>';
    }
    // t1632: the checker is broken and the main session could not be told: this is the only thing a person sees from that data.
    // t2080: a card state write is rejected (main.js put): the person sees it here, not only in main.log.
    if (b.writeRefused) html += `<div class="note warn writerefused">${esc(T('writeRefused', 'Программа не может сохранить состояние карт с {at}: файл состояния больше предела. Пока так, новые карты не запускаются, а отметки о запусках и проверках не сохраняются. Программа пробует снова каждые {sec} с. Что сделать: скажите об этом главной сессии — ей нужен файл {file} и строки «состояние карт не записано» в main.log.', b.writeRefused))}</div>`;
    if (b.graderDown) html += `<div class="note warn graderdown">${esc(T('graderDown', 'Карты не проверяются с {at}: проверяющий не запускается. Программа пробует снова раз в {min} мин. Главной сессии сказать не удалось.', b.graderDown))}</div>`;
    for (const f of b.phases) {
      const cards = f.cards.map((/** @type {string} */ id) => byId.get(id)).filter(Boolean);
      const done = cards.filter(rmDone);
      const grading = cards.some((/** @type {any} */ c) => c.grading);
      if (hideDone && phDone(f) && !grading) continue;
      const busy = phStatus(f) === 'идёт' || grading || cards.some((/** @type {any} */ c) => RM_ACTIVE.has(c.status));
      const fopen = folds.has(f.id) ? !!folds.get(f.id) : busy;
      const hl = got(HEALTH, f.health);
      const dot = hl ? hl[0] : '';
      let right = '';
      if (fopen && hl) right += `<span class="h ${hl[0]}">${esc(T(`health.${hl[1]}`, hl[2]))}</span>`;
      if (!fopen || !hl) right += `<span class="s">${esc(phaseWord(phStatus(f)))}</span>`;
      if (cards.length) right += `<span class="c">${esc(T('count', '{done} из {all}', { done: done.length, all: cards.length }))}</span>`;
      const nsel = sel.phase === f.id ? sel.ids.size : 0;
      if (nsel) right = `<span class="seln">${esc(T('wave.selCount', 'выделено {n}', { n: nsel }))}</span>${right}`;
      html +=`<div class="box phase" data-phase="${esc(f.id)}"><div class="ph fold" data-fold="${esc(f.id)}"><span class="dot ${dot}"></span>`
        + `<span class="n" data-ophase="${esc(f.id)}" title="${esc(T('fz.openTitle', 'Открыть фазу: цель, признаки готовности, здоровье'))}">${esc(T('phase', 'Фаза {n}', { n: f.num }))} · ${esc(f.title || f.id)}</span><span class="grow"></span>${right}`
        + `${waveButtons(f, cards, nsel)}${reportButtons(f, b)}</div>`;
      if (waveNote && waveNote.phase === f.id) html += `<div class="wnote">${esc(waveNote.text)}</div>`;
      else if (b.reports && b.reports[f.id] && b.reports[f.id].sumSt) html += `<div class="wnote">${esc(sumWord(b.reports[f.id].sumSt))}</div>`;
      // An interrupted wave (t1422) is visible in a collapsed phase too: when the window opens, it is at once visible that the wave can be continued.
      for (const wv of Array.isArray(b.cut) ? b.cut : []) if (wv.phase === f.id) html += cutLine(wv);
      // The roadmap check (t1437) is also in a collapsed phase: a wave did not start because of it.
      for (const e of Array.isArray(b.checks) ? b.checks : []) if (e.phase === f.id) html += checkLine(e);
      if (!fopen) { html += '</div>'; continue; }
      if (cards.length) html += `<div class="bar"><i style="width:${Math.round((done.length / cards.length) * 100)}%"></i></div>`;
      if (hl && dot !== 'g' && f.healthWhy) html += `<div class="why">${esc([f.healthWhy, f.healthBy, f.healthAt].filter(Boolean).join(' · '))}</div>`;
      for (const wv of Array.isArray(b.waves) ? b.waves : []) if (wv.phase === f.id) html += waveLine(wv);
      const live = cards.filter((/** @type {any} */ c) => !rmDone(c));
      html += '<div class="cards">';
      for (const c of live) html += cardRow(c, byId, true);
      if (done.length && !hideDone) {
        const key = `${f.id}:done`;
        if (folds.get(key)) for (const c of done) html += cardRow(c, byId, true);
        else {
          html += `<div class="card done-row fold" data-fold="${esc(key)}"><span class="si ok">✓</span><span class="tt">${esc(done.map((/** @type {any} */ c) => c.id).join(', '))}</span>`
            + `<span class="meta">${esc(T('doneFolded', 'готово · свёрнуто'))}</span></div>`;
        }
      }
      if (!cards.length) html += `<div class="card"><span class="tt" style="color:var(--muted)">${esc(T('noCards', 'В фазе пока нет карт'))}</span></div>`;
      html += '</div></div>';
    }
    if (!b.phases.length && !b.errors.length) html += `<div class="why" style="padding:4px 4px">${esc(T('noPhases', 'Фаз пока нет: карты без фазы — во «Входящих».'))}</div>`;
    body.innerHTML = html;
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
    if (k === 'status') return T('f.status', 'статус');
    if (k === 'agent' || k === 'model' || k === 'effort') return T(`f.${k}`, k === 'agent' ? 'агент' : k === 'model' ? 'модель' : 'усилие');
    if (k === 'human') return T('f.human', 'человек');
    const f = [...RM_TEXT, ...RM_CLOSE].find((x) => x.key === k);
    return f ? T(`f.${k}`, f.ru) : k;
  };
  const quote = (/** @type {string[]} */ ks) => ks.map((k) => `«${fieldName(k)}»`).join(', ');
  /** Reasons for board.js refusals by code: pe is a passport section, ce is a card field (t607, t610). Parts of one refuse message (t623); one field is singular, two or more plural (t630). @type {Record<string, Record<string, (f: string, many: boolean) => string>>} */
  const REFUSE = {
    pe: {
      fence: (fields, many) => (many ? T('pe.fenceOpenMany', 'в разделах {fields} не закрыты блоки кода ``` — закройте их', { fields })
        : T('pe.fenceOpen', 'в разделе {fields} не закрыт блок кода ``` — закройте его', { fields })),
      heading: (fields, many) => (many ? T('pe.headingMany', 'в разделах {fields} строки с # или ## вне блока кода ``` — уберите их или поставьте в блок кода', { fields })
        : T('pe.heading', 'в разделе {fields} строка с # или ## вне блока кода ``` — уберите её или поставьте в блок кода', { fields })),
      hidden: (fields, many) => (many ? T('pe.hiddenMany', 'разделы {fields} оказались внутри блока кода — выше в passport.md ``` без пары, закройте блок в файле', { fields })
        : T('pe.hidden', 'раздел {fields} оказался внутри блока кода — выше в passport.md ``` без пары, закройте блок в файле', { fields })),
      // A section only inside a ``` block in a pair (t622): there is no unpaired ```, the advice is different.
      boxed: (fields, many) => (many ? T('pe.boxedMany', 'разделы {fields} в passport.md только внутри блока кода ``` — если это не образец, уберите ``` вокруг в файле', { fields })
        : T('pe.boxed', 'раздел {fields} в passport.md только внутри блока кода ``` — если это не образец, уберите ``` вокруг в файле', { fields })),
    },
    ce: {
      fence: (fields, many) => (many ? T('ce.fenceOpenMany', 'в полях {fields} не закрыты блоки кода ``` — закройте их', { fields })
        : T('ce.fenceOpen', 'в поле {fields} не закрыт блок кода ``` — закройте его', { fields })),
      heading: (fields, many) => (many ? T('ce.headingMany', 'в полях {fields} строки с # или подписью поля вне блока кода ``` — уберите их или поставьте в блок кода', { fields })
        : T('ce.heading', 'в поле {fields} строка с # или подписью поля вне блока кода ``` — уберите её или поставьте в блок кода', { fields })),
      hidden: (fields, many) => (many ? T('ce.hiddenMany', 'поля {fields} оказались внутри блока кода — выше в файле ``` без пары, закройте блок в файле', { fields })
        : T('ce.hidden', 'поле {fields} оказалось внутри блока кода — выше в файле ``` без пары, закройте блок в файле', { fields })),
      boxed: (fields, many) => (many ? T('ce.boxedMany', 'поля {fields} в файле только внутри блока кода ``` — если это не образец, уберите ``` вокруг', { fields })
        : T('ce.boxed', 'поле {fields} в файле только внутри блока кода ``` — если это не образец, уберите ``` вокруг', { fields })),
    },
  };
  /**
   * A board.js refusal with code: one message in the program language: all bad fields by kind separated by ";", the tail once (t615, t623); a refusal without code is null.
   * Fields of one kind are listed in quotes with "and" before the last (t630).
   * @param {any} r @param {'pe' | 'ce'} pre @param {(ks: string[]) => string} q
   */
  const refusal = (r, pre, q) => {
    const list = r && r.code ? (Array.isArray(r.problems) ? r.problems : [{ code: r.code, fields: [r.field] }]) : [];
    const names = (/** @type {string[]} */ ks) => (ks.length > 1 ? `${q(ks.slice(0, -1))}${T('and', ' и ')}${q(ks.slice(-1))}` : q(ks));
    const out = list.map((/** @type {any} */ x) => {
      const ks = (x.fields || []).filter(Boolean);
      return Object.hasOwn(REFUSE[pre], x.code) ? REFUSE[pre][x.code](names(ks), ks.length > 1) : '';
    }).filter(Boolean);
    return out.length ? T('refuse', 'Не сохранено: {list}. Введённое на месте — исправьте и сохраните снова.', { list: out.join('; ') }) : null;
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
      if (!v) return T('agentNone', 'агент не задан');
      const a = readyOf(v);
      if (!a) return T('agentMissing', '{a} — не установлен', { a: v });
      return a.prompt ? a.title : T('agentNoPrompt', '{a} — не принимает задание при запуске', { a: a.title });
    }
    const a = getV('agent');
    const off = !!a && !tuneOf(a)[k];
    if (k === 'model') return !v ? (off ? T('modelOff', 'модель не передаётся') : T('modelDefault', 'модель по умолчанию')) : off ? T('offValue', '{v} — не передаётся', { v }) : v;
    if (k === 'effort') {
      const e = got(lists.EFFORT, v);
      const w = e ? T(`eff.${e.key}`, v) : v;
      return !v ? (off ? T('effortOff', 'усилие не передаётся') : T('effortDefault', 'усилие по умолчанию')) : off ? T('offValue', '{v} — не передаётся', { v: w }) : w;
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
      + `<span class="cbtns"><button type="button" class="btn" data-act="prompt"></button><button type="button" class="btn" data-act="show" hidden></button><button type="button" class="btn" data-act="run"></button><button type="button" class="btn" data-act="credits" hidden></button><button type="button" class="btn" data-act="toCredits" hidden></button><button type="button" class="btn pri" data-act="save"></button></span></div>`
      + '<div class="crform" hidden></div><div class="notes"></div></div>'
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
      + `<div class="box cbox"><div class="cap" data-cap="close"></div>${RM_CLOSE.map(text).join('')}</div>`
      + '<div class="box cbox"><div class="cap" data-cap="decs"></div><div class="decs"></div></div>';
  };
  const cardLabels = () => {
    if (!cur) return;
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (cardEl.querySelector(s));
    // The label is where "back" leads (t748): a phase, "Inbox", "Decisions and dead ends" or the board.
    q('[data-act="back"]').textContent = `‹ ${srBack ? T('find.back', 'поиск') : fzBack || (ibBack ? T('inbox', 'Входящие') : ntBack ? T('nt.title', 'Заметки') : dcBack ? T('decs', 'Решения, тупики, договорённости') : T('back', 'роадмап'))}`;
    q('[data-act="back"]').title = srBack || fzBack || ibBack || ntBack || dcBack ? '' : T('backTitle', 'К списку фаз и карт');
    q('[data-act="prompt"]').textContent = T('prompt', 'Показать промпт');
    q('[data-act="prompt"]').title = T('promptTitle', 'Текст, который получит агент: общие правила, паспорт проекта, шаблон вида работы, карта и свежие заметки. Собирается из файлов, только чтение');
    q('[data-act="run"]').textContent = T('run', 'Запустить');
    q('[data-act="credits"]').textContent = T('runCredits', 'Запустить на кредитах');
    q('[data-act="toCredits"]').textContent = T('cr.card', 'На кредиты');
    q('[data-act="show"]').textContent = T('show', 'Показать');
    q('[data-act="show"]').title = T('showTitle', 'Агент карты работает в фоне: показать его вкладку в верхней полосе');
    q('[data-act="save"]').textContent = T('save', 'Сохранить');
    q('[data-act="save"]').title = T('saveTitle', 'Записать в файл карты поля, которые вы поменяли. Остальные строки файла не меняются');
    for (const e of cardEl.querySelectorAll('[data-lb]')) {
      const k = /** @type {HTMLElement} */ (e).dataset.lb || '';
      e.textContent = k === 'ame' ? T('f.ame', 'агент · модель · усилие') : fieldName(k);
    }
    for (const e of cardEl.querySelectorAll('textarea[data-hint]')) {
      const f = RM_CLOSE.find((x) => x.key === /** @type {HTMLElement} */ (e).dataset.hint);
      if (f) /** @type {HTMLTextAreaElement} */ (e).placeholder = T(`hint.${f.key}`, f.hint || '');
    }
    for (const b of cardEl.querySelectorAll('.seg button')) b.textContent = T(`human.${/** @type {any} */ (RM_HUMAN)[/** @type {HTMLElement} */ (b).dataset.v || '']}`, /** @type {HTMLElement} */ (b).dataset.v || '');
    q('[data-cap="close"]').textContent = T('capClose', 'При закрытии');
    q('[data-cap="decs"]').textContent = T('capDecs', 'Решения, тупики и договорённости по карте');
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
    q('.crumb').textContent = `/ ${ph ? `${T('phase', 'Фаза {n}', { n: ph.num })} · ${ph.title || ph.id}` : c && c.phase ? c.phase : T('inbox', 'Входящие')}`;
    const st = getV('status');
    // t1633: "done" on a check: the list item and the icon say "checking". The item value is the same: the card file does not change.
    const grading = !!(c && c.grading && st === 'готово');
    const m = grading ? RM_GRADING : got(RM_STATUS, st) || RM_STATUS['в очереди'];
    const si = q('.pill.st .si');
    si.className = `si ${m.tone}`;
    si.textContent = m.icon;
    const doneOpt = /** @type {HTMLOptionElement | null} */ (inp('status').querySelector('option[value="готово"]'));
    if (doneOpt) doneOpt.textContent = grading ? T('st.grading', 'проверяется') : statusWord('готово');
    const deps = c ? c.depends : [];
    const wait = deps.filter((/** @type {string} */ d) => { const x = byId.get(d); return !x || !rmDone(x); });
    const w = q('.pill.wait');
    w.hidden = !(st === 'в очереди' && wait.length);
    w.textContent = T('waits', 'ждёт {ids}', { ids: wait.join(', ') });
    const link = (/** @type {string} */ id) => { const x = byId.get(id); return `<span class="dw"><span class="lnk" data-open="${esc(id)}">${esc(id)}</span>${x ? ` (${esc(shownWord(x))})` : ` (${esc(T('noCard', 'карты нет'))})`}</span>`; };
    // t1375: an answer to a card question "waits for an answer" is the same plugin answer command as kermach roadmap answer: a section in the card and a fingerprint for the checker.
    const ans = q('.ans');
    ans.hidden = !(c && c.status === 'ждёт ответа');
    q('.anscap').textContent = T('ans.cap', 'Ответ на вопрос карты');
    /** @type {HTMLTextAreaElement} */ (q('.ansv')).placeholder = T('ans.ph', 'Текст ответа — допишется в карту разделом «Ответ человека»');
    const ab = /** @type {HTMLButtonElement} */ (q('[data-act="answer"]'));
    ab.textContent = T('ans.btn', 'Ответить');
    ab.disabled = !!cur.answering;
    q('.ansm').textContent = cur.ansMsg || '';
    q('.pill.dep').innerHTML = `${esc(T('dependsOn', 'зависит от:'))} ${deps.length ? deps.map(link).join(', ') : '—'}`;
    const rev = b.cards.filter((/** @type {any} */ x) => x.depends.includes(cur && cur.id)).map((/** @type {any} */ x) => x.id);
    // The step of the next launch (t832): main.js counts it with the same function as the launch; the window only shows c.next.
    const nx = q('[data-step="next"]');
    const next = c && c.next && !(c.run && !c.run.gone) ? c.next : null;
    // t1633: the check price is there too, when there is no next launch line.
    const gcost = !next && c && c.gradeCost && !c.grading ? T('gradeCostFull', 'Проверяющий: всего ≈{cost}, ответов {n}. На подписке это оценка, а не списание денег', { cost: costText(c.gradeCost), n: c.gradeCost.n }) : '';
    nx.hidden = !next && !gcost;
    nx.textContent = next ? T('nextRun', 'следующий запуск — попытка {n}, {m} {e}', { n: next.tries, m: next.model, e: optText('effort', next.effort) }) : gcost;
    // pick: human (t830): the model was named by a person, a retry does not raise it. Cleared by a button, without editing the file.
    const pk = q('[data-step="pick"]');
    const pick = !!c && String((c.extra && c.extra.pick) || '').trim().toLowerCase() === 'человек';
    pk.hidden = !pick;
    /** @type {HTMLElement} */ (pk.firstElementChild).textContent = T('pickHuman', 'модель выбрана вручную, без повышения');
    const ub = /** @type {HTMLButtonElement} */ (pk.querySelector('[data-act="unpick"]'));
    ub.textContent = T('unpick', 'Разрешить повышение');
    ub.title = T('unpickTitle', 'Убрать из карты строку pick: человек. Повторный запуск после «ждёт ответа» снова пойдёт ступенью выше');
    ub.disabled = cur.busy;
    q('.pill.rdep').innerHTML = `${esc(T('dependants', 'от неё зависит:'))} ${rev.length ? rev.map(link).join(', ') : '—'}`;
    const decs = (b.decisions || []).filter((/** @type {any} */ d) => d.card === (cur && cur.id));
    const day = (/** @type {string} */ s) => { const x = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return x ? `${x[3]}.${x[2]}` : s || ''; };
    // The line is cut with an ellipsis (t859): marks go right after the number so they are not lost first; the topic, marks and gist in full are in the hint.
    q('.decs').innerHTML = decs.length
      ? decs.map((/** @type {any} */ d) => {
        const dm = [d.id, ...dMarks(d, day), day(d.date), d.agent].filter(Boolean).join(' · ');
        const dmFull = [d.id, ...dMarks(d, day, true), day(d.date), d.agent].filter(Boolean).join(' · ');
        return `<div class="dec" data-dec="${esc(d.id)}" title="${esc([d.title || d.id, dmFull, shownText(d), d.stack && d.stack.length ? `stack: ${d.stack.join(', ')}` : '', d.portable ? `${T('dc.portable', 'Переносимый вывод')}:\n${d.portable}` : ''].filter(Boolean).join('\n'))}"><span class="dt ${dLabel(d)[0]}">${esc(dLabel(d)[1])}</span>`
          + `<span class="dx">${esc(d.title || d.id)}</span><span class="dm">${esc(dm)}</span></div>`;
      }).join('')
      : `<div class="none">${esc(T('noDecs', 'пока нет'))}</div>`;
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
      html += `<div class="note warn" data-n="clash">! ${esc(T('clash', 'Файл карты изменился снаружи. Вы правили {fields}, а в файле теперь другое — оно показано под полем.', { fields: quote(n.clash) }))}`
        + `${n.upd.length ? ` ${esc(T('updAlso', 'Нетронутые поля обновлены: {fields}.', { fields: quote(n.upd) }))}` : ''}`
        + acts([['take', T('takeFile', 'Взять из файла')], ['mine', T('keepMine', 'Оставить моё')]]) + '</div>';
    } else if (n.upd.length) {
      html += `<div class="note info" data-n="upd">${esc(T('upd', 'Файл карты изменился снаружи: обновлены {fields}.', { fields: quote(n.upd) }))}${acts([['ok', T('gotIt', 'Понятно')]])}</div>`;
    }
    if (n.leave) {
      const ks = RM_KEYS.filter(dirty);
      html += `<div class="note warn" data-n="leave">${esc(T('leave', 'Не сохранено: {fields}.', { fields: quote(ks) }))}`
        + acts([['drop', T('dropLeave', 'Выйти без сохранения')], ['stay', T('stay', 'Остаться')]]) + '</div>';
    }
    /** @type {HTMLElement} */ (cardEl.querySelector('.notes')).innerHTML = html;
    for (const k of RM_KEYS) {
      const e = /** @type {HTMLElement} */ (cardEl.querySelector(`[data-ext="${k}"]`));
      const has = k in cur.ext;
      e.hidden = !has;
      e.textContent = has ? T('inFile', 'в файле: {v}', { v: optText(k, cur.ext[k]) || '—' }) : '';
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
    if (!c) return T('runNoCard', 'Карты нет на доске');
    if (cur.starting) return T('runStarting', 'Вкладка открывается…');
    if (inInbox(c)) return T('runInbox', 'Карты «Входящих» не запускаются: сначала перенесите карту в фазу');
    if (c.status === 'готово') return T('runDone', 'Карта готова');
    // The agent from the card file (t576): not installed or disabled, does not take a task at launch: the launch will not open a tab, the reason is visible in advance.
    const ag = c.agent || 'claude';
    const ra = readyOf(ag);
    if (!ra) return T('runNoAgent', 'Агент {a} не установлен или выключен: «Настройки» → «Агенты…»', { a: ag });
    if (!ra.prompt) return T('runNoPrompt', '{a} не принимает задание при запуске: выберите другого агента', { a: ra.title });
    if (c.run && !c.run.gone) return c.run.hidden ? T('runLiveBg', 'Карта уже запущена в фоне: «Показать» откроет её вкладку') : T('runLive', 'Карта уже запущена: её вкладка в верхней полосе');
    if (RM_KEYS.some(dirty)) return T('runUnsaved', 'Сначала сохраните: агент получит промпт из файла карты');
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
    b.title = why || T('runTitle', 'Открыть вкладку агента из карты в папке проекта. Первое сообщение — промпт карты, как в «Показать промпт»');
    // "Run on credits" (t1358): only with a saved "API credits" key (credits of the board) and only for Claude: the tab wrapper runs claude.
    const cr = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="credits"]'));
    if (cr) {
      cr.hidden = b.hidden || !(last && last.credits) || (getV('agent') || 'claude') !== 'claude';
      cr.disabled = !!why;
      cr.title = why || T('runCreditsTitle', 'Как «Запустить», но вкладка «Claude Agent · кредиты»: платят API-кредиты, модель и потолок — из «Настройки» → «Кредиты API»');
    }
    // t1522: "To credits" is a card "in queue" of the claude agent, when the "Credits" plugin exists.
    const tc = /** @type {HTMLButtonElement} */ (cardEl.querySelector('[data-act="toCredits"]'));
    if (tc) {
      const j = c && last.creditJobs ? last.creditJobs[c.id] : null;
      const busy = !!j && ['в очереди', 'идёт'].includes(j.status);
      tc.hidden = b.hidden || !(last && last.creditsBar) || (getV('agent') || 'claude') !== 'claude' || !c || c.status !== 'в очереди';
      tc.disabled = busy;
      tc.title = busy ? T('cr.cardBusy', 'Карта уже на кредитах: задание {id}', { id: j.id }) : T('cr.cardTitle', 'Положить карту в очередь плагина «Кредиты» заданием «агент»: работает claude на API-кредитах в своей копии проекта, без вкладки');
      if (tc.hidden) /** @type {HTMLElement} */ (cardEl.querySelector('.crform')).hidden = true;
    }
  };
  /** Model and effort for the "To credits" forms: the value "model|effort". */
  const crEffName = (/** @type {string} */ e) => ({ низкое: T('eff.low', 'низкое'), среднее: T('eff.mid', 'среднее'), высокое: T('eff.high', 'высокое') })[/** @type {'низкое'} */ (e)] || e;
  const CR_PAIRS = [['sonnet', 'низкое'], ['sonnet', 'среднее'], ['sonnet', 'высокое'], ['opus', 'среднее'], ['opus', 'высокое'], ['haiku', 'низкое']];
  /** @param {string} model @param {string} effort */
  const crOptions = (model, effort) => {
    const name = (/** @type {string} */ m) => m === 'opus' ? 'Opus 5.5' : m === 'haiku' ? 'Haiku 5.5' : 'Sonnet 5.5';
    const has = CR_PAIRS.some(([m, e]) => m === model && e === effort);
    const list = has ? CR_PAIRS : [[model, effort], ...CR_PAIRS];
    return list.map(([m, e]) => `<option value="${esc(`${m}|${e}`)}"${m === model && e === effort ? ' selected' : ''}>${esc(`${name(m)} · ${crEffName(e)}`)}</option>`).join('');
  };
  /** The "Put on credits" form in a card: model and effort, a ceiling. */
  const crFormOpen = () => {
    if (!cur) return;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    if (!f.hidden) { f.hidden = true; return; }
    const big = /opus/i.test(getV('model') || '') || /высок|максим/.test(getV('effort') || '');
    const m = big ? 'opus' : 'sonnet';
    const e = big ? 'среднее' : 'низкое';
    f.innerHTML = `<b>${esc(T('cr.formTitle', 'Положить на кредиты'))}</b>`
      + `<div class="row"><label>${esc(T('cr.model', 'Модель и усилие'))}<select data-cr="me">${crOptions(m, e)}</select></label>`
      + `<label>${esc(T('cr.budget', 'Потолок, $'))}<input type="text" data-cr="budget" value="${big ? '6' : '3'}" spellcheck="false"></label></div>`
      + `<div class="tx">${esc(T('cr.formText', 'Карта уйдёт заданием вида «агент»: claude работает в своей копии проекта, правки переносит «Принять» в панели «Кредиты». После работы карту смотрит проверяющий, как сейчас.'))}</div>`
      + `<div class="err" hidden></div><div class="row"><button type="button" class="btn pri" data-act="crGo">${esc(T('cr.go', 'Положить в очередь'))}</button><button type="button" class="btn" data-act="crNo">${esc(T('cr.cancel', 'Отмена'))}</button></div>`;
    f.hidden = false;
  };
  const crFormGo = async () => {
    if (!cur) return;
    const f = /** @type {HTMLElement} */ (cardEl.querySelector('.crform'));
    const [model, effort] = String(/** @type {HTMLSelectElement} */ (f.querySelector('[data-cr="me"]')).value).split('|');
    const budget = String(/** @type {HTMLInputElement} */ (f.querySelector('[data-cr="budget"]')).value).trim();
    const err = /** @type {HTMLElement} */ (f.querySelector('.err'));
    const go = /** @type {HTMLButtonElement} */ (f.querySelector('[data-act="crGo"]'));
    go.disabled = true;
    const r = await api('creditsSend', cur.id, { model, effort, budget });
    go.disabled = false;
    if (r && r.error) { err.textContent = r.error; err.hidden = false; return; }
    f.hidden = true;
    host.log(`${cur.id}: на кредиты — задание ${r.id}`);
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
      cur.notes.gone = e ? T('goneBad', 'Файл {file} с ошибкой: {why}. Ваши правки на месте; сохранить получится, когда файл исправят.', { file: cur.file, why: e.reason })
        : T('goneNone', 'Файла {file} больше нет в папке доски. Ваши правки на месте, но сохранить их некуда.', { file: cur.file });
    }
    paintCard(c);
    paintNotes();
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
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-pact="back">‹ ${esc(T('promptBack', 'карта'))}</span>`
      + `<span class="crumb">/ ${esc(pv.id)} · ${esc(T('promptCrumb', 'промпт, только чтение'))}</span><span class="grow"></span><span class="saved">${esc(pv.copied)}</span>`
      + `<span class="cbtns">${r && !r.error && r.template ? `<button type="button" class="btn" data-pact="template" title="${esc(T('promptTplTitle', 'Шаблон вида работы — третья часть промпта. Он общий для всех проектов'))}">${esc(T('promptTpl', 'Открыть шаблон'))}</button>` : ''}`
      + `${last && last.passport ? `<button type="button" class="btn" data-pact="passport" title="${esc(T('promptPassTitle', 'Паспорт проекта — вторая часть промпта. Правка там попадёт в промпт после «Сохранить»'))}">${esc(T('promptPass', 'Открыть паспорт'))}</button>` : ''}`
      + `<button type="button" class="btn pri" data-pact="copy"${!r || r.error ? ' disabled' : ''}>${esc(T('copy', 'Копировать'))}</button></span></div><div class="notes">`;
    if (!r) html += `<div class="note info">${esc(T('promptLoading', 'Собираю промпт…'))}</div>`;
    else if (r.error) html += `<div class="note bad">${esc(T('promptFail', 'Промпт не собран: {why}', { why: r.error }))}</div>`;
    else {
      if (unsaved.length) html += `<div class="note warn">${esc(T('promptUnsaved', 'Не сохранено: {fields}. Промпт собран из файла карты, этих правок в нём нет.', { fields: quote(unsaved) }))}</div>`;
      for (const w of r.warnings || []) html += `<div class="note warn">${esc(w)}</div>`;
      html += `<div class="pinfo">${esc(I18n.n('roadmap.promptChars', r.chars, ['{n} знак · собран из файлов в {t}', '{n} знака · собран из файлов в {t}', '{n} знаков · собран из файлов в {t}'], { t: pv.at }))}</div>`;
      if (r.templates) html += `<div class="pinfo">${esc(r.templates.own ? T('promptTplOwn', 'Шаблоны — своя копия: {file}', { file: r.templates.file }) : T('promptTplBuilt', 'Шаблоны — встроенные в плагин'))}</div>`;
    }
    html += '</div></div>';
    if (r && !r.error) {
      for (const p of r.parts) {
        const kind = /** @type {any} */ (RM_KIND)[p.v.kind];
        const v = kind ? { ...p.v, kind: T(`kind.${kind}`, p.v.kind) } : p.v;
        const key = p.key === 'card' && !p.v.phase ? 'cardInbox' : p.key;
        const note = T(`pnote.${key}`, key === 'cardInbox' ? '{id} · Входящие' : p.note, v);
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
    const kt = t ? (kind ? T(`kind.${kind}`, t.kind) : t.kind) : '';
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-pact="tback">‹ ${esc(T('passBackPrompt', 'промпт'))}</span>`
      + `<span class="crumb">/ ${esc(pv.id)} · ${esc(T('tplCrumb', 'шаблон «{kind}», только чтение', { kind: kt }))}</span><span class="grow"></span></div><div class="notes">`
      + `<div class="note warn" data-n="shared">${esc(T('tplShared', 'Шаблон общий для всех проектов: правка файла меняет промпт всех карт этого вида во всех проектах.'))}</div>`;
    if (t) {
      html += `<div class="pinfo">${esc(t.own ? T('promptTplOwn', 'Шаблоны — своя копия: {file}', { file: t.file }) : T('tplBuilt', 'Шаблоны — встроенные в плагин: {file}', { file: t.file }))}</div>`;
      if (!t.text) html += `<div class="note warn">${esc(T('tplNone', 'В файле шаблонов нет раздела «{head}».', { head: '## Шаблон: ' + t.kind }))}</div>`;
    }
    html += '</div></div>';
    // t1237 (d231): the general rules (part 1 of the prompt) as a collapsed block above the template: to compare without going back to the prompt.
    const rp = pv.r && pv.r.parts ? pv.r.parts.find((/** @type {any} */ x) => x.key === 'rules') : null;
    if (rp) html += `<details class="psec" data-part="rules"><summary class="phd"><span class="pn">${rp.n}</span><span class="pt">${esc(T('part.rules', rp.title))}</span>`
      + `<span class="pnote">${esc(T('pnote.rules', rp.note))}</span></summary><pre class="box">${esc(rp.text)}</pre></details>`;
    if (t && t.text) html += `<div class="psec" data-part="template"><div class="phd"><span class="pn">3</span><span class="pt">${esc(T('part.kind', 'Шаблон вида работы'))}</span>`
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
      pv.copied = T('copied', 'скопировано');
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
  const secName = (/** @type {string} */ k) => { const s = RM_PASSPORT.find((x) => x.key === k); return s ? T(`pass.${k}`, s.ru) : k; };
  const pquote = (/** @type {string[]} */ ks) => ks.map((k) => `«${secName(k)}»`).join(', ');
  const pin = (/** @type {string} */ k) => /** @type {HTMLTextAreaElement} */ (passEl.querySelector(`textarea[data-s="${k}"]`));
  const pdirty = (/** @type {string} */ k) => !!ps && !!pin(k) && pnv(pin(k).value) !== pnv(ps.base[k]);
  /** The view frame, once at open: input lives in the fields, a redraw touches only labels and marks. */
  const passHtml = () => '<div class="ctop"><div class="cbar"><span class="back" data-sact="back"></span><span class="ttl"></span><span class="pbadge"></span>'
    + `<span class="grow"></span><label class="plang"><span></span><select data-plang>${BOARD_LANGS.map((k) => `<option value="${k}">${esc(langName(k))}</option>`).join('')}</select></label><span class="saved"></span>`
    + '<span class="cbtns"><button type="button" class="btn pri" data-sact="save"></button></span></div><div class="notes"></div></div>'
    + RM_PASSPORT.map((s, i) => `<div class="box psec" data-sec="${esc(s.key)}"><div class="phd"><span class="pn">${String(i + 1).padStart(2, '0')}</span>`
      + `<span class="pt" data-pt="${esc(s.key)}"></span><span class="pnote warn" hidden></span></div>`
      + `<textarea data-s="${esc(s.key)}" rows="1" spellcheck="false"${s.mono ? ' class="mono"' : ''}></textarea><div class="ext" hidden></div></div>`).join('');
  const paintPassport = () => {
    if (!ps) return;
    const p = last && last.passport;
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (passEl.querySelector(s));
    q('[data-sact="back"]').textContent = `‹ ${psBack ? T('passBackPrompt', 'промпт') : T('passBack', 'роадмап')}`;
    q('.cbar .ttl').textContent = T('passport', 'Паспорт проекта');
    q('.pbadge').innerHTML = p ? passBadge(p) : '';
    const any = PASS_KEYS.some(pdirty);
    const sb = /** @type {HTMLButtonElement} */ (q('[data-sact="save"]'));
    sb.textContent = T('save', 'Сохранить');
    sb.title = T('pe.saveTitle', 'Записать в passport.md разделы, которые вы поменяли. Остальные строки файла не меняются');
    sb.disabled = ps.busy || !any || !p;
    q('.cbar .saved').textContent = any ? '' : ps.saved;
    // Board language (t1429): a chosen but unconfirmed language stays in the list; otherwise the language from the passport.
    const pl = /** @type {HTMLSelectElement} */ (q('select[data-plang]'));
    q('.plang > span').textContent = T('pl.cap', 'Язык доски');
    pl.title = T('pl.title', 'На этом языке программа пишет в файлы доски статусы и подписи полей. Карты на любом из четырёх языков читаются всегда');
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
      mark.textContent = `● ${!hid ? T('passNotFilled', 'не заполнено') : p.hiddenBy === 'pair' ? T('passBoxed', 'в файле только внутри блока кода ``` — если это не образец, уберите ``` вокруг')
        : T('passHidden', 'в файле внутри блока кода: выше ``` без пары')}`;
      e.placeholder = T('passEmptySec', 'раздел пуст — агент не узнает об этом');
      const x = /** @type {HTMLElement} */ (box.querySelector('.ext'));
      x.hidden = !has;
      x.textContent = has ? T('inFile', 'в файле: {v}', { v: ps.ext[s.key] || '—' }) : '';
    }
    const n = ps.notes;
    const acts = (/** @type {[string, string][]} */ list) => `<div class="acts">${list.map(([a, t]) => `<button type="button" class="btn" data-snote="${a}">${esc(t)}</button>`).join('')}</div>`;
    let html = '';
    const L = ps.lang;
    if (L.want) {
      html += `<div class="note warn" data-n="lang">${esc(T('pl.ask', 'Сменить язык доски на «{lang}»? Программа перепишет статусы и подписи полей во всех файлах доски. Прежние файлы — в папку бэкапа рядом с папкой доски.', { lang: langName(L.want) }))}`
        + acts([['langOk', L.busy ? T('pl.busy', 'Переписываю…') : T('pl.ok', 'Сменить язык')], ['langNo', T('pl.no', 'Не менять')]]) + '</div>';
    }
    if (L.note) html += `<div class="note ${L.note.kind}" data-n="langNote">${esc(L.note.text)}${acts([['langGot', T('gotIt', 'Понятно')]])}</div>`;
    if (n.gone) html += `<div class="note bad">${esc(n.gone)}</div>`;
    if (n.err) html += `<div class="note bad" data-n="err">${esc(n.err)}</div>`;
    if (n.clash.length) {
      html += `<div class="note warn" data-n="clash">! ${esc(T('pe.clash', 'Файл паспорта изменился снаружи. Вы правили {fields}, а в файле теперь другое — оно показано под разделом.', { fields: pquote(n.clash) }))}`
        + `${n.upd.length ? ` ${esc(T('pe.updAlso', 'Нетронутые разделы обновлены: {fields}.', { fields: pquote(n.upd) }))}` : ''}`
        + acts([['take', T('takeFile', 'Взять из файла')], ['mine', T('keepMine', 'Оставить моё')]]) + '</div>';
    } else if (n.upd.length) {
      html += `<div class="note info" data-n="upd">${esc(T('pe.upd', 'Файл паспорта изменился снаружи: обновлены {fields}.', { fields: pquote(n.upd) }))}${acts([['ok', T('gotIt', 'Понятно')]])}</div>`;
    }
    if (n.leave) {
      html += `<div class="note warn" data-n="leave">${esc(T('leave', 'Не сохранено: {fields}.', { fields: pquote(PASS_KEYS.filter(pdirty)) }))}`
        + acts([['drop', T('dropLeave', 'Выйти без сохранения')], ['stay', T('stay', 'Остаться')]]) + '</div>';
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
    if (!ps) return;
    const p = last && last.passport;
    if (p) { ps.notes.gone = ''; psync(p); paintPassport(); return; }
    if (!PASS_KEYS.some(pdirty)) { closePassport(); return; }
    const e = last && last.errors ? last.errors.find((/** @type {any} */ x) => x.file === 'passport.md') : null;
    ps.notes.gone = e ? T('pe.goneBad', 'Файл passport.md с ошибкой: {why}. Ваши правки на месте; сохранить получится, когда файл исправят.', { why: e.reason })
      : T('pe.goneNone', 'Файла passport.md больше нет в папке доски. Ваши правки на месте, но сохранить их некуда.');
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
      ps.notes.err = T('pe.saveClash', 'Не сохранено: сначала решите, что оставить в разделах {fields} — из файла или своё.', { fields: pquote(Object.keys(ps.ext)) });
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
      ps.notes.err = refusal(r, 'pe', pquote) || T('saveFail', 'Не сохранено: {why}. Введённое на месте.', { why: (r && r.error) || '?' });
      paintPassport();
      return;
    }
    // What was written is the new base at once, before the board event: otherwise an own write would look like an outside edit.
    for (const k of ks) ps.base[k] = secVal(r.item, k);
    ps.notes.err = '';
    ps.notes.leave = null;
    psync(r.item);
    const d = new Date();
    ps.saved = T('savedAt', 'сохранено {t}', { t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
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
    ps.lang.note = { kind: 'warn', text: T('pl.dirty', 'Сначала сохраните правки паспорта: смена языка перепишет и его файл.') };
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
    if (!r || r.error) ps.lang.note = { kind: 'bad', text: T('pl.fail', 'Язык не сменён: {why}', { why: (r && r.error) || '?' }) };
    else {
      if (last) last.lang = r.lang === 'ru' ? '' : r.lang;
      const skip = Array.isArray(r.skipped) && r.skipped.length
        ? ` ${T('pl.skipped', 'Не тронуто: {files}.', { files: r.skipped.map((/** @type {any} */ x) => `${x.file} — ${x.reason}`).join('; ') })}` : '';
      ps.lang.note = { kind: skip ? 'warn' : 'info', text: T('pl.done', 'Язык доски — {lang}. Переписано файлов: {n}. Прежние файлы — в {backup}.', { lang: langName(r.lang), n: r.changed.length, backup: r.backup }) + skip };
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
    if (!cards.length || done.length < cards.length || phDone(f)) return '';
    const miss = f.criteria.filter((/** @type {any} */ c) => !c.done);
    const a = fz && fz.acc;
    let h = `<div class="box cbox acc"><div class="cap">${esc(T('fz.accCap', 'Все карты готовы — фазу можно принять'))}</div>`;
    h += miss.length ? `<div class="tx">${esc(T('fz.accMiss', 'Не отмечены признаки:'))}</div>` + miss.map((/** @type {any} */ c) => `<div class="crit"><span class="si muted">·</span><span class="ct">${esc(c.text)}</span></div>`).join('')
      : f.criteria.length ? `<div class="tx">${esc(T('fz.accAll', 'Все признаки отмечены — осталось поставить статус «готова».'))}</div>`
        : `<div class="tx none">${esc(T('fz.accNoCrit', 'Признаков нет — по чему принимать, решает человек.'))}</div>`;
    h += `<div class="acts"><button type="button" class="btn" data-zact="accept"${a && a.busy ? ' disabled' : ''} title="${esc(T('fz.accTitle', 'То же, что kermach roadmap accept {id}: факты фазы и инструкция главной сессии', { id: f.id }))}">${esc(T('fz.accept', 'Принять фазу'))}</button></div>`;
    if (a && a.err) h += `<div class="note bad">${esc(a.err)}</div>`;
    if (a && a.text) h += `<div class="tx">${esc(T('fz.accHow', 'Отдайте главной сессии команду kermach roadmap accept {id} или этот текст; статус «готова» ставится после приёмки.', { id: f.id }))}</div><pre class="acctx" style="white-space:pre-wrap;user-select:text;max-height:24em;overflow:auto">${esc(a.text)}</pre>`;
    return h + '</div>';
  };
  const acceptClick = () => {
    if (!fz || (fz.acc && fz.acc.busy)) return;
    const z = fz, id = fz.id;
    z.acc = { busy: true, text: '', err: '' };
    paintPhase();
    api('accept', id).then((/** @type {any} */ r) => {
      if (fz !== z) return;
      z.acc = r && typeof r.text === 'string' ? { busy: false, text: r.text, err: '' } : { busy: false, text: '', err: T('fz.accFail', 'Приёмка не собрана: {why}', { why: (r && r.error) || '?' }) };
      if (!r || r.error) host.log(`приёмка ${id}: ${(r && r.error) || '?'}`);
      paintPhase();
    }, (/** @type {any} */ e) => { if (fz !== z) return; z.acc = { busy: false, text: '', err: String((e && e.message) || e) }; paintPhase(); });
  };
  const fzPhase = () => { const id = fz && fz.id; return id && last && last.phases ? last.phases.find((/** @type {any} */ x) => x.id === id) : null; };
  const paintPhase = () => {
    if (!fz) return;
    const f = fzPhase();
    const n = fz.notes;
    const ok = `<div class="acts"><button type="button" class="btn" data-znote="ok">${esc(T('gotIt', 'Понятно'))}</button></div>`;
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-zact="back">‹ ${esc(T('back', 'роадмап'))}</span>`;
    if (f) {
      const st = phStatus(f);
      html += `<span class="ttl">${esc(T('phase', 'Фаза {n}', { n: f.num }))} · ${esc(f.title || f.id)}</span>`
        + `<span class="pill fst${st === 'готова' ? ' ok' : ''}">${st === 'идёт' ? '▶ ' : st === 'готова' ? '✓ ' : ''}${esc(phaseWord(st))}</span>`;
    }
    html += '</div><div class="notes">';
    if (n.gone) html += `<div class="note bad">${esc(n.gone)}</div>`;
    if (n.err) html += `<div class="note bad" data-n="err">${esc(n.err)}</div>`;
    if (n.clash) html += `<div class="note warn" data-n="clash">! ${esc(T('fz.clash', 'Признаки фазы изменились снаружи, пока вы отмечали. Показано как в файле, ваша отметка не записана — щёлкните ещё раз.'))}${ok}</div>`;
    else if (n.upd) html += `<div class="note info" data-n="upd">${esc(T('fz.upd', 'Файл фазы изменился снаружи: показано как в файле.'))}${ok}</div>`;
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
        + ` aria-disabled="${fz && fz.busy}" title="${esc(T('fz.critTitle', 'Щелчок — отметить или снять. Сразу пишется в файл фазы'))}">`
        + `<span class="si ${c.done ? 'ok' : 'muted'}">${c.done ? '✓' : '·'}</span><span class="ct">${esc(c.text)}</span></div>`).join('')
        : none(T('fz.noCrit', 'признаков нет — фаза готова по статусу в файле'));
      let health = hl ? `<div class="hl h ${hl[0]}"><span class="dot ${hl[0]}"></span>${esc(T(`health.${hl[1]}`, hl[2]))}</div>` : none(f.health || T('fz.noHealth', 'не задано'));
      if (f.healthWhy) health += `<div class="hwhy">${esc(T('fz.why', 'почему: {why}', { why: f.healthWhy }))}</div>`;
      const by = [f.healthBy ? T('fz.by', 'поставил {by}', { by: f.healthBy }) : '', f.healthAt].filter(Boolean).join(' · ');
      if (by) health += `<div class="hby">${esc(by)}</div>`;
      const pct = cards.length ? Math.round((done.length / cards.length) * 100) : 0;
      html += '<div class="box cbox">'
        + row2(T('fz.goal', 'цель'), f.goal ? `<div class="tx">${esc(f.goal)}</div>` : none(T('fz.noGoal', 'не задана')))
        + row2(T('fz.crit', 'признаки готовности'), crit)
        + row2(T('fz.health', 'здоровье'), health)
        + row2(T('fz.progress', 'прогресс'), `<div class="prog"><div class="bar"><i style="width:${pct}%"></i></div>`
          + `<span>${esc(I18n.n('roadmap.fz.doneOf', cards.length, ['готово {done} из {n} карты', 'готово {done} из {n} карт', 'готово {done} из {n} карт'], { done: done.length }))}</span></div>`)
        + '</div>'
        + acceptBox(f, cards, done)
        + `<div class="box cbox"><div class="cap">${esc(T('fz.cards', 'Карты'))}</div><div class="cards">`
        + (cards.length ? cards.map((/** @type {any} */ c) => cardRow(c, byId)).join('') : `<div class="none">${esc(T('noCards', 'В фазе пока нет карт'))}</div>`) + '</div></div>';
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
      fz.notes.gone = e ? T('fz.goneBad', 'Файл {file} с ошибкой: {why}', { file, why: e.reason }) : T('fz.goneNone', 'Файла {file} больше нет в папке доски.', { file });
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
      fz.notes.err = T('fz.saveFail', 'Отметка не записана: {why}', { why: (r && r.error) || '?' });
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
  const phaseName = (/** @type {any} */ f) => `${T('phase', 'Фаза {n}', { n: f.num })} · ${f.title || f.id}`;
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
    const ok = `<div class="acts"><button type="button" class="btn" data-inote="ok">${esc(T('gotIt', 'Понятно'))}</button></div>`;
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-iact="back">‹ ${esc(T('back', 'роадмап'))}</span><span class="ttl">${esc(T('inbox', 'Входящие'))}</span>`
      + `<span class="crumb">${esc(I18n.n('roadmap.ib.count', list.length, ['{n} карта без фазы', '{n} карты без фазы', '{n} карт без фазы']))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    if (st.clash) html += `<div class="note warn" data-n="clash">! ${esc(st.clash)}${ok}</div>`;
    html += '</div></div>';
    if (!list.length) html += `<div class="none">${esc(T('ib.empty', 'Карт без фазы нет. Карта, которую завели без фазы, появится здесь.'))}</div>`;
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
        + `<span class="tt" data-iopen="${id}" title="${esc(T('ib.openTitle', 'Открыть карту: все поля'))}">${esc(c.title || c.id)}</span>`
        + (like ? `<span class="like" title="${esc(T('ib.likeTitle', 'Похожий заголовок у {id}: «{title}». Возможно, это та же задача', { id: like, title: lc ? lc.title : '' }))}">`
          + `${esc(T('ib.like', 'похоже на {id}', { id: like }))}</span>` : '')
        + `</div>${src ? `<div class="src">${esc(src)}</div>` : ''}`
        + (lost ? `<div class="lost">${esc(T('ib.lost', 'Фаза {phase} не читается: в файле {phase}.md ошибка. Исправьте файл — карта вернётся в фазу сама', { phase: lost }))}</div>` : '')
        + '<div class="iacts">'
        + (ps.length ? `<select data-ipick="${id}"${busy}>${lost && !sel ? `<option value="" selected disabled>${esc(T('ib.lostPick', '{phase} — выберите фазу', { phase: lost }))}</option>` : ''}${ps.map((/** @type {any} */ f) => `<option value="${esc(f.id)}"${f.id === sel ? ' selected' : ''}>${esc(phaseName(f))}</option>`).join('')}</select>` : '')
        + `<button type="button" class="btn" data-imove="${id}"${ps.length && sel ? busy : ' disabled'} title="${esc(ps.length ? T('ib.moveTitle', 'Записать фазу в файл карты. Номер карты не меняется')
          : T('ib.noPhase', 'Фаз пока нет: перенести некуда'))}">${esc(T('ib.move', 'перенести в фазу'))}</button>`
        + `<button type="button" class="btn cl" data-iclose="${id}"${busy} title="${esc(T('ib.closeTitle', 'Поставить карте статус «готово». Файл и номер остаются'))}">${esc(T('ib.close', 'закрыть'))}</button></div></div>`;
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
    if (r && r.clash) st.clash = T('ib.clash', 'Карта {id} изменилась снаружи: показано как в файле, действие не записано. Сделайте его ещё раз.', { id });
    else if (!r || r.error || !r.item) {
      st.err = T('ib.fail', '{id}: не записано: {why}', { id, why: (r && r.error) || '?' });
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
    ibWrite(id, { phase: f.id }, { phase: c.phase }, T('ib.moved', '{id} · {title} перенесена в «{phase}», номер тот же', { id, title: c.title || id, phase: phaseName(f) }));
  };
  const ibClose = (/** @type {string} */ id) => {
    const c = last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null;
    if (!c) return;
    // closed is set by the main part (update with status "done").
    ibWrite(id, { status: 'готово' }, { status: c.status }, T('ib.closed', '{id} · {title} закрыта', { id, title: c.title || id }));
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
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-hact="back">‹ ${esc(T('back', 'роадмап'))}</span><span class="ttl">${esc(T('hm.title', 'Проверить человеку'))}</span>`
      + `<span class="crumb">${esc(T('hm.open', 'открыто: {n}', { n: open }))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    html += '</div></div>';
    if (!open) html += `<div class="none">${esc(T('hm.empty', 'Открытых нет. Строка «Не проверено человеком» из файла фазы появится здесь.'))}</div>`;
    for (const f of list) {
      const rows = (f.human || []).filter((/** @type {any} */ h) => !hideDone || h.state === 'open');
      if (!rows.length) continue;
      html += `<div class="hmph">${esc(phaseName(f))}</div>`;
      for (const h of rows) {
        const id = esc(h.id);
        if (h.state !== 'open') {
          const mark = h.state === 'skip' ? T('hm.skipAt', 'не нужно {date}: {why}', { date: h.date, why: h.why }) : T('hm.doneAt', 'проверил {date}', { date: h.date });
          html += `<div class="box ibox" data-hid="${id}"><div class="ih"><span class="num">${id}</span><span class="hmtx hmshut">${esc(h.text)}</span></div><div class="hmmark">${esc(mark)}</div></div>`;
          continue;
        }
        const busy = st.busy.has(h.id) ? ' disabled' : '';
        html += `<div class="box ibox" data-hid="${id}"><div class="ih"><span class="num">${id}</span><span class="hmtx">${esc(h.text)}</span></div><div class="iacts">`
          + (st.ask === h.id
            ? `<input type="text" data-hwhy="${id}" spellcheck="false" placeholder="${esc(T('hm.why', 'Почему не нужно'))}"><button type="button" class="btn" data-hsave="${id}"${busy}>${esc(T('hm.save', 'записать'))}</button>`
              + `<button type="button" class="btn cl" data-hact="cancel">${esc(T('hm.cancel', 'отмена'))}</button>`
            : `<button type="button" class="btn" data-hdone="${id}"${busy} title="${esc(T('hm.doneTitle', 'Дописать в строку файла фазы отметку с датой. Строка остаётся'))}">${esc(T('hm.done', 'проверил'))}</button>`
              + `<button type="button" class="btn cl" data-hskip="${id}"${busy} title="${esc(T('hm.skipTitle', 'Дописать в строку файла фазы отметку с датой и причиной. Строка остаётся'))}">${esc(T('hm.skip', 'не нужно'))}</button>`)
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
      st.err = T('hm.fail', '{id}: не записано: {why}', { id, why: (r && r.error) || '?' });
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
  const NT_TYPES = [['new', 'nt.new', 'новые'], ['taken', 'nt.taken', 'взятые'], ['dropped', 'nt.dropped', 'снятые'], ['all', 'nt.all', 'все']];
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
    let html = `<div class="ctop"><div class="cbar"><span class="back" data-nact="back">‹ ${esc(T('back', 'роадмап'))}</span><span class="ttl">${esc(T('nt.title', 'Заметки'))}</span>`
      + `<span class="crumb">${esc(T('nt.count', 'новых: {n}, всего: {all}', { n: fresh.length, all: all.length }))}</span></div><div class="notes">`;
    if (st.err) html += `<div class="note bad" data-n="err">${esc(st.err)}</div>`;
    html += '</div></div>';
    html += `<div class="nth"><div class="seg">${NT_TYPES.map(([v, k, ru]) => `<button type="button" data-ntype="${esc(v)}" class="${v === st.type ? 'on' : ''}">${esc(T(k, ru))}</button>`).join('')}</div>`
      + (st.sel.size ? `<button type="button" class="btn" data-ntakesel="1"${off} title="${esc(T('nt.takeSelTitle', 'Завести одну карту из отмеченных заметок'))}">${esc(T('nt.takeSel', 'одна карта из отмеченных: {n}', { n: st.sel.size }))}</button>` : '')
      + '</div>';
    for (const m of st.made) html += `<div class="moved"><b>→</b> ${esc(m)}</div>`;
    if (!list.length) html += `<div class="none">${esc(st.type === 'new' ? T('nt.empty', 'Новых заметок нет. Заметку, которую запишет агент, вы увидите здесь.') : T('nt.none', 'Таких заметок нет.'))}</div>`;
    for (const d of list) {
      const id = esc(d.id);
      const text = noteText(d);
      const meta = [d.card, madeAt(d.date), (d.files || []).join(', ')].filter(Boolean).join(' · ');
      html += `<div class="box ibox" data-nid="${id}"><div class="ih">`
        + (noteNew(d) ? `<input type="checkbox" data-nsel="${id}"${st.sel.has(d.id) ? ' checked' : ''}${off} title="${esc(T('nt.selTitle', 'Отметить: из нескольких заметок можно завести одну карту'))}">` : '')
        + `<span class="num">${id}</span><span class="tt" data-nopen="${id}" title="${esc(T('nt.openTitle', 'Показать или свернуть весь текст'))}">${esc(d.title || d.id)}</span></div>`
        + (meta ? `<div class="src">${esc(meta)}</div>` : '')
        + (text ? `<div class="ntx${st.open.has(d.id) ? ' all' : ''}">${esc(text)}</div>` : '');
      if (d.cancelled) html += `<div class="nmark">${esc(T('nt.droppedAt', 'снята {date}: {why}', { date: madeAt(d.cancelled), why: d.dropWhy || '—' }))}</div>`;
      else if (d.taken) html += `<div class="nmark">${esc(T('nt.takenIn', 'взята в карту'))} <span class="lnk" data-ncard="${esc(d.taken)}">${esc(d.taken)}</span></div>`;
      else {
        html += '<div class="iacts">' + (st.ask === d.id
          ? `<input type="text" data-nwhy="${id}" spellcheck="false" placeholder="${esc(T('nt.why', 'Почему снять'))}"><button type="button" class="btn" data-nsave="${id}"${off}>${esc(T('nt.save', 'записать'))}</button>`
            + `<button type="button" class="btn cl" data-nact="cancel">${esc(T('nt.cancel', 'отмена'))}</button>`
          : `<button type="button" class="btn" data-ntake="${id}"${off} title="${esc(T('nt.takeTitle', 'Завести карту во «Входящих» с заголовком и текстом заметки. Номер карты запишется в заметку'))}">${esc(T('nt.take', 'в карту'))}</button>`
            + `<button type="button" class="btn cl" data-ndrop="${id}"${off} title="${esc(T('nt.dropTitle', 'Записать дату и причину в файл заметки. Файл остаётся'))}">${esc(T('nt.drop', 'снять'))}</button>`) + '</div>';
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
      st.err = T('nt.fail', '{id}: не записано: {why}', { id: ids.join(', '), why: (r && r.error) || '?' });
      host.log(`${ids.join(', ')}: в «Заметках» не записано: ${(r && r.error) || '?'}`);
    } else {
      st.sel.clear();
      st.made.push(T('nt.made', '{ids}: карта {card} во «Входящих»', { ids: ids.join(', '), card: r.card }));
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
      st.err = T('nt.fail', '{id}: не записано: {why}', { id, why: (r && r.error) || '?' });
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
  const DC_TYPES = [['all', 'decsAll', 'все'], ['решение', 'decsDec', 'решения'], ['тупик', 'decsDead', 'тупики'], ['договорённость', 'decsPact', 'договорённости'], ['wrong', 'decsWrong', 'посмотреть'], ['patt', 'decsPatt', 'паттерны']];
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
    return `<div class="dlike"><span class="lt" title="${esc(T('dc.likeTitle', 'Текст похож на {id}: «{title}». Возможно, это та же причина, записанная ещё раз', { id: to, title: old.title || to }))}">`
      + `${esc(T('dc.like', 'похожа на {id}: {title}', { id: to, title: old.title || to }))}</span>`
      // t1030: dN is already in an approved pattern: the repeat is appended to the pattern, not to dN.
      + (pat ? `<span class="dinp" title="${esc(T('dc.inPatTitle', '{id} уже собрана в утверждённый паттерн {p}: повтор лучше дописать в {p}', { id: to, p: pat }))}">`
        + `${esc(T('dc.inPat', '{id} в паттерне {p}', { id: to, p: pat }))}</span>` : '')
      + `<button type="button" data-dmerge="${esc(d.id)}" data-into="${esc(to)}" class="${sure ? 'sure' : ''}"${busy ? ' disabled' : ''}`
      + ` title="${esc(T('dc.mergeTitle', 'Дописать эту запись в {id}: её карта попадёт в «повторы», текст — в конец {id}, файл {self} удалится', { id: to, self: d.id }))}">`
      + `${esc(sure ? T('dc.mergeSure', 'точно объединить?') : T('dc.merge', 'объединить'))}</button>`
      // t969: as the second button: the t835 probe takes the first. One click: writes one header line, the rollback is removing the number from differs.
      + `<button type="button" class="dnot" data-ddiffer="${esc(d.id)}" data-other="${esc(to)}"${differBusy === d.id ? ' disabled' : ''}`
      + ` title="${esc(T('dc.differTitle', 'Это другая причина: пометка уйдёт, в шапку {self} допишется differs: {id}. Вернуть — убрать {id} из differs в файле', { id: to, self: d.id }))}">`
      + `${esc(T('dc.differ', 'не похоже'))}</button></div>`
      // t937: the "Cause:" lines of both records: half of the "similar" pairs are about different causes (t835b: 10 of 32 on t881), the title does not show it.
      + `<div class="dwhy">${[d, old].map((x) => { const [why, alt] = cause(x); return `<div data-why="${esc(x.id)}"${alt ? ` class="alt" title="${esc(T('dc.altCause', 'строки «Причина:» нет — показана другая строка записи'))}"` : ''}><b>${esc(x.id)}</b> ${esc(why || T('dc.noCause', 'строки «Причина:» нет'))}</div>`; }).join('')}</div>`;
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
      + ` title="${esc(T('dc.pactTitle', 'Утвердить правило: в шапку {id} — type: {pact} и agent: {human}, запись пойдёт в «Свежее» каждой карты. Вернуть — type: {dec} и agent: {agent} в файле',
        // The file field values are Russian in any window language: board.js reads them.
        { id: d.id, agent: d.agent || '—', pact: 'договорённость', human: 'человек', dec: 'решение' }))}">`
      + `${esc(T('dc.pact', 'сделать договорённостью'))}</button></div>`);
  /**
   * "Portable conclusion" and stack (t990): the cause is in foreign code (a theme, a plugin, a library, t988). There is no section in d.text, board.js gives it in d.portable.
   * If there is neither, there is no block. @param {any} d
   */
  const portRow = (d) => {
    const stack = Array.isArray(d.stack) ? d.stack : [];
    if (!stack.length && !d.portable) return '';
    return `<div class="dport"><div class="dph"><b>${esc(T('dc.portable', 'Переносимый вывод'))}</b>`
      + (stack.length ? `<span title="${esc(T('dc.stackTitle', 'Чей код виноват: тема, плагин или библиотека (stack в шапке)'))}">${esc(T('dc.stack', 'стек: {list}', { list: stack.join(', ') }))}</span>` : '')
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
      + `<button type="button" data-dwok="${esc(d.id)}"${off} title="${esc(T('dc.wrongOkTitle', 'Запись верна: из wrong в шапке {id} уйдут {list}, строки «{bad}» станут «{good}», агенты снова её получат. Прежние строки — в журнале программы',
        // The words of the file lines are Russian in any window language: board.js writes and reads them.
        { id: d.id, list: d.wrong.join(', '), bad: 'Неверно', good: 'Проверено человеком' }))}">`
      + `${esc(T('dc.wrongOk', 'верна'))}</button>`
      + `<button type="button" class="dnot" data-dwcancel="${esc(d.id)}"${off} title="${esc(T('dc.wrongCancelTitle', 'Запись неверна: в шапку {id} — cancelled с сегодняшней датой, агентам она больше не подаётся. Вернуть — убрать cancelled в файле', { id: d.id }))}">`
      + `${esc(T('dc.wrongCancel', 'отменить'))}</button></div></div>`;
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
      const st = ok ? T('dc.pOk', 'утвердил человек {d}: агенты получают его первой строкой «Заметок к задаче»', { d: d.approved })
        : d.approved ? T('dc.pEdited', 'ждёт утверждения: текст правили после {d} или approved: вписан не кнопкой', { d: d.approved })
          : T('dc.pWait', 'ждёт утверждения — агентам не подаётся');
      return `<div class="dpatt${ok ? '' : ' wait'}" data-patt="${ok ? 'ok' : 'wait'}"><span>${esc(st)}</span>`
        + (from ? `<span class="kw">${esc(T('dc.pFrom', 'собран из {list}', { list: from }))}</span>` : '')
        + (ok ? '' : `<button type="button" data-pok="${esc(d.id)}"${off} title="${esc(T('dc.pOkTitle', 'Программа запомнит отпечаток текста, в шапку {id} — approved: сегодня. Агенты получат паттерн в каждом задании проекта, а записи {list} — уже не отдельно. Правка текста снимет утверждение', { id: d.id, list: from || '—' }))}">`
          + `${esc(T('dc.pApprove', 'утвердить'))}</button>`) + '</div>';
    }
    const c = candOf(d.id);
    if (!c) return '';
    const list = [d.id, ...c.members].join(', ');
    return `<div class="dpatt" data-pcand="${esc(d.id)}"><span title="${esc(T('dc.pCandTitle', 'Похоже, у записей одна причина: {list}. Паттерн — одно правило вместо них. Текст напишет агент по карте, утверждаете вы', { list }))}">`
      + `${esc(T('dc.pCand', 'похоже на паттерн: {id} и ещё {n}', { id: d.id, n: c.n - 1 }))}</span>`
      + `<span class="kw">${esc([c.members.join(', '), c.repeats.length ? T('dc.pRep', 'повторы в картах: {list}', { list: c.repeats.join(', ') }) : ''].filter(Boolean).join('; '))}</span>`
      + (c.card ? `<span class="lnk" data-dopen="${esc(c.card)}">${esc(T('dc.pCard', 'собирается в карте {id}', { id: c.card }))}</span>`
        : `<button type="button" data-pmake="${esc(d.id)}"${off} title="${esc(T('dc.pMakeTitle', 'Завести во «Входящих» карту «{title}»: агент прочтёт записи и напишет паттерн. Агентам он пойдёт только после «утвердить»', { title: `Собрать паттерн из ${list}` }))}">`
          + `${esc(T('dc.pMake', 'собрать в паттерн'))}</button>`)
      + `<button type="button" class="dnot" data-pno="${esc(d.id)}"${off} title="${esc(T('dc.pNoTitle', 'Причины разные: в шапку {id} — pattern: {no}, паттерн вокруг {id} больше не предлагается. Вернуть — убрать строку в файле', { id: d.id, no: 'нет' }))}">`
      + `${esc(T('dc.pNo', 'не паттерн'))}</button></div>`;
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
    mergeErr = r && r.error ? T('dc.pErr', 'Не записано: {error}', { error: r.error }) : '';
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
    if (crumb) crumb.textContent = I18n.n('roadmap.dc.count', list.length, ['{n} запись', '{n} записи', '{n} записей']);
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
    if (!list.length) html = `<div class="none">${esc(all.length ? T('dc.none', 'Под фильтр ничего не подошло.') : T('dc.empty', 'Записей пока нет. Агент заводит их файлами d<N>.md рядом с картами.'))}</div>`;
    for (const d of list) {
      const [cls, label] = dLabel(d);
      const ref = (d.card ? (cards.has(d.card) ? `<span class="lnk" data-dopen="${esc(d.card)}" title="${esc(T('dc.openTitle', 'Открыть карту {id}', { id: d.card }))}">${esc(d.card)}</span>` : `<span>${esc(d.card)}</span>`) : '')
        + d.files.map((/** @type {string} */ f) => `<span>${esc(f)}</span>`).join('');
      // Marks first (t859): the line is cut at the end, the marks must not be lost.
      const dm = [...dMarks(d, day), day(d.date), d.agent].filter(Boolean).join(' · ');
      const dmFull = [...dMarks(d, day, true), day(d.date), d.agent].filter(Boolean).join(' · ');
      html += `<div class="box drec" data-id="${esc(d.id)}"><div class="dh" title="${esc(`${d.title || d.id}\n${dmFull}`)}"><span class="dt ${cls}">${esc(label)}</span>`
        + `<span class="tt">${esc(d.title || d.id)}</span><span class="dm">${esc(dm)}</span></div>`
        + (shownText(d) ? `<div class="dtx">${esc(shownText(d))}</div>` : '') + portRow(d)
        + (ref ? `<div class="dref">${ref}</div>` : '') + wrongRow(d) + pactRow(d) + pattRow(d) + likeRow(d) + '</div>';
    }
    if (last && last.patternErr) html = `<div class="note warn" data-n="patt">${esc(T('dc.pWarn', 'Утверждения паттернов не читаются: {error}. Паттерны агентам не подаются, их записи подаются как раньше', { error: last.patternErr }))}</div>` + html;
    if (mergeErr) html = `<div class="note warn">${esc(mergeErr)}</div>` + html;
    /** @type {HTMLElement} */ (decsEl.querySelector('.dlist')).innerHTML = html;
  };
  /** The header, input fields and switch: once; the list is paintDecs. */
  const decsFrame = () => {
    const st = dc;
    if (!st) return;
    decsEl.innerHTML = `<div class="ctop"><div class="cbar"><span class="back" data-dact="back">‹ ${esc(st.from ? st.from.id : st.sq ? T('find.back', 'поиск') : T('back', 'роадмап'))}</span><span class="ttl">${esc(T('decs', 'Решения, тупики, договорённости'))}</span>`
      + '<span class="crumb"></span></div></div>'
      + `<div class="dflt"><input type="text" data-dq="card" spellcheck="false" placeholder="${esc(T('dc.cardPh', 'карта, напр. t12'))}" value="${esc(st.card)}">`
      + `<input type="text" data-dq="file" spellcheck="false" placeholder="${esc(T('dc.filePh', 'файл, напр. delivery.ts'))}" value="${esc(st.file)}"></div>`
      + `<div class="seg">${DC_TYPES.map(([v, k, ru]) => `<button type="button" data-dtype="${esc(v)}">${esc(T(k, ru))}</button>`).join('')}</div>`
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
    mergeErr = r && r.error ? T('dc.mergeErr', 'Не объединено: {error}', { error: r.error }) : '';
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
    mergeErr = r && r.error ? T('dc.differErr', 'Не записано «не похоже»: {error}', { error: r.error }) : '';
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
    mergeErr = r && r.error ? T('dc.pactErr', 'Не стала договорённостью: {error}', { error: r.error }) : '';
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
    mergeErr = r && r.error ? T('dc.wrongErr', 'Не записано: {error}', { error: r.error }) : '';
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
    if (!cards.length && !decs.length) html = `<div class="none">${esc(T('find.none', 'Ничего не нашлось'))}</div>`;
    const more = (/** @type {number} */ n) => (n > FIND_MAX ? `<div class="cap">${esc(T('find.more', 'показаны первые {max} из {n} — уточните запрос', { max: FIND_MAX, n }))}</div>` : '');
    if (cards.length) html += `<div class="cap">${esc(I18n.n('roadmap.find.cards', cards.length, ['{n} карта', '{n} карты', '{n} карт']))}</div>`;
    for (const c of cards.slice(0, FIND_MAX)) {
      const f = ps.find((/** @type {any} */ x) => x.id === c.phase);
      const where = inInbox(c) ? T('inbox', 'Входящие') : f ? phaseName(f) : c.phase;
      const sn = inTitle(c.title || '') ? '' : snippet(Object.values(c.fields || {}).join(' '), words);
      html += `<div class="box hit" tabindex="0" data-fopen="${esc(c.id)}"><div class="hh"><span class="num">${marked(c.id, words)}</span><span class="tt">${marked(c.title || c.id, words)}</span></div>`
        + `<div class="hm">${esc([statusWord(c.status), where].filter(Boolean).join(' · '))}</div>${sn ? `<div class="hs">${sn}</div>` : ''}</div>`;
    }
    html += more(cards.length);
    if (decs.length) html += `<div class="cap">${esc(I18n.n('roadmap.find.decs', decs.length, ['{n} запись', '{n} записи', '{n} записей']))}</div>`;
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
      cur.notes.err = T('saveClash', 'Не сохранено: сначала решите, что оставить в полях {fields} — из файла или своё.', { fields: quote(Object.keys(cur.ext)) });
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
      cur.notes.err = refusal(r, 'ce', quote) || T('saveFail', 'Не сохранено: {why}. Введённое на месте.', { why: (r && r.error) || '?' });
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
    cur.saved = T('savedAt', 'сохранено {t}', { t: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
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
    if (!text.trim()) { cur.ansMsg = T('ans.empty', 'Напишите ответ'); paintCard(last && last.cards ? last.cards.find((/** @type {any} */ x) => x.id === id) : null); return; }
    cur.answering = true;
    cur.ansMsg = '';
    ab0();
    answering.add(id);
    const r = await api('answer', id, text).finally(() => answering.delete(id));
    if (!cur || cur.id !== id) return;
    cur.answering = false;
    if (!r || r.error) cur.ansMsg = T('ans.fail', 'Не записано: {why}', { why: (r && r.error) || '?' });
    else {
      box.value = ''; grow(box);
      // t1664: "Run the card again" only when there is no live tab. If sent or waiting, the agent gets the answer by itself.
      // t1767: the wait reason is a code agent.code, words in the window language; without a code (an old main) the agent.why text as it is.
      const head = String(r.head || '').replace(/^## /, ''), ag = r.agent || {};
      const wy = ag.code === 'ask' ? T('ans.why.ask', 'агент показывает запрос разрешения или вопрос с вариантами, поэтому ответ ждёт: он уйдёт агенту, когда на запрос ответят. Ответить можно и в самой вкладке')
        : ag.code === 'typed' ? T('ans.why.typed', 'во вкладке агента набран текст — ответ уйдёт, когда поле опустеет') : String(ag.why || '');
      // t2021: unsure means the daemon did not answer the write in time, and the answer may have arrived. Not "run again": a repeat would give it to the agent twice.
      cur.ansMsg = ag.sent ? T('ans.sent', 'Ответ записан в карту ({head}) и отправлен агенту', { head })
        : ag.unsure ? T('ans.unsure', 'Ответ записан в карту ({head}). Дошёл ли он до агента, неизвестно: вкладка не подтвердила запись вовремя. Посмотрите вкладку, прежде чем отправлять снова; если ответ стоит в поле ввода без отправки — нажмите там Enter', { head })
        : ag.waiting ? T('ans.wait', 'Ответ записан в карту ({head}). Запускать карту не нужно: агент получит его сам{why}', { head, why: wy ? ` — ${wy}` : '' })
        : T('ans.ok', 'Ответ записан в карту ({head}). Запустите карту снова — агент его прочтёт', { head });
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
    if (!r || r.error || !r.item) cur.notes.err = r && r.clash ? T('unpickClash', 'Не снято: строку pick в файле карты уже поменяли') : T('saveFail', 'Не сохранено: {why}. Введённое на месте.', { why: (r && r.error) || '?' });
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
      cur.notes.run = { bad: true, text: T('runFail', 'Не запущено: {why}', { why: (r && r.error) || '?' }) };
      host.log(`${id}: не запущена: ${(r && r.error) || '?'}`);
    } else {
      cur.notes.run = r.skipped ? { bad: false, text: T('runSkipped', 'Запущено, но {why}', { why: r.skipped }) }
        : r.warn ? { bad: true, text: T('runNoStatus', 'Вкладка открыта, но статус не записан: {why}', { why: r.warn }) } : null;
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
      cur.notes.run = { bad: true, text: T('showFail', 'Не показано: {why}', { why: (r && r.error) || '?' }) };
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
    if (act && act.dataset.act === 'crGo') { crFormGo(); return; }
    if (act && act.dataset.act === 'crNo') { /** @type {HTMLElement} */ (cardEl.querySelector('.crform')).hidden = true; return; }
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
    if (r && r.error) { if (r.error !== said) { said = r.error; host.log(`доска не прочитана: ${r.error}`); } last = { error: r.error }; } else last = r;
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
    if (on) load();
  };
  /** The panel goes into the column: under "Files" if they are there, otherwise first; visible if open. The Git list is below. */
  const toRight = () => {
    const files = host.right.querySelector('#plugin-files-panel');
    host.right.insertBefore(panel, files ? files.nextSibling : host.right.firstChild);
    panel.hidden = !open;
  };
  /** The panel moved: the column, the row on the left, the header button; card fields by the new width. */
  const moved = () => { paintRight(); paintRow(); paintFull(); if (cur) growAll(); };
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
   * The reason for an openTask refusal in the window language (t1610): main.js and prompt.js give why { k, v } next to the Russian error. A Russian window and an unknown key use error as it is.
   * @param {any} r the api answer
   */
  const whyOf = (r) => {
    const e = (r && r.error) || '?';
    const w = r && r.why;
    if (I18n.lang() === 'ru' || !w || !Object.hasOwn(WHY, w.k)) return e;
    return WHY[w.k](w.v && typeof w.v === 'object' ? w.v : {});
  };
  /** The task tab name in a refusal reason (t1818): main.js sends bag (compose, newcard, orch) and the Russian of; an unknown bag uses of as it is. @param {any} v */
  const whyTab = (v) => {
    const b = String((v && v.bag) || '');
    if (b === 'compose') return T('why.ofCompose', 'составления');
    if (b === 'newcard') return T('why.ofNewcard', 'новой карты');
    if (b === 'orch') return T('why.ofOrch', 'главной сессии');
    return String((v && v.of) || '');
  };
  /** The first half of longFile (t1818): c is long or cmd, what is "prompt" or "task"; an old answer without c uses the Russian cause as it is. @param {any} v */
  const whyCause = (v) => {
    const what = v.what === 'промпт' ? T('why.whatPrompt', 'промпт') : T('why.whatTask', 'задание');
    if (v.c === 'long') return T('why.causeLong', '{what} {n} знаков длиннее {max}', { what, n: v.n, max: v.max });
    if (v.c === 'cmd') return T('why.causeCmd', 'ядро не передало {what} аргументом ({err})', { what, err: v.err });
    return String(v.cause || '');
  };
  /** @type {Record<string, (v: any) => string>} */
  const WHY = {
    noBoard: (v) => T('why.noBoard', 'доски нет: сначала «Составить роадмап»', v),
    hasBoard: (v) => T('why.hasBoard', 'доска уже есть: папка {dir} заведена', v),
    opening: (v) => T('why.opening', 'вкладка уже открывается', v),
    noDaemon: (v) => T('why.noDaemon', 'демон не ответил, открыта ли вкладка {of}: {e}', { ...v, of: whyTab(v) }),
    reconnecting: (v) => T('why.reconnecting', 'вкладка {of} уже открыта: она ещё подключается после перезапуска', { ...v, of: whyTab(v) }),
    tplRead: (v) => T('why.tplRead', 'задание не прочитано: {e}', v),
    tplNoHead: (v) => T('why.tplNoHead', 'в {file} нет заголовка «## »: задание пустое', v),
    tplBlank: (v) => T('why.tplBlank', 'в {file} после заголовка «## » пусто: задание пустое', v),
    orchRead: (v) => T('why.orchRead', 'задание главной сессии не прочитано: {e}', v),
    noSection: (v) => T('why.noSection', 'в {file} нет раздела «## {head}»', v),
    planMissing: (v) => T('why.planMissing', 'файл плана не найден: {file}', v),
    picking: (v) => T('why.picking', 'окно выбора файла уже открыто', v),
    pickFail: (v) => T('why.pickFail', 'окно выбора файла не открылось: {e}', v),
    longFile: (v) => T('why.longFile', '{cause}, а файл для него не записан: {e}', { ...v, cause: whyCause(v) }),
    tabFail: (v) => T('why.tabFail', 'вкладка не открылась: {e}', v),
  };
  const composeRun = async (how = 'compose') => {
    if (comp.busy) return;
    comp.busy = true; comp.note = null; comp.how = how;
    draw();
    // The window language (t1429) is the language of the new board: main.js will write it into the passport when the agent creates it.
    const r = how === 'compose' ? await api('compose', T('composeTab', 'Роадмап · составить'), I18n.lang(), askFlag('compose'))
      : how === 'adopt' ? await api('adopt', T('adoptTab', 'Роадмап · готовый план'), I18n.lang())
        : await api('pickPlan', T('adoptTab', 'Роадмап · готовый план'), I18n.lang(), T('pickPlanTitle', 'Файл плана'));
    comp.busy = false;
    if (stopped) return;
    // The picker window was cancelled: no tab and no line under the buttons.
    if (r && r.canceled) { draw(); return; }
    if (r && r.load) {
      flagAsk.compose = true;
      comp.note = { bad: true, text: T('composeLoad', 'Стоит флаг нагрузки (СТОП-НАГРУЗКА.txt в папке проекта): ноутбук перегружен, вкладка запустит ещё один claude. Нажмите «Составить роадмап» ещё раз, чтобы открыть всё равно') };
      host.log('составить роадмап: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      // The composing tab is already open (t568): its number is in the "composing…" line, the window goes to it.
      comp.sid = String(r.sid);
      comp.note = { bad: true, text: T('composeAlready', 'Вкладка составления уже открыта, показываю её.') };
      host.pages.show(comp.sid);
    } else if (!r || r.error || !r.session) {
      comp.note = { bad: true, text: T('composeFail', 'Не открыто: {why}', { why: whyOf(r) }) };
      host.log(`составить роадмап: не открыто: ${(r && r.error) || '?'}`);
    } else {
      comp.sid = String(r.session.sid);
      comp.note = { bad: false, text: T('composeOpened', 'Вкладка открыта. Отвечайте агенту в ней: доска появится здесь, когда он заведёт файлы.') };
    }
    draw();
  };
  /** "New card" (t818): the main part opens the tab. When the agent creates a card, the watch sends the board and the card appears by itself. */
  const newcardRun = async () => {
    if (nc.busy) return;
    nc.busy = true; nc.note = null;
    draw();
    const r = await api('newcard', T('newcardTab', 'Роадмап · новая карта'), askFlag('newcard'));
    nc.busy = false;
    if (stopped) return;
    if (r && r.load) {
      flagAsk.newcard = true;
      nc.note = { bad: true, text: T('newcardLoad', 'Стоит флаг нагрузки (СТОП-НАГРУЗКА.txt в папке проекта): ноутбук перегружен, вкладка запустит ещё один claude. Нажмите кнопку «Новая карта» ещё раз, чтобы открыть всё равно') };
      host.log('новая карта: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      // The new card tab is already open: the window goes to it, we do not open a second.
      nc.note = { bad: true, text: T('newcardAlready', 'Вкладка новой карты уже открыта, показываю её.') };
      host.pages.show(String(r.sid));
    } else if (!r || r.error || !r.session) {
      nc.note = { bad: true, text: T('newcardFail', 'Не открыто: {why}', { why: whyOf(r) }) };
      host.log(`новая карта: не открыто: ${(r && r.error) || '?'}`);
    } else {
      nc.note = { bad: false, text: T('newcardOpened', 'Вкладка открыта. Опишите агенту задачу: карта появится здесь, когда он её заведёт.') };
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
    const r = await api('start', T('orchTab', 'Главная сессия'), askFlag('orch'));
    oc.busy = false;
    if (stopped) return;
    if (r && r.load) {
      flagAsk.orch = true;
      nc.note = { bad: true, text: T('orchLoad', 'Стоит флаг нагрузки (СТОП-НАГРУЗКА.txt в папке проекта): ноутбук перегружен, вкладка запустит ещё один агент. Нажмите кнопку «Новая главная сессия» ещё раз, чтобы открыть всё равно') };
      host.log('главная сессия: стоит флаг нагрузки — показано предупреждение');
    } else if (r && r.sid) {
      nc.note = { bad: true, text: T('orchAlready', 'Вкладка главной сессии уже открыта, показываю её.') };
      host.pages.show(String(r.sid));
    } else if (!r || r.error || !r.session) {
      nc.note = { bad: true, text: T('orchFail', 'Не открыто: {why}', { why: whyOf(r) }) };
      host.log(`главная сессия: не открыто: ${(r && r.error) || '?'}`);
    } else {
      nc.note = { bad: false, text: T('orchOpened', 'Вкладка главной сессии открыта: она прочитает журнал и доску и напишет, где мы.') };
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
        waveNote = { phase: ph, text: T('wave.failAll', 'Волна не запущена: {why}', { why: r.error }) };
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
        waveNote = { phase: ph, text: T('wave.resumeFail', 'Волна не продолжена: {why}', { why: r.error }) };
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
        waveNote = { phase: ph, text: why === 'нечего запускать' ? `${T('wave.nothing', 'Нечего запускать')}${skip ? `: ${skip}` : ''}`
          : mode === 'one' ? T('wave.oneFail', 'Пачка не запущена: {why}', { why }) : T('wave.failAll', 'Волна не запущена: {why}', { why }) };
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
    if (ev.key !== 'Escape' || stopped || !sel.ids.size || panel.hidden || body.hidden) return;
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
  /** Marked rows with their model and ceiling. */
  const crPicked = () => [...crEl.querySelectorAll('tr[data-cid]')].filter((tr) => /** @type {HTMLInputElement} */ (tr.querySelector('input[type=checkbox]')).checked).map((tr) => {
    const [model, effort] = String(/** @type {HTMLSelectElement} */ (tr.querySelector('select')).value).split('|');
    return { id: /** @type {HTMLElement} */ (tr).dataset.cid || '', model, effort, budget: String(/** @type {HTMLInputElement} */ (tr.querySelector('input[type=text]')).value).trim() };
  });
  const crSum = () => {
    const p = crPicked();
    const sum = p.reduce((a, x) => a + (Number(x.budget.replace(',', '.').replace('$', '')) || 0), 0);
    const v = /** @type {HTMLElement | null} */ (crEl.querySelector('[data-tile="sum"]'));
    if (v) v.textContent = crMoney(sum);
    const go = /** @type {HTMLButtonElement | null} */ (crEl.querySelector('[data-crp="go"]'));
    if (go) { go.textContent = I18n.n('roadmap.cr.goN', p.length, ['Положить {n} задание', 'Положить {n} задания', 'Положить {n} заданий']); go.disabled = !p.length; }
    const s = /** @type {HTMLElement | null} */ (crEl.querySelector('[data-tile="sumS"]'));
    if (s) s.textContent = I18n.n('roadmap.cr.sumN', p.length, ['{n} карта', '{n} карты', '{n} карт']);
  };
  const crPaint = () => {
    const r = crPlan;
    const nr = new Map(r.rows.map((/** @type {any} */ x, /** @type {number} */ i) => [x.id, i + 1]));
    const rows = r.rows.map((/** @type {any} */ x, /** @type {number} */ i) => {
      const dep = x.depends.length ? `<span class="dep"> · ${esc(T('cr.waits', 'ждёт {n}', { n: x.depends.map((/** @type {string} */ d) => nr.get(d)).join(', ') }))}</span>` : '';
      const off = !!x.why;
      return `<tr data-cid="${esc(x.id)}"${off ? ' class="off"' : ''}><td><input type="checkbox"${off ? '' : ' checked'}></td><td>${i + 1}</td><td>${esc(x.id)}</td>`
        + `<td>${esc(x.title)}${dep}${off ? `<div class="why">${esc(x.why)}</div>` : ''}</td>`
        + `<td><select>${crOptions(x.model, x.effort)}</select></td><td><input type="text" value="${esc(x.budget)}" spellcheck="false"></td></tr>`;
    }).join('');
    const n = r.bar && r.bar.nearest;
    const nx = r.bar && r.bar.next;
    const hours = n ? Math.max(0, Math.round((Date.parse(`${n.expires}T23:59:59`) - Date.now()) / 3600000)) : 0;
    crEl.innerHTML = `<div class="ttl">${esc(T('cr.phaseHead', 'Фазу {ph} на кредиты', { ph: r.phase }))}</div>`
      + `<div class="tx">${esc(T('cr.phaseText', 'Карты «в очереди» по порядку зависимостей. Каждая уйдёт отдельным заданием «агент»; очередь идёт сверху вниз. Модель, усилие и потолок предлагает Kermach — поменяйте, где нужно.'))}</div>`
      + (r.rows.length ? `<div class="tw"><table><thead><tr><th></th><th>№</th><th>${esc(T('cr.colCard', 'карта'))}</th><th>${esc(T('cr.colTitle', 'название'))}</th><th>${esc(T('cr.model', 'Модель и усилие'))}</th><th>${esc(T('cr.colBudget', 'потолок'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`
        : `<div class="tx">${esc(T('cr.phaseEmpty', 'В фазе нет карт «в очереди».'))}</div>`)
      + '<div class="tiles">'
      + `<div class="tile"><div class="k">${esc(T('cr.tileSum', 'Сумма потолков'))}</div><div class="v" data-tile="sum"></div><div class="s" data-tile="sumS"></div></div>`
      + `<div class="tile"><div class="k">${esc(T('cr.tileNear', 'Ближайшее начисление'))}</div><div class="v">${n ? esc(crMoney(n.left)) : '—'}</div><div class="s">${n ? esc(T('cr.tileBurn', 'сгорает {date}, через {h} ч', { date: crDate(n.expires), h: hours })) : esc(T('cr.tileNone', 'начислений нет'))}</div></div>`
      + `<div class="tile"><div class="k">${esc(T('cr.tileNext', 'Дальше'))}</div><div class="v">${nx ? esc(crMoney(nx.left)) : '—'}</div><div class="s">${nx ? esc(T('cr.tileNextS', 'до {date}', { date: crDate(nx.expires) })) : ''}</div></div>`
      + '</div>'
      + `<div class="tx">${esc(T('cr.phaseNote', 'Без галочки — карты «нужен человек», прод и тяжёлые пробы: причина в строке. После работы каждую карту смотрит проверяющий, как сейчас.'))}</div>`
      + `<div class="err" hidden></div><div class="foot"><button type="button" class="btn" data-crp="no">${esc(T('cr.cancel', 'Отмена'))}</button><button type="button" class="btn pri" data-crp="go"></button></div>`;
    crSum();
  };
  crEl.addEventListener('change', () => crSum());
  crEl.addEventListener('input', () => crSum());
  crEl.addEventListener('click', async (ev) => {
    const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-crp]'));
    if (!b || b.disabled) return;
    if (b.dataset.crp === 'no') { crClose(); return; }
    b.disabled = true;
    const r = await api('creditsPhase', crPlan.phase, crPicked());
    const err = /** @type {HTMLElement} */ (crEl.querySelector('.err'));
    if (r && r.error) { err.textContent = r.error; err.hidden = false; b.disabled = false; return; }
    if (r.fail.length) host.log(`кредиты: не ушли — ${r.fail.map((/** @type {any} */ x) => `${x.id}: ${x.error}`).join('; ')}`);
    host.log(`кредиты: фаза ${crPlan.phase} — заданий ${r.sent.length}: ${r.sent.map((/** @type {any} */ x) => `${x.card}→${x.id}`).join(', ')}`);
    crClose();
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
  const bgClock = setInterval(() => { if (open) for (const e of body.querySelectorAll('.bgr .bt')) e.textContent = lasted(Number(/** @type {HTMLElement} */ (e).dataset.since) || 0); }, 60000);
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
