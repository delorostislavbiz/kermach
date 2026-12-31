// What only a live window shows of the new project page (Migration 05 S7): a site tab with a real page in it, an agent
// that a plugin shows beside its page, a plugin whose item of "+" throws, a first list that main refuses. Started
// as project-next.cjs, on its own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/live-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_NODE, SMOKE_PHASE)
// - No real agent is started: the tab "agent" is made through the daemon of this run with the kind `claude` and a script of
//   node as its program, which keeps what it gets in a file. Main knows an agent that takes pictures by the kind.
// - The site is a page of this process on 127.0.0.1. The presses in it and the keys go to its own webContents, as the
//   system gives them to a page that has the focus; the page of the window sees only that the focus came into the site.
// - A tab is carried and closed in the list on the left.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = String(process.env.SMOKE_OUT);
const DATA = String(process.env.SMOKE_DATA);
const PROJECT = String(process.env.SMOKE_PROJECT);
const PHASE = String(process.env.SMOKE_PHASE);
const lines = [];
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
/** Ends the programs of the tabs of this run; set when there are any. */
let endTabs = async () => {};
const done = async () => {
  await endTabs().catch((e) => check('the programs of the tabs are ended', false, String(e)));
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  void done();
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const newTabMenu = require('./new-tab.cjs');
const guard = require('../guard.cjs');
const { taken, stillRunning } = require('./tab-ends.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: DATA }, 'live-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { app, BrowserWindow, ipcMain, webContents } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
/** The answer of main to the first list of a window, instead of its own; null: its own. */
let refusal = null;
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (ch, fn) =>
  handle(
    ch,
    ch === 'term:list'
      ? (e, ...args) => {
          const said = args[0] && args[0].open ? refusal : null;
          return said ? { error: said } : fn(e, ...args);
        }
      : fn,
  );
const PAGE = 'kermach-app://app/renderer/dist/project.html';
/** The errors and warnings in the console of the page. */
const said = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    if (wc.getURL().split(/[?#]/)[0] === PAGE && ['error', 'warning'].includes(String(ev.level)))
      said.push(`${ev.level}: ${ev.message}`);
  });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks until the answer is true, 8 s at most; the last answer. */
const until = async (ask, tries = 80) => {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await Promise.resolve()
      .then(ask)
      .catch(() => undefined);
    if (last) return last;
    await sleep(100);
  }
  return last;
};
/** What `read` gives once it is as wanted, or what it still is after the same time, for the words of a red check. */
const settled = async (read, wanted) => {
  let got = await read();
  await until(async () => wanted((got = await read())));
  return got;
};
const mainLog = () => fs.readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8').split(/\r?\n/);
/** The site tabs as main keeps them for the next start. */
const siteTabs = () => {
  try {
    const dir = path.join(DATA, 'tabs');
    const file = fs.readdirSync(dir).find((n) => n.endsWith('.browser.json'));
    return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).tabs;
  } catch {
    return [];
  }
};

/** The window, its page and what a hand does in it. */
const openWindow = async () => {
  const w = await until(async () => {
    const x = BrowserWindow.getAllWindows().find(
      (one) => !one.isDestroyed() && one.webContents.getURL().split(/[?#]/)[0] === PAGE && !one.webContents.isLoading(),
    );
    // The browser puts its item in "+" once main gave it its tabs: the last thing the checks below need.
    return x && (await x.webContents.executeJavaScript(newTabMenu.ready)) && x;
  }, 300);
  if (!w) return null;
  const wc = w.webContents;
  // The window is never shown, so the system gives it no focus, and a page without it tells no `focusin`. The page is told it
  // has the focus; what takes it inside the page is as in a window on the screen.
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  const js = (code) => wc.executeJavaScript(code);
  const press = (selector) =>
    js(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.click(); return !!el; })()`,
    );
  /** An item of the menu "New tab". */
  const pick = (id) => js(newTabMenu.choose(id));
  /** The middle of an element in the points of the input events; null when it has no size. */
  const middle = async (selector) => {
    const r = await js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return b.width && b.height ? { x: b.left + b.width / 2, y: b.top + b.height / 2, h: b.height } : null;
    })()`);
    const zoom = wc.getZoomFactor();
    return r && { x: Math.round(r.x * zoom), y: Math.round(r.y * zoom), h: Math.round(r.h * zoom) };
  };
  const mouse = (type, { x, y }) =>
    wc.sendInputEvent({
      type,
      x,
      y,
      button: 'left',
      clickCount: type === 'mouseMove' ? 0 : 1,
      modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'],
    });
  /** A press with the mouse in the middle of an element; false when there is nothing to press. */
  const hit = async (selector) => {
    const at = await middle(selector);
    if (!at) return false;
    mouse('mouseDown', at);
    mouse('mouseUp', at);
    return true;
  };
  const layout = () => js('window.kermach.layout.get()');
  const columns = async () => {
    await press('#layoutBtn');
    await until(() => press('.dlg-menu .item[data-id="k:cols2"]'));
    return until(() => js("document.getElementById('panes').classList.contains('split')"));
  };
  return { w, wc, js, press, pick, middle, mouse, hit, layout, columns };
};

/** The daemon of this run, and tabs made through it: `name` is the title, `kind` the kind main knows it by. */
const daemon = async () => {
  const client = require(path.join(ROOT, 'daemon', 'client.js'));
  const c = await until(() => client.connect({ log: () => {} }), 150);
  if (!c) return null;
  guard.guardClient(c, process.env.KERMACH_PIPE);
  const made = [];
  endTabs = async () => {
    for (const t of made) await c.request('kill', { sid: t.sid }).catch(() => {});
    await until(() => !made.some((t) => taken(t.pid)), 100);
    const { alive, others } = await stillRunning(made);
    if (others.length)
      lines.push(`info another program has the number of an ended tab: ${others.map((t) => t.pid).join()}`);
    check('the programs of the tabs have ended', !alive.length, alive.map((t) => t.pid).join());
  };
  /** The program of a tab keeps all it gets in `<name>.got`; at Enter its title says that it works, as the title of Claude. */
  const got = (name) => {
    try {
      return fs.readFileSync(path.join(PROJECT, `${name}.got`), 'utf8');
    } catch {
      return '';
    }
  };
  const tab = async (name, kind, more = {}) => {
    const program = `process.stdin.setRawMode(true);process.stdin.on('data',(d)=>require('fs').appendFileSync(${JSON.stringify(`${name}.got`)},d));process.stdin.on('data',(d)=>{if(String(d).includes('\\r'))process.stdout.write('\\x1b]0;\\u25d0 agent\\x07')});console.log('ready')`;
    const from = Date.now();
    const r = await c.request('create', {
      kind,
      meta: { kind },
      file: String(process.env.SMOKE_NODE),
      args: ['-e', program],
      cwd: PROJECT,
      project: PROJECT,
      cols: 100,
      rows: 30,
      title: name,
      ...more,
    });
    made.push({ sid: r.session.sid, pid: r.session.pid, from, to: Date.now() });
    await until(async () => String((await c.request('read', { sid: r.session.sid })).text).includes('ready'));
    return r.session.sid;
  };
  return { c, tab, got };
};

const site = async () => {
  const p = await openWindow();
  check('the project window is open, with the item of Browser in "New tab"', !!p);
  if (!p) return;
  const d = await daemon();
  check('the daemon answers on the pipe of this run', !!d);
  if (!d) return;
  const { js, press, pick, hit, layout } = p;
  const shell = await d.tab('shell', 'shell');
  await until(() => js(`!!document.querySelector('#panes > .pane.on[data-sid="${shell}"] .xterm')`));
  check('"2 columns" with the shell in the first part', await p.columns());
  // The second part gets the focus, and the site tab goes there.
  await until(async () => (await hit('#panes > .lslot')) && (await layout()).focus === 1);
  const COLOR = [18, 52, 86];
  const html = `<title>site</title><style>html{background:rgb(${COLOR})}input{position:fixed;inset:0;width:100%;height:100%;opacity:0}</style><input>`;
  let asked = false;
  const server = require('http').createServer((_q, res) => {
    asked = true;
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  await pick('addBrowser');
  await until(() => js("!!document.querySelector('#panes > .pane.page .bbar input')"));
  await js(`(() => {
    const i = document.querySelector('#panes > .pane.page .bbar input');
    i.value = ${JSON.stringify(url)};
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  const guests = () => webContents.getAllWebContents().filter((x) => x.getType() === 'webview');
  // The first page of a site starts a process for it: on a slow machine that may take more than the 8 s of the other steps (#484).
  const guest = await until(() => guests().find((x) => x.getURL() === url && !x.isLoading()), 300);
  const sites = guests().map((x) => ({ address: x.getURL(), loading: x.isLoading() }));
  check('the page of the site tab has come', !!guest, JSON.stringify({ asked, sites }));
  if (!guest) return;
  const page = await js("document.querySelector('#panes > .pane.page').dataset.sid");
  // The file of the layout is written 300 ms after a change.
  const before = await settled(layout, (l) => l.parts[1]?.sid === page);
  check(
    'a site tab opens a page of 127.0.0.1 in the part that has the focus',
    before.parts[0]?.sid === shell && before.parts[1]?.sid === page && before.focus === 1,
    JSON.stringify(before),
  );

  // 1. A press inside the site. First the terminal has the focus and the keys. In this hidden window the page is not told
  // `focusin` when the site takes the focus by a press: the window has `blur` first, then the tag has `focus` (the legacy page
  // is told the same here). So the press is checked by where the keys go, and the part by a `focusin` made on the tag.
  await js(`(() => {
    window.__heard = [];
    const tell = (e) => window.__heard.push(e.type + ' ' + (e.target.tagName || 'window'));
    for (const t of ['mousedown', 'focus', 'focusin', 'blur']) window.addEventListener(t, tell, true);
  })()`);
  const at = () =>
    js(`(async () => ({
      part: (await window.kermach.layout.get()).focus,
      page: document.querySelector('#panes > .pane.page').classList.contains('focus'),
      keys: document.activeElement.tagName,
    }))()`);
  const type = (wc, key) => {
    for (const t of ['keyDown', 'char', 'keyUp']) wc.sendInputEvent({ type: t, keyCode: key });
  };
  await hit(`#panes > .pane[data-sid="${shell}"] .xterm-screen`);
  const inTerm = await settled(at, (s) => s.part === 0 && s.keys === 'TEXTAREA');
  type(p.wc, 'q');
  await until(() => d.got('shell').includes('q'));
  const typed1 = d.got('shell');
  const size = await guest.executeJavaScript('[innerWidth, innerHeight]');
  const point = { x: Math.round(size[0] / 2), y: Math.round(size[1] / 2), button: 'left', clickCount: 1 };
  guest.sendInputEvent({ type: 'mouseDown', ...point });
  guest.sendInputEvent({ type: 'mouseUp', ...point });
  const pressed = await settled(at, (s) => s.keys === 'WEBVIEW');
  // A key as the window gets it, and one as the site gets it.
  type(p.wc, 'z');
  type(guest, 'w');
  const inField = await settled(
    () => guest.executeJavaScript("document.querySelector('input').value"),
    (v) => v.includes('w'),
  );
  await sleep(500);
  const typed2 = d.got('shell');
  lines.push(`info the page heard at the press: ${await js('window.__heard.join()')}`);
  check(
    'a press inside the site gives it the focus: what is typed then comes to the site and not to the terminal, where it came before',
    inTerm.part === 0 &&
      !inTerm.page &&
      inTerm.keys === 'TEXTAREA' &&
      typed1.endsWith('q') &&
      pressed.keys === 'WEBVIEW' &&
      inField === 'w' &&
      typed2 === typed1,
    JSON.stringify({ inTerm, pressed, inField, typed1, typed2 }),
  );
  await js("document.querySelector('#panes webview').dispatchEvent(new FocusEvent('focusin', { bubbles: true })); 0");
  const inSite = await settled(at, (s) => s.part === 1 && s.page);
  check(
    'a `focusin` on the tag of the site moves the focus of the layout to its part, and the site keeps the keys',
    inSite.part === 1 && inSite.page && inSite.keys === 'WEBVIEW',
    JSON.stringify({ pressed, inSite }),
  );

  // 2. An agent out of view, and "Screenshot" of the browser: the agent takes the other part, the page stays.
  const agent = await d.tab('agent', 'claude');
  await until(() => js(`!!document.querySelector('#panes > .pane[data-sid="${agent}"] .xterm')`));
  const out = await js(`document.querySelector('#panes > .pane[data-sid="${agent}"]').classList.contains('on')`);
  await press('#panes > .pane.page [data-b="shot"]');
  const editor = await until(async () => {
    const x = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().endsWith('browser/editor.html'));
    return x && !x.webContents.isLoading() && x;
  });
  if (!editor)
    lines.push(
      `info no editor: ${await js("document.querySelector('.bnote').textContent")} | ${mainLog().slice(-6).join(' | ')}`,
    );
  let drawn = null;
  if (editor) {
    drawn = await until(() =>
      editor.webContents.executeJavaScript(`(() => {
        const v = document.getElementById('view');
        if (document.getElementById('send').disabled || v.width < 50) return null;
        return [...v.getContext('2d').getImageData(Math.round(v.width / 2), Math.round(v.height / 2), 1, 1).data].slice(0, 3);
      })()`),
    );
    await editor.webContents.executeJavaScript("document.getElementById('send').click(); 0");
  }
  await until(() => d.got('agent').includes('.png'));
  // The path comes in the brackets of a paste, ESC [ 200 ~ and ESC [ 201 ~, if the terminal has them on.
  const file =
    d
      .got('agent')
      .split(String.fromCharCode(27))
      .map((x) => x.replace(/^\[20[01]~/, '').trim())
      .find((x) => x.endsWith('.png')) ?? '';
  const picture = file ? electron.nativeImage.createFromPath(file).getSize() : null;
  const seen = await settled(
    () =>
      js(`(async () => ({
        parts: (await window.kermach.layout.get()).parts.map((k) => k && k.sid),
        focus: (await window.kermach.layout.get()).focus,
        on: [...document.querySelectorAll('#panes > .pane.on')].map((x) => x.dataset.sid).sort(),
      }))()`),
    (s) => s.parts[0] === agent && s.on.length === 2,
  );
  check(
    'a snapshot of the page goes to the agent: its path is in the terminal of the agent, the file is a picture, the page was drawn in the editor',
    !!picture &&
      picture.width > 50 &&
      Array.isArray(drawn) &&
      drawn.every((v, i) => Math.abs(v - COLOR[i]) < 8) &&
      !d.got('shell').includes('.png'),
    JSON.stringify({ editor: !!editor, drawn, picture, png: file !== '' }),
  );
  check(
    'the browser shows the agent beside its page: the agent, out of view before, has the other part and the focus, and the page stays in its own',
    out === false &&
      seen.parts.join() === [agent, page].join() &&
      seen.focus === 0 &&
      seen.on.join() === [agent, page].sort().join(),
    JSON.stringify({ out, seen, agent, page, shell }),
  );
  try {
    if (file) fs.rmSync(file);
  } catch {}

  // 3. The action of an item of "+" throws: Prompts, whose action uses `crypto.randomUUID`, which is not there for a moment.
  // The last one is the empty text after the last end of a line.
  const logged = mainLog().length - 1;
  const quiet = said.length;
  await js("Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }); 0");
  await pick('addPrompts');
  const line = await until(() =>
    mainLog()
      .slice(logged)
      .find((l) => l.includes('плагин prompts: ошибка в коде')),
  );
  await js('delete crypto.randomUUID; 0');
  check(
    'an item of "+" that throws: the journal of the program names the plugin and the line of its file',
    /плагин prompts: ошибка в коде: .*randomUUID is not a function.* \(строка \d+\)$/.test(String(line)),
    String(line).replace(/^.*?плагин/, 'плагин'),
  );
  const console1 = said.splice(quiet);
  check(
    'the console of the page has that error and no other',
    console1.length === 1 && console1[0].includes('randomUUID is not a function'),
    console1.join(' | ').slice(0, 300),
  );

  // 4. The site tab carried in the list on the left, after the throw: Browser hears the change and writes the new place of its
  // tab. A tab is carried inside its group, so Prompts, opened now without the fault, is the other page.
  const strip = () => js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");
  const rowOf = (sid) => `#list > [data-sid="${sid}"]`;
  const order0 = await strip();
  await pick('addPrompts');
  const order1 = await settled(strip, (o) => o.length === order0.length + 1);
  const prompts = order1.find((sid) => !order0.includes(sid)) ?? '';
  const pos1 = siteTabs()[0]?.pos;
  const from = await p.middle(rowOf(page));
  const to = await p.middle(rowOf(prompts));
  let marks = null;
  if (from && to) {
    const goal = { x: from.x, y: Math.round(to.y + to.h / 4) };
    p.mouse('mouseDown', from);
    for (let i = 1; i <= 6; i++) {
      await sleep(40);
      p.mouse('mouseMove', { x: from.x, y: Math.round(from.y + ((goal.y - from.y) * i) / 6) });
    }
    marks = await settled(
      () =>
        js(`({
          src: document.querySelector('${rowOf(page)}').classList.contains('drag-src'),
          after: document.querySelector('${rowOf(prompts)}').classList.contains('ins-after'),
        })`),
      (m) => m.src && m.after,
    );
    p.mouse('mouseUp', goal);
  }
  const order2 = await settled(strip, (o) => o.at(-1) === page);
  check(
    'the site tab is carried in the list with the mouse: it is taken and its place is marked, then it is the last page; the site is the same page',
    order0.length === 3 &&
      order1.join() === [...order0, prompts].join() &&
      order0.at(-1) === page &&
      !!marks &&
      marks.src &&
      marks.after &&
      order2.join() === [...order0.slice(0, -1), prompts, page].join() &&
      !guest.isDestroyed() &&
      (await guest.executeJavaScript("document.querySelector('input').value")) === inField,
    JSON.stringify({ from, to, marks, order0, order1, order2 }),
  );
  // The place of a page is its place among all the tabs, as the person put them.
  const place = (await js('window.KermachTermTabs()')).findIndex((t) => t.sid === page);
  await until(() => siteTabs()[0]?.pos === place);
  check(
    'after the throw another plugin still hears the changes: Browser has written the new place of its tab',
    place > pos1 && siteTabs().length === 1 && siteTabs()[0].pos === place,
    JSON.stringify({ pos1, place, pos: siteTabs().map((t) => t.pos) }),
  );
  await hit(`${rowOf(prompts)} [data-close]`);
  await settled(strip, (o) => !o.includes(prompts));

  // 5. The cross of the site tab, with the mouse.
  const crossed = await hit(`${rowOf(page)} [data-close]`);
  const left = await settled(strip, (o) => !o.includes(page));
  await until(() => guest.isDestroyed() && !siteTabs().length);
  const after = await settled(layout, (l) => !l.parts[1]);
  check(
    'the cross in the list closes the site tab: no tab, no pane, its page is gone, nothing of it in the file and in the layout',
    crossed &&
      left.length === 2 &&
      !(await js("!!document.querySelector('#panes > .pane.page, #panes webview')")) &&
      guest.isDestroyed() &&
      siteTabs().length === 0 &&
      after.parts.every((k) => !k || k.sid !== page),
    JSON.stringify({ crossed, left, gone: guest.isDestroyed(), file: siteTabs().length, after }),
  );
  server.close();
};

const refused = async () => {
  const p1 = await openWindow();
  check('the project window is open', !!p1);
  if (!p1) return;
  const d = await daemon();
  check('the daemon answers on the pipe of this run', !!d);
  if (!d) return;
  // "2 columns" with the focus in the second part is written; then the window opens again and main refuses its first list.
  await p1.js("window.kermach.layout.set({ v: 1, kind: 'cols2', fr: [0.5], parts: [null, null], focus: 1 })");
  refusal = 'the list is refused by the check';
  p1.wc.reload();
  await sleep(500);
  const p = await openWindow();
  check('the window opens again', !!p);
  if (!p) return;
  const { js, hit } = p;
  const errorTab = () =>
    js(`(async () => {
      const pane = document.querySelector('#panes > .pane.on:not(.page)');
      const lay = await window.kermach.layout.get();
      const box = (el) => el && Math.round(el.getBoundingClientRect().left);
      return {
        sid: pane ? pane.dataset.sid : '',
        focus: !!pane && pane.classList.contains('focus'),
        left: box(pane),
        divider: box(document.querySelector('#panes > .lgrip.v')),
        slot: [...document.querySelectorAll('#panes > .lslot')].map((x) => x.dataset.part).join(),
        parts: lay.parts,
        at: lay.focus,
      };
    })()`);
  const inPart = (s) => s.sid.startsWith('-') && s.parts[1]?.sid === s.sid && s.slot === '0';
  const e = await settled(errorTab, inPart);
  check(
    'a first list that main refuses: the "Error" tab stands in the part that has the focus, and the file of the layout has it there',
    inPart(e) && e.at === 1 && e.focus && !e.parts[0] && e.left >= e.divider,
    JSON.stringify(e),
  );

  // Tabs out of view are asked for in the empty part, each with its own icon and colour.
  refusal = null;
  const agent = await d.tab('agent', 'claude', { color: '#8C00FF', icon: 'rocket' });
  const shell = await d.tab('shell', 'shell');
  const asked = await settled(
    () =>
      js(`[...document.querySelectorAll('#panes > .lslot button')].map((b) => {
        const i = b.firstElementChild;
        const r = i.getBoundingClientRect();
        const row = document.querySelector('#list .term[data-sid="' + b.dataset.sid + '"] svg');
        return { sid: b.dataset.sid, name: b.textContent.trim(), first: i.tagName, size: [r.width, r.height].map(Math.round).join('x'),
          drawn: i.innerHTML.length > 20, like: !!row && row.innerHTML === i.innerHTML, color: b.innerHTML.toUpperCase().includes('#8C00FF') };
      })`),
    (l) => l.length === 2,
  );
  check(
    'the empty part asks for the tabs out of view, each with its icon of 14 px in its own colour before its name',
    asked.map((b) => b.sid).join() === [agent, shell].join() &&
      asked.map((b) => b.name).join() === 'agent,shell' &&
      asked.every((b) => b.drawn && b.size === '14x14') &&
      asked[0].color &&
      !asked[1].color,
    JSON.stringify(asked),
  );

  // The header of the agent in its part: the state it is in, as the daemon tells it, and the lost link.
  await hit(`#panes > .lslot button[data-sid="${agent}"]`);
  const head = () =>
    js(`(() => {
      const h = document.querySelector('#panes > .pane.on[data-sid="${agent}"] > .phead');
      return h ? { h: h.offsetHeight, name: h.querySelector('b').textContent, state: [...h.querySelectorAll('span')].map((x) => x.textContent).join(' ') } : null;
    })()`);
  // As the plugins ask for a word: the text of the code is given with its key.
  const word = (key, text) => js(`window.I18n.t(${JSON.stringify(key)}, ${JSON.stringify(text)})`);
  const none = await settled(head, (h) => !!h && h.h > 0);
  const working = `· ${await word('states.rabotaet', 'working')}`;
  const lost = `· ${await word('states.netSvyazi', 'no connection')}`;
  await d.c.request('write', { sid: agent, data: '\r' });
  const busy = await settled(head, (h) => h?.state === working);
  p.wc.send('term:lost');
  const cut = await settled(head, (h) => h?.state === lost);
  p.wc.send('term:changed');
  const back = await settled(head, (h) => h?.state === working);
  check(
    'the header of an agent in a part says its state after "·": none, working, no connection after term:lost, and working again with the next list',
    none?.h === 34 &&
      none.name === 'agent' &&
      none.state === '' &&
      busy?.state === working &&
      cut?.state === lost &&
      cut.h === 34 &&
      back?.state === working,
    JSON.stringify({ none, busy, cut, back }),
  );
};

app.whenReady().then(async () => {
  const from = Date.now();
  try {
    await (PHASE === 'live-site' ? site() : refused());
    check('no error or warning in the console of the page', said.length === 0, said.join(' | ').slice(0, 400));
    check(
      'no window is visible',
      BrowserWindow.getAllWindows().every((x) => !x.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  lines.push(`info the checks took ${Math.round((Date.now() - from) / 1000)} s`);
  await done();
});
process.argv.push('--project', PROJECT);
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
