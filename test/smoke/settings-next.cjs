// The new window "Settings" against the one of 1.3.0 (docs/renderer-inventory.md S15–S21), in one hidden window: first the
// legacy code goes through the steps below, then the new one, with the same real presses and the same made-up main
// (renderer/next/src/settings-probe-main.ts). After each step what is painted and what was asked of main must be equal.
// Then every look, and a window 700 points high. The pages are built by run-pages.cjs into SMOKE_PROBE. The app itself is
// not started: no daemon, no settings, no data of it.
// Nothing of the legacy window is hidden any more (PR 13 took the last lines out of LATER and LATER_CALLS): every section and
// the bottom of the window are compared.
// Both sides are held to the record of the legacy window too (legacy-record.cjs, settings.json, S10): the legacy side goes with the
// legacy pages, the record stays.
// Usage: electron test/smoke/settings-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROBE; run-pages.cjs;
// SMOKE_SHOTS, by hand: a folder for the pairs of pictures)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { RECORDING, recordOf, drawingOf } = require('./legacy-record.cjs');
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

/** What the legacy window shows and the new one has not yet: nothing. */
const LATER = [];
/** What those parts ask of main: nothing. */
const LATER_CALLS = /^$/;
/**
 * A question, not a change: the legacy window asks it at every paint of its own, the new one when the settings change and
 * after main has written them. So it is compared apart: after a change it must come last.
 */
const SLEEP = 'term:sleepState []';
/** A call of "Telegram": it changes no setting, so the daemon is not asked for the sleep after it. */
const TELEGRAM = 'settings:set [{"telegramOp"';
/** How a page gets the settings, the look and the language: the new one by settings:first (docs/renderer-design.md §2.4). */
const READS = /^(settings:(get|look|dict|schemes|first|version)|tabIcons:list)/;

/** The looks, the dictionaries, the plugins and the schemes as main has them. */
const data = () => {
  const main = require('../app-entry.cjs').appEntry(ROOT).mainDir;
  const themes = require(path.join(main, 'ui-themes.js'));
  const json = (...f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', ...f), 'utf8'));
  const all = json('themes', 'themes.json').themes;
  const looks = { termius: themes.termius(null) };
  for (const ui of ['kermach', 'studio', 'deck', 'glass'])
    for (const appearance of ['light', 'dark'])
      looks[`${ui}:${appearance}`] = themes.look({ ui, appearance, systemDark: false });
  for (const s of all) looks[`scheme:${s.id}`] = themes.termius(s);
  return {
    looks,
    dicts: Object.fromEntries(['ru', 'uk', 'en', 'de'].map((l) => [l, json('translate', `${l}.json`)])),
    plugins: require(path.join(main, 'plugins.js')).list([path.join(ROOT, 'plugins')], () => {}),
    // As main/settings.ts schemes().
    schemes: all.filter((s) => s.id !== 'termius-dark').map(({ id, name, kind }) => ({ id, name, kind })),
  };
};
/** The files of renderer/, the built pages in dist/, and the two that are made here. */
const serve = (made) => (req) => {
  const name = decodeURIComponent(new URL(req.url).pathname).slice(1);
  if (made[name]) return new Response(made[name].body, { headers: { 'content-type': made[name].type } });
  const file = name.startsWith('dist/') ? path.join(PROBE, name.slice(5)) : path.join(ROOT, 'renderer', name);
  return net.fetch(pathToFileURL(file).href);
};

/**
 * The window as a person sees it: each element with its classes, tooltip, own text, place, the styles, and the state of a
 * field. What is hidden is not there.
 */
const PAINTED = `(() => {
  const STYLES = ['display', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight',
    'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-overflow', 'white-space', 'text-align', 'border-top',
    'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'outline', 'opacity', 'padding', 'margin',
    'overflow', 'cursor', 'visibility', 'fill', 'stroke', 'transform', 'appearance', '-webkit-app-region'];
  // Compared on their own, or the hooks of one of the two sides (data-bad, data-ids: what the legacy code keeps there).
  const OWN = ['class', 'style', 'title', 'hidden', 'value', 'data-testid', 'data-id', 'data-plugin', 'data-z', 'data-w', 'data-bad', 'data-ids'];
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  // Russian: the legacy page has no lang, the new one says it.
  const out = [{ name: 'html', lang: document.documentElement.lang || 'ru' }];
  const walk = (el, at) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const name = at + '/' + el.localName + [...el.classList].sort().map((c) => '.' + c).join('');
    const item = { name, title: el.getAttribute('title') || '', focus: document.activeElement === el,
      box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ') };
    item.text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
    item.attrs = [...el.attributes].filter((a) => !OWN.includes(a.name)).map((a) => a.name + '=' + a.value).sort().join(' ');
    if (el.scrollHeight > el.clientHeight && cs.overflowY === 'auto') item.scroll = [el.scrollTop, el.scrollHeight, el.clientHeight].join(' ');
    if ('value' in el && el.localName !== 'button') item.value = el.value;
    if ('checked' in el) item.checked = el.checked;
    if ('disabled' in el) item.disabled = el.disabled;
    for (const s of STYLES) item[s] = cs.getPropertyValue(s);
    out.push(item);
    const list = el.localName === 'select' || el.localName === 'optgroup';
    // An element with display:contents has no box: it is not a place of its own, its children are the ones of its parent
    // (the bottom of the new window is one such: the legacy one has its three parts side by side in the body).
    const shown = (e) => [...e.children].flatMap((c) => {
      const d = getComputedStyle(c).display;
      return d === 'contents' ? shown(c) : list || d !== 'none' ? [c] : [];
    });
    shown(el).forEach((c, i) => walk(c, name + '[' + i + ']'));
  };
  const back = document.querySelector('.dlg-back');
  if (back) walk(back.querySelector('.dlg'), '');
  return out;
})()`;

/** What changes with any change of the page and of its place, at a small price: it is asked many times. */
const MARKUP = `(() => {
  const at = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height] : []; };
  const fields = [...document.querySelectorAll('input, select')].map((el) => el.value + el.checked);
  return [document.documentElement.outerHTML, fields, probe.calls.length, innerWidth, innerHeight, at('.dlg'), at('.set-main .set-h'), document.querySelector('.dlg-body')?.scrollTop].join();
})()`;

/** How many presses the page has heard. */
const HEARD = '(window.heard || 0)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The first differences of two paintings, '' when they are the same. */
const differences = (was, now) => {
  const bad = [];
  for (let i = 0; i < Math.max(was.length, now.length) && bad.length < 6; i++) {
    const a = was[i];
    const b = now[i];
    if (!a || !b || a.name !== b.name) {
      bad.push(`element ${i}: ${a ? a.name : 'none'} → ${b ? b.name : 'none'}`);
      break;
    }
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
    if (keys.length) bad.push(`${a.name}: ${keys.map((k) => `${k} «${a[k]}» → «${b[k]}»`).join(', ')}`);
  }
  return bad.join('\n       ');
};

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

/** One side in the window: what a step may do with it. */
const sideOf = (w, page) => {
  const wc = w.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const painted = () => js(PAINTED);
  const calls = async () =>
    (await js('probe.calls.map((c) => [c.ch, ...c.args])'))
      .map(([ch, ...args]) => {
        if (ch !== 'plugin:call') return `${ch} ${JSON.stringify(args)}`;
        // What is written to the browser's sizes is compared too; the id of an own size is made of the time, so it is not.
        return args[1] === 'browser:views-set'
          ? `${ch} ${args[1]} ${JSON.stringify(args.slice(2)).replace(/"id":"[0-9a-z]+"/g, '"id":"#"')}`
          : `${ch} ${args[1]}`;
      })
      .filter((c) => !LATER_CALLS.test(c) && !READS.test(c));
  /**
   * The mouse away from the window: an element under it is drawn as hovered or not by the moment. A hidden window takes a
   * move of the mouse late, unless a key comes after it.
   */
  const away = (i) => {
    wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 + (i % 2) });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
  };
  /** Until nothing more is painted or asked. */
  const settle = async () => {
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
      `probe://app/dist/${page}?settings=${encodeURIComponent(JSON.stringify(settings))}&serve=${encodeURIComponent(JSON.stringify(serve))}`,
    );
    // The animations of the CSS move and fade the window while it opens.
    await wc.insertCSS('* { animation: none !important; transition: none !important }');
    if (LATER.length) await wc.insertCSS(`${LATER.join(', ')} { display: none !important }`);
    const drawn = `!!document.querySelector('.dlg.set .sec.plg:not([hidden])')`;
    await until('the window is drawn', `${drawn} && innerHeight === ${height}`);
    wc.focus();
    // Chromium drops the input of a page that is not painted yet: until a press beside the window is heard.
    // The window's own first focus is kept.
    await js(`window.first = document.activeElement;
      document.addEventListener('mouseup', () => (window.heard = ${HEARD} + 1), true)`);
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
  return { js, painted, calls, settle, key, press, type, choose, open, shot, until };
};

const nav = (p) => `.set-nav button[data-p="${p}"]`;
const dir = (k) => `input.dir[data-k="${k}"]`;
const plugin = (id) => `.plg input[data-id="${id}"]`;
const LANG = '.sec.lng select';
const view = (k) => `.bvw[data-k="${k}"]`;
/** The steps of both sides: a name, and what is done. */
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
  ['the theme Studio Light', (s) => s.choose('.tms', 'studio:light')],
  [
    'a scheme',
    (s) => s.js(`document.querySelector('.tms optgroup:nth-child(2) option').value`).then((v) => s.choose('.tms', v)),
  ],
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
  // "API credits" (S22): a made-up key, never a real one. Enter in a field: the legacy window shows what it does.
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

const walk = async (s, side) => {
  const out = [];
  await s.open({});
  for (const [name, act] of STEPS) {
    await act(s);
    await s.settle();
    out.push({ name, painted: await s.painted(), calls: await s.calls() });
    if (SHOTS) await s.shot(`step-${String(out.length).padStart(2, '0')}-${side}.png`);
  }
  return out;
};
/**
 * D-042, the one place where the two differ for a person: the cursor is in the field of the font, nothing is typed, and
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
/** Every look, a low window, and two states of the settings the steps do not have. */
const views = (looks) => [
  ...Object.keys(looks)
    .filter((k) => !k.startsWith('scheme:'))
    .map((k) => {
      const [ui, appearance = 'system'] = k.split(':');
      return { name: k.replace(':', '-'), settings: { ui, appearance } };
    }),
  {
    name: 'scheme',
    settings: {
      ui: 'termius',
      theme: Object.keys(looks)
        .filter((k) => k.startsWith('scheme:'))[1]
        .slice(7),
    },
  },
  { name: 'low', settings: {}, height: 480 },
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
const look = async (s, side, list) => {
  const out = {};
  for (const { name, settings, height, serve } of list) {
    await s.open(settings, height, serve);
    for (const p of PANES) {
      await s.press(nav(p));
      // To the end: the last row must be reachable in a window that is lower than the section.
      await s.settle();
      out[`${name}, ${p}`] = await s.painted();
      await s.shot(`${name}-${p}-${side}.png`);
      await s.js(`(() => { const m = document.querySelector('.set-main'); m.scrollTop = m.scrollHeight; })()`);
      out[`${name}, ${p}, scrolled to the end`] = await s.painted();
    }
  }
  return out;
};

const run = async () => {
  const errors = { old: [], new: [] };
  let side = 'old';
  try {
    const real = data();
    // The sheet of the page of today: with it the legacy window is as recorded with the <style> of projects.html.
    const sheet = fs.readFileSync(path.join(ROOT, 'renderer', 'next', 'src', 'projects', 'page.css'), 'utf8');
    const made = {
      'data.js': { type: 'text/javascript', body: `window.probe = { data: ${JSON.stringify(real)} };` },
      'projects-style.css': { type: 'text/css', body: sheet },
    };
    protocol.handle('probe', serve(made));
    const w = new BrowserWindow({
      show: false,
      useContentSize: true,
      width: WIDTH,
      height: HEIGHT,
      webPreferences: { sandbox: true, backgroundThrottling: false },
    });
    w.webContents.on('console-message', (e) => {
      if (e.level === 'error') errors[side].push(e.message);
    });
    const sides = { old: sideOf(w, 'settings-legacy-probe.html'), new: sideOf(w, 'settings-probe.html') };
    const list = views(real.looks);
    const got = {};
    for (side of ['old', 'new'])
      got[side] = {
        steps: await walk(sides[side], side),
        views: await look(sides[side], side, list),
        stale: await stale(sides[side]),
        left: await left(sides[side]),
      };

    check(
      'the legacy window is there',
      got.old.steps[0].painted.length > 60,
      `${got.old.steps[0].painted.length} elements`,
    );
    let askedOld = 0;
    let askedNew = 0;
    got.old.steps.forEach((was, i) => {
      const now = got.new.steps[i];
      const diff = differences(was.painted, now.painted);
      check(`${was.name}: looks the same`, !diff, diff);
      const a = was.calls.slice(askedOld);
      const b = now.calls.slice(askedNew);
      askedOld = was.calls.length;
      askedNew = now.calls.length;
      // On opening the sections ask for what they show each by itself, the legacy window one after another: the same
      // questions are compared in any order; every later step in the order.
      const but = (calls) => {
        const some = calls.filter((c) => c !== SLEEP);
        return (i === 0 ? some.sort() : some).join();
      };
      const both = `${a.join(' | ')} → ${b.join(' | ')}`;
      check(`${was.name}: asks the same of main`, but(a) === but(b), both);
      if (but(b).startsWith('settings:set') && !but(b).startsWith(TELEGRAM))
        check(`${was.name}: then asks for the sleep`, b.at(-1) === SLEEP, both);
    });
    // The record of the legacy window: of a step what is painted and what it asked, of a look what is painted.
    const record = recordOf('settings');
    const lasting = (side) => {
      const { steps, views: looks } = got[side];
      const asked = (i) => steps[i].calls.slice(i ? steps[i - 1].calls.length : 0).filter((c) => c !== SLEEP);
      return Object.fromEntries([
        ...steps.map((x, i) => [x.name, { draw: drawingOf(x.painted), facts: i ? asked(i) : asked(i).sort() }]),
        ...Object.entries(looks).map(([name, painted]) => [name, { draw: drawingOf(painted) }]),
      ]);
    };
    if (RECORDING) {
      for (const [name, it] of Object.entries(lasting('old'))) record.make(name, it);
      record.save();
    }
    const wanted = Object.keys(record.states());
    for (const [who, now] of [
      ['the legacy window', lasting('old')],
      ['the new window', lasting('new')],
    ]) {
      for (const [name, it] of Object.entries(now)) {
        const bad = record.differs(name, it);
        check(`${name}: ${who} is as recorded`, !bad, bad);
      }
      check(`${who}: every state of the record is held (${wanted.length})`, Object.keys(now).join() === wanted.join());
    }
    // The steps are not empty: the new window shows what the steps do (a made-up masked key, the download, the answer of "Stop all").
    const said = (name, cls, text) =>
      got.new.steps.find((x) => x.name === name)?.painted.some((e) => e.name.includes(cls) && e.text.includes(text));
    check('"API credits" shows the masked key after "Save"', said('the key: "Save" once more', '.ast', '••••wxyz'));
    check('"Telegram" shows the code after "New code"', said('"New code"', '.tgcode', '8765'));
    check('the line of the update shows the progress', said('the download: 40 per cent', '.updm', '40 %'));
    check(
      '"Stop all" shows the error of main',
      said('"Stop all": main refuses', '.stoph', 'the daemon does not answer'),
    );
    check('the bottom shows the version', said('opened', '.ver', 'Kermach 1.3.0'));
    // The question of the lead of S5 PR 13: does Enter in the key, the command and the token save them, as their handlers say? The
    // frame of the window takes Enter first, in both windows (dialogs.js modal(), shared/surface.ts), so it does not.
    for (const name of ['the key: Enter', 'the command: Enter', 'the token: Enter']) {
      const at = got.old.steps.findIndex((x) => x.name === name);
      const sent = (side) => got[side].steps[at].calls.slice(at ? got[side].steps[at - 1].calls.length : 0);
      lines.push(`info ${name}: the legacy window sent [${sent('old')}], the new one [${sent('new')}]`);
      check(
        `${name}: neither window saves anything`,
        ![...sent('old'), ...sent('new')].some((c) => /^apikey:save|telegramOp/.test(c)),
        `${sent('old')} | ${sent('new')}`,
      );
    }
    // Closing "Settings" cancels a download, in both windows (dialogs.js:1569): once, whatever the way.
    const last = (side) => got[side].steps.at(-1).calls.slice(got[side].steps.at(-2).calls.length);
    check(
      'Esc: both ask main to cancel the update once',
      [...last('old'), ...last('new')].join() === 'update:cancel [],update:cancel []',
      `${last('old')} | ${last('new')}`,
    );
    check('Esc closes both', got.old.steps.at(-1).painted.length === 1 && got.new.steps.at(-1).painted.length === 1);
    for (const [name, was] of Object.entries(got.old.views)) {
      const diff = differences(was, got.new.views[name]);
      check(`${name}: looks the same`, !diff, diff);
    }
    check(
      'a font of another window, the legacy field',
      got.old.stale === '17, settings:set [{"termFont":17}]',
      got.old.stale,
    );
    check(
      'a font of another window is shown and stays (divergence: D-042)',
      got.new.stale === '20, settings:set [{"termFont":20}]',
      got.new.stale,
    );
    const typed = ['.acmd pass show', '.gam 7', '.tdup 25'].map((x) => `${x} cursor true asked true`).join('; ');
    check(
      'the window is left with the cursor in a field: the legacy field keeps its text',
      got.old.left === typed,
      got.old.left,
    );
    check('the window is left with the cursor in a field: the new one too', got.new.left === typed, got.new.left);
    // At 700 points "Plugins" is higher than its place: the list scrolls, the buttons under it stay.
    const at = (name, cls) => got.new.views[name].find((e) => e.name.endsWith(cls));
    check(`${HEIGHT} points high: "Plugins" scrolls`, !!at('kermach-light, plg', '/div.set-main').scroll);
    const close = at('kermach-light, plg', '/button.cancel.ok').box.split(' ').map(Number);
    check('and "Close" stays in the window', close[1] + close[3] < HEIGHT, close.join(' '));
    check('the new page: no errors in the console', errors.new.length === 0, errors.new.join(' | ').slice(0, 600));
    if (errors.old.length) lines.push(`info the legacy page wrote errors: ${errors.old.join(' | ').slice(0, 600)}`);
    check('the window was never visible', !w.isVisible());
  } catch (e) {
    lines.push(`error (${side}): ${(e && e.stack) || e}`);
    ok = false;
  }
  lines.push(`info ${Math.round(process.uptime())} s`);
  done();
};
app.whenReady().then(run);
