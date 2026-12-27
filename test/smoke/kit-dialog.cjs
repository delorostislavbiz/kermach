// The dialogs on the kit (renderer/next/src/shared/kit/modal.ts, confirm.ts, rename.ts) in a hidden window: what the unit
// tests cannot see, for it needs a browser: real keys and presses, the focus, what a screen reader is told. The page is
// renderer/next/kit-probe.html, built by run-kit.cjs into SMOKE_PROBE. Where the dialogs of the program (shared/modal.ts,
// confirm.ts, rename.ts) have the answer, the two are compared in the run; nothing is recorded.
// Usage: electron test/smoke/kit-dialog.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-kit.cjs;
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
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'kit-dialog');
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
    const mouse = (x, y, button = 'left') => {
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button, clickCount: 1 });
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
    const count = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const press = async (sel, button) => {
      if (!(await count(sel))) return check(`${sel} is there to be pressed`, false);
      const [x, y] =
        await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      mouse(x, y, button);
      await sleep(60);
    };
    const id = (name) => `[data-testid="${name}"]`;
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
    /** What has the focus: `dialog` for the dialog itself, else the testid, or the id, of the element. */
    const focus = () =>
      js(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'nothing';
        return a.matches('.dlg') ? 'dialog' : a.matches('.dlg-menu') ? 'menu' : a.dataset.id || a.dataset.testid || a.id || a.tagName; })()`);
    const picked = () =>
      js(
        `(() => { const a = document.activeElement; return (a.value ?? '').slice(a.selectionStart, a.selectionEnd); })()`,
      );
    const put = (what) => js(`document.getElementById('${what}').focus()`);
    /**
     * What #term got since the last look, but for the releases of keys: the dialog may be gone before the key is up, and a
     * terminal writes nothing of a release to its program.
     */
    const got = async () => (await js('probe.got.splice(0)')).filter((what) => !what.startsWith('keyup'));
    /** The releases alone. */
    const releases = async () => (await js('probe.got.splice(0)')).filter((what) => what.startsWith('keyup'));
    const tell = (name, detail = null) =>
      js(`void document.dispatchEvent(new CustomEvent('${name}', { detail: ${JSON.stringify(detail)} }))`);
    /** A picture. The first one of a hidden window is refused with this error while it has drawn no frame yet. */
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
    const show = async (part, at = { x: 200, y: 200, items: 'plain' }) => {
      await tell('probe-open', { part, ...at });
      await sleep(120);
    };
    const shut = async () => {
      // One that a check left open is that check's own failure, not one of the next.
      await tell('probe-drop');
      if (await count('.dlg-back, .dlg-menu-back')) await key('Escape');
      await sleep(60);
    };
    const open = async (part) => {
      await shut();
      await answers();
      await put('term');
      await got();
      await show(part);
      if (!(await count('.dlg'))) check(`${part} is open`, false);
    };
    /** What a dialog must leave as it was: the marks on the page, the styles of the page, its own elements. */
    const rest = () =>
      js(`[document.querySelectorAll('[aria-hidden], [inert], [data-dialog-portal], [data-dialog-blocker], [popover]').length,
        document.documentElement.getAttribute('style'), document.body.getAttribute('style')]`);
    /** Both kinds, one after the other: [what the one of the program does, what the one on the kit does]. */
    const both = async (what, how) => {
      const out = [];
      for (const kind of ['old', 'kit']) {
        await open(kind + what);
        out.push(await how(kind));
      }
      return out;
    };
    /** The answers without the name of the kind. */
    const said = async () => (await answers()).map((a) => a.slice(3));
    const asThere = async (name, what, how, want) => {
      const [old, kit] = await both(what, how);
      same(name, kit, want);
      same(`… as the dialog of the program`, kit, old);
    };

    check('the page is up', !!(await until("document.documentElement.hasAttribute('data-ready')")));
    const themes = require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ui-themes.js'));
    const look = (v) => js(`probe.look(${JSON.stringify(v)})`);
    await look(themes.look({ ui: 'termius', appearance: 'dark', systemDark: false }));
    wc.focus();
    await wc.insertCSS('* { animation: none !important; transition: none !important }');
    const before = await rest();

    // The first focus: the same at once and after the first frames, in which the kit moves the focus by itself.
    for (const [what, want] of [
      ['Confirm', ['dialog.cancel', '']],
      ['Rename', ['dialog.field', 'One']],
      // Nothing says where: the dialog itself, and not its first button, which removes.
      ['Plain', ['dialog', '']],
      ['Later', ['words', 'abcd']],
    ])
      await asThere(
        `${what}: the first focus, at once and after the first frames`,
        what,
        async () => {
          const first = [await focus(), await picked()];
          await frames();
          return [first, [await focus(), await picked()]];
        },
        [want, want],
      );
    // What the person does before the first frame stays done.
    await open('kitRename');
    await key('T');
    await frames();
    await key('w');
    same('a letter typed before the first frame stays in the field', await js('document.activeElement.value'), 'Tw');
    await open('kitConfirm');
    await key('Tab');
    await frames();
    same('Tab before the first frame is not taken back', await focus(), 'dialog.ok');

    // Enter and Esc. Nothing of them may reach the terminal under the dialog, or a shortcut of the page.
    await frames();
    const keys = await area('keys');
    for (const framed of [false, true]) {
      const when = framed ? 'after the first frames' : 'at once';
      const with_ = (how) => async () => {
        if (framed) await frames();
        await how();
        const answer = await said();
        return [answer, await count('.dlg'), await focus(), await got()];
      };
      const gone = (answer) => [[answer], 0, 'term', []];
      const kit = async (name, what, how, want) => {
        await open(`kit${what}`);
        same(`${name} (${when})`, await with_(how)(), want);
      };
      await kit('Confirm: Enter without a choice is "Cancel"', 'Confirm', () => key('Enter'), gone('Confirm false'));
      await kit('Confirm: Esc', 'Confirm', () => key('Escape'), gone('Confirm false'));
      await kit(
        'Confirm: Tab and Enter agree',
        'Confirm',
        async () => {
          await key('Tab');
          await key('Enter');
        },
        gone('Confirm true'),
      );
      await kit('Rename: Enter gives null for the same name', 'Rename', () => key('Enter'), gone('Rename null'));
      await kit(
        'Rename: a new name and Enter',
        'Rename',
        async () => {
          for (const k of ['T', 'w', 'o']) await key(k);
          await key('Enter');
        },
        gone('Rename Two'),
      );
      await kit('Rename: Esc', 'Rename', () => key('Escape'), gone('Rename null'));
      await kit('a frame with `enter`: Enter agrees', 'Plain', () => key('Enter'), gone('Plain entered'));
      await kit(
        'a frame with `enter`: on a button Enter presses the button',
        'Plain',
        async () => {
          await key('Tab');
          await key('Enter');
        },
        gone('Plain erased'),
      );
      await kit('a frame: Esc', 'Plain', () => key('Escape'), gone('Plain cancelled'));
    }
    await asThere(
      'Rename: an empty name is not taken, the dialog stays with the focus in the field',
      'Rename',
      async () => {
        await key('Backspace');
        await key('Enter');
        return [await said(), await count('.dlg'), await focus(), await got()];
      },
      [[], 1, 'dialog.field', []],
    );
    same('no shortcut of the page took a key of a dialog', await area('keys'), keys);

    // Tab goes round inside the dialog, past what cannot be pressed.
    const round = async (modifiers, n) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        await key('Tab', modifiers);
        out.push(await focus());
      }
      return out;
    };
    const tabs = async (what, forward, backward) => {
      for (const [name, modifiers, want] of [
        ['Tab', [], forward],
        ['Shift+Tab', ['shift'], backward],
      ]) {
        const [old, kit] = await both(what, async () => {
          await frames();
          return [await round(modifiers, want.length), await said(), await got()];
        });
        same(`${what}: ${name} goes round inside the dialog`, kit, [want, [], []]);
        lines.push(`info ${what}: ${name} in the dialog of the program: ${old[0].join(' ')}`);
      }
    };
    await tabs(
      'Confirm',
      ['dialog.ok', 'dialog.cancel', 'dialog.ok', 'dialog.cancel'],
      ['dialog.ok', 'dialog.cancel', 'dialog.ok', 'dialog.cancel'],
    );
    await tabs(
      'Rename',
      ['dialog.cancel', 'dialog.ok', 'dialog.field', 'dialog.cancel'],
      ['dialog.ok', 'dialog.cancel', 'dialog.field', 'dialog.ok'],
    );
    await tabs('Plain', ['erase', 'words', 'keep', 'erase', 'words'], ['keep', 'words', 'erase', 'keep', 'words']);

    // With Ctrl, Alt or Meta it is a key of the window or of the system, not a step: the focus stays where it is, and Enter
    // answers what it would have answered without it.
    const chords = ['control', 'alt', 'meta'].flatMap((m) => [[m, 'shift'], [m]]);
    const tab = async (n) => {
      for (let i = 0; i < n; i++) await key('Tab');
    };
    for (const { what, from, go = async () => {}, stays, answer } of [
      { what: 'Confirm', from: 'the first focus', stays: 'dialog.cancel', answer: ['Confirm false'] },
      { what: 'Confirm', from: 'the last button', go: () => tab(1), stays: 'dialog.ok', answer: ['Confirm true'] },
      { what: 'Confirm', from: 'the dialog itself', go: () => press('.dlg .msg'), stays: 'dialog', answer: [] },
      {
        what: 'Confirm',
        from: 'nothing',
        go: () => js('document.activeElement.blur()'),
        stays: 'nothing',
        answer: [],
      },
      { what: 'Rename', from: 'the field', stays: 'dialog.field', answer: ['Rename null'] },
      { what: 'Rename', from: 'the last button', go: () => tab(2), stays: 'dialog.ok', answer: ['Rename null'] },
      { what: 'Plain', from: 'the dialog itself', stays: 'dialog', answer: ['Plain entered'] },
    ])
      await asThere(
        `${what}: Tab with Ctrl, Alt or Meta, and with Shift too, on ${from}: the focus stays, then Enter`,
        what,
        async () => {
          await frames();
          await go();
          const at = [];
          for (const modifiers of chords) {
            await key('Tab', modifiers);
            at.push(await focus());
          }
          await key('Enter');
          return [at, await said(), await got()];
        },
        [chords.map(() => stays), answer, []],
      );
    await asThere(
      'Confirm: Ctrl+Shift+Tab, then Enter: "Cancel"',
      'Confirm',
      async () => {
        await key('Tab', ['control', 'shift']);
        await key('Enter');
        return await said();
      },
      ['Confirm false'],
    );
    // The project window takes the first press for its walk of the tabs, and lets the repeats go on (project/keys.ts).
    await js(`window.walk = (ev) => {
        if (ev.key !== 'Tab' || !ev.ctrlKey || ev.repeat) return;
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener('keydown', walk, { capture: true })`);
    await asThere(
      'Confirm: Ctrl+Shift+Tab held down in the project window, then Enter',
      'Confirm',
      async () => {
        await frames();
        await key('Tab', ['control', 'shift'], 3);
        const at = await focus();
        await key('Enter');
        return [at, await said()];
      },
      ['dialog.cancel', ['Confirm false']],
    );
    await js(`window.removeEventListener('keydown', walk, { capture: true })`);
    // Where the page has moved the focus out of the dialog by itself, the key is not the dialog's.
    await asThere(
      'Confirm: Ctrl+Tab in the terminal is left to the terminal',
      'Confirm',
      async () => {
        await frames();
        await put('term');
        await js(`window.told = null;
          document.addEventListener('keydown', (ev) => { told = [ev.key, ev.defaultPrevented]; }, { once: true })`);
        await key('Tab', ['control']);
        return [await focus(), await got(), await js('told')];
      },
      ['term', ['keydown Tab'], ['Tab', false]],
    );

    // Presses.
    await asThere(
      'a press beside the dialog does nothing, and nothing of it reaches the page',
      'Confirm',
      async () => {
        const reached = await area('reached');
        mouse(20, 20);
        mouse(300, 80, 'right');
        await sleep(80);
        return [
          await said(),
          await count('.dlg'),
          await count('.dlg-menu'),
          await got(),
          (await area('reached')) === reached,
        ];
      },
      [[], 1, 0, [], true],
    );
    same('… and the focus stays in the dialog', await focus(), 'dialog.cancel');
    await press('.dlg .msg');
    await key('Enter');
    same(
      'after a press on the words Enter agrees to nothing',
      [await said(), await focus(), await got()],
      [[], 'dialog', []],
    );
    await key('Tab');
    same('… and Tab goes to the first button', await focus(), 'dialog.cancel');
    for (const framed of [false, true])
      for (const [name, sel, want] of [
        ['the cross', '.dlg-title .x', 'Confirm false'],
        ['"Cancel"', id('dialog.cancel'), 'Confirm false'],
        ['the button that agrees', id('dialog.ok'), 'Confirm true'],
      ])
        await asThere(
          `a press on ${name}: one answer, the focus is back (${framed ? 'after the first frames' : 'at once'})`,
          'Confirm',
          async (kind) => {
            if (framed) await frames();
            await press(sel);
            const answer = await said();
            // The program leaves the focus to the page.
            return [answer, await count('.dlg'), kind === 'kit' ? await focus() : 'term'];
          },
          [[want], 0, 'term'],
        );

    // A key held down when it closes the dialog: its repeats are not for what gets the focus.
    await open('kitRename');
    await key('T');
    await key('Enter', [], 3);
    same(
      'Enter held down in "Rename": one answer, nothing for the terminal',
      [await said(), await focus(), await got()],
      [['Rename T'], 'term', []],
    );
    await key('Enter');
    same('… and the next Enter is for the terminal', (await got())[0], 'keydown Enter');
    await open('kitConfirm');
    await key('Escape', [], 3);
    same('Esc held down: the same', [await said(), await focus(), await got()], [['Confirm false'], 'term', []]);

    // A key that closed the dialog and is released after it: `got` does not count that, so it is said here. The program
    // leaves the focus to the page, the kit gives it back to the terminal, and the release goes there.
    for (const what of ['Confirm', 'Rename'])
      for (const k of ['Enter', 'Escape']) {
        const [old, kit] = await both(what, async () => {
          await frames();
          wc.sendInputEvent({ type: 'keyDown', keyCode: k });
          if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
          await sleep(120);
          const left = await count('.dlg');
          wc.sendInputEvent({ type: 'keyUp', keyCode: k });
          await sleep(60);
          return [left, await releases()];
        });
        lines.push(
          `info ${what}: ${k} released after the dialog, in the terminal: ${JSON.stringify(old[1])} by the program, ${JSON.stringify(kit[1])} by the kit`,
        );
        check(
          `${what}: of ${k} released after the dialog the terminal gets that release at most`,
          kit[0] === 0 && kit[1].length <= 1 && kit[1].every((up) => up === `keyup ${k}`),
          JSON.stringify(kit),
        );
      }

    // The focus: what asks for it waits for the dialog (D-050, D-051, D-053), and what took it since keeps it.
    for (const framed of [false, true]) {
      await open('kitConfirm');
      if (framed) await frames();
      await js('void probe.askFocus()');
      const held = await focus();
      await key('Enter');
      same(
        `the terminal asks for the focus while a question is open: Enter is for the question (${framed ? 'after the first frames' : 'at once'})`,
        [held, await said(), await focus(), await got()],
        ['dialog.cancel', ['Confirm false'], 'term', []],
      );
    }
    await shut();
    await js(
      `(() => { const o = document.getElementById('other'); o.value = 'abcd'; o.focus(); o.setSelectionRange(1, 3); })()`,
    );
    await show('kitRename');
    await frames();
    await key('Escape');
    await frames();
    same('the focus goes back to a field, with its selection', [await focus(), await picked()], ['other', 'bc']);
    await show('kitConfirm');
    await js('void probe.askFocus()');
    await key('Escape');
    await frames();
    same('what asked for the focus meanwhile keeps it: the field does not take it back', await focus(), 'term');
    await js('document.activeElement.blur()');
    await show('kitConfirm');
    await frames();
    await key('Escape');
    await frames();
    same('nothing had the focus: nothing gets it', await focus(), 'nothing');

    // One in the place of another. The first answers as if cancelled, and the focus is in the second, whatever the two are.
    const first = { Confirm: 'dialog.cancel', Rename: 'dialog.field' };
    for (const [under, over, out] of [
      ['kitConfirm', 'kitRename', 'kitConfirm false'],
      ['kitRename', 'kitConfirm', 'kitRename null'],
      ['kitConfirm', 'oldRename', 'kitConfirm false'],
      ['kitRename', 'oldConfirm', 'kitRename null'],
      ['oldConfirm', 'kitRename', 'oldConfirm false'],
    ])
      for (const framed of [false, true]) {
        await open(under);
        if (framed) await frames();
        await js('void probe.askFocus()');
        await show(over);
        const now = [await answers(), await count('.dlg'), await focus()];
        await frames();
        now.push(await focus());
        const want = first[over.slice(3)];
        const name = `${over} in the place of ${under}${framed ? ', after its first frames' : ''}`;
        same(`${name}: one answer, one dialog, its first focus`, now, [[out], 1, want, want]);
        await key('Escape');
        const end = [(await answers()).length, await count('.dlg'), await focus()];
        await frames();
        same(
          `${name}: … and after it the focus is in the terminal`,
          [...end, await focus(), await got()],
          [1, 0, 'term', 'term', []],
        );
      }
    for (const [part, name] of [
      ['kit', 'a menu on the kit'],
      ['old', 'a menu of the program'],
    ]) {
      await open('kitConfirm');
      await frames();
      await show(part);
      const now = [await answers(), await count('.dlg'), await count('.dlg-menu'), await focus()];
      same(`${name} in the place of a dialog`, now, [['kitConfirm false'], 0, 1, part === 'kit' ? 'menu' : 'nothing']);
      await key('Escape');
      await frames();
      same(
        '… and after it the focus is where it was before the dialog',
        [await answers(), await focus()],
        [[`${part} {"id":null,"esc":true}`], 'term'],
      );
    }
    await shut();
    await answers();
    await put('term');
    await got();
    await show('kit', { x: 200, y: 200, items: 'dialog' });
    await key('Down');
    await key('Enter', [], 3);
    same(
      'an item of a menu opens a dialog: Enter held down does not answer it',
      [await answers(), await focus(), await got()],
      [['kit {"id":"kitConfirm"}'], 'dialog.cancel', []],
    );
    await frames();
    await key('Escape');
    await frames();
    same(
      '… and after it the focus is where it was before the menu',
      [await answers(), await focus()],
      [['kitConfirm false'], 'term'],
    );

    // The dialog goes with its tab: nobody answered (D-055), and the terminal that comes up gets the focus.
    for (const framed of [false, true]) {
      await open('kitConfirm');
      if (framed) await frames();
      await js('void probe.askFocus()');
      await tell('probe-drop');
      await sleep(80);
      const end = [await answers(), await count('.dlg-back'), await focus()];
      await frames();
      same(
        `the dialog goes with its tab: no answer, the focus is in the terminal (${framed ? 'after the first frames' : 'at once'})`,
        [...end, await focus(), await rest()],
        [[], 0, 'term', 'term', before],
      );
    }
    await open('kitConfirm');
    await frames();
    await tell('probe-drop');
    await frames();
    same('… and when nothing asks for the focus, it is where it was', await focus(), 'term');

    // What the code of the plugins asks for (shared/dialogs-host.ts): one at a time, a second ask ends the first with null.
    await answers();
    await got();
    await js(`window.told = []; void probe.dialogs.rename({ value: 'First' }).then((v) => told.push(['first', v]));
      void probe.dialogs.rename({ value: 'Second', title: 'Two' }).then((v) => told.push(['second', v]));`);
    await until(`document.activeElement.value === 'Second'`);
    await frames();
    same(
      'a plugin asks twice: the second ask is on the screen, the first ended',
      [
        await js('told'),
        await count('.dlg'),
        await picked(),
        await js(`document.querySelector('.dlg-title .t').textContent`),
      ],
      [[['first', null]], 1, 'Second', 'Two'],
    );
    await js(`void probe.dialogs.rename({ value: 'Third' }).then((v) => told.push(['third', v]))`);
    await until(`document.activeElement.value === 'Third'`);
    await frames();
    same(
      '… a third one over it',
      [await js('told[1]'), await count('.dlg'), await picked()],
      [['second', null], 1, 'Third'],
    );
    await key('X');
    await key('Enter');
    same('… and its answer goes to the plugin', [await js('told[2]'), await count('.dlg')], [['third', 'X'], 0]);
    same('… the focus is back, the terminal got nothing', [await focus(), await got()], ['term', []]);
    await js(`void probe.dialogs.menu(100, 100, [{ id: 'a', label: 'One' }]).then((v) => told.push(['menu', v]));`);
    await until(`!!document.querySelector('.dlg-menu')`);
    await js(`void probe.dialogs.rename({ value: 'Last' }).then((v) => told.push(['last', v]))`);
    await until(`document.activeElement.value === 'Last'`);
    await key('Escape');
    same(
      'a dialog over a menu of a plugin',
      [await js('told.slice(3)'), await focus()],
      [
        [
          ['menu', null],
          ['last', null],
        ],
        'term',
      ],
    );

    // Nothing is left behind, and the keys are the page's again.
    await frames();
    same('nothing of the dialogs is left in the page', await rest(), before);
    const had = await area('keys');
    await key('a');
    check('a key is a shortcut of the page again', (await area('keys')) !== had);
    await js(`document.activeElement.blur();
      window.told = null;
      document.addEventListener('keydown', (ev) => { told = [ev.key, ev.defaultPrevented]; }, { once: true })`);
    await key('Tab', ['control']);
    same('… and Ctrl+Tab is not held back when no dialog is open', await js('told'), ['Tab', false]);

    // What a screen reader is told, as Chromium gives it.
    wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Accessibility.enable');
    const tree = async () => {
      const { nodes } = await wc.debugger.sendCommand('Accessibility.getFullAXTree');
      return nodes.filter((n) => !n.ignored);
    };
    const reader = async (part) => {
      await open(part);
      await frames();
      const nodes = await tree();
      const box = nodes.find((n) => /dialog/.test(n.role?.value));
      const shown = (n) => [n.role.value, n.name?.value ?? ''];
      return {
        box: box && [
          ...shown(box),
          box.description?.value ?? '',
          !!box.properties.find((p) => p.name === 'modal')?.value.value,
        ],
        // The fields and the buttons that can be reached: those of the page behind must not be among them.
        reached: nodes.filter((n) => /^(button|textbox)$/.test(n.role?.value)).map(shown),
      };
    };
    same('a question, for a screen reader', await reader('kitConfirm'), {
      box: ['alertdialog', 'Remove?', 'One Files stay', true],
      reached: [
        ['button', 'Cancel'],
        ['button', 'Remove'],
      ],
    });
    same('"Rename", for a screen reader', await reader('kitRename'), {
      box: ['dialog', 'Rename', '', true],
      reached: [
        ['textbox', 'Rename'],
        ['button', 'Cancel'],
        ['button', 'Done'],
      ],
    });
    lines.push(`info "Remove?" of the program, for a screen reader: ${JSON.stringify(await reader('oldConfirm'))}`);
    await shut();
    same(
      '… and the page is there again after it',
      (await tree()).filter((n) => n.role?.value === 'textbox').length,
      await count('#area textarea, #area input'),
    );
    await wc.debugger.sendCommand('Accessibility.disable');
    wc.debugger.detach();

    // The style sheets give the two the same picture.
    await wc.insertCSS('* { caret-color: transparent !important }');
    const picture = async (part, name) => {
      await open(part);
      await frames();
      const image = await snap();
      if (SHOTS && name) fs.writeFileSync(path.join(SHOTS, `${name}.png`), image.toPNG());
      return image.toBitmap();
    };
    for (const [name, value] of [
      ['termius', themes.look({ ui: 'termius', appearance: 'dark', systemDark: false })],
      ['light', themes.look({ ui: 'kermach', appearance: 'light', systemDark: false })],
    ]) {
      await shut();
      await look(value);
      await frames();
      const empty = await snap();
      for (const what of ['Confirm', 'Rename', 'Plain']) {
        const old = await picture(`old${what}`);
        const kit = await picture(`kit${what}`, `${name}-${what.toLowerCase()}`);
        check(
          `${name}: ${what} is painted as the dialog of the program`,
          old.equals(kit) && !kit.equals(empty.toBitmap()),
        );
      }
    }
    await shut();
    same('nothing of the dialogs reached the page', await area('reached'), '0');
    same('no error and no warning on the page', errors, []);
    check('the window was never visible', !w.isVisible());
  } catch (e) {
    check('the run', false, String((e && e.stack) || e));
  }
  done();
};

setTimeout(() => {
  check('the run ended in time', false);
  done();
}, 170000).unref();
void app.whenReady().then(run);
