// @ts-check
// The "Files" plugin (t327), the window part: a "Files" row at the bottom of the left panel (host.side), and a click shows the project folder tree in the right panel.
// Folders expand on click and their contents are read on expansion; refresh happens on a button and when the window gets focus again.
// A click on .md, .markdown, .txt opens a Markdown editor tab (window.KermachMarkdownOpen); if it is off, a small dialog offers a choice (KermachMarkdownOff, t348):
// turn the editor on or open with the default program. If refused or the program is chosen, the default program opens it.
// The main part (main.js nearby) opens other files: it does not run programs and scripts but shows them in Explorer.
// A right click on a folder gives "Open in terminal" (a new tab of this window, with this working folder) and "Show in Explorer".
// Search is by name as you type, and the "search in text" checkbox searches lines inside files; both are in the main part, and a new request cancels the previous one.
// Next to Git: both panels are in one column with "Files" on top; the Git list under them is at most 40% high (the style below), and each opens with its own button.
// Under the new frame (data-ui kermach and termius, t2144) the look follows the mockup: no headers or icons, "..." to the right of the field, a row of 28. The markup is one for all
// themes, and the new look is only the FRAME style below; both themes left since D-090 have it.
// The row is in the left panel, not the bottom one: the bottom row of Git and "Limits" hides when both are off.
const FILES_DOC = /\.(?:md|markdown|txt)$/i;
/** The pause after typing before a search: almost none for a name search, longer for a text search so files are not read on every letter. */
const FILES_WAIT_NAME_MS = 80;
const FILES_WAIT_TEXT_MS = 300;
const FILES_NOTE_MS = 8000;

/** @param {any} host */
function filesSetup(host) {
  const w = /** @type {any} */ (window);
  const D = w.Dialogs;
  const POSIX = host.project.path.startsWith('/');
  const SEP = POSIX ? '/' : '\\';
  const I_MORE = '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>';
  const ICON = (/** @type {string} */ d, size = 14) => `<svg class="fi" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const I_FOLDER = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>';
  const I_FILE = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>';
  const I_REFRESH = '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>';
  const I_CLOSE = '<path d="M6 6l12 12M18 6L6 18"/>';
  const chevron = (/** @type {boolean} */ open) => `<svg class="fi" width="10" height="10" viewBox="0 0 10 10" style="flex-shrink:0;transform:rotate(${open ? 90 : 0}deg)"><path d="M3 1.5L6.5 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const base = (/** @type {string} */ rel) => rel.slice(rel.lastIndexOf(SEP) + 1);
  const dirOf = (/** @type {string} */ rel) => (rel.includes(SEP) ? rel.slice(0, rel.lastIndexOf(SEP)) : '');
  const fullOf = (/** @type {string} */ rel) => (rel ? host.project.path.replace(/[\\/]+$/, '') + SEP + rel : host.project.path);

  const FRAME = 'html:is([data-ui="kermach"], [data-ui="termius"]) #plugin-files-panel';
  const frameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');
  const style = document.createElement('style');
  style.id = 'plugin-files-style';
  style.textContent = `
    #plugin-files-panel { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; font-size: 12.5px; color: var(--text); }
    #plugin-files-panel[hidden] { display: none; }
    #plugin-files-panel .fh { height: 36px; flex-shrink: 0; display: flex; align-items: center; gap: 4px; padding: 0 6px 0 14px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    #plugin-files-panel .fh .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    #plugin-files-panel .fbtn { width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; border-radius: var(--corner, 4px); color: var(--muted); cursor: default; }
    #plugin-files-panel .fbtn:hover { background: var(--hover); color: var(--text); }
    #plugin-files-panel .fs { flex-shrink: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px 10px 6px; }
    #plugin-files-panel .fs input[type=text] { height: 28px; padding: 0 8px; background: var(--hover); border: 1px solid rgba(var(--muted-rgb),.18); border-radius: var(--corner, 4px); color: var(--text); font: inherit; outline: none; }
    #plugin-files-panel .fs input[type=text]:focus { border-color: rgba(var(--accent-rgb),.6); }
    #plugin-files-panel .fs label { display: flex; align-items: center; gap: 6px; color: var(--muted); font-size: 12px; width: max-content; }
    #plugin-files-panel .ftree, #plugin-files-panel .fres { flex: 1; min-height: 0; overflow: auto; padding: 2px 0 8px; }
    #plugin-files-panel .frow { min-height: 24px; display: flex; align-items: center; gap: 6px; padding-right: 10px; white-space: nowrap; cursor: default; }
    #plugin-files-panel .frow:hover { background: var(--hover); }
    #plugin-files-panel .frow svg { flex-shrink: 0; color: var(--muted); }
    #plugin-files-panel .frow .n { overflow: hidden; text-overflow: ellipsis; }
    #plugin-files-panel .frow .sub { overflow: hidden; text-overflow: ellipsis; color: var(--muted); font-size: 11.5px; }
    #plugin-files-panel .frow.hit { flex-wrap: wrap; row-gap: 0; padding-top: 3px; padding-bottom: 3px; }
    #plugin-files-panel .frow.hit .line mark { background: rgba(var(--accent-rgb),.3); color: var(--text); border-radius: var(--corner, 2px); }
    #plugin-files-panel .frow.hit .line {flex-basis: 100%; padding-left: 20px; overflow: hidden; text-overflow: ellipsis; color: var(--muted); font-size: 11.5px; }
    #plugin-files-panel .fstat, #plugin-files-panel .fnote { flex-shrink: 0; padding: 4px 14px; color: var(--muted); font-size: 11.5px; white-space: normal; }
    #plugin-files-panel .fnote { border-top: 1px solid var(--line, rgba(141,145,165,.14)); }
    #right > #plugin-files-panel:not([hidden]) ~ #plugin-git-panel:not([hidden]) { max-height: 40%; flex-shrink: 0; border-top: 1px solid var(--line, rgba(141,145,165,.14)); }
    /* Обёртка поля для старых оформлений не существует: поле остаётся прямым участником колонки .fs. */
    #plugin-files-panel .fq { display: contents; }
    #plugin-files-panel .fmore, #plugin-files-panel .fact, #plugin-files-panel .fempty { display: none; }
    /* Новый каркас (макет w23, t2144). Шрифты 12 и 11 — от --fs-btn, как у полосы вкладок панели. */
    ${FRAME} { font-size: calc(var(--fs-btn, 12.5px) - .5px); }
    ${FRAME} .fh, ${FRAME} .frow svg.fi { display: none; }
    ${FRAME} .fs { gap: 6px; padding: 10px 10px 0; }
    ${FRAME} .fq { display: flex; gap: 4px; }
    ${FRAME} .fs input[type=text] { flex: 1; min-width: 0; height: 30px; box-sizing: border-box; padding: 0 10px; border: 0; border-radius: 0; background: var(--selected); }
    ${FRAME} .fs input[type=text]::placeholder { color: var(--muted); opacity: 1; }
    ${FRAME} .fs input[type=text]:focus { box-shadow: inset 0 0 0 1px var(--accent); }
    ${FRAME} .fmore { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex-shrink: 0; color: var(--muted); font-size: 15px; cursor: default; }
    ${FRAME} .fmore:hover, ${FRAME} .fmore.open { background: var(--selected); color: var(--text); }
    ${FRAME} .fs label { gap: 4px; color: var(--text); font-size: calc(var(--fs-btn, 12.5px) - 1.5px); }
    ${FRAME} .fs input[type=checkbox] { appearance: none; width: 13px; height: 13px; margin: 0; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border: 1px solid var(--muted); background: none; }
    ${FRAME} .fs input[type=checkbox]:checked { border-color: var(--accent); background: var(--accent); }
    ${FRAME} .fs input[type=checkbox]:checked::before { content: ''; width: 3px; height: 6px; margin-top: -2px; border: solid var(--on-accent, #fff); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
    ${FRAME} .fs input[type=checkbox]:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    ${FRAME} .ftree, ${FRAME} .fres { padding: 4px 10px 8px; }
    ${FRAME} .frow { min-height: 28px; gap: 4px; padding-right: 4px; }
    ${FRAME} .frow:hover, ${FRAME} .frow.ctx { background: var(--selected); }
    ${FRAME} .ftree .frow { padding-left: calc(4px + var(--d) * 14px + 12px) !important; }
    ${FRAME} .ftree .frow[data-dir="1"] { padding-left: calc(4px + var(--d) * 14px) !important; }
    ${FRAME} .ftree .frow[data-dir="1"]::before { content: ''; width: 8px; height: 8px; background: currentColor; mask: var(--sign-r) center / contain no-repeat; flex-shrink: 0; }
    ${FRAME} .ftree .frow[data-open="1"]::before { mask-image: var(--sign-d); }
    @media (forced-colors: active) { ${FRAME} .ftree .frow[data-dir="1"]::before { forced-color-adjust: none; background: CanvasText; } }
    ${FRAME} .ftree .frow[data-open="1"] .n { font-weight: 700; }
    ${FRAME} .ftree .fstat { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-height: 28px; padding: 2px 4px 2px calc(4px + var(--d) * 14px + 12px) !important; overflow-wrap: anywhere; box-sizing: border-box; }
    ${FRAME} .fres .frow { padding-left: 4px !important; }
    ${FRAME} .frow.hit .line { padding-left: 0; }
    ${FRAME} .frow .sub, ${FRAME} .frow.hit .line, ${FRAME} .fstat, ${FRAME} .fnote { font-size: calc(var(--fs-btn, 12.5px) - 1.5px); }
    ${FRAME} > .fstat.dup { display: none; }
    ${FRAME} .fempty { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 6px 4px; color: var(--muted); overflow-wrap: anywhere; }
    ${FRAME} .fact { display: inline-flex; align-items: center; max-width: 100%; min-height: 26px; box-sizing: border-box; padding: 0 10px; border: 1px solid var(--line-strong, var(--line)); border-radius: 0; background: none; color: var(--text); font: inherit; white-space: normal; cursor: default; }
    ${FRAME} .fact:hover { background: var(--selected); }
  `;
  document.head.appendChild(style);

  // The row in the left panel is the panel button.
  const row = document.createElement('div');
  row.id = 'plugin-files';
  row.style.cssText = 'margin:6px 6px 0;height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--muted);font-size:12px;'
    + 'border-top:1px solid rgba(var(--muted-rgb),.14);cursor:default;flex-shrink:0';
  row.innerHTML = `${ICON(I_FOLDER)}<span></span>`;
  // The place by folder alphabet, as at load (t1845, t1895): before the first plugin row whose folder comes later; when turned on again, it returns to the same place, not to the end.
  const next = [...host.side.children].find((e) => e.id.startsWith('plugin-') && e.id > row.id);
  host.side.insertBefore(row, next || null);
  host.side.hidden = false;

  const panel = document.createElement('div');
  panel.id = 'plugin-files-panel';
  panel.hidden = true;
  panel.innerHTML = `<div class="fh"><div class="t"></div><div class="fbtn" data-act="refresh">${ICON(I_REFRESH)}</div><div class="fbtn" data-act="close">${ICON(I_CLOSE)}</div></div>
    <div class="fs"><div class="fq"><input type="text" spellcheck="false"><div class="fmore" role="button">${ICON(I_MORE, 16)}</div></div><label><input type="checkbox"><span></span></label></div>
    <div class="ftree"></div><div class="fres" hidden></div><div class="fstat" hidden></div><div class="fnote" hidden></div>`;
  // At the top of the column: the Git list (if open) goes under "Files".
  host.right.insertBefore(panel, host.right.firstChild);
  const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (panel.querySelector(s));
  const input = /** @type {HTMLInputElement} */ ($('.fs input[type=text]'));
  const inText = /** @type {HTMLInputElement} */ ($('.fs input[type=checkbox]'));
  const treeEl = $('.ftree');
  const resEl = $('.fres');
  const statEl = $('.fstat');
  const noteEl = $('.fnote');
  const moreEl = $('.fmore');

  let open = false;
  let stopped = false;
  /** Expanded folders (a path relative to the project folder, '' is the folder itself). */
  const opened = new Set(['']);
  /** The folder contents already read: a path maps to { items, more } or { error }. @type {Map<string, any>} */
  const kids = new Map();
  /** The row whose menu is open: where, the path and its position among rows; it is highlighted again after a redraw. @type {{ box: HTMLElement, rel: string, i: number } | null} */
  let ctx = null;
  /** The tree markup drawn last. */
  let drawn = '';
  /** The last search answer and the request number: a stale answer is not drawn. @type {any} */
  let found = null;
  let sgen = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let stimer = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let ntimer = null;

  const api = (/** @type {string} */ cmd, /** @type {any[]} */ ...a) => host.call(cmd, ...a).catch((/** @type {any} */ e) => ({ error: 'call', why: String((e && e.message) || e) }));
  const revealWord = () => (POSIX ? I18n.t('files.revealMac', 'Show in Finder') : I18n.t('files.reveal', 'Show in Explorer'));

  /** A refusal answer from the main part becomes a readable line. @param {any} r */
  const errText = (r) => {
    const p = r.path || '';
    if (r.error === 'outside') return I18n.t('files.outside', 'Outside the project folder: {path}', { path: p });
    if (r.error === 'noFile') return I18n.t('files.noFile', 'No such file or folder: {path}', { path: p });
    if (r.error === 'failed') return I18n.t('files.failed', 'Could not open: {path} — {why}', { path: p, why: r.why || '' });
    // A retry will not help while the previous read has not returned (t1195, d190): say so, instead of "try again".
    if (r.error === 'searchFailed' && r.why === 'stuck') return I18n.t('files.searchStuck', 'Folder not responding — search not started until it answers');
    if (r.error === 'searchFailed' && r.why === 'time') return I18n.t('files.searchLate', 'Search stopped: reading a file did not return');
    if (r.error === 'searchFailed') return I18n.t('files.searchFailed', 'Search failed — please try again');
    if (r.error === 'noProject') return I18n.t('files.noProject', 'This window has no project folder');
    if (r.error === 'noRoot') return I18n.t('files.noRoot', 'Project folder not found: {path}', { path: p });
    return I18n.t('files.err', 'Failed: {why}', { why: r.why || r.error });
  };
  /** A message at the bottom of the panel for a few seconds. @param {string} text */
  const note = (text) => {
    noteEl.textContent = text;
    noteEl.hidden = false;
    if (ntimer) clearTimeout(ntimer);
    ntimer = setTimeout(() => { noteEl.hidden = true; }, FILES_NOTE_MS);
  };

  const labels = () => {
    /** @type {HTMLElement} */ (row.lastElementChild).textContent = I18n.t('files.name', 'Files');
    row.title = I18n.t('files.sideTitle', 'Project files: folder tree and search');
    $('.fh .t').textContent = host.project.name || base(host.project.path);
    $('.fh .t').title = host.project.path;
    $('[data-act="refresh"]').title = I18n.t('files.refresh', 'Refresh');
    $('[data-act="close"]').title = I18n.t('files.close', 'Close panel');
    input.placeholder = frameOn() ? I18n.t('files.searchShort', 'File name…') : I18n.t('files.searchPh', 'Search by file name');
    moreEl.title = I18n.t('page.more', 'More');
    /** @type {HTMLElement} */ ($('.fs label span')).textContent = I18n.t('files.inText', 'search in text');
  };
  // The class on is for the interface themes (renderer\ui-*.css, t506): themes use it to draw an open panel their own way.
  const paintRow = () => { row.classList.toggle('on', open); row.style.background = open ? 'var(--hover)' : ''; row.style.color = open ? 'var(--text)' : 'var(--muted)'; };
  row.onmouseenter = () => { row.style.background = 'var(--hover)'; row.style.color = 'var(--text)'; };
  row.onmouseleave = paintRow;

  /** A "what to do" button next to the "empty" or "error" phrase; visible only under the new frame. @param {string} act @param {string} text @param {string} [rel] */
  const factBtn = (act, text, rel = '') => `<button type="button" class="fact" data-fact="${act}" data-rel="${esc(rel)}">${esc(text)}</button>`;
  /** What to do about an error: "Refresh"; for a folder outside the project, a hung folder and a hung search (d190) a retry will not help, so only the phrase. @param {any} r */
  const errBtn = (r, rel = '') => (r.error === 'outside' || r.error === 'noProject' || r.error === 'stuck' || r.why === 'stuck' ? '' : factBtn('refresh', I18n.t('files.refresh', 'Refresh'), rel));
  const paintCtx = () => {
    for (const el of panel.querySelectorAll('.frow.ctx')) el.classList.remove('ctx');
    if (!ctx) return;
    const c = ctx;
    const rows = /** @type {HTMLElement[]} */ ([...c.box.querySelectorAll('.frow')]);
    const el = rows[c.i] && rows[c.i].dataset.rel === c.rel ? rows[c.i] : rows.find((x) => x.dataset.rel === c.rel);
    if (el) el.classList.add('ctx');
  };

  // —— tree
  /** Read a folder and redraw. @param {string} rel */
  const load = async (rel) => {
    const r = await api('list', rel);
    if (stopped) return;
    // Folders are not read while a hung read has not returned (t490): the contents already read stay, instead of turning into an error on every "Refresh".
    const was = kids.get(rel);
    if (r && r.error === 'stuck' && was && !was.error) return;
    kids.set(rel, r);
    drawTree();
  };
  const drawTree = () => {
    /** @type {string[]} */
    const html = [];
    /** @param {string} rel @param {number} depth */
    const add = (rel, depth) => {
      const k = kids.get(rel);
      const pad = 10 + depth * 14;
      const at = `style="--d:${depth};padding-left:${pad + 16}px"`;
      if (!k) { html.push(`<div class="fstat" ${at}>${esc(I18n.t('files.loading', 'Reading…'))}</div>`); return; }
      if (k.error) { html.push(`<div class="fstat" ${at}>${esc(errText(k))}${errBtn(k, rel)}</div>`); return; }
      if (!k.items.length) html.push(`<div class="fstat" ${at}>${esc(I18n.t('files.empty', 'Folder is empty'))}${factBtn('reveal', revealWord(), rel)}</div>`);
      for (const it of k.items) {
        const r = rel ? rel + SEP + it.name : it.name;
        const on = it.dir && opened.has(r);
        html.push(`<div draggable="true" class="frow" data-rel="${esc(r)}" data-dir="${it.dir ? 1 : 0}"${on ? ' data-open="1"' : ''} style="--d:${depth};padding-left:${it.dir ? pad : pad + 16}px">${it.dir ? chevron(on) : ''}${ICON(it.dir ? I_FOLDER : I_FILE)}<span class="n">${esc(it.name)}</span></div>`);
        if (on) add(r, depth + 1);
      }
      if (k.more) html.push(`<div class="fstat" ${at}>${esc(I18n.t('files.more', '… and {n} more', { n: k.more }))}</div>`);
    };
    add('', 0);
    // If it is the same as what is drawn (a refresh on window focus and by the button), the rows are not recreated, so hover and text selection are not lost.
    const next = html.join('');
    if (next === drawn) return;
    drawn = next;
    const top = treeEl.scrollTop;
    treeEl.innerHTML = next;
    treeEl.scrollTop = top;
    paintCtx();
  };
  /**
   * Re-read all expanded folders: the "Refresh" button and the window regaining focus. Regaining focus (focus) does not restart the text search (t1195, d146):
   * it reads the disk for seconds, and the window gets focus on every switch; the result updates with the "Refresh" button or a new letter.
   * @param {boolean} [focus]
   */
  const refresh = (focus = false) => {
    if (!open) return;
    api('refresh');
    for (const rel of [...opened]) load(rel);
    if (input.value.trim() && !(focus && inText.checked)) runSearch(0);
  };

  // —— actions
  /** @param {string} rel */
  const openFile = async (rel) => {
    const toDoc = typeof w.KermachMarkdownOpen === 'function' ? w.KermachMarkdownOpen : w.KermachMarkdownOff;
    if (FILES_DOC.test(rel) && typeof toDoc === 'function') {
      const r = await Promise.resolve(toDoc(fullOf(rel))).catch(() => null);
      if (r && r.ok) return;
    }
    const r = await api('open', rel);
    if (r && r.error) note(errText(r));
    else if (r && r.program) note(POSIX ? I18n.t('files.programMac', 'Programs and scripts are not run — the file is shown in Finder: {name}', { name: base(rel) })
      : I18n.t('files.program', 'Programs and scripts are not run — the file is shown in Explorer: {name}', { name: base(rel) }));
  };
  /** @param {string} rel */
  const reveal = async (rel) => { const r = await api('reveal', rel); if (r && r.error) note(errText(r)); };
  /** A new terminal tab in this window with the working folder rel. Nothing is added to "Projects". @param {string} rel */
  const terminalIn = async (rel) => {
    const r = await host.openTab({ kind: 'shell', cwd: rel, title: rel ? base(rel) : undefined });
    if (r && r.error) note(I18n.t('files.err', 'Failed: {why}', { why: r.error }));
  };
  /** Expand a folder and all above it, and show it in the tree. @param {string} rel */
  const reach = async (rel) => {
    const chain = [];
    for (let d = rel; d; d = dirOf(d)) chain.unshift(d);
    for (const d of chain) { opened.add(d); if (!kids.has(d)) await load(d); }
    drawTree();
    const el = treeEl.querySelector(`.frow[data-rel="${CSS.escape(rel)}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  };

  /** A click on a tree row or a hit. @param {HTMLElement} el */
  const activate = (el) => {
    const rel = el.dataset.rel || '';
    if (el.dataset.dir !== '1') { openFile(rel); return; }
    if (el.closest('.fres')) { input.value = ''; showSearch(false); reach(rel); return; }
    if (opened.has(rel)) { opened.delete(rel); drawTree(); return; }
    opened.add(rel);
    if (kids.has(rel)) drawTree(); else { drawTree(); load(rel); }
  };
  /** The right-click menu: for a folder, terminal and Explorer; for a file, open and Explorer. @param {string} rel @param {boolean} dir @param {MouseEvent} ev @param {HTMLElement | null} [el] the row that was clicked */
  const menu = async (rel, dir, ev, el) => {
    if (!D || typeof D.menu !== 'function') return;
    const items = dir ? [{ id: 'term', label: I18n.t('files.openTerm', 'Open in terminal'), icon: 'terminal' }, { id: 'reveal', label: revealWord(), icon: 'folder' }]
      : [{ id: 'open', label: I18n.t('files.open', 'Open'), icon: 'file' }, { id: 'reveal', label: revealWord(), icon: 'folder' }];
    const box = el && /** @type {HTMLElement | null} */ (el.closest('.ftree, .fres'));
    const mine = el && box ? { box, rel, i: [...box.querySelectorAll('.frow')].indexOf(el) } : null;
    const done = D.menu(ev.clientX, ev.clientY, items);
    ctx = mine;
    paintCtx();
    const pick = await done;
    if (ctx === mine) { ctx = null; paintCtx(); }
    if (pick === 'term') terminalIn(rel);
    else if (pick === 'reveal') reveal(rel);
    else if (pick === 'open') openFile(rel);
  };
  // A row can be dragged onto the terminal (t1147): the full path is inserted into the input line, like a file from Explorer (renderer\terminal.js, DRAG_PATHS).
  for (const box of [treeEl, resEl]) {
    box.addEventListener('dragstart', (ev) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.frow'));
      if (!el || !ev.dataTransfer) return;
      const full = fullOf(el.dataset.rel || '');
      ev.dataTransfer.setData('application/x-kermach-paths', JSON.stringify([full]));
      ev.dataTransfer.setData('text/plain', full);
      ev.dataTransfer.effectAllowed = 'copy';
    });
    // A truncated name appears whole in the tooltip (the new frame only).
    box.addEventListener('mouseover', (ev) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.frow'));
      if (!el) return;
      const cut = frameOn() && [...el.querySelectorAll('span')].some((x) => x.scrollWidth > x.clientWidth && x.clientWidth > 0);
      const line = el.querySelector('.line');
      if (cut) el.title = fullOf(el.dataset.rel || '') + (line ? `\n${line.textContent}` : ''); else el.removeAttribute('title');
    });
    box.addEventListener('click', (ev) => {
      const f = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-fact]'));
      if (f) {
        if (f.dataset.fact === 'refresh') refresh();
        else if (f.dataset.fact === 'reveal') reveal(f.dataset.rel || '');
        else { input.value = ''; showSearch(false); input.focus(); }
        return;
      }
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.frow'));
      if (el) activate(el);
    });
    box.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.frow'));
      // Outside the rows it is the project folder itself.
      if (el) menu(el.dataset.rel || '', el.dataset.dir === '1', ev, el); else menu('', true, ev);
    });
  }

  // —— search
  /** @param {boolean} on */
  const showSearch = (on) => { treeEl.hidden = on; resEl.hidden = !on; statEl.hidden = !on; if (!on) { sgen++; found = null; } };
  /** A found line with the search word highlighted (t1195, d155): case does not matter; if the length changed after toLowerCase, there is no highlight. @param {string} s @param {string} q */
  const mark = (s, q) => {
    const low = s.toLowerCase();
    const w = q.toLowerCase();
    if (!w || low.length !== s.length) return esc(s);
    let out = '';
    let from = 0;
    for (let at = low.indexOf(w); at >= 0; at = low.indexOf(w, from)) {
      out += `${esc(s.slice(from, at))}<mark>${esc(s.slice(at, at + w.length))}</mark>`;
      from = at + w.length;
    }
    return out + esc(s.slice(from));
  };
  /** A phrase and a button in place of the hits; the same phrase at the bottom is hidden under the new frame (.dup). @param {string} text @param {string} btn */
  const emptyHtml = (text, btn) => `<div class="fempty"><span>${esc(text)}</span>${btn}</div>`;
  const drawFound = () => {
    if (!found) return;
    const html = [];
    for (const it of found.items) {
      const d = dirOf(it.rel);
      const head = `${ICON(it.dir ? I_FOLDER : I_FILE)}<span class="n">${esc(base(it.rel))}</span>${d ? `<span class="sub">${esc(d)}</span>` : ''}`;
      if (it.line) html.push(`<div draggable="true" class="frow hit" data-rel="${esc(it.rel)}" data-dir="0" style="padding-left:14px">${head}<span class="line">${esc(I18n.t('files.line', 'line {n}', { n: it.line }))}: ${mark(it.text || '', found.q || '')}</span></div>`);
      else html.push(`<div draggable="true" class="frow" data-rel="${esc(it.rel)}" data-dir="${it.dir ? 1 : 0}" style="padding-left:14px">${head}</div>`);
    }
    const n = found.items.length;
    const parts = [!n ? I18n.t('files.nothing', 'Nothing found') : found.more ? I18n.t('files.foundMore', 'Showing the first {n}', { n }) : I18n.t('files.found', 'Found: {n}', { n })];
    if (found.text) parts.push(I18n.t('files.scanned', 'files scanned: {n}, {s} s', { n: found.files, s: (found.ms / 1000).toFixed(1) }));
    // Read limits (t454, tree.LIMITS): the folder walk or the text read was stopped, so not everything was searched.
    if (found.cut) {
      if (found.cutWhy === 'hung') parts.push(I18n.t('files.cutHung', 'folder did not respond — not all files were scanned'));
      else if (found.cutWhy === 'git') parts.push(I18n.t('files.cutGit', 'git was too slow — the list was built by walking the folder and may be incomplete'));
      else parts.push(I18n.t('files.cut', 'large folder — not all files were scanned'));
    }
    if (found.textCut) parts.push(I18n.t('files.textCut', 'read {n} MB — stopped searching there', { n: Math.round(found.read / 1048576) }));
    statEl.textContent = parts.join(' · ');
    if (!n) html.push(emptyHtml(statEl.textContent, factBtn('clear', I18n.t('files.clearSearch', 'Clear search'))));
    resEl.innerHTML = html.join('');
    statEl.classList.toggle('dup', !n);
    paintCtx();
  };
  /** @param {number} wait */
  const runSearch = (wait) => {
    if (stimer) clearTimeout(stimer);
    const q = input.value.trim();
    if (!q) { showSearch(false); return; }
    const my = ++sgen;
    const text = inText.checked;
    showSearch(true);
    statEl.classList.remove('dup');
    statEl.textContent = I18n.t('files.searching', 'Searching…');
    stimer = setTimeout(async () => {
      const r = await api('search', q, { text });
      if (stopped || my !== sgen || !r || r.cancelled) return;
      if (r.error) { found = null; statEl.textContent = errText(r); resEl.innerHTML = emptyHtml(errText(r), errBtn(r)); statEl.classList.add('dup'); return; }
      found = { ...r, text, q };
      drawFound();
    }, wait);
  };
  input.addEventListener('input', () => runSearch(inText.checked ? FILES_WAIT_TEXT_MS : FILES_WAIT_NAME_MS));
  inText.addEventListener('change', () => runSearch(0));
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && input.value) { ev.stopPropagation(); input.value = ''; showSearch(false); } });

  // —— panel
  /** @param {boolean} on @param {boolean} [save] */
  const setOpen = (on, save = true) => {
    open = on;
    panel.hidden = !on;
    host.right.hidden = ![...host.right.children].some((c) => !(/** @type {HTMLElement} */ (c)).hidden);
    paintRow();
    if (save) api('setState', { open: on });
    if (on && !kids.has('')) load('');
    else if (on) refresh();
  };
  row.onclick = () => setOpen(!open);
  panel.querySelector('.fh').addEventListener('click', (ev) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('.fbtn'));
    if (!b) return;
    if (b.dataset.act === 'refresh') refresh();
    if (b.dataset.act === 'close') setOpen(false);
  });
  moreEl.addEventListener('click', async () => {
    if (!D || typeof D.menu !== 'function') return;
    const r = moreEl.getBoundingClientRect();
    moreEl.classList.add('open');
    const pick = await D.menu(r.left, r.bottom + 4, [{ id: 'refresh', label: I18n.t('files.refresh', 'Refresh'), icon: 'refresh' }]);
    moreEl.classList.remove('open');
    if (pick === 'refresh') refresh();
  });
  // The field hint depends on the theme, and the theme is changed on the fly.
  const uiWatch = new MutationObserver(labels);
  uiWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
  const onFocus = () => refresh(true);
  window.addEventListener('focus', onFocus);

  labels();
  paintRow();
  api('state').then((/** @type {any} */ s) => { if (!stopped && s && s.open) setOpen(true, false); });
  const offLang = w.I18n ? w.I18n.onChange(() => { labels(); if (open) drawTree(); drawFound(); }) : null;
  return () => {
    stopped = true;
    sgen++;
    if (stimer) clearTimeout(stimer);
    if (ntimer) clearTimeout(ntimer);
    window.removeEventListener('focus', onFocus);
    if (offLang) offLang();
    uiWatch.disconnect();
    row.remove();
    panel.remove();
    style.remove();
  };
}

if (typeof kermachPlugin === 'function') kermachPlugin(filesSetup);
