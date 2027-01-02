// The frame of the new project page in the app (Migration 05 S7, request 5): started as pages-next.cjs,
// on its own data dir and daemon pipe, on a project without tabs; no window is ever shown.
// Usage: electron test/smoke/project-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT; by hand SMOKE_SAY_ERROR=1:
// the page writes an error in its console, and the check of the console must fail)
// Checked: the ids of the page are those of the legacy page as recorded (test/fixtures/legacy-pages/project-ids.json), the items
// of the menu "New tab" by themselves, in their order; the style sheets lay the frame out as on the legacy page (the
// title is there, the terminals have a place); the title has the name of the project; the icon of the window goes to main as
// a PNG; the empty window and the menu "New tab" (request 9): the four buttons, the menu under its button, without those
// three under "More ›", closed by a press outside and by Esc; the built-in plugins (request 16): their
// rows are in their places, the journal says each loaded and started with no error, the bottom line has its own items around
// theirs (P12), the sections of the header follow the rows of Tasks and Automations (P8), a press on the rows of Files,
// Roadmap and History makes no error; their items stand in the menu "New tab" (request 16, part 2a);
// the board of Roadmap "in the whole window" is a page tab (.pane.page in #panes, a row of "Pages")
// that a new drawing of the page keeps, Ctrl with plus over it changes the zoom of the window and not the font of the
// terminals (S14), and "back to the column" takes it out; a site tab fills its place, and a held divider takes the mouse
// from it; no part of the frame lies over another, a terminal keeps its last row and has the size the daemon has, the size
// that the page gives to main is the one that fits its place on the screen (divergence: D-094), and what
// is drawn on it stays seen (frameProbe); no error in the console of the page, no error dialog, no
// window seen.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
// The sizes main was asked for, by channel: recorded before main registers its handlers.
const asked = [];
/** The place of the terminals and the height of the bottom line when the window was ready: nothing was pressed yet. */
let atStart = null;
const SIZED = ['term:list', 'term:create', 'term:attach', 'term:resize'];
for (const how of ['handle', 'on']) {
  const own = electron.ipcMain[how].bind(electron.ipcMain);
  electron.ipcMain[how] = (ch, fn) =>
    own(ch, (e, ...args) => {
      if (SIZED.includes(ch)) asked.push({ ch, args });
      return fn(e, ...args);
    });
}
const fs = require('fs');
const path = require('path');
const OUT = String(process.env.SMOKE_OUT);
const lines = [];
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
const done = () => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  done();
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'project-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const newTabMenu = require('./new-tab.cjs');
const { app, BrowserWindow, ipcMain } = electron;
/** What the page sent as the icon of its window (P2): a PNG drawn by its canvas, with the CSP of the page. */
const icons = [];
ipcMain.on('win:icon', (_e, png) => icons.push(String(png)));
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
const PAGE = 'kermach-app://app/renderer/dist/project.html';
/** The errors and warnings in the console of the new project page. */
const said = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    if (wc.getURL().split(/[?#]/)[0] === PAGE && ['error', 'warning'].includes(String(ev.level)))
      said.push(`${ev.level}: ${ev.message}`);
  });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());

/** The parts of the legacy page that went with the list of tabs (D-100). */
const GONE = [
  ...['termCount', 'sideAdds', 'sideSet', 'tabs', 'plus', 'bgBtn', 'pColor', 'pIcon', 'pName', 'bgList'],
  'sideTint',
];
/** The items of the menu "New tab", with its lines: in the page only while it is open, as `data-id` (D-103). */
const IN_MENU = [
  'addClaude',
  'addClaudeBypass',
  'addCredits',
  'addCodex',
  'addShell',
  'addCompanion',
  'addsSep',
  'addAgents',
  'addsAgents',
  'addsDlgSep',
  'addAgentsDlg',
  'addHistory',
];
/**
 * The ids of the legacy page in the order of the document, as recorded, but those of D-100 and D-103: those of its markup and those that
 * its script made as it started. test/unit/renderer-project-page.test.mts holds the page to the same record.
 */
const legacyIds = () => {
  const file = path.join(ROOT, 'test', 'fixtures', 'legacy-pages', 'project-ids.json');
  /** @type {string[]} */
  const recorded = JSON.parse(fs.readFileSync(file, 'utf8')).ids;
  const ids = recorded.filter((id) => !GONE.includes(id) && !IN_MENU.includes(id));
  const from = (/** @type {RegExp} */ of) => ids.filter((id) => of.test(id));
  return { ids, nav: from(/^hdr(?!Cmd$|Nav$)/) };
};
/** The ids of the items the built-in plugins put in "+" (`host.pages.addButton`), from their code. */
const pluginItems = () => {
  const dir = path.join(ROOT, 'plugins');
  const out = new Set();
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, 'window.js');
    if (!fs.existsSync(file)) continue;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/addButton\('(\w+)'/g)) out.add(m[1]);
  }
  return [...out];
};
/** The menu "+" and the empty window now: what is seen of them, and where. */
const MENU = `(() => {
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), w: Math.round(r.width) };
  };
  const open = document.querySelector('#adds .dlg-menu');
  const item = document.querySelector('#adds .dlg-menu .item');
  return {
    testid: open && open.getAttribute('data-testid'),
    menu: rect(open),
    // Drawn and over all else: a press in its middle comes to it.
    top: !!item && item.contains(document.elementFromPoint(
      item.getBoundingClientRect().left + 20, item.getBoundingClientRect().top + item.offsetHeight / 2)),
    items: [...document.querySelectorAll('#adds .dlg-menu.pop > .item, #adds .dlg-menu.pop > .with-side > .item')].map((x) => x.dataset.id),
    newTab: rect(document.getElementById('newTab')),
    more: rect(document.querySelector('#emptyBtns [data-for="more"]')),
    empty: !document.getElementById('empty').hidden,
    buttons: [...document.querySelectorAll('#emptyBtns > *')].map((b) => b.dataset.for),
  };
})()`;

/**
 * What the page has: its ids under #app, and the places of the parts of the frame. Before `data-ready` the page is not drawn
 * (renderer/next/src/mount.ts): there is nothing to read, and an error here would be one in the console of the page.
 */
const FRAME = `(() => {
  if (!document.documentElement.hasAttribute('data-ready')) return { ready: false };
  const box = (id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), display: getComputedStyle(el).display };
  };
  return {
    ready: true,
    ui: document.documentElement.getAttribute('data-ui') || '',
    // What the plugins put in their places is theirs, on both pages: the places themselves are compared. So is the
    // drag strip of the Frame plugin, which it puts before #title on both pages.
    ids: [...document.querySelectorAll('#app [id]')]
      .filter((el) => !el.parentElement.closest('#bottom, #right, #sideFoot') && el.id !== 'project-frame-grip')
      .map((el) => el.id),
    rows: [...document.querySelectorAll('#bottom > [id], #right > [id], #sideFoot > [id]')].map(
      (el) => el.parentElement.id + ' ' + el.id,
    ),
    title: box('title'),
    // Not there before the page is drawn: the frame is read from its first moment on, and an error here would be one of the page.
    addsBox: (document.getElementById('adds') || {}).childElementCount,
    panes: box('panes'),
    center: box('center'),
    right: box('right'),
    name: (document.getElementById('sideName') || {}).textContent,
    grip: ((document.getElementById('title') || {}).previousElementSibling || {}).id || '',
    inPanes: !!document.querySelector('#main > #center > #panes'),
  };
})()`;

/** Presses a thing of the page by its selector. */
const press = (w, selector) =>
  w.webContents.executeJavaScript(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.click(); return !!el; })()`,
  );

/** An item of the menu "New tab". */
const pick = (w, id) => w.webContents.executeJavaScript(newTabMenu.choose(id));

/**
 * The layout (S7, request 11): "2 columns" from the menu, the divider dragged with the mouse (real input events, so the
 * pointer is taken as by a hand), and what the page writes (`layout:get` answers with what `layout:set` stored). A hidden
 * window draws no frames: the divider tells where it is when it is let go, and that is what is checked.
 */
const layoutProbe = async (w) => {
  const wc = w.webContents;
  check('the button "Layout" opens the menu', await press(w, '#layoutBtn'));
  await sleep(300);
  check('the menu has "2 columns"', await press(w, '.dlg-menu .item[data-id="k:cols2"]'));
  await sleep(500);
  const grip = await wc.executeJavaScript(`(() => {
    const g = document.querySelector('#panes > .lgrip.v'); const b = document.getElementById('panes').getBoundingClientRect();
    if (!g) return null; const r = g.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: b.left, width: b.width, split: document.getElementById('panes').classList.contains('split') };
  })()`);
  check('"2 columns": #panes is split and has one vertical divider', !!(grip && grip.split), JSON.stringify(grip));
  if (!grip) return;
  const zoom = wc.getZoomFactor();
  const at = (x, y) => ({ x: Math.round(x * zoom), y: Math.round(y * zoom), button: 'left', clickCount: 1 });
  const to = grip.left + grip.width * 0.7;
  wc.sendInputEvent({ type: 'mouseMove', ...at(grip.x, grip.y) });
  wc.sendInputEvent({ type: 'mouseDown', ...at(grip.x, grip.y) });
  for (const f of [0.55, 0.6, 0.65, 0.7]) {
    await sleep(60);
    wc.sendInputEvent({ type: 'mouseMove', ...at(grip.left + grip.width * f, grip.y), buttons: ['leftButtonDown'] });
  }
  wc.sendInputEvent({ type: 'mouseUp', ...at(to, grip.y) });
  await sleep(900);
  const saved = await wc.executeJavaScript('window.kermach.layout.get()');
  check(
    'the divider dragged to 70% is written: kind cols2, the share 0.7 (within 0.03)',
    !!saved && saved.kind === 'cols2' && Math.abs(saved.fr[0] - 0.7) < 0.03,
    JSON.stringify(saved),
  );
  const now = await wc.executeJavaScript(
    `(() => { const g = document.querySelector('#panes > .lgrip.v'); return g ? g.style.left : ''; })()`,
  );
  check('the divider stands where it was let go', Math.abs(parseFloat(now) - saved.fr[0] * 100) < 0.5, String(now));
};

/**
 * A site tab (answers-05-s7-parts §2, part 2): the bar is a row, the site fills the rest of the tab, and while a divider is
 * dragged the site does not take the mouse. The site is a page of this process on 127.0.0.1.
 */
const siteProbe = async (w) => {
  const wc = w.webContents;
  const server = require('http').createServer((_q, res) => res.end('<title>site</title>a site'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  check('the menu "+" has the browser', await pick(w, 'addBrowser'));
  await sleep(500);
  await wc.executeJavaScript(`(() => {
    const i = document.querySelector('#panes > .pane.page .bbar input');
    if (!i) return; i.value = ${JSON.stringify(url)};
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  await sleep(1500);
  const site = () =>
    wc.executeJavaScript(`(() => {
      const pane = [...document.querySelectorAll('#panes > .pane.page')].find((p) => p.querySelector('webview'));
      if (!pane) return null;
      const box = (s) => { const r = (s ? pane.querySelector(s) : pane).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
      return { sid: pane.dataset.sid, pane: box(''), bar: box('.bbar'), view: box('.bview'), web: box('webview'),
        mouse: getComputedStyle(pane.querySelector('webview')).pointerEvents };
    })()`);
  const s = await site();
  check(
    'a site tab: the bar is one row of 36 px, the view takes the rest of the tab, the site fills the view',
    !!s &&
      s.bar[3] === 36 &&
      s.view[1] === s.bar[1] + 36 &&
      s.view[1] + s.view[3] === s.pane[1] + s.pane[3] &&
      s.view[2] === s.pane[2] &&
      s.web.join() === s.view.join() &&
      s.web[3] > 200,
    JSON.stringify(s),
  );
  const grip = await wc.executeJavaScript(
    `(() => { const g = document.querySelector('#panes > .lgrip.v'); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
  );
  const zoom = wc.getZoomFactor();
  const at = grip && { x: Math.round(grip.x * zoom), y: Math.round(grip.y * zoom), button: 'left', clickCount: 1 };
  let held = null;
  if (at) {
    wc.sendInputEvent({ type: 'mouseDown', ...at });
    await sleep(200);
    held = await site();
    wc.sendInputEvent({ type: 'mouseUp', ...at });
    await sleep(300);
  }
  const let_ = await site();
  check(
    'while a divider is held the site does not take the mouse, and takes it again after',
    !!held && held.mouse === 'none' && !!let_ && let_.mouse === 'auto',
    JSON.stringify({ held: held && held.mouse, after: let_ && let_.mouse }),
  );
  // A page tab is closed by a person, by its cross: `kermach tab close` refuses it.
  if (s) await press(w, `#list .term[data-sid="${s.sid}"] .x`);
  await sleep(500);
  server.close();
};

/**
 * A new tab in a layout with unequal parts (P29): it is started with the size it keeps once it is fitted into its part.
 */
const sizeProbe = async (w) => {
  const from = asked.length;
  check('the menu "+" has a shell', await pick(w, 'addShell'));
  await sleep(2500);
  const mine = asked.slice(from);
  const made = mine.find((a) => a.ch === 'term:create');
  const resized = mine.filter((a) => a.ch === 'term:resize').pop();
  const size = (a) => a && JSON.stringify(a.args).match(/"cols":(\d+),"rows":(\d+)/);
  const start = size(made);
  const kept = size(resized) || start;
  check(
    'a new tab in a layout is started with the size it keeps in its part (within 1)',
    !!start && Math.abs(start[1] - kept[1]) <= 1 && Math.abs(start[2] - kept[2]) <= 1,
    JSON.stringify({ made: made && made.args, resized: resized && resized.args }),
  );
  const tabs = await w.webContents.executeJavaScript('window.KermachTermTabs()');
  for (const t of tabs.filter((x) => !x.page))
    await w.webContents.executeJavaScript(`window.KermachTermClose(${JSON.stringify(t.sid)}, true)`);
  await sleep(800);
};

/** The page tab of a plugin now: its pane and what is in it, its row, the tab on the screen. */
const PAGE_TAB = `(() => {
  const pane = document.querySelector('#panes > .pane.page[data-sid]');
  const sid = pane ? pane.dataset.sid : '';
  const q = (sel) => (sid ? document.querySelector(sel.replace('SID', CSS.escape(sid))) : null);
  return {
    sid,
    on: !!pane && pane.classList.contains('on'),
    shown: !!pane && getComputedStyle(pane).display !== 'none',
    board: !!(pane && pane.querySelector('#plugin-roadmap-panel')),
    row: (q('#list .term[data-sid="SID"]') || {}).className || '',
    group: (q('#list .term[data-sid="SID"]') || {}).dataset?.g || '',
    pagesHead: !!document.querySelector('#list .grp[data-grp="pages"]'),
    xterm: !!(pane && pane.querySelector('.xterm')),
    // The layout of layoutProbe is on: the page has its place in a part.
    split: document.getElementById('panes').classList.contains('split'),
    width: pane ? pane.style.width : '',
  };
})()`;

/**
 * The page tab (request 16 of S7, part 2a): "in the whole window" of Roadmap moves its board into a page tab, a new
 * drawing of the page keeps it, Ctrl with plus over it is the zoom of the window (S14), and the same button takes it back.
 */
const pageProbe = async (w) => {
  const wc = w.webContents;
  const now = () => wc.executeJavaScript(PAGE_TAB);
  const full = () =>
    wc.executeJavaScript(
      `(() => { const b = document.querySelector('#plugin-roadmap-panel [data-act="full"]'); if (b) b.click(); return !!b; })()`,
    );
  check('Roadmap has its button "in the whole window"', await full());
  let p = await now();
  for (let i = 0; i < 20 && !p.board; i++) {
    await sleep(150);
    p = await now();
  }
  check(
    'the board of Roadmap is in a page tab: .pane.page in #panes, shown, without a terminal',
    p.sid !== '' && p.on && p.shown && p.board && !p.xterm,
    JSON.stringify(p),
  );
  if (['kermach', 'termius'].includes(await wc.executeJavaScript('document.documentElement.dataset.ui'))) {
    const page = await wc.executeJavaScript(around('#panes > .pane.page.on'));
    check('a page tab has no frame of a colour', bare(page), JSON.stringify(page));
  }
  // The file of the layout is written 300 ms after a change.
  await sleep(500);
  const shown = await wc.executeJavaScript('window.kermach.layout.get()');
  const keyOf = (l) => ((l && l.parts) || []).find((k) => k && k.sid === p.sid);
  check(
    'in the layout "2 columns" the page has the width its part has in the file, and the file keeps it by kind and address',
    p.split &&
      !!shown &&
      Math.abs(parseFloat(p.width.slice('calc('.length)) - shown.fr[0] * 100) < 0.01 &&
      !!keyOf(shown) &&
      'url' in keyOf(shown) &&
      !('n' in keyOf(shown)),
    JSON.stringify({ width: p.width, shown }),
  );
  check(
    'the page tab is in the group "Pages" of the list, as a site row',
    p.group === 'pages' && p.row.split(' ').includes('site') && p.pagesHead,
    JSON.stringify(p),
  );
  // A new drawing of the page: the menu "+" opened and closed.
  await wc.executeJavaScript("document.getElementById('newTab').click(); 0");
  await sleep(150);
  await wc.executeJavaScript("document.getElementById('newTab').click(); 0");
  await sleep(300);
  const again = await now();
  check(
    'a new drawing of the page keeps the page tab and what the plugin put in it',
    again.sid === p.sid && again.board && again.on && again.row !== '',
    JSON.stringify(again),
  );
  // S14: the focus in the page, Ctrl with plus and 0 (the keys as the page gets them).
  const get = () => wc.executeJavaScript('window.kermach.settings.get()');
  const before = await get();
  const key = (code) =>
    wc.executeJavaScript(`(() => {
      const pane = document.querySelector('#panes > .pane.page');
      const el = pane.querySelector('#plugin-roadmap-panel') || pane;
      if (el.tabIndex < 0) el.tabIndex = -1;
      el.focus();
      const inPage = !!document.activeElement && !!document.activeElement.closest('.pane.page');
      const ev = new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, ctrlKey: true, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(ev);
      return { inPage, kept: ev.defaultPrevented };
    })()`);
  const plus = await key('Equal');
  await sleep(400);
  const bigger = await get();
  const back = await key('Digit0');
  await sleep(400);
  const after = await get();
  check(
    'S14: Ctrl with plus over the page changes the zoom of the window, not the font of the terminals; Ctrl+0 puts it back',
    plus.inPage &&
      plus.kept &&
      back.kept &&
      bigger.uiZoom > (before.uiZoom || 100) &&
      bigger.termFont === before.termFont &&
      (after.uiZoom || 100) === 100,
    JSON.stringify({
      plus,
      back,
      before: [before.uiZoom, before.termFont],
      bigger: [bigger.uiZoom, bigger.termFont],
      after: after.uiZoom,
    }),
  );
  check('"back to the column" is the same button', await full());
  await sleep(400);
  const gone = await now();
  const left = await wc.executeJavaScript('window.kermach.layout.get()');
  const column = await wc.executeJavaScript(
    "!!document.querySelector('#right > #plugin-roadmap-panel, #right #plugin-roadmap-panel')",
  );
  check(
    'the page tab is gone: no .pane.page, no tab, the board back in the right column, the file of the layout without it',
    gone.sid === '' && column && gone.split && !!left && left.kind === 'cols2' && !keyOf(left),
    JSON.stringify({ gone, column, left }),
  );
};

/** Asks until the answer is yes, 6 s at most: a slow machine is waited for, a page that never gets there is a red check. */
const until = async (ask) => {
  for (let i = 0; i < 40; i++) {
    if (await ask()) return true;
    await sleep(150);
  }
  return false;
};
/** What `read` gives once it is as wanted, or what it still is after the same time, for the words of a red check. */
const settled = async (read, wanted) => {
  let got = await read();
  await until(async () => wanted((got = await read())));
  return got;
};
/** A menu: opened by `open`, its items read once it is there, and `id` pressed. */
const choose = async (w, open, id) => {
  await open();
  const items = await settled(
    () => w.webContents.executeJavaScript("[...document.querySelectorAll('.dlg-menu .item')].map((i) => i.dataset.id)"),
    (l) => l.length > 0,
  );
  await press(w, `.dlg-menu .item[data-id="${id}"]`);
  await until(() => w.webContents.executeJavaScript("!document.querySelector('.dlg-menu .item')"));
  return items;
};

/**
 * A page tab of the plugin Markdown: a new document from "+". P34: in the layout "2 columns" a press with the mouse in the
 * empty part and then in the document moves the focus of the layout there and back, and the document keeps the focus the
 * press gave it. P17: "Colour and icon" of its menu; "Cancel" changes nothing, a choice is drawn and is in the file the
 * plugin keeps its tabs in.
 */
const markdownProbe = async (w) => {
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const kept = () => {
    const dir = path.join(String(process.env.SMOKE_DATA), 'tabs');
    try {
      const file = fs.readdirSync(dir).find((n) => n.endsWith('.markdown.json'));
      return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).tabs.map((t) => ({
        color: t.color,
        icon: t.icon,
      }));
    } catch {
      return [];
    }
  };
  await pick(w, 'addMarkdownNew');
  await until(() => js("!!document.querySelector('input.field')"));
  await js(`(() => {
    const f = document.querySelector('input.field');
    f.value = 'smoke-look.md';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.closest('.modal, .dlg, dialog, [role=dialog]')?.querySelector('button.ok')?.click();
    return 0;
  })()`);
  const opened = await until(() => js("!!document.querySelector('#panes > .pane.page.mdpane.on textarea')"));
  check('"New .md" of Markdown opens its document as a page tab', opened);
  if (!opened) return;
  await until(() => kept().length === 1);
  // A press with the mouse in the middle of an element, and where the layout and the keys are after it.
  const zoom = wc.getZoomFactor();
  const pressAt = async (sel, wanted) => {
    const at = await js(
      `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 60 }; })()`,
    );
    const ev = { x: Math.round(at.x * zoom), y: Math.round(at.y * zoom), button: 'left', clickCount: 1 };
    wc.sendInputEvent({ type: 'mouseDown', ...ev });
    wc.sendInputEvent({ type: 'mouseUp', ...ev });
    return settled(
      () =>
        js(`(async () => ({
          part: (await window.kermach.layout.get()).focus,
          page: document.querySelector('#panes > .mdpane').classList.contains('focus'),
          keys: document.activeElement.tagName + (document.activeElement.closest('.mdpane') ? ' of the page' : ''),
        }))()`),
      wanted,
    );
  };
  const started = (await js('window.kermach.layout.get()')).focus;
  const left = (s) => s.part !== started && !s.page;
  const here = (s) => s.part === started && s.page && s.keys === 'TEXTAREA of the page';
  const away = await pressAt('#panes > .lslot', left);
  const back = await pressAt('#panes > .mdpane textarea', here);
  check(
    'P34: a press in the empty part and then in the document moves the focus of the layout there and back; the document has the keys',
    left(away) && here(back),
    JSON.stringify({ started, away, back }),
  );
  await pressAt('#panes > .lslot', left);
  await js(
    "document.querySelector('#panes > .mdpane textarea').dispatchEvent(new FocusEvent('focusin', { bubbles: true })); 0",
  );
  const came = await settled(
    async () => (await js('window.kermach.layout.get()')).focus,
    (part) => part === started,
  );
  check('P34: the focus that comes into the document without a press moves it too', came === started, String(came));
  // The menu of its tab, "Colour and icon", a colour, and the button.
  const tab = `#list .term[data-sid="${await js("document.querySelector('#panes > .mdpane').dataset.sid")}"]`;
  const menu = () =>
    js(`(() => {
      const t = document.querySelector(${JSON.stringify(tab)});
      const r = t.getBoundingClientRect();
      t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 5, clientY: r.top + 5 }));
      return 0;
    })()`);
  const look = async (button, wanted) => {
    const items = await choose(w, menu, 'look');
    const picked = await until(() => press(w, '.sw[data-c="#8C00FF"]'));
    await press(w, `[data-testid="${button}"]`);
    await until(() => js(`!document.querySelector('[data-testid="${button}"]')`));
    const read = async () => ({
      kept: kept(),
      drawn: await js(`document.querySelector(${JSON.stringify(tab)}).outerHTML.toUpperCase().includes('#8C00FF')`),
    });
    return { items, picked, ...(await settled(read, wanted)) };
  };
  const first = kept();
  // "Cancel" has nothing to wait for: the choice after it is read from the same file, and a late write would be seen there.
  const cancelled = await look('dialog.cancel', () => true);
  const chosen = await look('dialog.ok', (s) => s.drawn && s.kept[0]?.color === '#8C00FF');
  check(
    'P17: a tab of Markdown has "Colour and icon"; "Cancel" changes nothing, a choice is drawn and is in the file of the plugin',
    cancelled.items.join() === 'look,close' &&
      cancelled.picked &&
      !cancelled.drawn &&
      JSON.stringify(cancelled.kept) === JSON.stringify(first) &&
      chosen.drawn &&
      chosen.kept.length === 1 &&
      chosen.kept[0].color === '#8C00FF' &&
      chosen.kept[0].icon === first[0].icon,
    JSON.stringify({ first, cancelled, chosen }),
  );
  // Ctrl+Shift+W closes the tab of the part that was pressed: the document, and not the shell beside it, which would close
  // without a question. The shell comes into the empty part, which has the focus then.
  await pressAt('#panes > .lslot', left);
  await pick(w, 'addShell');
  const shell = await settled(
    () => js("document.querySelector('#panes > .pane.on:not(.page)')?.dataset.sid || ''"),
    (sid) => sid !== '',
  );
  // The header of the terminal in its part (`.phead`, D-9): over the text, which keeps its 48 px; a new name is written into
  // it, and the terminal under it stays the same element with the same place.
  const headNow = () =>
    js(`(() => {
      const pane = document.querySelector('#panes > .pane[data-sid="${shell}"]');
      const [head, term] = [pane.querySelector(':scope > .phead'), pane.querySelector(':scope > .xterm')];
      if (!head || !term) return { head: !!head, term: !!term };
      window.__term ||= term;
      const [h, x] = [head.getBoundingClientRect(), pane.querySelector('.xterm-screen').getBoundingClientRect()];
      return {
        first: pane.firstElementChild === head,
        height: head.offsetHeight,
        over: h.bottom <= x.top,
        name: head.querySelector('b').textContent,
        same: window.__term === term,
        place: [x.left, x.top, x.width, x.height].map(Math.round).join(),
      };
    })()`);
  const head1 = await settled(headNow, (s) => s.height === 34 && s.over);
  await js(`window.kermach.term.update(${JSON.stringify(shell)}, { title: 'Smoke head' })`);
  const head2 = await settled(headNow, (s) => s.name === 'Smoke head');
  check(
    'P34, D-9: a terminal in a part has its header over the text; a new name comes into it and the terminal stays as it was',
    head1.first &&
      head1.height === 34 &&
      head1.over &&
      head2.name === 'Smoke head' &&
      head2.first &&
      head2.same &&
      head2.place === head1.place,
    JSON.stringify({ head1, head2 }),
  );
  const tabs = () => js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");
  const doc = (await tabs()).find((sid) => sid !== shell);
  const beside = await tabs();
  const closeKey = () => {
    const ev = { keyCode: 'W', modifiers: ['control', 'shift'] };
    wc.sendInputEvent({ type: 'keyDown', ...ev });
    wc.sendInputEvent({ type: 'keyUp', ...ev });
  };
  await until(() => js(`!!document.activeElement.closest('.pane[data-sid="${shell}"]')`));
  await pressAt('#panes > .mdpane textarea', here);
  closeKey();
  await until(async () => (await tabs()).length < beside.length);
  const kept1 = await tabs();
  check(
    'P34: beside a terminal a press in the document and Ctrl+Shift+W close the document, and the terminal stays',
    shell !== '' && beside.length === 2 && kept1.join() === shell,
    JSON.stringify({ beside: beside.length, doc: !kept1.includes(doc), shell: kept1.includes(shell) }),
  );
  for (const sid of kept1) await press(w, `#list .term[data-sid="${sid}"] [data-close]`);
  check('the window has no tab again', await until(async () => (await tabs()).length === 0));
};

/**
 * P34: a preset of the layout keeps whether "Files" is open and how wide, with the plugin itself: saved with the panel open,
 * it opens the panel closed since; saved with the panel closed, it closes the panel (renderer/project-page.js:1874).
 */
const presetProbe = async (w) => {
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const open = () =>
    js("(() => { const p = document.getElementById('plugin-files-panel'); return !!p && !p.hidden; })()");
  const files = async (on) => {
    if ((await open()) !== on) await press(w, '#plugin-files');
    return until(async () => (await open()) === on);
  };
  const item = (id) => choose(w, () => press(w, '#layoutBtn'), id);
  const presets = async () =>
    ((await js('window.kermach.settings.get()')).layoutPresets || []).map((p) => [
      p.name,
      p.files.open,
      p.files.width > 0,
    ]);
  const save = async (name) => {
    await item('save');
    await until(() => js(`!!document.querySelector('[data-testid="dialog.field"]')`));
    await js(`(() => {
      const f = document.querySelector('[data-testid="dialog.field"]');
      f.value = ${JSON.stringify(name)};
      f.dispatchEvent(new Event('input', { bubbles: true }));
      return 0;
    })()`);
    await press(w, '[data-testid="dialog.ok"]');
    await until(async () => (await presets()).some((p) => p[0] === name));
  };
  const before = await open();
  await item('k:cols2');
  await files(true);
  await save('files open');
  await files(false);
  await save('files shut');
  const kept = await presets();
  await item('p:0');
  const opened = await until(open);
  await item('p:1');
  const shut = await until(async () => !(await open()));
  check(
    'P34: a preset keeps "Files" open or closed, and opens and closes its panel',
    JSON.stringify(kept) ===
      JSON.stringify([
        ['files open', true, true],
        ['files shut', false, true],
      ]) &&
      opened &&
      shut,
    JSON.stringify({ kept, opened, shut }),
  );
  await files(before);
};

/** The two things that are drawn over a tab in its part: the frame of its colour, and the line of the part that has the keys. */
const around = (pane) => `(() => {
  const el = document.querySelector(${JSON.stringify(pane)});
  if (!el) return null;
  return { tinted: el.classList.contains('tinted'), focus: el.classList.contains('focus'),
    before: getComputedStyle(el, '::before').content, after: getComputedStyle(el, '::after').content };
})()`;
/** No frame of a colour is drawn over it. The line of the part with the keys (`::after`) is checked where it is. */
const bare = (a) => !!a && !a.tinted && a.before === 'none';

/**
 * The place a terminal has on the screen, and its letter: counted here from the pane, its paddings, the scroll bar and the
 * font, not by the code of the page (terminal/fit.ts). WebGL draws a letter in whole points of the screen.
 */
const placeOf = (pane) => `(() => {
  const el = document.querySelector(${JSON.stringify(pane)});
  const term = el.querySelector('.xterm');
  const pad = getComputedStyle(term);
  const sum = (...sides) => sides.reduce((n, side) => n + parseFloat(pad['padding' + side]), 0);
  const bar = term.querySelector('.scrollbar.vertical');
  const pen = document.createElement('canvas').getContext('2d');
  pen.font = '100 17px "Kermach Mono"';
  const m = pen.measureText('W');
  const points = devicePixelRatio;
  const high = Math.ceil((m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) * points);
  const drawn = term.querySelector('.xterm-screen').getBoundingClientRect();
  return { width: el.clientWidth - sum('Left', 'Right') - (bar ? parseFloat(getComputedStyle(bar).width) : NaN),
    height: el.clientHeight - sum('Top', 'Bottom'),
    letter: Math.floor(m.width * points) / points, line: Math.floor(high * 1.3) / points,
    drawn: { width: drawn.width, height: drawn.height } };
})()`;
/** This many letters fill the place: as many are drawn, and one more has no room. 1 px: the canvas is rounded as a whole. */
const fills = (count, letter, room, drawn) =>
  count > 1 && Math.abs(count * letter - drawn) <= 1 && count * letter <= room + 1 && (count + 1) * letter > room - 1;
/** Is this the size that fits the place. */
const fitsIn = (size, place) =>
  !!size &&
  !!place &&
  fills(size.cols, place.letter, place.width, place.drawn.width) &&
  fills(size.rows, place.line, place.height, place.drawn.height);
/** What the page gave to main, the last time in these channels: for a tab, or for the whole window. */
const gave = (channels, of = () => true) => {
  const last = asked.filter((a) => channels.includes(a.ch) && of(a.args[0] || {})).pop();
  return last ? { ch: last.ch, cols: last.args[0].cols, rows: last.args[0].rows } : null;
};

/**
 * The frame of the looks Kermach and Termius Dark: no part of the window lies over another, and a terminal keeps what lies
 * on it. A shell in "One", in "2 columns" and without the bottom line: it stands inside its part, its last row is whole
 * and under nothing, and its rows and columns are those of the daemon. The frame of a colour of its own, the line of the part
 * that has the keys and the frame of the project are on the screen; on macOS the title keeps the place of the three buttons.
 * A terminal and a page without a colour of their own have no frame of one. In the list a tab that waits for an
 * answer has a line and a bold name. An empty part that is too low for its tabs can be scrolled to all of them.
 */
const frameProbe = async (w) => {
  const js = (code) => w.webContents.executeJavaScript(code);
  if (!['kermach', 'termius'].includes(await js('document.documentElement.dataset.ui'))) return;
  const mac = await js(`(() => {
    const root = document.documentElement;
    root.classList.add('mac');
    const left = getComputedStyle(document.getElementById('title')).paddingLeft;
    const own = getComputedStyle(document.querySelector('#title .btns')).display;
    root.classList.remove('mac');
    return { left, own };
  })()`);
  // Three buttons of 12 px with 8 px between them, from the place that main gives them on macOS: only its text says it here.
  const text = fs.readFileSync(path.join(ROOT, 'main', 'project-window.ts'), 'utf8');
  const from = Number(/trafficLightPosition: \{ x: (\d+)/.exec(text)?.[1] ?? NaN);
  check(
    'on macOS the title leaves room for the three buttons of the system and has none of its own',
    parseFloat(mac.left) >= from + 3 * 12 + 2 * 8 && mac.own === 'none',
    `the buttons are from ${from}, ${JSON.stringify(mac)}`,
  );

  const lay = (id) => choose(w, () => press(w, '#layoutBtn'), id);
  await lay('k:one');
  const before = asked.length;
  await pick(w, 'addShell');
  const sid = await settled(
    () => js("document.querySelector('#panes > .pane.on:not(.page)')?.dataset.sid || ''"),
    (x) => x !== '',
  );
  const { connectDaemon } = require('./connect-daemon.cjs');
  const { c } = await connectDaemon(require(path.join(ROOT, 'daemon', 'client.js')));
  check('the daemon of the run answers', !!c && sid !== '');
  if (!c || !sid) return;
  guard.guardClient(c, String(process.env.KERMACH_PIPE));
  const PANE = `#panes > .pane[data-sid="${sid}"]`;
  const PLACE = `(() => {
    const of = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const pane = document.querySelector(${JSON.stringify(PANE)});
    const screen = pane.querySelector('.xterm-screen');
    const s = of(screen);
    const bottom = document.getElementById('bottom');
    const over = (y) => screen.parentElement.contains(document.elementFromPoint(s.left + 4, y));
    return {
      pane: of(pane), screen: s, side: of(document.getElementById('side')), row: of(document.getElementById('tabrow')),
      floor: bottom.hidden ? innerHeight - parseFloat(getComputedStyle(document.body).paddingBottom) : of(bottom).top,
      seen: over(s.top + 2) && over(s.bottom - 2), split: document.getElementById('panes').classList.contains('split'),
      bottomLine: !bottom.hidden,
    };
  })()`;
  /** The height of a row, from the first state: the font is the same in all. */
  let cell = 0;
  const stands = async (where, wanted) => {
    const read = async () => {
      const has = (await c.request('list', {})).sessions.find((x) => x.sid === sid) || {};
      const told = gave(['term:attach', 'term:resize'], (a) => a.sid === sid);
      return {
        ...(await js(PLACE)),
        cols: has.cols,
        rows: has.rows,
        told,
        place: await js(placeOf(PANE)),
        full: await js(
          `(({ clientWidth: width, clientHeight: height }) => ({ width, height }))(document.querySelector(${JSON.stringify(PANE)}))`,
        ),
      };
    };
    const right = (p) => {
      const one = (p.screen.bottom - p.screen.top) / p.rows;
      const room = p.pane.bottom - p.screen.bottom;
      return {
        state: wanted(p),
        apart: p.pane.left > p.side.right - 0.6 && p.pane.top > p.row.bottom - 0.6 && p.pane.bottom < p.floor + 0.6,
        rows: one > 8 && (!cell || Math.abs(one - cell) < 0.05) && room >= 0,
        inside: p.screen.left >= p.pane.left && p.pane.right >= p.screen.right && p.screen.top >= p.pane.top,
        seen: p.seen,
        fits: fitsIn(p.told, p.place) && p.told.cols === p.cols && p.told.rows === p.rows,
      };
    };
    const all = (p) => Object.values(right(p)).every(Boolean);
    const p = await settled(read, all);
    check(
      `${where}: the terminal lies over neither the left panel, nor the line over it, nor what is under it; its last row is whole and seen; the size the page gave to main fits its place on the screen, and the daemon has it`,
      all(p),
      JSON.stringify({ ...right(p), ...p, cell }),
    );
    cell ||= (p.screen.bottom - p.screen.top) / p.rows;
    return p;
  };
  const one = await stands('"One"', (p) => !p.split && p.bottomLine);
  const alone = await js(around(PANE));
  // The page shows the line again whenever it draws its items: it is held hidden for as long as the check looks.
  await js(`(() => {
    const line = document.getElementById('bottom');
    window.__held = new MutationObserver(() => line.hidden || (line.hidden = true));
    window.__held.observe(line, { attributes: true, attributeFilter: ['hidden'] });
    line.hidden = true;
    return 0;
  })()`);
  const taller = await stands('without the bottom line', (p) => !p.split && !p.bottomLine);
  await js("window.__held.disconnect(); document.getElementById('bottom').hidden = false; 0");
  // The first list of a window has the size of a tab to come: the place is the one of the start, before a panel was opened.
  // It is measured at most 500 ms after the start: the bottom line may not be there yet.
  const list = asked.find((a) => a.ch === 'term:list')?.args[0];
  const frame = { width: one.full.width - one.place.width, height: one.full.height - one.place.height };
  const listFits = [0, atStart?.bottomLine].some((more) =>
    [
      [list?.cols, one.place.letter, atStart?.width - frame.width],
      [list?.rows, one.place.line, atStart?.height + more - frame.height],
    ].every(([count, step, room]) => fills(count, step, room, count * step)),
  );
  check(
    'the first list of the window has the size that fits the place of the terminals at its start',
    listFits,
    JSON.stringify({ list, atStart, around: frame, place: one.place }),
  );
  const made = asked.slice(before).find((a) => a.ch === 'term:create')?.args[0];
  check(
    'the call that makes a tab has the size that fits the place of its terminal',
    !!made && made.cols === one.cols && made.rows === one.rows,
    JSON.stringify({ made, one: [one.cols, one.rows] }),
  );
  await lay('k:cols2');
  const half = await stands('"2 columns"', (p) => p.split && p.bottomLine);
  const beside = await js(around(PANE));
  check(
    'a terminal without a colour of its own has no frame of one, alone and in a part',
    bare(alone) && bare(beside),
    JSON.stringify({ alone, beside }),
  );
  check(
    'the rows and columns follow the place: more rows without the bottom line, fewer columns in a part',
    taller.rows >= one.rows && taller.pane.bottom > one.pane.bottom && half.cols < one.cols && half.rows < one.rows,
    JSON.stringify([one, taller, half].map((p) => `${p.cols}x${p.rows}`)),
  );

  // What lies on a terminal in a part: its own frame over all of the part but the line of the keys, and the divider over
  // the headers.
  await js(`window.kermach.term.update(${JSON.stringify(sid)}, { color: '#7B5CD6' }).then(() => true)`);
  const marks = await settled(
    () =>
      js(`(() => {
        const pane = document.querySelector(${JSON.stringify(PANE)});
        const of = (el, part) => {
          const s = getComputedStyle(el, part);
          return { drawn: s.content !== 'none' && s.display !== 'none', z: Number(s.zIndex),
            wide: parseFloat(s.borderTopWidth), line: s.borderTopColor, high: parseFloat(s.height), ground: s.backgroundColor };
        };
        const accent = document.createElement('i');
        accent.style.background = 'var(--accent)';
        document.body.append(accent);
        const wanted = getComputedStyle(accent).backgroundColor;
        accent.remove();
        const others = [...document.querySelectorAll('#panes > .pane.on:not(.focus)')];
        return { tinted: pane.classList.contains('tinted'), frame: of(pane, '::before'), keys: of(pane, '::after'), accent: wanted,
          head: Number(getComputedStyle(pane.querySelector(':scope > .phead')).zIndex),
          grip: Number(getComputedStyle(document.querySelector('#panes > .lgrip')).zIndex),
          focus: pane.classList.contains('focus'), others: others.filter((x) => of(x, '::after').drawn).length };
      })()`),
    (m) => m.tinted,
  );
  check(
    'a tab with a colour of its own has its frame in this colour, over the text and the header',
    marks.tinted &&
      marks.frame.drawn &&
      marks.frame.wide > 0 &&
      marks.frame.line === 'rgb(123, 92, 214)' &&
      marks.frame.z > marks.head,
    JSON.stringify(marks.frame),
  );
  check(
    'the part that has the keys, and only it, has the line of the accent, over its header and its own frame',
    marks.focus &&
      marks.keys.drawn &&
      marks.keys.high > 0 &&
      marks.keys.ground === marks.accent &&
      marks.keys.z > marks.frame.z &&
      marks.keys.z > marks.head &&
      marks.others === 0,
    JSON.stringify(marks),
  );
  check(
    'the divider of the parts is over their headers and under the frame of a colour',
    marks.grip > marks.head && marks.grip < marks.frame.z,
    JSON.stringify({ grip: marks.grip, head: marks.head, frame: marks.frame.z }),
  );
  const border = await js(`(() => {
    const frame = document.getElementById('project-frame');
    const wide = Math.floor(parseFloat(getComputedStyle(frame).borderTopWidth));
    const under = ['title', 'side', 'center', 'bottom'].filter((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return r.left < wide - 0.5 || r.top < wide - 0.5 || r.right > innerWidth - wide + 0.5 || r.bottom > innerHeight - wide + 0.5;
    });
    return { wide, under };
  })()`);
  check(
    'the frame of the project is seen on all four sides: no part of the window is under it',
    border.wide >= 1 && border.under.length === 0,
    JSON.stringify(border),
  );

  // The row of a tab that waits for an answer: a bolder name and words in the colour of waiting, no background of its own.
  // The class and the words come from the state (renderer-project-tab-rows.test.mts holds that); here they are put for the moment
  // of the reading, as `mac` above, because a tab that waits calls the person. The second shell takes the screen, so the row of
  // the first has no background by right.
  await lay('k:one');
  await pick(w, 'addShell');
  const second = await settled(
    () => js("document.querySelector('#panes > .pane.on:not(.page)')?.dataset.sid || ''"),
    (x) => x !== '' && x !== sid,
  );
  const ROWS = `(() => {
    const line = document.createElement('i');
    line.style.color = 'var(--need)';
    document.body.append(line);
    const need = getComputedStyle(line).color;
    line.remove();
    const of = (sid) => {
      const row = document.querySelector('#list > .term[data-sid="' + sid + '"]');
      if (!row) return null;
      const read = () => {
        const s = getComputedStyle(row);
        return { ground: s.backgroundColor + ' ' + s.backgroundImage, name: getComputedStyle(row.querySelector('.name')).fontWeight,
          words: getComputedStyle(row.querySelector('.st')).color };
      };
      const st = row.querySelector('.st');
      const now = { on: row.classList.contains('on'), seen: row.getClientRects().length > 0,
        had: row.classList.contains('bold') || st.hasAttribute('data-tone') };
      const calm = read();
      row.classList.add('bold');
      st.setAttribute('data-tone', 'loud');
      st.style.setProperty('--c', 'var(--need)');
      const waits = read();
      row.classList.remove('bold');
      st.removeAttribute('data-tone');
      st.style.removeProperty('--c');
      return { ...now, calm, waits };
    };
    const light = document.documentElement.dataset.mode === 'light';
    return { need: light ? getComputedStyle(document.body).color : need, other: of(${JSON.stringify(sid)}), open: of(${JSON.stringify(second)}) };
  })()`;
  const PLAIN = 'rgba(0, 0, 0, 0) none';
  const rows = await settled(
    () => js(ROWS),
    (r) => !!r.open?.on && !!r.other && !r.other.on && r.other.calm.ground === PLAIN,
  );
  const both = [rows.other, rows.open];
  check(
    'the rows of two tabs are in the list, one of them open; one that does not wait has no background when it is not open',
    both.every((r) => r && r.seen && !r.had) &&
      !rows.other.on &&
      rows.open.on &&
      rows.other.calm.ground === PLAIN &&
      rows.open.calm.ground !== PLAIN,
    JSON.stringify(rows),
  );
  check(
    'a row that waits for an answer has no background of its own',
    both.every((r) => r && r.waits.ground === r.calm.ground),
    JSON.stringify(rows),
  );
  check(
    'the words of a row that waits for an answer have the colour of waiting, in Light the colour of the text',
    both.every((r) => r && r.waits.words === rows.need && r.calm.words !== rows.need),
    JSON.stringify(rows),
  );
  check(
    'a row that waits for an answer has a bolder name',
    both.every((r) => r && Number(r.waits.name) > Number(r.calm.name)),
    JSON.stringify(rows),
  );

  // An empty part with the tabs that are not in view, made too low for them: in the middle they would begin over the top of
  // the part, where no scrolling goes. A third shell takes the place of the second, and the first, closed, leaves its part
  // empty. The second, put into that part by its button, takes the keys from the third.
  await lay('k:cols2');
  await pick(w, 'addShell');
  const third = await settled(
    () => js("document.querySelector('#panes > .pane.on.focus:not(.page)')?.dataset.sid || ''"),
    (x) => x !== '' && x !== sid && x !== second,
  );
  await js(`window.KermachTermClose(${JSON.stringify(sid)}, true)`);
  const PICK = `#panes > .lslot button[data-sid="${second}"]`;
  await until(() => js(`!!document.querySelector(${JSON.stringify(PICK)})`));
  const slot = await js(`(() => {
    const el = document.querySelector('#panes > .lslot');
    if (!el || el.children.length < 2) return null;
    const read = () => {
      const [at, first, last] = [el, el.firstElementChild, el.lastElementChild].map((x) => x.getBoundingClientRect());
      return { over: first.top - at.top, under: at.bottom - last.bottom, wide: el.clientWidth, needs: el.scrollWidth };
    };
    const roomy = read();
    // The width of a part in a small window with both panels open.
    const full = el.style.width;
    el.style.width = '200px';
    const narrow = read();
    el.style.width = full;
    const was = el.style.height;
    el.style.height = '40px';
    el.scrollTop = 0;
    const top = read();
    el.scrollTop = el.scrollHeight;
    const end = read();
    el.scrollTop = 0;
    el.style.height = was;
    return { roomy, narrow, top, end };
  })()`);
  const inTheMiddle = (x) => x.over > 40 && Math.abs(x.over - x.under) < 1.5 && x.needs <= x.wide;
  check(
    'an empty part has its question and tabs in the middle, in a narrow one too, with nothing to scroll sideways, and when it is too low for them it is scrolled from the first to the last',
    !!slot &&
      inTheMiddle(slot.roomy) &&
      inTheMiddle(slot.narrow) &&
      slot.top.over >= 0 &&
      slot.top.under < 0 &&
      slot.end.under >= 0,
    JSON.stringify(slot),
  );
  await press(w, PICK);
  const left = await settled(
    () => js(around(`#panes > .pane.on[data-sid="${third}"]`)),
    (a) => !!a && !a.focus,
  );
  check(
    'a terminal in the part without the keys has nothing drawn around it, nor the line of the keys',
    bare(left) && !left.focus && left.after === 'none',
    JSON.stringify(left),
  );
  for (const x of [third, second]) if (x) await js(`window.KermachTermClose(${JSON.stringify(x)}, true)`);
  await until(async () => (await js('window.KermachTermTabs()')).length === 0);
  c.close();
};

const run = async () => {
  try {
    let w = null;
    let s = null;
    /** The items of the menu "New tab", read from it as it opens. */
    let adds = [];
    // The plugins load one tag after another, and the first list of the terminals waits for them at most 500 ms (t277).
    // So the frame is read once all that the checks below read is there: the rows of Roadmap, Files and History, the
    // strip of Frame and three items of the plugins in "+". A page whose plugins never come fails those checks after the same 20 s.
    const items = pluginItems();
    const theirs = (x) =>
      x.grip === 'project-frame-grip' &&
      ['plugin-roadmap', 'plugin-files', 'plugin-history'].every((id) => (x.rows || []).includes(`sideFoot ${id}`));
    for (
      let i = 0;
      i < 80 && !(s && s.ready && s.name && theirs(s) && adds.filter((x) => items.includes(x.id)).length >= 3);
      i++
    ) {
      await sleep(250);
      w = wins().find((x) => x.webContents.getURL().split(/[?#]/)[0] === PAGE && !x.webContents.isLoading());
      if (w) s = await w.webContents.executeJavaScript(FRAME).catch((e) => ({ failed: String(e) }));
      if (w && s.ready && theirs(s)) adds = await w.webContents.executeJavaScript(newTabMenu.items).catch(() => []);
    }
    if (w)
      atStart = await w.webContents.executeJavaScript(`(() => {
        const { clientWidth: width, clientHeight: height } = document.getElementById('panes');
        return { width, height, bottomLine: document.getElementById('bottom').offsetHeight };
      })()`);
    check('the project window loads dist/project.html and sets data-ready', !!(s && s.ready), JSON.stringify(s));
    if (!s || !s.ready) return done();
    const { ids: want, nav: sections } = legacyIds();
    check('the record has the ids of the frame', want.length > 40 && want.includes('sideFoot'), `${want.length}`);
    check(
      'the record has the five sections of the header, in their order',
      sections.join() === 'hdrProjects,hdrDash,hdrTasks,hdrAuto,hdrSet',
      sections.join(),
    );
    // The items of the agents are those of the computer (its PATH, ~/.claude/agents), and that of the key its settings:
    // they are not compared.
    check('the plugins have items of "+" the check knows', items.length >= 3, items.join());
    // The id of "More ›" is new: its menu stands under it.
    const ids = s.ids.filter((id) => id !== 'emptyMore');
    const beside = adds.filter((x) => x.in === 'addPages').map((x) => x.id);
    const own = adds.filter((x) => !x.in && !x.id.startsWith('addAgent-') && x.id !== 'addAgents').map((x) => x.id);
    check(
      'the menu "New tab" has its items in their order, "Browser" by itself and the other items of the plugins beside "Another page" (t1121, d177)',
      own.filter((id) => id !== 'addCredits').join() ===
        'addClaude,addCodex,addShell,addBrowser,addPages,addCompanion,addClaudeBypass,addAgentsDlg' &&
        beside.join() === 'addMarkdownNew,addMarkdownOpen,addPrompts,addGitMulti' &&
        beside.every((id) => items.includes(id)),
      JSON.stringify({ own, beside }),
    );
    const missing = want.filter((id) => !ids.includes(id));
    const extra = ids.filter((id) => !want.includes(id));
    check(
      'the ids of the page are the recorded ones of the legacy page but those of D-100 and D-103, in their order',
      JSON.stringify(ids) === JSON.stringify(want),
      `missing: ${missing.join(',') || 'none'}; extra: ${extra.join(',') || 'none'}`,
    );
    check('#panes is in #center in #main', s.inPanes);
    // P7: the section "Projects" is main's live `projects:rail`: the projects of this data folder, this window's row marked.
    const railNow = () =>
      w.webContents.executeJavaScript(`(() => {
        const rows = [...document.querySelectorAll('#sideProjList .prow')];
        return { rows: rows.length, on: rows.filter((r) => r.classList.contains('on')).map((r) => r.title),
          cap: (document.querySelector('#sideProjCap .tx') || {}).textContent || '' };
      })()`);
    let rail = await railNow();
    for (let i = 0; i < 40 && !rail.rows; i++) {
      await sleep(100);
      rail = await railNow();
    }
    check(
      'P7: the section "Projects" has the projects of main, the row of this window marked, with the number of its tabs in its hint',
      rail.rows >= 1 && rail.on.length === 1 && /: \d+ \(/.test(rail.on[0]) && rail.cap.endsWith(`, ${rail.rows}`),
      JSON.stringify(rail),
    );
    check('the drag strip of the Frame plugin is just before #title (t761)', s.grip === 'project-frame-grip', s.grip);
    check('the menu "New tab" is not in the page until it is open (#adds)', s.addsBox === 0, `${s.addsBox}`);
    check('the title is there', s.title && s.title.h > 0, JSON.stringify(s.title));
    check(
      'the terminals have a place, the right panel is hidden',
      s.panes && s.panes.w > 200 && s.panes.h > 100 && s.right && s.right.display === 'none',
      JSON.stringify({ panes: s.panes, right: s.right }),
    );
    check(
      'the title has the name of the project',
      s.name === path.basename(String(process.env.SMOKE_PROJECT)),
      JSON.stringify(s.name),
    );
    // This run starts straight in the project, and the Projects window was never opened: the menu of the project still
    // knows whether the change history can be turned on.
    const history = await w.webContents.executeJavaScript(`(async () => {
      const id = (await kermach.project.info()).id;
      const can = await kermach.projects.canHistory(id).catch((e) => String(e));
      const from = document.getElementById('sideName').getBoundingClientRect();
      document.getElementById('sideName').dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: from.left + 4, clientY: from.top + 4 }),
      );
      let item = null;
      for (let i = 0; i < 50 && !item; i++) {
        await new Promise((r) => setTimeout(r, 100));
        item = document.querySelector('.dlg-menu [data-id="history"]');
      }
      const seen = !!item && item.offsetWidth > 0;
      if (item) item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 300));
      return { can, seen, left: !!document.querySelector('.dlg-menu') };
    })()`);
    check(
      'started with --project, the menu of the project has "Turn on change history"',
      history.seen && !history.left && !!history.can && typeof history.can === 'object',
      JSON.stringify(history),
    );
    // The empty window and the menu "+" (request 9 of S7): the presses are events made in the page.
    const menu = async (js) => {
      await w.webContents.executeJavaScript(`${js}; 0`);
      await sleep(150);
      return w.webContents.executeJavaScript(MENU);
    };
    // The empty window comes after the first list, which waits for the plugins: it is waited for, at most 5 s.
    let m = await menu('0');
    for (let i = 0; i < 25 && !(m.empty && m.buttons.length); i++) m = await menu('0');
    check(
      'the empty window shows Claude, Codex, Terminal and "More ›"',
      m.empty && m.buttons.join() === 'addClaude,addCodex,addShell,more',
      JSON.stringify(m.buttons),
    );
    m = await menu("document.getElementById('newTab').click()");
    check(
      '"New tab" opens the menu under it, with every item',
      m.testid === 'project.plus' &&
        m.top &&
        m.items.includes('addClaude') &&
        m.menu.top > m.newTab.bottom &&
        m.menu.left === m.newTab.left &&
        m.newTab.w > 0,
      JSON.stringify(m),
    );
    m = await menu("document.getElementById('newTab').click()");
    check('a second press on "New tab" closes it', m.menu === null, JSON.stringify(m));
    await menu("document.getElementById('newTab').click()");
    // What is under the hand over the terminals.
    m = await menu(`(() => {
      const r = document.getElementById('panes').getBoundingClientRect();
      const at = document.elementFromPoint(r.right - 20, r.bottom - 20);
      at.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    })()`);
    check('a press outside closes it', m.menu === null, JSON.stringify(m));
    m = await menu("document.querySelector('#emptyBtns [data-for=more]').click()");
    check(
      '"More ›" opens it under itself, without Claude, Codex and Terminal',
      !!m.menu &&
        m.top &&
        m.items.includes('addBrowser') &&
        !['addClaude', 'addCodex', 'addShell'].some((id) => m.items.includes(id)) &&
        (m.menu.top > m.more.bottom || m.menu.bottom < m.more.top),
      JSON.stringify(m),
    );
    m = await menu(
      "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))",
    );
    check('Esc closes it', m.menu === null, JSON.stringify(m));
    for (let i = 0; i < 20 && !icons.length; i++) await sleep(250);
    check(
      'the icon of the window goes to main as a PNG (win:icon)',
      icons.length >= 1 && icons.every((png) => png.startsWith('data:image/png;base64,') && png.length > 200),
      `${icons.length} sent, ${icons.map((png) => `${png.slice(0, 22)}… ${png.length}`).join(', ')}`,
    );
    await layoutProbe(w);
    // The built-in plugins (request 16 of S7): the window loads their tags and gives them their hosts.
    const journal = () => {
      try {
        return fs.readFileSync(path.join(String(process.env.SMOKE_DATA), 'logs', 'main.log'), 'utf8').split(/\r?\n/);
      } catch {
        return [];
      }
    };
    const plugged = journal().filter((l) => /плагин |kermachPlugin|список плагинов/.test(l));
    lines.push(
      `info the journal of the plugins: ${plugged.map((l) => l.replace(/^.*?(плагин |kermachPlugin|список)/, '$1')).join(' | ')}`,
    );
    const bad = (list) => list.filter((l) => /ошибка|не загрузился|не включён|пропущен|не получен/.test(l));
    check('the journal has no error of a plugin', bad(plugged).length === 0, bad(plugged).join(' | ').slice(0, 400));
    // The browser's window part (request 16б of S7): its tag first, and KermachBrowser started with its host.
    // Only the tag of a plugin counts, its window.js: a plugin that has run puts in tags for more of its own files.
    const br = await w.webContents.executeJavaScript(`(() => ({
      first: (document.querySelector('script[src*="/plugins/"][src$="/window.js"]') || {}).src || '',
      tabs: typeof window.KermachBrowserTabs,
    }))()`);
    check(
      "§6.4: the browser's tag goes in first and the browser starts (its KermachBrowserTabs is on the page)",
      br.first.endsWith('/plugins/browser/window.js') &&
        br.tabs === 'function' &&
        plugged.some((l) => l.endsWith('плагин browser: включён')),
      JSON.stringify(br),
    );
    check(
      'Roadmap, Files and History loaded and started',
      ['roadmap', 'files', 'history'].every(
        (id) =>
          plugged.some((l) => l.endsWith(`плагин ${id}: загружен`)) &&
          plugged.some((l) => l.endsWith(`плагин ${id}: включён`)),
      ),
    );
    check(
      'their rows are in the bottom of the left panel',
      ['plugin-roadmap', 'plugin-files', 'plugin-history'].every((id) => s.rows.includes(`sideFoot ${id}`)),
      s.rows.join(','),
    );
    // P12: the two parts of the page in the bottom line come at the first list; Git and Limits put in theirs when they start.
    // No terminal and no tab: both are hidden. Where the parts stand on the screen: plugin-parts.cjs.
    for (let i = 0; i < 80; i++) {
      if (await w.webContents.executeJavaScript("document.getElementById('bottom').children.length === 5")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const line = await w.webContents.executeJavaScript(`(() => {
      const b = document.getElementById('bottom');
      const kids = [...b.children];
      return { ids: kids.map((c) => c.id).sort().join(' '), seen: kids.filter((c) => !c.hidden).map((c) => c.id), hidden: b.hidden, role: b.getAttribute('role'), waiting: document.body.classList.contains('waiting') };
    })()`);
    check(
      'P12: #bottom is a toolbar with "N need you", the cache, Git, Limits and its "continue"; the first two are hidden with no terminal, and the line is hidden when nothing in it is seen',
      line.ids === 'cacheLeft needYou plugin-git plugin-limits plugin-limits-continue' &&
        !line.seen.includes('needYou') &&
        !line.seen.includes('cacheLeft') &&
        line.hidden === !line.seen.length &&
        line.role === 'toolbar' &&
        line.waiting === false,
      JSON.stringify(line),
    );
    // P8: the sections of the header in their order; Tasks and Automations follow the rows of their plugins in the
    // hidden #sideFoot. With no row of Tasks, a row is put there as its plugin does: the section gets its text and dot,
    // and a press on the section is a press on the row.
    const nav = () =>
      w.webContents.executeJavaScript(`(() => {
        const n = document.getElementById('hdrNav');
        const at = (id) => { const e = document.getElementById(id); return e && { text: e.textContent.replace(/\\s+/g, ' ').trim(), hidden: e.hidden, seen: e.offsetWidth > 0, dot: !!e.querySelector('.dot') }; };
        return { ids: [...n.children].map((c) => c.id), foot: document.getElementById('sideFoot').offsetWidth === 0, row: !!document.getElementById('plugin-tasks'),
          projects: at('hdrProjects'), dash: at('hdrDash'), tasks: at('hdrTasks'), auto: at('hdrAuto'), set: at('hdrSet') };
      })()`);
    const head = await nav();
    check(
      'P8: #hdrNav has Projects, Dashboard, Tasks, Automations, Settings in this order; in the frame (Kermach, Termius) #sideFoot is not seen and Projects, Dashboard and Settings are',
      head.ids.join(',') === 'hdrProjects,hdrDash,hdrTasks,hdrAuto,hdrSet' &&
        (!['kermach', 'termius'].includes(s.ui) ||
          (head.foot && head.projects.seen && head.dash.seen && head.set.seen)) &&
        (head.row || head.tasks.hidden),
      JSON.stringify(head),
    );
    // The row of Tasks: that of its plugin, or one put there as the plugin does when it is off. A dot of a new result is
    // added to it; a press on the section is counted on the row before its plugin gets it (and the plugin does not).
    const put = !head.row;
    const rowText = await w.webContents.executeJavaScript(`(() => {
      let r = document.getElementById('plugin-tasks');
      if (!r) {
        r = document.createElement('div');
        r.id = 'plugin-tasks';
        r.innerHTML = 'Tasks <b>3</b>';
        document.getElementById('sideFoot').appendChild(r);
      }
      const d = document.createElement('span');
      d.className = 'dot';
      d.id = 'p8dot';
      r.appendChild(d);
      window.__p8 = 0;
      window.__p8on = (e) => { window.__p8++; e.stopImmediatePropagation(); };
      r.addEventListener('click', window.__p8on, true);
      return r.textContent.replace(/\\s+/g, ' ').trim();
    })()`);
    await sleep(300);
    const got = await nav();
    await w.webContents.executeJavaScript(`document.getElementById('hdrTasks').click(); 0`);
    await sleep(200);
    const pressed = await w.webContents.executeJavaScript(`window.__p8`);
    await w.webContents.executeJavaScript(`(() => {
      const r = document.getElementById('plugin-tasks');
      r.removeEventListener('click', window.__p8on, true);
      document.getElementById('p8dot').remove();
      r.hidden = true;
      return 0;
    })()`);
    await sleep(300);
    const gone = await nav();
    await w.webContents.executeJavaScript(
      put
        ? `document.getElementById('plugin-tasks').remove(); 0`
        : `document.getElementById('plugin-tasks').hidden = false; 0`,
    );
    check(
      `P8: the row of Tasks in #sideFoot (${put ? 'put by the check' : 'of its plugin'}) makes the section with its text and dot, a press on the section presses the row, and the section is hidden with the row`,
      !!rowText &&
        got.tasks.text === rowText &&
        got.tasks.dot &&
        !got.tasks.hidden &&
        pressed === 1 &&
        gone.tasks.hidden,
      JSON.stringify({ rowText, got: got.tasks, pressed, gone: gone.tasks }),
    );
    const was = journal().length;
    for (const id of ['plugin-files', 'plugin-roadmap', 'plugin-history']) {
      await w.webContents.executeJavaScript(`document.getElementById(${JSON.stringify(id)}).click(); 0`);
      await sleep(300);
    }
    const after = journal()
      .slice(was)
      .filter((l) => /плагин |kermachPlugin/.test(l));
    check(
      'a press on the rows of Files, Roadmap and History writes no error',
      bad(after).length === 0,
      bad(after).join(' | ').slice(0, 400),
    );
    await pageProbe(w);
    await markdownProbe(w);
    await presetProbe(w);
    await siteProbe(w);
    await sizeProbe(w);
    await frameProbe(w);
    // kermach tab list and kermach tab close, as main calls them through executeJavaScript (plugins/browser/cli.js:1063,
    // :1070, :1112): the window has no tab, so the list is empty and a sid it has not got is refused with code 4, as on the
    // legacy page (project-page.js:1157).
    const cliTabs = await w.webContents.executeJavaScript('window.KermachTermTabs()');
    check(
      'KermachTermTabs() of a window without tabs is an empty list',
      Array.isArray(cliTabs) && cliTabs.length === 0,
      JSON.stringify(cliTabs),
    );
    const cliClose = await w.webContents.executeJavaScript("window.KermachTermClose('nope', false)");
    check(
      'KermachTermClose of a tab the window has not got is the error with code 4',
      cliClose &&
        cliClose.code === 4 &&
        cliClose.error === 'нет вкладки nope в окне проекта — номера печатает kermach tab list',
      JSON.stringify(cliClose),
    );
    if (process.env.SMOKE_SAY_ERROR) await w.webContents.executeJavaScript("console.error('a made-up error'); 0");
    await sleep(100);
    check('no error or warning in the console of the page', said.length === 0, said.join(' | ').slice(0, 400));
    check(
      'no window is visible',
      wins().every((x) => !x.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};

app.whenReady().then(run);
process.argv.push('--project', String(process.env.SMOKE_PROJECT));
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
