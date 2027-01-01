// @ts-check
// The "History" plugin (t770, stage av1), the window part: a "History" row at the bottom of the left panel (host.side), and a click shows past conversations of Claude, Codex, Antigravity and Grok (t1118) in the right panel.
// The records and search come from the main part (main.js, t769): list, search, details, status, trash, reveal, openCwd, clearIndex; the record format is the Russian-named history plan .md, section 3.
// The window calls nothing at load: the first list and status come on the first opening of the panel. If there is no main part or it answered { error }, a line appears in the panel itself and the journal stays silent.
// The scope "This project / All" and the agent are switches above the list; search has a 250 ms delay and Enter searches at once. In "All" without a search there are groups by project, with "Other folders" last.
// A click on a row shows the details: the first message, the last turns, the folder and branch, and buttons. "..." is the row menu.
// "Continue" is host.openTab({ kind, resume, agent, cwd }) (t768). If it runs in this window's tab, the button is "Go to tab"; if it runs outside Kermach, the button is unavailable and the pid is in the tooltip.
// A conversation of another project offers "Open project" (that project's window, projects.open) and "Copy command"; a folder without a project offers only the command.
// Deletion goes only to the Trash (the main part's trash) and only after a question in a dialog inside the panel: we open no system windows from the page.
// "Full window" shows the same panel as a tab of the top strip (host.pages), like the "Roadmap" (t526). An open panel is not remembered: the project window opens without it.
// "Waiting for you" (t1116) is the third scope: conversations of all projects that wait for an answer, can be continued or are abandoned (the main part's waiting).
//   A row shows the project, agent, state, date and the first line of the agent's last answer; a click performs the row's main action, like a double click in the list.
//   "Done" and "Postpone until..." use the main part's mark; a conversation with a new message after the mark returns by itself.
// The colors are window theme variables with fallback values.
// The new frame (kermach, termius; mockup w24, t2145): the markup is the same, and the look comes from FRAME rules. .nw is visible only in it, and .od only in the old themes.
// There is no header, and its buttons are in "..." at the search field; the menu is the shared one (Dialogs.menu) with groups; the details are short, and the rest is under "More...".
function historySetup(host) {
  const w = /** @type {any} */ (window);
  const esc = (/** @type {any} */ s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const ICON = (/** @type {string} */ d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I_HIST = '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>';
  const I_REFRESH = '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4"/>';
  const I_FULL = '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>';
  const I_SHRINK = '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';
  const I_MORE = '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>';
  const I_CLOSE = '<path d="M6 6l12 12M18 6L6 18"/>';
  const I_SEARCH = '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>';
  /** The color of the full-window "History · project" tab. */
  const TAB_COLOR = '#5B8DEF';
  /** The search delay after the last letter, ms. */
  const SEARCH_MS = 250;

  const FRAME = 'html:is([data-ui="kermach"], [data-ui="termius"]) #plugin-history-panel';
  const frameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');
  const style = document.createElement('style');
  style.id = 'plugin-history-style';
  style.textContent = `
    #plugin-history-panel { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; position: relative; font-size: 12.5px; color: var(--text); outline: 0; }
    #plugin-history-panel[hidden], #plugin-history-panel [hidden] { display: none !important; }
    .pane.page > #plugin-history-panel { outline: 0; }
    #plugin-history-panel .hh { height: 36px; flex-shrink: 0; display: flex; align-items: center; gap: 2px; padding: 0 6px 0 14px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    #plugin-history-panel .hh b { flex: 1; min-width: 0; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #plugin-history-panel .ib { width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; border-radius: var(--corner, 4px); color: var(--muted); flex-shrink: 0; cursor: pointer; }
    #plugin-history-panel .ib:hover { background: var(--hover); color: var(--text); }
    #plugin-history-panel .hs { margin: 8px 10px 6px; display: flex; align-items: center; gap: 6px; background: var(--input, transparent); border: 1px solid var(--line, rgba(141,145,165,.2));
      border-radius: var(--corner, 6px); padding: 0 2px 0 8px; height: 30px; flex-shrink: 0; color: var(--faint, var(--muted)); }
    #plugin-history-panel .hs:focus-within { border-color: var(--accent); }
    #plugin-history-panel .hs input { flex: 1; min-width: 0; background: none; border: 0; color: var(--text); font: inherit; outline: none; }
    #plugin-history-panel .hs .ib { width: 22px; height: 22px; }
    #plugin-history-panel .seg { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; padding: 0 10px 6px; flex-shrink: 0; }
    #plugin-history-panel .seg > div { display: flex; flex-wrap: wrap; gap: 4px; }
    #plugin-history-panel .seg span { padding: 2px 8px; border-radius: var(--corner, 5px); color: var(--muted); border: 1px solid var(--line, rgba(141,145,165,.2)); font-size: 12px; cursor: pointer; white-space: nowrap; }
    #plugin-history-panel .seg span:hover { color: var(--text); }
    #plugin-history-panel .seg select { padding: 1px 4px; border-radius: var(--corner, 5px); color: var(--text); background: var(--bg, #1e1f26); border: 1px solid var(--line, rgba(141,145,165,.2)); font: inherit; font-size: 12px; cursor: pointer; max-width: 100%; }
    #plugin-history-panel .seg select:hover, #plugin-history-panel .seg select:focus { border-color: var(--accent); outline: none; }
    #plugin-history-panel .seg span.on { color: var(--text); background: var(--hover); border-color: var(--accent); }
    #plugin-history-panel .st { padding: 0 10px 6px; font-size: 11px; color: var(--faint, var(--muted)); flex-shrink: 0; overflow-wrap: anywhere; }
    #plugin-history-panel .st .bar { height: 2px; background: var(--line, rgba(141,145,165,.2)); margin-top: 3px; border-radius: var(--corner, 1px); }
    #plugin-history-panel .st .bar i { display: block; height: 2px; width: 0; background: var(--accent); border-radius: var(--corner, 1px); }
    #plugin-history-panel .hl { flex: 1; min-height: 0; overflow: auto; }
    #plugin-history-panel .grp { padding: 8px 10px 3px; font-size: 11px; color: var(--faint, var(--muted)); overflow-wrap: anywhere; }
    #plugin-history-panel .grp.wg { padding: 10px 10px 4px; font-size: 12px; font-weight: 600; color: var(--text); }
    #plugin-history-panel .msg { padding: 14px 10px; color: var(--muted); overflow-wrap: anywhere; }
    #plugin-history-panel .msg.bad { color: var(--danger, #e5534b); }
    #plugin-history-panel .it { padding: 7px 6px 7px 10px; border-top: 1px solid var(--line, rgba(141,145,165,.14)); cursor: default; }
    #plugin-history-panel .it:hover, #plugin-history-panel .it.sel { background: var(--hover); }
    #plugin-history-panel .t1 { display: flex; align-items: center; gap: 6px; min-width: 0; }
    #plugin-history-panel .t1 .tt { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    #plugin-history-panel .t1 .ib { width: 22px; height: 22px; }
    #plugin-history-panel .t2 { display: flex; flex-wrap: wrap; gap: 2px 8px; font-size: 11px; color: var(--muted); margin-top: 2px; }
    #plugin-history-panel .badge { font-size: 10px; padding: 0 5px; border-radius: var(--corner, 4px); border: 1px solid currentColor; flex-shrink: 0; line-height: 15px; }
    #plugin-history-panel .b-claude { color: var(--claude, #d97757); }
    #plugin-history-panel .b-codex { color: var(--codex, #8d91a5); }
    #plugin-history-panel .b-agy { color: var(--agy, #4f8ff7); }
    #plugin-history-panel .b-grok { color: var(--grok, #a371f7); }
    #plugin-history-panel .live { color: var(--ok, #3fb37f); font-size: 11px; white-space: nowrap; flex-shrink: 0; }
    #plugin-history-panel .live.out { color: var(--warn, #e3b341); }
    #plugin-history-panel .hit { font-size: 12px; color: var(--muted); margin-top: 3px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    #plugin-history-panel .wl { font-size: 12px; color: var(--text); margin-top: 3px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    #plugin-history-panel .wst { font-size: 11px; white-space: nowrap; }
    #plugin-history-panel .wst.s-wait { color: var(--warn, #e3b341); }
    #plugin-history-panel .wst.s-next { color: var(--ok, #3fb37f); }
    #plugin-history-panel .wst.s-stale { color: var(--faint, var(--muted)); }
    #plugin-history-panel .wb { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 5px; }
    #plugin-history-panel .wb .btn { padding: 1px 8px; font-size: 11.5px; }
    #plugin-history-panel .modal input[type="date"] { margin-top: 8px; width: 100%; box-sizing: border-box; background: var(--input, transparent); color: var(--text);
      border: 1px solid var(--line, rgba(141,145,165,.25)); border-radius: var(--corner, 5px); padding: 3px 6px; font: inherit; color-scheme: dark light; }
    #plugin-history-panel .hit mark { background: none; color: var(--text); font-weight: 600; text-decoration: underline; text-decoration-color: var(--accent); }
    #plugin-history-panel .det { margin: 6px 0 2px; padding: 8px; background: var(--card, transparent); border: 1px solid var(--line, rgba(141,145,165,.2)); border-radius: var(--corner, 6px); font-size: 12px; cursor: auto; }
    #plugin-history-panel .det .k { color: var(--faint, var(--muted)); font-size: 11px; margin-top: 6px; }
    #plugin-history-panel .det > .k:first-child, #plugin-history-panel .det > .kv:first-child > .k, #plugin-history-panel .det > .dmore:first-child > .k:first-child { margin-top: 0; }
    #plugin-history-panel .det .v { color: var(--text); overflow-wrap: anywhere; white-space: pre-wrap; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; user-select: text; }
    #plugin-history-panel .det .turn { color: var(--muted); margin-top: 2px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; user-select: text; }
    #plugin-history-panel .det .turn b { color: var(--text); font-weight: 500; }
    #plugin-history-panel .det .why { color: var(--warn, #e3b341); margin-top: 6px; overflow-wrap: anywhere; }
    #plugin-history-panel .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    #plugin-history-panel .btn { padding: 3px 10px; border-radius: var(--corner, 5px); border: 1px solid var(--line, rgba(141,145,165,.25)); color: var(--text); background: var(--hover); font: inherit; font-size: 12px; cursor: pointer; }
    #plugin-history-panel .btn.pri { background: var(--accent); border-color: var(--accent); color: var(--on-accent, #fff); }
    #plugin-history-panel .btn.red { background: var(--danger, #e5534b); border-color: var(--danger, #e5534b); color: #fff; }
    #plugin-history-panel .btn[aria-disabled="true"] { opacity: .45; cursor: default; }
    #plugin-history-panel .more { display: block; width: 100%; padding: 8px 10px; text-align: center; color: var(--accent); border: 0; border-top: 1px solid var(--line, rgba(141,145,165,.14)); background: none; font: inherit; cursor: pointer; }
    #plugin-history-panel .menu { position: absolute; z-index: 5; width: 250px; max-width: calc(100% - 16px); box-sizing: border-box; background: var(--menu, var(--card, #222));
      border: 1px solid var(--line, rgba(141,145,165,.25)); border-radius: var(--corner, 7px); box-shadow: 0 8px 24px rgba(0,0,0,.45); padding: 4px; font-size: 12px; }
    #plugin-history-panel .menu div { padding: 5px 8px; border-radius: var(--corner, 4px); color: var(--text); cursor: pointer; overflow-wrap: anywhere; }
    #plugin-history-panel .menu div:hover { background: var(--hover); }
    #plugin-history-panel .menu div[aria-disabled="true"] { opacity: .45; cursor: default; background: none; }
    #plugin-history-panel .menu hr { border: 0; border-top: 1px solid var(--line, rgba(141,145,165,.2)); margin: 4px 2px; }
    #plugin-history-panel .menu .red { color: var(--danger, #e5534b); }
    #plugin-history-panel .shade { position: absolute; inset: 0; background: rgba(0,0,0,.35); z-index: 8; }
    #plugin-history-panel .modal { position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%); width: 320px; max-width: calc(100% - 20px); box-sizing: border-box;
      background: var(--menu, var(--card, #222)); border: 1px solid var(--line, rgba(141,145,165,.25)); border-radius: var(--corner, 8px); box-shadow: 0 12px 32px rgba(0,0,0,.55); padding: 14px; z-index: 9; }
    #plugin-history-panel .modal .q { font-weight: 600; margin-bottom: 6px; overflow-wrap: anywhere; }
    #plugin-history-panel .modal .w { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
    #plugin-history-panel .modal .why { color: var(--danger, #e5534b); font-size: 12px; margin-top: 6px; overflow-wrap: anywhere; }
    #plugin-history-panel .modal .acts { justify-content: flex-end; margin-top: 12px; }
    #plugin-history-panel .toast { position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); padding: 4px 10px; border-radius: var(--corner, 5px); background: var(--menu, var(--card, #222));
      border: 1px solid var(--line, rgba(141,145,165,.25)); color: var(--text); font-size: 12px; z-index: 6; max-width: calc(100% - 20px); overflow-wrap: anywhere; }
    /* Обёртки поля для старых оформлений не существует: поле остаётся прямым участником колонки. */
    #plugin-history-panel .hq { display: contents; }
    #plugin-history-panel .nw { display: none; }
    /* Новый каркас (макет w24, t2145). Шрифты 12 и 11 — от --fs-btn, как у полосы вкладок панели. */
    ${FRAME} { font-size: calc(var(--fs-btn, 12.5px) - .5px); }
    ${FRAME} .hh, ${FRAME} .od, ${FRAME} .hs > svg { display: none; }
    ${FRAME} span.nw { display: inline; }
    ${FRAME} button.nw { display: inline-block; }
    ${FRAME} .hq { display: flex; gap: 4px; padding: 10px 10px 8px; flex-shrink: 0; }
    ${FRAME} .hs { flex: 1; min-width: 0; margin: 0; padding: 0 4px 0 10px; border: 0; border-radius: 0; background: var(--selected); box-sizing: border-box; }
    ${FRAME} .hs:focus-within { box-shadow: inset 0 0 0 1px var(--accent); }
    ${FRAME} .hs input::placeholder { color: var(--muted); opacity: 1; }
    ${FRAME} .hmore { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex-shrink: 0; color: var(--muted); font-size: 15px; cursor: default; }
    ${FRAME} .hmore:hover, ${FRAME} .hmore.open { background: var(--selected); color: var(--text); }
    ${FRAME} .ib { border-radius: 0; }
    ${FRAME} .seg { gap: 6px; padding: 0 10px 6px; }
    ${FRAME} .seg > div { gap: 2px; }
    ${FRAME} .seg > div + div { flex: 1 1 92px; min-width: 92px; max-width: 180px; margin-left: auto; }
    ${FRAME} .seg span { height: 30px; box-sizing: border-box; display: flex; align-items: center; padding: 0 8px; border: 0; border-radius: 0; color: var(--text); font-size: inherit; }
    ${FRAME} .seg span:hover { background: var(--selected); }
    ${FRAME} .seg span.on { background: var(--accent); color: var(--on-accent, #fff); font-weight: 600; }
    ${FRAME} .seg select { width: 100%; height: 30px; box-sizing: border-box; padding: 0 4px; border-color: var(--line-strong, var(--line)); border-radius: 0; background: var(--bg); font-size: inherit; text-overflow: ellipsis; }
    ${FRAME} .grp, ${FRAME} .grp.wg { padding: 10px 16px 4px; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    ${FRAME} .grp.gn { padding: 4px 16px 0; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); font-weight: 400; letter-spacing: 0; text-transform: none; }
    ${FRAME} .it { min-height: 48px; box-sizing: border-box; padding: 6px 16px; border-top: 0; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    ${FRAME} .it:hover, ${FRAME} .it.sel, ${FRAME} .it.ctx { background: var(--selected); }
    ${FRAME} .t1 { gap: 8px; line-height: 18px; }
    ${FRAME} .t1 .tt { font-weight: 700; }
    ${FRAME} .t1 .ib { height: 26px; margin: -4px -4px -4px -2px; }
    ${FRAME} .t1 .wst, ${FRAME} .t1 .live { flex-shrink: 0; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); font-weight: 700; white-space: nowrap; }
    ${FRAME} .t1 .live.out { color: var(--text); }
    ${FRAME} .wst.s-stale { color: var(--muted); }
    ${FRAME} .t2 { flex-wrap: nowrap; gap: 0; overflow: hidden; white-space: nowrap; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); line-height: 14px; }
    ${FRAME} .t2 > span { flex-shrink: 0; }
    ${FRAME} .t2 > span:last-child { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    ${FRAME} .t2 > span + span::before { content: '·'; padding: 0 4px; color: var(--muted); }
    ${FRAME} .t2 .ag { font-weight: 600; }
    ${FRAME} .b-agy, ${FRAME} .b-grok { color: var(--agent, var(--muted)); }
    ${FRAME} .hit, ${FRAME} .wl { margin-top: 2px; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); }
    ${FRAME} .wb .btn { height: 26px; padding: 0 10px; font-size: inherit; }
    ${FRAME} .btn { border-radius: 0; border-color: var(--line-strong, var(--line)); background: none; font-size: inherit; }
    ${FRAME} .btn:hover { background: var(--hover); }
    ${FRAME} .btn.pri { background: var(--accent); border-color: var(--accent); font-weight: 600; }
    ${FRAME} .btn.red { background: var(--danger); border-color: var(--danger); }
    ${FRAME} .det { display: flex; flex-direction: column; gap: 2px; margin: 2px 0 2px; padding: 0; border: 0; border-radius: 0; background: none; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); line-height: 16px; }
    ${FRAME} .det .k { margin-top: 0; font-size: inherit; color: var(--muted); }
    ${FRAME} .det .kv { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; user-select: text; }
    ${FRAME} .det.full .kv { -webkit-line-clamp: 4; }
    ${FRAME} .det .kv > .k, ${FRAME} .det .kv > .v { display: inline; }
    ${FRAME} .det .kv > .k::after { content: ': '; }
    ${FRAME} .det .kv.fb > .v { color: var(--muted); }
    ${FRAME} .det .kv.fb { order: 1; }
    ${FRAME} .det .why { order: 2; margin-top: 0; }
    ${FRAME} .det .acts { order: 3; gap: 6px; margin-top: 6px; }
    ${FRAME} .det .acts .btn { height: 30px; padding: 0 12px; font-size: calc(var(--fs-btn, 12.5px) - .5px); white-space: nowrap; }
    ${FRAME} .det .dmore { display: none; order: 4; }
    ${FRAME} .det.full .dmore { display: block; margin-top: 6px; }
    ${FRAME} .det:not(.full) .why.oth { display: none; }
    ${FRAME} .det .dmore .k:not(:first-child) { margin-top: 6px; }
    ${FRAME} .det .redo { align-self: flex-start; order: 2; height: 26px; padding: 0 10px; margin-top: 4px; }
    ${FRAME} .msg { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 10px 16px; }
    ${FRAME} .msg .btn { height: 26px; padding: 0 10px; }
    ${FRAME} .st { padding: 0 16px 6px; }
    ${FRAME} .more { height: 30px; padding: 0 16px; border-top: 0; }
    ${FRAME} .toast { border-radius: 0; }
    /* Окошки «Удалить» и «Отложить» — поверх окна (460), разметка остаётся в панели: от неё Esc и фокус. */
    ${FRAME} .shade { position: fixed; z-index: 1000; background: rgba(0,0,0,.45); }
    ${FRAME} .modal { position: fixed; z-index: 1001; top: 50%; width: 460px; max-width: calc(100vw - 32px); padding: 16px; border-radius: 0; }
    ${FRAME} .modal .q { font-size: 14px; }
    ${FRAME} .modal .w, ${FRAME} .modal .why { font-size: inherit; }
    ${FRAME} .modal input[type="date"] { height: 30px; border-radius: 0; }
    ${FRAME} .modal .acts .btn { height: 30px; padding: 0 12px; }
    #right > :not([hidden]) ~ #plugin-history-panel:not([hidden]) { border-top: 1px solid var(--line, rgba(141,145,165,.14)); }
    /* «Передать другому агенту…» (t1475): окно на всё окно проекта — его открывает и меню вкладки, когда панели «Истории» не видно. */
    #plugin-history-handoff { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; font-size: 12.5px; color: var(--text); }
    #plugin-history-handoff .shade { position: absolute; inset: 0; background: rgba(0,0,0,.45); }
    #plugin-history-handoff .box { position: relative; width: 560px; max-width: calc(100% - 32px); max-height: calc(100% - 32px); overflow: auto; box-sizing: border-box;
      background: var(--menu, var(--card, #222)); border: 1px solid var(--line, rgba(141,145,165,.25)); border-radius: var(--corner, 8px); box-shadow: 0 12px 32px rgba(0,0,0,.55); padding: 16px; }
    #plugin-history-handoff .q { font-weight: 600; font-size: 13.5px; margin-bottom: 4px; overflow-wrap: anywhere; }
    #plugin-history-handoff .w { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
    #plugin-history-handoff .hrow { display: flex; height: auto; flex-wrap: wrap; gap: 10px; margin-top: 12px; } /* не .row: у темы kermach .row — строка списка высотой 48px */
    #plugin-history-handoff label { display: flex; flex-direction: column; gap: 4px; flex: 1 1 200px; min-width: 0; color: var(--muted); font-size: 12px; }
    #plugin-history-handoff select, #plugin-history-handoff textarea { background: var(--input, var(--bg, #1e1f26)); color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.25));
      border-radius: var(--corner, 5px); font: inherit; font-size: 12.5px; padding: 4px 6px; box-sizing: border-box; width: 100%; }
    #plugin-history-handoff textarea { min-height: 220px; resize: vertical; font-family: var(--mono, Consolas, monospace); font-size: 12px; line-height: 1.4; }
    #plugin-history-handoff select:focus, #plugin-history-handoff textarea:focus { border-color: var(--accent); outline: none; }
    #plugin-history-handoff .warn { margin-top: 10px; padding: 6px 8px; border-radius: var(--corner, 5px); border: 1px solid var(--warn, #d29922); color: var(--warn, #d29922); overflow-wrap: anywhere; }
    #plugin-history-handoff .why { color: var(--danger, #e5534b); font-size: 12px; margin-top: 8px; overflow-wrap: anywhere; }
    #plugin-history-handoff .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
    #plugin-history-handoff .btn { padding: 4px 12px; border-radius: var(--corner, 5px); border: 1px solid var(--line, rgba(141,145,165,.25)); color: var(--text); background: var(--hover); font: inherit; font-size: 12.5px; cursor: pointer; }
    #plugin-history-handoff .btn.pri { background: var(--accent); border-color: var(--accent); color: var(--on-accent, #fff); }
    #plugin-history-handoff .btn[aria-disabled="true"] { opacity: .45; cursor: default; }
  `;
  document.head.appendChild(style);

  // The row in the left panel is the panel button, like the "Roadmap" one.
  const row = document.createElement('div');
  row.id = 'plugin-history';
  row.style.cssText = 'margin:6px 6px 0;height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--muted);font-size:12px;'
    + 'border-top:1px solid rgba(var(--muted-rgb),.14);cursor:default;flex-shrink:0';
  row.innerHTML = `${ICON(I_HIST)}<span class="lb" style="flex:1;min-width:0"></span>`
    + '<span class="wn" hidden style="min-width:16px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:8px;background:var(--wait-badge);color:#111;'
    + 'font-size:10.5px;font-weight:600;line-height:16px;text-align:center;cursor:pointer"></span>';
  host.side.appendChild(row);
  host.side.hidden = false;

  const panel = document.createElement('div');
  panel.id = 'plugin-history-panel';
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.innerHTML = `<div class="hh"><b></b><div class="ib" data-act="refresh">${ICON(I_REFRESH)}</div><div class="ib" data-act="full"></div>`
    + `<div class="ib" data-act="pmenu">${ICON(I_MORE)}</div><div class="ib" data-act="close">${ICON(I_CLOSE)}</div></div>`
    + `<div class="hq"><div class="hs">${ICON(I_SEARCH, 13)}<input type="text" spellcheck="false"><div class="ib" data-act="clear" hidden>${ICON(I_CLOSE, 12)}</div></div>`
    + `<div class="hmore nw" role="button">${ICON(I_MORE, 16)}</div></div>`
    + '<div class="seg"><div><span data-scope="project"></span><span data-scope="all"></span><span data-scope="waiting"></span></div>'
    + '<div><select data-agent=""></select></div></div>'
    + '<div class="st" hidden><span></span><div class="bar"><i></i></div></div><div class="hl"></div>';
  host.right.appendChild(panel);
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (panel.querySelector(s));
  const input = /** @type {HTMLInputElement} */ ($('.hs input'));
  const listEl = $('.hl');
  const agentSel = /** @type {HTMLSelectElement} */ ($('select[data-agent]'));

  let open = false;
  let stopped = false;
  /** The "full window" tab: { sid } or null. @type {{ sid: string } | null} */
  let tab = null;
  let scope = 'project';
  /** The offset of the next page. */
  let nextOff = 0;
  // The agent filter (t1149): a drop-down of agents that have conversations in scope (the agents field of the main part's answer).
  // The choice is in the window's localStorage for the project and survives a window restart; if the agent is not in scope, it resets to "All agents".
  const AGENT_KEY = `kermach.historyAgent:${host.project && host.project.path}`;
  let agent = 'all';
  try { agent = String(localStorage.getItem(AGENT_KEY) || 'all'); } catch {}
  /** The conversation counts per agent in scope, from the last list answer. @type {Record<string, number>} */
  let counts = {};
  let q = '';
  /** Records by the contract (section 3 of the plan). @type {any[]} */
  let items = [];
  let total = 0;
  let hasMore = false;
  let loading = false;
  let failed = '';
  /** The number of the last list request: an answer to an old request does not redraw the new one. */
  let reqNo = 0;
  /** The open row: "agent:number". */
  let sel = '';
  /** The row whose "More..." is expanded (the new frame). */
  let full = '';
  /** The row whose "..." menu is open: highlighted until the menu is closed. */
  let ctx = '';
  /** Details by "agent:number": the details answer or { error }. @type {Map<string, any>} */
  const details = new Map();
  /** A "Continue" error by "agent:number", shown as a line in the details. @type {Map<string, string>} */
  const why = new Map();
  /** Indexing: { done, total } from status and the progress event. @type {{ done: number, total: number } | null} */
  let index = null;
  /** Project names for the "All" groups: an id maps to a name; loaded once. @type {Map<string, string> | null} */
  let names = null;
  /** Project folders for the tooltip of a "Waiting for you" group header (t1129): an id maps to a path. @type {Map<string, string>} */
  const paths = new Map();
  /** @type {ReturnType<typeof setTimeout> | null} */ let searchTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */ let changedTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */ let liveTimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */ let toastTimer = null;
  /** Tabs the window has seen alive (t790). @type {Set<string>} */
  const seen = new Set();
  /** @type {HTMLElement | null} */ let menuEl = null;
  /** @type {HTMLElement | null} */ let modalEl = null;

  const api = (/** @type {string} */ cmd, /** @type {any[]} */ ...a) => host.call(cmd, ...a).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
  const keyOf = (/** @type {any} */ it) => `${it.agent}:${it.id}`;
  const find = (/** @type {string} */ k) => items.find((it) => keyOf(it) === k);
  const agentName = (/** @type {string} */ a) => (a === 'codex' ? 'Codex' : a === 'agy' ? 'Antigravity' : a === 'grok' ? 'Grok'
    : !a || a === 'claude' ? 'Claude' : a[0].toUpperCase() + a.slice(1));
  /** The agent order in the filter (t1149): known ones in this order, new ones after them alphabetically. */
  const AGENT_ORDER = ['claude', 'codex', 'agy', 'grok'];
  /** Rebuild the filter list: "All agents" and the agents with conversations in scope, with a count next to each. */
  const paintAgents = () => {
    const rank = (/** @type {string} */ a) => (AGENT_ORDER.includes(a) ? AGENT_ORDER.indexOf(a) : AGENT_ORDER.length);
    const list = Object.keys(counts).filter((a) => counts[a] > 0).sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
    agentSel.innerHTML = `<option value="all">${esc(I18n.t('history.allAgents', 'All agents'))}</option>`
      + list.map((a) => `<option value="${esc(a)}">${esc(agentName(a))} · ${counts[a]}</option>`).join('');
    agentSel.title = I18n.t('history.agentFilter', 'Show one agent’s conversations');
    agentSel.value = list.includes(agent) ? agent : 'all';
  };
  const setAgent = (/** @type {string} */ a) => {
    agent = a;
    try { if (a === 'all') localStorage.removeItem(AGENT_KEY); else localStorage.setItem(AGENT_KEY, a); } catch (e) { host.log(`фильтр агента не запомнен: ${e}`); }
  };
  /** A folder inside the project folder, ignoring case and slash kind. @param {string} dir @param {string} root */
  const inside = (dir, root) => {
    const n = (/** @type {string} */ s) => String(s || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    const d = n(dir); const r = n(root);
    return !!r && (d === r || d.startsWith(`${r}\\`));
  };
  /** A conversation of this window: the same project or a folder inside the project folder. @param {any} it */
  const mine = (it) => (it.projectId ? it.projectId === host.project.id : inside(it.cwd, host.project.path));
  /** A word for PowerShell (the shell of a "terminal" tab) and bash: a simple one as it is, otherwise in single quotes, where $(...) is not substituted (t793). @param {string} s */
  const word = (s) => (/^\w[\w.:\\/-]*$/.test(s) ? s : `'${String(s).replace(/'/g, "''")}'`);
  /** The continue command for the terminal. The folder, number and agent name come from the journal on disk, hence through word. @param {any} it */
  const command = (it) => {
    const cd = it.cwd ? `cd ${word(it.cwd)}; ` : '';
    if (it.agent === 'codex') return `${cd}codex resume ${word(it.id)}`;
    if (it.agent === 'agy') return `${cd}agy --conversation ${word(it.id)}`;
    if (it.agent === 'grok') return `${cd}grok --resume ${word(it.id)}`;
    return `${cd}claude --resume ${word(it.id)}${it.agentName ? ` --agent ${word(it.agentName)}` : ''}`;
  };

  /** The row time: just now, N min ago, today/yesterday HH:MM, N days ago, DD.MM, DD.MM.YYYY. @param {string} iso */
  const when = (iso) => {
    const at = Date.parse(iso);
    if (!at) return '';
    const d = new Date(at);
    const now = new Date();
    const p2 = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const time = `${p2(d.getHours())}:${p2(d.getMinutes())}`;
    const min = Math.floor((now.getTime() - at) / 60000);
    if (min < 1) return I18n.t('history.justNow', 'just now');
    if (min < 60) return I18n.t('history.minutesAgo', '{n} min ago', { n: min });
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (at >= day0) return I18n.t('history.today', 'today, {time}', { time });
    if (at >= day0 - 86400000) return I18n.t('history.yesterday', 'yesterday, {time}', { time });
    const days = Math.ceil((day0 - at) / 86400000);
    if (days < 7) return I18n.n('history.daysAgo', days, ['{n} day ago', '{n} days ago', '{n} days ago']);
    return d.getFullYear() === now.getFullYear() ? `${p2(d.getDate())}.${p2(d.getMonth() + 1)}` : `${p2(d.getDate())}.${p2(d.getMonth() + 1)}.${d.getFullYear()}`;
  };
  /** A match excerpt: [word] from the main part is the highlight, and the rest is escaped. @param {string} s */
  const marked = (s) => esc(s).replace(/\[([^\[\]]{1,200})\]/g, '<mark>$1</mark>');
  const youOrAgent = (/** @type {string} */ role) => (role === 'user' ? I18n.t('history.you', 'You') : I18n.t('history.agent', 'Agent'));

  const labels = () => {
    /** @type {HTMLElement} */ (row.querySelector('.lb')).textContent = I18n.t('history.button', 'History');
    paintBadge();
    row.title = I18n.t('history.sideTitle', 'Past Claude and Codex conversations: search and resume');
    $('.hh b').textContent = I18n.t('history.title', 'Conversation history');
    $('[data-act="refresh"]').title = I18n.t('history.refresh', 'Refresh');
    $('[data-act="pmenu"]').title = I18n.t('history.more', 'More');
    $('[data-act="close"]').title = I18n.t('history.close', 'Close');
    $('[data-act="clear"]').title = I18n.t('history.clearSearch', 'Clear search');
    $('.hmore').title = I18n.t('history.more', 'More');
    input.placeholder = frameOn() ? I18n.t('history.searchShort', 'Search conversations…') : I18n.t('history.search', 'Search conversations');
    $('[data-scope="project"]').textContent = I18n.t('history.scopeProject', 'This project');
    $('[data-scope="all"]').textContent = I18n.t('history.scopeAll', 'All');
    $('[data-scope="waiting"]').textContent = I18n.t('history.scopeWaiting', 'Waiting for you');
    $('[data-scope="waiting"]').title = I18n.t('history.scopeWaitingTitle', 'Conversations from all projects that are waiting for you');
    paintAgents();
    paintFull();
    if (tab && host.pages) host.pages.setTab(tab.sid, { title: tabTitle() });
  };
  const tabTitle = () => `${I18n.t('history.button', 'History')} · ${host.project.name || ''}`;
  /** The header button: in the column it is "full window", in a tab it is "collapse". If the core has no host.pages, there is no button. */
  const paintFull = () => {
    const b = $('[data-act="full"]');
    b.hidden = !host.pages;
    b.innerHTML = ICON(tab ? I_SHRINK : I_FULL);
    b.title = tab ? I18n.t('history.shrink', 'Back to the right column') : I18n.t('history.expand', 'Expand to window');
  };
  const paintRow = () => {
    const on = open || !!tab;
    row.classList.toggle('on', on); row.style.background = on ? 'var(--hover)' : ''; row.style.color = on ? 'var(--text)' : 'var(--muted)';
  };
  row.onmouseenter = () => { row.style.background = 'var(--hover)'; row.style.color = 'var(--text)'; };
  row.onmouseleave = paintRow;
  const paintSeg = () => {
    panel.querySelectorAll('[data-scope]').forEach((e) => e.classList.toggle('on', /** @type {HTMLElement} */ (e).dataset.scope === scope));
    agentSel.value = agent;
    if (agentSel.value !== agent) agentSel.value = 'all';
    $('[data-act="clear"]').hidden = !input.value;
  };
  const paintStatus = () => {
    const st = $('.st');
    const run = !!index && index.total > 0 && index.done < index.total;
    st.hidden = !run;
    if (!run || !index) return;
    /** @type {HTMLElement} */ (st.firstElementChild).textContent = I18n.t('history.indexing', 'Indexing {n} of {total} logs — results will grow', { n: index.done, total: index.total });
    /** @type {HTMLElement} */ ($('.st .bar i')).style.width = `${Math.round((index.done / index.total) * 100)}%`;
  };

  /** The "running outside Kermach" tooltip: for Codex the pid is unknown (live.js, a lock file), so it has no number (t782). @param {any} l */
  const outsideHint = (l) => (l.pid
    ? I18n.t('history.liveOutsideHint', 'Running in another window (pid {pid}) — close it to resume here', { pid: l.pid })
    : I18n.t('history.liveOutsideHintNoPid', 'Running in another window — close it to resume here'));
  /** The "running" label of a row: green in this window's tab, yellow outside Kermach, with the pid in the tooltip if known. @param {any} it */
  const liveMark = (it) => {
    const l = it.live;
    if (!l) return '';
    if (l.where === 'tab') {
      const t = host.terminals().find((x) => x.sid === l.sid);
      // The tab was just closed: the list was redrawn on onTerminals while the mark is still old, so the tooltip has no name (t784).
      const tip = t && t.title ? I18n.t('history.liveTab', 'Running in tab “{name}”', { name: t.title }) : I18n.t('history.liveTabNoName', 'Running in a tab of this window');
      return `<span class="live" title="${esc(tip)}">${frameOn() ? '◉ ' : '● '}${esc(I18n.t('history.live', 'running'))}</span>`;
    }
    return `<span class="live out" title="${esc(outsideHint(l))}">${frameOn() ? '' : '● '}${esc(I18n.t('history.liveOutside', 'in another window'))}</span>`;
  };
  /** The main details button: continue, go to the tab, open the project, or unavailable. @param {any} it */
  const mainButton = (it) => {
    const l = it.live;
    if (l && l.where === 'tab') return `<button class="btn pri" data-do="jump">${esc(I18n.t('history.jump', 'Go to tab'))}</button>`;
    if (l && l.where === 'outside') {
      return `<button class="btn pri" data-do="none" aria-disabled="true" title="${esc(outsideHint(l))}">${esc(I18n.t('history.resume', 'Resume in new tab'))}</button>`;
    }
    if (!mine(it)) return it.projectId ? `<button class="btn pri" data-do="project">${esc(I18n.t('history.openProject', 'Open project'))}</button>` : '';
    return `<button class="btn pri" data-do="resume">${esc(I18n.t('history.resume', 'Resume in new tab'))}</button>`;
  };
  /** The details of the open row. @param {any} it */
  const detHtml = (it) => {
    const k = keyOf(it);
    const d = details.get(k);
    // "More..." exists when there is something to show under it.
    let rest = !mine(it);
    let h = `<div class="det${k === full ? ' full' : ''}">`;
    if (!d) h += `<div class="k">${esc(I18n.t('history.loading', 'Loading…'))}</div>`;
    else if (d.error) h += `<div class="why">${esc(I18n.t('history.detailsFailed', 'Details did not arrive: {why}', { why: d.error }))}</div><button class="btn nw redo" data-do="redetails">${esc(I18n.t('history.refresh', 'Refresh'))}</button>`;
    else {
      if (d.first) h += `<div class="kv"><div class="k">${esc(I18n.t('history.firstPrompt', 'First message'))}</div><div class="v">${esc(d.first)}</div></div>`;
      const turns = Array.isArray(d.turns) ? d.turns : [];
      const subs = Array.isArray(d.subagents) ? d.subagents : [];
      if (turns.length || subs.length) { rest = true; h += '<div class="dmore">'; }
      if (turns.length) {
        h += `<div class="k">${esc(I18n.t('history.lastTurns', 'Latest turns'))}</div>`;
        for (const t of turns) h += `<div class="turn"><b>${esc(youOrAgent(t.role))}:</b> ${esc(t.text)}</div>`;
      }
      if (subs.length) {
        h += `<div class="k">${esc(I18n.n('history.subagents', subs.length, ['{n} subagent', '{n} subagents', '{n} subagents']))}</div>`;
        for (const s of subs.slice(0, 3)) h += `<div class="turn">${esc(s.description || s.agentType || s.id || '')}</div>`;
      }
      if (turns.length || subs.length) h += '</div>';
    }
    h += `<div class="kv fb"><div class="k">${esc(I18n.t('history.folderBranch', 'Folder · branch'))}</div><div class="v">${esc(it.cwd || '')}${it.branch ? ` · ${esc(it.branch)}` : ''}</div></div>`;
    if (!mine(it)) h += `<div class="why oth">${esc(I18n.t('history.otherProject', 'This conversation belongs to another folder — open it from that project or copy the command'))}</div>`;
    const e = why.get(k);
    if (e) h += `<div class="why">${esc(e)}</div>`;
    h += `<div class="acts">${mainButton(it)}<button class="btn od" data-do="copyCmd">${esc(I18n.t('history.copyCommand', 'Copy command'))}</button>`
      + (rest ? `<button class="btn nw" data-do="details">${esc(k === full ? I18n.t('history.detailsLess', 'Less') : I18n.t('history.detailsMore', 'More…'))}</button>` : '') + '</div></div>';
    return h;
  };
  /** The conversation's project name for "Waiting for you": this project, a project from the list, otherwise the last folder of the path. @param {any} it */
  const projName = (it) => {
    if (it.projectId === host.project.id) return host.project.name || '';
    if (it.projectId && names && names.get(it.projectId)) return names.get(it.projectId);
    return String(it.cwd || '').split(/[\\/]/).filter(Boolean).pop() || I18n.t('history.otherFolders', 'Other folders');
  };
  /** The state as a word (t1115): waiting for you, can continue, abandoned; for "waiting for you" the reason is in the tooltip. @param {any} it @param {boolean} [at] next to the title */
  const stateHtml = (it, at = false) => {
    const label = it.state === 'wait' ? I18n.t('history.stateWait', 'waiting for you') : it.state === 'next' ? I18n.t('history.stateNext', 'can continue') : I18n.t('history.stateStale', 'abandoned');
    const tip = it.state !== 'wait' ? '' : it.stateWhy === 'options' ? I18n.t('history.whyOptions', 'The agent offered options to choose from')
      : it.stateWhy === 'plan' ? I18n.t('history.whyPlan', 'The agent is waiting for plan approval') : it.stateWhy === 'permission' ? I18n.t('history.whyPermission', 'The tab is waiting for an answer')
        : I18n.t('history.whyQuestion', 'The agent ended with a question');
    // The state is in two places of the markup: next to the title (the new frame, with an icon) and in the second line (the old themes).
    const sign = it.state === 'wait' ? '● ' : it.state === 'next' ? '○ ' : '';
    return `<span class="wst s-${esc(it.state)} ${at ? 'nw' : 'od'}"${tip ? ` title="${esc(tip)}"` : ''}>${at ? sign : ''}${esc(label)}</span>`;
  };
  const agentCls = (/** @type {any} */ it) => `b-${it.agent === 'codex' || it.agent === 'agy' || it.agent === 'grok' ? it.agent : 'claude'}`;
  /** The first line of a conversation. @param {any} it @param {boolean} state whether to show the state */
  const headHtml = (it, state) => {
    const k = keyOf(it);
    return `<div class="it${k === sel ? ' sel' : ''}${k === ctx ? ' ctx' : ''}" data-k="${esc(k)}"><div class="t1"><span class="badge od ${agentCls(it)}">${agentName(it.agent)}</span>`
      + `<span class="tt" title="${esc(it.title)}">${esc(it.title || it.id)}</span>${state ? stateHtml(it, true) : ''}${liveMark(it)}<div class="ib" data-do="menu" title="${esc(I18n.t('history.actions', 'Actions'))}">${ICON(I_MORE, 13)}</div></div>`;
  };
  /** The start of the second line: the agent as a word (the new frame); parts is the whole content, for the tooltip. @param {any} it @param {string[]} parts */
  const metaHtml = (it, parts) => `<div class="t2"${frameOn() ? ` title="${esc([agentName(it.agent), ...parts].filter(Boolean).join(' · '))}"` : ''}><span class="nw ag ${agentCls(it)}">${agentName(it.agent)}</span>`;
  /** The model in short: "claude-opus-5-5" and "claude-3-5-sonnet-20241022" become "opus" and "sonnet"; for other agents the whole name. @param {string} m */
  const modelShort = (m) => { const r = /^claude-(?:[0-9-]+-)?([a-z]+)/.exec(m); return r ? r[1] : m; };
  /** A "Waiting for you" row: the agent, state and date; the first line of the agent's answer; "Postpone" and "Done".
   * The project is in the group header (t1129); the folder name in the second line appears only for "Other folders". @param {any} it */
  const waitHtml = (it) => {
    const k = keyOf(it);
    const at = when(it.updatedAt || it.createdAt);
    const folder = it.projectId ? '' : projName(it) || '';
    let h = headHtml(it, true) + metaHtml(it, [folder, at])
      + `${folder ? `<span>${esc(folder)}</span>` : ''}${stateHtml(it)}<span>${esc(at)}</span></div>`;
    if (it.last) h += `<div class="wl" title="${esc(it.last)}">${esc(youOrAgent('assistant'))}: ${esc(it.last)}</div>`;
    h += `<div class="wb"><button class="btn" data-do="snooze">${esc(I18n.t('history.snooze', 'Snooze…'))}</button>`
      + `<button class="btn" data-do="done">${esc(I18n.t('history.done', 'Done'))}</button></div>`;
    if (k === sel) h += detHtml(it);
    return `${h}</div>`;
  };
  /** A conversation row. @param {any} it */
  const itemHtml = (it) => {
    if (scope === 'waiting') return waitHtml(it);
    const k = keyOf(it);
    const meta = [when(it.updatedAt || it.createdAt)];
    if (it.messages) meta.push(I18n.n('history.messages', it.messages, ['{n} message', '{n} messages', '{n} messages']));
    if (it.subagents) meta.push(I18n.n('history.subagents', it.subagents, ['{n} subagent', '{n} subagents', '{n} subagents']));
    const model = String(it.model || '');
    if (model) meta.push(model);
    let h = headHtml(it, !!it.pin) + metaHtml(it, meta)
      + `${it.pin ? stateHtml(it) : ''}${meta.filter(Boolean).map((m) => (m === model ? `<span class="od">${esc(m)}</span><span class="nw" title="${esc(m)}">${esc(modelShort(m))}</span>` : `<span>${esc(m)}</span>`)).join('')}</div>`;
    if (it.hit && it.hit.snippet) h += `<div class="hit">${esc(youOrAgent(it.hit.role))}: «${marked(it.hit.snippet)}»</div>`;
    else if (q) h += `<div class="hit">${esc(I18n.t('history.hitMeta', 'Match in title, folder or ID'))}</div>`;
    if (k === sel) h += detHtml(it);
    return `${h}</div>`;
  };
  /** Groups by project: this project first, "Other folders" last, the rest by the freshness of the first conversation. @param {any[]} list
   * @returns {[string, any[]][]} */
  const groupsOf = (list) => {
    /** @type {Map<string, any[]>} */
    const groups = new Map();
    for (const it of list) { const g = it.projectId || ''; if (!groups.has(g)) groups.set(g, []); groups.get(g)?.push(it); }
    const order = [...groups.keys()].sort((a, b) => (a === host.project.id ? -1 : b === host.project.id ? 1 : !a ? 1 : !b ? -1 : 0));
    return order.map((g) => [g, groups.get(g) || []]);
  };
  /** The "running in a tab" marks of list rows and their tab names; onTerminals uses them to decide whether a redraw is needed (t1699). */
  const liveSig = () => {
    const titles = new Map(host.terminals().map((x) => [x.sid, x.title || '']));
    return items.filter((it) => it.live && it.live.where === 'tab').map((it) => `${keyOf(it)}=${it.live.sid}:${titles.get(it.live.sid) || ''}`).join('|');
  };
  /** The marks at the time of the last redraw. */
  let drawnLive = '';
  const draw = () => {
    if (!open && !tab) return;
    const top = listEl.scrollTop;
    let h = '';
    const msgBtn = (/** @type {string} */ act, /** @type {string} */ label) => `<button class="btn nw" data-do="${act}">${esc(label)}</button>`;
    if (failed) h = `<div class="msg bad">${esc(I18n.t('history.failed', 'The list did not arrive: {why}', { why: failed }))}${msgBtn('refresh', I18n.t('history.refresh', 'Refresh'))}</div>`;
    else if (!items.length) {
      const none = q ? I18n.t('history.nothing', 'Nothing found') : scope === 'waiting' ? I18n.t('history.waitingEmpty', 'Nothing needs your attention') : I18n.t('history.empty', 'No conversations yet');
      // The button exists only where it changes something: in an empty "All" there is nothing more to show.
      const btn = loading ? '' : q ? msgBtn('clear', I18n.t('history.clearSearch', 'Clear search')) : scope === 'all' ? '' : msgBtn('all', I18n.t('history.showAll', 'Show all'));
      h = `<div class="msg">${esc(loading ? I18n.t('history.loading', 'Loading…') : none)}${btn}</div>`;
    } else if (scope === 'waiting') {
      h = `<div class="grp gn">${esc(I18n.n('history.waitingCount', total || items.length, ['{n} conversation needs attention', '{n} conversations need attention', '{n} conversations need attention']))}</div>`;
      // Groups by project, in the same order as in "All" (t1129); inside a group the order is the main part's (by state).
      for (const [g, list] of groupsOf(items)) {
        const name = !g ? I18n.t('history.otherFolders', 'Other folders') : projName(list[0]);
        const tip = !g ? [...new Set(list.map((it) => String(it.cwd || '')).filter(Boolean))].join('\n') : g === host.project.id ? host.project.path || '' : paths.get(g) || list[0].cwd || '';
        h += `<div class="grp wg" data-g="${esc(g)}" title="${esc(tip)}">${esc(I18n.t('history.groupCount', '{name} · {n}', { name, n: list.length }))}</div>${list.map(itemHtml).join('')}`;
      }
    } else if (q) h = `<div class="grp">${esc(I18n.t('history.found', '{n} found · by relevance', { n: total || items.length }))}</div>${items.map(itemHtml).join('')}`;
    else if (scope === 'all') {
      for (const [g, list] of groupsOf(items)) {
        const name = !g ? I18n.t('history.otherFolders', 'Other folders') : g === host.project.id ? host.project.name : (names && names.get(g)) || g;
        h += `<div class="grp">${esc(name)}</div>${list.map(itemHtml).join('')}`;
      }
    } else h = items.map(itemHtml).join('');
    if (hasMore && !failed) h += `<button class="more" data-do="more">${esc(I18n.t('history.showMore', 'Show more'))}</button>`;
    listEl.innerHTML = h;
    listEl.scrollTop = top;
    drawnLive = liveSig();
  };

  /** The list again (more is the next page; fresh means tabs changed, so recompute the "running" marks, t825). The answer is an array or { items, total, more }.
   * @param {boolean} [more] @param {boolean} [fresh] */
  const load = async (more = false, fresh = false) => {
    const no = ++reqNo;
    loading = true;
    if (!more) draw();
    const args = { scope, agent, offset: more ? nextOff : 0, projectId: host.project.id, cwd: host.project.path, ...(q ? { q } : {}), ...(fresh ? { fresh: true } : {}) };
    const r = await api(scope === 'waiting' ? 'waiting' : q ? 'search' : 'list', args);
    if (stopped || no !== reqNo) return;
    loading = false;
    if (!r || r.error) {
      failed = String((r && r.error) || '—');
      if (!more) items = [];
      hasMore = false;
    } else {
      failed = '';
      const got = Array.isArray(r) ? r : Array.isArray(r.items) ? r.items : [];
      items = more ? items.concat(got) : got;
      total = typeof r.total === 'number' ? r.total : items.length;
      hasMore = !Array.isArray(r) && !!r.more;
      // "This project" (t1130): the "waiting for you" rows are raised to the top, so the thread offset is not the row count, and the main part supplies it.
      nextOff = !Array.isArray(r) && typeof r.next === 'number' ? r.next : items.length;
      if (!more && !Array.isArray(r) && r.agents && typeof r.agents === 'object') {
        counts = r.agents;
        paintAgents();
        // The selected agent disappeared from the scope (t1149): switch to "All agents" and reload the list.
        if (agent !== 'all' && !(counts[agent] > 0)) { setAgent('all'); load(false, fresh); return; }
      }
    }
    if (sel && !find(sel)) sel = '';
    if (scope !== 'project' && !names && items.some((it) => it.projectId && it.projectId !== host.project.id)) loadNames();
    draw();
  };
  const loadNames = async () => {
    names = new Map();
    try {
      const r = await host.caps.projects.list();
      for (const p of (r && Array.isArray(r.projects) ? r.projects : [])) if (p && p.id) { names.set(p.id, String(p.name || p.path || p.id)); if (p.path) paths.set(p.id, String(p.path)); }
    } catch {}
    if (!stopped) draw();
  };
  const loadStatus = async () => {
    const r = await api('status');
    if (stopped || !r || r.error || typeof r.total !== 'number') return;
    index = { done: Number(r.done) || 0, total: r.total };
    paintStatus();
  };
  /** A row's details: one request, with the answer cached until the list is refreshed. @param {any} it */
  const loadDetails = async (it) => {
    const k = keyOf(it);
    if (details.has(k)) return details.get(k);
    const r = await api('details', { agent: it.agent, id: it.id });
    if (stopped) return r;
    details.set(k, r && typeof r === 'object' ? r : { error: '—' });
    draw();
    return details.get(k);
  };

  const toast = (/** @type {string} */ text) => {
    let t = /** @type {HTMLElement | null} */ (panel.querySelector('.toast'));
    if (!t) { t = document.createElement('div'); t.className = 'toast'; panel.appendChild(t); }
    t.textContent = text;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { panel.querySelector('.toast')?.remove(); }, 1600);
  };
  const copy = (/** @type {string} */ text) => { if (!text) return; host.caps.clipboard.write(text); toast(I18n.t('history.copied', 'Copied')); };

  /** "Continue": a tab of this window with the same conversation. A core error is shown as a line in the details. @param {any} it */
  const resume = async (it) => {
    const k = keyOf(it);
    why.delete(k);
    // agy (t1122): the core has no resume of its own, so it is an agent:antigravity tab with --conversation <number>
    // Grok (t1118): also a system agent tab, agent:grok with --resume <number>. The folder comes from the journal: Grok looks for the conversation in the project folder of its working folder
    const o = it.agent === 'agy' ? { kind: 'agent:antigravity', args: ['--conversation', it.id], cwd: it.cwd || host.project.path }
      : it.agent === 'grok' ? { kind: 'agent:grok', args: ['--resume', it.id], cwd: it.cwd || host.project.path } : { kind: it.agent === 'codex' ? 'codex' : 'claude', resume: it.id, cwd: it.cwd || host.project.path, ...(it.agentName ? { agent: it.agentName } : {}) };
    const r = await host.openTab(o);
    if (stopped) return;
    if (r && r.error) { why.set(k, I18n.t('history.resumeFailed', 'Cannot resume: {why}', { why: r.error })); sel = k; draw(); return; }
    // t1822: the main part sets the "running in a tab" mark from the daemon list, and a new tab does not re-read the list itself:
    // without this the mark waited for a random index "changed" and under load did not come. fresh bypasses the tab cache (LIVE_MS).
    if (open || tab) load(false, true);
  };
  /** The row's main action by its state. @param {any} it */
  const primary = (it) => {
    const l = it.live;
    if (l && l.where === 'tab') { if (host.pages) host.pages.show(l.sid); return; }
    if (l && l.where === 'outside') return;
    if (!mine(it)) { if (it.projectId) host.caps.projects.open(it.projectId); return; }
    resume(it);
  };

  const closeMenu = () => { if (menuEl) { menuEl.remove(); menuEl = null; } };
  /** A menu at a button: items { id, label, off?, tip?, red? } or '-'. @param {HTMLElement} at @param {any[]} list @param {(id: string) => void} pick */
  const showMenu = (at, list, pick) => {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = list.map((x) => (x === '-' ? '<hr>' : `<div data-id="${x.id}"${x.off ? ' aria-disabled="true"' : ''}${x.tip ? ` title="${esc(x.tip)}"` : ''}${x.red ? ' class="red"' : ''}>${esc(x.label)}</div>`)).join('');
    panel.appendChild(m);
    menuEl = m;
    const pr = panel.getBoundingClientRect();
    const br = at.getBoundingClientRect();
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    const left = Math.max(8, Math.min(br.right - pr.left - mw, pr.width - mw - 8));
    let top = br.bottom - pr.top + 2;
    if (top + mh > pr.height - 4) top = Math.max(4, br.top - pr.top - mh - 2);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
    m.onclick = (ev) => {
      const d = /** @type {HTMLElement} */ (ev.target).closest('[data-id]');
      if (!d || d.getAttribute('aria-disabled') === 'true') return;
      closeMenu();
      pick(/** @type {string} */ (/** @type {HTMLElement} */ (d).dataset.id));
    };
  };
  /** The app's shared menu (the new frame): the same items, with labeled groups. An unavailable item gets a tooltip, since Dialogs.menu itself does not know it.
   * @param {HTMLElement} at @param {any[]} list @param {(id: string) => void} pick */
  const showGroups = async (at, list, pick) => {
    closeMenu();
    const r = at.getBoundingClientRect();
    const p = w.Dialogs.menu(r.right, r.bottom + 2, list.map((x) => (x === '-' || x.head ? x : { id: x.id, label: x.label, danger: !!x.red, disabled: !!x.off, title: x.tip || undefined })));
    for (const x of list) {
      const e = x.id && (x.tip || x.off) ? document.querySelector(`.dlg-menu [data-id="${x.id}"]`) : null;
      if (e && x.tip) e.setAttribute('title', x.tip);
      if (e && x.off) e.setAttribute('aria-disabled', 'true');
    }
    const id = await p;
    if (id && !stopped) pick(id);
  };
  const paintCtx = () => { for (const e of listEl.querySelectorAll('.it')) e.classList.toggle('ctx', /** @type {HTMLElement} */ (e).dataset.k === ctx); };
  /** The "..." menu at the search field: the buttons of the former header. */
  const moreMenu = async () => {
    const at = $('.hmore');
    at.classList.add('open');
    const list = [{ id: 'refresh', label: I18n.t('history.refresh', 'Refresh') }];
    if (host.pages) list.push({ id: 'full', label: tab ? I18n.t('history.shrink', 'Back to the right column') : I18n.t('history.expand', 'Expand to window') });
    await showGroups(at, [...list, '-', { id: 'clearIndex', label: I18n.t('history.clearIndex', 'Clear search index') }], headAct);
    at.classList.remove('open');
  };
  /** The actions of the former header. @param {string} act */
  const headAct = async (act) => {
    if (act === 'refresh') { api('refresh'); refresh(); }
    else if (act === 'full') { if (tab) closeFull(); else openFull(); }
    else if (act === 'close') { if (tab) closeFull(); setOpen(false); }
    else if (act === 'clearIndex') {
      const r = await api('clearIndex');
      if (stopped) return;
      if (r && r.error) toast(String(r.error)); else refresh();
    }
  };
  /** The row's "..." menu. @param {HTMLElement} at @param {any} it */
  const itemMenu = (at, it) => {
    const l = it.live;
    const outHint = l && l.where === 'outside' ? outsideHint(l) : '';
    const fr = frameOn();
    /** @type {any[]} */
    const list = [];
    // A separator; in the new frame a group label follows it.
    const cut = (/** @type {string} */ head) => { list.push('-'); if (fr) list.push({ head }); };
    if (fr) list.push({ head: I18n.t('history.actions', 'Actions') });
    if (mine(it)) list.push({ id: 'resume', label: I18n.t('history.resume', 'Resume in new tab'), off: !!l, tip: outHint });
    if (mine(it)) list.push({ id: 'handoff', label: I18n.t('history.handoff', 'Hand off to another agent…') });
    else if (it.projectId) list.push({ id: 'project', label: I18n.t('history.openProject', 'Open project') });
    if (l && l.where === 'tab') list.push({ id: 'jump', label: I18n.t('history.jump', 'Go to tab') });
    // A folder without a project has no actions, so no labels without items either.
    if (fr && list.length === 1) list.pop();
    if (scope === 'waiting') {
      cut(I18n.t('history.scopeWaiting', 'Waiting for you'));
      list.push({ id: 'snooze', label: I18n.t('history.snooze', 'Snooze…') }, { id: 'done', label: I18n.t('history.done', 'Done') });
    }
    cut(I18n.t('history.groupCopy', 'Copy'));
    list.push(
      { id: 'copyPrompt', label: fr ? I18n.t('history.firstPrompt', 'First message') : I18n.t('history.copyPrompt', 'Copy first message') },
      { id: 'copyId', label: fr ? I18n.t('history.copyIdShort', 'Session ID') : I18n.t('history.copyId', 'Copy session ID') },
      { id: 'copyCmd', label: fr ? I18n.t('history.copyResumeShort', 'Resume command') : I18n.t('history.copyResume', 'Copy resume command') },
      { id: 'copyPath', label: fr ? I18n.t('history.copyPathShort', 'Log path') : I18n.t('history.copyPath', 'Copy log path'), off: !it.file });
    cut(I18n.t('history.groupShow', 'Show'));
    list.push(
      { id: 'openCwd', label: fr ? I18n.t('history.openCwdShort', 'Working folder') : I18n.t('history.openCwd', 'Open working folder') },
      { id: 'reveal', label: fr ? I18n.t('history.revealShort', 'Log in folder') : I18n.t('history.reveal', 'Show log in folder') },
      { id: 'toggle', label: keyOf(it) === sel ? I18n.t('history.hideDetails', 'Hide details') : fr ? I18n.t('history.detailsShort', 'Details') : I18n.t('history.showDetails', 'Show details') },
      '-',
      { id: 'trash', label: I18n.t('history.trash', 'Move to Recycle Bin…'), red: true, off: !!l, tip: l ? I18n.t('history.trashLive', 'A running conversation can’t be deleted') : '' });
    if (list[0] === '-') list.shift();
    const k0 = keyOf(it);
    const pick = async (/** @type {string} */ id) => {
      const k = keyOf(it);
      if (id === 'resume') resume(it);
      else if (id === 'handoff') askHandoff({ agent: it.agent, id: it.id });
      else if (id === 'project') host.caps.projects.open(it.projectId);
      else if (id === 'jump' && host.pages) host.pages.show(l.sid);
      else if (id === 'copyPrompt') { const d = await loadDetails(it); if (d && !d.error) copy(String(d.first || '')); }
      else if (id === 'copyId') copy(it.id);
      else if (id === 'copyCmd') copy(command(it));
      else if (id === 'copyPath') copy(it.file);
      else if (id === 'openCwd' || id === 'reveal') {
        const r = await api(id, { agent: it.agent, id: it.id });
        if (!stopped && r && r.error) { why.set(k, String(r.error)); sel = k; loadDetails(it); draw(); }
      } else if (id === 'toggle') { sel = sel === k ? '' : k; full = ''; if (sel) loadDetails(it); draw(); }
      else if (id === 'trash') askTrash(it);
      else if (id === 'done') markDone(it);
      else if (id === 'snooze') askSnooze(it);
    };
    if (!fr) { showMenu(at, list, pick); return; }
    ctx = k0;
    paintCtx();
    showGroups(at, list, pick).finally(() => { if (ctx === k0) { ctx = ''; paintCtx(); } });
  };

  const closeModal = () => { if (modalEl) { modalEl.remove(); modalEl = null; panel.focus({ preventScroll: true }); } };
  /** The question before the Trash is a dialog inside the panel; "To the Trash" calls the main part's trash. @param {any} it */
  const askTrash = (it) => {
    closeModal();
    const m = document.createElement('div');
    m.innerHTML = `<div class="shade"></div><div class="modal" role="dialog"><div class="q">${esc(I18n.t('history.trashAsk', 'Delete conversation “{title}”?', { title: it.title || it.id }))}</div>`
      + `<div class="w">${esc(I18n.t('history.trashWarn', 'The log and its folder go to the Recycle Bin. You won’t be able to resume it here or in {agent}. Restore it from the Windows Recycle Bin.', { agent: agentName(it.agent) }))}</div>`
      + '<div class="why" hidden></div>'
      + `<div class="acts"><button class="btn" data-do="no">${esc(I18n.t('history.cancel', 'Cancel'))}</button><button class="btn red" data-do="yes">${esc(I18n.t('history.trashOk', 'Move to Recycle Bin'))}</button></div></div>`;
    panel.appendChild(m);
    modalEl = m;
    /** @type {HTMLElement} */ (m.querySelector('[data-do="no"]')).focus();
    m.onclick = async (ev) => {
      const b = /** @type {HTMLElement} */ (ev.target).closest('[data-do]');
      if (/** @type {HTMLElement} */ (ev.target).classList.contains('shade') || (b && /** @type {HTMLElement} */ (b).dataset.do === 'no')) { closeModal(); return; }
      if (!b || /** @type {HTMLElement} */ (b).dataset.do !== 'yes' || b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      const r = await api('trash', { agent: it.agent, id: it.id });
      if (stopped || modalEl !== m) return;
      if (r && r.error) {
        const e = /** @type {HTMLElement} */ (m.querySelector('.why'));
        e.textContent = I18n.t('history.trashFailed', 'Failed: {why}', { why: r.error });
        e.hidden = false;
        b.removeAttribute('aria-disabled');
        return;
      }
      const k = keyOf(it);
      items = items.filter((x) => keyOf(x) !== k);
      if (total) total -= 1;
      details.delete(k);
      if (sel === k) sel = '';
      closeModal();
      draw();
    };
  };

  /** A row left "Waiting for you" after a mark. @param {string} k */
  const dropRow = (k) => {
    items = items.filter((x) => keyOf(x) !== k);
    if (total) total -= 1;
    if (sel === k) sel = '';
    draw();
  };
  /** The main part's mark; seen is the conversation time the person saw, and a new message after it brings the row back. @param {any} it @param {any} extra */
  const mark = (it, extra) => api('mark', { agent: it.agent, id: it.id, seen: it.updatedAt, ...extra });
  /** "Done": the row leaves until a new message appears in the conversation. @param {any} it */
  const markDone = async (it) => {
    const r = await mark(it, { done: true });
    if (stopped) return;
    if (r && r.error) toast(String(r.error)); else { dropRow(keyOf(it)); toast(I18n.t('history.doneToast', 'Hidden until a new message')); }
  };
  /** Tomorrow's date YYYY-MM-DD, local. */
  const tomorrow = () => { const d = new Date(Date.now() + 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  /** "Postpone until...": a dialog with a date inside the panel, tomorrow by default. @param {any} it */
  const askSnooze = (it) => {
    closeModal();
    const m = document.createElement('div');
    m.innerHTML = `<div class="shade"></div><div class="modal" role="dialog"><div class="q">${esc(I18n.t('history.snoozeAsk', 'Snooze “{title}” until:', { title: it.title || it.id }))}</div>`
      + `<div class="w">${esc(I18n.t('history.snoozeWarn', 'Until this date the conversation is not shown in “Waiting for you”. A new message in it brings it back earlier.'))}</div>`
      + `<input class="k-box" type="date" min="${tomorrow()}" value="${tomorrow()}"><div class="why" hidden></div>`
      + `<div class="acts"><button class="btn" data-do="no">${esc(I18n.t('history.cancel', 'Cancel'))}</button><button class="btn pri" data-do="yes">${esc(I18n.t('history.snoozeOk', 'Snooze'))}</button></div></div>`;
    panel.appendChild(m);
    modalEl = m;
    const date = /** @type {HTMLInputElement} */ (m.querySelector('input'));
    date.focus();
    const go = async () => {
      const r = await mark(it, { until: date.value });
      if (stopped || modalEl !== m) return;
      if (r && r.error) {
        const e = /** @type {HTMLElement} */ (m.querySelector('.why'));
        e.textContent = String(r.error);
        e.hidden = false;
        return;
      }
      closeModal();
      dropRow(keyOf(it));
      toast(I18n.t('history.snoozeToast', 'Snoozed until {date}', { date: date.value.split('-').reverse().join('.') }));
    };
    date.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') go(); });
    m.onclick = (ev) => {
      const b = /** @type {HTMLElement} */ (ev.target).closest('[data-do]');
      if (/** @type {HTMLElement} */ (ev.target).classList.contains('shade') || (b && /** @type {HTMLElement} */ (b).dataset.do === 'no')) { closeModal(); return; }
      if (b && /** @type {HTMLElement} */ (b).dataset.do === 'yes') go();
    };
  };

  // ---- "Hand over to another agent..." (t1475) ----
  /** @type {HTMLElement | null} */ let handEl = null;
  const closeHand = () => { if (handEl) { handEl.remove(); handEl = null; } };
  /** A dialog with an error and a "Close" button. @param {HTMLElement} box @param {string} text */
  const handFail = (box, text) => {
    box.innerHTML = `<div class="q">${esc(I18n.t('history.handoffTitle', 'Hand off to another agent'))}</div><div class="why">${esc(text)}</div>`
      + `<div class="acts"><button class="btn" data-do="no">${esc(I18n.t('history.close', 'Close'))}</button></div>`;
    /** @type {HTMLElement} */ (box.querySelector('[data-do="no"]')).focus();
  };
  /**
   * The handoff window: to whom (catalog agents, found and enabled), the model and the first message. The main part (handoff.js) writes the draft, and the person may add to it.
   * The window is on document.body: the tab menu (the kermach:handoff event) opens it too, when the "History" panel is not visible.
   * @param {{ agent: string, id: string } | null} ref @param {string} [note] a line at the top; @param {string} [fail] an error instead of the window
   */
  const askHandoff = async (ref, note, fail) => {
    closeHand();
    const m = document.createElement('div');
    m.id = 'plugin-history-handoff';
    m.innerHTML = `<div class="shade"></div><div class="box" role="dialog" tabindex="-1"><div class="w">${esc(I18n.t('history.handoffLoading', 'Collecting the conversation summary…'))}</div></div>`;
    document.body.appendChild(m);
    handEl = m;
    const box = /** @type {HTMLElement} */ (m.querySelector('.box'));
    box.focus();
    m.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); closeHand(); } });
    m.addEventListener('click', (ev) => {
      const t = /** @type {HTMLElement} */ (ev.target);
      const b = t.closest('[data-do]');
      if (t.classList.contains('shade') || (b && /** @type {HTMLElement} */ (b).dataset.do === 'no')) closeHand();
    });
    if (fail || !ref) { handFail(box, fail || '—'); return; }
    const info = await api('handoffInfo', ref);
    if (stopped || handEl !== m) return;
    if (!info || info.error) { handFail(box, I18n.t('history.handoffFailed', 'Cannot hand off: {why}', { why: String((info && info.error) || '—') })); return; }
    /** @type {any[]} */
    const targets = Array.isArray(info.targets) ? info.targets : [];
    const live = info.live;
    const warn = !live ? '' : I18n.t('history.handoffLive', '{agent} is still running {where}. Two agents will edit the same files — stop it or wait until it finishes.',
      { agent: info.fromName, where: live.where === 'tab' ? I18n.t('history.handoffInTab', 'in a tab') : I18n.t('history.handoffOutside', 'outside Kermach') });
    box.innerHTML = `<div class="q">${esc(I18n.t('history.handoffTitle', 'Hand off to another agent'))}</div>`
      + `<div class="w">${esc(I18n.t('history.handoffFrom', '{agent} conversation: “{title}”. It will not be changed or deleted.', { agent: info.fromName, title: info.title || info.id }))}</div>`
      + (note ? `<div class="w">${esc(note)}</div>` : '')
      + `<div class="hrow"><label>${esc(I18n.t('history.handoffAgent', 'Hand off to'))}<select data-k="to">`
      + targets.map((t) => `<option value="${esc(t.id)}"${t.id === info.to ? ' selected' : ''}>${esc(t.title)}${t.id === info.from ? ` — ${esc(I18n.t('history.handoffSame', 'same agent'))}` : ''}</option>`).join('')
      + `</select></label><label>${esc(I18n.t('history.handoffModel', 'Model'))}<select data-k="model"></select></label></div>`
      + `<div class="hrow"><label>${esc(I18n.t('history.handoffText', 'First message. The program wrote it — add your own text if needed'))}<textarea data-k="text" spellcheck="false"></textarea></label></div>`
      + `<div class="w" style="margin-top:8px">${esc(I18n.t('history.handoffWhere', 'The new tab will open in {cwd}. The conversation summary will be saved to {rel}.', { cwd: info.cwd, rel: info.excerpt }))}</div>`
      + (warn ? `<div class="warn">${esc(warn)}</div>` : '')
      + '<div class="why" hidden></div>'
      + `<div class="acts"><button class="btn" data-do="no">${esc(I18n.t('history.cancel', 'Cancel'))}</button><button class="btn pri" data-do="yes">${esc(I18n.t('history.handoffOk', 'Hand off'))}</button></div>`;
    const to = /** @type {HTMLSelectElement} */ (box.querySelector('[data-k="to"]'));
    const model = /** @type {HTMLSelectElement} */ (box.querySelector('[data-k="model"]'));
    const text = /** @type {HTMLTextAreaElement} */ (box.querySelector('[data-k="text"]'));
    const errEl = /** @type {HTMLElement} */ (box.querySelector('.why'));
    const yes = /** @type {HTMLElement} */ (box.querySelector('[data-do="yes"]'));
    text.value = String(info.text || '');
    const paintModels = () => {
      const t = targets.find((x) => x.id === to.value);
      /** @type {string[]} */
      const ms = t && t.canModel && Array.isArray(t.models) ? t.models : [];
      model.innerHTML = `<option value="">${esc(I18n.t('history.handoffModelDefault', 'default'))}</option>` + ms.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
      model.disabled = !ms.length;
      model.title = t && !t.canModel ? I18n.t('history.handoffNoModel', 'The program does not pass a model to this agent: it starts with its own') : '';
    };
    paintModels();
    to.addEventListener('change', paintModels);
    if (!targets.length) { errEl.textContent = I18n.t('history.handoffNoTargets', 'No agent is found and turned on — turn them on in the “Agents” window'); errEl.hidden = false; yes.setAttribute('aria-disabled', 'true'); }
    to.focus();
    yes.addEventListener('click', async () => {
      if (yes.getAttribute('aria-disabled') === 'true') return;
      yes.setAttribute('aria-disabled', 'true');
      errEl.hidden = true;
      const r = await api('handoff', { agent: info.agent, id: info.id, to: to.value, model: model.value, text: text.value });
      if (stopped || handEl !== m) return;
      if (!r || r.error) {
        errEl.textContent = I18n.t('history.handoffFailed', 'Cannot hand off: {why}', { why: String((r && r.error) || '—') });
        errEl.hidden = false;
        yes.removeAttribute('aria-disabled');
        return;
      }
      closeHand();
    });
  };
  /** The tab menu (project-page.js tabMenu) asks to hand over its conversation: detail is the sid, kind and conversation numbers the window knows. @param {Event} ev */
  const onHandoff = async (ev) => {
    const d = /** @type {CustomEvent} */ (ev).detail || {};
    const r = await api('handoffOf', d);
    if (stopped) return;
    if (!r || r.error) { askHandoff(null, '', String((r && r.error) || '—')); return; }
    askHandoff({ agent: r.agent, id: r.id }, r.guessed ? I18n.t('history.handoffGuessed', 'The tab does not keep its conversation number — the conversation started in it after it opened was taken. Check the title.') : '');
  };
  window.addEventListener('kermach:handoff', onHandoff);

  /** The right column is visible while it holds a visible panel. */
  const paintRight = () => { host.right.hidden = ![...host.right.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden); };
  /** The panel was opened for the first time or again: the list and indexing start anew, since the journals may have changed while it was closed. */
  const refresh = () => { details.clear(); why.clear(); loadStatus(); load(); };
  /** @param {boolean} on */
  const setOpen = (on) => {
    open = on;
    if (!tab) panel.hidden = !on;
    if (!on) { closeMenu(); closeModal(); }
    paintRight();
    paintRow();
    if (on) { paintSeg(); refresh(); input.focus({ preventScroll: true }); }
  };
  const moved = () => { paintRight(); paintRow(); paintFull(); };
  /** "Full window": the panel becomes a "History · project" tab; if the tab already exists, show it. */
  // An open tab survives a window restart (t1106, like "Prompts" in t1103): its place in the strip and "active" are in the window's localStorage for the project.
  // The sid is permanent: in a multi-part layout the window finds the tab by it (findKey). If closed by hand, the entry is removed; a plugin stop does not touch it.
  const SAVE_KEY = `kermach.historyTab:${host.project && host.project.path}`;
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
    const sid = `history:page`;
    const t = host.pages.addTab({
      sid, kind: 'history', title: tabTitle(), icon: 'clock', color: TAB_COLOR,
      pos: Number.isInteger(o.pos) ? o.pos : o.select ? undefined : Infinity,
      focus: () => panel.focus({ preventScroll: true }),
      // The tab's cross, "collapse" and a plugin stop send the panel back to the column. There is no question, since nothing is lost.
      close: () => {
        if (tab && tab.sid === sid) { const sc = listEl.scrollTop; tab = null; tabObj = null; host.right.appendChild(panel); panel.hidden = !open; moved(); listEl.scrollTop = sc; }
        if (!stopped) { savedSig = ''; try { localStorage.removeItem(SAVE_KEY); } catch {} }
        return true;
      },
    });
    tab = { sid };
    tabObj = t;
    const sc = listEl.scrollTop;
    closeMenu();
    t.pane.appendChild(panel);
    panel.hidden = false;
    if (!open) { open = true; paintSeg(); refresh(); }
    moved();
    if (o.select) host.pages.show(sid);
    listEl.scrollTop = sc;
    saveTab();
  };
  // If the tab was dragged or made active, remember it.
  if (host.pages) host.onTerminals(saveTab);
  const closeFull = () => { if (tab && host.pages) host.pages.removeTab(tab.sid); };
  // If a "full window" tab exists, the row on the left shows it instead of hiding the panel.
  row.onclick = () => { if (tab && host.pages) host.pages.show(tab.sid); else setOpen(!open); };
  // The "waiting for you" badge (t1117): the number of this project's conversations in the "waiting for you" state, without postponed and done ones (the main part's waitCount).
  // Zero or an error means no badge. A click opens the panel on "Waiting for you". The number is recomputed on changed (journal appended, a mark) and on tab changes, no more often than BADGE_MS.
  const badge = /** @type {HTMLElement} */ (row.querySelector('.wn'));
  const BADGE_MS = 1500;
  let waitN = 0, badgeBusy = false, badgeAgain = false;
  /** @type {ReturnType<typeof setTimeout> | null} */ let badgeTimer = null;
  function paintBadge() {
    badge.hidden = !waitN;
    badge.textContent = waitN > 99 ? '99+' : String(waitN);
    badge.title = I18n.n('history.badgeTitle', waitN, ['{n} conversation is waiting for your reply', '{n} conversations are waiting for your reply', '{n} conversations are waiting for your reply']);
  }
  const loadBadge = async () => {
    if (badgeBusy) { badgeAgain = true; return; }
    badgeBusy = true;
    const r = await api('waitCount', {});
    badgeBusy = false;
    if (stopped) return;
    waitN = r && typeof r.n === 'number' ? r.n : 0;
    paintBadge();
    if (badgeAgain) { badgeAgain = false; badgeSoon(); }
  };
  const badgeSoon = () => {
    if (badgeTimer || stopped) return;
    badgeTimer = setTimeout(() => { badgeTimer = null; loadBadge(); }, BADGE_MS);
  };
  badge.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (scope !== 'waiting') { scope = 'waiting'; sel = ''; }
    if (tab && host.pages) { host.pages.show(tab.sid); paintSeg(); load(); }
    else if (open) { paintSeg(); load(); }
    else setOpen(true);
  });

  $('.hh').addEventListener('click', (ev) => {
    const b = /** @type {HTMLElement} */ (ev.target).closest('[data-act]');
    const act = b && /** @type {HTMLElement} */ (b).dataset.act;
    if (act === 'pmenu') showMenu(/** @type {HTMLElement} */ (b), [{ id: 'clearIndex', label: I18n.t('history.clearIndex', 'Clear search index') }], headAct);
    else if (act) headAct(act);
  });
  $('.hmore').addEventListener('click', moreMenu);
  input.addEventListener('input', () => {
    paintSeg();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTimer = null; const v = input.value.trim(); if (v !== q) { q = v; sel = ''; load(); } }, SEARCH_MS);
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    q = input.value.trim(); sel = ''; load();
  });
  $('[data-act="clear"]').addEventListener('click', () => {
    input.value = '';
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = null; }
    paintSeg();
    if (q) { q = ''; sel = ''; load(); }
    input.focus({ preventScroll: true });
  });
  $('.seg').addEventListener('click', (ev) => {
    const s = /** @type {HTMLElement} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-scope]'));
    if (!s || !s.dataset.scope || s.dataset.scope === scope) return;
    scope = s.dataset.scope;
    sel = '';
    paintSeg();
    load();
  });
  agentSel.addEventListener('change', () => {
    if (agentSel.value === agent) return;
    setAgent(agentSel.value || 'all');
    sel = '';
    paintSeg();
    load();
  });
  listEl.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const b = /** @type {HTMLElement | null} */ (target.closest('[data-do]'));
    if (b && b.dataset.do === 'more') { load(true); return; }
    // The "empty" and "error" buttons (the new frame).
    if (b && b.dataset.do === 'refresh') { headAct('refresh'); return; }
    if (b && b.dataset.do === 'clear') { /** @type {HTMLElement} */ ($('[data-act="clear"]')).click(); return; }
    if (b && b.dataset.do === 'all') { /** @type {HTMLElement} */ ($('[data-scope="all"]')).click(); return; }
    const el = /** @type {HTMLElement | null} */ (target.closest('.it'));
    const it = el && find(/** @type {string} */ (el.dataset.k));
    if (!it) return;
    if (b) {
      const d = b.dataset.do;
      if (d === 'menu') itemMenu(b, it);
      else if (d === 'done') markDone(it);
      else if (d === 'snooze') askSnooze(it);
      else if (d === 'copyCmd') copy(command(it));
      else if (d === 'details') { full = full === keyOf(it) ? '' : keyOf(it); draw(); }
      else if (d === 'redetails') { details.delete(keyOf(it)); draw(); loadDetails(it); }
      else if (d === 'resume' || d === 'jump' || d === 'project') primary(it);
      return;
    }
    // A click inside the details (text selection) does not collapse the row.
    if (target.closest('.det')) return;
    // "Waiting for you": a click continues at once (t1116); the details are in the "..." menu.
    if (scope === 'waiting') { primary(it); return; }
    const k = keyOf(it);
    sel = sel === k ? '' : k;
    full = '';
    if (sel) loadDetails(it);
    draw();
  });
  listEl.addEventListener('dblclick', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    if (target.closest('[data-do], .det')) return;
    const el = /** @type {HTMLElement | null} */ (target.closest('.it'));
    const it = el && find(/** @type {string} */ (el.dataset.k));
    if (it) primary(it);
  });
  listEl.addEventListener('scroll', closeMenu);
  /** The menu closes on a click outside it. @param {PointerEvent} ev */
  const onDown = (ev) => {
    if (!menuEl) return;
    const t = /** @type {HTMLElement} */ (ev.target);
    if (menuEl.contains(t) || t.closest('[data-do="menu"], [data-act="pmenu"]')) return;
    closeMenu();
  };
  document.addEventListener('pointerdown', onDown, true);
  // Escape works only when the focus is in the panel: first the dialog, then the menu, then the search.
  panel.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (modalEl) closeModal();
    else if (menuEl) closeMenu();
    else if (input.value) /** @type {HTMLElement} */ ($('[data-act="clear"]')).click();
    else return;
    ev.stopPropagation();
  });

  host.on('progress', (/** @type {any} */ p) => {
    if (stopped || !p || typeof p.total !== 'number') return;
    index = { done: Number(p.done) || 0, total: p.total };
    paintStatus();
  });
  // New or changed conversations: reload the list, but no more than once a second and only for an open panel.
  host.on('changed', () => {
    badgeSoon();
    if (stopped || (!open && !tab) || changedTimer) return;
    changedTimer = setTimeout(() => { changedTimer = null; if (!stopped && (open || tab) && !modalEl) { details.clear(); load(); } }, 1000);
  });
  // The "running in a tab" label takes the tab name from the terminal list. When the tab is closed, the mark is removed at once,
  // and the list is reloaded: the main part computes the marks and will say whether the conversation is running elsewhere (t788).
  host.onTerminals(() => {
    if (stopped) return;
    // A claude that exited by itself leaves its tab in the strip with alive: false, and the conversation in it is no longer running (t789).
    const alive = new Set(host.terminals().filter((x) => x.alive).map((x) => x.sid));
    for (const s of alive) seen.add(s);
    badgeSoon();
    // The main part sets the mark from the daemon list, and the window does not know all its tabs: it does not draw hidden ones (t1059) and adds them one by one on opening.
    // A mark is removed only for a tab the window saw alive; otherwise every redraw removed it and reloaded the list (t790).
    const gone = items.filter((it) => it.live && it.live.where === 'tab' && seen.has(it.live.sid) && !alive.has(it.live.sid));
    for (const it of gone) it.live = null;
    // Redraw only if the "running in a tab" marks changed: removed, or the tab has a new name (the liveMark tooltip).
    // Before, with a live tab every tab event rebuilt the whole list (d711, t1699).
    const mark = liveSig();
    if (gone.length || mark !== drawnLive) draw();
    if (gone.length && (open || tab) && !liveTimer) {
      liveTimer = setTimeout(() => { liveTimer = null; if (!stopped && (open || tab) && !modalEl) load(false, true); }, 300);
    }
  });

  labels();
  paintRow();
  paintSeg();
  badgeSoon();
  // The theme changed: the field hint and the open menu are different.
  const uiWatch = new MutationObserver(() => { closeMenu(); labels(); draw(); });
  uiWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
  const offLang = w.I18n ? w.I18n.onChange(() => { labels(); paintStatus(); draw(); }) : null;
  // The tab from last time goes back to its place; if it was active, it is active again.
  /** @type {{ pos: number | null, active?: boolean } | null} */
  let wasTab = null;
  try { wasTab = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { wasTab = null; }
  if (wasTab && !tab) openFull({ pos: wasTab.pos === null ? undefined : wasTab.pos, select: !!wasTab.active });
  return () => {
    stopped = true;
    for (const t of [searchTimer, changedTimer, liveTimer, toastTimer, badgeTimer]) if (t) clearTimeout(t);
    document.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('kermach:handoff', onHandoff);
    closeHand();
    uiWatch.disconnect();
    if (offLang) offLang();
    // Remove the tab before the panel: close returns the panel to the column, and it goes away with the column below.
    closeFull();
    row.remove();
    panel.remove();
    style.remove();
    paintRight();
  };
}

if (typeof kermachPlugin === 'function') kermachPlugin(historySetup);
