// Marks and bookmarks of the browser in the project window, live (Migration 05 S8, request 5): B6, B7, the
// rest of K15 and the menus of the bookmarks (N14). The pages of the site come from a server of this computer. No real
// Claude Code or Codex can start: the programs of those names are of this run, and the run ends if they are not.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { webContents, check, info, sleep, until, settled, run, DATA, mainLog } = require('./browser-common.cjs');
const guard = require('../guard.cjs');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = String(process.env.SMOKE_PROJECT);
const NODE = String(process.env.SMOKE_NODE);
const WIN = process.platform === 'win32';

// ---- the programs "claude" and "codex" of this run, before anything of the program is loaded
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
fs.writeFileSync(
  path.join(BIN, 'fake.js'),
  `const fs = require('fs');
const path = require('path');
const [kind, ...args] = process.argv.slice(2);
if (args.some((a) => a === '--help' || a === '--version')) process.exit(0);
fs.appendFileSync(path.join(__dirname, 'launched.txt'), kind + '\\n');
if (fs.existsSync(path.join(__dirname, 'die'))) process.exit(1);
process.stdin.setRawMode(true);
process.stdin.on('data', (d) => fs.appendFileSync(path.join(__dirname, kind + '.got'), d));
process.stdout.write('\\x1b[?2004h\\r\\n> ');
`,
);
for (const n of ['claude', 'codex']) {
  if (WIN) fs.writeFileSync(path.join(BIN, `${n}.cmd`), `@"${NODE}" "%~dp0fake.js" ${n} %*\r\n`);
  else {
    fs.writeFileSync(path.join(BIN, n), `#!/bin/sh\nexec "${NODE}" "$(dirname "$0")/fake.js" ${n} "$@"\n`);
    fs.chmodSync(path.join(BIN, n), 0o755);
  }
}
// The search for a program takes an .exe anywhere on PATH before a .cmd, then looks in the home folder and in the folder
// of npm: the real ones are taken off PATH, and both folders are folders of this run.
const hasAgent = (dir) =>
  ['claude', 'codex'].some((n) => ['', '.exe', '.cmd'].some((e) => fs.existsSync(path.join(dir, n + e))));
const HOME = path.join(DATA, 'home');
for (const k of ['USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA']) {
  process.env[k] = path.join(HOME, k);
  fs.mkdirSync(process.env[k], { recursive: true });
}
// PowerShell asks Windows for these folders of the profile: without them it gets none and writes its cache where it
// was started, here the copy of the program.
for (const d of ['Local', 'Roaming']) fs.mkdirSync(path.join(HOME, 'USERPROFILE', 'AppData', d), { recursive: true });
process.env.PATH = [
  BIN,
  ...String(process.env.PATH)
    .split(path.delimiter)
    .filter((d) => d && !hasAgent(d)),
].join(path.delimiter);

const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);
const readBin = (name) => {
  try {
    return fs.readFileSync(path.join(BIN, name), 'utf8');
  } catch {
    return '';
  }
};

const steps = async (p, d) => {
  const { js, wc, press, pick, hit, middle } = p;

  // --- No real agent may start: what the program would run is asked before the first click.
  const find = require(path.join(ROOT, 'dist', 'main', 'find-program.js'));
  const inBin = (f) =>
    !!f &&
    path
      .resolve(f.pre.at(-1) || f.file)
      .toLowerCase()
      .startsWith(BIN.toLowerCase() + path.sep);
  const found = ['claude', 'codex'].map((n) => find.findProgram(n));
  const direct = require(path.join(ROOT, 'dist', 'main', 'terminals', 'codex-install.js')).codexDirect(found[1]);
  const safe = found.every(inBin) && (!direct || inBin(direct));
  check('the programs "claude" and "codex" the program would run are those of this run', safe, JSON.stringify(found));
  if (!safe) throw new Error('browser-marks: a real agent could start');

  const http = require('http');
  const server = http.createServer((q, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const name = String(q.url).slice(1) || 'root';
    const title = name === 'html' ? '&lt;b&gt;x&lt;/b&gt;' : `page ${name}`;
    res.end(
      `<title>${title}</title><body style="background:#fff;margin:40px"><button id="target" style="width:200px;height:60px">Pick me</button><p id="second">${name}</p>`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = (name) => `http://127.0.0.1:${server.address().port}/${name}`;

  const strip = () => js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");
  const current = () => js("(document.querySelector('#list .term.on') || {}).dataset?.sid || ''");
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const show = async (sid) => {
    await press(`#list .term[data-sid="${sid}"]`);
    await until(async () => (await current()) === sid);
    await sleep(200);
  };
  const button = (sid, name) => `${pane(sid)} [data-b="${name}"]`;
  const line = (sid) =>
    js(
      `(() => { const n = document.querySelector('${pane(sid)} .bnote'); return !n || n.hidden ? '' : n.textContent; })()`,
    );
  const hush = (sid) =>
    js(`(() => { const n = document.querySelector('${pane(sid)} .bnote'); n.textContent = ''; n.hidden = true; })()`);
  const guestOf = async (sid) => {
    const id = await until(() =>
      js(
        `(() => { try { return document.querySelector('${pane(sid)} webview').getWebContentsId(); } catch { return 0; } })()`,
      ),
    );
    return id ? webContents.fromId(id) : null;
  };
  const loaded = (guest, address) => until(() => guest && guest.getURL() === address && !guest.isLoading());
  const newTab = async (act) => {
    const before = await strip();
    await act();
    const now = await settled(strip, (o) => o.some((s) => !before.includes(s)));
    return now.find((s) => !before.includes(s)) || '';
  };
  const site = async (name) => {
    const sid = await newTab(() => js(`window.KermachBrowserOpen('${url(name)}')`));
    const guest = await guestOf(sid);
    await loaded(guest, url(name));
    return { sid, guest };
  };
  const key = (keyCode) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const rightClick = async (selector) => {
    const at = await middle(selector);
    if (!at) return false;
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x: at.x, y: at.y, button: 'right', clickCount: 1 });
    return !!(await until(() => js("!!document.querySelector('.dlg-menu .item')")));
  };
  const menuItems = () =>
    js(
      "[...document.querySelectorAll('.dlg-menu .item')].map((i) => ({ id: i.dataset.id, text: i.textContent.trim() }))",
    );
  const choose = async (id) => {
    const items = await menuItems();
    if (!items.some((i) => i.id === id)) throw new Error(`no item ${id} in the menu: ${JSON.stringify(items)}`);
    if (!(await hit(`.dlg-menu .item[data-id="${id}"]`)))
      throw new Error(`the item ${id} of the menu cannot be pressed`);
    if (!(await until(() => js("!document.querySelector('.dlg-menu')"))))
      throw new Error(`the menu stayed after a press on ${id}`);
  };
  /** The name asked by a dialog: typed over what stands there, then Enter. */
  const answer = async (text) => {
    await until(() => js("!!document.querySelector('.dlg input')"));
    await js("(() => { const i = document.querySelector('.dlg input'); i.focus(); i.select(); })()");
    await wc.insertText(text);
    key('Return');
    await until(() => js("!document.querySelector('.dlg input')"));
    await sleep(200);
  };

  const shell = await d.tab('shell', 'shell');
  await until(() => js(`!!document.querySelector('${pane(shell)} .xterm')`));
  const tab = await site('a');
  const sid = tab.sid;

  // ---- B6. Marks.
  const ask = () => js("!!document.querySelector('.bnask input')");
  const notes = () =>
    js(
      `(() => { const b = document.querySelector('${pane(sid)} .bnotes'); return { shown: !b.hidden, head: b.querySelector('.bnhead .t')?.textContent || '',
        rows: [...b.querySelectorAll('.bnitem')].map((r) => ['.n', '.el', '.tx'].map((s) => r.querySelector(s).textContent)) }; })()`,
    );
  /** The mark button, then a press of the mouse on an element of the site. */
  const markElement = async (id) => {
    await hit(button(sid, 'notes'));
    await until(() => js(`document.querySelector('${button(sid, 'notes')}').classList.contains('on')`));
    await sleep(300);
    const at = await tab.guest.executeJavaScript(
      `(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: Math.round(r.left + 30), y: Math.round(r.top + r.height / 2) }; })()`,
    );
    tab.guest.sendInputEvent({ type: 'mouseMove', ...at });
    await sleep(200);
    for (const type of ['mouseDown', 'mouseUp'])
      tab.guest.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
    return until(ask);
  };
  const typeInAsk = async (text) => {
    await js("document.querySelector('.bnask input').focus()");
    if (text) await wc.insertText(text);
  };
  /** How many points of the colour of a number stand around the corners of the element, in a picture of the site. */
  const badge = async () => {
    const r = await tab.guest.executeJavaScript(
      "(() => { const r = document.getElementById('target').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, iw: innerWidth }; })()",
    );
    await sleep(700);
    let image;
    for (let i = 0; i < 2; i++) image = await tab.guest.capturePage(undefined, { stayHidden: true });
    const size = image.getSize();
    const scale = size.width / r.iw;
    const bytes = image.toBitmap();
    let n = 0;
    for (let y = Math.max(0, Math.floor((r.y - 14) * scale)); y < Math.min(size.height, (r.y + 14) * scale); y++)
      for (
        let x = Math.max(0, Math.floor((r.x - 14) * scale));
        x < Math.min(size.width, (r.x + r.w + 14) * scale);
        x++
      ) {
        const o = (y * size.width + x) * 4;
        if (Math.abs(bytes[o + 2] - 0x21) < 30 && Math.abs(bytes[o + 1] - 0xb5) < 30 && Math.abs(bytes[o] - 0x68) < 30)
          n++;
      }
    return n;
  };

  const noBadge = await badge();
  await markElement('target');
  await typeInAsk('make it red');
  key('Return');
  const one = await settled(notes, (n) => n.rows.length === 1);
  const oneBadge = await badge();
  check(
    'B6: "Mark element", a click in the site and Enter in "What to change" add a mark with its number, element and caption',
    one.shown && one.rows[0][0] === '1' && /target|button/i.test(one.rows[0][1]) && one.rows[0][2] === 'make it red',
    JSON.stringify(one),
  );
  check(
    'B6: the number is drawn on the page at the element, and was not there before',
    noBadge < 20 && oneBadge > 80,
    JSON.stringify({ noBadge, oneBadge }),
  );
  await markElement('second');
  await typeInAsk('never');
  key('Escape');
  await until(async () => !(await ask()));
  await sleep(200);
  const byEsc = (await notes()).rows.length;
  await markElement('second');
  await hit('.bnask [data-a="cancel"]');
  await sleep(200);
  const byCancel = (await notes()).rows.length;
  check(
    'K15: Esc in "What to change" adds no mark, as "Cancel" does',
    byEsc === 1 && byCancel === 1 && !(await ask()),
    JSON.stringify({ byEsc, byCancel }),
  );
  await markElement('second');
  await hit('.bnask [data-a="add"]');
  const two = await settled(notes, (n) => n.rows.length === 2);
  check(
    'B6: a mark without a caption stands as such, with the next number, and the head counts both',
    two.rows[1]?.[0] === '2' && two.rows[1][2] === '(без подписи)' && two.head.includes('2'),
    JSON.stringify(two),
  );
  seen('marks', two);
  await hit(`${pane(sid)} .bnitem:last-child .x`);
  const crossed = await settled(notes, (n) => n.rows.length === 1);
  await hit(`${pane(sid)} .bnhead [data-a="clear"]`);
  const cleared = await settled(notes, (n) => !n.shown);
  const clearBadge = await badge();
  check(
    'B6: the cross takes one mark away, "Clear" all of them, and the numbers leave the page',
    crossed.rows.length === 1 &&
      crossed.rows[0][2] === 'make it red' &&
      !cleared.shown &&
      cleared.rows.length === 0 &&
      clearBadge < 20,
    JSON.stringify({ crossed, cleared, clearBadge }),
  );

  // The limit: the list is in the page alone, so it is filled as a person does, one mark after another.
  for (let i = (await notes()).rows.length; i < 50; i++) {
    if (!(await markElement('target'))) break;
    await press('.bnask [data-a="add"]');
    await until(async () => !(await ask()));
  }
  const full = (await notes()).rows.length;
  await hush(sid);
  await press(button(sid, 'notes'));
  const said = await settled(
    () => line(sid),
    (t) => t !== '',
  );
  await sleep(300);
  const picking = await js(`document.querySelector('${button(sid, 'notes')}').classList.contains('on')`);
  check(
    'B6: at 50 marks the button says the list is full and picks nothing',
    full === 50 && /уже 50/.test(said) && !picking && !(await ask()),
    JSON.stringify({ full, said, picking }),
  );
  await press(`${pane(sid)} .bnhead [data-a="clear"]`);
  await hush(sid);

  // "Send to the agent".
  const nameOne = `one-${process.env.SMOKE_PHASE}`;
  const nameTwo = `two-${process.env.SMOKE_PHASE}`;
  const agentOne = await d.tab(nameOne, 'claude');
  const agentTwo = await d.tab(nameTwo, 'claude');
  for (const a of [agentOne, agentTwo]) await until(() => js(`!!document.querySelector('${pane(a)} .xterm')`));
  await show(sid);
  await markElement('target');
  await typeInAsk('make it red');
  key('Return');
  await settled(notes, (n) => n.rows.length === 1);
  // `openSend` and `choose` throw when the menu did not open or the item could not be pressed: an empty line after them
  // has another cause.
  const openSend = async () => {
    if (!(await hit(`${pane(sid)} .bnhead [data-a="send"]`))) throw new Error('"Send to agent" is not on the screen');
    if (!(await until(() => js("!!document.querySelector('.dlg-menu .item')"))))
      throw new Error('the menu of "Send to agent" did not open');
    return menuItems();
  };
  const items = await openSend();
  seen(
    'send menu',
    items.map((i) => (i.id || '').replace(/^a:.*/, 'a:')),
  );
  check(
    'B6: "Send to agent" lists the agents of the window that take pictures, not the shell, then "New Claude Code" and "New Codex"',
    items.map((i) => i.id).join() === `a:${agentOne},a:${agentTwo},new:claude,new:codex` &&
      readBin('launched.txt') === '',
    JSON.stringify(items),
  );
  await choose(`a:${agentOne}`);
  await until(() => d.got(nameOne).includes('make it red'));
  await sleep(500);
  const ESC = String.fromCharCode(27);
  const text = d.got(nameOne);
  const pasteOnly = text.startsWith(`${ESC}[200~`) && text.indexOf(`${ESC}[201~`) === text.length - 6;
  check(
    'B6: the marks go to the chosen agent as one paste with no Enter, its tab is shown and the list stays',
    pasteOnly &&
      /Пометка 1/.test(text) &&
      /Что поменять: make it red/.test(text) &&
      (await current()) === agentOne &&
      d.got(nameTwo) === '' &&
      (await notes()).rows.length === 1,
    JSON.stringify({ text: text.slice(0, 300) }),
  );

  // The agent is closed while the menu is open.
  const tabOf = (a) => `document.querySelector('#list .term[data-sid="${a}"]')`;
  /** Where the item of an agent stands in the open menu, and whether a press in its middle would reach it; null: no item. */
  const menuPlace = (a) =>
    js(`(() => {
      const i = document.querySelector('.dlg-menu .item[data-id="a:${a}"]');
      if (!i) return null;
      const r = i.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, top: i.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    })()`);
  await show(sid);
  await hush(sid);
  const offered = await openSend();
  const before = await menuPlace(agentTwo);
  const from = Date.now();
  await d.c.request('kill', { sid: agentTwo });
  // The answer to `kill` comes at once, the end of the program later: on Windows the daemon first asks PowerShell whose
  // the process is. Until the end the tab is alive for the window and for main, and a paste into it is taken.
  const ended = await until(() => js(`${tabOf(agentTwo)}?.querySelector('.st')?.dataset.state === 'exited'`), 150);
  const ms = Date.now() - from;
  const still = await menuItems();
  const after = await menuPlace(agentTwo);
  check(
    'B6: the menu of "Send to agent" stays open and in its place when an agent in it ends',
    !!ended && !!before?.top && JSON.stringify(after) === JSON.stringify(before),
    JSON.stringify({ ended, ms, before, after }),
  );
  await choose(`a:${agentTwo}`);
  const closed = await settled(
    () => line(sid),
    (t) => t !== '',
  );
  // What `pasteText` answered is seen here: true is written to main.log, false shows the line.
  const step = {
    closed,
    offered: offered.map((i) => i.text),
    still: still.map((i) => i.text),
    current: await current(),
    sid,
    log: mainLog()
      .filter((l) => l.includes('пометки:'))
      .slice(-3),
  };
  check(
    'B6: an agent closed while the menu is open: the line says its tab is closed, and the list stays',
    /Вкладка агента закрылась/.test(closed) && (await notes()).rows.length === 1 && d.got(nameTwo) === '',
    JSON.stringify(step),
  );

  // A new agent that ends at once.
  fs.writeFileSync(path.join(BIN, 'die'), '');
  await show(sid);
  await hush(sid);
  const gotBefore = d.got(nameOne);
  await openSend();
  await choose('new:claude');
  const failed = await settled(
    () => line(sid),
    (t) => t !== '',
  );
  check(
    'B6: a new agent that ends at once: the line says the marks were not sent, the list stays and nobody gets a word',
    /не запустился/.test(failed) &&
      (await notes()).rows.length === 1 &&
      d.got(nameOne) === gotBefore &&
      readBin('claude.got') === '',
    JSON.stringify({ failed }),
  );
  fs.unlinkSync(path.join(BIN, 'die'));

  // The tab opened last. Not the last row: the pages stand under the agents in the list.
  let newest;
  for (const [kind, title] of [
    ['claude', 'New Claude Code'],
    ['codex', 'New Codex'],
  ]) {
    await show(sid);
    await hush(sid);
    const before = await strip();
    await openSend();
    await choose(`new:${kind}`);
    await until(() => readBin(`${kind}.got`).includes(String.fromCharCode(27) + '[201~'), 300);
    const now = await strip();
    newest = now.find((x) => !before.includes(x));
    check(
      `B6: "${title}" starts an agent only when chosen and pastes the marks once its input line stands, with no Enter`,
      readBin(`${kind}.got`).includes('make it red') &&
        readBin(`${kind}.got`).startsWith(String.fromCharCode(27) + '[200~') &&
        readBin(`${kind}.got`).endsWith(String.fromCharCode(27) + '[201~') &&
        now.length === before.length + 1 &&
        readBin('launched.txt').split('\n').includes(kind),
      JSON.stringify({
        end: readBin(`${kind}.got`).slice(-40),
        tabs: [before.length, now.length],
        launched: readBin('launched.txt'),
      }),
    );
  }

  // The program closes the tab of an agent and the person chooses that agent before it has ended (#385): the daemon answers
  // at once and ends the program about a second later.
  await show(sid);
  await hush(sid);
  const ending = newest;
  await openSend();
  const gotCodex = readBin('codex.got');
  await js(`(window.closing = window.kermach.term.close(${JSON.stringify(ending)}).catch(() => null), 0)`);
  await choose(`a:${ending}`);
  const alive = (await d.c.request('list', {})).sessions.some((x) => x.sid === ending && x.alive !== false);
  const toEnding = await settled(
    () => line(sid),
    (t) => t !== '',
  );
  await js('window.closing.then(() => 0)');
  check(
    'B6: an agent whose tab is being closed gets no marks: the line says its tab is closed, and the list stays',
    alive &&
      /Вкладка агента закрылась/.test(toEnding) &&
      (await notes()).rows.length === 1 &&
      readBin('codex.got') === gotCodex,
    JSON.stringify({ alive, toEnding, more: readBin('codex.got').slice(gotCodex.length) }),
  );

  // ---- B7. Bookmarks.
  await show(sid);
  await press(`${pane(sid)} .bnhead [data-a="clear"]`);
  const marks = () =>
    js(
      `(() => { const p = document.querySelector('${pane(sid)}'); const bar = p.querySelector('.bmarks'); const star = p.querySelector('[data-b="mark"]');
        return { bar: !bar.hidden, strip: [...bar.querySelectorAll(':scope > .bmark')].map((e) => (e.dataset.fold ? '[' + e.textContent + ']' : e.textContent)), star: star.classList.contains('on') }; })()`,
    );
  const marksAre = (...strip) => settled(marks, (m) => m.strip.join('|') === strip.join('|'));
  const none = await marks();
  await hit(button(sid, 'mark'));
  const added = await marksAre('page a');
  await hit(button(sid, 'mark'));
  const removed = await marksAre();
  check(
    'B7: the star adds the address to the strip under the address and is filled, a second press takes it away',
    !none.bar &&
      !none.star &&
      added.bar &&
      added.star &&
      added.strip.join() === 'page a' &&
      !removed.bar &&
      !removed.star,
    JSON.stringify({ none, added, removed }),
  );
  const open = async (name) => {
    await tab.guest.loadURL(url(name)).catch(() => {});
    await loaded(tab.guest, url(name));
    await settled(
      () => js(`document.querySelector('${pane(sid)} input').value`),
      (v) => v === url(name),
    );
  };
  await hit(button(sid, 'mark'));
  await open('b');
  await hit(button(sid, 'mark'));
  await open('html');
  await hit(button(sid, 'mark'));
  const three = await marksAre('page a', 'page b', '<b>x</b>');
  const markup = () => js(`document.querySelectorAll('${pane(sid)} .bmarks b, ${pane(sid)} .bmsg b').length`);
  const empty = await newTab(() => pick('addBrowser'));
  const list = () =>
    js(
      `[...document.querySelectorAll('${pane(empty)} .bmlist .bmrow')].map((r) => [...r.querySelectorAll('span')].map((s) => s.textContent))`,
    );
  const rows = await settled(list, (r) => r.length === 3);
  check(
    'B7: an empty tab lists the bookmarks with name and short address, and a title with HTML is text there and in the strip',
    rows.length === 3 &&
      rows[2][0] === '<b>x</b>' &&
      rows[0][1] === url('a').replace('http://', '') &&
      three.strip[2] === '<b>x</b>' &&
      (await markup()) === 0 &&
      (await js(`document.querySelectorAll('${pane(empty)} .bmlist b').length`)) === 0,
    JSON.stringify({ rows, three }),
  );
  await hit(`${pane(empty)} .bmlist .bmrow`);
  const emptyGuest = await guestOf(empty);
  await loaded(emptyGuest, url('a'));
  const inPlace = (await strip()).length;
  await show(sid);
  const beside = await newTab(() => hit(`${pane(sid)} .bmarks .bmark:nth-of-type(2)`));
  const besideGuest = await guestOf(beside);
  await loaded(besideGuest, url('b'));
  check(
    'B7: a bookmark opens in an empty tab itself, and from a tab with a site in a new tab beside it',
    emptyGuest.getURL() === url('a') &&
      (await strip()).length === inPlace + 1 &&
      besideGuest.getURL() === url('b') &&
      tab.guest.getURL() === url('html') &&
      (await current()) === beside,
    JSON.stringify({ inPlace }),
  );
  await show(sid);

  // The menus of a bookmark and of a folder.
  const nth = (n) => `${pane(sid)} .bmarks > .bmark:nth-of-type(${n})`;
  await rightClick(nth(1));
  const plainItems = (await menuItems()).map((i) => i.id);
  await choose('rename');
  await answer('First');
  const renamed = await marksAre('First', 'page b', '<b>x</b>');
  check(
    'N14: the menu of a bookmark has "Rename", "New folder" and "Delete", and "Rename" renames it',
    plainItems.join() === 'rename,folder,delete' && renamed.strip[0] === 'First',
    JSON.stringify({ plainItems, renamed }),
  );
  await rightClick(nth(1));
  await choose('folder');
  await answer('Work');
  const foldered = await marksAre('[Work]', 'page b', '<b>x</b>');
  const inside = () =>
    js(
      `(() => { const b = document.querySelector('${pane(sid)} .bfoldbox'); return b && !b.hidden ? [...b.children].map((c) => c.textContent) : null; })()`,
    );
  await hit(nth(1));
  const opened = await settled(inside, (v) => !!v);
  await js(`document.querySelector('${pane(sid)} input').focus()`);
  key('Escape');
  const shut = await settled(inside, (v) => !v);
  check(
    'N14: "New folder" of a bookmark makes a folder with it inside, first in the strip',
    foldered.strip[0] === '[Work]' && opened?.join() === 'First',
    JSON.stringify({ foldered, opened }),
  );
  check('K15: Esc closes the open list of a folder', !!opened && !shut, JSON.stringify({ opened, shut }));
  await hit(nth(1));
  await settled(inside, (v) => !!v);
  await rightClick(`${pane(sid)} .bfoldbox .bfrow`);
  const inItems = (await menuItems()).map((i) => i.id);
  await choose('out');
  const out = await marksAre('[Work]', 'page b', '<b>x</b>', 'First');
  await rightClick(nth(1));
  const emptyItems = (await menuItems()).map((i) => i.id);
  await choose('rename');
  await answer('Home');
  const home = await marksAre('[Home]', 'page b', '<b>x</b>', 'First');
  await rightClick(nth(1));
  await choose('folder');
  await answer('Second');
  const both = await marksAre('[Home]', '[Second]', 'page b', '<b>x</b>', 'First');
  check(
    'N14: "Remove from folder" puts a bookmark back into the strip; the menu of a folder renames it and makes another',
    inItems.includes('out') &&
      out.strip.at(-1) === 'First' &&
      home.strip[0] === '[Home]' &&
      both.strip[1] === '[Second]',
    JSON.stringify({ inItems, out, home, both }),
  );

  // Moving with the mouse: the drag is started by the mouse, the drop is sent by CDP (no drag loop of the system).
  let dragged = null;
  wc.debugger.on('message', (_e, method, params) => {
    if (method === 'Input.dragIntercepted') dragged = params.data;
  });
  await wc.debugger.sendCommand('Input.setInterceptDrags', { enabled: true });
  const mouse = (type, x, y, buttons = 1) =>
    wc.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const place = (selector, side) =>
    js(
      `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width * ${side}, y: r.top + r.height / 2 }; })()`,
    );
  const drag = async (from, to, side = 0.5) => {
    dragged = null;
    const a = await place(from, 0.5);
    const b = await place(to, side);
    await mouse('mouseMoved', a.x, a.y, 0);
    await mouse('mousePressed', a.x, a.y);
    for (let i = 1; i <= 5 && !dragged; i++) await mouse('mouseMoved', a.x + i * 6, a.y);
    await until(() => dragged, 30);
    if (dragged)
      for (const type of ['dragEnter', 'dragOver', 'drop'])
        await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, x: b.x, y: b.y, data: dragged });
    await mouse('mouseReleased', b.x, b.y, 0);
    await sleep(300);
    return !!dragged;
  };
  const started = await drag(nth(5), nth(3), 0.2);
  const ordered = await marksAre('[Home]', '[Second]', 'First', 'page b', '<b>x</b>');
  await drag(nth(3), nth(1));
  const into = await marksAre('[Home]', '[Second]', 'page b', '<b>x</b>');
  await drag(nth(2), nth(1), 0.2);
  const folderOrder = await marksAre('[Second]', '[Home]', 'page b', '<b>x</b>');
  await hit(nth(2));
  await settled(inside, (v) => !!v);
  await drag(`${pane(sid)} .bfoldbox .bfrow`, `${pane(sid)} .bmarks`, 0.95);
  const outside = await marksAre('[Second]', '[Home]', 'page b', '<b>x</b>', 'First');
  seen('drags', {
    started,
    ordered: ordered.strip,
    into: into.strip,
    folderOrder: folderOrder.strip,
    outside: outside.strip,
  });
  check(
    'B7: a bookmark moves with the mouse: to a new place, into a folder and out of it; a folder changes its place',
    started &&
      ordered.strip[2] === 'First' &&
      into.strip.length === 4 &&
      folderOrder.strip[0] === '[Second]' &&
      outside.strip.at(-1) === 'First',
    JSON.stringify({ started, ordered, into, folderOrder, outside }),
  );
  await wc.debugger.sendCommand('Input.setInterceptDrags', { enabled: false });
  await press(`${pane(sid)} input`);

  // Delete: a folder only when empty, a bookmark from its menu.
  await hit(nth(1));
  await settled(inside, (v) => !!v);
  await js(`document.querySelector('${pane(sid)} input').focus()`);
  key('Escape');
  await rightClick(nth(5));
  await choose('folder');
  await answer('Full');
  const withFull = await marksAre('[Second]', '[Home]', '[Full]', 'page b', '<b>x</b>');
  await rightClick(nth(3));
  const fullItems = (await menuItems()).map((i) => i.id);
  key('Escape');
  await until(() => js("!document.querySelector('.dlg-menu')"));
  await rightClick(nth(1));
  await choose('delete');
  const noSecond = await marksAre('[Home]', '[Full]', 'page b', '<b>x</b>');
  await rightClick(nth(3));
  await choose('delete');
  const noB = await marksAre('[Home]', '[Full]', '<b>x</b>');
  check(
    'N14: "Delete" is offered for an empty folder only, and deletes a folder or a bookmark',
    emptyItems.includes('delete') &&
      !fullItems.includes('delete') &&
      withFull.strip[2] === '[Full]' &&
      noSecond.strip[0] === '[Home]' &&
      noB.strip.join() === '[Home],[Full],<b>x</b>',
    JSON.stringify({ emptyItems, fullItems, noB }),
  );

  // --- The list is one for the project: the agent's command changes it, the open window redraws without a reload.
  const cli = require(path.join(ROOT, 'plugins', 'browser', 'cli.js'));
  const project = await js('window.kermach.project.info()');
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_(BROWSER_.*|NODE)$/.test(k)) delete env[k];
  const childEnv = guard.childOptions({ ...env, ...cli.envFor({ id: project.id }) });
  const pipe = childEnv.KERMACH_BROWSER_PIPE;
  const own = pipe === `${process.env.SMOKE_PIPE}-browser` && !guard.isRealPipe(pipe);
  check('the command is aimed at the channel of this run', own);
  if (!own) throw new Error('browser-marks: the command is not aimed at this run');
  const command = path.join(ROOT, 'bin', WIN ? 'kermach.cmd' : 'kermach');
  const args = ['browser', 'marks', 'add', 'Agent', url('agent'), '--json'];
  const [file, argv] = WIN ? ['cmd.exe', ['/d', '/c', command, ...args]] : [command, args];
  await js('window.__sameWindow = 1');
  const code = await new Promise((resolve) =>
    execFile(file, argv, { cwd: PROJECT, env: childEnv, windowsHide: true, timeout: 60000 }, (err) =>
      resolve(err ? err.code : 0),
    ),
  );
  const byAgent = await marksAre('[Home]', '[Full]', '<b>x</b>', 'Agent');
  check(
    "B7: a bookmark the agent adds with `kermach browser marks add` stands in the open window's strip with no reload",
    code === 0 && byAgent.strip.at(-1) === 'Agent' && (await js('window.__sameWindow')) === 1,
    JSON.stringify({ code, byAgent }),
  );

  // --- The limits: the list is filled in main, the window does only the step over the edge.
  const store = require(path.join(ROOT, 'plugins', 'browser', 'marks.js'));
  const many = Array.from({ length: 100 }, (_, i) => ({ url: url(`m${i}`), title: `m${i}` }));
  store.set(project.id, { marks: many, folders: [] }, null);
  await settled(marks, (m) => m.strip.length === 100);
  await open('over');
  await hit(button(sid, 'mark'));
  await sleep(700);
  const over = await marks();
  check(
    'B7: at 100 bookmarks the star adds no more and stays empty',
    over.strip.length === 100 && !over.star && !over.strip.includes('page over'),
    JSON.stringify({ n: over.strip.length, star: over.star }),
  );
  const folders = Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, name: `F${i}` }));
  store.set(project.id, { marks: [], folders }, null);
  await settled(marks, (m) => m.strip.length === 30);
  await rightClick(nth(1));
  await choose('folder');
  await answer('One too many');
  await sleep(500);
  const capped = await marks();
  check(
    'B7: at 30 folders "New folder" adds no more',
    capped.strip.length === 30 && !capped.strip.includes('[One too many]'),
    JSON.stringify({ n: capped.strip.length }),
  );

  for (const s of (await d.c.request('list')).sessions || []) await d.c.request('kill', { sid: s.sid }).catch(() => {});
  server.close();
};

run(steps);
