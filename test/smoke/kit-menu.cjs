// The menu on the kit (renderer/next/src/shared/kit/menu.ts) in a hidden window: what the unit tests cannot see, for it
// needs a browser: real keys and presses, the focus, the place. The page is renderer/next/kit-probe.html, built by
// run-kit.cjs into SMOKE_PROBE. Where the menu of the program (shared/menu.ts) has the answer, the two are compared.
// Usage: electron test/smoke/kit-menu.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-kit.cjs;
// SMOKE_SHOTS, by hand: a folder for pictures)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const OUT = process.env.SMOKE_OUT;
const lines = [];
let ok = true;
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
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
  if (!cond) ok = false;
};
const same = (name, got, want) =>
  check(name, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);

const ROOT = path.join(__dirname, '..', '..');
const DATA = String(process.env.SMOKE_DATA);
const PROBE = String(process.env.SMOKE_PROBE);
const SHOTS = process.env.SMOKE_SHOTS;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'kit-menu');
guard.installNetGuard();
const { app, BrowserWindow, net, protocol } = electron;
app.setPath('userData', DATA);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
// The built page in a folder beside theme.css and ui.css, as the app's scheme serves it (docs/renderer-design.md §8.2).
protocol.registerSchemesAsPrivileged([{ scheme: 'probe', privileges: { standard: true, secure: true } }]);
const fileOf = (url) => {
  const name = decodeURIComponent(new URL(url).pathname).slice(1);
  return name.startsWith('dist/') ? path.join(PROBE, name.slice(5)) : path.join(ROOT, 'renderer', name);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SIZE = { width: 900, height: 700 };

const run = async () => {
  protocol.handle('probe', (req) => net.fetch(pathToFileURL(fileOf(req.url)).href));
  const w = new BrowserWindow({ show: false, useContentSize: true, ...SIZE, webPreferences: { sandbox: true } });
  const wc = w.webContents;
  const errors = [];
  wc.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning') errors.push(e.message);
  });
  try {
    await wc.loadURL('probe://app/dist/kit-probe.html');
    const js = (code) => wc.executeJavaScript(code);
    const until = async (code, tries = 60) => {
      for (let i = 0; i < tries; i++) {
        const v = await js(code);
        if (v) return v;
        await sleep(50);
      }
      return null;
    };
    const mouse = (x, y, button = 'left') => {
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 });
    };
    /** A press as a keyboard makes it: a key with a letter gives the letter too. */
    const key = async (keyCode, modifiers = []) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (keyCode === 'Enter' || keyCode === 'Space' || keyCode.length === 1)
        wc.sendInputEvent({
          type: 'char',
          keyCode: keyCode === 'Enter' ? '\r' : keyCode === 'Space' ? ' ' : keyCode,
          modifiers,
        });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await sleep(60);
    };
    const rect = (sel) =>
      js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
    const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const item = (id) => `[data-testid="menu.item"][data-id="${id}"]`;
    const press = async (sel, button) => {
      if (!(await count(sel))) return check(`${sel} is there to be pressed`, false);
      const r = await rect(sel);
      mouse(r.x + r.width / 2, r.y + r.height / 2, button);
      await sleep(60);
    };
    const area = (name) => js(`document.getElementById('area').dataset.${name}`);
    /** The answers since the last look. */
    let seen = 0;
    const answers = async () => {
      await sleep(80);
      const all = JSON.parse(await area('answers'));
      const fresh = all.slice(seen);
      seen = all.length;
      return fresh;
    };
    const ESC = 'kit {"id":null,"esc":true}';
    const LEFT = 'kit {"id":null}';
    const chose = (id) => `kit {"id":"${id}"}`;
    /** What has the focus: the id of an item, `menu` for the menu itself, else the id or the testid of the element. */
    const focus = () =>
      js(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'nothing';
        return a.dataset.id || (a.matches('.dlg-menu') ? 'menu' : a.id || a.dataset.testid || a.className); })()`);
    const lit = () => js(`[...document.querySelectorAll('[data-highlighted]')].map((e) => e.dataset.id).join()`);
    const put = (id) => js(`document.getElementById('${id}').focus()`);
    /** What #term got since the last look. */
    const got = () => js('probe.got.splice(0)');
    const show = async (part, x = 200, y = 200, items = 'plain') => {
      await js(
        `document.dispatchEvent(new CustomEvent('probe-open', { detail: ${JSON.stringify({ part, x, y, items })} }))`,
      );
      await until(`!!document.querySelector('${part === 'confirm' ? '.dlg' : '.dlg-menu'}')`);
      await sleep(80);
    };
    const open = async (x, y, items) => {
      // One that a check left open is that check's own failure, not one of the next.
      if (await count('.dlg-menu')) await key('Escape');
      await answers();
      await put('term');
      await got();
      await show('kit', x, y, items);
    };
    const closed = async (name) => check(`${name}: nothing is left open`, !(await count('.dlg-menu-back, .dlg-back')));
    /** A hidden window draws a frame for sure only when it is asked for one, and the first may be the frame before. */
    const frames = async () => {
      for (let i = 0; i < 3; i++) {
        await wc.capturePage();
        await sleep(100);
      }
    };
    const picture = async (name) => {
      if (!SHOTS) return;
      await frames();
      fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await wc.capturePage()).toPNG());
    };

    check('the page is up', !!(await until("document.documentElement.hasAttribute('data-ready')")));
    const themes = require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ui-themes.js'));
    const look = (v) => js(`probe.look(${JSON.stringify(v)})`);
    await look(themes.look({ ui: 'termius', appearance: 'dark', systemDark: false }));
    wc.focus();
    const [vw, vh] = await js('[innerWidth, innerHeight]');
    // The animations of the CSS move the menu while it grows: the places below are those of the end.
    await wc.insertCSS('* { animation: none !important; transition: none !important }');

    // Opening.
    await put('term');
    mouse(200, 200, 'right');
    check('a right click opens it', !!(await until("!!document.querySelector('.dlg-menu')")));
    await sleep(80);
    same('the focus goes into the menu, no item is chosen yet', [await focus(), await lit()], ['menu', '']);
    same(
      'the roles: a menu, its items, a line; what a key cannot choose says so',
      await js(`[document.querySelector('.dlg-menu').getAttribute('role'),
        [...document.querySelectorAll('.dlg-menu > *')].map((e) => (e.getAttribute('role') || '-') + (e.ariaDisabled ? ' off' : '')).join()]`),
      ['menu', 'menuitem,menuitem,separator,-,menuitem off,menuitem,menuitem'],
    );
    same('no other element has the focus ring of the browser', await count(':focus-visible'), 0);

    // The keys. Nothing of them may reach the terminal under the menu.
    await got();
    const walk = [];
    for (const k of ['Down', 'Down', 'Down', 'Down', 'Down', 'Down', 'Up', 'Home', 'Up', 'Down', 'End']) {
      await key(k);
      walk.push(await focus());
    }
    same('the arrows, Home and End go over the items, round the ends', walk, [
      'open',
      'confirm',
      'off',
      'color',
      'copy',
      'open',
      'copy',
      'open',
      'copy',
      'open',
      'copy',
    ]);
    await key('o');
    const first = await focus();
    await sleep(600);
    await key('c');
    const second = await focus();
    await key('o');
    await key('p');
    same(
      'a letter goes to the item that begins with it, more letters to the nearer one',
      [first, second, await focus()],
      ['open', 'color', 'copy'],
    );
    await sleep(600);
    same('a key does not answer', await answers(), []);
    await key('Enter');
    same('Enter chooses the item', await answers(), [chose('copy')]);
    // The menu goes at the press, so the release is heard where the focus went; xterm writes nothing of it to the program.
    same(
      'after Enter the focus is where it was, and the terminal got the release of the key only',
      [await focus(), await got()],
      ['term', ['keyup Enter']],
    );
    await closed('Enter');
    await open();
    await key('End');
    await key('Up');
    await key('Space');
    same('the space bar chooses the item', await answers(), [chose('color')]);
    same(
      'after the space bar the focus is where it was, no key in the terminal',
      [await focus(), await got()],
      ['term', []],
    );
    await open();
    await key('Enter');
    await key('Space');
    same('Enter and the space bar on no item do nothing', [await answers(), await focus()], [[], 'menu']);
    await key('Escape');
    same('Esc: one answer, with `esc`', await answers(), [ESC]);
    same(
      'after Esc the focus is where it was, and the terminal got no key',
      [await focus(), await got()],
      ['term', []],
    );
    await closed('Esc');
    await open();
    await key('Down');
    await key('Escape');
    same('Esc on an item: one answer, with `esc`', [await answers(), await focus()], [[ESC], 'term']);
    await open();
    await key('Tab');
    same('Tab leaves the menu', [await answers(), await focus(), await got()], [[LEFT], 'term', []]);
    await closed('Tab');
    same('no shortcut of the page took a key of the menu', await area('keys'), '0');

    // Presses.
    await open();
    await press(item('open'));
    same('a press on an item chooses it', [await answers(), await focus()], [[chose('open')], 'term']);
    await open();
    mouse(600, 400);
    same('a press outside: one answer', await answers(), [LEFT]);
    same('no click of it reaches the page', await area('reached'), '0');
    same('after a press outside the focus is where it was', await focus(), 'term');
    await closed('a press outside');
    // The menu goes at the press, so its release, and the right click it makes, are the page's: as with the menu of the program.
    for (const button of ['left', 'right']) {
      const after = [];
      for (const part of ['old', 'kit']) {
        if (await count('.dlg-menu')) await key('Escape');
        await answers();
        await put('term');
        await show(part);
        await got();
        mouse(600, 400, button);
        const said = (await answers()).map((a) => a.slice(part.length + 1));
        const at = (await count('.dlg-menu')) ? Object.values(await rect('.dlg-menu')).slice(0, 2) : [];
        after.push([said, await got(), at, await area('reached')]);
      }
      same(`a ${button} press outside does what it does with the menu of the program`, after[1], after[0]);
      same(`… and it was heard once (${button})`, after[1][0], [LEFT.slice(4)]);
    }
    // The kit has a state of its own until the first frames of the menu are drawn: the same after them.
    const settled = async (name) => {
      await open();
      await frames();
      check(
        `${name}: the first frames are drawn`,
        !!(await until("getComputedStyle(document.querySelector('.dlg-menu').parentElement).pointerEvents === 'auto'")),
      );
    };
    await settled('a press on an item');
    await press(item('off'));
    same('after the frames a disabled item chooses nothing', [await answers(), await count('.dlg-menu')], [[], 1]);
    await press(item('open'));
    same('after the frames a press chooses the item', [await answers(), await focus()], [[chose('open')], 'term']);
    await settled('a press outside');
    mouse(600, 400);
    same('after the frames a press outside: one answer', [await answers(), await focus()], [[LEFT], 'term']);
    await settled('Esc');
    await key('Escape');
    same('after the frames Esc: one answer', [await answers(), await focus()], [[ESC], 'term']);
    await settled('Enter');
    await key('Down');
    await key('Enter');
    same('after the frames Enter chooses the item', [await answers(), await focus()], [[chose('open')], 'term']);
    // As a program presses: at once, before a frame is drawn.
    if (await count('.dlg-menu')) await key('Escape');
    await answers();
    await put('term');
    await js(
      `document.dispatchEvent(new CustomEvent('probe-open', { detail: { part: 'kit', x: 200, y: 200, items: 'plain' } }))`,
    );
    await press(item('open'));
    same('a press right after the opening chooses the item', await answers(), [chose('open')]);

    // An item that cannot be chosen: by a key, then by a press.
    await open();
    for (const k of ['Home', 'Down', 'Down']) await key(k);
    same('the arrows stop at a disabled item too', await focus(), 'off');
    for (const k of ['Enter', 'Space']) await key(k);
    same(
      'Enter and the space bar do not choose a disabled item, the menu stays',
      [await answers(), await focus()],
      [[], 'off'],
    );
    await open();
    await press(item('off'));
    await press(item('off'), 'right');
    await press('.dlg-menu .ghead');
    await press('.dlg-menu .sep');
    same(
      'a press on it, on a label or a line chooses nothing, the menu stays',
      [await answers(), await count('.dlg-menu')],
      [[], 1],
    );
    await key('Escape');
    same('… and Esc still closes it', await answers(), [ESC]);

    // Items with one id, as those of a plugin that gave none: each is an item of its own, as in the menu of the program.
    await open(200, 200, 'twins');
    const twins = [];
    for (let i = 0; i < 6; i++) {
      await key('Down');
      twins.push(await js('document.activeElement.textContent'));
    }
    same('items with one id: the arrows go over all of them', twins, ['One', 'Two', 'Three', 'Four', 'Last', 'One']);
    for (const n of [1, 2, 4]) {
      const said = [];
      for (const part of ['old', 'kit']) {
        if (await count('.dlg-menu')) await key('Escape');
        await answers();
        await show(part, 200, 200, 'twins');
        await press(`.dlg-menu .item:nth-child(${n})`);
        said.push([(await answers()).map((a) => a.slice(part.length + 1)), await count('.dlg-menu')]);
      }
      same(`items with one id: a press on item ${n} does what it does in the menu of the program`, said[1], said[0]);
    }

    // A key held down when it closes the menu: its repeats are not for what gets the focus.
    const held = async (keyCode) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode });
      if (keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
      await sleep(80);
      for (let i = 0; i < 3; i++) {
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['isAutoRepeat'] });
        if (keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers: ['isAutoRepeat'] });
        await sleep(30);
      }
      wc.sendInputEvent({ type: 'keyUp', keyCode });
      await sleep(60);
    };
    await open();
    await key('Down');
    const before = await area('keys');
    await held('Enter');
    same(
      'Enter held down: one answer, the terminal gets the release only, no shortcut of the page takes it',
      [await answers(), await focus(), await got(), await area('keys')],
      [[chose('open')], 'term', ['keyup Enter'], before],
    );
    await open();
    await held('Escape');
    same(
      'Esc held down: the same',
      [await answers(), await focus(), await got(), await area('keys')],
      [[ESC], 'term', ['keyup Escape'], before],
    );
    await key('Enter');
    same('… and the next Enter is for the terminal', await got(), [
      'keydown Enter',
      'keypress Enter',
      'input',
      'keyup Enter',
    ]);
    await open();
    await key('Down');
    await key('Down');
    await held('Enter');
    same(
      'Enter held down on an item that opens a dialog does not answer the dialog',
      [await answers(), await focus()],
      [[chose('confirm')], 'dialog.cancel'],
    );
    await key('Escape');
    await answers();

    // Where the focus goes back.
    await js(
      `(() => { const o = document.getElementById('other'); o.value = 'abcd'; o.focus(); o.setSelectionRange(1, 3); })()`,
    );
    await show('kit');
    await key('Escape');
    same(
      'the focus goes back to a field, with its selection',
      await js(`(() => { const a = document.activeElement; return [a.id, a.selectionStart, a.selectionEnd]; })()`),
      ['other', 1, 3],
    );
    // What took the focus in the meantime keeps it (D-051, D-053).
    await answers();
    await put('other');
    await got();
    await show('kit');
    await js('void probe.askFocus()');
    same('the focus was in a field, and the terminal asks for it: it waits for the menu', await focus(), 'menu');
    await key('Escape');
    same(
      '… and keeps it when the menu has gone: the field does not take it back',
      [await answers(), await focus(), await got()],
      [[ESC], 'term', []],
    );
    await put('other');
    await show('kit', 200, 200, 'field');
    await key('Down');
    await key('Enter');
    same(
      'a field that the page opens for an item keeps the focus too',
      [await answers(), await focus()],
      [[chose('field')], 'opened'],
    );
    await put('other');
    await show('kit');
    await js(`document.getElementById('other').remove()`);
    await key('Escape');
    same('the element has gone: the focus goes to nothing, without an error', await focus(), 'nothing');
    await answers();
    // The terminal asks for the focus while the menu is open, as it does when main shows its tab (D-053).
    await js('document.activeElement.blur()');
    await show('kit');
    await js('void probe.askFocus()');
    same('the terminal that asks for the focus waits for the menu', await focus(), 'menu');
    await key('Escape');
    same('… and gets it when the menu has gone', await focus(), 'term');
    await answers();

    // Again, and one over another.
    for (const n of [1, 2, 3]) {
      await open(200 + n * 30, 200);
      await key('Down');
      same(`opened again (${n}): the first item, one menu`, [await focus(), await count('.dlg-menu')], ['open', 1]);
      await key('Escape');
      same(`opened again (${n}): one answer, the focus is back`, [await answers(), await focus()], [[ESC], 'term']);
    }
    await open();
    await show('second', 300, 300);
    same(
      'another menu of the kit takes the place of the first',
      [await answers(), await count('.dlg-menu')],
      [[LEFT], 1],
    );
    await key('Down');
    same('… its keys work', await focus(), 'open');
    await key('Escape');
    same(
      '… and the focus goes back to where it was before the first',
      [await answers(), await focus()],
      [['second {"id":null,"esc":true}'], 'term'],
    );
    await open();
    await show('old', 300, 300);
    same('a menu of the program takes its place', [await answers(), await count('.dlg-menu')], [[LEFT], 1]);
    await key('Escape');
    same(
      '… and the focus goes back after it',
      [await answers(), await focus()],
      [['old {"id":null,"esc":true}'], 'term'],
    );
    await put('term');
    await show('old', 300, 300);
    await show('kit');
    same(
      'it takes the place of a menu of the program',
      [await answers(), await focus()],
      [['old {"id":null}'], 'menu'],
    );
    await key('Escape');
    same('… and the focus goes back', [await answers(), await focus()], [[ESC], 'term']);
    await open();
    await show('confirm');
    same('a dialog takes its place and has the focus', [await answers(), await focus()], [[LEFT], 'dialog.cancel']);
    await key('Escape');
    same('… and the focus goes back after the dialog', [await answers(), await focus()], [['confirm false'], 'term']);
    await open();
    await key('Down');
    await key('Down');
    await key('Enter');
    same(
      'an item that opens a dialog: the dialog has the focus, Enter does not agree in it',
      [await answers(), await focus()],
      [[chose('confirm')], 'dialog.cancel'],
    );
    same('… and the terminal got nothing', await got(), []);
    await key('Escape');
    await answers();
    await closed('the dialog');
    same('… and when that dialog has gone too, the focus is where it was before the menu', await focus(), 'term');

    // The place and the look, beside the menu of the program at the same point.
    const PAINTED = `(() => { const box = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); };
      const m = document.querySelector('.dlg-menu');
      return [m, ...m.querySelectorAll('*')].map((e) => { const s = getComputedStyle(e);
        return [e.localName, e.getAttribute('class'), e.title, e.dataset.kbd, box(e), s.color, s.backgroundColor, s.opacity, s.font, s.cursor, s.pointerEvents, s.outlineStyle].join('|'); }); })()`;
    const inside = (r) => r.x >= 0 && r.y >= 0 && r.right <= vw && r.bottom <= vh;
    const compare = async (where) => {
      for (const items of ['plain', 'german'])
        for (const [name, x, y] of [
          ['in the middle', 200, 150],
          ['in the lower right corner', vw - 2, vh - 2],
          ['near the right edge', vw - 150, 100],
          ['near the lower edge', 100, vh - 40],
          ['in the upper left corner', 0, 0],
        ]) {
          mouse(vw - 5, 5); // no item under the pointer
          await answers();
          await show('old', x, y, items);
          const want = await js(PAINTED);
          await show('kit', x, y, items);
          const is = await js(PAINTED);
          const at = is.findIndex((v, i) => v !== want[i]);
          check(
            `${where}, ${items}, ${name}: painted as the menu of the program`,
            at < 0 && is.length === want.length,
            `${is[at]} ≠ ${want[at]}`,
          );
          check(`${where}, ${items}, ${name}: whole in the window`, inside(await rect('.dlg-menu')));
          same(
            `${where}, ${items}, ${name}: no word is cut`,
            await js(
              `[...document.querySelectorAll('.dlg-menu, .dlg-menu .item, .dlg-menu .ghead')].filter((e) => e.scrollWidth > e.clientWidth).length`,
            ),
            0,
          );
          if (items === 'german' && name === 'in the lower right corner') await picture(`${where}-german-corner`);
          await key('Escape');
          await answers();
        }
    };
    await compare('termius');
    await open(200, 150);
    await picture('termius-open');
    await key('Down');
    await picture('termius-key');
    lines.push(
      `info chosen by a key: ${await js(`(() => { const e = document.activeElement, s = getComputedStyle(e);
      return [e.dataset.id, s.backgroundColor, s.outlineStyle, s.outlineColor, e.matches(':focus-visible')].join(' '); })()`)}`,
    );
    const r = await rect(item('copy'));
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x + 20), y: Math.round(r.y + 10) });
    await frames();
    wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x + 24), y: Math.round(r.y + 12) });
    await frames();
    same('the pointer over an item: one item is chosen, that one', [await lit(), await focus()], ['copy', 'copy']);
    await key('Up');
    lines.push(
      `info after a key with the pointer at rest: chosen ${await lit()}, under the pointer ${await js(`(document.querySelector('.item:hover') || { dataset: {} }).dataset.id`)}`,
    );
    await picture('termius-pointer-and-key');
    await key('Escape');
    await answers();
    await look(themes.look({ ui: 'kermach', appearance: 'light', systemDark: false }));
    await compare('light');
    await open(200, 150);
    await key('Down');
    await picture('light-key');
    await key('Escape');

    // The frame of the project's colour (the padding of <body>).
    await js(`document.body.style.padding = '12px'`);
    await show('kit', vw - 2, vh - 2);
    const framed = await rect('.dlg-menu');
    const frame = await js('parseFloat(getComputedStyle(document.body).paddingRight)');
    check(
      'it does not go under the frame of the window',
      framed.right <= vw - frame && framed.bottom <= vh - frame,
      JSON.stringify(framed),
    );
    await key('Escape');

    same('nothing of the menu reached the page', await area('reached'), '0');
    same('no error and no warning on the page', errors, []);
  } catch (e) {
    check('the run', false, String((e && e.stack) || e));
  }
  done();
};

setTimeout(() => {
  check('the run ended in time', false);
  done();
}, 150000).unref();
app.whenReady().then(run);
