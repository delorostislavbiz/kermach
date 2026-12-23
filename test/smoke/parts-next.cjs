// The places where the new project page differs from the legacy one (Migration 05 S8, the second search for lost
// parts). The same steps run on the legacy page (`...-old`) and on the new one (`...-new`); each check asks for what the
// legacy page does.
// Usage: electron test/smoke/parts-next.cjs     (env as in browser-views.cjs; SMOKE_PHASE: the first word names the steps, the last one the page)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, webContents, check, info, sleep, until, openWindow, mainLog, run, DATA } = require('./browser-common.cjs');

const PHASE = String(process.env.SMOKE_PHASE);
const TEMP = String(process.env.SMOKE_TEMP || '');
// The program removes old pictures in the temporary folder: it is one of this run only.
if (!TEMP || fs.realpathSync.native(os.tmpdir()).toLowerCase() !== fs.realpathSync.native(TEMP).toLowerCase()) {
  fs.writeFileSync(String(process.env.SMOKE_OUT), 'FAIL the temporary folder is not one of this run\n');
  app.exit(1);
  process.exit(1);
}
const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);

const tools = (p) => {
  const { js } = p;
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const active = () => js("document.querySelector('#tabs .tab.on')?.dataset.sid || ''");
  const show = async (sid) => {
    await until(() => p.press(`#tabs .tab[data-sid="${sid}"]`));
    await until(async () => (await active()) === sid);
    await sleep(300);
  };
  const opened = (sid) => until(() => js(`!!document.querySelector('${pane(sid)} .xterm')`));
  return { active, show, opened };
};

/** A site tab with a real page of 127.0.0.1 in it; its sid. */
const openSite = async (p) => {
  const server = require('http').createServer((_q, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<title>site</title><body style="background:#00c000"><p>site</p>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  await p.press('#addBrowser');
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
  const { js, hit } = p;
  const t = tools(p);
  const one = await d.tab('one', 'shell');
  const two = await d.tab('two', 'shell');
  for (const sid of [one, two]) await t.opened(sid);
  await t.show(one);
  await p.press('#layoutBtn');
  await until(() => p.press('.dlg-menu .item[data-id="k:cols2"]'));
  await until(() => js("document.getElementById('panes').classList.contains('split')"));
  const layout = () => js('window.kermach.layout.get()');
  await until(() => hit('#panes > .lslot'));
  await until(async () => (await layout()).focus === 1);
  await t.show(two);
  await sleep(800);
  const state = async () => ({
    layout: await layout(),
    on: await js(
      "[...document.querySelectorAll('#panes > .pane.on')].map((x) => x.dataset.sid + (x.classList.contains('focus') ? ' focus' : ''))",
    ),
    slots: await js("document.querySelectorAll('#panes > .lslot').length"),
  });
  const before = await state();
  seen('P35, before', before);

  await d.c.request('shutdown', {}).catch(() => {});
  d.c.close();
  await sleep(2000);
  // As after a reboot: the window opens and finds its tabs in the file only. Its first list starts them again, one by one,
  // and they stand in it as "connecting" under their old ids until each comes back under a new one.
  p.wc.reload();
  await sleep(500);
  const q = await openWindow();
  check('the window opens again', !!q);
  if (!q) return;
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
    if (n.length === 2 && n.every((s) => s.sid !== one && s.sid !== two && !s.connecting)) return x;
    x.close();
    return null;
  }, 200);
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
      'P35: after the restart of the daemon each part has its tab again',
      after.on.length === 2 && after.slots === 0 && named.join() === 'one,two',
      JSON.stringify({ before: before.layout, after: after.layout, on: after.on, slots: after.slots, named }),
    );
  } finally {
    // The programs of the new daemon are those of this run: the pipe is its own.
    const last = c || (await client.connect({}).catch(() => null));
    if (last) {
      if (!c) guard.guardClient(last, process.env.KERMACH_PIPE);
      for (const s of (await last.request('list', {})).sessions)
        await last.request('kill', { sid: s.sid }).catch(() => {});
      await last.request('shutdown', {}).catch(() => {});
      last.close();
    }
  }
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
/** The strip as names: the titles given to the daemon, "page" for the site tab. */
const stripNames = async (p, names) =>
  (await p.js("[...document.querySelectorAll('#tabs .tab')].map((x) => x.dataset.sid)")).map((s) => names[s] || s);
/** A tab made through the daemon once it stands in the strip. */
const arrived = async (p, d, name) => {
  const sid = await d.tab(name, 'shell');
  p.wc.send('term:changed');
  await until(() => p.js(`!!document.querySelector('#tabs .tab[data-sid="${sid}"]')`));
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
    'P36: from "a" in the strip a, page, b Ctrl+PgDn goes to "b" and Ctrl+PgUp to the page, as the list on the left',
    strip.join() === 'a,page,b' && down === 'b' && up === 'page',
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
  await p.js(`document.querySelector('#tabs .tab[data-sid="${a}"]')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }))`);
  const pressed = await until(() => p.press('.dlg-menu .item[data-id="hide"]'));
  await until(async () => !(await stripNames(p, names)).includes('a'));
  await sleep(800);
  const got = { strip, pressed: !!pressed, after: await stripNames(p, names), active: names[await t.active()] };
  seen('P19', got);
  check(
    'P19: after "a" of a, page, b, c went to the background the strip is page, b, c and the page is open',
    strip.join() === 'a,page,b,c' && got.after.join() === 'page,b,c' && got.active === 'page',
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
};

// browser-common.cjs chose a look without the new frame. No look at all is Termius Dark.
const theme = /^step-(kermach)-/.exec(PHASE)?.[1];
if (PHASE.startsWith('step'))
  fs.writeFileSync(
    path.join(DATA, 'settings.json'),
    JSON.stringify(theme ? { ui: theme, lang: 'ru' } : { lang: 'ru' }),
  );
const STEPS = { restart, empty, step, hide, rename };
run(STEPS[PHASE.split('-')[0]]);
