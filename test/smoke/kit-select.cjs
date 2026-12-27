// The list to choose from on the kit (renderer/next/src/shared/kit/select.ts) in a hidden window: what the unit tests cannot
// see, for it needs a browser: real keys and presses, the focus, the place. The page is renderer/next/kit-probe.html, built
// by run-kit.cjs into SMOKE_PROBE. The <select> of today is compared while it is closed; its open list is never opened
// here: Chromium shows it in a window of its own.
// Usage: electron test/smoke/kit-select.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-kit.cjs;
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
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'kit-select');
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

const run = async () => {
  protocol.handle('probe', (req) => net.fetch(pathToFileURL(fileOf(req.url)).href));
  const w = new BrowserWindow({
    show: false,
    useContentSize: true,
    width: 900,
    height: 700,
    webPreferences: { sandbox: true },
  });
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
    const mouse = (x, y, button = 'left', types = ['mouseDown', 'mouseUp']) => {
      for (const type of types) wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 });
    };
    /** A press as a keyboard makes it: a key with a letter gives the letter too. `times`: held down, with its repeats. */
    const key = async (keyCode, modifiers = [], times = 0) => {
      const letter = { Enter: '\r', Space: ' ' }[keyCode] ?? (keyCode.length === 1 ? keyCode : null);
      for (let i = 0; i <= times; i++) {
        const mods = i ? [...modifiers, 'isAutoRepeat'] : modifiers;
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: mods });
        if (letter) wc.sendInputEvent({ type: 'char', keyCode: letter, modifiers: mods });
        if (times) await sleep(40);
      }
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await sleep(60);
    };
    const keys = async (...all) => {
      for (const k of all) await key(k);
    };
    const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    /** The place of an element; nowhere, when it is not there. */
    const rect = (sel) =>
      js(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect() ?? new DOMRect(-1, -1, 0, 0);
        return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; })()`);
    const centre = async (sel) => {
      if (!(await count(sel))) return check(`${sel} is there to be pressed`, false) ?? [0, 0];
      const r = await rect(sel);
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    const press = async (sel, button) => {
      mouse(...(await centre(sel)), button);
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
    const BOX = '[data-testid="list"]';
    const POPUP = '[role="listbox"]';
    const item = (value) => `[role="option"][data-id="${value}"]`;
    /** What has the focus: `list` for the button, `option …` for an option, `options` for the open list, else the id. */
    const focus = () =>
      js(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'nothing';
        return a.role === 'option' ? 'option ' + a.dataset.id : a.role === 'listbox' ? 'options' : a.dataset.testid || a.id || a.tagName; })()`);
    const put = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.focus()`);
    const shown = () => js(`document.querySelector('${BOX}')?.textContent ?? null`);
    /** Whether an open list is on the page. */
    const isOpen = async () =>
      (await js(`document.querySelector('${BOX}')?.getAttribute('aria-expanded')`)) === 'true' &&
      !!(await count(POPUP));
    /** What #term got since the last look, but for the releases of keys: a terminal writes nothing of one to its program. */
    const got = async () => (await js('probe.got.splice(0)')).filter((what) => !what.startsWith('keyup'));
    const tell = (name, detail = null) =>
      js(`void document.dispatchEvent(new CustomEvent('${name}', { detail: ${JSON.stringify(detail)} }))`);
    /** The first picture of a hidden window is refused with this error while it has drawn no frame yet. */
    const snap = async (tries = 10) => {
      try {
        return await wc.capturePage();
      } catch (e) {
        if (!tries || !/UnknownVizError/.test(String(e))) throw e;
        wc.invalidate();
        await sleep(100);
        return snap(tries - 1);
      }
    };
    /** A hidden window draws a frame for sure only when it is asked for one, and the first may be the frame before. */
    const frames = async () => {
      for (let i = 0; i < 3; i++) {
        await snap();
        await sleep(60);
      }
    };
    const picture = async (name) => {
      if (!SHOTS) return;
      await frames();
      fs.writeFileSync(path.join(SHOTS, `${name}.png`), (await snap()).toPNG());
    };
    const PLAIN = { host: 'page', items: 'plain', value: 'a' };
    /** The list drawn anew. What a check left open is that check's own failure, not one of the next. */
    const draw = async (list = {}) => {
      await tell('probe-drop');
      // Not over the list: see the pointer at rest, below.
      mouse(880, 4, 'left', ['mouseMove']);
      await sleep(60);
      await answers();
      await put('#term');
      await got();
      await tell('probe-select', { list: { ...PLAIN, ...list } });
      await until(`!!document.querySelector('${BOX}, #native')`);
      await sleep(60);
    };
    /** … and opened by the keyboard. */
    const open = async (list, by = 'Space') => {
      await draw(list);
      await put(BOX);
      await key(by);
      if (!(await isOpen())) check(`the list is open (${JSON.stringify(list ?? {})})`, false);
    };
    /** The answers, whether the list is open, the focus. */
    const now = async () => [await answers(), await isOpen(), await focus()];

    check('the page is up', !!(await until("document.documentElement.hasAttribute('data-ready')")));
    const themes = require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ui-themes.js'));
    const look = (v) => js(`probe.look(${JSON.stringify(v)})`);
    await look(themes.look({ ui: 'termius', appearance: 'dark', systemDark: false }));
    wc.focus();
    const [vw, vh] = await js('[innerWidth, innerHeight]');
    // The animations of the CSS move the list while it grows: the places below are those of the end.
    await wc.insertCSS('* { animation: none !important; transition: none !important }');
    /** What a list must leave as it was: the marks on the page, the styles of the page, its own elements. */
    const rest = () =>
      js(`[document.querySelectorAll('[inert], [aria-hidden]:not(${BOX} *), .dlg-back, .dlg-menu-back, .dlg-menu, :popover-open').length,
        document.documentElement.getAttribute('style'), document.body.getAttribute('style')]`);
    const before = await rest();

    // The roles.
    await open();
    same(
      'the roles: a button with a list, its options, a group with a label',
      await js(`(() => { const b = document.querySelector('${BOX}'), l = document.querySelector('${POPUP}'), g = l.querySelector('[role=group]');
        return [b.role, b.ariaLabel, b.ariaExpanded, b.getAttribute('aria-controls') === l.id, l.ariaLabel, l.querySelectorAll('[role=option]').length,
          document.getElementById(g.getAttribute('aria-labelledby')).textContent, g.querySelectorAll('[role=option]').length,
          l.querySelector('[aria-selected=true]').dataset.id, l.querySelectorAll('[aria-selected=true]').length, l.querySelector('[aria-disabled]').dataset.id]; })()`),
      ['combobox', 'A list', 'true', true, 'A list', 8, 'Group', 5, 'a', 1, 'off'],
    );
    same('it opens on the chosen option', await focus(), 'option a');

    // Esc. In "Settings" the list stands in a dialog that hears Esc and Enter before anything in it.
    for (const host of ['page', 'old', 'kit']) {
      await open({ host });
      await keys('Down', 'Escape');
      same(`Esc closes the list alone and changes nothing (${host})`, await now(), [[], false, 'list']);
      same(`… the button shows what it did (${host})`, await shown(), 'Alpha');
      if (host === 'page') continue;
      check(`… the dialog is there (${host})`, !!(await count('.dlg')));
      await key('Escape');
      same(`… and the next Esc is the dialog's (${host})`, await answers(), ['host cancelled']);
      await open({ host });
      await key('Escape', [], 4);
      same(`the repeats of a held Esc do not close the dialog (${host})`, await now(), [[], false, 'list']);
    }

    // Enter, the space bar, Tab.
    for (const host of ['page', 'old', 'kit']) {
      for (const k of ['Enter', 'Space', 'Tab']) {
        await open({ host });
        await keys('Down', k);
        same(`${k} chooses the option, one answer (${host})`, await now(), [['list b'], false, 'list']);
        same(`… the button shows it (${host})`, await shown(), 'Beta');
      }
      await open({ host });
      await key('Down');
      await key('Enter', [], 6);
      same(`the repeats of a held Enter are for nobody (${host})`, await now(), [['list b'], false, 'list']);
      await open({ host });
      await key('Enter');
      same(`the chosen option again: no answer (${host})`, await now(), [[], false, 'list']);
      await open({ host });
      await keys('Down', 'Down', 'Enter');
      same(`Enter does not choose a disabled option (${host})`, await answers(), []);
      check(`… and the dialog does not agree (${host})`, !(await answers()).length);
      await draw({ host });
      await put(BOX);
      await key('Enter', [], 6);
      const [said] = await now();
      same(`a held Enter on the button chooses nothing (${host})`, said, []);
    }
    await open();
    const taken = await area('keys');
    await keys('Down', 'b', 'End', 'Enter');
    same('no shortcut of the page takes a key of the open list', await area('keys'), taken);

    // The keys in the open list.
    await open();
    const walk = [];
    for (const k of ['Down', 'Down', 'Down', 'Home', 'Up', 'End', 'Down', 'Up']) {
      await key(k);
      walk.push((await focus()).slice(7));
    }
    same('the arrows, Home and End go over the options and stop at the ends', walk, [
      'b',
      'off',
      'kitConfirm',
      '',
      '',
      'x',
      'x',
      'd',
    ]);
    await sleep(900);
    await key('b');
    const one = await focus();
    await key('b');
    const two = await focus();
    await sleep(900);
    await keys('d', 'e');
    same(
      'a letter goes to the option that begins with it, again to the next one',
      [one, two, await focus()],
      ['option b', 'option x', 'option d'],
    );
    same('no key of these answers', await answers(), []);

    // The closed list. A letter chooses, as in the list of the browser.
    const closed = async (native, value, ...all) => {
      await draw({ native, value });
      await put(native ? '#native' : BOX);
      await keys(...all);
      const out = [await answers(), native ? null : await isOpen()];
      await sleep(900);
      return out;
    };
    for (const [value, ...all] of [
      ['a', 'b'],
      ['a', 'b', 'b'],
      ['a', 'a'],
      ['b', 'd'],
      ['a', 'n'],
      ['gone', 'd'],
    ]) {
      const [[there], [here, isIt]] = [await closed(true, value, ...all), await closed(false, value, ...all)];
      same(
        `the closed list, from "${value}", ${all.join(' ')}: as the list of the browser`,
        [here, isIt],
        [there, false],
      );
    }
    for (const k of ['Down', 'Up', 'Enter', 'Space']) {
      await open({}, k);
      same(`${k} opens the closed list and changes nothing`, await now(), [[], true, 'option a']);
    }
    for (const k of ['Down', 'Right', 'Home', 'End', 'PageDown', 'F4']) {
      const [[there], here] = [k === 'F4' ? [[]] : await closed(true, 'b', k), await closed(false, 'b', k)];
      lines.push(
        `info ${k} on the closed list: the browser's ${JSON.stringify(there)}, the kit's ${JSON.stringify(here)}`,
      );
    }

    // The empty value is an option like the others, and a value that is not there shows nothing.
    await draw({ value: '' });
    same('the empty value is an option: the button shows its words', await shown(), 'Same as a tab');
    same('… and it is not marked as empty', await count(`${BOX}[data-placeholder]`), 0);
    await open({ value: 'a' });
    await keys('Home', 'Enter');
    same('… it can be chosen', await now(), [['list '], false, 'list']);
    await draw({ value: 'gone', native: true });
    const blank = await js(`document.getElementById('native').selectedOptions.length`);
    await draw({ value: 'gone' });
    same(
      'a value that is not there: nothing on the button, as in the list of the browser',
      [await shown(), blank],
      ['', 0],
    );
    await open({ value: 'gone' });
    same('… no option is marked', await count('[aria-selected=true]'), 0);
    await key('Escape');
    same('… Esc leaves it so', [await answers(), await shown()], [[], '']);
    await open({ value: 'gone' });
    await keys('Home', 'Enter');
    same('… an option can be chosen', await now(), [['list '], false, 'list']);

    // From outside: another value, and disabled, while the list is open.
    await open();
    await tell('probe-select', { list: { ...PLAIN, value: 'd' } });
    await sleep(80);
    same(
      'another value while it is open: shown at once, the list stays',
      [await shown(), ...(await now())],
      ['Delta', [], true, 'option a'],
    );
    await key('Escape');
    same('… and Esc does not bring the old one back', [await shown(), await answers()], ['Delta', []]);
    await open();
    await tell('probe-select', { list: { ...PLAIN, disabled: true } });
    await sleep(80);
    same('disabled while it is open: it closes, no answer', [await answers(), await isOpen()], [[], false]);
    await tell('probe-select', { list: PLAIN });
    await sleep(80);
    same('… and does not open by itself when it can be used again', await isOpen(), false);
    const off = [];
    for (const native of [true, false]) {
      const box = native ? '#native' : BOX;
      await draw({ disabled: true, native });
      await press(box);
      const pressed = await focus();
      await put('#term');
      await put(box);
      const asked = await focus();
      await js('document.activeElement.blur()');
      await keys('b', 'Down', 'Space');
      off.push([pressed, asked, await answers(), await count(`${POPUP}`)]);
    }
    same('a disabled list: no press and no key opens or changes it', off[1], ['nothing', 'term', [], 0]);
    same('… as the list of the browser', off[1], off[0]);

    // Presses.
    for (const host of ['page', 'old', 'kit']) {
      await draw({ host });
      await press(BOX);
      same(`a press opens it (${host})`, [await answers(), await isOpen()], [[], true]);
      await press(item('d'));
      same(`a press on an option chooses it, one answer (${host})`, await now(), [['list d'], false, 'list']);
      await draw({ host });
      await press(BOX);
      await press(item('off'));
      await press('.ghead');
      same(`a press on a disabled option or on a label chooses nothing, the list stays (${host})`, await now(), [
        [],
        true,
        await focus(),
      ]);
      await press(BOX);
      same(`a press on the button closes it (${host})`, await now(), [[], false, 'list']);
      await press(BOX);
      await answers();
      const reached = await area('reached');
      mouse(850, 650);
      same(`a press outside closes it alone (${host})`, await now(), [[], false, 'list']);
      same(`… and does not reach the page (${host})`, await area('reached'), reached);
    }
    /** The pointer goes there, in two steps: the page hears of a move with its next frame. */
    const goTo = async (x, y) => {
      for (const off of [1, 0]) {
        mouse(x + off, y, 'left', ['mouseMove']);
        await frames();
        await sleep(60);
      }
    };
    // A pointer at rest where the list opens, or under which the keys scroll it, chooses nothing.
    const restOn = async (list, sel) => {
      await open(list);
      const at = await centre(sel);
      await key('Escape');
      await goTo(...at);
      await key('Down');
      return at;
    };
    await restOn({}, item('x'));
    await frames();
    await sleep(150);
    same('the list opens on the chosen option over a pointer at rest', await focus(), 'option a');
    await key('Enter');
    same('… and Enter leaves the value', await now(), [[], false, 'list']);
    for (const wait of [0, 20, 50, 100, 200]) {
      await restOn({}, item('b'));
      await sleep(wait);
      await keys('End', 'Up', 'Enter');
      same(`… the keys choose their option (${wait} ms)`, await answers(), ['list d']);
    }
    const [px, py] = await restOn({ items: 'long', value: 'n40' }, '.dlg-menu');
    for (let i = 0; i < 30; i++) await key('Down');
    await sleep(150);
    same('… thirty times Down in a long list is the thirtieth option', await focus(), 'option n70');
    await goTo(px + 3, py + 2);
    const under = await js(`document.elementFromPoint(${px + 3}, ${py + 2}).closest('[role=option]')?.dataset.id`);
    same('… and the first move of the pointer takes the highlight', await focus(), `option ${under}`);
    await draw();
    await press(BOX);
    await goTo(...(await centre(item('b'))));
    same('the pointer that comes to an option highlights it', await focus(), 'option b');
    await goTo(...(await centre(item('off'))));
    await key('Enter');
    same('… Enter under a pointer on a disabled option chooses nothing', await answers(), []);
    await open();
    await goTo(...(await centre(item('d'))));
    await goTo(880, 4);
    same('… and it takes the highlight away with it', await count('[data-highlighted]'), 0);
    await key('Enter');
    same('… Enter then leaves the value', await now(), [[], false, 'list']);
    await open();
    await goTo(...(await centre(item('d'))));
    await keys('Up', 'Enter');
    same('… the keys go on from the option of the pointer', await answers(), ['list oldConfirm']);
    await draw();
    await press(BOX);
    const [x, y] = await centre(item('b'));
    for (let i = 0; i < 2; i++) mouse(x, y);
    same('a double press on an option: one answer', await answers(), ['list b']);
    await draw();
    mouse(...(await centre(BOX)), 'left', ['mouseDown']);
    await sleep(600);
    mouse(...(await centre(item('d'))), 'left', ['mouseMove', 'mouseUp']);
    same('pressed on the button, let go on an option: one answer', await now(), [['list d'], false, 'list']);
    await draw();
    await press(BOX);
    await frames();
    await press(item('d'));
    same('after the first frames a press chooses the option', await now(), [['list d'], false, 'list']);
    await press(BOX);
    await press(item('b'));
    same('… and so it does when opened again', await now(), [['list b'], false, 'list']);

    // The terminal, and the questions (D-050, D-051, D-053).
    same('nothing of all this reached the terminal', await got(), []);
    await open();
    await js('void probe.askFocus()');
    await sleep(60);
    same('a terminal that comes on the screen does not take the focus from the open list', await focus(), 'option a');
    await keys('Down', 'Enter');
    same('… it gets it when the list has gone', [...(await now()), await got()], [['list b'], false, 'term', []]);
    for (const kind of ['kitConfirm', 'oldConfirm'])
      for (const by of ['a key', 'a press']) {
        await open();
        if (by === 'a key') await keys('End', 'Up', 'Up', ...(kind === 'kitConfirm' ? ['Up'] : []), 'Enter');
        else await press(item(kind));
        same(`${kind}: an option that opens a question by ${by} leaves the focus to it`, await now(), [
          [`list ${kind}`],
          false,
          'dialog.cancel',
        ]);
        await frames();
        same(`${kind}: … after the first frames too`, await focus(), 'dialog.cancel');
        await key('Enter');
        same(`${kind}: … Enter is "no", and then the focus is on the list`, await now(), [
          [`${kind} false`],
          false,
          'list',
        ]);
      }
    for (const kind of ['kitConfirm', 'oldConfirm']) {
      await open();
      await tell('probe-open', { part: kind });
      await sleep(80);
      same(`${kind}: a question that comes by itself takes the place of the list`, await now(), [
        [],
        false,
        'dialog.cancel',
      ]);
      await key('Enter');
      same(`${kind}: … Enter answers it`, await now(), [[`${kind} false`], false, 'list']);
    }
    await open({ host: 'old' });
    await tell('probe-drop');
    await sleep(80);
    same('the list goes with its dialog, unanswered', [await answers(), await count(POPUP), await got()], [[], 0, []]);
    await put('#term');
    await key('Escape');
    same('… and leaves no key behind', await got(), ['keydown Escape']);
    same('… nor any mark on the page', await rest(), before);

    // The place.
    const inside = async (name) => {
      const [r, b] = [await rect('.dlg-menu'), await rect(BOX)];
      check(
        `${name}: the whole list is in the window`,
        r.x >= 0 && r.y >= 0 && r.right <= vw && r.bottom <= vh,
        JSON.stringify(r),
      );
      check(`${name}: it does not cover its button`, r.y >= b.bottom || r.bottom <= b.y, JSON.stringify([r, b]));
      check(`${name}: it is no narrower than its button`, r.width >= b.width, JSON.stringify([r, b]));
    };
    const marked = () =>
      js(
        `[...document.querySelectorAll('[role=option]')].filter((o) => o.querySelector(':scope > svg:not([visibility=hidden])')).map((o) => o.dataset.id)`,
      );
    await open();
    same('the chosen option has the mark of the menu, alone', await marked(), ['a']);
    const row = (await rect(item('b'))).height;
    await draw({ value: 'gone' });
    await press(BOX);
    same('… and none has it when the value is not there', await marked(), []);
    for (const low of [false, true])
      for (const items of ['plain', 'long']) {
        await open({ low, items, value: items === 'long' ? 'n40' : 'a' });
        await inside(`${items}${low ? ', at the lower right corner' : ''}`);
        const rows = await js(
          `Math.min(...[...document.querySelectorAll('[role=option]')].map((o) => o.getBoundingClientRect().height))`,
        );
        check('… its options are as high as in the menu', rows >= row && row > 20, JSON.stringify([rows, row]));
        const seenIn = (sel) =>
          js(`(() => { const o = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(), l = document.querySelector('.dlg-menu').getBoundingClientRect();
            return o.top >= l.top && o.bottom <= l.bottom; })()`);
        await frames();
        check(`… the chosen option is seen`, await seenIn('[aria-selected=true]'));
        await key('End');
        check(`… the last option is seen after End`, await seenIn('[role=option]:last-of-type'));
        await picture(`${items}${low ? '-low' : ''}`);
        await key('Escape');
      }
    await js(`document.body.style.padding = '8px'`);
    await open({ low: true, items: 'long', value: 'n40' });
    const framed = await rect('.dlg-menu');
    check(
      'it does not go under the frame of the window',
      framed.x >= 8 && framed.y >= 8 && framed.right <= vw - 8 && framed.bottom <= vh - 8,
      JSON.stringify(framed),
    );
    await key('Escape');
    await js(`document.body.removeAttribute('style')`);

    // Pictures: beside the list of today, in a dialog.
    if (SHOTS) {
      for (const [name, value] of [
        ['termius', themes.look({ ui: 'termius', appearance: 'dark', systemDark: false })],
        ['light', themes.look({ ui: 'kermach', appearance: 'light', systemDark: false })],
      ]) {
        await look(value);
        await draw({ host: 'old', native: true });
        await picture(`${name}-today`);
        await draw({ host: 'old' });
        await picture(`${name}-closed`);
        await press(BOX);
        await picture(`${name}-open`);
        await key('Down');
        await picture(`${name}-key`);
        await draw({ host: 'old', native: true, disabled: true });
        await picture(`${name}-today-disabled`);
        await draw({ host: 'old', disabled: true });
        await picture(`${name}-disabled`);
      }
    }
    same('no error and no warning on the page', errors, []);
  } catch (e) {
    check('the run', false, String((e && e.stack) || e));
  }
  done();
};

setTimeout(() => {
  check('the run ended in time', false);
  done();
}, 170000).unref();
app.whenReady().then(run);
