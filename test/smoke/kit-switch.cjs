// The switch on the kit (renderer/next/src/shared/kit/switch.ts) in a hidden window: what the unit tests cannot see, for it
// needs a browser: real keys and presses, the focus, what a screen reader is told, the paint. Each step is made on the check
// box of today too, and the two must do the same. The page is renderer/next/kit-probe.html, built by run-kit.cjs into
// SMOKE_PROBE.
// Usage: electron test/smoke/kit-switch.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-kit.cjs;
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
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'kit-switch');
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
    const mouse = (x, y, types = ['mouseDown', 'mouseUp'], clickCount = 1) => {
      for (const type of types)
        wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount });
    };
    const LETTER = { Enter: '\r', Space: ' ' };
    const down = (keyCode, modifiers = []) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      const letter = LETTER[keyCode] ?? (keyCode.length === 1 ? keyCode : null);
      if (letter) wc.sendInputEvent({ type: 'char', keyCode: letter, modifiers });
    };
    const up = (keyCode, modifiers = []) => wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    /** A press as a keyboard makes it. `times`: held down, with its repeats. */
    const key = async (keyCode, modifiers = [], times = 0) => {
      down(keyCode, modifiers);
      for (let i = 0; i < times; i++) {
        await sleep(40);
        down(keyCode, [...modifiers, 'isAutoRepeat']);
      }
      up(keyCode, modifiers);
      await sleep(60);
    };
    const centre = (sel) =>
      js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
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
    const BOX = '#switch';
    /** How many times the check box that the style sheets paint had another value than a screen reader is told. */
    let apart = 0;
    /** The value it shows. */
    const shown = async () => {
      const [told, drawn] = await js(`(() => { const b = document.querySelector('${BOX}'); if (!b) return [null, null];
        if (b.matches('input')) return [b.checked, b.checked];
        return [{ true: true, false: false }[b.ariaChecked], b.querySelector('input')?.checked]; })()`);
      if (told !== drawn) apart++;
      return told;
    };
    const focus = () =>
      js(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'nothing';
        return a.dataset.testid || a.id || a.className || a.tagName; })()`);
    const put = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).focus()`);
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
    const PLAIN = { host: 'page', checked: false, row: 'chk' };
    const show = (toggle) => tell('probe-switch', { toggle: { ...PLAIN, ...toggle } });
    /** The switch drawn anew, the focus in #term. */
    const draw = async (toggle = {}) => {
      await tell('probe-drop');
      mouse(880, 4, ['mouseMove']);
      await sleep(60);
      await answers();
      await put('#term');
      await got();
      await show(toggle);
      await until(`!!document.querySelector('${BOX}')`);
      await sleep(60);
    };

    check('the page is up', !!(await until("document.documentElement.hasAttribute('data-ready')")));
    const themes = require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'ui-themes.js'));
    const look = (v) => js(`probe.look(${JSON.stringify(v)})`);
    await look(themes.look({ ui: 'termius', appearance: 'dark', systemDark: false }));
    wc.focus();
    await wc.insertCSS('* { animation: none !important; transition: none !important }');

    const HOSTS = ['page', 'old', 'kit'];
    /** One step on the check box of today and on the switch: `want` is what both must give. */
    const both = async (name, toggle, step, want) => {
      const out = [];
      for (const native of [true, false]) {
        await draw({ ...toggle, native });
        const before = Number(await area('keys'));
        await step({ ...toggle, native });
        out.push({
          said: await answers(),
          shown: await shown(),
          focus: await focus(),
          keys: Number(await area('keys')) - before,
          term: await got(),
        });
      }
      const full = { said: [], shown: false, focus: 'switch', keys: 0, term: [], ...want };
      same(`the check box of today: ${name}`, out[0], full);
      same(name, out[1], full);
    };
    const press = async (sel) => (mouse(...(await centre(sel))), sleep(60));
    const onIt = (step) => async (toggle) => (await put(BOX), step(toggle));
    const ON = { said: ['switch true'], shown: true };

    for (const host of HOSTS) {
      const at = (more) => ({ host, ...more });
      // A key pressed on the page itself is counted there as one that a shortcut may take; not one in a dialog.
      const keys = (n) => (host === 'page' ? n : 0);
      await both(`a press, one answer (${host})`, at(), () => press(BOX), ON);
      await both(`a press on the words, one answer (${host})`, at(), () => press('#said'), ON);
      await both(`a press turns it off (${host})`, at({ checked: true }), () => press(BOX), { said: ['switch false'] });
      await both(
        `a double press, an answer for each (${host})`,
        at(),
        async () => {
          const [x, y] = await centre(BOX);
          mouse(x, y);
          mouse(x, y, undefined, 2);
        },
        { said: ['switch true', 'switch false'] },
      );
      await both(
        `the space bar, one answer (${host})`,
        at(),
        onIt(() => key('Space')),
        { ...ON, keys: keys(1) },
      );
      await both(
        `the space bar held down, one answer (${host})`,
        at(),
        onIt(() => key('Space', [], 5)),
        { ...ON, keys: keys(6) },
      );
      await both(
        `the space bar twice (${host})`,
        at(),
        onIt(async () => (await key('Space'), key('Space'))),
        { said: ['switch true', 'switch false'], keys: keys(2) },
      );
      // Enter is for the dialog, "yes", or for the page around it, and never for the switch.
      const agreed = (n) => ({ said: Array(n).fill('host entered'), keys: keys(n) });
      await both(
        `Enter does not turn it (${host})`,
        at(),
        onIt(() => key('Enter')),
        agreed(1),
      );
      await both(
        `Enter held down (${host})`,
        at(),
        onIt(() => key('Enter', [], 4)),
        agreed(5),
      );
      for (const mod of ['shift', 'control', 'alt'])
        await both(
          `Enter with ${mod} (${host})`,
          at(),
          onIt(() => key('Enter', [mod])),
          agreed(1),
        );
      // The switch listens on the whole window: Enter anywhere else is not its business.
      for (const [sel, want] of host === 'page'
        ? [['#term', { keys: 1, term: ['keydown Enter', 'keypress Enter', 'input'] }]]
        : [
            ['#words', { said: ['host entered'] }],
            ['#keep', { said: ['host kept'] }],
          ])
        await both(`Enter in ${sel}, beside the switch (${host})`, at(), async () => (await put(sel), key('Enter')), {
          focus: sel.slice(1),
          ...want,
        });
    }

    // From outside.
    await both(
      'another value from outside is shown, no answer',
      {},
      onIt((t) => show({ ...t, checked: true })),
      { shown: true },
    );
    await both(
      '… and the next press is of that value',
      {},
      async (t) => (await show({ ...t, checked: true }), await sleep(60), press(BOX)),
      { said: ['switch false'] },
    );
    const during = (begin, end) => async (toggle) => {
      const at = await centre(BOX);
      await put(BOX);
      begin(at);
      await sleep(60);
      await show(toggle);
      await sleep(60);
      end(at);
      await sleep(60);
    };
    const button = [(at) => mouse(...at, ['mouseDown']), (at) => mouse(...at, ['mouseUp'])];
    const space = [() => down('Space'), () => up('Space')];
    for (const [name, [begin, end], n] of [
      ['the mouse button', button, 0],
      ['the space bar', space, 1],
    ]) {
      await both(
        `another value while ${name} is down: it is turned from that value`,
        {},
        (t) => during(begin, end)({ ...t, checked: true }),
        { said: ['switch false'], keys: n },
      );
      await both(
        `disabled while ${name} is down: no answer`,
        {},
        async (t) => {
          await during(begin, end)({ ...t, disabled: true });
          await put('#other');
        },
        { focus: 'other', keys: n },
      );
    }
    // The page asks main first, and main may refuse ("Browser").
    const deaf = { deaf: true };
    await both('a page that does not take the value: the old one is shown', deaf, () => press(BOX), {
      said: ['switch true'],
    });
    await both(
      '… by the space bar too',
      deaf,
      onIt(() => key('Space')),
      { said: ['switch true'], keys: 1 },
    );
    await both('… a second press asks for the same', deaf, async () => (await press(BOX), press(BOX)), {
      said: ['switch true', 'switch true'],
    });
    await both(
      '… and two presses at once too',
      deaf,
      async () => {
        const at = await centre(BOX);
        for (let i = 0; i < 2; i++) mouse(...at);
      },
      { said: ['switch true', 'switch true'] },
    );

    // Pressed and let go beside it.
    await both(
      'pressed on it and let go beside it: nothing',
      { host: 'old' },
      async () => {
        mouse(...(await centre(BOX)), ['mouseDown']);
        await sleep(60);
        mouse(850, 650, ['mouseMove', 'mouseUp']);
        await sleep(60);
      },
      {},
    );

    // Disabled.
    for (const host of HOSTS) {
      const off = { host, disabled: true, checked: true };
      const first = host === 'page' ? 'term' : 'words';
      const start = (step) => async () => (await put(`#${first}`), step());
      const want = { shown: true, focus: first };
      await both(
        `disabled: a press, the focus by a script and the space bar do nothing (${host})`,
        off,
        start(async () => {
          await press(BOX);
          await press('#said');
          await put(`#${first}`);
          await put(BOX);
        }),
        want,
      );
    }
    for (const host of ['old', 'kit'])
      for (const disabled of [false, true])
        await both(
          `Tab ${disabled ? 'goes past it when it is disabled' : 'comes to it, once, and goes on'} (${host})`,
          { host, disabled },
          async () => {
            await put('#words');
            await key('Tab');
            if (!disabled) await key('Tab');
          },
          { focus: 'keep' },
        );
    await both(
      'a letter on it is a shortcut of the page, and does not turn it',
      {},
      onIt(() => key('a')),
      { keys: 1 },
    );

    // Esc is the dialog's.
    for (const host of ['old', 'kit']) {
      for (const native of [true, false]) {
        await draw({ host, native });
        await put(BOX);
        await key('Escape');
        same(
          `Esc on it closes the dialog (${host}${native ? ', today' : ''})`,
          [await answers(), await shown(), await got()],
          [['host cancelled'], null, []],
        );
      }
    }

    // What a screen reader is told, as Chromium gives it.
    wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Accessibility.enable');
    const reader = async (toggle) => {
      await draw({ host: 'old', ...toggle });
      await frames();
      const { nodes } = await wc.debugger.sendCommand('Accessibility.getFullAXTree');
      return nodes
        .filter((n) => !n.ignored && /^(switch|checkbox)$/.test(n.role?.value))
        .map((n) => {
          const of = (name) => n.properties.find((p) => p.name === name)?.value.value;
          return [n.role.value, n.name?.value ?? '', of('checked'), !!of('disabled')];
        });
    };
    for (const row of ['chk', 'agent'])
      for (const checked of [false, true]) {
        const name = row === 'agent' ? 'An agent' : 'Words of a switch';
        const toggle = { row, checked, disabled: checked };
        same(`for a screen reader: one switch, its name and its value (${row}, ${checked})`, await reader(toggle), [
          ['switch', name, String(checked), checked],
        ]);
        same(`… where today is a check box of that name`, await reader({ ...toggle, native: true }), [
          ['checkbox', name, String(checked), checked],
        ]);
      }
    await wc.debugger.sendCommand('Accessibility.disable');
    wc.debugger.detach();

    // The style sheets of today paint it as the check box.
    same('what is painted was always the value that is told', apart, 0);
    await wc.insertCSS('* { caret-color: transparent !important }');
    const picture = async (toggle, name) => {
      await draw({ host: 'old', ...toggle });
      await frames();
      const image = await snap();
      if (SHOTS) fs.writeFileSync(path.join(SHOTS, `${name}.png`), image.toPNG());
      return image.toBitmap();
    };
    for (const [name, value] of [
      ['termius', themes.look({ ui: 'termius', appearance: 'dark', systemDark: false })],
      ['light', themes.look({ ui: 'kermach', appearance: 'light', systemDark: false })],
    ]) {
      await look(value);
      // The looks share the rules of the switch and differ in the colours: one row is enough for the second.
      for (const row of name === 'light' ? ['chk'] : ['chk', 'never', 'agent']) {
        const painted = [];
        for (const [state, toggle] of [
          ['off', {}],
          ['on', { checked: true }],
          ['disabled', { disabled: true }],
          ['on-disabled', { checked: true, disabled: true }],
        ]) {
          const old = await picture({ row, ...toggle, native: true }, `${name}-${row}-${state}-today`);
          const kit = await picture({ row, ...toggle }, `${name}-${row}-${state}`);
          check(`${name}, ${row}, ${state}: painted as the check box of today`, old.equals(kit));
          check('… and not as another state', !painted.some((p) => p.equals(kit)));
          painted.push(kit);
        }
      }
      const focused = [];
      for (const native of [true, false]) {
        await draw({ host: 'old', native });
        await put('#words');
        await key('Tab');
        await frames();
        if (SHOTS)
          fs.writeFileSync(path.join(SHOTS, `${name}-focus${native ? '-today' : ''}.png`), (await snap()).toPNG());
        focused.push(
          await js(`(() => { const s = getComputedStyle(document.activeElement);
            return [document.activeElement.id, s.outlineStyle !== 'none', s.outlineColor, s.outlineWidth]; })()`),
        );
      }
      // Not the paint of it: it is the browser's own outline (`auto`), a little other at the corners than the `solid` of today.
      same(`${name}: the focus of the keyboard is seen, in the colour of today`, focused[1], focused[0]);
      check('… it is seen', focused[1][0] === 'switch' && focused[1][1]);
    }
    await tell('probe-drop');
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
