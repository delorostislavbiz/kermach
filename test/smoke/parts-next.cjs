// The places where the new project page differed from the legacy one (Migration 05 S8, the second search for lost
// parts). Each check asks for what the legacy page of 1.3.0 did.
// Usage: electron test/smoke/parts-next.cjs     (env as in browser-views.cjs; SMOKE_PHASE: its first word names the steps)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  app,
  webContents,
  ipcMain,
  check,
  info,
  sleep,
  until,
  openWindow,
  mainLog,
  run,
  DATA,
} = require('./browser-common.cjs');

const PHASE = String(process.env.SMOKE_PHASE);
const TEMP = String(process.env.SMOKE_TEMP || '');
// The program removes old pictures in the temporary folder: it is one of this run only.
if (!TEMP || fs.realpathSync.native(os.tmpdir()).toLowerCase() !== fs.realpathSync.native(TEMP).toLowerCase()) {
  fs.writeFileSync(String(process.env.SMOKE_OUT), 'FAIL the temporary folder is not one of this run\n');
  app.exit(1);
  process.exit(1);
}
/** What the page told the daemon it looked at (`term:seen`), in order. */
const looked = [];
ipcMain.on('term:seen', (_e, a) => looked.push(a && a.sid));
/** What the page sent to the programs of the tabs. */
const typed = [];
ipcMain.on('term:write', (_e, a) => typed.push(a));
const REFUSAL = 'the list is refused by the check';
const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);

const tools = (p) => {
  const { js } = p;
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const active = () => js("document.querySelector('#list .term.on')?.dataset.sid || ''");
  const show = async (sid) => {
    await until(() => p.press(`#list .term[data-sid="${sid}"]`));
    await until(async () => (await active()) === sid);
    await sleep(300);
  };
  const opened = (sid) => until(() => js(`!!document.querySelector('${pane(sid)} .xterm')`));
  const focused = () =>
    js(`(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return 'body';
      const at = e.closest('#panes > .pane');
      return e.tagName + '.' + String(e.className).split(' ')[0] + (at ? ' in ' + at.dataset.sid : '');
    })()`);
  return { pane, active, show, opened, focused };
};

/** A site tab with a real page of 127.0.0.1 in it; its sid. */
const openSite = async (p) => {
  const server = require('http').createServer((_q, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<title>site</title><body style="background:#00c000"><p>site</p>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  await p.pick('addBrowser');
  await until(() => p.js("!!document.querySelector('#panes > .pane.page .bbar input')"));
  await p.js(`(() => {
    const i = document.querySelector('#panes > .pane.page .bbar input');
    i.value = ${JSON.stringify(url)};
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  await until(() =>
    webContents.getAllWebContents().find((x) => x.getType() === 'webview' && x.getURL() === url && !x.isLoading()),
  );
  await sleep(300);
  return p.js("document.querySelector('#panes > .pane.page').dataset.sid");
};

// P35: two columns, the daemon ends and a new one comes; the tab of the part without the focus has a new id.
const restart = async (p, d) => {
  const t = tools(p);
  const one = await d.tab('one', 'shell');
  const two = await d.tab('two', 'shell');
  for (const sid of [one, two]) await t.opened(sid);
  await twoParts(p, t, one, two);
  await begunAgain(p, d, one, two, 'after the restart of the daemon');
};

/** Two columns, `one` in the first part and `two` in the second, which has the focus. */
const twoParts = async (p, t, one, two) => {
  const { js, hit } = p;
  await t.show(one);
  await p.press('#layoutBtn');
  await until(() => p.press('.dlg-menu .item[data-id="k:cols2"]'));
  await until(() => js("document.getElementById('panes').classList.contains('split')"));
  const layout = () => js('window.kermach.layout.get()');
  await until(() => hit('#panes > .lslot'));
  await until(async () => (await layout()).focus === 1);
  await t.show(two);
  await sleep(800);
};

/**
 * As after a reboot: the daemon ends, the window opens and finds its tabs in the file only. Its first list starts them again, one
 * by one, and they stand in it as "connecting" under their old ids until each comes back under a new one.
 * @returns {Promise<{ c: any, listed: any }>} the client of the new daemon when all the tabs are there; null: they are not
 */
const reborn = async (p, old, sids) => {
  await old.request('shutdown', {}).catch(() => {});
  old.close();
  await sleep(2000);
  p.wc.reload();
  await sleep(500);
  const q = await openWindow();
  check('the window opens again', !!q);
  if (!q) return { c: null, listed: null };
  const client = require(path.join(__dirname, '..', '..', 'daemon', 'client.js'));
  const guard = require('../guard.cjs');
  // The new daemon is the one the program starts itself.
  let listed = null;
  const c = await until(async () => {
    const x = await client.connect({}).catch((e) => void (listed = String(e)));
    if (!x) return null;
    guard.guardClient(x, process.env.KERMACH_PIPE);
    const n = (await x.request('list', {})).sessions;
    listed = n.map((s) => ({ sid: s.sid, title: s.title, alive: s.alive, connecting: s.connecting, pid: s.pid }));
    if (n.length === sids.length && n.every((s) => !sids.includes(s.sid) && !s.connecting)) return x;
    x.close();
    return null;
  }, 200);
  return { c: c || null, listed };
};
/** The programs of a daemon that the program started itself are those of this run: the pipe is its own. */
const endDaemon = async (c) => {
  const client = require(path.join(__dirname, '..', '..', 'daemon', 'client.js'));
  const last = c || (await client.connect({}).catch(() => null));
  if (!last) return;
  if (!c) require('../guard.cjs').guardClient(last, process.env.KERMACH_PIPE);
  for (const s of (await last.request('list', {})).sessions) await last.request('kill', { sid: s.sid }).catch(() => {});
  await last.request('shutdown', {}).catch(() => {});
  last.close();
};

/** Each part has its tab, by the names, after the daemon began again. */
const begunAgain = async (p, d, one, two, when) => {
  const { js } = p;
  const layout = () => js('window.kermach.layout.get()');
  const state = async () => ({
    layout: await layout(),
    on: await js(
      "[...document.querySelectorAll('#panes > .pane.on')].map((x) => x.dataset.sid + (x.classList.contains('focus') ? ' focus' : ''))",
    ),
    slots: await js("document.querySelectorAll('#panes > .lslot').length"),
  });
  const before = await state();
  seen('P35, before', before);

  const { c, listed } = await reborn(p, d.c, [one, two]);
  try {
    info(`after the restart: ${JSON.stringify({ listed, page: await state() })}`);
    info(`main.log: ${mainLog().slice(-14).join(' | ').slice(0, 1500)}`);
    check('the new daemon has the two tabs under new ids', !!c, JSON.stringify({ one, two }));
    if (!c) return;
    await sleep(3000);
    const list = (await c.request('list', {})).sessions;
    const name = (sid) => list.find((s) => s.sid === sid)?.title || sid;
    const after = await state();
    const named = after.layout.parts.map((k) => (k && k.sid ? name(k.sid) : k));
    seen('P35, after', { ...after, named, list: list.map((s) => ({ sid: s.sid, title: s.title })) });
    check(
      `P35: ${when} each part has its tab again`,
      after.on.length === 2 && after.slots === 0 && named.join() === 'one,two',
      JSON.stringify({ before: before.layout, after: after.layout, on: after.on, slots: after.slots, named }),
    );
  } finally {
    await endDaemon(c);
  }
};

/** The tabs as they are in the file of the project, without the one of the layout. */
const tabsFile = () => {
  const dir = path.join(DATA, 'tabs');
  const name = fs.readdirSync(dir).find((n) => n.endsWith('.json') && !n.endsWith('.layout.json'));
  return name ? JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).tabs : [];
};
/**
 * A project with eight saved tabs is opened after a reboot, three times: each tab stands once in the list and in the file. In 1.5.1 the
 * window read its list while a tab was started again, and the tab was written at its place and at the end of the file.
 */
const eight = async (p, d) => {
  const names = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  let sids = [];
  for (const name of names) sids.push(await d.tab(name, 'shell'));
  // Main writes a tab of the daemon at its next list.
  check('the eight tabs are in the file', !!(await until(() => tabsFile().length === names.length)));
  let c = d.c;
  try {
    for (const time of ['first', 'second', 'third']) {
      const again = await reborn(p, c, sids);
      c = again.c;
      check(`the ${time} time all the eight tabs are started again`, !!c, JSON.stringify(again.listed));
      if (!c) {
        const rows =
          "[...document.querySelectorAll('#list .term[data-sid]')].map((x) => `${x.dataset.sid} ${x.textContent.trim()}`)";
        info(`the list: ${JSON.stringify(await p.js(rows))}`);
        info(`the file: ${JSON.stringify(tabsFile().map((x) => `${x.sid} ${x.title}`))}`);
        info(`main.log: ${mainLog().slice(-20).join(' | ').slice(0, 2500)}`);
        return;
      }
      await sleep(2000);
      const live = (await c.request('list', {})).sessions;
      sids = live.map((s) => s.sid);
      const title = (sid) => live.find((s) => s.sid === sid)?.title || sid;
      const rows = await p.js("[...document.querySelectorAll('#list .term[data-sid]')].map((x) => x.dataset.sid)");
      check(
        `the ${time} time each tab stands once in the list`,
        rows.map(title).join() === names.join(),
        rows.map(title),
      );
      const kept = tabsFile().map((x) => x.sid);
      check(
        `the ${time} time each tab stands once in the file`,
        kept.map(title).join() === names.join(),
        kept.map(title),
      );
    }
  } finally {
    await endDaemon(c);
  }
};

/** The layout as it is in the file of the project. */
const layoutFile = () => {
  const dir = path.join(DATA, 'tabs');
  const name = fs.readdirSync(dir).find((n) => n.endsWith('.layout.json'));
  return name ? path.join(dir, name) : '';
};
/** A tab dragged in the list on the left with the mouse, to the far side of the tab `to`. */
const dragged = async (p, sid, to) => {
  const at = (x) => p.middle(`#list > [data-sid="${x}"]`);
  const from = await at(sid);
  const goal = await at(to);
  const end = { x: from.x, y: goal.y + Math.round((goal.h / 2 - 4) * Math.sign(goal.y - from.y)) };
  const mouse = (type, { x, y }) =>
    p.wc.sendInputEvent({
      type,
      x,
      y,
      button: 'left',
      clickCount: type === 'mouseMove' ? 0 : 1,
      modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'],
    });
  mouse('mouseDown', from);
  for (let i = 1; i <= 6; i++) {
    mouse('mouseMove', { x: from.x, y: Math.round(from.y + ((end.y - from.y) * i) / 6) });
    await sleep(30);
  }
  mouse('mouseUp', end);
};

// P35: a tab moved in the list. The number of a terminal in the order of the person is its key in the file of the layout, and a part
// that waits for its tab may find it by the new order.
const order = async (p, d) => {
  const { js } = p;
  const t = tools(p);
  const one = await d.tab('one', 'shell');
  const two = await d.tab('two', 'shell');
  for (const sid of [one, two]) await t.opened(sid);
  const names = { [one]: 'one', [two]: 'two' };
  await twoParts(p, t, one, two);
  const inFile = () =>
    JSON.parse(fs.readFileSync(layoutFile(), 'utf8')).parts.map((k) => k && `${names[k.sid] || 'gone'} ${k.n}`);
  const inParts = async () =>
    (await js('window.kermach.layout.get()')) &&
    js(`[...document.querySelectorAll('#panes > .pane.on')].map((x) => x.dataset.sid)`);

  // The second part waits for the first terminal, which stands in the first part; with "two" before it, it is "two".
  const file = JSON.parse(fs.readFileSync(layoutFile(), 'utf8'));
  file.parts = [
    { sid: one, kind: 'shell', n: 0 },
    { sid: 'gone', kind: 'shell', n: 0 },
  ];
  file.focus = 0;
  fs.writeFileSync(layoutFile(), JSON.stringify(file));
  p.wc.reload();
  await sleep(200);
  await until(async () => (await stripNames(p, names)).join() === 'one,two', 200);
  await until(() => js("document.querySelectorAll('#panes > .lslot').length === 1"));
  const waits = { strip: await stripNames(p, names), parts: await inParts(), ms: await js('performance.now()') };
  await dragged(p, one, two);
  const moved = await until(async () => (await stripNames(p, names)).join() === 'two,one', 20);
  await sleep(300);
  const taken = { moved: !!moved, parts: await inParts(), ms: await js('performance.now()') };
  seen('P35, a part that waits', { waits, taken });
  check(
    'P35: a part that waits for its tab takes it when a tab is moved',
    waits.parts.length === 1 && taken.moved && taken.parts.length === 2,
    JSON.stringify({ waits, taken }),
  );

  const q = await openWindow();
  check('the window opens again after the reload', !!q);
  if (!q) return;
  await sleep(5500);
  await t.show(one);
  await p.press('#layoutBtn');
  await until(() => p.press('.dlg-menu .item[data-id="k:one"]'));
  await until(() => js("!document.getElementById('panes').classList.contains('split')"));
  await sleep(500);
  await twoParts(p, t, one, two);
  const before = { strip: await stripNames(p, names), file: inFile() };
  await dragged(p, before.strip[0] === 'one' ? one : two, before.strip[0] === 'one' ? two : one);
  await sleep(1500);
  const after = { strip: await stripNames(p, names), file: inFile() };
  seen('P35, the file after a move', { before, after });
  const wanted = (x) => ['one', 'two'].map((n) => `${n} ${x.strip.indexOf(n)}`).join();
  check(
    'P35: a tab moved is written to the file of the layout',
    before.strip.join() !== after.strip.join() &&
      before.file.join() === wanted(before) &&
      after.file.join() === wanted(after),
    JSON.stringify({ before, after }),
  );
  await begunAgain(p, d, one, two, 'after a move and the restart of the daemon');
};

/** A key of the tabs pressed with the focus outside a terminal and outside a site. */
const pressKey = async (p, key, ctrl = false) => {
  await p.js(`(() => {
    document.activeElement && document.activeElement.blur();
    document.body.dispatchEvent(new KeyboardEvent('keydown',
      { key: '${key}', code: '${key}', ctrlKey: ${ctrl}, bubbles: true, cancelable: true }));
  })()`);
  await sleep(500);
};
/** The list on the left as names: the titles given to the daemon, "page" for the site tab, which stands in the last group. */
const stripNames = async (p, names) =>
  (await p.js("[...document.querySelectorAll('#list .term[data-sid]')].map((x) => x.dataset.sid)")).map(
    (s) => names[s] || s,
  );
/** A tab made through the daemon once it stands in the list. */
const arrived = async (p, d, name) => {
  const sid = await d.tab(name, 'shell');
  p.wc.send('term:changed');
  await until(() => p.js(`!!document.querySelector('#list .term[data-sid="${sid}"]')`));
  await sleep(500);
  return sid;
};
const columnsOf = async (p) => {
  await p.press('#layoutBtn');
  await until(() => p.press('.dlg-menu .item[data-id="k:cols2"]'));
  await until(() => p.js("document.getElementById('panes').classList.contains('split')"));
};

// P34: the empty part with the focus stays empty when the list of terminals is read again.
const empty = async (p, d) => {
  const t = tools(p);
  const one = await arrived(p, d, 'one');
  await t.show(one);
  await columnsOf(p);
  // The terminal of the first part is fitted at a frame, about once a second in a hidden window: until then its screen
  // still lies over the empty part and takes the press.
  const fitted = await until(() =>
    p.js(`(() => {
      const width = (s) => document.querySelector(s).getBoundingClientRect().width;
      return width('#panes > .pane.on .xterm-screen') <= width('#panes > .pane.on');
    })()`),
  );
  check('P34: the terminal of the first part is fitted to its part', !!fitted);
  await until(() => p.hit('#panes > .lslot'));
  // Every state of the focus after the press, so that a focus that went away again is seen.
  const focuses = [];
  for (let i = 0; i < 20; i++) {
    const f = (await p.js('window.kermach.layout.get()'))?.focus;
    const at = await p.js(
      "[...document.querySelectorAll('#panes > .lslot')].map((x) => x.classList.contains('focus'))",
    );
    focuses.push(`${f}${at.some(Boolean) ? 's' : ''}`);
    await sleep(100);
  }
  info(`P34, the focus after the press: ${focuses.join(' ')}`);
  const state = async () => {
    const lay = await p.js('window.kermach.layout.get()');
    return {
      parts: lay.parts.map((k) => (k ? (k.sid === one ? 'one' : 'other') : null)),
      focus: lay.focus,
      slots: await p.js("document.querySelectorAll('#panes > .lslot').length"),
      active: await t.active(),
    };
  };
  const before = await state();
  await arrived(p, d, 'two');
  await sleep(1000);
  const after = await state();
  seen('P34', { before, after });
  check(
    'P34: the empty part with the focus stays empty when another tab arrives',
    before.slots === 1 && before.focus === 1 && after.slots === 1 && after.parts[1] === null && after.active === '',
    JSON.stringify({ before, after }),
  );
};

// P36: Ctrl+PgDn and Ctrl+PgUp in the frame of Kermach and Termius Dark follow the list on the left.
const step = async (p, d) => {
  const t = tools(p);
  const a = await arrived(p, d, 'a');
  await t.show(a);
  const page = await openSite(p);
  const b = await arrived(p, d, 'b');
  const names = { [a]: 'a', [page]: 'page', [b]: 'b' };
  const strip = await stripNames(p, names);
  await t.show(a);
  await pressKey(p, 'PageDown', true);
  const down = names[await t.active()];
  await t.show(a);
  await pressKey(p, 'PageUp', true);
  const up = names[await t.active()];
  const got = { ui: await p.js('document.documentElement.dataset.ui'), strip, down, up };
  seen('P36', got);
  check(
    'P36: from "a" in the list a, b, page Ctrl+PgDn goes to "b" and Ctrl+PgUp to the page',
    strip.join() === 'a,b,page' && down === 'b' && up === 'page',
    JSON.stringify(got),
  );
};

// P19: "to the background" moves the places of the site tabs and ends a choice of Ctrl+Tab.
const hide = async (p, d) => {
  const t = tools(p);
  const a = await arrived(p, d, 'a');
  await t.show(a);
  const page = await openSite(p);
  const b = await arrived(p, d, 'b');
  const c = await arrived(p, d, 'c');
  const names = { [a]: 'a', [page]: 'page', [b]: 'b', [c]: 'c' };
  const strip = await stripNames(p, names);
  await t.show(a);
  await p.js(`document.querySelector('#list .term[data-sid="${a}"]')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))`);
  const pressed = await until(() => p.press('.dlg-menu .item[data-id="hide"]'));
  await until(async () => !(await stripNames(p, names)).includes('a'));
  await sleep(800);
  const got = { strip, pressed: !!pressed, after: await stripNames(p, names), active: names[await t.active()] };
  seen('P19', got);
  check(
    'P19: after "a" of a, b, c, page went to the background the list is b, c, page and the page, the next one of the person, is open',
    strip.join() === 'a,b,c,page' && got.after.join() === 'b,c,page' && got.active === 'page',
    JSON.stringify(got),
  );
  // The choice of Ctrl+Tab is open when a tab goes to the background.
  await t.show(c);
  await t.show(b);
  await pressKey(p, 'Tab', true);
  const list = () => p.js("(() => { const x = document.querySelector('#tabSwitcher'); return !!x && !x.hidden; })()");
  const open = await list();
  const other = (await t.active()) === c ? b : c;
  await p.js(`window.kermach.term.hide('${other}')`);
  await until(async () => !(await stripNames(p, names)).includes(names[other]));
  await sleep(800);
  const still = await list();
  seen('P19, the choice', { open, still, strip: await stripNames(p, names) });
  check(
    'P19: a tab that goes to the background ends the open choice of Ctrl+Tab',
    open && !still,
    JSON.stringify({ open, still }),
  );
};

// K4: F2 does not rename a site tab.
const rename = async (p, d) => {
  const t = tools(p);
  const a = await arrived(p, d, 'a');
  await t.show(a);
  const dialog = () =>
    p.js("document.querySelector('.dlg-back')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) || ''");
  await pressKey(p, 'F2');
  const onTerminal = await dialog();
  p.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  p.wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await until(async () => !(await dialog()));
  const page = await openSite(p);
  await t.show(page);
  await pressKey(p, 'F2');
  const onPage = await dialog();
  const got = { onTerminal, onPage, active: (await t.active()) === page };
  seen('K4', got);
  check('K4: F2 on a site tab opens no dialog', !!onTerminal && got.active && onPage === '', JSON.stringify(got));
  await dialogs(p, d, t, a);
};

/**
 * The dialogs of the project window, however they are closed: the next letter goes to the program of the tab on the screen, and
 * nothing of the keys of the dialog does (divergence: D-102). The presses and the keys are those of the window.
 */
const dialogs = async (p, d, t, a) => {
  const { js, hit, wc } = p;
  const b = await arrived(p, d, 'b');
  await t.show(b);
  await t.show(a);
  /** A key as a keyboard gives it, `repeats` more while it is held. */
  const key = async (keyCode, repeats = 0, held = []) => {
    const char = keyCode === 'Return' ? '\r' : keyCode.length === 1 ? keyCode : '';
    for (let i = 0; i <= repeats; i++) {
      const modifiers = i ? [...held, 'isAutoRepeat'] : held;
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (char) wc.sendInputEvent({ type: 'char', keyCode: char, modifiers });
      await sleep(40);
    }
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: held });
    await sleep(40);
  };
  const title = () => js("document.querySelector('.dlg .dlg-title .t')?.textContent ?? ''");
  const there = async (sel) => {
    if (!(await until(() => js(`!!document.querySelector(${JSON.stringify(sel)})?.offsetParent`), 40)))
      throw new Error(`waited in vain: ${sel}`);
  };
  const byMenu = async (id) => {
    const at = await p.middle(`.term[data-sid="${a}"]`);
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x: at.x, y: at.y, button: 'right', clickCount: 1 });
    await there(`.dlg-menu .item[data-id="${id}"]`);
    await hit(`.dlg-menu .item[data-id="${id}"]`);
  };
  /** In a terminal F2 is a key of the program. */
  const byKey = async () => {
    await js('document.activeElement.blur()');
    await key('F2');
  };
  const settings = () => hit('#hdrSet');
  /** "Settings", then the window of the agents in its place. */
  const agents = async () => {
    await settings();
    await there('.dlg.set .set-nav [data-id="agt"]');
    await hit('.dlg.set .set-nav [data-id="agt"]');
    // The button moves down when the agents that were found come above it, and may be under the edge of the section.
    await there('.dlg.set .alist > :not(.wait)');
    await js("document.querySelector('.dlg.set button.open').scrollIntoView({ block: 'center' })");
    await hit('.dlg.set button.open');
    await there('.dlg:not(.set) .sec.agt');
  };
  /** The same window by "Add an agent…" of the menu "New tab": a dialog in the place of a menu. */
  const agentsByMenu = async () => {
    await hit('#newTab');
    await there('#adds [data-id="addAgentsDlg"]');
    await hit('#adds [data-id="addAgentsDlg"]');
    await there('.dlg:not(.set) .sec.agt');
  };
  const walked = new Set();
  for (const [name, open, by, how] of [
    ['the name of a tab by F2', byKey, 'Esc held down', () => key('Escape', 3)],
    ['the name of a tab by F2', byKey, 'Enter held down', () => key('Return', 3)],
    ['the name of a tab by F2', byKey, '"Cancel"', () => hit('.dlg .cancel')],
    ['the name of a tab by its menu', () => byMenu('rename'), 'the cross', () => hit('.dlg .x')],
    [
      'the name of a tab by its menu',
      () => byMenu('rename'),
      'Enter after Ctrl+Tab',
      async () => {
        await key('Tab', 0, ['control']);
        await key('Tab', 0, ['control', 'shift']);
        // The window walks its tabs there and back until Ctrl is let go. It hears that when the list of the walk is drawn.
        const walks = (on) => until(async () => (await js("!!document.querySelector('#tabSwitcher')")) === on, 40);
        const walked = await walks(true);
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
        check('Ctrl+Tab over a dialog: the list of the walk comes, and goes with Ctrl', walked && (await walks(false)));
        await key('Return');
      },
    ],
    ['the colour of a tab', () => byMenu('look'), 'Esc', () => key('Escape')],
    ['"Settings"', settings, 'Esc', () => key('Escape')],
    ['"Settings"', settings, 'the cross', () => hit('.dlg .x')],
    ['the agents in the place of "Settings"', agents, 'Esc held down', () => key('Escape', 3)],
    ['the agents in the place of "Settings"', agents, 'the cross', () => hit('.dlg .x')],
    ['the agents by the menu "New tab"', agentsByMenu, 'Esc', () => key('Escape')],
    ['the agents by the menu "New tab"', agentsByMenu, 'the cross', () => hit('.dlg .x')],
  ]) {
    await hit(`${t.pane(a)} .xterm-screen`);
    await sleep(300);
    const before = await t.focused();
    typed.length = 0;
    await open();
    const opened = !!(await until(title, 40));
    await sleep(200);
    // Tab stays inside: one back over its beginning, and forward again; once for each dialog, the whole way round.
    const inside = () => js("!!document.activeElement.closest('.dlg')");
    await key('Tab', 0, ['shift']);
    const round = [await inside()];
    await key('Tab');
    round.push(await inside());
    if (!walked.has(name)) {
      walked.add(name);
      await js('window.smokeStart = document.activeElement');
      let stops = 0;
      let out = '';
      for (let back = false; !back && !out && stops < 150; stops++) {
        await key('Tab');
        const at = await js(`(() => { const at = document.activeElement;
          return { back: at === window.smokeStart, in: !!at.closest('.dlg') && at.getClientRects().length > 0, name: at.outerHTML.slice(0, 120) }; })()`);
        back = at.back;
        if (!at.in) out = at.name;
      }
      check(`${name}: Tab goes all the way round inside it (${stops} stops)`, !out && stops < 150, out);
    }
    if (by.startsWith('Enter')) await js("document.querySelector('.dlg [data-focus]')?.focus()");
    await how();
    const gone = !!(await until(async () => !(await title()), 40));
    await sleep(300);
    const after = await t.focused();
    await key('x');
    await sleep(200);
    const heard = typed.filter(({ data }) => data !== '\x1b[I' && data !== '\x1b[O');
    const now = {
      opened,
      round,
      gone,
      back: after === before && after.includes(a),
      active: (await t.active()) === a,
      got: heard.map(({ sid, data }) => [sid === a, data]),
    };
    const want = { opened: true, round: [true, true], gone: true, back: true, active: true, got: [[true, 'x']] };
    check(
      `${name}, closed by ${by}: Tab stays inside it, and the next letter goes to the program of the tab (D-102)`,
      JSON.stringify(now) === JSON.stringify(want),
      JSON.stringify({ ...now, before, after }),
    );
  }
};

/** A program that keeps what it gets; Enter makes its title say "works", the letter `d` says "done", as Claude. */
const agentProgram = (name) =>
  `process.stdin.setRawMode(true);process.stdin.on('data',(d)=>{require('fs').appendFileSync(${JSON.stringify(`${name}.got`)},d);if(String(d).includes('\\r'))process.stdout.write('\\x1b]0;\\u25d0 agent\\x07');if(String(d)==='d')process.stdout.write('\\x1b]0;\\u2733 agent\\x07')});console.log('ready')`;

// P24: "looked at" when an agent ends.
const ends = async (p, d) => {
  const { js } = p;
  const t = tools(p);
  const agentTab = (name) => d.tab(name, 'claude', { args: ['-e', agentProgram(`${name}-${PHASE}`)] });
  const one = await agentTab('one');
  const two = await agentTab('two');
  for (const sid of [one, two]) await t.opened(sid);

  const state = async (sid) => (await d.c.request('list', {})).sessions.find((s) => s.sid === sid);
  const finish = async (sid) => {
    await d.c.request('write', { sid, data: '\r' });
    const worked = await until(async () => (await state(sid)).state === 'working');
    await sleep(700);
    looked.length = 0;
    await d.c.request('write', { sid, data: 'd' });
    const done = await until(async () => (await state(sid)).state === 'done');
    await sleep(2000);
    const s = await state(sid);
    return {
      worked: !!worked,
      done: !!done,
      looked: looked.filter((x) => x === sid).length,
      unseen: s.unseen,
      active: (await t.active()) === sid,
      hasFocus: await js('document.hasFocus()'),
    };
  };
  await t.show(one);
  await sleep(1000);
  const open = await finish(one);
  seen('P24, the open tab', open);
  check(
    'P24: an agent that ends in the open tab is told to the daemon as looked at',
    open.worked && open.done && open.active && open.looked > 0 && open.unseen === false,
    JSON.stringify(open),
  );
  const away = await finish(two);
  seen('P24, a tab not open', away);
  check(
    'P24, control: an agent that ends in a tab that is not open stays not looked at',
    away.worked && away.done && !away.active && away.looked === 0 && away.unseen === true,
    JSON.stringify(away),
  );
};

/** The menu of the tab of a terminal closed by a press outside: where the focus is then. Printed only. */
const outside = async (p, t, sid) => {
  const { js, hit, wc } = p;
  const menu = () => js("!!document.querySelector('.dlg-menu .item')");
  const [width, height] = await js('[innerWidth, innerHeight]');
  const zoom = wc.getZoomFactor();
  const places = { corner: [4, 4], middle: [Math.round((width * zoom) / 2), Math.round((height * zoom) / 2)] };
  for (const [name, [x, y]] of Object.entries(places)) {
    await hit(`${t.pane(sid)} .xterm-screen`);
    await sleep(300);
    const before = await t.focused();
    await js(`document.querySelector('#list .term[data-sid="${sid}"]')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))`);
    const open = await until(menu);
    await sleep(200);
    const during = await t.focused();
    const at = await js(`document.elementFromPoint(${x / zoom}, ${y / zoom})?.className || ''`);
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    const gone = await until(async () => !(await menu()));
    await sleep(500);
    seen(`the menu of a tab, a press outside (${name})`, {
      open: !!open,
      at,
      before,
      during,
      gone: !!gone,
      after: await t.focused(),
    });
  }
};

/**
 * P18: a document with unsaved changes asks before its tab closes. While the question is open the focus is on its button
 * "Save": an Enter must not go to the text under it. After Ctrl+Shift+W the document gets the focus back.
 */
const unsaved = async (p, t) => {
  const { js, wc } = p;
  await p.pick('addMarkdownNew');
  await until(() => js("!!document.querySelector('input.field')"));
  await js(`(() => {
    const f = document.querySelector('input.field');
    f.value = ${JSON.stringify(`${PHASE}.md`)};
    f.dispatchEvent(new Event('input', { bubbles: true }));
    f.closest('.dlg').querySelector('button.ok').click();
  })()`);
  const doc = '#panes > .pane.page.mdpane.on';
  const opened = await until(() => js(`!!document.querySelector('${doc} textarea')`));
  check('P18: a new document opens as a page tab', !!opened);
  if (!opened) return;
  await sleep(500);
  const sid = await js(`document.querySelector('${doc}').dataset.sid`);
  await js(`document.querySelector('${doc} .mdseg [data-v="edit"]').click()`);
  await js(`(() => {
    const e = document.querySelector('${doc} textarea');
    e.value = 'changed';
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.focus();
  })()`);
  await sleep(300);
  const asked = () => js("!!document.querySelector('.dlg-back button.save')");
  const text = `TEXTAREA.mded in ${sid}`;
  const by = {
    menu: async () => {
      await js(`document.querySelector('#list .term[data-sid="${sid}"]')
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))`);
      await until(() => p.press('.dlg-menu .item[data-id="close"]'));
    },
    key: () =>
      js(`document.querySelector('${doc} textarea').dispatchEvent(new KeyboardEvent('keydown',
        { key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`),
  };
  for (const how of ['menu', 'key']) {
    await js(`document.querySelector('${doc} textarea').focus()`);
    const before = await t.focused();
    await by[how]();
    const open = await until(asked);
    await sleep(500);
    const during = await t.focused();
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    const gone = await until(async () => !(await asked()));
    await sleep(500);
    const got = { before, open: !!open, during, gone: !!gone, after: await t.focused() };
    seen(`P18, the close by the ${how}`, got);
    check(
      `P18: the question about unsaved changes keeps the focus, the close by the ${how}`,
      got.before === text && got.open && got.during === 'BUTTON.ok' && got.gone,
      JSON.stringify(got),
    );
    if (how === 'key')
      check('P18: after Ctrl+Shift+W and Esc the document has the focus back', got.after === text, JSON.stringify(got));
  }
  // The menu does not ask for the focus: the tab that takes the place of the document must take it itself.
  await by.menu();
  await until(asked);
  await js("document.querySelector('.dlg-back button.drop').click()");
  const left = await until(() => js(`!document.querySelector('#list .term[data-sid="${sid}"]')`));
  await sleep(500);
  const last = { left: !!left, active: await t.active(), focus: await t.focused() };
  seen('P18, not saved', last);
  check(
    'P18: a document closed by the menu and not saved goes, and the terminal that takes its place has the focus',
    last.left && !!last.active && last.focus.endsWith(` in ${last.active}`),
    JSON.stringify(last),
  );
};

// N7, in the look with the new frame: a menu of the right panel closed without a choice. The press that opens it takes the
// focus from the terminal, and nobody but the menu gives it back (divergence: D-099). The presses and the keys are those of
// the window: a click by script leaves the focus where it is, and shows nothing.
const more = async (p, d) => {
  const { js, hit, wc } = p;
  const t = tools(p);
  const one = await d.tab('one', 'shell');
  await t.opened(one);
  await t.show(one);
  await p.press('#rightShow');
  const button = '[data-act="more"]';
  const there = await until(() => js(`!!document.querySelector('${button}')?.offsetParent`));
  const menu = () => js("[...document.querySelectorAll('.dlg-menu .item')].map((x) => x.textContent.trim())");
  const key = (keyCode) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const click = ({ x, y }, side = 'left') => {
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: side, clickCount: 1 });
  };
  const terminal = `${t.pane(one)} .xterm-screen`;
  const WAYS = {
    Esc: () => key('Escape'),
    Tab: () => key('Tab'),
    'a press outside': () => click({ x: 4, y: 4 }),
    'a press on the terminal': async () => click(await p.middle(terminal)),
  };
  /** The menu at `sel`, opened by the button `side` after work at `from` and closed by `how`; then a letter is typed. */
  const closed = async (from, sel, side, how) => {
    if (from) await hit(from);
    await sleep(300);
    const before = await t.focused();
    click(await p.middle(sel), side);
    const items = await until(async () => {
      const x = await menu();
      return x.length && x;
    });
    await sleep(200);
    const during = await t.focused();
    await WAYS[how]();
    const gone = await until(async () => !(await menu()).length);
    await sleep(300);
    const after = await t.focused();
    typed.length = 0;
    key('x');
    await sleep(200);
    // A program may ask to hear of the focus: that is not a key.
    const got = typed.filter(({ data }) => data !== '\x1b[I' && data !== '\x1b[O');
    return { items, before, during, after, gone: !!gone, got: got.map(({ sid, data }) => [sid === one, data]) };
  };
  const back = async (name, sel, side, how) => {
    const got = await closed(terminal, sel, side, how);
    seen(`N7, ${name}, ${how}`, got);
    check(
      `N7: ${name} closed by ${how} gives the focus back to the terminal, and its program gets the next letter (D-099)`,
      !!got.items &&
        got.gone &&
        got.during === 'DIV.dlg-menu' &&
        got.before.includes(one) &&
        got.after === got.before &&
        JSON.stringify(got.got) === '[[true,"x"]]',
      JSON.stringify(got),
    );
  };
  for (const how of ['Esc', 'a press outside']) await back('the menu "New tab"', '#newTab', 'left', how);
  {
    // The next letters after "Terminal" are for the new tab, not for the one before.
    const from = Date.now();
    await hit(terminal);
    await hit('#newTab');
    const item = '#adds [data-id="addShell"]';
    await until(() => js(`!!document.querySelector('${item}')`));
    await sleep(300);
    await hit(item);
    const sid = await until(async () => {
      const now = await t.active();
      return now !== one && now;
    });
    if (sid) await d.own(sid, from);
    const focus = await until(async () => {
      const now = await t.focused();
      return now.endsWith(` in ${String(sid)}`) && now;
    });
    check('"Terminal" of the menu "New tab" gives the focus to the new tab', !!sid && !!focus, await t.focused());
    if (sid) await js(`window.KermachTermClose(${JSON.stringify(sid)}, true)`);
    await until(() => js(`!document.querySelector('#list .term[data-sid="${String(sid)}"]')`));
    await t.show(one);
  }
  if (there) {
    for (const how of Object.keys(WAYS)) await back('the menu "⋯"', button, 'left', how);
    const panel = async (op, sel) => {
      await hit(`#rtabs [data-op="${op}"]`);
      return until(() => js(`!!document.querySelector('${sel}')?.offsetParent`));
    };
    // A press on a row of "Files" leaves the focus on nothing; the panel of "History" takes it itself.
    const row = '.ftree .frow';
    if (await panel('plugin-files', row)) {
      for (const how of ['Esc', 'a press outside']) await back('the menu of a row of "Files"', row, 'right', how);
      await back('the menu "⋯" of "Files"', '.fmore', 'left', 'Esc');
    } else check('N7: the panel "Files" has rows', false);
    if (await panel('plugin-history', '.hmore')) {
      for (const how of ['Esc', 'a press outside']) await back('the menu "⋯" of "History"', '.hmore', 'left', how);
      const talk = '#plugin-history-panel .it [data-do="menu"]';
      if (await until(() => js(`!!document.querySelector('${talk}')`)))
        await back('the menu of a conversation of "History"', talk, 'left', 'Esc');
      else check('N7: "History" has the conversation of this run', false);
      const field = '#plugin-history-panel input[type="text"]';
      const got = await closed(field, '.hmore', 'left', 'Esc');
      const value = await js(`document.querySelector('${field}').value`);
      seen('N7, after work in the search of "History"', { ...got, value });
      check(
        'N7: a menu opened after work in the search of "History" gives the focus back to the search (D-099)',
        got.gone && got.before.startsWith('INPUT') && got.after === got.before && !got.got.length && value === 'x',
        JSON.stringify({ ...got, value }),
      );
    } else check('N7: the panel "History" has "⋯"', false);
  } else
    check('N7: the right panel has "⋯"', false, await js("document.getElementById('right')?.outerHTML.slice(0, 200)"));
  await outside(p, t, one);
  await unsaved(p, t);
  // A site is a page of its own. When it was the page here that gave it the focus, the focus has left it before the press is told,
  // and the page is not told every time that the site had it: so the two go round a few times.
  const site = `${t.pane(await openSite(p))} webview`;
  const [PRESS, PAGE] = ['a press in it', 'the page'];
  for (const who of [PRESS, PAGE, PRESS, PAGE, PRESS, PAGE, PRESS, PAGE]) {
    if (who === PAGE) await js(`document.activeElement.blur(); document.querySelector('${site}').focus()`);
    const got = await closed(who === PAGE ? '' : site, button, 'left', 'a press outside');
    seen(`N7, after work in a site, the focus from ${who}`, got);
    check(
      `N7: the menu "⋯" opened after work in a site, the focus from ${who}, gives the focus back to the site (D-099)`,
      got.gone && got.before.startsWith('WEBVIEW') && got.after === got.before,
      JSON.stringify(got),
    );
  }
};

// P14: the row of the tab "Error" says why, in its words.
const error = async (p) => {
  await until(() => p.js("!!document.querySelector('#list .term[data-sid]')"));
  await sleep(1000);
  const got = await p.js(`({
    tabs: [...document.querySelectorAll('#list .term[data-sid]')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()),
    seen: [...document.querySelectorAll('#list .term .st')].filter((x) => x.getClientRects().length > 0).map((x) => x.textContent),
  })`);
  seen('P14', got);
  check(
    'P14: the row of the tab "Error" says the reason',
    got.tabs.length === 1 && got.seen.length === 1 && got.seen[0].includes(REFUSAL),
    JSON.stringify(got),
  );
};

// browser-common.cjs chose a look without the new frame. No look at all is Termius Dark.
const theme = /^step-(kermach)$/.exec(PHASE)?.[1];
if (PHASE.startsWith('step') || PHASE.startsWith('more'))
  fs.writeFileSync(
    path.join(DATA, 'settings.json'),
    JSON.stringify(theme ? { ui: theme, lang: 'ru' } : { lang: 'ru' }),
  );
// The first list of the window is refused: the page then makes its tab "Error".
if (PHASE.startsWith('error')) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) =>
    handle(
      channel,
      channel === 'term:list' ? (e, ...args) => (args[0]?.open ? { error: REFUSAL } : fn(e, ...args)) : fn,
    );
}
// The kind "claude" is started from the PATH: a stand-in, never the real one.
if (PHASE.startsWith('ends')) {
  const bin = path.join(DATA, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(bin, `${n}.cmd`), '@exit /b 0\r\n');
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`;
}
// "History" is opened: it reads the one conversation made here, never those of the person.
if (PHASE.startsWith('more')) {
  const claude = path.join(DATA, 'claude');
  const dir = path.join(claude, 'projects', 'one');
  const id = '00000000-0000-4000-8000-000000000001';
  const line = {
    type: 'user',
    sessionId: id,
    cwd: String(process.env.SMOKE_PROJECT),
    timestamp: new Date().toISOString(),
    message: { role: 'user', content: 'A made-up conversation' },
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), `${JSON.stringify(line)}\n`);
  process.env.KERMACH_HISTORY_ROOTS = `claude=${claude};codex=${path.join(DATA, 'codex')}`;
}
const STEPS = { restart, eight, order, empty, step, hide, rename, ends, more, error };
run(STEPS[PHASE.split('-')[0]]);
