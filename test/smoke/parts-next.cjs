// The places where the new project page differs from the legacy one (Migration 05 S8, the second search for lost
// parts). The same steps run on the legacy page (`...-old`) and on the new one (`...-new`); each check asks for what the
// legacy page does.
// Usage: electron test/smoke/parts-next.cjs     (env as in browser-views.cjs; SMOKE_PHASE: restart-old or restart-new)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, check, info, sleep, until, openWindow, mainLog, run } = require('./browser-common.cjs');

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
  return { show, opened };
};

// P35 of the inventory: two columns, the daemon ends and a new one comes; the tab of the part without the focus has a new id.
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

run(restart);
