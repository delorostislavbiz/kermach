// The projects window of the new pages against the one of 1.3.0 (docs/renderer-inventory.md W1, W2, W3, W5, W14): the same
// list in every look, both views, two widths of the window. Started twice by run-pages.cjs, on two data folders: with the
// legacy page (SMOKE_PHASE=list-old) it writes what is painted to SMOKE_LEGACY, with the new one (list-new) it holds its
// own page against that file. No window is ever shown.
// Usage: electron test/smoke/pages-list.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_PHASE,
// SMOKE_LEGACY; by hand SMOKE_SHOTS, a folder for a picture of each state)
// What the next parts of S5 bring (the header, the sections, "New group", "Collapse unpinned") is taken out of the legacy
// page first (LATER); each of those parts takes its own line out of LATER. The search is compared (S5 PR 8): its field in
// the bar, and the states with a query, a project chosen by the arrows (in the table and in the tiles), and nothing found.
// The list comes from this file: the handler of projects:list is replaced, so no project of the person is in it.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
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
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'pages-list');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];
const NEW = process.env.SMOKE_PHASE === 'list-new';
const SHOTS = process.env.SMOKE_SHOTS;
fs.writeFileSync(
  path.join(String(process.env.KERMACH_DATA), 'settings.json'),
  JSON.stringify({ lang: 'en', ui: 'kermach', appearance: 'light' }),
);

const { app, BrowserWindow, ipcMain } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};

// A red square of 8×8.
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR42mP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC';
const project = (id, name, more = {}) => ({
  id,
  name,
  path: `D:\\work\\${name.toLowerCase().replaceAll(' ', '-')}`,
  color: '#3366cc',
  icon: 'folder',
  group: null,
  ...more,
});
const FULL = {
  groups: [
    { id: 'g1', name: 'Clients' },
    { id: 'g2', name: 'Archive' },
    { id: 'g3', name: 'Ideas & <plans>' },
  ],
  projects: [
    project('p1', 'Shop', { pinned: true, icon: 'cart', color: '#e0883a', openedAt: '2026-12-10T10:00:00.000Z' }),
    project('p2', 'Bakery site', { group: 'g1', openedAt: '2026-12-09T10:00:00.000Z', image: PICTURE }),
    project('p3', 'Clinic "North" <b>', { group: 'g1', color: 'red', path: 'D:\\work\\clinic' }),
    project('p4', 'Old blog', { group: 'g2' }),
    project('p5', 'A name that is much longer than its column in any width of the window, so it has to be cut', {
      path: 'D:\\work\\a folder\\inside another folder\\with a long path of its own\\that does not fit\\notes',
    }),
    project('p6', 'Parser', { openedAt: '2026-12-01T10:00:00.000Z', icon: 'no-such-icon' }),
    project('p7', 'Lost group', { group: 'gone', path: '/home/work/lost' }),
  ],
  counts: { p1: 7, p2: 1, p3: 1, p4: 1, p6: 2 },
  agents: { p1: 6, p3: 1, p4: 1 },
  kinds: {
    p1: { term: 1, codex: 1, claude: 2, 'agent:omp': 1, 'agent:grok': 1, 'agent:unknown': 1 },
    p2: { term: 1 },
    p3: { 'agent:gemini': 1 },
    p4: { claude: 1 },
  },
  states: {
    p1: { waiting: 1, error: 1, working: 2, done: 1, exited: 1 },
    p3: { error: 1 },
    p4: { waiting: 2 },
    p7: { done: 1 },
  },
  bg: { p1: 2, p5: 1 },
  collapsed: ['g2'],
  mode: 'list',
  section: 'all',
};
const EMPTY = {
  ...FULL,
  groups: [],
  projects: [],
  counts: {},
  agents: {},
  kinds: {},
  states: {},
  bg: {},
  collapsed: [],
};
const LOOKS = [
  { ui: 'kermach', appearance: 'light' },
  { ui: 'kermach', appearance: 'dark' },
  { ui: 'termius', appearance: 'dark' },
  { ui: 'studio', appearance: 'light' },
  { ui: 'studio', appearance: 'dark' },
  { ui: 'deck', appearance: 'dark' },
  // main has the theme Glass on macOS only.
  ...(process.platform === 'darwin' ? [{ ui: 'glass', appearance: 'light' }] : []),
];
/** `notice`: the table, with the answer of main to the button "Tiles" in the bar of errors (W15). It is the last one. */
const LISTS = { table: FULL, tiles: { ...FULL, mode: 'tiles' }, empty: EMPTY, notice: FULL };
/**
 * The states painted, in order. Those of the search take a list of LISTS and do something to the page: a query that finds
 * projects in three blocks (one is a collapsed group), the arrows down in the table and in the tiles (in the tiles the
 * second one needs to know where they stand), a query that finds nothing.
 */
const STATES = ['table', 'tiles', 'search', 'chosen', 'chosenTiles', 'nothing', 'empty', 'notice'];
const BASE = { search: 'table', chosen: 'table', chosenTiles: 'tiles', nothing: 'table' };
const QUERY = { search: 'lo', nothing: 'zzzz' };
const REFUSAL = 'The file <projects.json> is read-only';
/**
 * Both sides of the 900 px where the sections get their column (t2171). The first fits the screen: the runners of GitHub have
 * 1024 × 768, and Windows makes no window larger than the screen.
 */
let WIDTHS = [1180, 760];
let HEIGHT = 800;

/** The tooltip of a group's heading says what a click does; both come with the sections (PR 9). */
const LATER = ['#bar > :not(#search)', '#secs > *', '#secBtn', '#newGroup', '#fold'];

/**
 * What is painted under the parts of the page: each element with its classes, tooltip, own text, place, and the styles that
 * a person sees, and the attributes by which plugins and probes find it. Two classes are left out: `k-in`, the coming in of the cards, which ends with
 * the second list, and `nokbd`, the hint of the search (S5 PR 8). `xmlns` in the text of a legacy drawing says nothing in HTML.
 */
const PAINTED = `(() => {
  const STYLES = ['display', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight',
    'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-overflow', 'white-space', 'text-align', 'border-top',
    'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'outline', 'opacity', 'padding', 'margin',
    'overflow', 'cursor', 'visibility', 'transition', 'fill', 'stroke', 'transform', '-webkit-app-region', '--c'];
  // Compared on their own, or a name that only the new page has. data-i18n is how i18n.js finds the texts of 1.3.0.
  const OWN = ['class', 'id', 'style', 'title', 'data-testid'];
  const SVG = 'http://www.w3.org/2000/svg';
  // A hidden window makes no frames, so a change of the look would leave a colour half way: the transitions end here.
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  const out = [];
  const walk = (el, at) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const svg = el.namespaceURI === SVG;
    const classes = [...el.classList].filter((c) => c !== 'k-in' && c !== 'nokbd').sort();
    const name = at + '/' + el.localName + (el.id && !svg ? '#' + el.id : '') + classes.map((c) => '.' + c).join('');
    const item = { name, svg, title: (!el.matches('.group') && el.getAttribute('title')) || '', box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ') };
    item.text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
    if (svg) item.attrs = [...el.attributes].filter((a) => a.name !== 'style' && a.name !== 'xmlns').map((a) => a.name + '=' + a.value).sort().join(' ');
    else item.attrs = [...el.attributes].filter((a) => !OWN.includes(a.name) && !a.name.startsWith('data-i18n')).map((a) => a.name + '=' + a.value).sort().join(' ');
    if (el.localName === 'input') item.value = el.value;
    if (el.localName === 'img') item.attrs = el.getAttribute('src').slice(0, 60);
    for (const s of STYLES) item[s] = cs.getPropertyValue(s);
    out.push(item);
    const shown = [...el.children].filter((c) => svg || getComputedStyle(c).display !== 'none');
    shown.forEach((c, i) => walk(c, name + '[' + i + ']'));
  };
  for (const id of ['title', 'bar', 'error', 'count', 'list']) {
    const el = document.getElementById(id);
    if (el) walk(el, '');
    else out.push({ name: 'no #' + id });
  }
  return out;
})()`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, tries = 100) => {
  for (let i = 0; i < tries; i++) {
    const v = await Promise.resolve()
      .then(fn)
      .catch(() => null);
    if (v) return v;
    await sleep(100);
  }
  return null;
};
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const PAGE = NEW ? '/renderer/dist/projects.html' : '/renderer/projects.html';

/** The first differences of two paintings, '' when they are the same. */
const differences = (was, now) => {
  const bad = [];
  for (let i = 0; i < Math.max(was.length, now.length) && bad.length < 8; i++) {
    const a = was[i];
    const b = now[i];
    if (!a || !b || a.name !== b.name) {
      bad.push(`element ${i}: ${a ? a.name : 'none'} → ${b ? b.name : 'none'}`);
      break;
    }
    const keys = Object.keys(a).filter((k) => a[k] !== b[k]);
    if (keys.length) bad.push(`${a.name}: ${keys.map((k) => `${k} «${a[k]}» → «${b[k]}»`).join(', ')}`);
  }
  return bad.join('\n       ');
};

const run = async () => {
  try {
    const first = await until(
      () => wins().find((w) => /(index|project)\.html$/.test(w.webContents.getURL().split(/[?#]/)[0])),
      200,
    );
    check('the project window is open', !!first);
    if (!first) return done();
    let list = LISTS.table;
    // The window registers its handlers when it opens; then this file answers for the list.
    const opened = await until(() =>
      first.webContents.executeJavaScript('window.kermach.projects.window().then(() => true)'),
    );
    const w = await until(() => wins().find((x) => x.webContents.getURL().split(/[?#]/)[0].endsWith(PAGE)));
    check(`the projects window opens its ${NEW ? 'new' : 'legacy'} page`, !!opened && !!w);
    if (!w) return done();
    ipcMain.removeHandler('projects:list');
    ipcMain.handle('projects:list', () => list);
    ipcMain.removeHandler('projects:orcaHas');
    ipcMain.handle('projects:orcaHas', () => false);
    ipcMain.removeHandler('projects:mode');
    ipcMain.handle('projects:mode', () => ({ error: REFUSAL }));
    const area = electron.screen.getPrimaryDisplay().workAreaSize;
    WIDTHS = [Math.min(1180, area.width - 10), 760];
    HEIGHT = Math.min(800, area.height - 10);
    check(`the screen has room for both widths (${area.width} × ${area.height})`, WIDTHS[0] > 900);
    const js = (code) => w.webContents.executeJavaScript(code);
    await until(() => js(`!!document.getElementById('list')`));
    await w.webContents.insertCSS(`${LATER.join(', ')} { display: none !important; }`);

    /** The page has drawn this list: its first row, tile or the first run. */
    const DRAWN = {
      table: `document.querySelectorAll('#list .row[data-id]').length === 6 && !document.querySelector('#list .tile')`,
      tiles: `document.querySelectorAll('#list .tile[data-id]').length === 6 && !document.querySelector('#list .row[data-id]')`,
      empty: `!!document.querySelector('#list .ask') && !document.querySelector('#list [data-id]')`,
    };
    /** What a person does in the search: types a query or none. The page hears the same event in both versions. */
    const type = (text) =>
      js(
        `(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input', { bubbles: true })); return 0; })()`,
      );
    const key = (name) =>
      js(
        `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true })), 0`,
      );
    const give = async (state) => {
      const name = BASE[state] || state;
      // The page starts from no query and no chosen project: an input event clears both.
      await type('');
      const drawn = await giveList(name);
      if (!drawn) return null;
      if (QUERY[state]) {
        await type(QUERY[state]);
        return until(() => js(`document.getElementById('total').textContent.includes(' of ')`), 60);
      }
      if (state.startsWith('chosen')) {
        await key('ArrowDown');
        await key('ArrowDown');
        return until(() => js(`document.querySelectorAll('#list .kb').length === 1`), 60);
      }
      return drawn;
    };
    const giveList = async (name) => {
      list = LISTS[name];
      w.webContents.send('projects:changed');
      if (name !== 'notice') return until(() => js(DRAWN[name]), 60);
      if (!(await until(() => js(DRAWN.table), 60))) return null;
      await js(`document.getElementById('vTiles').click()`);
      return until(() => js(`document.getElementById('error').textContent.includes(${JSON.stringify(REFUSAL)})`), 60);
    };
    const size = async (width) => {
      w.setContentSize(width, HEIGHT);
      // A scaled screen rounds the size.
      return until(() => js(`Math.abs(innerWidth - ${width}) <= 2`), 60);
    };

    // The width at which the sections get their place, before any picture is taken: a picture makes a frame, and with a
    // frame the change event of matchMedia comes even in a hidden window (shared/media.ts, t2171).
    if (NEW) {
      await give('table');
      await js(
        `window.__changes = 0; matchMedia('(min-width: 900px)').addEventListener('change', () => { window.__changes++; }); 0`,
      );
      const seen = [];
      for (const width of [...WIDTHS, ...WIDTHS]) {
        const sized = await size(width);
        const want = width >= 900;
        const right = await until(() => js(`!!document.getElementById('secs') === ${want}`), 30);
        seen.push(`${width}: ${sized ? '' : 'not sized, '}${right ? 'right' : 'wrong'}`);
      }
      check(
        'the place of the sections follows the width of a hidden window',
        !/wrong|not/.test(seen.join()),
        seen.join('; '),
      );
      lines.push(`info the change event of matchMedia came ${await js('window.__changes')} times of 3`);
      check('the window is hidden', !w.isVisible());
    }

    const painted = {};
    const before = NEW ? JSON.parse(fs.readFileSync(String(process.env.SMOKE_LEGACY), 'utf8')) : {};
    // The legacy page puts the placeholder of the search by the look once at its start and again at each change of the look; a window
    // that starts in a new look keeps the older text (D-040). A change of the look first, so both pages are compared as they stay.
    await js(`window.kermach.settings.set({ ui: 'studio', appearance: 'dark' }).then(() => 0)`);
    await until(() => js(`document.documentElement.dataset.ui === 'studio'`), 60);
    for (const look of LOOKS) {
      await js(`window.kermach.settings.set(${JSON.stringify(look)}).then(() => 0)`);
      const mode = look.ui === 'termius' ? 'dark' : look.appearance;
      const dressed = await until(
        () =>
          js(
            `document.documentElement.dataset.ui === '${look.ui}' && document.documentElement.dataset.mode === '${mode}'`,
          ),
        60,
      );
      check(`${look.ui} ${look.appearance}: the page has the look`, !!dressed);
      for (const width of WIDTHS)
        for (const name of STATES) {
          const state = `${look.ui} ${look.appearance}, ${name}, ${width} px`;
          const ready = (await size(width)) && (await give(name));
          // Transitions of the colours end, and the second list has ended the coming in of the cards.
          let last = '';
          const settled = await until(async () => {
            const now = JSON.stringify(await js(PAINTED));
            const same = now === last;
            last = now;
            return same;
          }, 60);
          painted[state] = JSON.parse(last);
          if (!ready || !settled) check(`${state}: the list is drawn`, false, `ready ${!!ready}, settled ${!!settled}`);
          if (NEW) {
            const bad = differences(before[state] || [], painted[state]);
            check(`${state}: as on the legacy page (${painted[state].length} elements)`, !bad, bad);
          }
          if (SHOTS) {
            const image = await w.webContents.capturePage(undefined, { stayHidden: true });
            const file = `${state.replace(/[ ,]+/g, '-')}-${NEW ? 'new' : 'old'}.png`;
            fs.writeFileSync(path.join(SHOTS, file), image.toPNG());
          }
          if (name === 'notice') {
            await js(`document.getElementById('errorX').click()`);
            const closed = await until(() => js(`document.getElementById('error').offsetHeight === 0`), 30);
            if (!closed) check(`${state}: the cross closes the bar`, false);
          }
        }
    }
    if (!NEW) fs.writeFileSync(String(process.env.SMOKE_LEGACY), JSON.stringify(painted));
    check(
      `${Object.keys(painted).length} states are painted`,
      Object.keys(painted).length === LOOKS.length * WIDTHS.length * STATES.length,
    );
    check(
      'no window is visible',
      wins().every((x) => !x.isVisible()),
    );
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};

app.whenReady().then(run);
process.argv.push(NEW ? '--pages=next' : '--pages=legacy', '--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
