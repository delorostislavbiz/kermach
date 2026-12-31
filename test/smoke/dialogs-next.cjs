// The menu and the dialogs of the new pages in a hidden window (docs/renderer-inventory.md S7–S11): what the unit tests
// cannot see, for it needs a browser: the place of the menu, the layer over the page, the focus, real presses of Esc and
// Enter, the reading of a picture. The page is renderer/next/dialogs-probe.html over the fake bridge, built by
// run-pages.cjs into SMOKE_PROBE. The app itself is not started: no daemon, no settings, no data of it.
// Usage: electron test/smoke/dialogs-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-pages.cjs;
// SMOKE_SHOTS, by hand: a folder for pictures of the four)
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
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'dialogs-next');
guard.installNetGuard();
const { app, BrowserWindow, net, protocol } = electron;
app.setPath('userData', DATA);
// One point is one pixel: with the scale of the machine (106 %, say) the places below come in fractions.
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
    if (e.level === 'error') errors.push(e.message);
  });
  try {
    await wc.loadURL('probe://app/dist/dialogs-probe.html');
    const js = (code) => wc.executeJavaScript(code);
    const until = async (code, tries = 100) => {
      for (let i = 0; i < tries; i++) {
        const v = await js(code);
        if (v) return v;
        await sleep(50);
      }
      return null;
    };
    const has = (sel) => until(`!!document.querySelector(${JSON.stringify(sel)})`);
    const gone = (sel) => until(`!document.querySelector(${JSON.stringify(sel)})`);
    const last = () => js(`document.getElementById('area').dataset.last`);
    const said = (want) => until(`document.getElementById('area').dataset.last === ${JSON.stringify(want)}`);
    const mouse = (x, y, button = 'left') => {
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 });
    };
    const key = (keyCode) => {
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode });
    };
    /** A key goes down, or repeats while it is down, as a keyboard gives it: with its letter. "held": the keys down with it. */
    const down = async (keyCode, repeat = false, held = []) => {
      const char = keyCode === 'Enter' ? '\r' : keyCode === 'Space' ? ' ' : keyCode.length === 1 ? keyCode : '';
      const modifiers = repeat ? [...held, 'isAutoRepeat'] : held;
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (char) wc.sendInputEvent({ type: 'char', keyCode: char, modifiers });
      await sleep(40);
    };
    /** It repeats so many times and is let go. */
    const letGo = async (keyCode, repeats, held = []) => {
      for (let i = 0; i < repeats; i++) await down(keyCode, true, held);
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: held });
      await sleep(40);
    };
    const typed = async (keyCode, repeats = 0, held = []) => {
      await down(keyCode, false, held);
      await letGo(keyCode, repeats, held);
    };
    const rect = (sel) =>
      js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
    const press = async (sel) => {
      const r = await rect(sel);
      mouse(r.x + r.width / 2, r.y + r.height / 2);
    };
    const item = (id) => `[data-testid="menu.item"][data-id="${id}"]`;
    const OK = '[data-testid="dialog.ok"]';
    const CANCEL = '[data-testid="dialog.cancel"]';
    const FIELD = '[data-testid="dialog.field"]';
    const DIALOG = '[data-testid="dialog.root"]';
    const open = async (id) => {
      mouse(200, 200, 'right');
      await has('.dlg-menu');
      await press(item(id));
      await has(DIALOG);
      await gone('.dlg-menu');
    };

    check('the page is up', !!(await until("document.documentElement.hasAttribute('data-ready')")));
    wc.focus();
    // A small screen may give a smaller window than asked for.
    const [vw, vh] = await js('[innerWidth, innerHeight]');
    // The animations of the CSS move the menu while it grows: the places below are those of the end.
    await wc.insertCSS('* { animation: none !important; transition: none !important }');
    // The system's window for a file must never open here.
    await js(`window.__picked = []; HTMLInputElement.prototype.showPicker = function () { window.__picked.push(this.accept); };
      HTMLInputElement.prototype.click = function () { window.__picked.push('click ' + this.accept); }; 0`);

    // The menu.
    mouse(200, 220, 'right');
    check('the menu: a right click opens it', !!(await has('.dlg-menu')));
    const at = await rect('.dlg-menu');
    same('the menu: it stands at the cursor, though its parent is cut and moved', [at.x, at.y], [200, 220]);
    const back = await rect('.dlg-menu-back');
    same('the menu: its layer covers the whole window', [back.x, back.y, back.width, back.height], [0, 0, vw, vh]);
    const look = await js(`(() => { const b = getComputedStyle(document.querySelector('.dlg-menu-back'));
      return [b.backgroundColor, b.paddingTop, b.borderTopWidth, b.color === getComputedStyle(document.body).color]; })()`);
    same("the menu: nothing of the browser's popover is in its look", look, ['rgba(0, 0, 0, 0)', '0px', '0px', true]);
    await press(item('off'));
    await press('.dlg-menu .ghead');
    await sleep(150);
    same(
      'the menu: a disabled item and a label of a group leave it open',
      await js(`!!document.querySelector('.dlg-menu')`),
      true,
    );
    key('Escape');
    check('the menu: Esc closes it', !!(await gone('.dlg-menu')) && (await last()) === 'menu:null', await last());
    same(
      'the menu: its press of Esc did not reach the page',
      await js(`document.getElementById('area').dataset.keys`),
      '0',
    );
    mouse(vw - 70, vh - 70, 'right');
    await has('.dlg-menu');
    const corner = await rect('.dlg-menu');
    same(
      'the menu: in the corner it opens to the left and up',
      [Math.round(corner.right), Math.round(corner.bottom)],
      [vw - 70, vh - 70],
    );
    mouse(10, 10);
    check('the menu: a press outside closes it', !!(await gone('.dlg-menu')));
    same('the menu: no click of it reached the page', await js(`document.getElementById('area').dataset.reached`), '0');

    // The keys of an open menu (divergence: D-099). Where the focus and the next key go after it: term-next.cjs, pages-menu.cjs.
    const pointed = async () => {
      mouse(200, 220, 'right');
      await has('.dlg-menu');
      await sleep(80);
    };
    /** The item of the keys: the one with the focus and the one that is lit. */
    const chosen = () =>
      js(`(() => { const a = document.activeElement;
        return [a.matches('.dlg-menu') ? 'the menu' : a.dataset.id || a.dataset.testid || a.localName,
          [...document.querySelectorAll('.dlg-menu .item')].filter((e) => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').map((e) => e.dataset.id).join()]; })()`);
    const walk = async (...keys) => {
      const went = [];
      for (const k of keys) {
        await typed(k);
        went.push((await chosen())[0]);
      }
      return went;
    };
    await pointed();
    same('the menu: it has the focus, and no item is chosen yet', await chosen(), ['the menu', '']);
    same(
      'the menu: its roles, and an item that cannot be chosen says so',
      await js(
        `[document.querySelector('.dlg-menu').role, ...[...document.querySelectorAll('.dlg-menu > *')].map((e) => e.role + (e.ariaDisabled ? ' off' : ''))]`,
      ),
      ['menu', 'menuitem', 'menuitem', 'separator', 'null', 'menuitem off', 'menuitem', 'menuitem'],
    );
    same(
      'the menu: the arrows, Home and End go over the items, round the ends, and stop at a disabled one too',
      await walk('Down', 'Down', 'Down', 'Down', 'Down', 'Down', 'Up', 'Home', 'Up', 'End'),
      ['rename', 'confirm', 'off', 'color', 'long', 'rename', 'long', 'rename', 'long', 'long'],
    );
    same('the menu: the item of the keys is lit, and only it', await chosen(), ['long', 'long']);
    await sleep(600);
    same(
      'the menu: a letter goes to the item that begins with it, more letters to the nearer one',
      await walk('n', 'o'),
      ['off', 'off'],
    );
    await typed('Enter');
    await typed('Space');
    same('the menu: Enter and the space bar do not choose a disabled item', await chosen(), ['off', '']);
    const [px, py] =
      await js(`(() => { const r = document.querySelector(${JSON.stringify(item('color'))}).getBoundingClientRect();
      return [Math.round(r.x + 20), Math.round(r.y + 10)]; })()`);
    for (const dx of [0, 4]) {
      wc.sendInputEvent({ type: 'mouseMove', x: px + dx, y: py });
      await wc.capturePage();
      await sleep(80);
    }
    same('the menu: the item under the pointer is the lit one', await chosen(), ['color', 'color']);
    await typed('Down');
    same('the menu: then a key goes on from it, and one item is lit though the pointer rests', await chosen(), [
      'long',
      'long',
    ]);
    // The kit has a state of its own until the first frames are drawn, and they are now.
    await press(item('off'));
    same(
      'the menu: a press on a disabled item leaves it open after its first frames too',
      await js(`!!document.querySelector('.dlg-menu')`),
      true,
    );
    await typed('Tab');
    check('the menu: Tab closes it', !!(await gone('.dlg-menu')) && (await last()) === 'menu:null', await last());
    await pointed();
    await typed('Enter');
    await typed('Space');
    same('the menu: Enter and the space bar with no item chosen do nothing', await chosen(), ['the menu', '']);
    await typed('Down');
    await typed('Down');
    await typed('Enter', 3);
    same(
      'the menu: Enter chooses the item; held down it does not answer the dialog that the item opens',
      [await last(), (await chosen())[0]],
      ['menu:confirm', 'dialog.cancel'],
    );
    await typed('Escape', 3);
    check('the dialog: Esc closes it', !!(await gone(DIALOG)) && (await last()) === 'confirm:false', await last());
    await pointed();
    await typed('End');
    await typed('Space');
    same('the menu: the space bar chooses the item', [await last(), !!(await has(DIALOG))], ['menu:long', true]);
    await typed('Escape');
    await gone(DIALOG);
    await pointed();
    await typed('Escape', 3);
    check(
      'the menu: Esc held down closes it',
      !!(await gone('.dlg-menu')) && (await last()) === 'menu:null',
      await last(),
    );
    same('the menu: the page heard none of these keys', await js(`document.getElementById('area').dataset.keys`), '0');
    await pointed();
    mouse(420, 300, 'right');
    await until(`document.querySelector('.dlg-menu')?.getBoundingClientRect().x === 420`);
    same(
      'the menu: a right click beside it opens it there, and there is one',
      [
        (await rect('.dlg-menu')).x,
        (await rect('.dlg-menu')).y,
        await js(`document.querySelectorAll('.dlg-menu').length`),
      ],
      [420, 300, 1],
    );
    await typed('Escape');
    await gone('.dlg-menu');

    // A menu under its button, with another one beside an item.
    const sides = () => js(`document.querySelectorAll('.dlg-menu-side[data-open]').length`);
    // As Enter does on a button; the key itself would count as one the page heard.
    await js(`(() => { const b = document.getElementById('from'); b.focus(); b.click(); })()`);
    await has('.dlg-menu');
    await until(`document.activeElement.dataset.id === 'first'`);
    same('the menu of a button: a key opens it on its first item', await chosen(), ['first', 'first']);
    const [from, below] = [await rect('#from'), await rect('.dlg-menu')];
    check(
      'the menu of a button: it stands under it and does not cover it',
      below.y > from.bottom && below.x === from.x,
      `${below.x}, ${below.y} under ${from.x}, ${from.bottom}`,
    );
    same(
      'the menu beside an item: the arrow opens it on its first item, the arrow back closes it to that item',
      [await walk('Down', 'Right', 'Down', 'Up', 'Left'), await sides()],
      [['more', 'inner', 'other', 'inner', 'more'], 0],
    );
    await typed('Enter');
    await until(`document.activeElement.dataset.id === 'inner'`);
    const [whole, beside] = [await rect('.dlg-menu'), await rect('.dlg-menu .dlg-menu')];
    check(
      'the menu beside an item: it stands beside the whole menu, inside the window',
      beside.x >= whole.right && beside.right <= vw && beside.bottom <= vh,
      `${beside.x} beside ${whole.right}`,
    );
    await typed('Escape');
    same(
      'the menu beside an item: Esc closes both, and the button has the focus again',
      [!!(await gone('.dlg-menu')), await last(), await until(`document.activeElement.id === 'from'`)],
      [true, 'menu:null', true],
    );
    await press('#from');
    await has('.dlg-menu');
    await sleep(80);
    same('the menu of a button: a press opens it with no item chosen', await chosen(), ['the menu', '']);
    await press(item('more'));
    await has('.dlg-menu-side[data-open]');
    same(
      'the menu beside an item: a press opens it and chooses nothing',
      [await last(), await sides()],
      ['menu:null', 1],
    );
    await sleep(80);
    // The pointer goes from an item of it to its edge, where no item is: Enter must not choose the item it has left.
    const pointTo = async (at) => {
      for (const dx of [0, 1]) {
        wc.sendInputEvent({ type: 'mouseMove', x: at.x + dx, y: at.y });
        await wc.capturePage();
        await sleep(80);
      }
    };
    const inner = await rect(item('inner'));
    await pointTo({ x: Math.round(inner.x + 20), y: Math.round(inner.y + inner.height / 2) });
    const under = await chosen();
    const rim =
      await js(`(() => { const p = document.querySelector('.dlg-menu .dlg-menu'), r = p.getBoundingClientRect(), x = Math.round(r.x + 20);
      for (let y = Math.ceil(r.y); y < r.bottom; y++) if (document.elementFromPoint(x, y) === p) return { x, y };
      return null; })()`);
    if (rim) await pointTo(rim);
    const left = await chosen();
    await typed('Enter');
    same(
      'the menu beside an item: the pointer goes from its item to its edge: none of its items is lit, and Enter chooses none',
      [under, !!rim, left, await last(), !!(await js(`document.querySelector('.dlg-menu .dlg-menu')`))],
      [['inner', 'more,inner'], true, ['the menu', 'more'], 'menu:null', true],
    );
    await press(item('inner'));
    same(
      'the menu beside an item: a press chooses, and an item that leads to a new tab gives the focus to nobody',
      [!!(await gone('.dlg-menu')), await last(), (await sleep(150), await js('document.activeElement.localName'))],
      [true, 'menu:inner', 'body'],
    );

    await js(`(() => { const b = document.body.appendChild(document.createElement('button')); b.id = 'brief'; b.focus();
      document.getElementById('area').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 220 })); })()`);
    await has('.dlg-menu');
    await js(`document.getElementById('brief').remove()`);
    await typed('Escape');
    check(
      'the menu: what had the focus has gone meanwhile: the menu closes, the focus goes to nothing',
      !!(await gone('.dlg-menu')) && (await chosen())[0] === 'body',
      (await chosen())[0],
    );

    // "Rename", opened by an item of the menu with one field of the model for both.
    await open('rename');
    same(
      'rename: the dialog stays after its menu; the field has the focus, its text is selected',
      await js(`(() => { const f = document.activeElement;
        return [f.dataset.testid, f.value.slice(f.selectionStart, f.selectionEnd)]; })()`),
      ['dialog.field', 'One'],
    );
    const dlg = await rect('.dlg');
    same('rename: 400 points wide, in the middle', [dlg.width, Math.round(dlg.x + dlg.width / 2)], [400, vw / 2]);
    await wc.insertText('Two');
    await until(`document.querySelector('${FIELD}').value === 'Two'`);
    key('Enter');
    check('rename: what is typed and Enter', !!(await said('rename:Two')), await last());
    await open('rename');
    await wc.insertText('Two');
    key('Escape');
    check('rename: Esc', !!(await said('rename:null')), await last());
    check('rename: nothing is left open', !!(await gone(DIALOG)));

    // "Are you sure?".
    await open('confirm');
    same('confirm: "Cancel" has the focus', await js('document.activeElement.dataset.testid'), 'dialog.cancel');
    key('Enter');
    await gone(DIALOG);
    const enter = await last();
    check('confirm: Enter right away does not agree', enter !== 'confirm:true', enter);
    if (await js(`!!document.querySelector('${DIALOG}')`)) await press(CANCEL);
    await gone(DIALOG);
    await open('confirm');
    await press(OK);
    check('confirm: the button agrees', !!(await said('confirm:true')), await last());

    // A question that names many files (divergence: D-091).
    await open('long');
    const long = await js(`(() => { const m = document.querySelector('.dlg .msg');
      return { more: m.scrollHeight > m.clientHeight, wide: m.scrollWidth > m.clientWidth, y: getComputedStyle(m).overflowY }; })()`);
    same('a long question: its text scrolls down, not aside', long, { more: true, wide: false, y: 'auto' });
    const [box, words, no, yes] = [await rect('.dlg'), await rect('.dlg .msg'), await rect(CANCEL), await rect(OK)];
    check(
      'a long question: both buttons are under the text, in the dialog, in the window',
      [no, yes].every((b) => words.bottom <= b.y && b.height > 20 && b.bottom <= box.bottom) && box.bottom <= vh,
      JSON.stringify({ box, words, no, yes, vh }),
    );
    await press(OK);
    check('a long question: its button is there to press', !!(await said('long:true')), await last());

    // "Color and icon" of a project: a picture and an icon of one's own.
    await wc.debugger.attach('1.3');
    const cdp = (m, p) => wc.debugger.sendCommand(m, p);
    const give = async (sel, file) => {
      const { root } = await cdp('DOM.getDocument', { depth: 0 });
      const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      await cdp('DOM.setFileInputFiles', { nodeId, files: [file] });
    };
    const put = (name, body) => {
      const f = path.join(DATA, name);
      fs.writeFileSync(f, body);
      return f;
    };
    const png = electron.nativeImage.createFromBitmap(Buffer.alloc(300 * 200 * 4, 200), { width: 300, height: 200 });
    const IMAGE = '.ci-image input[type=file]';
    const ERROR = `document.querySelector('.ci-image-err').textContent`;
    const shown = (size) =>
      until(`(() => { const i = document.querySelector('.prev .pic img');
        return !!i && i.complete && i.naturalWidth + 'x' + i.naturalHeight === '${size}'; })()`);
    await open('color');
    same(
      'color: 30 colours, the dialog 520 points wide',
      [await js(`document.querySelectorAll('.sw').length`), (await rect('.dlg')).width],
      [30, 520],
    );
    same(
      'color: the hidden fields for a file are not seen',
      await js(`[...document.querySelectorAll('input[type=file]')].map((i) => i.offsetWidth)`),
      [0, 0],
    );
    await press('.ci-upload');
    await press('.ci-own-add');
    await until('window.__picked.length === 2');
    same('color: both buttons ask for a file', await js('window.__picked.map((s) => s.replace("click ", ""))'), [
      'image/*,.svg,image/svg+xml',
      '.svg,image/svg+xml',
    ]);
    await give(IMAGE, put('photo.png', png.toPNG()));
    check('color: a photo of 300x200 is made 128x85', !!(await shown('128x85')));
    await give(IMAGE, put('plain.svg', 'hello'));
    check(
      'color: a file that is not svg says so (divergence: D-039)',
      !!(await until(`${ERROR}.includes('no svg picture')`)),
      await js(ERROR),
    );
    await give(IMAGE, put('broken.png', 'hello'));
    check('color: a broken picture says so', !!(await until(`${ERROR}.includes('cannot be read')`)), await js(ERROR));
    await give(
      IMAGE,
      put(
        'drawing.svg',
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10"/></svg>',
      ),
    );
    check(
      'color: a drawing without a size is stretched to 128x64, the error is gone',
      !!(await shown('128x64')) && (await js(ERROR)) === '',
    );
    await press('.grid .g[data-n="folder"]');
    check('color: an icon of the grid takes the picture off', !!(await gone('.prev .pic img')));
    await give('.ci-own input[type=file]', put('dot.svg', '<svg viewBox="0 0 9 9"><circle r="4"/></svg>'));
    check('color: an own icon is added and chosen', !!(await has('.ci-own .g.on[data-n^="my-"]')));
    await press('.ci-own .g');
    await js(`document.querySelector('.ci-own .del').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
    check('color: and removed again', !!(await gone('.ci-own .g')));
    await js(`document.querySelector('.dlg').focus()`);
    key('Enter');
    const want = `color:${JSON.stringify({ color: '#C87814', icon: 'cpu', image: '' })}`;
    check('color: Enter gives the choice', !!(await said(want)), await last());
    same(
      'no press of a dialog reached a shortcut of the page',
      await js(`document.getElementById('area').dataset.keys`),
      '0',
    );
    key('a');
    check('a press after them does', !!(await until(`document.getElementById('area').dataset.keys === '1'`)));

    // The keys of an open dialog, and where the next letter goes after it (divergence: D-102): it went to #under before.
    // The windows of the program itself: term-next.cjs, pages-menu.cjs, parts-next.cjs.
    await js(`(() => { const f = document.body.appendChild(document.createElement('textarea')); f.id = f.dataset.id = 'under';
      f.style = 'position:fixed;left:0;top:0;width:50px;height:50px'; })()`);
    const over = async (id, framed = false) => {
      await js(`(() => { const f = document.getElementById('under'); f.value = ''; f.focus(); })()`);
      await open(id);
      // The kit moves the focus by itself in its first frames, and a hidden window draws one when it is asked to.
      for (let i = 0; framed && i < 3; i++) await wc.capturePage();
      await sleep(60);
    };
    const focusAt = async () => (await chosen())[0];
    /** What a dialog could leave behind on the page. */
    const rest = () =>
      js(`[document.querySelectorAll('[aria-hidden], [inert], [popover]').length,
        document.body.getAttribute('style'), document.documentElement.getAttribute('style')]`);
    const before = await rest();
    const told = () =>
      js(`(() => { const d = document.querySelector('.dlg');
        const words = (a) => (d.getAttribute(a) ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? 'nothing').join();
        return [d.role, d.ariaModal, words('aria-labelledby'), words('aria-describedby'), document.activeElement.ariaLabel,
          !!document.getElementById('under').closest('[aria-hidden="true"], [inert]')]; })()`);
    for (const [id, said_] of [
      ['confirm', ['alertdialog', 'true', 'Remove?', 'OneFiles stay', null, true]],
      ['rename', ['dialog', 'true', 'Rename', '', 'Rename', true]],
      ['color', ['dialog', 'true', 'Color and icon', '', null, true]],
    ]) {
      await over(id, true);
      same(`${id}: what a screen reader is told of it, and that the page under it is not there`, await told(), said_);
      await typed('Escape');
      await gone(DIALOG);
    }
    for (const [id, walk, went] of [
      ['confirm', ['Tab', 'Tab', 'Tab'], ['dialog.ok', 'dialog.cancel', 'dialog.ok']],
      ['confirm', ['Shift', 'Shift', 'Shift'], ['dialog.ok', 'dialog.cancel', 'dialog.ok']],
      ['rename', ['Tab', 'Tab', 'Tab'], ['dialog.cancel', 'dialog.ok', 'dialog.field']],
      ['rename', ['Shift', 'Shift', 'Shift'], ['dialog.ok', 'dialog.cancel', 'dialog.field']],
      // The focus of this one starts on the dialog itself. Its first element is the field for a colour of one's own.
      [
        'color',
        ['Shift', 'Shift', 'Tab', 'Tab', 'Shift'],
        ['dialog.ok', 'dialog.cancel', 'dialog.ok', 'input', 'dialog.ok'],
      ],
    ]) {
      await over(id, true);
      const now = [];
      for (const step of walk) {
        await typed('Tab', 0, step === 'Shift' ? ['shift'] : []);
        now.push(await focusAt());
      }
      same(`${id}: Tab goes round inside it (${walk.join(', ')})`, now, went);
      await typed('Escape');
      await gone(DIALOG);
    }
    // With Ctrl, Alt or Meta it is a key of the window or of the system. Enter answers what it would have answered without it.
    for (const [id, answer, steps, name] of [
      ['confirm', 'confirm:false', 0, ''],
      ['confirm', 'confirm:true', 1, ', on the last button'],
      ['rename', 'rename:null', 0, ''],
      ['color', want, 0, ', on the dialog itself'],
    ]) {
      await over(id, true);
      for (let i = 0; i < steps; i++) await typed('Tab');
      const from = await focusAt();
      const now = [];
      for (const held of [['control'], ['control', 'shift'], ['alt'], ['meta', 'shift']]) {
        await typed('Tab', 0, held);
        now.push(await focusAt());
      }
      await typed('Enter');
      await gone(DIALOG);
      same(
        `${id}${name}: Tab with Ctrl, Alt or Meta leaves the focus where it is, then Enter`,
        [now, await last()],
        [now.map(() => from), answer],
      );
    }
    // The same where the focus is nowhere. A field that has taken it from the dialog keeps its keys.
    const chord = async (move) => {
      await over('confirm', true);
      await js(move);
      await js(`window.addEventListener('keydown', (e) => { window.kept = e.defaultPrevented; }, { once: true })`);
      await typed('Tab', 0, ['control', 'shift']);
      const got = [await focusAt(), await js('window.kept')];
      await typed('Escape');
      await gone(DIALOG);
      return got;
    };
    same('Ctrl+Shift+Tab with the focus nowhere leaves it there', await chord('document.activeElement.blur()'), [
      'body',
      true,
    ]);
    same(
      'Ctrl+Shift+Tab in a field under the dialog is left to the field',
      await chord(`document.getElementById('under').focus()`),
      ['under', false],
    );
    // What the person does before the first frame of the dialog stays done.
    await over('rename');
    await typed('T');
    for (let i = 0; i < 3; i++) await wc.capturePage();
    await typed('w');
    same(
      'letters typed before and after the first frame are both in the field',
      await js('document.activeElement.value'),
      'Tw',
    );
    await typed('Escape');
    await gone(DIALOG);
    await over('confirm');
    await typed('Tab');
    for (let i = 0; i < 3; i++) await wc.capturePage();
    await sleep(60);
    same('Tab before the first frame is not taken back', await focusAt(), 'dialog.ok');
    await typed('Escape');
    await gone(DIALOG);
    await over('rename');
    await typed('Backspace');
    await typed('Enter');
    same(
      'an empty name and Enter: nothing is answered, the field keeps the focus',
      [await last(), await focusAt()],
      ['menu:rename', 'dialog.field'],
    );
    await typed('Escape');
    await gone(DIALOG);
    // The browser shows the ring by what was pressed before: after a press on a button or in a field a question came without it.
    const ringed = () =>
      js(`(() => { const a = document.activeElement;
        return [a.dataset.testid, a.matches(':focus-visible'), getComputedStyle(a).outlineStyle]; })()`);
    const RINGED = ['dialog.cancel', true, 'solid'];
    for (const { name, asks } of [
      { name: 'a button', asks: () => press('#ask') },
      { name: 'a field, then the menu', asks: () => press('#under').then(() => open('confirm')) },
    ]) {
      await asks();
      await has(DIALOG);
      for (let i = 0; i < 3; i++) await wc.capturePage();
      await sleep(60);
      same(`a question after a press on ${name} shows which button Enter presses`, await ringed(), RINGED);
      await typed('Escape');
      await gone(DIALOG);
    }
    await over('confirm', true);
    same('a question opened with the mouse shows which button Enter presses', await ringed(), RINGED);
    mouse(20, 20);
    mouse(vw - 20, vh - 20, 'right');
    await sleep(80);
    const stayed = [await focusAt(), await js(`document.querySelectorAll('.dlg, .dlg-menu').length`)];
    await press('.dlg .msg');
    await typed('Enter');
    same(
      'a press beside a dialog or on its words answers nothing, and Enter after it agrees to nothing',
      [...stayed, await last(), await focusAt()],
      ['dialog.cancel', 1, 'menu:confirm', 'div'],
    );
    await typed('Escape');
    await gone(DIALOG);

    // Enter opens the question from a button and is still held: its repeats would press "Cancel", which has the focus.
    await js(`document.getElementById('ask').focus()`);
    await down('Enter');
    await has(DIALOG);
    for (let i = 0; i < 3; i++) await wc.capturePage();
    await letGo('Enter', 4);
    same(
      'a question opened by Enter that is still held: the repeats answer nothing',
      [await last(), await focusAt()],
      ['menu:confirm', 'dialog.cancel'],
    );
    await typed('Enter');
    await gone(DIALOG);
    same('… and a new press of Enter answers it', await last(), 'confirm:false');

    const CROSS = '.dlg .x';
    for (const [id, name, how, answer] of [
      ['confirm', 'Esc', () => typed('Escape'), 'confirm:false'],
      ['confirm', 'Esc held down', () => typed('Escape', 3), 'confirm:false'],
      ['confirm', '"Cancel"', () => press(CANCEL), 'confirm:false'],
      ['confirm', 'the cross', () => press(CROSS), 'confirm:false'],
      ['confirm', 'the button that agrees', () => press(OK), 'confirm:true'],
      ['confirm', 'Tab, then Enter held down', () => typed('Tab').then(() => typed('Enter', 3)), 'confirm:true'],
      ['rename', 'Esc', () => typed('Escape'), 'rename:null'],
      ['rename', 'the cross', () => press(CROSS), 'rename:null'],
      ['rename', '"Done"', () => press(OK), 'rename:null'],
      ['rename', 'a new name and Enter held down', () => typed('T').then(() => typed('Enter', 3)), 'rename:T'],
      ['color', 'Esc', () => typed('Escape'), 'color:null'],
      ['color', 'Enter held down', () => typed('Enter', 3), want],
    ])
      for (const framed of [false, true]) {
        await over(id, framed);
        await how();
        const closed = !!(await gone(DIALOG));
        await sleep(60);
        await typed('x');
        same(
          `${id} closed by ${name}${framed ? ' after its first frames' : ''}: the next letter goes where it went before, alone`,
          [closed, await last(), await focusAt(), await js(`document.getElementById('under').value`)],
          [true, answer, 'under', 'x'],
        );
      }
    await over('rename', true);
    await js(
      `document.getElementById('area').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 220 }))`,
    );
    await has('.dlg-menu');
    await sleep(80);
    const instead = [await js(`document.querySelectorAll('.dlg').length`), await focusAt()];
    await typed('Escape');
    await gone('.dlg-menu');
    same(
      'a menu in the place of a dialog has the focus, and gives it back',
      [...instead, await focusAt()],
      [0, 'the menu', 'under'],
    );
    // The menu gives the focus back while its dialog is still on the way.
    await js(`document.activeElement.blur();
      window.late = (e) => e.target.querySelector('.dlg') && document.getElementById('under').focus();
      document.addEventListener('beforetoggle', window.late, { capture: true })`);
    await open('rename');
    await js(`document.removeEventListener('beforetoggle', window.late, { capture: true })`);
    await sleep(60);
    const late = await focusAt();
    await typed('Escape');
    await gone(DIALOG);
    await sleep(60);
    same(
      'the focus came to a field as the dialog opened: it goes back there',
      [late, await focusAt()],
      ['dialog.field', 'under'],
    );
    await over('rename', true);
    await js(`document.getElementById('under').remove()`);
    await typed('Escape');
    await gone(DIALOG);
    same('what had the focus has gone meanwhile: it goes to nothing', await focusAt(), 'body');
    same('nothing of the dialogs is left on the page', await rest(), before);

    // A key that is still held chooses nothing, neither the one that opened the menu nor the one that opened the menu beside
    // an item (divergence: D-099). These are pressed on the button itself, so the page hears them: its count is done above.
    await js(`document.getElementById('from').focus()`);
    /** `keyCode` is held until the item `first` has the focus and some repeats more: the item, the menus beside, the answer. */
    const held = async (keyCode, first) => {
      await down(keyCode);
      await until(`document.activeElement.dataset.id === '${first}'`);
      await letGo(keyCode, 4);
      await sleep(100);
      return [(await chosen())[0], await sides(), await last()];
    };
    for (const k of ['Enter', 'Down']) {
      const before = await last();
      const got = await held(k, 'first');
      same(`the menu of a button: ${k} held on the button stays on the first item`, got, ['first', 0, before]);
      await typed('Escape');
      await gone('.dlg-menu');
      await until(`document.activeElement.id === 'from'`);
    }
    for (const k of ['Enter', 'Space']) {
      await typed('Enter');
      await until(`document.activeElement.dataset.id === 'first'`);
      await typed('Down');
      const got = await held(k, 'inner');
      same(`the menu beside an item: ${k} held on the item opens it and chooses nothing`, got, [
        'inner',
        1,
        'menu:null',
      ]);
      mouse(vw - 10, vh - 10);
      await gone('.dlg-menu');
      const back = await until(`document.activeElement.id === 'from'`);
      same(`the menu beside an item: after ${k} held there a press outside gives the focus back`, back, true);
      await js(`document.getElementById('from').focus()`);
    }
    await typed('Enter');
    await until(`document.activeElement.dataset.id === 'first'`);
    await typed('Enter');
    check('the menu of a button: a new press chooses', !!(await said('menu:first')), await last());
    check('the CSP refused nothing, no errors in the console', errors.length === 0, errors.join(' | ').slice(0, 500));
    check('the window was never visible', !w.isVisible());
    if (process.env.SMOKE_SHOTS) {
      // The first picture of a hidden window is of the frame before.
      await wc.capturePage();
      for (const id of ['rename', 'confirm', 'color', 'menu']) {
        if (id === 'menu') mouse(200, 200, 'right');
        else await open(id);
        await sleep(200);
        fs.writeFileSync(path.join(process.env.SMOKE_SHOTS, `${id}.png`), (await wc.capturePage()).toPNG());
        key('Escape');
        await gone(id === 'menu' ? '.dlg-menu' : DIALOG);
      }
    }
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};
app.whenReady().then(run);
