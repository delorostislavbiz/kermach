// @ts-check
// The "Git" plugin (t182), the window part: the bottom row shows the branch and the number of changed files, and a click opens the right panel.
// The data are commands of the main part (main.js nearby, the shared bridge t256). If the folder is not a git folder, the row is hidden.
// Polling (t1430): with the panel closed, every 30 s (the counter in the row); with it open, every 10 s; opening the panel and window focus poll at once.
// git status -uall in a large repository takes ~1 s (t1416), and the earlier poll every 4 s loaded the disk constantly.
// setup returns a stop function: the core calls it when the plugin is turned off in settings (remove its parts from the window and clear the timers).
// t1168 (the Russian-named git design .md, sections (a) and (d), the mockup spikes\t1165-git-design): the panel has a tree of changed files by folder
// with a status letter and "+N -M", and "Latest commits"; a click on a file opens a "Changes: <name>" tab in the tab strip, in consecutive chunks.
// t1170 (section (b), stage 6, points-light.png): the "Restore points" section; a click shows the point's files and "Restore to this point" opens a confirmation window.
const GIT_IDLE_MS = 30000;
const GIT_OPEN_MS = 10000;
/** The timer check step and the smallest gap between focus-triggered runs. */
const GIT_TICK_MS = 2000;
/** t2148: the state was not read, so the next attempt comes no sooner than this on its own, since each holds git for up to 10 s. "Refresh" retries at once. */
const GIT_UNREAD_MS = 60000;
const GIT_MARK = () => ({ M: I18n.t('git.izmenen', 'modified'), A: I18n.t('git.dobavlen', 'added'), D: I18n.t('git.udalen', 'deleted'), R: I18n.t('git.pereimenovan', 'renamed'), C: I18n.t('git.skopirovan', 'copied'), U: I18n.t('git.konflikt', 'conflict'), '?': I18n.t('git.novyy', 'new') });
/** The color of the "Changes" tab and the icon, as for the "Git" section in the mockup. */
const GIT_COLOR = '#62B0FA';

/** A file label ("modified", "new" and so on) from the two status letters. @param {{ x: string, y: string }} f */
const gitWord = (f) => (f.x === '?' ? GIT_MARK()['?'] : GIT_MARK()[/** @type {'M'} */ (f.y !== ' ' ? f.y : f.x)] || I18n.t('git.izmenen', 'modified'));

/**
 * The file icon letter in the tree: M modified, A new or added, D deleted, R renamed, U conflict.
 * @param {{ x: string, y: string }} f
 */
const gitLetter = (f) => {
  if (f.x === '?') return 'A';
  if (f.x === 'U' || f.y === 'U' || (f.x === 'A' && f.y === 'A') || (f.x === 'D' && f.y === 'D')) return 'U';
  // Renamed, added or deleted in the index and then modified: the letter comes from the index, since "M" would hide the main thing.
  const c = 'RAD'.includes(f.x) ? f.x : f.y !== ' ' ? f.y : f.x;
  return c === 'C' ? 'A' : 'MADR'.includes(c) ? c : 'M';
};

/**
 * A tree by folder from a list of paths. A folder is { name, path, dirs, files, count }, and count is the files inside at all levels. A pure function.
 * @template {{ path: string }} F
 * @param {F[]} files
 */
function gitTree(files) {
  /** @typedef {{ name: string, path: string, dirs: Map<string, any>, files: F[], count: number }} Dir */
  /** @type {Dir} */
  const root = { name: '', path: '', dirs: new Map(), files: [], count: 0 };
  for (const f of files) {
    // git reports a nested repository as "folder/" even with -uall (t1242): without the trailing "/" the row gets the folder name.
    const parts = f.path.replace(/\/$/, '').split('/');
    let d = root;
    d.count++;
    for (let i = 0; i < parts.length - 1; i++) {
      let n = d.dirs.get(parts[i]);
      if (!n) { n = { name: parts[i], path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [], count: 0 }; d.dirs.set(parts[i], n); }
      d = n;
      d.count++;
    }
    d.files.push(f);
  }
  return root;
}

/** The size for the "Binary file" row. @param {number} b */
const gitSize = (b) => (b < 1024 ? `${b} ${I18n.t('git.bayt', 'B')}` : b < 1024 * 1024 ? `${Math.round(b / 1024)} ${I18n.t('git.kb', 'KB')}` : `${(b / 1024 / 1024).toFixed(1)} ${I18n.t('git.mb', 'MB')}`);

/** "yesterday", "2 days", "18:42": when the commit was made. @param {number} ms */
function gitWhen(ms) {
  const d = new Date(ms);
  const now = new Date();
  const day = (/** @type {Date} */ x) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60000) / 86400000);
  const n = day(now) - day(d);
  if (n <= 0) return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (n === 1) return I18n.t('git.vchera', 'yesterday');
  if (n < 30) return I18n.t('git.dney', '{n} d ago', { n });
  return d.toLocaleDateString();
}

// The new frame (data-ui kermach and termius, mockup w25, t2146): the markup is one for all themes, and the mockup look is switched on by style.
const GIT_FRAME = 'html:is([data-ui="kermach"], [data-ui="termius"]) #plugin-git-panel';
const gitFrameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');

const GIT_CSS = `
  #plugin-git-panel { flex: 1 1 0; min-height: 0; overflow: auto; padding: 0 0 10px; font-size: 12.5px; line-height: 20px; color: var(--text); }
  #plugin-git-panel[hidden] { display: none; }
  #plugin-git-panel svg, .gitdiff svg { stroke: currentColor; flex: none; }
  #plugin-git-panel .gh { display: flex; align-items: center; gap: 8px; padding: 10px 12px 6px; font-weight: 600; white-space: nowrap; }
  #plugin-git-panel .gh small { color: var(--faint); font-weight: 400; overflow: hidden; text-overflow: ellipsis; }
  #plugin-git-panel .gsec { display: flex; justify-content: space-between; padding: 10px 12px 4px; font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  #plugin-git-panel .gsec .n { font-family: Consolas, monospace; text-transform: none; }
  #plugin-git-panel .grow { display: flex; align-items: center; gap: 7px; padding: 1px 12px; min-height: 24px; white-space: nowrap; cursor: default; }
  #plugin-git-panel .grow:hover { background: var(--hover); }
  #plugin-git-panel .grow.sel { background: var(--selected); }
  #plugin-git-panel .grow .nm { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  #plugin-git-panel .grow .was { color: var(--faint); font-size: 11px; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  #plugin-git-panel .grow .n { margin-left: auto; padding-left: 8px; font: 11px Consolas, monospace; color: var(--muted); flex: none; }
  #plugin-git-panel .grow .p { color: var(--accent); } #plugin-git-panel .grow .m { color: var(--danger); }
  #plugin-git-panel .grow.dir { color: var(--muted); }
  #plugin-git-panel .st { width: 16px; flex: none; text-align: center; font: 700 11px Consolas, monospace; }
  #plugin-git-panel .st.M { color: var(--warn); } #plugin-git-panel .st.A { color: var(--accent); } #plugin-git-panel .st.D { color: var(--danger); }
  #plugin-git-panel .st.R { color: var(--info); } #plugin-git-panel .st.U { color: var(--danger); font-weight: 900; }
  #plugin-git-panel .gnone { padding: 2px 12px; color: var(--faint); }
  #plugin-git-panel .gcm { display: flex; gap: 8px; padding: 2px 12px; font-size: 12px; white-space: nowrap; cursor: default; }
  #plugin-git-panel .gcm:hover { background: var(--hover); }
  #plugin-git-panel .gcm code { color: var(--info); font: 12px Consolas, monospace; flex: none; }
  #plugin-git-panel .gcm .s { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  #plugin-git-panel .gcm .w { margin-left: auto; color: var(--faint); flex: none; }
  #plugin-git-panel .gcf { padding: 0 12px 0 28px; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; gap: 6px; }
  #plugin-git-panel .gpt { display: flex; gap: 9px; padding: 6px 12px; border-bottom: 1px solid var(--line); cursor: default; }
  #plugin-git-panel .gpt:hover { background: var(--hover); }
  #plugin-git-panel .gpt.sel { background: var(--selected); box-shadow: inset 3px 0 var(--accent); }
  #plugin-git-panel .gpt > div { min-width: 0; }
  #plugin-git-panel .gpt .t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #plugin-git-panel .gpt .s { font-size: 12px; color: var(--muted); white-space: nowrap; }
  #plugin-git-panel .gpt .s .p { color: var(--accent); } #plugin-git-panel .gpt .s .m { color: var(--danger); }
  #plugin-git-panel .gpt .ago { margin-left: auto; font-size: 11px; color: var(--faint); text-align: right; flex: none; line-height: 16px; }
  #plugin-git-panel .gpt .bd, .gitdlg .bd { font-size: 11px; padding: 0 6px; border-radius: var(--corner, 9px); background: rgba(var(--accent-rgb), .16); color: var(--accent); }
  #plugin-git-panel .gpt .bd.cx { background: rgba(98, 176, 250, .16); color: var(--info); }
  #plugin-git-panel .gpt .bd.me { background: rgba(var(--muted-rgb), .18); color: var(--muted); }
  #plugin-git-panel .gback { margin: 4px 12px 8px 28px; }
  #plugin-git-panel .btn, .gitdlg .btn { border: 1px solid var(--line); border-radius: var(--corner, 6px); padding: 3px 10px; color: var(--text); background: var(--raised); font: inherit; font-size: 12px; display: inline-flex; gap: 6px; align-items: center; }
  /* Новых частей и обёрток для старых оформлений не существует. */
  #plugin-git-panel .gbody, #plugin-git-panel .gpart { display: contents; }
  #plugin-git-panel .gtop, #plugin-git-panel .gtabs, #plugin-git-panel .ghint, #plugin-git-panel .gerr, #plugin-git-panel .gempty { display: none; }
  /* Новый каркас. Шрифты 12 и 11 — от --fs-btn, как у полосы вкладок панели. */
  ${GIT_FRAME}:not([hidden]) { display: flex; flex-direction: column; overflow: hidden; padding: 0; font-size: calc(var(--fs-btn, 12.5px) - .5px); }
  ${GIT_FRAME} .gh, ${GIT_FRAME} svg, ${GIT_FRAME} .gsec.one, ${GIT_FRAME} .gpart { display: none; }
  ${GIT_FRAME} .gtop { display: flex; align-items: center; gap: 8px; flex: none; padding: 8px 10px 0; white-space: nowrap; }
  ${GIT_FRAME} .gtop b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 700; }
  ${GIT_FRAME} .gtop .n { flex: none; padding-right: 6px; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); color: var(--muted); }
  ${GIT_FRAME} .gtabs { display: flex; gap: 2px; flex: none; padding: 6px 10px 0; }
  ${GIT_FRAME} .gtabs span { min-width: 0; height: 30px; box-sizing: border-box; padding: 0 8px; line-height: 30px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
  ${GIT_FRAME} .gtabs span:hover { background: var(--selected); }
  ${GIT_FRAME} .gtabs span.on { background: var(--accent); color: var(--on-accent, #fff); font-weight: 600; }
  ${GIT_FRAME} .gbody { display: block; flex: 1; min-height: 0; overflow: auto; padding: 4px 10px 10px; }
  ${GIT_FRAME}[data-sec="ch"] .gpart[data-p="ch"], ${GIT_FRAME}[data-sec="cm"] .gpart[data-p="cm"], ${GIT_FRAME}[data-sec="pt"] .gpart[data-p="pt"] { display: block; }
  ${GIT_FRAME} .grow { height: 28px; min-height: 28px; box-sizing: border-box; gap: 8px; padding: 0 6px 0 calc(4px + var(--d) * 14px) !important; }
  ${GIT_FRAME} :is(.grow, .gcm, .gpt):hover, ${GIT_FRAME} :is(.grow, .gpt).sel { background: var(--selected); }
  ${GIT_FRAME} .grow.dir { gap: 4px; color: inherit; }
  ${GIT_FRAME} :is(.grow.dir, .gcm, .gpt)::before { content: ''; width: 8px; height: 8px; background: currentColor; mask: var(--sign-d) center / contain no-repeat; flex: none; }
  ${GIT_FRAME} .grow.dir[data-shut="1"]::before, ${GIT_FRAME} :is(.gcm:not([data-open]), .gpt:not(.sel))::before { mask-image: var(--sign-r); }
  @media (forced-colors: active) { ${GIT_FRAME} :is(.grow.dir, .gcm, .gpt)::before { forced-color-adjust: none; background: CanvasText; } }
  ${GIT_FRAME} .st { width: 10px; }
  ${GIT_FRAME} .grow .was { flex-shrink: 4; }
  ${GIT_FRAME} .grow .n { font: inherit; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); }
  ${GIT_FRAME} .gsec { align-items: center; padding: 8px 6px 4px 4px; font-size: 10px; font-weight: 700; }
  ${GIT_FRAME} .gsec span + span { font-size: calc(var(--fs-btn, 12.5px) - 1.5px); font-weight: 400; letter-spacing: 0; text-transform: none; }
  ${GIT_FRAME} .gnone { padding: 6px 4px; color: var(--muted); }
  ${GIT_FRAME} .ghint { display: block; padding: 6px 4px; font-size: calc(var(--fs-btn, 12.5px) - 1.5px); line-height: 16px; color: var(--muted); }
  ${GIT_FRAME} .gcm { align-items: center; min-height: 28px; box-sizing: border-box; padding: 0 6px 0 4px; font-size: inherit; }
  ${GIT_FRAME} .gcm .w { font-size: calc(var(--fs-btn, 12.5px) - 1.5px); color: var(--muted); }
  ${GIT_FRAME} .gcf { align-items: center; gap: 8px; min-height: 28px; box-sizing: border-box; padding: 0 6px 0 16px; font-size: inherit; }
  ${GIT_FRAME} .gcf span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  ${GIT_FRAME} .gpt { align-items: center; gap: 8px; height: 40px; box-sizing: border-box; padding: 0 6px 0 4px; }
  ${GIT_FRAME} .gpt.sel { box-shadow: none; }
  ${GIT_FRAME} .gpt .t { line-height: 17px; }
  ${GIT_FRAME} .gpt .s { font-size: calc(var(--fs-btn, 12.5px) - 1.5px); line-height: 16px; overflow: hidden; text-overflow: ellipsis; }
  ${GIT_FRAME} .gpt .ago { color: var(--muted); }
  ${GIT_FRAME} .gpt .bd { display: inline-block; line-height: 14px; padding: 0 4px; border-radius: 0; }
  ${GIT_FRAME} .gback { margin: 4px 0 8px 16px; }
  ${GIT_FRAME} .gback.off { margin-left: 4px; }
  ${GIT_FRAME} .btn { height: 26px; box-sizing: border-box; padding: 0 10px; border-color: var(--line-strong, var(--line)); border-radius: 0; background: none; font-size: inherit; white-space: nowrap; }
  ${GIT_FRAME} .btn:hover { background: var(--selected); }
  ${GIT_FRAME} .gback.off .btn { height: 30px; }
  ${GIT_FRAME} .gerr { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 6px 4px; overflow-wrap: anywhere; }
  #plugin-git-panel .gerr.any { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 6px 12px; overflow-wrap: anywhere; }
  ${GIT_FRAME} .gerr.any { padding: 6px 4px; }
  ${GIT_FRAME} .gerr span { min-width: 0; color: var(--danger); }
  ${GIT_FRAME} .gempty { display: block; padding: 10px 14px; color: var(--muted); }
  .gitdlg { position: fixed; inset: 0; z-index: 1000; background: var(--overlay); display: flex; align-items: center; justify-content: center; font-size: 13px; color: var(--text); }
  .gitdlg .dlg { width: 520px; max-width: calc(100vw - 32px); background: var(--menu); border: 1px solid var(--line); border-radius: var(--corner, 10px); box-shadow: 0 18px 50px rgba(0,0,0,.35); padding: 18px 20px; }
  .gitdlg h2 { margin: 0 0 6px; font-size: 16px; }
  .gitdlg p { margin: 4px 0; color: var(--muted); line-height: 1.5; }
  .gitdlg p.warn { color: var(--warn); } .gitdlg p.warn svg { display: inline-block; stroke: currentColor; vertical-align: -2px; }
  .gitdlg ul { margin: 8px 0 10px; padding: 8px 12px 8px 28px; background: var(--input); border: 1px solid var(--line); border-radius: var(--corner, 6px); font: 12px/19px Consolas, monospace; max-height: 220px; overflow: auto; }
  .gitdlg .acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  .gitdlg .btn { padding: 5px 12px; font-size: 13px; }
  .gitdlg .btn.pri { background: var(--button); color: var(--button-fg); border-color: transparent; font-weight: 600; }
  .gitdlg .btn:disabled { opacity: .6; }
  .gitdiff { display: flex; flex-direction: column; height: 100%; background: var(--bg); color: var(--text); font-size: 13px; outline: none; }
  .gitdiff .dh { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--line); flex: none; white-space: nowrap; }
  .gitdiff .dh b { font-weight: 600; } .gitdiff .dh .path { color: var(--muted); overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .gitdiff .dh .p { color: var(--accent); } .gitdiff .dh .m { color: var(--danger); }
  .gitdiff .dh .sp { flex: 1; }
  .gitdiff .seg { display: flex; border: 1px solid var(--line); border-radius: var(--corner, 6px); overflow: hidden; font-size: 12px; }
  .gitdiff .seg button { border: 0; background: none; color: var(--muted); padding: 4px 12px; font: inherit; }
  .gitdiff .seg button.on { background: var(--selected); color: var(--text); font-weight: 600; }
  .gitdiff .btn { border: 1px solid var(--line); border-radius: var(--corner, 6px); padding: 3px 10px; color: var(--text); background: var(--raised); font: inherit; font-size: 12px; display: inline-flex; gap: 6px; align-items: center; }
  .gitdiff .body { flex: 1; min-height: 0; overflow: auto; font: 12.5px/20px Consolas, "Cascadia Mono", monospace; }
  .gitdiff .ln { display: flex; white-space: pre; min-width: max-content; }
  .gitdiff .ln i { font-style: normal; width: 44px; text-align: right; padding-right: 8px; color: var(--faint); flex: none; user-select: none; }
  .gitdiff .ln s { text-decoration: none; width: 18px; text-align: center; flex: none; color: var(--faint); user-select: none; }
  .gitdiff .ln.a { background: rgba(var(--accent-rgb), .14); } .gitdiff .ln.a s { color: var(--accent); }
  .gitdiff .ln.d { background: rgba(var(--danger-rgb), .14); } .gitdiff .ln.d s { color: var(--danger); }
  .gitdiff .hunk { color: var(--info); background: rgba(98, 176, 250, .08); padding: 2px 16px; white-space: pre; }
  .gitdiff .gap { color: var(--muted); background: var(--hover); padding: 2px 16px; font: 12px "Segoe UI", system-ui, sans-serif; cursor: default; }
  .gitdiff .gap:hover { color: var(--text); }
  .gitdiff .note { margin: 10px 16px; padding: 12px 14px; border: 1px dashed var(--line); border-radius: var(--corner, 8px); color: var(--muted); display: flex; gap: 10px; align-items: center; font: 13px "Segoe UI", system-ui, sans-serif; }
  .gitdiff .note .sp { flex: 1; }
  .gitdlg label { display: block; margin: 12px 0 4px; font-weight: 600; }
  .gitdlg textarea, .gitdlg select, .gitdlg input { background: var(--input); color: var(--text); border: 1px solid var(--line); border-radius: var(--corner, 6px); font: inherit; padding: 5px 8px; box-sizing: border-box; min-width: 0; }
  .gitdlg textarea { width: 100%; height: 110px; resize: vertical; }
  .gitdlg .marow { display: flex; gap: 8px; margin-bottom: 6px; align-items: center; }
  .gitdlg .marow select, .gitdlg .marow input { flex: 1; }
  .gitdlg p.err { color: var(--danger); }
  .gitmulti { overflow: auto; }
  .gitmulti .mh { padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .gitmulti .mtop { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .gitmulti .mtop b { font-size: 14px; } .gitmulti .mtop .sp { flex: 1; }
  .gitmulti .mtask { margin: 8px 0 0; color: var(--muted); white-space: pre-wrap; max-height: 66px; overflow: auto; }
  .gitmulti .msay { margin: 8px 0 0; } .gitmulti .msay.bad { color: var(--danger); }
  .gitmulti .mgrid { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(300px, 1fr); gap: 1px; background: var(--line); border-bottom: 1px solid var(--line); min-width: min-content; }
  .gitmulti .mcol, .gitmulti .mdf { background: var(--bg); padding: 10px 12px; min-width: 0; }
  .gitmulti .mname { font-weight: 600; } .gitmulti .mst { color: var(--muted); font-size: 12px; margin: 2px 0 6px; } .gitmulti .mst.err { color: var(--danger); }
  .gitmulti .msum .p, .gitmulti .mf .p { color: var(--accent); margin-right: 6px; } .gitmulti .msum .m, .gitmulti .mf .m { color: var(--danger); }
  .gitmulti .mfiles { margin: 6px 0 8px; max-height: 190px; overflow: auto; }
  .gitmulti .mf { display: flex; gap: 8px; padding: 2px 6px; border-radius: var(--corner, 4px); cursor: default; font: 12px/19px Consolas, monospace; }
  .gitmulti .mf span:first-child { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gitmulti .mf:hover { background: var(--hover); } .gitmulti .mf.sel { background: var(--selected); }
  .gitmulti .macts { display: flex; flex-wrap: wrap; gap: 6px; }
  .gitmulti .btn.pri { background: var(--button); color: var(--button-fg); border-color: transparent; font-weight: 600; }
  .gitmulti .btn:disabled { opacity: .55; }
  .gitmulti .mdf { padding: 0 0 10px; overflow-x: auto; font: 12.5px/20px Consolas, "Cascadia Mono", monospace; }
  .gitmulti .mdf .note { font: 13px "Segoe UI", system-ui, sans-serif; }
`;

/**
 * "A task for several agents" (t1476): the "+" menu item, the agent selection form, the comparison page.
 * Copies go through the window channels projects.copy, update, removeCopy, and the rest are multi* commands of the main part (multi.js).
 * The state is polled every 3 s and only while the page is open; git runs when an agent has finished or on "Refresh".
 * @param {any} host @param {(n: string, size?: number) => string} icon @param {(s: string) => string} esc
 * @returns {() => void} the stop function
 */
function gitMultiSetup(host, icon, esc) {
  const SID = 'gitmulti';
  const COLOR = GIT_COLOR;
  const call = (/** @type {string} */ cmd, /** @type {any[]} */ ...a) => host.call(cmd, ...a).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
  let stopped = false;
  /** @type {any[]} */
  let runs = [];
  /** The open page. @type {null | { pane: HTMLElement, run: any, states: string[], files: any[], sel: string, diffs: any[], say: string, bad: boolean, rid: number, timer: any }} */
  let page = null;

  /** A window over the page. @param {string} html @returns {{ ov: HTMLElement, close: () => void }} */
  function dialog(html) {
    const ov = document.createElement('div');
    ov.className = 'gitdlg';
    ov.innerHTML = `<div class="dlg" role="dialog">${html}</div>`;
    const key = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    document.addEventListener('keydown', key, true);
    ov.onclick = (e) => { if (e.target === ov) close(); };
    document.body.appendChild(ov);
    return { ov, close };
  }

  /** A confirmation: the first button cancels and the second performs. @param {string} title @param {string} text @param {string} yes @param {() => void} act */
  function confirm(title, text, yes, act) {
    const d = dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="acts"><button class="btn cancel">${esc(I18n.t('common.cancel', 'Cancel'))}</button><button class="btn pri yes">${esc(yes)}</button></div>`);
    /** @type {HTMLElement} */ (d.ov.querySelector('.cancel')).onclick = d.close;
    /** @type {HTMLElement} */ (d.ov.querySelector('.yes')).onclick = () => { d.close(); act(); };
    /** @type {HTMLElement} */ (d.ov.querySelector('.cancel')).focus();
  }

  /** The "+" menu items. "Compare solutions" appears only when there is a launch. */
  function buttons() {
    host.pages.addButton('addGitMulti', I18n.t('git.multiButton', 'Task for several agents'), ask, { icon: 'layers', color: COLOR, sign: 'layers', note: I18n.t('git.multiNote', 'Each works in a copy of its own') });
    if (runs.length) host.pages.addButton('addGitMultiShow', I18n.t('git.multiCompare', 'Compare solutions'), () => openPage(runs[0].id), { icon: 'layers', color: COLOR, sign: 'columns-2', note: I18n.t('git.multiCompareNote', 'What came out of such a task') });
    else host.pages.removeButton('addGitMultiShow');
  }

  async function loadRuns() {
    const r = await call('multiRuns');
    if (stopped) return;
    runs = r && Array.isArray(r.runs) ? r.runs : [];
    buttons();
  }

  /** A name for each, such as "Claude (opus)"; identical ones are told apart by a number. @param {{ title: string, model: string }[]} rows @returns {string[]} */
  function labelsOf(rows) {
    const base = rows.map((r) => (r.model ? `${r.title} (${r.model})` : r.title));
    return base.map((b, i) => (base.filter((x) => x === b).length > 1 ? `${b} ${base.slice(0, i + 1).filter((x) => x === b).length}` : b));
  }

  /** The task and agent selection window. If the project is not under git, the window explains why it is not possible. */
  async function ask() {
    const info = await call('multiInfo');
    if (stopped) return;
    if (!info || info.error || !info.git || !info.agents.length) {
      const text = info && info.error ? info.error : info && info.git
        ? I18n.t('git.multiNoAgents', 'No agents found. Install an agent or turn one on in the settings.')
        : I18n.t('git.multiNoGit', 'Each agent works in its own copy of the project, and a copy can only be made for a project under git. Turn on git in this folder and make at least one commit.');
      const d = dialog(`<h2>${esc(I18n.t('git.multiButton', 'Task for several agents'))}</h2><p class="nogit">${esc(text)}</p><div class="acts"><button class="btn pri cancel">${esc(I18n.t('git.multiClose', 'Close'))}</button></div>`);
      /** @type {HTMLElement} */ (d.ov.querySelector('.cancel')).onclick = d.close;
      return;
    }
    /** @type {any[]} */
    const agents = info.agents;
    const d = dialog(`<h2>${esc(I18n.t('git.multiButton', 'Task for several agents'))}</h2>`
      + `<p>${esc(I18n.t('git.multiHint', 'Each selected agent gets its own copy of the project and this same task. Then you can compare the solutions side by side and take one.'))}</p>`
      + `<label>${esc(I18n.t('git.multiTaskLabel', 'Task'))}</label><textarea class="mtext" placeholder="${esc(I18n.t('git.multiTaskPh', 'What needs to be done'))}"></textarea>`
      + `<label>${esc(I18n.t('git.multiAgentsLabel', 'Agents'))}</label><div class="marows"></div>`
      + `<button class="btn madd">${esc(I18n.t('git.multiAdd', 'Add agent'))}</button>`
      + '<p class="err" hidden></p>'
      + `<div class="acts"><button class="btn cancel">${esc(I18n.t('common.cancel', 'Cancel'))}</button><button class="btn pri go"></button></div>`);
    const box = /** @type {HTMLElement} */ (d.ov.querySelector('.marows'));
    const go = /** @type {HTMLButtonElement} */ (d.ov.querySelector('.go'));
    const text = /** @type {HTMLTextAreaElement} */ (d.ov.querySelector('.mtext'));
    const err = /** @type {HTMLElement} */ (d.ov.querySelector('.err'));
    const say = (/** @type {string} */ m) => { err.textContent = m; err.hidden = !m; };
    const count = () => {
      const n = box.children.length;
      go.textContent = I18n.t('git.multiGo', 'Start, copies: {n}', { n });
      go.disabled = n < 2 || !text.value.trim();
    };
    let uid = 0;
    /** The row "agent · model · remove". @param {string} id */
    const addRow = (id) => {
      const row = document.createElement('div');
      row.className = 'marow';
      const list = `gitmulti-models-${++uid}`;
      row.innerHTML = `<select class="mag">${agents.map((a) => `<option value="${esc(a.id)}"${a.id === id ? ' selected' : ''}>${esc(a.title)}</option>`).join('')}</select>`
        + `<input class="mmodel" list="${list}"><datalist id="${list}"></datalist>`
        + `<button class="btn mdel" title="${esc(I18n.t('git.multiRemoveRow', 'Remove'))}">×</button>`;
      const sel = /** @type {HTMLSelectElement} */ (row.querySelector('.mag'));
      const model = /** @type {HTMLInputElement} */ (row.querySelector('.mmodel'));
      const look = () => {
        const a = agents.find((x) => x.id === sel.value);
        model.value = '';
        model.disabled = !a.canModel;
        model.placeholder = a.canModel ? I18n.t('git.multiModelPh', 'default model') : I18n.t('git.multiNoModel', 'the model cannot be chosen');
        /** @type {HTMLElement} */ (row.querySelector('datalist')).innerHTML = a.models.map((/** @type {string} */ m) => `<option value="${esc(m)}">`).join('');
      };
      sel.onchange = look;
      look();
      /** @type {HTMLElement} */ (row.querySelector('.mdel')).onclick = () => { row.remove(); count(); };
      box.appendChild(row);
      count();
    };
    addRow(agents[0].id);
    addRow((agents[1] || agents[0]).id);
    text.oninput = count;
    /** @type {HTMLElement} */ (d.ov.querySelector('.madd')).onclick = () => {
      const used = [...box.querySelectorAll('.mag')].map((s) => /** @type {HTMLSelectElement} */ (s).value);
      addRow((agents.find((a) => !used.includes(a.id)) || agents[0]).id);
    };
    /** @type {HTMLElement} */ (d.ov.querySelector('.cancel')).onclick = d.close;
    go.onclick = async () => {
      const rows = [...box.children].map((r) => {
        const id = /** @type {HTMLSelectElement} */ (r.querySelector('.mag')).value;
        return { agent: id, title: agents.find((a) => a.id === id).title, model: /** @type {HTMLInputElement} */ (r.querySelector('.mmodel')).value.trim() };
      });
      const labels = labelsOf(rows);
      go.disabled = true;
      say('');
      /** @type {any[]} */
      const made = [];
      for (let i = 0; i < rows.length; i++) {
        go.textContent = I18n.t('git.multiCopying', 'Making copy {i} of {n}…', { i: i + 1, n: rows.length });
        const c = await host.caps.projects.copy(host.project.id).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
        if (stopped) return;
        if (!c || c.error || !c.project) {
          // The agents are not started yet: the created copies are empty, so we remove them to leave no traces of the failure.
          for (const m of made) await host.caps.projects.removeCopy(m.id, false).catch(() => {});
          say(I18n.t('git.multiCopyFailed', 'The copy was not created: {why}. The copies already made have been removed.', { why: (c && c.error) || '' }));
          count();
          return;
        }
        made.push(c.project);
        await host.caps.projects.update(c.project.id, { name: I18n.t('git.multiCopyName', '{name} — {label}', { name: host.project.name, label: labels[i] }) }).catch(() => {});
      }
      go.textContent = I18n.t('git.multiStarting', 'Starting agents…');
      const r = await call('multiStart', { task: text.value, items: rows.map((x, i) => ({ agent: x.agent, model: x.model, label: labels[i], copyId: made[i].id })) });
      if (stopped) return;
      if (!r || r.error) { say(String((r && r.error) || '')); count(); return; }
      d.close();
      await loadRuns();
      openPage(r.run.id);
    };
    text.focus();
  }

  /** The launch comparison page. @param {string} id */
  function openPage(id) {
    const run = runs.find((r) => r.id === id);
    if (!run) return;
    if (!page) {
      const tab = host.pages.addTab({
        sid: SID, kind: 'gitdiff', title: I18n.t('git.multiTab', 'Compare solutions'), icon: 'layers', color: COLOR,
        focus: () => { if (page) page.pane.focus(); },
        close: () => { if (page) clearInterval(page.timer); page = null; return true; },
      });
      tab.pane.classList.add('gitdiff', 'gitmulti');
      tab.pane.tabIndex = -1;
      page = { pane: tab.pane, run, states: [], files: [], sel: '', diffs: [], say: '', bad: false, rid: 0, timer: setInterval(() => { poll(); }, 3000) };
    }
    page.run = run;
    page.states = run.items.map(() => '');
    page.files = run.items.map(() => null);
    page.diffs = run.items.map(() => null);
    page.sel = '';
    page.say = '';
    host.pages.show(SID);
    paint();
    refresh();
  }

  /** The agent finished work, so there is nothing more to wait for. @param {string} s */
  const finished = (s) => ['done', 'exited', 'error', 'taken', 'removed'].includes(s);

  /** The states and files of everyone again: the "Refresh" button and opening the page. */
  async function refresh() {
    await poll();
    const p = page;
    if (!p) return;
    await Promise.all(p.run.items.map((/** @type {any} */ _, /** @type {number} */ i) => loadFiles(i)));
    if (page === p && !p.sel) {
      const first = p.files.find((f) => f && f.files && f.files.length);
      if (first) p.sel = first.files[0].path;
    }
    paint();
    loadDiffs();
  }

  /** State polling. When an agent has just finished, its files are re-read. */
  async function poll() {
    const p = page;
    if (!p) return;
    const id = p.run.id;
    const r = await call('multiStatus', id);
    if (stopped || page !== p || p.run.id !== id || !r || r.error || !Array.isArray(r.items)) return;
    const was = p.states;
    const now = r.items.map((/** @type {any} */ x) => x.state);
    if (now.join() === was.join()) return;
    p.states = now;
    paint();
    const ended = now.map((/** @type {string} */ s, /** @type {number} */ i) => (finished(s) && was[i] && !finished(was[i]) ? i : -1)).filter((/** @type {number} */ i) => i >= 0);
    if (ended.length) {
      await Promise.all(ended.map((/** @type {number} */ i) => loadFiles(i)));
      if (page === p) {
        if (!p.sel) { const first = p.files.find((f) => f && f.files && f.files.length); if (first) p.sel = first.files[0].path; }
        paint();
        loadDiffs();
      }
    }
  }

  /** @param {number} i */
  async function loadFiles(i) {
    const p = page;
    if (!p) return;
    const id = p.run.id;
    const r = await call('multiFiles', id, i);
    if (page === p && p.run.id === id) p.files[i] = r;
  }

  /** The changes of the selected file for each agent, side by side. */
  async function loadDiffs() {
    const p = page;
    if (!p || !p.sel) return;
    const rid = ++p.rid;
    const file = p.sel;
    const got = await Promise.all(p.run.items.map((/** @type {any} */ _, /** @type {number} */ i) => call('multiDiff', p.run.id, i, file)));
    if (page !== p || rid !== p.rid) return;
    p.diffs = got;
    paintDiffs();
  }

  /** @param {string} s @param {any} it */
  function stateWord(s, it) {
    if (s === 'working') return I18n.t('git.multiWorking', 'working');
    if (s === 'waiting') return I18n.t('git.multiWaiting', 'waiting for an answer');
    if (s === 'done') return I18n.t('git.multiDone', 'finished');
    if (s === 'exited') return I18n.t('git.multiExited', 'finished, tab closed');
    if (s === 'taken') return I18n.t('git.multiTakenWord', 'solution taken into the project');
    if (s === 'removed') return I18n.t('git.multiRemoved', 'copy removed');
    if (s === 'error') return it.error ? I18n.t('git.multiFailed', 'did not start: {why}', { why: it.error }) : I18n.t('git.multiErrorWord', 'error');
    if (s === 'unknown') return I18n.t('git.multiUnknown', 'no connection with the tab');
    return I18n.t('git.multiStarted', 'started');
  }

  /** The whole page except the file changes: they are redrawn separately, so scrolling is not reset without reason. */
  function paint() {
    const p = page;
    if (!p) return;
    const run = p.run;
    const busy = p.states.filter((s) => s && !finished(s)).length;
    const n = run.items.length;
    const line = busy ? I18n.t('git.multiSomeWork', 'Still working: {k} of {n}. You can compare now too: “Refresh” shows what has changed so far.', { k: busy, n })
      : I18n.t('git.multiAllDone', 'All agents have finished. You can compare the solutions.');
    let html = `<div class="mh"><div class="mtop"><b>${esc(I18n.t('git.multiTab', 'Compare solutions'))}</b>`
      + (runs.length > 1 ? `<select class="mruns">${runs.map((r) => `<option value="${esc(r.id)}"${r.id === run.id ? ' selected' : ''}>${esc(new Date(r.time).toLocaleString())}</option>`).join('')}</select>` : '')
      + `<span class="sp"></span><button class="btn mrefresh">${esc(I18n.t('git.multiRefresh', 'Refresh'))}</button>`
      + `<button class="btn mforget">${esc(I18n.t('git.multiForget', 'Remove the run from the list'))}</button></div>`
      + `<p class="mtask">${esc(run.task)}</p><p class="mline">${esc(line)}</p>`
      + (p.say ? `<p class="msay${p.bad ? ' bad' : ''}">${esc(p.say)}</p>` : '') + '</div><div class="mgrid mcols">';
    run.items.forEach((/** @type {any} */ it, /** @type {number} */ i) => {
      const s = p.states[i] || '';
      const f = p.files[i];
      const gone = s === 'removed';
      html += `<div class="mcol" data-i="${i}"><div class="mname">${esc(it.label)}</div><div class="mst${s === 'error' ? ' err' : ''}">${esc(stateWord(s, it))} · ${esc(it.branch)}</div>`;
      if (!f) html += `<div class="mst">${esc(I18n.t('git.multiReading', 'Reading changes…'))}</div>`;
      else if (f.error) html += `<div class="mst err">${esc(I18n.t('git.neProchitano', 'Changes not read: {why}', { why: f.error }))}</div>`;
      else if (!gone) {
        html += `<div class="msum">${esc(I18n.t('git.multiFilesN', 'Files: {n}', { n: f.files.length }))} <span class="p">+${f.add}</span><span class="m">−${f.del}</span></div>`;
        html += `<div class="mfiles">${f.files.map((/** @type {any} */ x) => `<div class="mf${x.path === p.sel ? ' sel' : ''}" data-path="${esc(x.path)}" title="${esc(x.path)}"><span>${esc(x.path)}</span><span>${x.binary ? '' : `<span class="p">+${x.add}</span><span class="m">−${x.del}</span>`}</span></div>`).join('')}</div>`;
      }
      html += '<div class="macts">';
      if (!gone && s !== 'taken') {
        html += `<button class="btn pri mtake"${s === 'working' ? ` disabled title="${esc(I18n.t('git.multiStillWorking', 'The agent is still working. Wait until it finishes or stop it.'))}"` : ''}>${esc(I18n.t('git.multiTake', 'Take this solution'))}</button>`;
      }
      if (!gone) {
        html += `<button class="btn mopen">${esc(I18n.t('git.multiOpen', 'Open copy'))}</button><button class="btn mrm">${esc(I18n.t('git.multiRemove', 'Remove copy'))}</button>`;
      }
      html += '</div></div>';
    });
    html += '</div><div class="mgrid mdiffs"></div>';
    p.pane.innerHTML = html;
    wire();
    paintDiffs();
  }

  /** The change rows of one agent. @param {any} d */
  function diffHtml(d) {
    if (!d) return `<div class="note">${esc(I18n.t('git.multiReading', 'Reading changes…'))}</div>`;
    if (d.error) return `<div class="note">${esc(I18n.t('git.neProchitano', 'Changes not read: {why}', { why: d.error }))}</div>`;
    if (d.taken) return `<div class="note">${esc(I18n.t('git.multiInProject', 'This solution is already in the project; its changes are in the project history.'))}</div>`;
    if (d.none) return `<div class="note">${esc(I18n.t('git.multiNotChanged', 'This agent did not change the file'))}</div>`;
    if (d.binary) return `<div class="note">${esc(I18n.t('git.multiBinary', 'Binary file changed'))}</div>`;
    if (!d.hunks.length) return `<div class="note">${esc(I18n.t('git.netIzmeneniy', 'No changes in this file'))}</div>`;
    let html = '';
    for (const h of d.hunks) {
      html += `<div class="hunk">@@ ${esc(I18n.t('git.stroki', 'lines {a}–{b}', { a: h.newStart, b: h.newStart + Math.max(h.newLines, 1) - 1 }))}</div>`;
      for (const l of h.lines) {
        html += `<div class="ln ${l.t === '+' ? 'a' : l.t === '-' ? 'd' : ''}"><i>${l.old || ''}</i><i>${l.new || ''}</i><s>${l.t === ' ' ? '' : l.t === '-' ? '−' : '+'}</s>${esc(l.text)}</div>`;
      }
    }
    return html;
  }

  function paintDiffs() {
    const p = page;
    if (!p) return;
    const box = /** @type {HTMLElement} */ (p.pane.querySelector('.mdiffs'));
    if (!box) return;
    if (!p.sel) { box.innerHTML = `<div class="mdf"><div class="note">${esc(I18n.t('git.multiPick', 'The file\'s changes for each agent will appear here side by side. Select a file in the list above.'))}</div></div>`; return; }
    // The folder of a removed copy no longer exists: what the agent changed cannot be read, and "did not change the file" would be untrue.
    box.innerHTML = p.run.items.map((/** @type {any} */ _, /** @type {number} */ i) => `<div class="mdf" data-i="${i}">${p.states[i] === 'removed' ? `<div class="note">${esc(I18n.t('git.multiRemoved', 'copy removed'))}</div>` : diffHtml(p.diffs[i])}</div>`).join('');
  }

  /** The page handlers after a redraw. */
  function wire() {
    const p = page;
    if (!p) return;
    /** @type {HTMLElement} */ (p.pane.querySelector('.mrefresh')).onclick = () => { refresh(); };
    /** @type {HTMLElement} */ (p.pane.querySelector('.mforget')).onclick = () => {
      confirm(I18n.t('git.multiForget', 'Remove the run from the list'), I18n.t('git.multiForgetText', 'Only this record is forgotten. The copies and branches stay; you can remove them in the “Projects” window.'), I18n.t('git.multiRemoveYes', 'Remove'), async () => {
        await call('multiForget', p.run.id);
        host.pages.removeTab(SID);
        if (page) clearInterval(page.timer);
        page = null;
        loadRuns();
      });
    };
    const runsSel = /** @type {HTMLSelectElement | null} */ (p.pane.querySelector('.mruns'));
    if (runsSel) runsSel.onchange = () => openPage(runsSel.value);
    for (const f of p.pane.querySelectorAll('.mf')) {
      /** @type {HTMLElement} */ (f).onclick = () => {
        p.sel = /** @type {string} */ (/** @type {HTMLElement} */ (f).dataset.path);
        p.diffs = p.run.items.map(() => null);
        paint();
        loadDiffs();
      };
    }
    for (const col of p.pane.querySelectorAll('.mcol')) {
      const i = Number(/** @type {HTMLElement} */ (col).dataset.i);
      const it = p.run.items[i];
      const take = /** @type {HTMLElement | null} */ (col.querySelector('.mtake'));
      if (take) take.onclick = () => askTake(i);
      const open = /** @type {HTMLElement | null} */ (col.querySelector('.mopen'));
      if (open) open.onclick = () => host.caps.projects.open(it.copyId);
      const rm = /** @type {HTMLElement | null} */ (col.querySelector('.mrm'));
      if (rm) rm.onclick = () => askRemove(i);
    }
  }

  /** "Take the solution": confirmation, merge, and the result in words. @param {number} i */
  function askTake(i) {
    const p = /** @type {NonNullable<typeof page>} */ (page);
    const it = p.run.items[i];
    const n = p.files[i] && p.files[i].files ? p.files[i].files.length : 0;
    confirm(I18n.t('git.multiTakeTitle', 'Take solution: {label}?', { label: it.label }),
      I18n.t('git.multiTakeText', 'The changes of this copy (files: {n}) will move into the project by merging branch {branch}. Anything unsaved in the copy is first saved as a commit in its branch. The other copies will not change.', { n, branch: it.branch }),
      I18n.t('git.multiTakeYes', 'Take'), async () => {
        const r = await call('multiTake', p.run.id, i);
        if (page !== p) return;
        p.bad = true;
        if (r && r.merged !== undefined) {
          p.bad = false;
          p.say = I18n.t('git.multiTaken', 'Solution “{label}” is now in the project: files {n}, commit {commit}. The other copies are untouched; you can remove them with “Remove copy”.', { label: it.label, n: r.merged, commit: String(r.commit).slice(0, 8) });
        } else if (r && r.nothing) p.say = I18n.t('git.multiNothing', 'There are no changes in this copy, nothing to transfer.');
        else if (r && r.conflict) p.say = I18n.t('git.multiConflict', 'The merge failed: the same lines were changed both in the project and in the copy. The project was not changed. Files: {files}', { files: r.conflict.map((/** @type {any} */ c) => c.file).join(', ') });
        else p.say = String((r && r.error) || '');
        await loadRuns();
        const fresh = runs.find((x) => x.id === p.run.id);
        if (fresh && page === p) p.run = fresh;
        refresh();
      });
  }

  /** "Remove the copy" happens only on the person's word. Changes in the copy need a second confirmation with a list. @param {number} i */
  function askRemove(i) {
    const p = /** @type {NonNullable<typeof page>} */ (page);
    const it = p.run.items[i];
    /** @param {boolean} force */
    const go = async (force) => {
      const r = await host.caps.projects.removeCopy(it.copyId, force).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
      if (page !== p) return;
      if (r && r.dirty && !force) {
        confirm(I18n.t('git.multiRemoveTitle', 'Remove copy “{label}”?', { label: it.label }),
          I18n.t('git.multiRemoveDirty', 'The copy has unsaved changes, they will be lost. Files: {n}.', { n: r.dirty.length }),
          I18n.t('git.multiRemoveForce', 'Remove anyway'), () => { go(true); });
        return;
      }
      p.bad = !!(r && r.error);
      p.say = r && r.error ? String(r.error) : I18n.t('git.multiRemovedSay', 'Copy “{label}” removed.', { label: it.label });
      refresh();
    };
    confirm(I18n.t('git.multiRemoveTitle', 'Remove copy “{label}”?', { label: it.label }),
      I18n.t('git.multiRemoveText', 'The agent\'s tabs in the copy will stop and the copy\'s folder will be deleted. Branch {branch} stays if it has not been merged into the project yet.', { branch: it.branch }),
      I18n.t('git.multiRemoveYes', 'Remove'), () => { go(false); });
  }

  buttons();
  loadRuns();
  const offLang = /** @type {any} */ (window).I18n ? /** @type {any} */ (window).I18n.onChange(() => { buttons(); paint(); }) : null;
  return () => {
    stopped = true;
    if (offLang) offLang();
    if (page) { clearInterval(page.timer); page = null; host.pages.removeTab(SID); }
    host.pages.removeButton('addGitMulti');
    host.pages.removeButton('addGitMultiShow');
  };
}

/** `git-branch` of Lucide (docs/design/README.md "Signs"). */
const GIT_SIGN = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>';

/**
 * What the bottom line says of git, and its hint in full sentences. "Not read" is not "no changes" (t2148); with new folders shown
 * as one line there are at least as many files as rows.
 * @param {any} last the answer of `status` @returns {{ text: string, tip: string, unread: string }}  `unread` is why there is no state, or ''
 */
function gitLine(last) {
  const n = last.total;
  const unread = !last.unread ? '' : last.unread === 'git' ? I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: last.why || '' }) : I18n.t('git.neProchMnogo', 'Git state not read: too many changes');
  const state = unread || (!n ? I18n.t('git.bezIzmeneniy', 'no changes')
    : last.folded ? I18n.n('git.changedMin', n, ['at least {n} changed file', 'at least {n} changed files', 'at least {n} changed files'])
      : I18n.n('git.changed', n, ['{n} changed file', '{n} changed files', '{n} changed files']));
  const head = last.branch ? `${last.branch}${last.ahead ? ` ↑${last.ahead}` : ''}${last.behind ? ` ↓${last.behind}` : ''}, ` : '';
  // t1673 (d131): the project folder is inside a foreign repository, and the branch is its own, so that is what we write.
  const outer = last.outer ? I18n.t('git.vnutriRepo', 'folder inside repository {name}', { name: last.outer }) : '';
  const tip = [
    !last.branch ? '' : last.upstream ? I18n.t('git.tipTracks', 'The branch {branch} tracks {upstream}', { branch: last.branch, upstream: last.upstream })
      : I18n.t('git.tipAlone', 'The branch {branch} has no remote branch', { branch: last.branch }),
    last.ahead ? I18n.n('git.tipAhead', last.ahead, ['{n} commit is not pushed yet', '{n} commits are not pushed yet', '{n} commits are not pushed yet']) : '',
    last.behind ? I18n.n('git.tipBehind', last.behind, ['{n} commit is not pulled yet', '{n} commits are not pulled yet', '{n} commits are not pulled yet']) : '',
    state, outer, I18n.t('git.tipPress', 'A press shows or hides the changes'),
  ].filter(Boolean).join('\n');
  return { text: head + state + (outer ? `, ${outer}` : ''), tip, unread };
}

/** @param {any} host */
function gitSetup(host) {
  const api = { status: (/** @type {boolean} */ force) => host.call('status', { force }) };
  const icon = (/** @type {string} */ n, size = 15) => /** @type {any} */ (window).Icons.svg(n, '#8D91A5', size);
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[/** @type {'&'} */ (c)]);
  const style = document.createElement('style');
  style.id = 'plugin-git-style';
  style.textContent = GIT_CSS;
  document.head.appendChild(style);
  // The part of the bottom line (plan 1.5.0 §4.4): the sign, then the words, which are cut last when there is less room.
  const bar = document.createElement('button');
  bar.type = 'button';
  bar.id = 'plugin-git';
  bar.hidden = true;
  bar.innerHTML = GIT_SIGN;
  const words = document.createElement('span');
  bar.append(words);
  /** @param {string} text @param {string} tip */
  const sayBar = (text, tip) => {
    if (words.textContent !== text) words.textContent = text;
    if (bar.dataset.tip === tip) return;
    bar.dataset.tip = tip;
    bar.setAttribute('aria-label', tip);
  };
  host.bottom.insertBefore(bar, host.bottom.firstChild);
  host.bottom.hidden = false;
  const panel = document.createElement('div');
  panel.id = 'plugin-git-panel';
  panel.hidden = true;
  host.right.appendChild(panel);
  let open = false;
  /** @type {any} */
  let last = null;
  /** "+N -M" and previous names by path: the numstat command, only while the panel is open. @type {Map<string, any>} */
  let nums = new Map();
  /** @type {{ short: string, hash: string, time: number, subject: string }[]} */
  let commits = [];
  /** Commits were read at least once: before that we do not write "no commits" (t2148). */
  let cmRead = false;
  /** The collapsed tree folders. */
  const folded = new Set();
  /** The expanded commits and their files. @type {Map<string, any[] | null>} */
  const shown = new Map();
  /** The path of the file whose tab was selected last, used for the tree highlight. */
  let selPath = '';
  /** Restore points (t1170), newest first; empty means history is not enabled and there is no section. @type {any[]} */
  let pts = [];
  /** The selected point and its files: null means they are being read; plan is the files the rollback will change ("Show changes"). */
  let ptSel = 0;
  /** @type {{ files: any[], plan: boolean } | null} */
  let ptFiles = null;
  /** The page section in the new frame (t2146): ch is changes, cm is commits, pt is restore points. It is remembered while the window is open. */
  let sect = 'ch';
  /** Refusals for the page (t2146): status, numstat with log, and points are cleared by a successful answer; note is the last action, cleared by the next one. */
  let bad = '';
  let badMore = '';
  /** The last commit read was refused. */
  let lgBad = false;
  let ptsBad = '';
  let note = '';
  /** The repository was already read in this window: an empty answer after that means "not read", not "no git". */
  let seen = false;
  /** slow and big mean git was stopped by a limit (status.js, t2148). @param {any} e */
  const why = (e) => { const s = String((e && e.message) || e); return s === 'slow' ? I18n.t('git.dolgo', 'the answer is taking too long') : s === 'big' ? I18n.t('git.mnogo', 'the answer is too large') : s; };
  /** An action refusal goes to the page. @param {any} e */
  const oops = (e) => { note = I18n.t('git.neVyshlo', 'It did not work: {why}', { why: why(e) }); draw(); };
  /** A refusal line; again adds a "Refresh" button. @param {string} text @param {boolean} again */
  const errRow = (text, again) => {
    const e = document.createElement('div');
    e.className = 'gerr any'; // any makes it visible in the old themes too (t2148): otherwise a refusal there would look like "empty"
    e.innerHTML = `<span>${esc(text)}</span>${again ? `<button class="btn">${esc(I18n.t('git.multiRefresh', 'Refresh'))}</button>` : ''}`;
    if (again) /** @type {HTMLElement} */ (e.lastChild).onclick = () => { note = ''; load(true); };
    return e;
  };
  /** @param {string} s */
  const goSec = (s) => { sect = s; note = ''; draw(true); };
  /** The color of the "Changes" tab: in the new frame it is the theme's --info if it is #rrggbb. */
  const tabColor = () => {
    const v = gitFrameOn() ? getComputedStyle(document.documentElement).getPropertyValue('--info').trim() : '';
    return /^#[0-9a-f]{6}$/i.test(v) ? v : GIT_COLOR;
  };

  /** "17:15" for today, "19.10 21:07" for earlier. @param {number} ms */
  const hm = (ms) => {
    const d = new Date(ms);
    const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return d.toDateString() === new Date().toDateString() ? t : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${t}`;
  };
  /** A badge: "Claude", "Codex · card t214" (the word "card" is of the window language), "Kermach". @param {any} p */
  const badge = (p) => {
    const who = p.agent || 'Kermach';
    const cls = /codex/i.test(who) ? ' cx' : /kermach/i.test(who) ? ' me' : '';
    return `<span class="bd${cls}">${esc(who)}${p.card ? ` · ${esc(I18n.t('git.karta', 'card {card}', { card: p.card }))}` : ''}</span>`;
  };
  /** @param {number} n */
  const filesWord = (n) => I18n.t('git.faylov', 'files: {n}', { n });
  /** The "Restore points" section in the panel. @param {HTMLElement} out */
  const drawPoints = (out) => {
    // No points means history is not enabled (t1171): a line and an "Enable history" button. For a project with its own git, the branch and commits do not change.
    if (ptsBad) out.appendChild(errRow(I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: ptsBad }), true));
    if (!pts.length) {
      if (!ptsRead) {
        if (!ptsBad) {
          const r = document.createElement('div');
          r.className = 'ghint';
          r.textContent = I18n.t('git.multiReading', 'Reading changes…');
          out.appendChild(r);
        }
        return;
      }
      const sec = document.createElement('div');
      sec.className = 'gsec one';
      sec.innerHTML = `<span>${esc(I18n.t('git.tochki', 'Restore points'))}</span>`;
      out.appendChild(sec);
      const e = document.createElement('div');
      e.className = 'gnone off';
      e.textContent = histErr || I18n.t('git.istoriyaNote', 'History is off. Restore points after agents’ work are stored separately: the branch and commits don’t change.');
      out.appendChild(e);
      const b = document.createElement('div');
      b.className = 'gback off';
      b.innerHTML = `<button class="btn">${icon('clock', 13)}${esc(I18n.t('git.vklyuchitIstoriyu', 'Turn on history'))}</button>`;
      const btn = /** @type {HTMLButtonElement} */ (b.firstChild);
      btn.disabled = histBusy;
      btn.onclick = () => enableHistory();
      out.appendChild(b);
      return;
    }
    const sec = document.createElement('div');
    sec.className = 'gsec';
    sec.innerHTML = `<span>${esc(I18n.t('git.tochki', 'Restore points'))} ${pts.length}</span><span>${esc(I18n.t('git.khranyatsya', 'kept 14 days'))}</span>`;
    out.appendChild(sec);
    pts.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = `gpt${p.n === ptSel ? ' sel' : ''}`;
      row.dataset.n = String(p.n);
      row.title = p.label;
      const num = p.add || p.del ? ` · <span class="p">+${p.add}</span> <span class="m">−${p.del}</span>` : '';
      row.innerHTML = `${i === 0 ? /** @type {any} */ (window).Icons.svg('check', 'currentColor', 15).replace('<svg', '<svg style="color:var(--accent)"') : icon('clock')}`
        + `<div><div class="t">${esc(p.label)}</div><div class="s">${badge(p)} ${esc(filesWord(p.files))}${num}</div></div><div class="ago">${esc(hm(p.time))}</div>`;
      row.onclick = () => togglePoint(p.n);
      out.appendChild(row);
      if (p.n !== ptSel) return;
      if (!ptFiles) { const e = document.createElement('div'); e.className = 'gcf'; e.textContent = '…'; out.appendChild(e); }
      else for (const f of ptFiles.files) {
        const e = document.createElement('div');
        e.className = 'gcf';
        e.title = f.path;
        e.innerHTML = `<span class="st ${f.L}">${f.L}</span><span>${esc(f.path)}</span>`;
        out.appendChild(e);
      }
      const back = document.createElement('div');
      back.className = 'gback';
      back.innerHTML = `<button class="btn">${icon('clock', 13)}${esc(I18n.t('git.vernutKTochke', 'Restore to this point'))}</button>`;
      /** @type {HTMLElement} */ (back.firstChild).onclick = () => askRollback(p);
      out.appendChild(back);
    });
  };
  /** The point list was read at least once: before that we do not show "History is not enabled". */
  let ptsRead = false;
  let histBusy = false;
  /** An enabling refusal (the folder is large), shown instead of the hint. */
  let histErr = '';
  const enableHistory = () => {
    if (histBusy) return;
    histBusy = true; histErr = ''; draw();
    host.call('enableHistory').then((/** @type {any} */ r) => {
      histBusy = false;
      if (r && r.ok) { loadMore(); return; }
      const text = r && r.code === 'big'
        ? (r.error === 'files' ? I18n.t('projects.historyBig', 'The folder is too big for history: more than {n} files. Turn on history in a subfolder with code.', { n: '50 000' })
          : I18n.t('projects.historyBytes', 'The folder is too big for history: more than 2 GB. Turn on history in a subfolder with code.'))
        : String((r && r.error) || '');
      histErr = text;
      host.log(`git: история не включена: ${(r && r.error) || 'нет ответа'}`);
      draw();
    }).catch((/** @type {any} */ e) => { histBusy = false; fail(e); oops(e); });
  };
  /** A click on a point: its files are "what changed in this point" (the point against the previous one). @param {number} n */
  const togglePoint = (n) => {
    note = '';
    if (ptSel === n) { ptSel = 0; ptFiles = null; draw(); return; }
    ptSel = n; ptFiles = null; draw();
    host.call('pointFiles', n).then((/** @type {any} */ r) => {
      if (ptSel !== n) return;
      const fl = r && Array.isArray(r.files) ? r.files : [];
      ptFiles = { plan: false, files: fl.map((/** @type {any} */ f) => ({ path: f.path, L: f.from ? 'R' : 'M' })) };
      if (r && r.error) oops(r.error); else draw();
    }).catch((/** @type {any} */ e) => { fail(e); if (ptSel === n) { ptFiles = { plan: false, files: [] }; oops(e); } });
  };
  /** The "Restore the project to point ...?" window, as in the mockup points-light.png. It is on body, not in the panel, because the panel is redrawn on each poll. @param {any} p */
  async function askRollback(p) {
    note = '';
    const r = await host.call('rollbackPlan', p.n).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
    if (stopped) return;
    if (!r || r.error) { host.log(`git: откат не подготовлен: ${(r && r.error) || 'нет ответа'}`); oops((r && r.error) || I18n.t('git.neProchitan', 'Git state could not be read')); return; }
    const when = hm(p.time);
    const who = p.agent || 'Kermach';
    const item = (/** @type {any} */ f) => (f.how === 'gone' ? I18n.t('git.budetUdalen', '{path} — will be deleted (appeared later)', { path: f.path })
      : f.how === 'restore' ? I18n.t('git.vernetsyaUdalen', '{path} — comes back (deleted later)', { path: f.path })
        : I18n.t('git.vernetsyaKVersii', '{path} — returns to the {when} version', { path: f.path, when }));
    const work = Array.isArray(r.working) ? r.working : [];
    const warn = work.length
      ? I18n.t('git.agentPishet', 'The agent in tab «{tab}» is writing files now — stop it before rolling back.', { tab: work.map((/** @type {any} */ t) => t.title).join('», «') })
      : I18n.t('git.agentyNeRabotayut', 'No agents are working in this project now.');
    const ov = document.createElement('div');
    ov.className = 'gitdlg';
    ov.innerHTML = `<div class="dlg" role="dialog"><h2>${esc(I18n.t('git.vernutProekt', 'Restore the project to the {when} point?', { when }))}</h2>`
      + `<p>${esc(r.files.length ? I18n.t('git.izmenyatsya', '«{label}», {who}. These files will change — what was done after this point:', { label: p.label, who })
        : I18n.t('git.nichegoNeIzmenitsya', '«{label}», {who}. The files already match this point — nothing to change.', { label: p.label, who }))}</p>`
      + (r.files.length ? `<ul>${r.files.map((/** @type {any} */ f) => `<li>${esc(item(f))}</li>`).join('')}</ul>` : '')
      + `<p>${esc(I18n.t('git.pered', 'Before rolling back, Kermach saves a «Before rollback» point — the rollback can be undone.'))}</p>`
      + `<p class="warn">${icon('bell', 14).replace('#8D91A5', 'currentColor')} ${esc(warn)} ${esc(I18n.t('git.vneIstorii', 'Files outside the history (.env, node_modules) are not touched.'))}</p>`
      + `<div class="acts"><button class="btn cancel">${esc(I18n.t('common.cancel', 'Cancel'))}</button>`
      + `<button class="btn show">${esc(I18n.t('git.pokazatIzmeneniya', 'Show changes'))}</button>`
      + `<button class="btn pri yes"${r.files.length ? '' : ' disabled'}>${esc(I18n.t('git.vernut', 'Restore'))}</button></div></div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', key, true); };
    const key = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', key, true);
    ov.onclick = (e) => { if (e.target === ov) close(); };
    /** @type {HTMLElement} */ (ov.querySelector('.cancel')).onclick = close;
    // "Show changes" lists the files the rollback will change, under the point in the panel: letter D means deleted, M means it returns to the point's version.
    /** @type {HTMLElement} */ (ov.querySelector('.show')).onclick = () => {
      close();
      ptSel = p.n;
      ptFiles = { plan: true, files: r.files.map((/** @type {any} */ f) => ({ path: f.path, L: f.how === 'gone' ? 'D' : f.how === 'restore' ? 'A' : 'M' })) };
      sect = 'pt';
      if (!open) { open = true; loadMore(); }
      draw();
    };
    const yes = /** @type {HTMLButtonElement} */ (ov.querySelector('.yes'));
    yes.onclick = () => {
      yes.disabled = true;
      host.call('rollback', p.n).then((/** @type {any} */ res) => {
        close();
        if (res && res.error) { host.log(`git: откат не сделан: ${res.error}`); oops(res.error); return; }
        host.log(`git: откат к точке ${p.n}: файлов записано ${res.written}, удалено ${res.removed.length}`);
        ptSel = 0; ptFiles = null;
        load();
      }).catch((/** @type {any} */ e) => { close(); fail(e); oops(e); });
    };
    document.body.appendChild(ov);
    /** @type {HTMLElement} */ (ov.querySelector('.cancel')).focus();
  }

  /** @param {any} f @param {number} depth */
  const fileRow = (f, depth) => {
    const ns = nums.get(f.path);
    const L = gitLetter(f);
    const row = document.createElement('div');
    row.className = `grow file${f.path === selPath ? ' sel' : ''}`;
    row.dataset.path = f.path;
    row.style.paddingLeft = `${12 + depth * 16}px`;
    row.style.setProperty('--d', String(depth));
    row.title = `${gitWord(f)}: ${f.path}`;
    const bare = f.path.replace(/\/$/, '');
    const name = bare.slice(bare.lastIndexOf('/') + 1) + (bare === f.path ? '' : '/');
    const was = ns && ns.oldPath ? `<span class="was">${esc(I18n.t('git.bylo', 'was: {path}', { path: ns.oldPath }))}</span>` : '';
    const n = !ns ? '' : ns.binary ? esc(I18n.t('git.dvoichnyy', 'binary')) : `<span class="p">+${ns.add}</span> <span class="m">−${ns.del}</span>`;
    row.innerHTML = `<span class="st ${L}">${L}</span><span class="nm">${esc(name)}</span>${was}<span class="n">${n}</span>`;
    // t1673 (d430): "folder/" is a nested repository or an empty new folder: it has no per-file comparison, so we do not open a tab.
    if (bare !== f.path) return row;
    row.onclick = () => openDiff(f.path, ns && ns.oldPath ? ns.oldPath : '');
    return row;
  };
  /** @param {any} d a gitTree folder @param {number} depth @param {HTMLElement} out */
  const drawDir = (d, depth, out) => {
    for (const sub of [...d.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const row = document.createElement('div');
      row.className = 'grow dir';
      row.dataset.dir = sub.path;
      row.style.paddingLeft = `${12 + depth * 16}px`;
      row.style.setProperty('--d', String(depth));
      row.title = sub.path;
      const shut = folded.has(sub.path);
      if (shut) row.dataset.shut = '1';
      row.innerHTML = `${icon(shut ? 'play' : 'down', 13)}${icon('folder', 14)}<span class="nm">${esc(sub.name)}</span><span class="n">${sub.count}</span>`;
      row.onclick = () => { if (folded.has(sub.path)) folded.delete(sub.path); else folded.add(sub.path); draw(); };
      out.appendChild(row);
      if (!shut) drawDir(sub, depth + 1, out);
    }
    for (const f of [...d.files].sort((a, b) => a.path.localeCompare(b.path))) out.appendChild(fileRow(f, depth));
  };

  const showRight = () => { host.right.hidden = !open && ![...host.right.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden); };
  /** There is no repository. The "Git" tab always exists in the new frame, with a phrase on the page (t2146); the old themes have no page, as before. */
  const drawNone = () => {
    bar.hidden = true;
    if (!gitFrameOn()) {
      const was = panel.classList.contains('none');
      panel.classList.remove('none');
      panel.hidden = true;
      if (was) host.right.hidden = ![...host.right.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
      fitWidth();
      return;
    }
    panel.classList.add('none');
    panel.hidden = !open;
    showRight();
    fitWidth();
    if (!open) { panel.replaceChildren(); return; }
    let e;
    if (bad) e = errRow(bad, true);
    else if (last && seen && !last.untrusted) e = errRow(I18n.t('git.neProchitan', 'Git state could not be read'), true);
    else {
      e = document.createElement('div');
      e.className = 'gempty';
      e.textContent = last && last.untrusted ? I18n.t('git.untrusted', 'This folder is not trusted, so Kermach does not start git in it')
        : last ? I18n.t('git.netGit', 'There is no git in this folder') : I18n.t('git.multiReading', 'Reading changes…');
    }
    const b = document.createElement('div');
    b.className = 'gbody';
    b.appendChild(e);
    panel.replaceChildren(b);
  };

  /** @param {boolean} [toTop] the section changed, so the list starts from the top */
  const draw = (toTop = false) => {
    if (!last || !last.repo) { drawNone(); return; }
    panel.classList.remove('none');
    bar.hidden = false;
    const { text, tip, unread } = gitLine(last);
    sayBar(text, tip);
    const n = last.total;
    const plus = last.folded ? '+' : '';
    panel.hidden = !open;
    showRight();
    // A closed panel is empty (t1178): otherwise after a language change the hidden DOM keeps labels in the previous language.
    if (!open) { panel.replaceChildren(); fitWidth(); return; }
    const top = panel.scrollTop;
    const wasBody = panel.querySelector('.gbody');
    const bodyTop = toTop || !wasBody ? 0 : wasBody.scrollTop;
    const out = document.createDocumentFragment();
    const body = document.createElement('div');
    body.className = 'gbody';
    /** A page section. @param {string} p */
    const part = (p) => { const d = document.createElement('div'); d.className = 'gpart'; d.dataset.p = p; body.appendChild(d); return d; };
    panel.dataset.sec = sect;
    const head = document.createElement('div');
    head.className = 'gh';
    head.innerHTML = `${icon('layers')}<span>${esc(I18n.t('git.git', 'Git'))}</span><small>${last.branch ? esc(I18n.t('git.vetkaKratko', 'branch {branch}', { branch: last.branch })) : ''}</small>`;
    out.appendChild(head);
    let add = 0;
    let del = 0;
    for (const v of nums.values()) { add += v.add; del += v.del; }
    const brief = last.branch ? I18n.t('git.vetkaZag', 'Branch {branch}', { branch: last.branch }) : 'Git';
    const gtop = document.createElement('div');
    gtop.className = 'gtop';
    gtop.innerHTML = `<b title="${esc(brief)}">${esc(brief)}</b><span class="n">${nums.size ? `+${add} −${del}` : ''}</span>`;
    out.appendChild(gtop);
    const gtabs = document.createElement('div');
    gtabs.className = 'gtabs';
    const total = String(n).replace(/(?<=[0-9])(?=([0-9]{3})+$)/g, String.fromCharCode(160));
    for (const [id, label] of [['ch', `${I18n.t('git.izmeneniya', 'Changes')}${unread ? '' : ` · ${total}${plus}`}`], ['cm', I18n.t('git.kommity', 'Commits')], ['pt', I18n.t('git.tochki', 'Restore points')]]) {
      const t = document.createElement('span');
      t.dataset.sec = id;
      t.textContent = label;
      t.title = label;
      if (id === sect) t.className = 'on';
      t.onclick = () => goSec(id);
      gtabs.appendChild(t);
    }
    out.appendChild(gtabs);
    out.appendChild(body);
    if (bad || badMore) body.appendChild(errRow(bad || badMore, true));
    if (note) body.appendChild(errRow(note, false));
    const ch = part('ch');
    const sec = document.createElement('div');
    sec.className = 'gsec one';
    sec.innerHTML = `<span>${esc(I18n.t('git.izmeneniya', 'Changes'))}${unread ? '' : ` ${n}${plus}`}</span><span class="n">${nums.size ? `+${add} −${del}` : ''}</span>`;
    ch.appendChild(sec);
    if (unread) {
      ch.appendChild(errRow(unread, true));
    }
    if (last.folded) {
      const e = document.createElement('div');
      e.className = 'gnone gfold';
      e.textContent = I18n.t('git.papkiTselikom', 'Too many new files: new folders are shown as a whole, without the file list.');
      ch.appendChild(e);
    }
    if (!n && !unread) {
      const e = document.createElement('div');
      e.className = 'gnone';
      e.textContent = I18n.t('git.bezIzmeneniy', 'no changes');
      ch.appendChild(e);
    }
    drawDir(gitTree(last.files), 0, ch);
    if (last.total > last.files.length) {
      const more = document.createElement('div');
      more.className = 'gnone';
      more.textContent = I18n.t('git.iEsche', '… and {v1} more', { v1: last.total - last.files.length });
      ch.appendChild(more);
    }
    if (n) {
      const hint = document.createElement('div');
      hint.className = 'ghint';
      hint.textContent = I18n.t('git.shchelchok', 'Click a file to open the “Changes: name” tab');
      ch.appendChild(hint);
    }
    drawPoints(part('pt'));
    const cm = part('cm');
    const cs = document.createElement('div');
    cs.className = 'gsec';
    cs.innerHTML = `<span>${esc(I18n.t('git.posledniyeKommity', 'Recent commits'))}</span>`;
    cm.appendChild(cs);
    if (!commits.length && cmRead && !lgBad) {
      const e = document.createElement('div');
      e.className = 'gnone';
      e.textContent = I18n.t('git.netKommitov', 'no commits');
      cm.appendChild(e);
    }
    for (const c of commits) {
      const row = document.createElement('div');
      row.className = 'gcm';
      row.dataset.hash = c.hash;
      row.title = c.subject;
      row.innerHTML = `<code>${esc(c.short)}</code><span class="s">${esc(c.subject)}</span><span class="w">${esc(gitWhen(c.time))}</span>`;
      row.onclick = () => toggleCommit(c.hash);
      cm.appendChild(row);
      const fl = shown.get(c.hash);
      if (shown.has(c.hash)) {
        row.dataset.open = '1';
        if (!fl) { const e = document.createElement('div'); e.className = 'gcf'; e.textContent = '…'; cm.appendChild(e); }
        else for (const f of fl) {
          const L = f.x === 'R' ? 'R' : f.x === 'A' || f.x === 'C' ? 'A' : f.x === 'D' ? 'D' : 'M';
          const e = document.createElement('div');
          e.className = 'gcf';
          e.title = f.path;
          e.innerHTML = `<span class="st ${L}">${L}</span><span>${esc(f.path)}</span>`;
          cm.appendChild(e);
        }
      }
    }
    panel.textContent = '';
    panel.appendChild(out);
    panel.scrollTop = top;
    body.scrollTop = bodyTop;
    fitWidth();
  };
  // The new frame (t2146, Rostislav's word of 24.11): the width on "Git" is shared with all pages, with no fitting. What follows is for the old themes.
  let fitted = false;
  // The right panel width follows the longest name in the list (t1234, d16): from FIT_MIN to FIT_MAX px.
  // Only when Git is alone in the panel: "Files", "History" and "Roadmap" have their own width, chosen by the person.
  const FIT_MIN = 240;
  const FIT_MAX = 540;
  const fitWidth = () => {
    const RR = /** @type {any} */ (window).RightResize;
    if (!RR || !RR.fit) return;
    if (gitFrameOn()) { if (fitted) { fitted = false; RR.fit(null); } return; }
    fitted = true;
    const alone = open && ![...host.right.children].some((c) => c !== panel && !(/** @type {HTMLElement} */ (c)).hidden);
    if (!alone) { RR.fit(null); return; }
    let need = FIT_MIN;
    for (const row of panel.querySelectorAll('.grow, .gcf, .gh')) {
      const cs = getComputedStyle(row);
      const kids = [...row.children].filter((k) => /** @type {HTMLElement} */ (k).offsetParent !== null || k.scrollWidth);
      const gap = parseFloat(cs.columnGap) || 0;
      let w = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + gap * Math.max(0, kids.length - 1);
      for (const k of kids) w += Math.max(k.scrollWidth, k.getBoundingClientRect().width);
      need = Math.max(need, w);
    }
    // The addition is everything in #right around the content: the theme padding and border, the card border, the scrollbar; the layout itself supplies it.
    const frame = host.right.offsetWidth - panel.clientWidth;
    RR.fit(Math.min(FIT_MAX, Math.ceil(need) + frame + 1));
  };
  // The theme was changed on the fly: the width, the page for a folder without git and the refusals follow the new one.
  const uiWatch = new MutationObserver(() => draw());
  uiWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
  // A neighboring panel (Files, History) was shown or hidden, so Git is no longer alone or is alone again.
  const fitWatch = new MutationObserver(() => fitWidth());
  fitWatch.observe(host.right, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
  /** @param {string} hash */
  const toggleCommit = (hash) => {
    note = '';
    if (shown.has(hash)) { shown.delete(hash); draw(); return; }
    shown.set(hash, null);
    draw();
    host.call('commit', hash).then((/** @type {any} */ r) => { if (r && r.error) throw new Error(r.error); if (shown.has(hash)) { shown.set(hash, Array.isArray(r) ? r : []); draw(); } }).catch((/** @type {any} */ e) => { if (shown.has(hash)) { shown.delete(hash); oops(e); } });
  };
  bar.onclick = () => { open = !open; if (open) { loadMore(); load(); } draw(); };
  let stopped = false;
  let said = '';
  /** The state signature: if it changed, the open "Changes" tabs are re-read. */
  let sig = '';
  const fail = (/** @type {any} */ e) => { const m = String((e && e.message) || e); if (m !== said) { said = m; host.log(`git: не получено: ${m}`); } };
  /** numstat and commits only with the panel open: status is enough for a closed one. */
  const loadMore = () => {
    if (stopped || !last || !last.repo) return;
    Promise.all([host.call('numstat'), host.call('log'), host.call('points').catch((/** @type {any} */ e) => ({ error: why(e) }))]).then(([ns, lg, pp]) => {
      if (stopped) return;
      // The bridge delivers the main part's refusal as an { error } answer.
      const no = (ns && ns.error) || (lg && lg.error);
      badMore = no ? I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: why(no) }) : '';
      ptsBad = pp && pp.error ? String(pp.error) : '';
      pts = pp && Array.isArray(pp.list) ? pp.list : [];
      ptsRead = !!(pp && Array.isArray(pp.list));
      if (ptSel && !pts.some((p) => p.n === ptSel)) { ptSel = 0; ptFiles = null; }
      // A refusal does not erase what was read earlier (t2148).
      if (!(ns && ns.error)) nums = new Map(ns && ns.repo ? ns.files.map((/** @type {any} */ f) => [f.path, f]) : []);
      lgBad = !Array.isArray(lg);
      if (!lgBad) { commits = lg; cmRead = true; }
      draw();
    }).catch((/** @type {any} */ e) => { fail(e); badMore = I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: why(e) }); if (!stopped) draw(); });
  };
  /** When the last status was launched and whether it is running now: launches do not overlap. */
  let loadAt = 0;
  let loading = false;
  /** @param {boolean} [force] "Refresh" */
  const load = (force = false) => {
    if (stopped || !api || loading) return;
    loading = true;
    loadAt = Date.now();
    api.status(force).finally(() => { loading = false; }).then((/** @type {any} */ d) => {
      if (stopped) return;
      last = d && d.error ? null : d;
      bad = d && d.error ? I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: String(d.error) }) : '';
      if (last && last.repo) seen = true;
      const s = last && last.repo ? JSON.stringify([last.branch, last.files, last.unread || '']) : '';
      const changed = s !== sig;
      sig = s;
      if (open) loadMore();
      draw();
      if (changed) for (const v of views.values()) render(v);
    }).catch((/** @type {any} */ e) => { fail(e); bad = I18n.t('git.neOtvetil', 'Git did not answer: {why}', { why: why(e) }); if (!stopped) draw(); });
  };

  // —— the "Changes" tab (section (a))
  /** @typedef {{ sid: string, path: string, oldPath: string, whole: boolean, all: boolean, pane: HTMLElement, rid: number }} View */
  /** Open tabs by file path. @type {Map<string, View>} */
  const views = new Map();
  /** @param {string} p @param {string} oldPath */
  function openDiff(p, oldPath) {
    selPath = p;
    draw();
    const had = views.get(p);
    if (had) { had.oldPath = oldPath; host.pages.show(had.sid); render(had); return had.sid; }
    const sid = `gitdiff:${p}`;
    const name = p.slice(p.lastIndexOf('/') + 1);
    const tab = host.pages.addTab({
      sid, kind: 'gitdiff', title: I18n.t('git.izmeneniyaTab', 'Changes: {name}', { name }), icon: 'layers', color: tabColor(),
      focus: () => v.pane.focus(),
      close: () => { views.delete(p); return true; },
    });
    /** @type {View} */
    const v = { sid, path: p, oldPath, whole: false, all: false, pane: tab.pane, rid: 0 };
    v.pane.classList.add('gitdiff');
    v.pane.tabIndex = -1;
    views.set(p, v);
    host.pages.show(sid);
    render(v);
    return sid;
  }
  /** Re-read the file changes and draw the tab. @param {View} v */
  async function render(v) {
    const rid = ++v.rid;
    const d = await host.call('diff', v.path, { oldPath: v.oldPath, whole: v.whole, all: v.all }).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
    if (stopped || rid !== v.rid || !views.has(v.path)) return;
    paint(v, d);
  }
  /** @param {View} v @param {any} d the diffFile answer */
  function paint(v, d) {
    const dir = v.path.includes('/') ? v.path.slice(0, v.path.lastIndexOf('/') + 1) : '';
    const name = v.path.slice(dir.length);
    const ok = d && d.repo && !d.error;
    const stat = ok && !d.binary ? `<span class="p">+${d.add}</span><span class="m">−${d.del}</span>` : '';
    let html = `<div class="dh">${icon('file')}<b>${esc(name)}</b><span class="path" title="${esc(v.path)}">${esc(dir)}</span>${stat}<span class="sp"></span>`
      + `<div class="seg"><button data-w="0" class="${v.whole ? '' : 'on'}">${esc(I18n.t('git.tolkoIzmeneniya', 'Changes only'))}</button>`
      + `<button data-w="1" class="${v.whole ? 'on' : ''}">${esc(I18n.t('git.vesFayl', 'Whole file'))}</button></div>`
      + `<button class="btn open">${icon('file', 13)}${esc(I18n.t('git.otkrytFayl', 'Open file'))}</button></div><div class="body">`;
    if (!ok) html += `<div class="note">${esc(I18n.t('git.neProchitano', 'Changes not read: {why}', { why: d && d.error ? why(d.error) : I18n.t('git.neRepo', 'the folder is not under git') }))}</div>`;
    else if (d.binary) {
      const was = d.oldSize >= 0 ? gitSize(d.oldSize) : I18n.t('git.netFayla', 'none');
      const now = d.newSize >= 0 ? gitSize(d.newSize) : I18n.t('git.udalenFayl', 'deleted');
      html += `<div class="note bin">${icon('image')}<span>${esc(I18n.t('git.dvoichnyyFayl', 'Binary file: was {was}, now {now}', { was, now }))}</span></div>`;
    } else {
      if (d.renamed || d.oldPath) html += `<div class="note">${esc(I18n.t('git.bylo', 'was: {path}', { path: d.renameFrom || d.oldPath }))}</div>`;
      if (d.big && d.truncated) {
        html += `<div class="note big"><span>${esc(I18n.t('git.bolshoy', 'The file is large — showing the first {n} changed lines', { n: 2000 }))}</span>`
          + `<span class="sp"></span><button class="btn all">${esc(I18n.t('git.pokazatVse', 'Show all'))}</button></div>`;
      }
      if (!d.hunks.length) html += `<div class="note">${esc(I18n.t('git.netIzmeneniy', 'No changes in this file'))}</div>`;
      let prevEnd = 0;
      for (const h of d.hunks) {
        const skip = h.oldStart - 1 - prevEnd;
        if (prevEnd > 0 && skip > 0 && !v.whole) html += `<div class="gap">${esc(I18n.t('git.bezIzmeneniyStrok', '… unchanged lines: {n} — show', { n: skip }))}</div>`;
        const to = h.newStart + Math.max(h.newLines, 1) - 1;
        html += `<div class="hunk">@@ ${esc(I18n.t('git.stroki', 'lines {a}–{b}', { a: h.newStart, b: to }))}${h.head ? ` · ${esc(h.head)}` : ''}</div>`;
        for (const l of h.lines) {
          const k = l.t === '+' ? 'a' : l.t === '-' ? 'd' : '';
          html += `<div class="ln ${k}"><i>${l.old || ''}</i><i>${l.new || ''}</i><s>${l.t === ' ' ? '' : l.t === '-' ? '−' : '+'}</s>${esc(l.text)}</div>`;
        }
        prevEnd = h.oldStart + h.oldLines - 1;
      }
    }
    html += '</div>';
    v.pane.innerHTML = html;
    for (const b of v.pane.querySelectorAll('.seg button')) {
      /** @type {HTMLElement} */ (b).onclick = () => { v.whole = /** @type {HTMLElement} */ (b).dataset.w === '1'; render(v); };
    }
    for (const g of v.pane.querySelectorAll('.gap')) /** @type {HTMLElement} */ (g).onclick = () => { v.whole = true; render(v); };
    const all = v.pane.querySelector('.btn.all');
    if (all) /** @type {HTMLElement} */ (all).onclick = () => { v.all = true; render(v); };
    /** @type {HTMLElement} */ (v.pane.querySelector('.btn.open')).onclick = () => {
      const full = host.project.path.replace(/[\\/]+$/, '') + (host.project.path.includes('/') && !host.project.path.includes('\\') ? '/' : '\\') + v.path.replace(/\//g, host.project.path.includes('\\') ? '\\' : '/');
      host.caps.links.open(full, 'git').then((/** @type {any} */ r) => { if (r && r.error) host.log(`git: файл не открылся: ${r.error}`); }).catch(fail);
    };
  }

  load();
  // Of a folder that is not trusted git is not asked, so the look is cheap: after the answer of the person the row comes at once.
  const timer = setInterval(() => { if (Date.now() - loadAt >= (last && last.unread ? GIT_UNREAD_MS : last && last.untrusted ? GIT_TICK_MS : open ? GIT_OPEN_MS : GIT_IDLE_MS)) load(); }, GIT_TICK_MS);
  // When we return to the window, the counter is fresh at once, not after 30 s.
  const onFocus = () => { if (Date.now() - loadAt >= (last && last.unread ? GIT_UNREAD_MS : GIT_TICK_MS)) load(); };
  window.addEventListener('focus', onFocus);
  // When the language changes (t184), the row, the panel and the tabs are redrawn at once, not on the next poll.
  const offLang = /** @type {any} */ (window).I18n ? /** @type {any} */ (window).I18n.onChange(() => { draw(); for (const v of views.values()) render(v); }) : null;
  const offMulti = gitMultiSetup(host, icon, esc);
  return () => {
    offMulti();
    stopped = true; clearInterval(timer); window.removeEventListener('focus', onFocus); if (offLang) offLang();
    for (const v of [...views.values()]) host.pages.removeTab(v.sid);
    views.clear();
    for (const d of document.querySelectorAll('.gitdlg')) d.remove();
    fitWatch.disconnect(); uiWatch.disconnect(); panel.remove(); { const RR = /** @type {any} */ (window).RightResize; if (RR && RR.fit) RR.fit(null); } bar.remove(); style.remove();
  };
}

if (typeof module === 'object' && module.exports) module.exports = { gitWord, gitLetter, gitTree, gitLine };
if (typeof kermachPlugin === 'function') kermachPlugin(gitSetup);
