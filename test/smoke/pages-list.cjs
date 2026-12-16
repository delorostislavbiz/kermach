// The projects window of the new pages against the one of 1.3.0 (docs/renderer-inventory.md W1, W2, W3, W5, W14, W16,
// W17): the same list in every look, both views, two widths of the window; the same header in more widths, and its menu
// "…" of what does not fit. Started twice by run-pages.cjs, on two data folders: with the
// legacy page (SMOKE_PHASE=list-old) it writes what is painted to SMOKE_LEGACY, with the new one (list-new) it holds its
// own page against that file. No window is ever shown.
// Two more phases, side-old and side-new, are the sections, the groups and the drags (W6, W7, W8 and §7.2, S5 PR 9): each step is
// made with the mouse or a key on both pages, and the new one must paint the same and ask main for the same.
// Usage: electron test/smoke/pages-list.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_PHASE,
// SMOKE_LEGACY; by hand SMOKE_SHOTS, a folder for a picture of each state)
// What the next part of S5 brings ("+ Project", PR 10) is taken out of the legacy page first (LATER). The search is compared (S5 PR 8): its field in
// the bar, and the states with a query, a project chosen by the arrows (in the table and in the tiles), and nothing found.
// The list comes from this file: the handler of projects:list is replaced, so no project of the person is in it. So do the
// counters of the plugins, and the windows of the header's buttons are not opened.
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
const NEW = String(process.env.SMOKE_PHASE).endsWith('-new');
const SIDE = String(process.env.SMOKE_PHASE).startsWith('side');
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
/** The header in these looks, and in widths down to the smallest the window has (main/projects-window.ts). */
const HEADS = ['kermach light', 'termius dark', 'studio light'];
const HEAD_WIDTHS = [1000, 700, 620, 560, 520, 480];
/** What the plugins say (W16, W17): `plugin:call` of these is answered here, the others by main. */
const SUMMARIES = {
  'history:waits': { counts: { p1: 2, p3: 1, p5: 120 } },
  'tasks:summary': { n: 4 },
  'auto:summary': { n: 3, unseen: true, foreign: false },
};
const OPENS = ['dashboard:open', 'tasks:open', 'auto:open'];

/** The buttons of PR 10. */
const LATER = ['#addMenu', '#add', '#newProj'];

/**
 * What is painted under the parts of the page: each element with its classes, tooltip, own text, place, and the styles that
 * a person sees, and the attributes by which plugins and probes find it. Two classes are left out: `k-in`, the coming in of the cards, which ends with
 * the second list, and `nokbd`, the hint of the search (S5 PR 8). Of a part that is not shown only the part itself is told. `xmlns` in the text of a legacy drawing says nothing in HTML.
 */
const PAINTED = `(() => {
  const STYLES = ['display', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight',
    'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-overflow', 'white-space', 'text-align', 'border-top',
    'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'outline', 'opacity', 'padding', 'margin',
    'overflow', 'cursor', 'visibility', 'transition', 'fill', 'stroke', 'transform', '-webkit-app-region', '--c'];
  // Compared on their own (what a field holds is item.value below), or a name that only the new page has. data-i18n is how i18n.js finds the texts of 1.3.0.
  const OWN = ['class', 'id', 'style', 'title', 'value', 'data-testid', 'data-focus'];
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
    const item = { name, svg, title: el.getAttribute('title') || '', box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ') };
    item.text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
    if (svg) item.attrs = [...el.attributes].filter((a) => a.name !== 'style' && a.name !== 'xmlns').map((a) => a.name + '=' + a.value).sort().join(' ');
    else item.attrs = [...el.attributes].filter((a) => !OWN.includes(a.name) && !a.name.startsWith('data-i18n')).map((a) => a.name + '=' + a.value).sort().join(' ');
    if (el.localName === 'input') item.value = el.value;
    if (el.localName === 'img') item.attrs = el.getAttribute('src').slice(0, 60);
    for (const s of STYLES) item[s] = cs.getPropertyValue(s);
    out.push(item);
    if (!svg && cs.display === 'none') return;
    const shown = [...el.children].filter((c) => svg || getComputedStyle(c).display !== 'none');
    shown.forEach((c, i) => walk(c, name + '[' + i + ']'));
  };
  for (const at of PARTS) {
    const el = document.querySelector(at);
    if (el) walk(el, '');
    else out.push({ name: 'no ' + at });
  }
  return out;
})`;
const paintedOf = (...parts) => `${PAINTED.replace('PARTS', JSON.stringify(parts))}()`;
const PARTS = ['#title', '#bar', '#secs', '#error', '#count', '#list'];
const ALL = paintedOf(...PARTS);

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

/**
 * What main does with the groups and the sections, over the list of this file: each call is written to `calls`, and after a
 * change the page hears `projects:changed`, as from main/projects.ts.
 */
const standIn = (read, write, changed) => {
  const calls = [];
  const groups = (to) => {
    write({ ...read(), groups: to });
    changed();
    return { ok: true };
  };
  const move = (id, to) => {
    const rest = read().groups.filter((g) => g.id !== id);
    rest.splice(
      to,
      0,
      read().groups.find((g) => g.id === id),
    );
    return groups(rest);
  };
  const answers = {
    'projects:section': (section) => ({ ok: true, section }),
    'projects:collapse': (keys, shut) => {
      const rest = read().collapsed.filter((k) => !keys.includes(k));
      write({ ...read(), collapsed: shut ? [...rest, ...keys] : rest });
      return { ok: true, collapsed: read().collapsed };
    },
    'projects:setGroup': (id, group) => {
      write({ ...read(), projects: read().projects.map((p) => (p.id === id ? { ...p, group } : p)) });
      changed();
      return { ok: true };
    },
    'projects:groupPlace': move,
    'projects:groupMove': (id, by) => move(id, read().groups.findIndex((g) => g.id === id) + by),
    'projects:groupAdd': (name) => {
      groups([...read().groups, { id: 'g9', name }]);
      return { group: { id: 'g9', name } };
    },
    'projects:groupRename': (id, name) => {
      groups(read().groups.map((g) => (g.id === id ? { id, name } : g)));
      return { group: { id, name } };
    },
    'projects:groupRemove': (id) => {
      groups(read().groups.filter((g) => g.id !== id));
      return { moved: 0 };
    },
  };
  for (const [ch, answer] of Object.entries(answers)) {
    ipcMain.removeHandler(ch);
    ipcMain.handle(ch, (_e, ...args) => {
      calls.push([ch, ...args]);
      return answer(...args);
    });
  }
  ipcMain.removeAllListeners('projects:open');
  ipcMain.on('projects:open', (_e, ...args) => void calls.push(['projects:open', ...args]));
  return calls;
};

/**
 * The phases side-old and side-new: the sections in both widths, then the groups and the drags with the mouse. After each
 * step: what is painted, the calls that main got, the focus, the search. Returns how many states there must be.
 */
const sides = async ({ w, js, size, dress, type, settle, hold, shot, read, write }) => {
  const calls = standIn(read, write, () => w.webContents.send('projects:changed'));
  let states = 0;
  let from = 0;
  /** The page outside its parts: the classes of the body and the focus. */
  const FACTS = `JSON.stringify({
    body: ['secsOpen', 'drag-on'].filter((c) => document.body.classList.contains(c)),
    focus: document.activeElement.id || document.activeElement.dataset.sec || document.activeElement.localName,
    tab: [...document.querySelectorAll('#secList .si')].filter((x) => x.tabIndex === 0).map((x) => x.dataset.sec),
    search: document.getElementById('q').value,
    top: document.getElementById('list').scrollTop,
  })`;
  const GHOST = `!!document.querySelector('.dghost')`;
  /**
   * The mouse leaves the page. It stands still after a press, and a hidden window lights what comes under it at a time of its
   * own. The change of the light is not compared here; a button hidden while it is lit stays lit, so the mouse goes first.
   */
  const away = async (state) => {
    const lit = `[...document.querySelectorAll('#bar :hover, #secs :hover, #count :hover, #list :hover')].map((x) => x.id || x.className).join()`;
    const gone = await until(async () => {
      w.webContents.sendInputEvent({ type: 'mouseLeave', x: 3, y: 3, modifiers: [] });
      return (await js(lit)) === '';
    }, 30);
    if (!gone) check(`${state}: the mouse is out of the way`, false, await js(lit));
  };
  const now = async (state, ...more) => {
    // After a change both pages ask for the list again, at most four times in a second: two looks at the page, that long apart.
    if (!(await js(GHOST))) await away(state);
    let seen;
    let last = null;
    for (let i = 0; i < 20; i++) {
      seen = (await settle(paintedOf(...PARTS, ...more))).seen;
      const all = JSON.stringify(seen) + calls.length;
      if (all === last) break;
      last = all;
      await sleep(260);
    }
    const asked = calls.slice(from);
    from = calls.length;
    hold(state, [{ name: 'page', facts: await js(FACTS), calls: JSON.stringify(asked) }, ...seen]);
    lines.push(`info ${state}: ${JSON.stringify(asked)}`);
    states++;
    await shot(state);
  };
  const have = (what, code) => until(() => js(code), 50).then((v) => v || check(what, false, code));
  const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
  const item = (sec) => `#secList .si[data-sec="${sec}"]`;
  const head = (key) => `#list .group[data-key="${key}"]`;
  const row = (id) => `#list .row[data-id="${id}"]`;
  const at = (sel) =>
    js(
      `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(r.x + Math.min(30, r.width / 2)), Math.round(r.y + r.height / 2)]; })()`,
    );
  const mouse = (kind, [x, y], button = 'left') =>
    w.webContents.sendInputEvent({
      type: kind,
      x,
      y,
      button,
      clickCount: kind === 'mouseMove' ? 0 : 1,
      modifiers: kind === 'mouseUp' ? [] : [`${button}ButtonDown`],
    });
  const press = async (sel, button) => {
    const p = await at(sel);
    mouse('mouseDown', p, button);
    mouse('mouseUp', p, button);
  };
  const key = (sel, name, more = {}) =>
    js(
      `document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify({ key: name, bubbles: true, cancelable: true, ...more })})), 0`,
    );
  const menuAt = async (sel) => {
    const [x, y] = await at(sel);
    await js(
      `document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: ${x}, clientY: ${y} })), 0`,
    );
    await have(`${sel}: the menu`, `!!document.querySelector('.dlg-menu .item')`);
  };
  const pick = (text) =>
    js(
      `[...document.querySelectorAll('.dlg-menu .item')].find((x) => x.textContent.includes(${JSON.stringify(text)})).click()`,
    );
  /** The button goes up, and the page has heard it. */
  const drop = async (p) => {
    mouse('mouseUp', p);
    if (!(await until(async () => !(await js(GHOST)), 50))) check('the ghost is gone after the drop', false);
  };
  /** Takes something from one place to another and holds it there. */
  const carry = async (what, where) => {
    const [x, y] = await at(what);
    const to = await at(where);
    mouse('mouseDown', [x, y]);
    mouse('mouseMove', [x + 2, y]);
    mouse('mouseMove', [x + 9, y + 3]);
    mouse('mouseMove', to);
    await have(`${what} is carried`, `!!document.querySelector('.dghost')`);
    return to;
  };
  /** The list of this file again, "All projects", with the Archive collapsed: by clicks, as both pages know it only so. */
  const start = async () => {
    await type('');
    await click(item('all'));
    write({ ...FULL, collapsed: read().collapsed });
    w.webContents.send('projects:changed');
    await have(
      'the list is as at the start',
      `[...document.querySelectorAll('#list .group .gn')].map((x) => x.textContent).join() === 'Pinned,Clients,Archive,Ideas & <plans>,No group' && document.getElementById('total').textContent === '7 projects'`,
    );
    for (const k of ['g1', 'g2', 'g3', '_none'])
      if ((await js(`document.querySelector('${head(k)}').classList.contains('shut')`)) !== (k === 'g2')) {
        await click(head(k));
        await have(
          `${k} is as at the start`,
          `document.querySelector('${head(k)}').classList.contains('shut') === ${k === 'g2'}`,
        );
      }
    await sleep(300);
    from = calls.length;
  };

  for (const look of [LOOKS[0], LOOKS[2]]) {
    await dress(look);
    for (const width of WIDTHS) {
      const of = (what) => `${look.ui}, ${what}, ${width} px`;
      const sized = await size(width);
      if (!sized) check(of('sized'), false);
      await start();
      const other = look !== LOOKS[0];
      for (const sec of other ? ['wait', 'g:g3'] : ['wait', 'run', 'pin', 'g:g1', 'g:g3', 'g:_none']) {
        await click(item(sec));
        await now(of(`section ${sec}`));
      }
      await click(item('g:g1'));
      await type('lo');
      await now(of('a search in a section'));
      await click(item('g:g1'));
      await now(of('a section chosen in a search'));
      write({ ...read(), mode: 'tiles' });
      w.webContents.send('projects:changed');
      await have('tiles', `!!document.querySelector('#list .tile[data-id]')`);
      await now(of('a section as tiles'));
      write({ ...read(), mode: 'list' });
      w.webContents.send('projects:changed');
      await have('rows', `!!document.querySelector('#list .row[data-id]')`);
      await click(item('g:g3'));
      await have('an empty section', `!!document.querySelector('#list [data-go]')`);
      await click('#list [data-go]');
      await now(of('back to all the projects'));
      if (width >= 900) continue;
      if (other) {
        await press('#secBtn');
        await have('the column is open', `document.body.classList.contains('secsOpen')`);
        await now(of('the column is open'));
        await key('#q', 'Escape');
        continue;
      }

      // The column over the list.
      const openSide = async () => {
        await press('#secBtn');
        await have('the column is open', `document.body.classList.contains('secsOpen')`);
      };
      await openSide();
      await now(of('the column is open'));
      await key(item('all'), 'ArrowDown');
      await now(of('an arrow in the open column'));
      await type('a');
      await key(item('all'), 'Escape');
      await now(of('Esc closes the column, not the search'));
      await openSide();
      await press(item('wait'));
      await now(of('a press on a section closes it'));
      await openSide();
      await key(item('all'), 'Enter');
      await now(of('Enter on a section closes it'));
      await openSide();
      const right = await js('innerWidth - 20');
      mouse('mouseDown', [right, 300]);
      mouse('mouseUp', [right, 300]);
      await now(of('a press outside closes it'));
      await openSide();
      await away(of('a wide window closes it'));
      await size(WIDTHS[0]);
      await now(of('a wide window closes it'));
    }
  }

  await dress(LOOKS[0]);
  await size(WIDTHS[0]);
  await start();
  // The keys of the column.
  for (const [on, name, more] of [
    ['all', 'ArrowDown'],
    ['pin', 'End'],
    ['g:_none', 'ArrowDown'],
    ['g:_none', 'Home'],
    ['wait', 'ArrowDown', { ctrlKey: true }],
    ['wait', 'ArrowDown'],
    ['run', 'Enter'],
    ['all', ' '],
  ]) {
    await key(item(on), name, more);
    await now(`key ${name === ' ' ? 'Space' : name} on ${on}${more ? ' with Ctrl' : ''}`);
  }
  await press(item('pin'));
  await now('a press on a section');
  await click(item('all'));
  // Collapsing.
  await start();
  await click(head('g1'));
  await now('a heading collapses');
  await click(head('g1'));
  await now('a heading expands');
  await click('#fold');
  await now('"Collapse unpinned"');
  await click('#fold');
  await now('"Expand all"');
  await type('clinic');
  await click(head('g1'));
  await now('a heading in a search');

  // The menu of a group.
  await start();
  await menuAt(head('g1'));
  await now('the menu of the first group', '.dlg-menu');
  await pick('Move down');
  await now('a group moved down');
  await start();
  await menuAt(item('g:g2'));
  await now('the menu in the column', '.dlg-menu');
  await pick('Move up');
  await now('a group moved up');
  await start();
  await click(`${item('g:g3')} .more`);
  await have('the menu of "⋯"', `!!document.querySelector('.dlg-menu .item')`);
  await now('the menu of "⋯"', '.dlg-menu');
  await pick('Rename');
  await have('the dialog of a name', `!!document.querySelector('.dlg input')`);
  await now('the new name of a group', '.dlg');
  const name = (text) =>
    js(
      `(() => { const f = document.querySelector('.dlg input'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); return 0; })()`,
    );
  const agree = () => js(`[...document.querySelectorAll('.dlg .btns button, .dlg .btns .bbtn')].at(-1).click()`);
  await name('Plans');
  await agree();
  await now('a group renamed');
  await key(item('g:g3'), 'F10', { shiftKey: true });
  await have('the menu by the keys', `!!document.querySelector('.dlg-menu .item')`);
  await now('the menu by the keys', '.dlg-menu');
  await pick('Delete group');
  await have('the question', `!!document.querySelector('.dlg')`);
  await now('the question before a group goes', '.dlg');
  await agree();
  await now('a group deleted');
  await js(
    `document.querySelector(${JSON.stringify(head('_none'))}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 300, clientY: 300 }))`,
  ).then((let_) => check('a right click on "No group": the menu of the browser does not come', let_ === false));
  await now('a right click on "No group"', '.dlg-menu');
  await click('#newGroup');
  await have('the dialog of a new group', `!!document.querySelector('.dlg input')`);
  await now('the name of a new group', '.dlg');
  await name('Drafts');
  await agree();
  await now('a new group');

  // The drags. The list changes in the middle of the first one: what is painted stays till the end.
  await start();
  let to = await carry(row('p2'), head('g2'));
  const total = `document.getElementById('total').textContent`;
  const was = await js(total);
  write({ ...read(), projects: [...read().projects, project('p8', 'Came in a drag')] });
  w.webContents.send('projects:changed');
  await sleep(600);
  check('a drag: a new list is not drawn meanwhile', (await js(total)) === was, await js(total));
  await now('a project over a collapsed group', '.dghost');
  await drop(to);
  await have('the new list is drawn after the drag', `${total} !== ${JSON.stringify(was)}`);
  await now('a project dropped on a collapsed group', '.dghost');

  await start();
  to = await carry(row('p3'), item('g:g3'));
  await now('a project over a group of the column', '.dghost');
  await drop(to);
  await now('a project dropped on a group of the column');

  await start();
  await type('a');
  to = await carry(row('p6'), head('g1'));
  await now('a project over a group in a search', '.dghost');
  await key('#q', 'Escape');
  await now('Esc in a drag', '.dghost');
  await drop(to);
  await now('the button released after Esc');

  await start();
  to = await carry(row('p6'), '#list .gcard .group:not([data-key])');
  await now('a project over "Pinned"', '.dghost');
  await drop(to);
  await now('a project dropped on "Pinned"');
  to = await carry(row('p6'), '#title');
  await drop(to);
  await now('a project dropped outside');
  to = await carry(row('p6'), head('_none'));
  await drop(to);
  await now('a project dropped on its own block');
  // The button was released outside the window: the mouse comes back without it.
  to = await carry(row('p6'), head('g1'));
  w.webContents.sendInputEvent({ type: 'mouseMove', x: to[0] + 1, y: to[1], modifiers: [] });
  await have('the drag is over without the button', `!document.querySelector('.dghost')`);
  await now('the button released outside the window', '.dghost');
  await drop(to);
  await sleep(150);

  to = await carry(item('g:g3'), item('g:g1'));
  await now('a group over another one', '.dghost');
  await drop(to);
  await now('a group in the place of another one');
  to = await carry(item('g:g1'), item('g:g2'));
  await key('#q', 'Escape');
  await drop(to);
  await now('Esc in the drag of a group', '.dghost');
  await sleep(150);

  // A press without a drag opens the project, also after all of this.
  await press(row('p6'));
  await now('a press on a project');
  return states;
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
    const call = ipcMain._invokeHandlers.get('plugin:call');
    const pressed = [];
    ipcMain.removeHandler('plugin:call');
    ipcMain.handle('plugin:call', (e, id, cmd, ...args) => {
      if (OPENS.includes(cmd)) {
        pressed.push(cmd);
        return { error: `${cmd}: refused` };
      }
      return SUMMARIES[cmd] || call(e, id, cmd, ...args);
    });
    ipcMain.removeHandler('app:stop-all');
    ipcMain.handle('app:stop-all', () => {
      pressed.push('app:stop-all');
      return false;
    });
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
      // The header is measured after the page's `resize`, which a hidden window may get later than its new innerWidth.
      const was = await js(
        `window.__resized = 0; addEventListener('resize', () => setTimeout(() => { window.__resized = 1; }, 50), { once: true }); innerWidth`,
      );
      w.setContentSize(width, HEIGHT);
      // A scaled screen rounds the size.
      const right = await until(() => js(`Math.abs(innerWidth - ${width}) <= 2`), 60);
      if ((await js('innerWidth')) === was) return right;
      return right && until(() => js('window.__resized === 1'), 60);
    };

    // The width at which "New group" goes from the column into the line of counts (t2171), before any picture is taken: a picture makes a frame, and with a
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
        const right = await until(
          () => js(`document.getElementById('newGroup').parentElement.id === '${want ? 'secs' : 'count'}'`),
          30,
        );
        seen.push(`${width}: ${sized ? '' : 'not sized, '}${right ? 'right' : 'wrong'}`);
      }
      check(
        'the place of "New group" follows the width of a hidden window',
        !/wrong|not/.test(seen.join()),
        seen.join('; '),
      );
      lines.push(`info the change event of matchMedia came ${await js('window.__changes')} times of 3`);
      check('the window is hidden', !w.isVisible());
    }

    // The page asked the plugins when it opened, before this file answered for them: the settings make it ask again.
    await js(`window.kermach.settings.set(${JSON.stringify(LOOKS[1])}).then(() => 0)`);
    await give('table');
    const numbers = `['navTasksN', 'autosN'].map((id) => document.getElementById(id).textContent.trim()).join() + ' ' + document.querySelectorAll('#list .wn').length`;
    const counted = await until(async () => (await js(numbers)) === '· 4,3 3', 60);
    check('"Tasks", "Automations" and "waiting for you" have the numbers of the plugins', !!counted, await js(numbers));

    /** What is painted, when two reads say the same: the transitions of the colours end. */
    const settle = async (code) => {
      let last = '';
      const settled = await until(async () => {
        const now = JSON.stringify(await js(code));
        const same = now === last;
        last = now;
        return same;
      }, 60);
      return { settled, seen: JSON.parse(last) };
    };
    const shot = async (state) => {
      if (!SHOTS) return;
      // The first picture of a hidden window is of its last frame, often the state before; asking for it makes the new one.
      for (let i = 0; i < 2; i++) {
        await w.webContents.capturePage(undefined, { stayHidden: true });
        await sleep(150);
      }
      const image = await w.webContents.capturePage(undefined, { stayHidden: true });
      const file = `${state.replace(/[^a-z0-9]+/gi, '-')}-${NEW ? 'new' : 'old'}.png`;
      fs.writeFileSync(path.join(SHOTS, file), image.toPNG());
    };
    /** Holds what is painted now against the same state of the legacy page. */
    const hold = (state, seen) => {
      painted[state] = seen;
      if (!NEW) return;
      const bad = differences(before[state] || [], seen);
      check(`${state}: as on the legacy page (${seen.length} elements)`, !bad, bad);
    };

    const painted = {};
    const before = NEW ? JSON.parse(fs.readFileSync(String(process.env.SMOKE_LEGACY), 'utf8')) : {};
    /** The legacy page writes what it painted; the new one must have the same states, and not fewer than `least`. */
    const finish = (least) => {
      if (!NEW) fs.writeFileSync(String(process.env.SMOKE_LEGACY), JSON.stringify(painted));
      const states = Object.keys(NEW ? before : painted);
      check(
        `${Object.keys(painted).length} states are painted`,
        Object.keys(painted).length >= least && Object.keys(painted).join() === states.join(),
        `not painted: ${states.filter((x) => !painted[x]).join('; ')}`,
      );
      check(
        'no window is visible',
        wins().every((x) => !x.isVisible()),
      );
    };
    // The legacy page puts the placeholder of the search by the look once at its start and again at each change of the look; a window
    // that starts in a new look keeps the older text (D-040). A change of the look first, so both pages are compared as they stay.
    await js(`window.kermach.settings.set({ ui: 'studio', appearance: 'dark' }).then(() => 0)`);
    await until(() => js(`document.documentElement.dataset.ui === 'studio'`), 60);
    const dress = async (look) => {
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
    };
    if (SIDE) {
      const read = () => list;
      const write = (next) => void (list = next);
      const least = await sides({ w, js, size, dress, type, settle, hold, shot, read, write });
      finish(least);
      return done();
    }
    for (const look of LOOKS) {
      await dress(look);
      for (const width of WIDTHS)
        for (const name of STATES) {
          const state = `${look.ui} ${look.appearance}, ${name}, ${width} px`;
          const ready = (await size(width)) && (await give(name));
          // The second list has ended the coming in of the cards.
          const { settled, seen } = await settle(ALL);
          if (!ready || !settled) check(`${state}: the list is drawn`, false, `ready ${!!ready}, settled ${!!settled}`);
          hold(state, seen);
          await shot(state);
          if (name === 'notice') {
            await js(`document.getElementById('errorX').click()`);
            const closed = await until(() => js(`document.getElementById('error').offsetHeight === 0`), 30);
            if (!closed) check(`${state}: the cross closes the bar`, false);
          }
        }
      if (!HEADS.includes(`${look.ui} ${look.appearance}`)) continue;
      await give('table');
      const menus = [];
      for (const width of HEAD_WIDTHS) {
        const state = `${look.ui} ${look.appearance}, header, ${width} px`;
        const sized = await size(width);
        const { settled, seen } = await settle(paintedOf('#title', '#bar'));
        if (!sized || !settled) check(`${state}: drawn`, false, `sized ${!!sized}, settled ${!!settled}`);
        hold(state, seen);
        await shot(state);
        if (await js(`!document.getElementById('navMore').offsetHeight`)) continue;
        await js(`document.getElementById('navMore').click()`);
        const open = await until(() => js(`!!document.querySelector('.dlg-menu .item')`), 30);
        const menu = await settle(paintedOf('.dlg-menu'));
        if (!open || !menu.settled) check(`${state}: the menu opens`, false);
        hold(`${state}, menu`, menu.seen);
        await shot(`${state}, menu`);
        menus.push(
          `${width}: ${await js(`[...document.querySelectorAll('.dlg-menu .item')].map((x) => x.textContent.trim()).join(', ')`)}`,
        );
        await js(
          `document.querySelector('.dlg-menu-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`,
        );
        const shut = await until(() => js(`!document.querySelector('.dlg-menu')`), 30);
        if (!shut) check(`${state}: a press outside closes the menu`, false);
      }
      // Otherwise the widths above check nothing of what does not fit.
      const folds = look.ui !== 'studio';
      check(
        `${look.ui}: ${folds ? 'more and more sections go into the menu' : 'this look has no menu'}`,
        folds ? new Set(menus.map((m) => m.replace(/^\d+: /, ''))).size > 1 : !menus.length,
        menus.join('; '),
      );
      if (menus.length) lines.push(`info ${look.ui}, the menu: ${menus.join('; ')}`);
    }

    // The buttons. On both pages main is asked; the legacy page hides the refusal of two of them (D-041), the new one says it.
    await size(WIDTHS[0]);
    const said = [];
    for (const id of ['dash', 'navTasks', 'autos']) {
      await js(`document.getElementById('${id}').click()`);
      const cmd = { dash: 'dashboard:open', navTasks: 'tasks:open', autos: 'auto:open' }[id];
      await until(() => pressed.includes(cmd), 30);
      const error = await until(
        () => js(`document.getElementById('error').textContent.includes(${JSON.stringify(cmd)})`),
        NEW || id === 'navTasks' ? 30 : 5,
      );
      said.push(`${id} ${!!error}`);
      await js(`document.getElementById('errorX')?.click()`);
    }
    check(
      'a button of the header that fails says why',
      said.join() === `dash ${NEW},navTasks true,autos ${NEW}`,
      said.join(),
    );
    await js(`document.getElementById('stopAll').click()`);
    await until(() => pressed.includes('app:stop-all'), 30);
    check('each button asked main once', pressed.join() === [...OPENS, 'app:stop-all'].join(), pressed.join());
    const free = await until(() => js(`!document.getElementById('stopAll').disabled`), 30);
    check('"Stop all" is on again when the person said no', !!free);
    finish(LOOKS.length * WIDTHS.length * STATES.length + HEADS.length * HEAD_WIDTHS.length);
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};

app.whenReady().then(run);
process.argv.push(NEW ? '--pages=next' : '--pages=legacy', '--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
