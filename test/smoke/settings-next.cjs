// The window "Settings" (docs/renderer-inventory.md S15–S21) against its record (window-record.cjs, settings.json), in one hidden
// window: it goes through the steps below with real presses and a made-up main (renderer/next/src/settings-probe-main.ts). After
// each step what a person reads and what was asked of main must be as recorded. Then the states of main and the languages that the
// steps do not have, and a low window. The page is built by run-pages.cjs into SMOKE_PROBE. The app itself is not started: no
// daemon, no settings, no data of it.
// Usage: electron test/smoke/settings-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-pages.cjs;
// SMOKE_SHOTS, by hand: a folder for the pictures)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { recordOf, linesOf, eitherOrder } = require('./window-record.cjs');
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

const ROOT = path.join(__dirname, '..', '..');
const DATA = String(process.env.SMOKE_DATA);
const PROBE = String(process.env.SMOKE_PROBE);
const SHOTS = process.env.SMOKE_SHOTS;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.SMOKE_PIPE, data: DATA }, 'settings-next');
guard.installNetGuard();
const { app, BrowserWindow, nativeTheme, net, protocol } = electron;
app.setPath('userData', DATA);
// One point is one pixel, whatever the scale of the machine.
app.commandLine.appendSwitch('force-device-scale-factor', '1');
// "Match system" is light here, whatever the machine has.
nativeTheme.themeSource = 'light';
protocol.registerSchemesAsPrivileged([{ scheme: 'probe', privileges: { standard: true, secure: true } }]);

/**
 * A question, not a change: the legacy window asked it at every paint of its own, this one asks when the settings change and
 * after main has written them. So it is not in the record: after a change it must come last.
 */
const SLEEP = 'term:sleepState []';
/** A call of "Telegram": it changes no setting, so the daemon is not asked for the sleep after it. */
const TELEGRAM = 'settings:set [{"telegramOp"';
/** How the page gets the settings, the look and the language (docs/renderer-design.md §2.4): not in the record. */
const READS = /^settings:(get|first)/;

/** The looks, the dictionaries and the plugins as main has them. */
const data = () => {
  const main = require('../app-entry.cjs').appEntry(ROOT).mainDir;
  const themes = require(path.join(main, 'ui-themes.js'));
  const json = (...f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', ...f), 'utf8'));
  const looks = { termius: themes.look({ ui: 'termius', appearance: 'dark', systemDark: false }) };
  for (const appearance of ['light', 'dark'])
    looks[`kermach:${appearance}`] = themes.look({ ui: 'kermach', appearance, systemDark: false });
  return {
    looks,
    dicts: Object.fromEntries(['ru', 'uk', 'en', 'de'].map((l) => [l, json('translate', `${l}.json`)])),
    plugins: require(path.join(main, 'plugins.js')).list([path.join(ROOT, 'plugins')], () => {}),
  };
};
/** The files of renderer/, the built pages in dist/, and the two that are made here. */
const serve = (made) => (req) => {
  const name = decodeURIComponent(new URL(req.url).pathname).slice(1);
  if (made[name]) return new Response(made[name].body, { headers: { 'content-type': made[name].type } });
  const file = name.startsWith('dist/') ? path.join(PROBE, name.slice(5)) : path.join(ROOT, 'renderer', name);
  return net.fetch(pathToFileURL(file).href);
};

/** What a person reads in the window, and where the focus is. */
const READ = `['lang ' + document.documentElement.lang, ...${linesOf(['.dlg'], { focus: true })}]`;

/** What changes with any change of the page and of its place, at a small price: it is asked many times. */
const MARKUP = `(() => {
  const at = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height] : []; };
  const fields = [...document.querySelectorAll('input, select')].map((el) => el.value + el.checked);
  return [document.documentElement.outerHTML, fields, probe.calls.length, innerWidth, innerHeight, at('.dlg'), at('.set-main .set-h'), document.querySelector('.dlg-body')?.scrollTop].join();
})()`;

/** Whether a dialog is there and nothing that a person sees in it has the focus: it is on nothing, or on what is hidden or off. */
const ADRIFT = `(() => { const at = document.activeElement;
  return !!document.querySelector('.dlg') && (!at || at === document.body || !!at.disabled || !at.getClientRects().length); })()`;

/** How many presses the page has heard. */
const HEARD = '(window.heard || 0)';
/** How many turns of the wheel it has heard, each with two frames drawn after it. */
const TURNED = '(window.turned || 0)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// What main says in the states of the views (the same made-up values as the unit tests, renderer/next/src/shared/settings/fixtures.ts).
const KEY_SET = { has: true, mode: 'key', masked: '••••wxyz', cmd: '', budget: 7.5, model: 'sonnet' };
const TG_SET = { has: true, masked: '••••9876', chat: '', owner: '', code: '4321', codeChanged: false, dupMin: 20 };
const TG_GROUP = {
  has: true,
  masked: '••••9876',
  chat: 'Team',
  owner: 'owner1',
  code: '',
  codeChanged: false,
  dupMin: 20,
};
const WIDTH = 980;
const HEIGHT = 700;

/** The page in the window: what a step may do with it. */
const sideOf = (w) => {
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const read = () => js(READ);
  const calls = async () =>
    (await js('probe.calls.map((c) => [c.ch, ...c.args])'))
      .map(([ch, ...args]) => {
        if (ch !== 'plugin:call') return `${ch} ${JSON.stringify(args)}`;
        // What is written to the browser's sizes is held too; the id of an own size is made of the time, so it is not.
        return args[1] === 'browser:views-set'
          ? `${ch} ${args[1]} ${JSON.stringify(args.slice(2)).replace(/"id":"[0-9a-z]+"/g, '"id":"#"')}`
          : `${ch} ${args[1]}`;
      })
      .filter((c) => !READS.test(c));
  /**
   * The mouse away from the window: an element under it is hovered or not by the moment. A hidden window takes a move of the
   * mouse late, unless a key comes after it.
   */
  const away = (i) => {
    wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 + (i % 2) });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
  };
  /** A hidden window soon draws one frame a second: a picture of the page asks for a frame at once. */
  const draw = () => void wc.capturePage(undefined, { stayHidden: true }).catch(() => {});
  /** Until nothing more is drawn or asked. */
  const rest = async () => {
    let was = '';
    for (let i = 0, same = 0; same < 6; i++) {
      if (i === 200) throw new Error('the page does not come to rest');
      await sleep(10);
      const hovered = await js(`!!document.querySelector('.dlg :hover')`);
      if (hovered) away(i);
      const now = await js(MARKUP);
      same = now === was && !hovered ? same + 1 : 0;
      was = now;
    }
  };
  /**
   * Until the page is at rest, its focus too. When what had the focus has gone, the dialog takes it in a frame of its own: in the
   * first frame the browser takes it from a button that is hidden or off, in the next one the kit gives it to the dialog. The
   * third is over after both. Where the focus stays nowhere, the record says so.
   */
  const settle = async () => {
    await rest();
    if (!(await js(ADRIFT))) return;
    await js(`window.drawn = 0;
      (function next() { requestAnimationFrame(() => { if (++window.drawn < 3) next(); }); })()`);
    await until('three frames are drawn', 'window.drawn === 3', draw);
    await rest();
  };
  /** Until it is so; `act` is done before each look. */
  const until = async (what, code, act = () => {}) => {
    for (let i = 0; i < 100; i++) {
      act();
      await sleep(50);
      if (await js(code)) return;
    }
    throw new Error(`not in five seconds: ${what}`);
  };
  const key = (keyCode) => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode });
  };
  const press = async (sel) => {
    const at = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null; el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!at) throw new Error(`nothing to press: ${sel}`);
    const was = await js(HEARD);
    for (const type of ['mouseDown', 'mouseUp'])
      wc.sendInputEvent({ type, x: Math.round(at[0]), y: Math.round(at[1]), button: 'left', clickCount: 1 });
    await until(`the press comes to the page: ${sel}`, `${HEARD} > ${was}`);
  };
  /**
   * Turns the wheel over a part, at its left edge, where there is no field, until the part is at its end or ten turns in a row
   * have not moved it. A hidden window soon draws one frame a second, and the wheel waits for a frame: a turn is over when the
   * page has heard it and drawn it, not after a time.
   */
  const wheelDown = async (sel) => {
    const el = `document.querySelector(${JSON.stringify(sel)})`;
    const [x, y] = await js(
      `(() => { const r = ${el}.getBoundingClientRect(); return [Math.round(r.x + 3), Math.round(r.y + r.height / 2)]; })()`,
    );
    for (let still = 0; still < 10;) {
      const [was, end, turned] = await js(
        `[${el}.scrollTop, ${el}.scrollTop + ${el}.clientHeight >= ${el}.scrollHeight - 1, ${TURNED}]`,
      );
      if (end) return;
      wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: -400, canScroll: true });
      await until(`the wheel comes to the page: ${sel}`, `${TURNED} > ${turned}`, draw);
      still = (await js(`${el}.scrollTop`)) === was ? still + 1 : 0;
    }
  };
  const type = async (sel, text) => {
    await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({ block: 'nearest' });
      el.focus(); el.select(); })()`);
    if (text) await wc.insertText(text);
    else key('Delete');
  };
  // The list of a <select> is a window of the system: its choice is made here as the browser reports it.
  const choose = (sel, value) =>
    js(`(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.value = ${JSON.stringify(value)};
      s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const open = async (settings, height = HEIGHT, serve = {}) => {
    w.setContentSize(WIDTH, height);
    await wc.loadURL(
      `probe://app/dist/settings-probe.html?settings=${encodeURIComponent(JSON.stringify(settings))}&serve=${encodeURIComponent(JSON.stringify(serve))}`,
    );
    // The animations of the CSS move and fade the window while it opens.
    await wc.insertCSS('* { animation: none !important; transition: none !important }');
    const drawn = `!!document.querySelector('.dlg.set .sec.plg:not([hidden])')`;
    await until('the window is drawn', `${drawn} && innerHeight === ${height}`);
    wc.focus();
    // Chromium drops the input of a page that is not painted yet: until a press beside the window is heard.
    // The window's own first focus is kept.
    await js(`window.first = document.activeElement;
      document.addEventListener('mouseup', () => (window.heard = ${HEARD} + 1), true);
      const drawn = () => (window.turned = ${TURNED} + 1);
      document.addEventListener('wheel', () => requestAnimationFrame(() => requestAnimationFrame(drawn)),
        { capture: true, passive: true })`);
    await until('the page hears a press', HEARD, () => {
      for (const type of ['mouseDown', 'mouseUp'])
        wc.sendInputEvent({ type, x: 2, y: 2, button: 'left', clickCount: 1 });
    });
    await sleep(50);
    await js('window.first.focus()');
    await settle();
  };
  const shot = async (file) => {
    if (!SHOTS) return;
    // The first picture of a hidden window is of the frame before.
    await wc.capturePage();
    await sleep(100);
    fs.writeFileSync(path.join(SHOTS, file), (await wc.capturePage()).toPNG());
  };
  return { js, read, calls, settle, key, press, wheelDown, type, choose, open, shot, until };
};

const nav = (p) => `.set-nav button[data-p="${p}"]`;
const dir = (k) => `input.dir[data-k="${k}"]`;
const plugin = (id) => `.plg input[data-id="${id}"]`;
const LANG = '.sec.lng select';
const view = (k) => `.bvw[data-k="${k}"]`;
/** The steps: a name, and what is done. */
const STEPS = [
  ['opened', () => {}],
  ['the zoom', (s) => s.press('.seg button:nth-child(3)')],
  ['the font: the button +', (s) => s.press('.stepper .p')],
  ['the font: the button −', (s) => s.press('.stepper .m')],
  ['the font: typed, not taken yet', (s) => s.type('.num', '9')],
  ['the font: Tab takes it', (s) => s.key('Tab')],
  ['the font: typed 30.4', (s) => s.type('.num', '30.4')],
  ['the font: Enter takes it, the window stays', (s) => s.key('Enter')],
  ['the font: leaving the field after Enter', (s) => s.key('Tab')],
  ['the font: emptied', (s) => s.type('.num', '')],
  ['the font: an empty field is left', (s) => s.key('Tab')],
  ['a change of another window', (s) => s.js(`probe.put({ uiZoom: 90, termFont: 15 })`)],
  ['the frame of a project', (s) => s.press('.frm .seg button:last-child')],
  ['the theme Dark', (s) => s.choose('.tms', 'kermach:dark')],
  ['the theme Match system', (s) => s.choose('.tms', 'kermach:system')],
  ['"General"', (s) => s.press(nav('gen'))],
  ['the sound', (s) => s.press('.snd')],
  ['the notifications, by the label', (s) => s.press('.ntft')],
  ['the copy of a selection', (s) => s.press('.cps')],
  ['never sleeps', (s) => s.press('.slpo')],
  ['sleeps again', (s) => s.press('.slpo')],
  ['the sleep: typed 25, an old daemon', async (s) => (await s.type('.slpn', '25'), s.key('Tab'))],
  ['the sleep: a wrong number', async (s) => (await s.type('.slpn', '0'), s.key('Tab'))],
  ['a folder that is not there', async (s) => (await s.type(dir('projectsBase'), 'D:/no'), s.key('Tab'))],
  ['the other section', (s) => s.press(nav('look'))],
  ['and back: the text and the error are there', (s) => s.press(nav('gen'))],
  ['a folder that is there', async (s) => (await s.type(dir('projectsBase'), 'D:/yes'), s.key('Tab'))],
  ['a folder: Enter', async (s) => (await s.type(dir('inboxDir'), 'D:/in'), s.key('Enter'))],
  ['a folder: leaving the field after Enter', (s) => s.key('Tab')],
  ['a folder: "Choose…"', (s) => s.press('.pick[data-k="inboxDir"]')],
  ['the language: Ukrainian', (s) => s.choose(LANG, 'uk')],
  ['the language: Russian', (s) => s.choose(LANG, '')],
  ['the language: German', (s) => s.choose(LANG, 'de')],
  ['"Plugins"', (s) => s.press(nav('plg'))],
  ['a plugin off', (s) => s.press(plugin('git'))],
  ['the frame off', (s) => s.press(plugin('frame'))],
  ['an own plugin on', (s) => s.press(plugin('build'))],
  ['its main part', (s) => s.press('.pmain input')],
  ['"Browser" off: main asks', (s) => s.press(plugin('browser'))],
  ['"Browser" off: the person refuses', (s) => s.js('probe.answer(false)')],
  ['"Browser" off again', (s) => s.press(plugin('browser'))],
  ['"Browser" off: the person agrees', (s) => s.js('probe.answer(true)')],
  ['"Browser" on', (s) => s.press(plugin('browser'))],
  ['"Browser"', (s) => s.press(nav('brw'))],
  ['Mobile: width typed 500', async (s) => (await s.type(`${view('mobile')} [data-d="width"]`, '500'), s.key('Tab'))],
  ['Mobile: a wrong width', async (s) => (await s.type(`${view('mobile')} [data-d="width"]`, '5000'), s.key('Tab'))],
  [
    'Tablet: height typed 1000',
    async (s) => (await s.type(`${view('tablet')} [data-d="height"]`, '1000'), s.key('Tab')),
  ],
  [
    'main refuses a size',
    async (s) => (
      await s.js(`probe.views('reject')`),
      await s.type(`${view('mobile')} [data-d="width"]`, '600'),
      s.key('Tab')
    ),
  ],
  ['main takes sizes again', (s) => s.js(`probe.views('take')`)],
  ['an own size added', (s) => s.press('.bvadd')],
  ['its name typed', async (s) => (await s.type('.bvwc .bvn', 'Wide'), s.key('Tab'))],
  ['its width typed', async (s) => (await s.type('.bvwc [data-d="width"]', '1500'), s.key('Tab'))],
  [
    'five more added: the add is off at eight',
    async (s) => {
      for (let i = 0; i < 5; i++) await s.press('.bvadd');
    },
  ],
  ['an own size deleted', (s) => s.press('.bvwc .bvdel')],
  ['"Agents"', (s) => s.press(nav('agt'))],
  ['an agent on', (s) => s.press('.arow input.k-switch')],
  ['the hook: not made yet', (s) => s.js(`probe.hook(null)`)],
  ['"Agents" again', (s) => s.press(nav('look')).then(() => s.press(nav('agt')))],
  ['the hook: check again, asked', (s) => s.press('.cxh .re')],
  ['the hook: the answer is an error', (s) => s.js(`probe.finish({ error: 'no codex' })`)],
  // The mark and the scroll of the row come in a frame after the window is laid out, in either window, later than the page settles: they are waited for.
  [
    '"Manage…" opens the agents',
    async (s) => (
      await s.press('.arow .mng'),
      s.until('the row is marked', `!!document.querySelector('.agt .chk.cur')`)
    ),
  ],
  ['the agents: copy a command', (s) => s.press('.how .copy')],
  ['the agents: the page of an agent', (s) => s.press('.how .link')],
  ['the agents: Esc', (s) => s.key('Escape')],
  ['the window "Settings" again, "Agents"', async (s) => (await s.open({}), s.press(nav('agt')))],
  [
    '"Add an agent…"',
    async (s) => (
      await s.press('.agt .open'),
      s.until('the dialog is scrolled to the row', `document.querySelector('.dlg-body').scrollTop > 0`)
    ),
  ],
  ['the agents: closed', (s) => s.key('Escape')],
  ['the window "Settings" once more', (s) => s.open({})],
  ['the languages off, with the chosen one', (s) => s.press(plugin('translate'))],
  ['"Appearance" without the frame', (s) => s.press(nav('look'))],
  // "API credits" (S22): a made-up key, never a real one. Enter in a field: the record has what the legacy window did.
  ['"API credits"', (s) => s.press(nav('api'))],
  ['the key: typed', (s) => s.type('.akey', 'sk-test-0000-abcd')],
  ['the key: Enter', (s) => s.key('Enter')],
  ['the key: "Save"', (s) => s.press('.asv')],
  ['the command: typed', (s) => s.type('.acmd', 'pass show key')],
  ['the command: Enter', (s) => s.key('Enter')],
  ['the command: "Save"', (s) => s.press('.acs')],
  ['the key: typed again', (s) => s.type('.akey', 'sk-test-1111-wxyz')],
  ['the key: "Save" once more', (s) => s.press('.asv')],
  ['the key: "Check", it works', (s) => s.press('.achk')],
  [
    'the key: "Check", it does not',
    async (s) => (await s.js(`probe.serve({ keyCheck: { ok: false, error: '401' } })`), s.press('.achk')),
  ],
  ['the limit: typed 8', async (s) => (await s.type('.abud', '8'), s.key('Tab'))],
  ['the model: Opus', (s) => s.choose('.amod', 'opus')],
  [
    'the key: a refusal of main',
    async (s) => (
      await s.js(`probe.serve({ keySaveError: 'the key is too short' })`),
      await s.type('.akey', 'bad'),
      s.press('.asv')
    ),
  ],
  ['the key: main takes it again', async (s) => (await s.js(`probe.serve({ keySaveError: '' })`), s.press('.adel'))],
  ['a grant: "Add" with the suggestion', (s) => s.press('.gadd')],
  ['a grant: the amount typed 5', (s) => s.type('.gam', '5')],
  ['a grant: "Add"', (s) => s.press('.gadd')],
  ['a grant: deleted', (s) => s.press('.glist .row .pick')],
  // "Telegram" (S23): a made-up token.
  ['"Telegram"', (s) => s.press(nav('tg'))],
  ['the token: typed', (s) => s.type('.tkey', '111111:fake-token-9876')],
  ['the token: Enter', (s) => s.key('Enter')],
  ['the token: "Save"', (s) => s.press('.tsv')],
  ['the minutes: typed 30', async (s) => (await s.type('.tdup', '30'), s.key('Tab'))],
  ['"New code"', (s) => s.press('.tgnew')],
  ['"Check"', (s) => s.press('.tchk')],
  ['"Check": it fails', async (s) => (await s.js(`probe.serve({ tgCheck: { error: 'no group' } })`), s.press('.tchk'))],
  ['the token: deleted', (s) => s.press('.tdel')],
  // The bottom (S24, S25).
  ['"Check for updates": the latest', (s) => s.press('.upchk')],
  [
    '"Check for updates": a new version',
    async (s) => (
      await s.js(
        `probe.serve({ update: { check: { state: 'new', version: '10.0.0', canInstall: true, fetched: false }, download: new Promise(() => {}), install: { error: 'stale' }, cancel: {}, stopAll: true } })`,
      ),
      s.press('.upchk')
    ),
  ],
  ['the release page', (s) => s.press('.updl')],
  ['the download starts', async (s) => (await s.js(`probe.holdDownload()`), s.press('.updg'))],
  ['the download: 40 per cent', (s) => s.js(`probe.fire('update:progress', 40)`)],
  ['the download: "Cancel"', (s) => s.press('.upds')],
  ['the download: cancelled', (s) => s.js(`probe.endDownload({ error: 'cancel' })`)],
  ['the download starts again', async (s) => (await s.js(`probe.holdDownload()`), s.press('.updg'))],
  [
    'the download is done: the question',
    async (s) => (
      await s.js(`probe.endDownload({ ok: true })`),
      s.until('the question', `!document.querySelector('.updn').hidden`)
    ),
  ],
  ['the question: "Cancel"', (s) => s.press('.updn')],
  ['the question again, the file is there', (s) => s.press('.updg')],
  ['the question: yes, the version is stale', (s) => s.press('.updy')],
  [
    '"Check for updates": no connection',
    async (s) => (
      await s.js(
        `probe.serve({ update: { check: { state: 'error', kind: 'net' }, download: { ok: true }, install: { ok: true }, cancel: {}, stopAll: false } })`,
      ),
      s.press('.upchk')
    ),
  ],
  ['"Stop all": the person says no', (s) => s.press('.stopall')],
  [
    '"Stop all": main refuses',
    async (s) => (
      await s.js(
        `probe.serve({ update: { check: { state: 'latest' }, download: { ok: true }, install: { ok: true }, cancel: {}, stopAll: { error: 'the daemon does not answer' } } })`,
      ),
      s.press('.stopall')
    ),
  ],
  [
    '"Stop all": it is stopping',
    async (s) => (
      await s.js(
        `probe.serve({ update: { check: { state: 'latest' }, download: { ok: true }, install: { ok: true }, cancel: {}, stopAll: true } })`,
      ),
      await s.press(nav('look')),
      s.press('.stopall')
    ),
  ],
  ['"Reset"', (s) => s.press('.reset')],
  ['Esc', (s) => s.key('Escape')],
];
const PANES = ['look', 'gen', 'plg', 'api', 'tg'];
/** The list "Theme", whole: the three themes, and Light or Dark as the system is. */
const THEMES = ['kermach:system', 'kermach:light', 'kermach:dark', 'termius'];

const walk = async (s) => {
  const out = [];
  await s.open({});
  for (const [name, act] of STEPS) {
    await act(s);
    await s.settle();
    out.push({ name, lines: await s.read(), calls: await s.calls() });
    if (SHOTS) await s.shot(`step-${String(out.length).padStart(2, '0')}.png`);
  }
  return out;
};
/**
 * D-042, the one place where the window differs from the legacy one for a person: the cursor is in the field of the font, nothing is typed, and
 * another window makes the font 20; then Enter.
 */
const stale = async (s) => {
  await s.open({});
  await s.js(`document.querySelector('.num').focus()`);
  await s.js('probe.put({ termFont: 20 })');
  await s.settle();
  const shown = await s.js(`document.querySelector('.num').value`);
  await s.key('Enter');
  await s.settle();
  return `${shown}, ${(await s.calls()).filter((c) => c.startsWith('settings:set') && !c.startsWith(TELEGRAM)).join()}`;
};
/**
 * The whole window loses the focus (Alt+Tab) while the cursor is in a field, then main answers: the text typed there stays.
 * Chromium then sends `blur` to the field, and the field is still the active element of the page; a hidden window cannot be
 * left for real, so the event is sent here. The answer comes from a button pressed by script: a real press would take the
 * cursor out of the field.
 */
const left = async (s) => {
  const out = [];
  for (const [p, field, text, button] of [
    ['api', '.acmd', 'pass show', '.adel'],
    ['api', '.gam', '7', '.gadd'],
    ['tg', '.tdup', '25', '.tgnew'],
  ]) {
    const el = `document.querySelector('${field}')`;
    await s.open({}, HEIGHT, { key: KEY_SET, tg: TG_SET });
    await s.press(nav(p));
    await s.type(field, text);
    await s.js(`${el}.dispatchEvent(new FocusEvent('blur')), 0`);
    await s.settle();
    const before = (await s.calls()).length;
    await s.js(`document.querySelector('${button}').click()`);
    await s.settle();
    const asked = (await s.calls()).length > before;
    out.push(
      await s.js(
        `['${field}', ${el}.value, 'cursor ' + (document.activeElement === ${el}), 'asked ${asked}'].join(' ')`,
      ),
    );
  }
  return out.join('; ');
};
/** The states of main and the languages that the steps do not have. */
const VIEWS = [
  // What main says of the key, the grants and Telegram: a key and a token are set; no plugin credits; an error of the key.
  { name: 'set', settings: {}, serve: { key: KEY_SET, tg: TG_SET } },
  { name: 'group', settings: {}, serve: { tg: TG_GROUP, grants: { grants: [], suggest: null } } },
  { name: 'no-credits', settings: {}, serve: { credits: false } },
  { name: 'uk', settings: { lang: 'uk' } },
  { name: 'ru', settings: { lang: '' } },
  {
    name: 'opened-never-sleeps',
    settings: { sleepMin: 0, pluginSettings: { frame: { width: 3 } }, plugins: { browser: false } },
  },
];
const look = async (s) => {
  const out = {};
  for (const { name, settings, serve } of VIEWS) {
    await s.open(settings, HEIGHT, serve);
    for (const p of PANES) {
      await s.press(nav(p));
      await s.settle();
      out[`${name}, ${p}`] = await s.read();
      await s.shot(`${name}-${p}.png`);
    }
  }
  return out;
};
/**
 * In windows this high each section is scrolled to its end with the wheel of the mouse, as a person does: what of it is still out
 * of sight, and which sections the wheel moved. A page that is scrolled from its code moves even when a person cannot scroll it.
 */
const low = async (s) => {
  const out = [];
  const higher = [];
  for (const height of [HEIGHT, 480]) {
    await s.open({}, height);
    for (const p of PANES) {
      await s.press(nav(p));
      await s.settle();
      await s.wheelDown('.set-main');
      const got = await s.js(`(() => {
        const main = document.querySelector('.set-main');
        const bottom = (el) => el.getBoundingClientRect().bottom;
        const rows = [...document.querySelectorAll('.set-pane:not([hidden]) *')].filter((x) => x.getClientRects().length);
        const { x, y, width, height } = document.querySelector('.dlg .cancel.ok').getBoundingClientRect();
        const wrong = [];
        if (!rows.length || Math.max(...rows.map(bottom)) > bottom(main) + 1) wrong.push('the last row');
        if (!document.elementFromPoint(x + width / 2, y + height / 2)?.matches('.cancel.ok')) wrong.push('"Close"');
        return { wrong, scrolled: main.scrollTop > 0 };
      })()`);
      if (got.scrolled) higher.push(`${height}, ${p}`);
      out.push(...got.wrong.map((x) => `${height} points high, ${p}: ${x}`));
    }
  }
  return { out, higher };
};

const run = async () => {
  const errors = [];
  try {
    const real = data();
    const made = { 'data.js': { type: 'text/javascript', body: `window.probe = { data: ${JSON.stringify(real)} };` } };
    protocol.handle('probe', serve(made));
    const w = new BrowserWindow({
      show: false,
      useContentSize: true,
      width: WIDTH,
      height: HEIGHT,
      webPreferences: { sandbox: true, backgroundThrottling: false },
    });
    w.webContents.on('console-message', (e) => {
      if (e.level === 'error') errors.push(e.message);
    });
    const page = sideOf(w);
    const steps = await walk(page);
    const views = await look(page);
    const { out, higher } = await low(page);
    await page.open({});
    const offered = await page.js(`[...document.querySelectorAll('.tms option')].map((o) => o.value)`);
    await page.choose('.tms', 'termius');
    await page.settle();
    const chosen = await page.calls();
    const font = await stale(page);
    const fields = await left(page);

    check('the list "Theme" has the three themes and "Match system"', offered.join() === THEMES.join(), offered.join());
    check(
      'Termius Dark is chosen by its name alone',
      chosen.filter((c) => c.startsWith('settings:set') && !c.startsWith(TELEGRAM)).join() ===
        'settings:set [{"ui":"termius"}]',
      chosen.join(' | '),
    );
    /** What was asked of main in a step. */
    const callsOf = (i) => steps[i].calls.slice(i ? steps[i - 1].calls.length : 0);
    steps.forEach((step, i) => {
      const calls = callsOf(i);
      const change = calls.find((c) => c !== SLEEP) || '';
      if (change.startsWith('settings:set') && !change.startsWith(TELEGRAM))
        check(`${step.name}: then asks for the sleep`, calls.at(-1) === SLEEP, calls.join(' | '));
    });
    // The record: of a step what is read and what it asked, of a view what is read. On opening the
    // sections ask for what they show each by itself: these questions are held in any order, those of every later step in the order. But for one pair:
    // "Settings" gives way to the agents, the bottom that goes cancels the update, and the agents that come ask for their list.
    const record = recordOf('settings');
    const asked = (i) =>
      eitherOrder(
        callsOf(i).filter((c) => c !== SLEEP),
        ['update:cancel []', 'agents:list []'],
      );
    const now = Object.fromEntries([
      ...steps.map((x, i) => [x.name, { lines: x.lines, facts: i ? asked(i) : asked(i).sort() }]),
      ...Object.entries(views).map(([name, lines]) => [name, { lines }]),
    ]);
    for (const [name, it] of Object.entries(now)) {
      const bad = record.differs(name, it);
      check(`${name}: as recorded`, !bad, bad);
    }
    const unasked = record.left();
    check('every state of the record is held', !unasked.length, unasked.join('; '));
    // The steps are not empty: the window shows what the steps do (a made-up masked key, the download, the answer of "Stop all").
    const said = (name, text) => steps.find((x) => x.name === name)?.lines.some((line) => line.includes(text));
    check('"API credits" shows the masked key after "Save"', said('the key: "Save" once more', '••••wxyz'));
    check('"Telegram" shows the code after "New code"', said('"New code"', '8765'));
    check('the line of the update shows the progress', said('the download: 40 per cent', '40 %'));
    check('"Stop all" shows the error of main', said('"Stop all": main refuses', 'the daemon does not answer'));
    check('the bottom shows the version', said('opened', 'Kermach 1.3.0'));
    // The question of the lead of S5 PR 13: does Enter in the key, the command and the token save them, as their handlers say? The
    // frame of the window takes Enter first (shared/surface.ts), so it does not.
    for (const name of ['the key: Enter', 'the command: Enter', 'the token: Enter']) {
      const sent = callsOf(steps.findIndex((x) => x.name === name));
      check(`${name}: nothing is saved`, !sent.some((c) => /^apikey:save|telegramOp/.test(c)), sent.join(' | '));
    }
    // Closing "Settings" cancels a download: once, whatever the way.
    const last = callsOf(steps.length - 1);
    check('Esc: main is asked to cancel the update once', last.join() === 'update:cancel []', last.join(' | '));
    check('Esc closes the window', steps.at(-1).lines.at(-1) === '.dlg is not there');
    check(
      'a font of another window is shown and stays (divergence: D-042)',
      font === '20, settings:set [{"termFont":20}]',
      font,
    );
    const typed = ['.acmd pass show', '.gam 7', '.tdup 25'].map((x) => `${x} cursor true asked true`).join('; ');
    check('the window is left with the cursor in a field: the field keeps its text', fields === typed, fields);
    // "Plugins" is higher than its place at 700 points already: the list scrolls, the buttons under it stay.
    check(
      'the wheel scrolls a section that is higher than its place',
      higher.includes(`${HEIGHT}, plg`),
      higher.join('; '),
    );
    check('the last row of each section and "Close" can be reached in a low window', !out.length, out.join('; '));
    check('no errors in the console', errors.length === 0, errors.join(' | ').slice(0, 600));
    check('the window was never visible', !w.isVisible());
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  lines.push(`info ${Math.round(process.uptime())} s`);
  done();
};
app.whenReady().then(run);
