// @ts-check
// The "Prompts" plugin (t427), the project window part: a page tab "What the agent will get", view only, writes nothing.
// On the left is who: Claude, Codex and Claude agents (all projects and this project); on the right are the instruction files it will read, in order, with the text.
// The main part (main.js next to it, the shared bridge) reads the files: the window knows only the agent keys and shows the path for information.
// Turning on and off on the fly: the stop function closes the tab and removes the "+" item.
(function () {
  const w = /** @type {any} */ (window);
  const COLOR = '#7FB2E5';
  const esc = (/** @type {unknown} */ s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
  const CSS = `
.pane.page.prpane{display:flex;flex-direction:row;height:100%;min-height:0;background:var(--bg,#14161B);color:var(--text,#C9D0DC);font-size:13px}
.prpane .prl{width:260px;flex:none;overflow:auto;border-right:1px solid var(--line,#2A2E37);padding:8px 0}
.prpane .prg{padding:10px 12px 4px;font-weight:600;opacity:.8}
.prpane .prh{padding:6px 12px 2px;font-size:11px;opacity:.6;text-transform:uppercase}
.prpane .pri{display:block;width:100%;text-align:left;background:none;border:0;color:inherit;padding:4px 12px 4px 20px;cursor:pointer;font:inherit}
.prpane .pri:hover{background:var(--hover,#1E222A)}
.prpane .pri.on{background:var(--sel,#25303F)}
.prpane .prr{flex:1;min-width:0;display:flex;flex-direction:column}
.prpane .prctx{flex:1;overflow:auto;padding:10px}
.prpane .prctx details{margin:4px 0;border:1px solid var(--line,#2A2E37);border-radius:var(--corner, 4px)}
.prpane .prctx summary{padding:4px 8px;cursor:pointer}
.prpane .prctx pre{margin:0;padding:8px;white-space:pre-wrap;font:12px/1.4 var(--mono,Consolas,monospace);border-top:1px solid var(--line,#2A2E37)}
.prpane .muted{opacity:.6}
.prpane .prempty{padding:20px;opacity:.7}`;

  w.kermachPlugin((/** @type {any} */ host) => {
    const pages = host.pages;
    if (!pages) return () => {};
    if (!document.getElementById('pr-style')) {
      const st = document.createElement('style');
      st.id = 'pr-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    /** @typedef {{ key: string, scope: string, name: string, path: string }} Item */
    /** @type {Item[]} */
    let items = [];
    /** What is on the right: claude, codex or agent:<key>. */
    let sel = 'claude';
    let dead = false;
    /** @type {{ sid: string, pane: HTMLElement } | null} */
    let tab = null;

    const T = (/** @type {string} */ k, /** @type {string} */ en, /** @type {any} */ v) => I18n.t(`prompts.${k}`, en, v);

    function paint() {
      paintList();
      right();
    }

    /** The list on the left: Claude, Codex, and agents by scope. */
    function paintList() {
      if (!tab) return;
      const pane = /** @type {HTMLElement} */ (tab.pane.querySelector('.prl'));
      const btn = (/** @type {string} */ k, /** @type {string} */ label, /** @type {string} [title] */ title) =>
        `<button class="pri${sel === k ? ' on' : ''}" data-k="${esc(k)}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
      const agents = (/** @type {string} */ scope, /** @type {string} */ head) => {
        const l = items.filter((x) => x.scope === scope);
        return l.length ? `<div class="prh">${esc(head)}</div>${l.map((x) => btn(`agent:${x.key}`, x.name.replace(/\.md$/, ''), x.path)).join('')}` : '';
      };
      pane.innerHTML = `<div class="prg">${esc(T('chtoPoluchit', 'What the agent gets'))}</div>
        ${btn('claude', 'Claude')}${btn('codex', 'Codex')}
        ${agents('user', T('agentyVse', 'Claude agents — all projects'))}${agents('project', T('agentyProekt', 'Claude agents — this project'))}`;
      for (const b of pane.querySelectorAll('[data-k]')) b.addEventListener('click', () => pick(/** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.k)));
    }

    const typeName = (/** @type {string} */ t) => ({ user: T('tipVse', 'all projects'), project: T('tipProekt', 'project'), local: T('tipLokalno', 'only yours') })[t] || t;

    /** The right part: the selected one's files in order; they are read from disk anew every time. */
    async function right() {
      if (!tab) return;
      const r = /** @type {HTMLElement} */ (tab.pane.querySelector('.prr'));
      r.innerHTML = `<div class="prctx">${esc(T('chitayu', 'Reading…'))}</div>`;
      const want = sel;
      const res = await host.call('context', want).catch((/** @type {any} */ e) => ({ ok: false, error: String(e) }));
      if (dead || sel !== want || !tab) return;
      const box = r.querySelector('.prctx');
      if (!box) return;
      if (!res || !res.ok) { box.textContent = T('neVyshlo', 'Failed: {v1}', { v1: why(res) }); return; }
      const files = /** @type {{ path: string, type: string, lines: number, text: string, via?: string, when?: string, replaces?: string }[]} */ (res.files);
      const head = want === 'codex'
        ? T('codexPoryadok', 'Codex in this folder reads these files in this order. The order was checked against a real codex run.')
        : want === 'claude'
          ? T('claudePoryadok', 'Claude in this folder loads these files in this order, as /context → Memory files shows. Claude does not read AGENTS.md.')
          : T('agentPoryadok', 'The agent gets its own file as the system prompt. The files below are loaded by the main Claude session; whether the agent sees them is unknown.');
      const one = (/** @type {{ path: string, type: string, lines: number, text: string, via?: string, when?: string, replaces?: string }} */ f, /** @type {number} */ i) =>
        `<details><summary>${i + 1}. ${esc(f.path)} <span class="muted">· ${esc(typeName(f.type))} · ${esc(T('strok', '{v1} lines', { v1: f.lines }))}${f.via ? ` · ${esc(T('importIz', 'imported from {v1}', { v1: f.via }))}` : ''}${f.when ? ` · ${esc(T('tolkoPri', 'only when working with {v1}', { v1: f.when }))}` : ''}${f.replaces ? ` · ${esc(T('vmesto', 'instead of {v1}', { v1: f.replaces }))}` : ''}</span></summary><pre>${esc(f.text)}</pre></details>`;
      box.innerHTML = `<div class="muted" style="margin-bottom:8px">${esc(head)} ${esc(T('tolkoProsmotr', 'View only: the files are not changed here.'))}</div>
        ${res.agent ? `<div class="prh">${esc(T('promptAgenta', 'Agent prompt'))}</div>${one({ ...res.agent, type: 'project' }, 0)}<div class="prh">${esc(T('osnovnayaSessiya', 'Main session'))}</div>` : ''}
        ${files.length ? files.map(one).join('') : `<div class="muted">${esc(T('nichego', 'No instruction files.'))}</div>`}`;
    }

    /** The main part's refusal text: by code in the window language, without a code as it came. @param {any} r */
    const why = (r) => {
      if (!r) return T('netOtveta', 'no answer');
      const m = /** @type {Record<string, () => string>} */ ({
        notAgent: () => T('e.notAgent', 'this is not a Claude agent'),
        who: () => T('e.who', 'unknown target'),
      })[r.code];
      return m ? m() : String(r.error || T('netOtveta', 'no answer'));
    };

    async function reload() {
      const r = await host.call('list').catch((/** @type {any} */ e) => { host.log(`список не получен: ${e}`); return null; });
      if (dead || !r) return;
      items = r.items;
      paintList();
    }

    /** Show the selected one; a repeated click re-reads the files. @param {string} k */
    function pick(k) {
      sel = k;
      paint();
    }

    // An open tab survives a window restart (t1103): its place in the strip is in the window's localStorage for the project, like the left panel.
    // If closed by hand, the entry is removed; if the plugin is turned off, it stays, and when turned on the tab returns.
    const SAVE_KEY = `kermach.promptsTab:${host.project && host.project.path}`;
    /** @type {any} */
    let tabObj = null;
    let savedPos = -1;
    const save = () => {
      if (dead || !tabObj) return;
      savedPos = tabObj.pos;
      try { localStorage.setItem(SAVE_KEY, JSON.stringify({ pos: Number.isInteger(tabObj.pos) ? tabObj.pos : null })); } catch (e) { host.log(`вкладка не запомнена: ${e}`); }
    };

    /** @param {{ pos?: number, select: boolean }} o */
    function addPage(o) {
      const sid = `prompts:${crypto.randomUUID()}`;
      const t = pages.addTab({
        sid, kind: 'prompts', title: T('nazvanie', 'Prompts'), icon: 'book', color: COLOR,
        pos: Number.isInteger(o.pos) ? o.pos : o.select ? undefined : Infinity,
        focus: () => { const b = /** @type {HTMLElement | null} */ (t.pane.querySelector('.pri.on')); if (b) b.focus(); },
        close: () => { tab = null; tabObj = null; if (!dead) try { localStorage.removeItem(SAVE_KEY); } catch {} return true; },
      });
      tab = { sid, pane: t.pane };
      tabObj = t;
      t.pane.classList.add('prpane');
      t.pane.innerHTML = '<div class="prl"></div><div class="prr"></div>';
      paint();
      reload();
      if (o.select) pages.show(sid);
      save();
    }

    function open() {
      if (tab) { pages.show(tab.sid); reload(); right(); return; }
      addPage({ select: true });
    }

    // A row in the left panel (t1143), like "History" and "Roadmap": the user looked for the entry there, not in "+".
    /** @type {HTMLElement | null} */
    let row = null;
    if (host.side) {
      row = document.createElement('div');
      row.id = 'plugin-prompts';
      row.style.cssText = 'margin:6px 6px 0;height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--muted);font-size:12px;'
        + 'border-top:1px solid rgba(var(--muted-rgb),.14);cursor:default;flex-shrink:0';
      row.innerHTML = `${w.Icons ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${w.Icons.ICONS.book}</svg>` : ''}<span class="lb" style="flex:1;min-width:0"></span>`;
      const r = row;
      r.onmouseenter = () => { r.style.background = 'var(--hover)'; r.style.color = 'var(--text)'; };
      r.onmouseleave = () => { r.style.background = ''; r.style.color = 'var(--muted)'; };
      r.onclick = open;
      host.side.appendChild(r);
      host.side.hidden = false;
    }
    const addButtons = () => {
      pages.addButton('addPrompts', T('nazvanie', 'Prompts'), open, { icon: 'book', color: COLOR, sign: 'book-text', note: T('plusNote', 'What an agent reads before it starts') });
      if (row) {
        /** @type {HTMLElement} */ (row.querySelector('.lb')).textContent = T('nazvanie', 'Prompts');
        row.title = T('sideTitle', 'What the agent gets: instruction files for Claude, Codex and agents');
      }
    };
    addButtons();
    const offLang = I18n.onChange ? I18n.onChange(() => { addButtons(); if (tab) pages.setTab(tab.sid, { title: T('nazvanie', 'Prompts') }); paint(); }) : null;
    // If the tab was dragged, the new place is remembered.
    host.onTerminals(() => { if (tabObj && tabObj.pos !== savedPos) save(); });

    // The tab from last time goes to its place, without taking over the active tab.
    /** @type {{ pos: number | null } | null} */
    let was = null;
    try { was = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { was = null; }
    if (was && !tab) addPage({ pos: was.pos === null ? undefined : was.pos, select: false });

    return () => {
      dead = true;
      if (offLang) offLang();
      pages.removeButton('addPrompts');
      if (row) row.remove();
      if (tab) pages.removeTab(tab.sid);
    };
  });
})();
