// The browser in the project window, live (Migration 05 S8): a site tab with real pages of 127.0.0.1, the links that
// open a new window, the tab keys from inside a page, the "Browser" item and button, the language and the switch in the
// settings. What was seen is printed too ("info seen").
// Usage: electron test/smoke/browser-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_NODE, SMOKE_PHASE)
'use strict';
const {
  app,
  check,
  info,
  sleep,
  until,
  settled,
  siteTabs,
  webContents,
  asked,
  opened,
  programs,
  run,
  PROJECT,
} = require('./browser-common.cjs');
const newTabMenu = require('./new-tab.cjs');
const fs = require('fs');
const path = require('path');

/** What a start saw, printed for the comparison of the two pages. */
const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);

const steps = async (p, d) => {
  const { js, wc, press, pick } = p;
  const hits = [];
  const server = require('http').createServer((q, res) => {
    hits.push(q.url);
    res.setHeader('cache-control', 'no-store');
    const name = String(q.url).slice(1) || 'root';
    res.end(
      `<title>page ${name}</title><a id="blank" href="/blank-of-${name}" target="_blank">new</a><input id="i"><p>${name}</p>`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${server.address().port}`;
  const url = (path) => `http://${host}/${path}`;

  const strip = () => js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");
  const current = () => js("(document.querySelector('#list .term.on') || {}).dataset?.sid || ''");
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const bar = (sid) =>
    js(`(() => {
      const p = document.querySelector('${pane(sid)}');
      if (!p) return null;
      const off = (n) => p.querySelector('[data-b="' + n + '"]').classList.contains('off');
      const msg = p.querySelector('.bmsg');
      return { address: p.querySelector('input').value, back: !off('back'), forward: !off('fwd'), reload: !off('reload'),
        message: msg.hidden ? '' : msg.textContent.trim(), view: !!p.querySelector('webview:not([hidden])') };
    })()`);
  const press2 = (sid, name) => press(`${pane(sid)} [data-b="${name}"]`);
  /** The page of a tab: the guest of its tag. */
  const guestOf = async (sid) => {
    const id = await until(() =>
      js(
        `(() => { try { return document.querySelector('${pane(sid)} webview').getWebContentsId(); } catch { return 0; } })()`,
      ),
    );
    return id ? webContents.fromId(id) : null;
  };
  const loaded = (guest, address, tries) =>
    until(() => guest && guest.getURL() === address && !guest.isLoading(), tries);
  const key = (target, keyCode, modifiers = [], up = true) => {
    target.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (up) target.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };
  /** What a hand does in the address bar: the cursor in it, the text, then a key. */
  const typeAddress = async (sid, text, keyCode) => {
    await js(`(() => { const i = document.querySelector('${pane(sid)} input'); i.focus(); i.select(); })()`);
    if (text) await wc.insertText(text);
    else await js(`document.querySelector('${pane(sid)} input').value = ''`);
    if (keyCode) key(wc, keyCode);
  };
  /** Opens the item "Browser" of "+" and waits for the tab; its sid. */
  const newTab = async () => {
    const before = await strip();
    await pick('addBrowser');
    const now = await settled(strip, (o) => o.length === before.length + 1);
    return now.find((sid) => !before.includes(sid)) || '';
  };
  /** The tabs that came since `before`, once there is one; the last of them. */
  const came = async (before) => {
    const now = await settled(strip, (o) => o.some((sid) => !before.includes(sid)));
    return now.filter((sid) => !before.includes(sid)).pop() || '';
  };
  const marks = () =>
    js(
      'window.KermachBrowserTabs().map((t) => ({ url: t.url.split("/").pop(), agent: t.agent, human: t.human, byAgent: t.byAgent, any: t.any, site: !!t.site }))',
    );
  const marksOf = async (path) => (await marks()).find((t) => t.url === path);

  const shell = await d.tab('shell', 'shell');
  await until(() => js(`!!document.querySelector('${pane(shell)} .xterm')`));

  // B12, the two places of "Browser": the item, read with the menu of "+" open, and the button of the strip (its `hidden`,
  // which the looks Kermach and Termius show by).
  const places = async () => {
    const menu = await js(newTabMenu.items);
    const got = await js(`(() => {
      const button = document.getElementById('tbBrowser');
      return { button: !!button && !button.hidden, title: button ? button.title : '' };
    })()`);
    const items = menu.filter((x) => !x.in).map((x) => x.id);
    return { items, ...got, label: menu.find((x) => x.id === 'addBrowser')?.name || '' };
  };
  /** The item after "Terminal", before "Another page" of the other plugins. */
  const afterShell = (items) => items.slice(items.indexOf('addShell') + 1, items.indexOf('addPages')).join();
  const first = await places();
  seen('plus', first);
  check(
    'B12: "Browser" stands after "Terminal", before "Another page"',
    afterShell(first.items) === 'addBrowser',
    JSON.stringify(first),
  );

  // B1. An empty tab, then a second one with a page.
  const empty = await newTab();
  const emptyBar = await bar(empty);
  const focusInBar = await settled(
    () => js(`document.activeElement === document.querySelector('${pane(empty)} input')`),
    (v) => v,
  );
  seen('empty tab', { ...emptyBar, focusInBar, saved: siteTabs().length });
  check(
    'B1: a new site tab is empty, with the cursor in the address bar, a line that asks for an address, no page and nothing saved',
    !!empty && focusInBar && !emptyBar.view && emptyBar.message !== '' && !emptyBar.reload && siteTabs().length === 0,
    JSON.stringify({ emptyBar, focusInBar }),
  );
  await typeAddress(empty, 'not an address', 'Return');
  const bad = await settled(
    () => bar(empty),
    (b) => b.message !== emptyBar.message,
  );
  seen('bad address', bad);
  check(
    'B1: Enter on what is no address says so and opens no page',
    bad.message !== '' && bad.message !== emptyBar.message && !bad.view && hits.length === 0,
    JSON.stringify(bad),
  );
  await pick('addBrowser');
  const site = (await settled(strip, (o) => o.length === 3)).find((sid) => sid !== shell && sid !== empty) || '';
  await typeAddress(site, `${host}/a`, 'Return');
  const guest = await guestOf(site);
  // The first page of a site starts a process for it: on a slow machine that may take more than the 8 s of the other steps (#484).
  const firstPage = await loaded(guest, url('a'), 300);
  check(
    'B1: the first page has come',
    !!firstPage,
    JSON.stringify({ asked: hits.includes('/a'), address: guest?.getURL(), loading: guest?.isLoading() }),
  );
  if (!firstPage) return;
  const atA = await settled(
    () => bar(site),
    (b) => b.view,
  );
  check(
    'B1: an address of this computer without a scheme opens with http on Enter, and the bar holds the whole address',
    !!guest && atA.address === url('a') && atA.view && !atA.back && !atA.forward && atA.reload,
    JSON.stringify(atA),
  );
  const fit = await js(`(() => {
    const box = document.querySelector('${pane(site)} .bview').getBoundingClientRect();
    const view = document.querySelector('${pane(site)} webview').getBoundingClientRect();
    return { box: [box.width, box.height].map(Math.round), view: [view.width, view.height].map(Math.round) };
  })()`);
  seen('the view', fit);
  check(
    'B1: the page fills the tab under the bar',
    fit.box[0] > 100 && fit.box[1] > 100 && fit.box.join() === fit.view.join(),
    JSON.stringify(fit),
  );

  // K15, the address field: Esc puts the address of the page back.
  await typeAddress(site, 'half written', 'Escape');
  const escaped = await settled(
    () => bar(site),
    (b) => b.address === url('a'),
  );
  check(
    'B1: Esc in the address bar puts the address of the page back',
    escaped.address === url('a') && guest.getURL() === url('a'),
    JSON.stringify(escaped),
  );

  await typeAddress(site, `${host}/b`, 'Return');
  await loaded(guest, url('b'));
  const atB = await settled(
    () => bar(site),
    (b) => b.back,
  );
  await press2(site, 'back');
  await loaded(guest, url('a'));
  const back = await settled(
    () => bar(site),
    (b) => b.address === url('a') && b.forward,
  );
  await press2(site, 'fwd');
  await loaded(guest, url('b'));
  const forward = await settled(
    () => bar(site),
    (b) => b.address === url('b') && b.back,
  );
  const hitsBefore = hits.filter((h) => h === '/b').length;
  await press2(site, 'reload');
  await until(() => hits.filter((h) => h === '/b').length > hitsBefore);
  seen('navigation', { atB, back, forward });
  check(
    'B1: back, forward and reload move the page, and the bar follows it',
    atB.back &&
      !atB.forward &&
      back.address === url('a') &&
      back.forward &&
      !back.back &&
      forward.address === url('b') &&
      forward.back &&
      !forward.forward &&
      hits.filter((h) => h === '/b').length > hitsBefore,
    JSON.stringify({ atB, back, forward }),
  );

  // B1, what is saved: the empty tab is not, and the place counts without it.
  const saved = await settled(
    async () => siteTabs(),
    (t) => t.length === 1 && t[0].url === url('b') && t[0].title === 'page b',
  );
  const order = await strip();
  seen('saved', {
    order: order.map((s) => [shell, empty, site].indexOf(s)),
    saved: saved.map((t) => [t.pos, t.title]),
  });
  check(
    'B1: the tab with a page is saved with its address, title and place, and the empty tab is not saved and not counted',
    order.join() === [shell, empty, site].join() &&
      saved.length === 1 &&
      saved[0].url === url('b') &&
      saved[0].title === 'page b' &&
      saved[0].pos === 1,
    JSON.stringify({ saved, order }),
  );

  await press2(site, 'out');
  const went = await until(() => opened.length > 0);
  check(
    'B1: "Open in the Windows browser" hands the address of the page to the system, here to the replaced function',
    !!went && opened.splice(0).join() === url('b'),
    JSON.stringify({ went }),
  );

  // B2. A link of the page that asks for a new window, and `window.open`.
  let before = await strip();
  await guest.executeJavaScript("document.getElementById('blank').click()", true);
  const blank = await came(before);
  await loaded(await guestOf(blank), url('blank-of-b'));
  const onBlank = await settled(current, (s) => s === blank);
  check(
    'B2: a link with target=_blank opens a new site tab, which is shown',
    !!blank && onBlank === blank && (await bar(blank))?.address === url('blank-of-b'),
    JSON.stringify({ blank, onBlank }),
  );
  before = await strip();
  await guest.executeJavaScript("window.open('/by-open'); 0", true);
  const byOpen = await came(before);
  await loaded(await guestOf(byOpen), url('by-open'));
  check(
    'B2: window.open opens a new site tab with the address',
    !!byOpen && (await bar(byOpen))?.address === url('by-open'),
    JSON.stringify({ byOpen }),
  );
  seen('marks of a plain tab', await marksOf('by-open'));
  // Ctrl and a press of the mouse on the link, as the system gives them to the site: a tab in the background.
  await press(`#list .term[data-sid="${site}"]`);
  await settled(current, (s) => s === site);
  const linkAt = await guest.executeJavaScript(
    "(() => { const r = document.getElementById('blank').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()",
  );
  before = await strip();
  guest.focus();
  for (const type of ['mouseDown', 'mouseUp'])
    guest.sendInputEvent({ type, ...linkAt, button: 'left', clickCount: 1, modifiers: ['control'] });
  const behind = await came(before);
  await loaded(await guestOf(behind), url('blank-of-b'));
  await sleep(300);
  const stayed = await current();
  seen('ctrl and a press on a link', { opened: !!behind, shown: stayed === behind, stayed: stayed === site });
  check(
    'B2: Ctrl and a press on a link open a new site tab behind, and the tab on the screen stays',
    !!behind && stayed === site && guest.getURL() === url('b') && (await bar(behind))?.address === url('blank-of-b'),
    JSON.stringify({ behind, stayed, site }),
  );
  // The parent "For the agent" that the person opened gives the child nothing.
  await press(`#list .term[data-sid="${site}"]`);
  await press2(site, 'agent');
  await guest.executeJavaScript("window.open('/child-of-person'); 0", true);
  const ofPerson = await until(() => marksOf('child-of-person'));
  seen('child of a tab given to the agent by the person', ofPerson);
  check(
    "B2: the new tab of a person's tab is an ordinary one, even when the person gave that tab to the agent",
    !!ofPerson && !ofPerson.agent && !ofPerson.human && !ofPerson.byAgent,
    JSON.stringify(ofPerson),
  );
  // The parent that the agent opened.
  before = await strip();
  await js(`window.KermachBrowserAgentOpen('${url('of-agent')}', true).then(() => 0)`);
  const agentTab = await came(before);
  const agentGuest = await guestOf(agentTab);
  await loaded(agentGuest, url('of-agent'));
  await agentGuest.executeJavaScript("window.open('/child-of-agent'); 0", true);
  const ofAgent = await until(() => marksOf('child-of-agent'));
  seen('child of a tab the agent opened', ofAgent);
  check(
    'B2: the new tab of a tab the agent opened is given to the agent and counts as opened by it',
    !!ofAgent && ofAgent.agent && ofAgent.byAgent && ofAgent.any && ofAgent.site && !ofAgent.human,
    JSON.stringify(ofAgent),
  );
  // The parent "Only for me".
  await press(`#list .term[data-sid="${byOpen}"]`);
  await press2(byOpen, 'human');
  await sleep(300);
  const mineGuest = await guestOf(byOpen);
  await loaded(mineGuest, url('by-open'));
  await mineGuest.executeJavaScript("window.open('/child-of-mine'); 0", true);
  const ofMine = await until(() => marksOf('child-of-mine'));
  seen('child of a tab only for me', ofMine);
  check(
    'B2: the new tab of a tab "Only for me" is "Only for me" too',
    !!ofMine && ofMine.human && !ofMine.agent,
    JSON.stringify(ofMine),
  );
  // An address from a terminal.
  before = await strip();
  const answer = await js(`window.KermachBrowserOpen('${url('from-terminal')}')`);
  const fromTerminal = await came(before);
  const lastOne = (await strip()).at(-1);
  const onIt = await settled(current, (s) => s === fromTerminal);
  const noAnswer = await js("window.KermachBrowserOpen('file:///x').ok");
  check(
    'B2: an address from a terminal opens a new site tab at the end of the strip and shows it; another scheme opens none',
    answer.ok === true &&
      answer.sid === fromTerminal &&
      lastOne === fromTerminal &&
      onIt === fromTerminal &&
      noAnswer === false,
    JSON.stringify({ answer, lastOne, onIt, noAnswer }),
  );

  // B11. The keys of the window pressed inside a site.
  await press(`#list .term[data-sid="${site}"]`);
  await press(`#list .term[data-sid="${shell}"]`);
  await press(`#list .term[data-sid="${site}"]`);
  await settled(current, (s) => s === site);
  guest.focus();
  guest.sendInputEvent({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  key(guest, 'Tab', ['control']);
  await sleep(300);
  guest.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
  const recent = await settled(current, (s) => s === shell);
  check(
    'B11: Ctrl+Tab from inside a site switches to the tab that was shown before',
    recent === shell,
    JSON.stringify({ recent, shell, site }),
  );
  await press(`#list .term[data-sid="${site}"]`);
  await settled(current, (s) => s === site);
  const all = await strip();
  const at = all.indexOf(site);
  guest.focus();
  key(guest, 'PageDown', ['control']);
  const next = await settled(current, (s) => s === all[at + 1]);
  await press(`#list .term[data-sid="${site}"]`);
  await settled(current, (s) => s === site);
  guest.focus();
  key(guest, 'PageUp', ['control']);
  const prev = await settled(current, (s) => s === all[at - 1]);
  seen('page keys', { next: all.indexOf(next) - at, prev: all.indexOf(prev) - at });
  check(
    'B11: Ctrl+PgDn and Ctrl+PgUp from inside a site go to the neighbour tabs',
    next === all[at + 1] && prev === all[at - 1],
    JSON.stringify({ next, prev, all }),
  );
  // The person leaves the window with Ctrl held, and the walk has come to a site (t154, #374). The window is hidden, so the
  // system does not say it: the window's own `blur` is emitted here, and main and the page do the rest.
  await press(`#list .term[data-sid="${site}"]`);
  await press(`#list .term[data-sid="${shell}"]`);
  await settled(current, (s) => s === shell);
  const walking = () =>
    js(
      "(() => { const b = document.getElementById('tabSwitcher'); return !!b && !b.hidden && b.childElementCount > 0; })()",
    );
  wc.focus();
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Control', modifiers: ['control'] });
  key(wc, 'Tab', ['control']);
  const reached = await settled(current, (s) => s === site);
  const inSite = await settled(
    () => js("(document.activeElement || {}).tagName === 'WEBVIEW'"),
    (v) => v,
  );
  const listed = await walking();
  require('electron').BrowserWindow.fromWebContents(wc).emit('blur');
  const returned = await settled(current, (s) => s === shell);
  const stays = await walking();
  wc.sendInputEvent({ type: 'keyUp', keyCode: 'Control' });
  check(
    'B11: the walk is on a site and the person leaves the window: the list closes, and the tab it began on is shown (#374)',
    reached === site && inSite && listed && returned === shell && !stays,
    JSON.stringify({ reached: reached === site, inSite, open: listed, returned: returned === shell, stays }),
  );
  await press(`#list .term[data-sid="${fromTerminal}"]`);
  await settled(current, (s) => s === fromTerminal);
  const lastGuest = await guestOf(fromTerminal);
  await loaded(lastGuest, url('from-terminal'));
  lastGuest.focus();
  key(lastGuest, 'W', ['control', 'shift']);
  const closed = await settled(strip, (o) => !o.includes(fromTerminal));
  await until(() => lastGuest.isDestroyed());
  check(
    'B11: Ctrl+Shift+W from inside a site closes its tab',
    !closed.includes(fromTerminal) && closed.length === all.length - 1 && lastGuest.isDestroyed(),
    JSON.stringify({ closed }),
  );
  // Esc closes an open bookmark folder.
  await js(
    `window.kermach.plugin.call('browser', 'browser:marks-set', { marks: [{ url: '${url('a')}', title: 'a', folder: 'f1' }], folders: [{ id: 'f1', name: 'folder' }] }).then(() => 0)`,
  );
  await press(`#list .term[data-sid="${site}"]`);
  // The window that wrote is not told of its own bookmarks; the other windows are. So the window is opened again below.
  await until(async () => siteTabs().length === (await strip()).length - 2);
  const keptOrder = await strip();
  const keptTabs = siteTabs().map((t) => [t.pos, t.url.split('/').pop()]);
  wc.reload();
  await sleep(500);
  const again = await until(() =>
    js(`${newTabMenu.ready} && document.querySelectorAll('#list .term[data-sid]').length > 1`),
  );
  const restored = await settled(strip, (o) => o.length === keptOrder.length - 1);
  seen('after the window opens again', { saved: keptTabs, order: restored.map((s) => keptOrder.indexOf(s)) });
  check(
    'B1: the window opens again with the saved tabs in their places',
    !!again && restored.join() === keptOrder.filter((s) => s !== empty).join() && restored.indexOf(site) === 1,
    JSON.stringify({ keptOrder, restored, keptTabs }),
  );
  await press(`#list .term[data-sid="${site}"]`);
  await until(() => press(`${pane(site)} .bmarks .bfold`));
  const folder = () =>
    js(`(() => { const b = document.querySelector('${pane(site)} .bfoldbox'); return !!b && !b.hidden; })()`);
  const open = await settled(folder, (v) => v);
  await js(`document.querySelector('${pane(site)} input').focus()`);
  key(wc, 'Escape');
  const shut = await settled(folder, (v) => !v);
  check('B11: Esc closes an open bookmark folder', open && !shut, JSON.stringify({ open, shut }));

  // B12. The language, without reopening the tabs.
  const siteGuest = await guestOf(site);
  await loaded(siteGuest, url('b'));
  await siteGuest.executeJavaScript("document.getElementById('i').value = 'kept'");
  const words = () =>
    js(`(async () => {
      const p = document.querySelector('${pane(site)}');
      const menu = await ${newTabMenu.items};
      return { item: menu.find((x) => x.id === 'addBrowser').name, button: document.getElementById('tbBrowser').title,
        address: p.querySelector('input').placeholder, back: p.querySelector('[data-b="back"]').title };
    })()`);
  // Russian is set, not taken from the system: a runner of CI has an English one.
  await js("window.kermach.settings.set({ lang: 'ru' }).then(() => 0)");
  const ru = await settled(words, (w) => w.item === 'Браузер');
  const tabsBefore = await strip();
  await js("window.kermach.settings.set({ lang: 'en' }).then(() => 0)");
  const en = await settled(words, (w) => w.back !== ru.back && w.item !== ru.item && w.address !== ru.address);
  seen('words', { ru, en });
  check(
    'B12: the words of the Browser follow the language on the fly, and the tabs and their pages stay',
    en.item !== ru.item &&
      en.address !== ru.address &&
      en.back !== ru.back &&
      (await strip()).join() === tabsBefore.join() &&
      !siteGuest.isDestroyed() &&
      (await siteGuest.executeJavaScript("document.getElementById('i').value")) === 'kept',
    JSON.stringify({ ru, en }),
  );
  await js("window.kermach.settings.set({ lang: '' }).then(() => 0)");

  // B12. The switch of "Browser" in the settings.
  // As "Settings" turns it off: the question of main, then the switch.
  const off = await js("window.kermach.plugin.call('browser', 'browser:disable')");
  const none = await settled(strip, (o) => o.length === 1);
  const offPlaces = await settled(places, (x) => !x.button && !x.items.includes('addBrowser'));
  const gone = await js(
    "({ open: typeof window.KermachBrowserOpen, views: document.querySelectorAll('#panes webview').length })",
  );
  await until(() => siteGuest.isDestroyed());
  seen('off', { places: offPlaces, tabs: none.length, asked: asked.length, ...gone });
  check(
    'B12: turning "Browser" off closes every site tab and takes away its item and button',
    off.ok === true &&
      asked.length === 1 &&
      none.join() === shell &&
      !offPlaces.button &&
      !offPlaces.items.includes('addBrowser') &&
      gone.open === 'undefined' &&
      gone.views === 0 &&
      siteGuest.isDestroyed(),
    JSON.stringify({ none, offPlaces, gone }),
  );
  await js('window.kermach.settings.set({ plugins: { browser: true } }).then(() => 0)');
  const back2 = await settled(places, (x) => x.items.includes('addBrowser'));
  await sleep(500);
  const left = await strip();
  seen('on again', { places: back2, tabs: left.length });
  check(
    'B12: turned on again, "Browser" is back in "+", with no site tab',
    afterShell(back2.items) === 'addBrowser' && left.join() === shell,
    JSON.stringify({ back2, left }),
  );
  // The button of the strip, between the name of the tab and "Layout": it is there, and it lies on neither.
  const place = () =>
    js(`(() => {
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      const name = box('curTab'), b = box('tbBrowser'), layout = box('layoutBtn');
      return { shown: b.width > 0 && b.height > 0, freeBefore: Math.round(b.left - name.right),
        toLayout: Math.round(layout.left - b.right), sameRow: Math.abs(layout.top + layout.height / 2 - b.top - b.height / 2) < 2 };
    })()`);
  for (const ui of ['termius', 'kermach']) {
    await js(`window.kermach.settings.set({ ui: '${ui}' }).then(() => 0)`);
    await until(() => js(`document.documentElement.dataset.ui === '${ui}'`));
    const button = await until(() => p.middle('#tbBrowser'), 20);
    const where = button && (await settled(place, (x) => x.shown));
    seen(`the button in the look ${ui}`, where);
    check(
      `B12: in the look ${ui} the button "Browser" stands after the name of the tab, before "Layout", and lies on neither`,
      !!where && where.shown && where.freeBefore >= 0 && where.toLayout >= 0 && where.sameRow,
      JSON.stringify(where),
    );
  }
  const button = await p.middle('#tbBrowser');
  if (button) await p.hit('#tbBrowser');
  const byButton = await settled(strip, (o) => o.length === 2);
  seen('the button of the strip', { tabs: byButton.length });
  check(
    'B12: a press on the button "Browser" of the strip opens a new site tab',
    !!button && byButton.length === 2,
    JSON.stringify({ button, byButton }),
  );
  // B2. A click with the mouse on an address in a terminal: the menu asks where, and "in the browser of the program" opens
  // a site tab. The address is the first line of the screen.
  const linked = await d.tab('links', 'shell', {
    args: ['-e', `console.log(${JSON.stringify(url('clicked'))});console.log('ready');setInterval(()=>{},1e6)`],
  });
  const screen = `${pane(linked)} .xterm-screen`;
  await until(() => js(`!!document.querySelector('#list .term[data-sid="${linked}"]')`));
  await press(`#list .term[data-sid="${linked}"]`);
  await until(() => p.middle(screen));
  await sleep(500);
  const corner = await js(
    `(() => { const r = document.querySelector('${screen}').getBoundingClientRect(); return { x: Math.round(r.left) + 30, y: Math.round(r.top) + 8 }; })()`,
  );
  before = await strip();
  wc.sendInputEvent({ type: 'mouseMove', ...corner });
  await sleep(300);
  for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...corner, button: 'left', clickCount: 1 });
  const chosen = await until(() => press('.dlg-menu .item[data-id="tab"]'), 30);
  const clicked = chosen ? await came(before) : '';
  const clickedAt = clicked ? (await until(() => bar(clicked)))?.address : '';
  seen('a click on an address in a terminal', { menu: !!chosen, address: String(clickedAt).split('/').pop() });
  check(
    "B2: a click on an address in a terminal asks where to open it, and the program's browser opens it in a new site tab",
    !!chosen && clickedAt === url('clicked'),
    JSON.stringify({ chosen, clickedAt }),
  );
  // What a link from a terminal may open (main/app.ts, link:open). Any program prints text in a terminal, so a link starts
  // no program and opens no file that came from the internet; a script opens as text. Each call goes the way of the page.
  const put = (...name) => {
    const file = path.join(PROJECT, 'links', ...name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
    return file;
  };
  const windows = process.platform === 'win32';
  const plain = put('notes.txt');
  const script = put('run.py');
  const kinds = windows ? ['jar', 'exe', 'msi', 'lnk', 'url', 'hta'] : ['jar', 'pkg', 'dmg', 'webloc'];
  const noStart = kinds.map((kind) => put(`program.${kind}`));
  const fromSite = [put('downloads', 'report.txt')];
  if (windows) {
    const marked = put('marked.txt');
    fs.writeFileSync(`${marked}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    fromSite.push(marked);
  }
  fs.writeFileSync(path.join(PROJECT, '..', 'beside.txt'), 'x');
  const noPath = ['../beside.txt', 'links/notes.txt.', '/links/notes.txt', '~/notes.txt', 'javascript:alert(1)'];
  noPath.push(`file:///${plain.replaceAll(path.sep, '/')}`, 'links/none.txt');

  const children = require('child_process');
  const spawn = children.spawn;
  const downloads = app.getPath('downloads');
  /** The files handed to the text editor of the system; it is not started. */
  const read = [];
  const viewer = path.basename(require(path.join('..', '..', 'dist', 'main', 'processes.js')).TEXT_VIEW[0]);
  children.spawn = (file, args, ...more) => {
    if (path.basename(String(file)) !== viewer) return spawn(file, args, ...more);
    read.push(args.at(-1));
    return { on: () => {}, unref: () => {} };
  };
  app.setPath('downloads', path.join(PROJECT, 'links', 'downloads'));
  /** The files that got past a refusal. */
  const passed = [];
  const openLink = async (target) =>
    (await js(`window.kermach.openLink(${JSON.stringify(target)}, 'terminal')`)).error || '';
  const refusedLinks = async (targets, word) => {
    for (const target of targets) {
      const error = await openLink(target);
      if (!word.test(error)) passed.push(`${target}: ${error}`);
    }
  };
  await refusedLinks(noStart, /^программу не запускаю/);
  await refusedLinks(fromSite, /^файл скачан из интернета/);
  await refusedLinks(noPath, /^(не открываю|вне папки проекта|нет такого файла)/);
  const started = programs.splice(0);
  const edited = read.splice(0);
  const wentWell = [await openLink(plain), await openLink('links/notes.txt:12:3'), await openLink(script)];
  children.spawn = spawn;
  app.setPath('downloads', downloads);
  check(
    'a link in a terminal starts no program, opens no file from the internet and no path outside the project',
    !passed.length && !started.length && !edited.length && !opened.length,
    JSON.stringify({ passed, started, edited, opened }),
  );
  const openedFiles = programs.splice(0);
  check(
    'a link in a terminal opens a document with its own program, also by a short path with a line, and a script as text',
    wentWell.join('') === '' && openedFiles.join() === [plain, plain].join() && read.join() === script,
    JSON.stringify({ wentWell, openedFiles, read }),
  );

  server.close();

  // The row of window.KermachMarkdownHas, Open, Off in docs/renderer-inventory.md: the three functions that the plugin
  // "Markdown" puts on the window for the links of a terminal, the real ones. `KermachMarkdownHas` makes a bare name a link,
  // `KermachMarkdownOpen` opens a document tab, `KermachMarkdownOff` asks what to do while the plugin is off. The page reads
  // them at each press.
  fs.mkdirSync(path.join(PROJECT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(PROJECT, 'docs', 'plan360.md'), '# plan360\n');
  fs.writeFileSync(path.join(PROJECT, 'real360.md'), '# real360\n');
  const names = ['docs/plan360.md', 'real360.md', 'nope360.md'];
  const docs = await d.tab('docs360', 'shell', {
    args: ['-e', `console.log(${JSON.stringify(names.join('\n'))});console.log('ready');setInterval(()=>{},1e6)`],
  });
  const docScreen = `${pane(docs)} .xterm-screen`;
  await until(() => js(`!!document.querySelector('#list .term[data-sid="${docs}"]')`));
  /** The mouse on the second cell of the row that reads `name`, as a hand: there, and whether the row is a link. */
  const hover = async (name) => {
    await press(`#list .term[data-sid="${docs}"]`);
    await until(() => p.middle(docScreen));
    const screen = await until(() =>
      js(`window.KermachTermBuffer(${JSON.stringify(docs)}).then((r) => {
        const rowOf = (text) => r.lines.findIndex((l) => l.text.trim() === text);
        const row = rowOf(${JSON.stringify(name)}), idle = rowOf('ready');
        return row < 0 || idle < 0 ? null : { row, idle, cols: r.cols, rows: r.rows };
      })`),
    );
    if (!screen) return null;
    const box = await js(
      `(() => { const r = document.querySelector('${docScreen}').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`,
    );
    const zoom = wc.getZoomFactor();
    const cell = (row) => ({
      x: Math.round((box.x + (box.w / screen.cols) * 1.5) * zoom),
      y: Math.round((box.y + (box.h / screen.rows) * (row + 0.5)) * zoom),
    });
    const at = cell(screen.row);
    const hinted = () => js(`!!document.querySelector('${docScreen}').title`);
    // Away first, to the row "ready", which is no link: the terminal asks for the links of a row when the mouse comes to
    // it, and the page takes the hint of the link before away itself. The next move waits until the screen has got this
    // one. A dialog over the pane has already taken the hint away while xterm still keeps the cell of the last link, so
    // "no hint" alone is true at once; two moves sent together reach the page as the last one only, and xterm asks for no
    // links in the same cell.
    const idle = cell(screen.idle);
    await js(
      `(() => { window.smokeAway = false; const e = document.querySelector('${docScreen}'); const seen = (m) => { if (Math.abs(m.clientY - ${idle.y / zoom}) < 2) { window.smokeAway = true; e.removeEventListener('mousemove', seen); } }; e.addEventListener('mousemove', seen); return 0; })()`,
    );
    wc.sendInputEvent({ type: 'mouseMove', ...idle });
    const clear = await until(async () => (await js('window.smokeAway')) && !(await hinted()), 30);
    wc.sendInputEvent({ type: 'mouseMove', ...at });
    const link = await until(hinted, 30);
    return { at, link: !!link, clear: !!clear };
  };
  const pressAt = (at) => {
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
  };
  const shownDoc = () => js("(document.querySelector('#panes > .pane.mdpane.on') || {}).dataset?.sid || ''");
  const offDialog = () => js("document.body.textContent.includes('Встроенный редактор выключен')");
  /** Press on the name: what came of it, a document tab or the dialog of the plugin that is off. */
  const pressName = async (name) => {
    const h = await hover(name);
    if (!h) return { link: false, found: false };
    if (!h.clear) return { link: false, found: true, notAway: true };
    pressAt(h.at);
    await until(async () => (await shownDoc()) || (await offDialog()), 30);
    return { link: h.link, found: true, doc: !!(await shownDoc()), dialog: await offDialog() };
  };

  const onPath = await pressName('docs/plan360.md');
  const onBare = await pressName('real360.md');
  const tabsThen = (await strip()).length;
  const onNone = await pressName('nope360.md');
  const tabsAfter = (await strip()).length;
  seen('360 on', { onPath, onBare, onNone, programs: programs.length });
  check(
    'window.KermachMarkdownOpen, KermachMarkdownHas: with "Markdown" on, a press on a document opens its tab, and a bare name is a link only if the file is there',
    onPath.link &&
      onPath.doc &&
      !onPath.dialog &&
      onBare.link &&
      onBare.doc &&
      !onNone.link &&
      !onNone.doc &&
      tabsAfter === tabsThen &&
      programs.length === 0,
    JSON.stringify({ onPath, onBare, onNone, tabsThen, tabsAfter, programs }),
  );

  await js('window.kermach.settings.set({ plugins: { markdown: false } }).then(() => 0)');
  await until(() => js("typeof window.KermachMarkdownOpen !== 'function'"));
  const offPath = await pressName('docs/plan360.md');
  await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 0");
  await until(async () => !(await offDialog()));
  await sleep(200);
  seen('360 off', { offPath, programs: programs.length });
  check(
    'window.KermachMarkdownOff: with "Markdown" off, the same press asks in the window of the plugin, and no program of the system is started',
    offPath.link && offPath.dialog && !offPath.doc && programs.length === 0,
    JSON.stringify({ offPath, programs }),
  );

  await js('window.kermach.settings.set({ plugins: { markdown: true } }).then(() => 0)');
  await until(() => js("typeof window.KermachMarkdownOpen === 'function'"));
  const againPath = await pressName('docs/plan360.md');
  seen('360 on again', { againPath, programs: programs.length });
  check(
    'window.KermachMarkdownOpen: turned on again on the open page, the same press opens the tab again',
    againPath.link && againPath.doc && !againPath.dialog && programs.length === 0,
    JSON.stringify({ againPath, programs }),
  );
};

run(steps);
