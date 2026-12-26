// The sizes of every window against the tables of test/fixtures/look-sizes/: heights, widths, paddings, gaps and corners that
// the styles give as a number. Each window has a table of its own; each of its screens names elements and what they measure.
//   "28px"                                 the same in every look
//   { "studio": "36px", "deck": "36px", "new": "46px" }    "new" is Kermach and Termius Dark; a look that is not named has
//                                          no such element, or its styles give no number for it
//   "was" beside them is no look: what Kermach and Termius Dark have again when the line of --corner is deleted
// A selector may end with ::before or ::after: the part that the styles draw is measured.
// A table has only what the styles say: a size that follows from the text or from the room that is left does not belong in it,
// the fonts of a runner of CI are others. The check holds that itself. It reads each number twice, from the page and from the
// styles alone, without a layout, and then again in two other fonts, one far larger and one far smaller.
//   - A number of the page that the styles do not say is red. A share of the room stands in a table as the styles say it:
//     "240px minmax(0px, 1fr)", "calc(100% - 28px)", "calc(100vw - 32px)". Its own numbers are held, what the page makes of it is not.
//   - What the styles say in units of the text moves in another font, and that is red.
//   - An element that the page squeezes when the text grows is held to what the styles say.
//   - `font-size` and `font-weight` are held in the own font only, `box-shadow` as any other number.
// The scale and the size of the page are set here, so the screen of the computer does not matter either. The looks have pages of
// two sizes: a number that the page counted from its own size is not the same in both.
// To change a number: change it in the style and in the table; a red line says what the page has now.
// A part of a table may have a file of its own, `settings-look.json`: what stands before the first dash is the window.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=sizes); env as in browser-views.cjs.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// The scale of the display is 1 here: at another one a border of 1 px and a height of 26 px come out as fractions.
electron.app.commandLine.appendSwitch('force-device-scale-factor', '1');

// A home of the run: the plugins read conversations and credentials under it (plugin-parts.cjs says why).
const HOME = path.join(String(process.env.SMOKE_TEMP), 'home');
for (const [name, dir] of Object.entries({
  USERPROFILE: HOME,
  HOME,
  APPDATA: path.join(HOME, 'AppData', 'Roaming'),
  LOCALAPPDATA: path.join(HOME, 'AppData', 'Local'),
})) {
  fs.mkdirSync(dir, { recursive: true });
  process.env[name] = dir;
}
for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'KERMACH_HISTORY_ROOTS']) delete process.env[name];

const AT = '2026-12-10T10:00:00.000Z';
const automation = (id, name, more = {}) => ({
  id,
  dir: `C:/sample/${id}`,
  project: '',
  on: false,
  cfg: { name, repeat: { kind: 'daily', time: '09:00' }, model: 'auto', budget: 1, memory: 0 },
  task: 'Look at the project and tell what is new.',
  ...more,
});
const RUN = { stamp: '2026-12-10_10-00-00', start: AT, end: AT, status: 'done', cost: 0.1, model: 'sonnet' };
const card = (id, lane, more = {}) => ({
  id,
  name: `Project ${id}`,
  path: `C:/sample/${id}`,
  color: '#3366cc',
  icon: 'folder',
  ok: true,
  lane,
  since: Date.parse(AT),
  agents: [],
  bg: 0,
  open: true,
  last: { at: Date.parse(AT), src: 'git' },
  ...more,
});
/** A picture of one point. */
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const agent = (id, title) => ({ id, title, canModel: true, models: ['one', 'two'] });
/**
 * The answers this file gives instead of main: what they are about (automations, agents, conversations) is made up, so
 * nothing of the person is read, no task goes to the Task Scheduler and no agent starts.
 */
const ANSWERS = {
  'automations auto:list': {
    items: [
      automation('a1', 'Morning news', { last: RUN, unseen: true }),
      automation('a2', 'Weekly report', { foreign: true }),
      automation('a3', 'Broken one', { error: 'no task' }),
    ],
    projects: [],
    agents: [],
    trashed: [],
    codexModels: [],
    codexDefault: '',
    keySet: true,
    spend: { from: AT, spent: 1, limit: 10, subRuns: 1, share: 0.1, unpriced: 0, estimated: 0 },
  },
  'automations auto:summary': { n: 3, unseen: true, foreign: false },
  'automations auto:runs': [RUN],
  'automations auto:run': { result: RUN, md: 'The answer.', files: [], more: 0, work: '', copyState: '' },
  'dashboard dashboard:list': {
    at: Date.parse(AT),
    daemon: true,
    nodes: [
      card('one', 'wait', {
        perm: { tool: 'Bash', what: 'ls' },
        agents: [{ sid: 's1', kind: 'claude', title: 'agent', state: 'waiting' }],
        pct: { value: 40, done: 2, total: 5, src: 'git' },
      }),
      card('two', 'quiet', { open: false }),
    ],
  },
  'history waitCount': { n: 3 },
  /** By the id of a project: filled in when the project of the check is known. */
  'history history:waits': { counts: {} },
  'history handoffOf': { agent: 'claude', id: 'c1' },
  'history handoffInfo': {
    from: 'claude',
    fromName: 'Claude',
    to: 'codex',
    title: 'A conversation',
    cwd: 'C:/sample',
    text: 'Go on from here.',
    targets: [agent('claude', 'Claude'), agent('codex', 'Codex')],
  },
  'git multiInfo': { git: true, agents: [agent('claude', 'Claude'), agent('codex', 'Codex')] },
};
const given = new Set();
const handle = electron.ipcMain.handle.bind(electron.ipcMain);
electron.ipcMain.handle = (channel, answer) =>
  handle(channel, (e, ...args) => {
    const key = `${args[0]} ${args[1]}`;
    if (channel === 'term:image') return { url: PICTURE };
    if (channel !== 'plugin:call' || !(key in ANSWERS)) return answer(e, ...args);
    given.add(key);
    return ANSWERS[key];
  });

const { check, info, until, run, DATA, PROJECT, BrowserWindow } = require('./browser-common.cjs');
const menusInside = require('./menu-inside.cjs');

// The agents are found in the PATH: stand-ins, never the real ones. One more than Claude and Codex, which have items of
// their own: the menu "+" has its group of agents then, on a computer with no agent at all too.
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex', 'grok']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

// The project is a repository with a commit, a change at the top and one two folders down, and a document:
// the panels have something to draw.
const repo = (...args) =>
  execFileSync('git', ['-c', 'user.name=check', '-c', 'user.email=check@localhost', ...args], {
    cwd: PROJECT,
    stdio: 'ignore',
    windowsHide: true,
  });
repo('init', '-q', '-b', 'main');
const DEEP = path.join(PROJECT, 'docs', 'old');
fs.mkdirSync(DEEP, { recursive: true });
fs.writeFileSync(path.join(DEEP, 'more.txt'), 'one\n');
fs.writeFileSync(path.join(PROJECT, 'kept.txt'), 'one\n');
const NOTES = path.join(PROJECT, 'notes.md');
fs.writeFileSync(NOTES, '# Notes\n');
repo('add', '.');
repo('commit', '-q', '-m', 'the first one');
fs.writeFileSync(path.join(PROJECT, 'kept.txt'), 'one\ntwo\n');
fs.writeFileSync(path.join(DEEP, 'more.txt'), 'one\ntwo\n');

/** The looks of Windows; Glass is of macOS only (main/ui-themes.ts). */
const LOOKS = ['studio', 'deck', 'kermach', 'termius'];
/**
 * The page of every window: larger than any step of the styles for a narrow or a low one. Half of the looks have another,
 * so a number that the page makes of its own size is not the same in all of them.
 */
const VIEWS = [
  { width: 1440, height: 900 },
  { width: 1600, height: 1000 },
];
const viewOf = (look) => VIEWS[LOOKS.indexOf(look) % 2] || VIEWS[0];
const DIR = path.join(__dirname, '..', 'fixtures', 'look-sizes');
/** @type {Record<string, Record<string, Record<string, Record<string, string | Record<string, string>>>>>} */
const TABLES = {};
for (const file of fs.readdirSync(DIR)) {
  const table = String(path.basename(file, '.json').split('-')[0]);
  TABLES[table] ||= {};
  for (const [screen, rows] of Object.entries(JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')))) {
    if (screen in TABLES[table]) check(`${file}: another file has the screen "${screen}" too`, false);
    TABLES[table][screen] = rows;
  }
}
/** What a number is in a look; undefined: this look has no such element. */
const wantedIn = (value, look) =>
  typeof value === 'string' ? value : (value[look] ?? (/^(kermach|termius)$/.test(look) ? value.new : undefined));

// Nothing moves: a hidden window draws no frames, and a transition would stand at its beginning.
const STILL = '*, *::before, *::after { transition: none !important; animation: none !important; }';
// Far larger than any font of a runner, and far smaller: what gives way only when the text around it grows is found too.
const OTHER_FONTS = [
  '* { font: 40px/2.5 "Courier New", monospace !important; letter-spacing: 10px !important; }',
  '* { font: 7px/1 "Arial Narrow", sans-serif !important; letter-spacing: 0 !important; }',
];
/**
 * In the page: of each selector, what its first element on the screen has for each property, null when there is no such
 * element. `page` is what the layout made of it. `styles` is what the styles give, read while the element is not laid out:
 * a share of the room (`1fr`, `100%`, `auto`) is still a share then, and nothing is squeezed. Both in the own font and in
 * the others, with the size of a word in each, which must differ; the size and the scale of the page. It is one task of
 * the page: no frame is drawn in another font or without an element, and nothing of the page learns of it.
 */
const read = (asked, fonts) => {
  const found = Object.entries(asked).map(([selector, row]) => {
    // A drawn part is not an element: its element is looked for, and the styles are asked for the part. A part that the
    // styles do not draw has numbers too, so its content is looked at.
    const [, of, part] = /^(.*?)(::before|::after)?$/.exec(selector);
    const seen = (el) => {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return false;
      const style = part && getComputedStyle(el, part);
      return !style || (style.content !== 'none' && style.display !== 'none');
    };
    const all = [...document.querySelectorAll(of)];
    return { of, part, row, all, el: all.find(seen) };
  });
  const word = document.createElement('span');
  word.textContent = 'illustration';
  word.style.position = 'fixed';
  document.body.append(word);
  /** Reads under one more sheet. */
  const under = (css, ask) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets.push(sheet);
    const got = ask();
    document.adoptedStyleSheets.pop();
    return got;
  };
  const values = ({ el, part, row }) => {
    const style = el && getComputedStyle(el, part);
    return style ? Object.keys(row).map((n) => style.getPropertyValue(n)) : null;
  };
  // A rule of `@container` asks a box that is laid out: such boxes, and what holds them, are hidden after all the others.
  const boxes = [...document.querySelectorAll('*')].filter((x) => getComputedStyle(x).containerType !== 'normal');
  const late = found.map(({ all }) => all.some((x) => boxes.some((box) => x.contains(box))));
  /** What the styles give for the rows of one turn. The layer is there for its `!important`, which wins over any other. */
  const given = (turn) => {
    const of = found.flatMap((r, k) => (late[k] === turn ? [r.of] : [])).join();
    return under(`@layer { ${of} { display: none !important; } }`, () =>
      found.map((r, k) => (late[k] === turn ? values(r) : null)),
    );
  };
  const now = () => {
    const { width, height } = word.getBoundingClientRect();
    const [first, second] = [given(false), given(true)];
    return { page: found.map(values), styles: found.map((_, k) => first[k] || second[k]), word: `${width}x${height}` };
  };
  const own = now();
  const others = fonts.map((font) => under(font, now));
  // A share of the window is a number already: the browser makes the one of the table a number too.
  const wanted = found.map(({ row }) =>
    Object.entries(row).map(([name, value]) => {
      if (!/\dv[wh]\b/.test(value)) return value;
      word.style.setProperty(name, value);
      return getComputedStyle(word).getPropertyValue(name);
    }),
  );
  word.remove();
  return { own, others, wanted, view: `${innerWidth}x${innerHeight} at ${devicePixelRatio}` };
};

/** The page of a window gets the size of the look and the scale of this check. */
const sized = async (wc, look) => {
  const view = viewOf(look);
  await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { ...view, deviceScaleFactor: 1, mobile: false });
  await until(() => wc.executeJavaScript(`innerWidth === ${view.width} && innerHeight === ${view.height}`));
};
/** Nothing moves in the page of a window from now on. */
const steady = async (wc) => {
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
  await sized(wc, LOOKS[0]);
  await wc.executeJavaScript(`(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(STILL)});
    document.adoptedStyleSheets.push(sheet);
  })()`);
  return wc;
};

/** The looks of the new design. Their corners are straight, by one variable: --corner of renderer/ui-kermach.css. */
const STRAIGHT = /^(kermach|termius)$/;
/**
 * What stays round in them, `[selector, the drawn part]`: a switch, a dot of a state, a bubble with a count, a sample of
 * a colour, the ring of "working" when nothing may move.
 */
const ROUND = [
  ['input[type="checkbox"].k-switch, .dlg .chk input[type="checkbox"]'],
  ['input[type="checkbox"].k-switch, .dlg .chk input[type="checkbox"]', '::before'],
  ['.phead > i, #curTab > i, .status i, .cr > i, .nd, .dot'],
  ['#autosN.new', '::after'],
  ['.wn'],
  ['.dlg .sw, .dlg .own > i'],
  ['.tab.busy .tt svg, .term.busy .tile svg'],
];
/** The parts whose own styles do not read --corner yet: their corners are not looked at here. */
const NOT_YET = [
  '#plugin-limits-dlg',
  '#plugin-history-handoff',
  '.gitdlg .dlg > :not(.dlg-title)',
  '#plugin-credits-panel',
  '.mdpane',
  '.prpane',
];
const NOT_YET_WINDOWS = ['automations', 'dashboard', 'tasks'];
/** In the page: every element and drawn part on the screen that has a corner and is not in the lists above. */
const rounded = (round, later) => {
  const found = new Set();
  const name = (el) => el.localName + (el.id ? `#${el.id}` : '') + [...el.classList].map((c) => `.${c}`).join('');
  for (const el of document.querySelectorAll('*')) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    if (later.length && el.closest(later.join())) continue;
    for (const part of ['', '::before', '::after']) {
      const style = getComputedStyle(el, part || null);
      if (part && (style.content === 'none' || style.content === 'normal' || style.display === 'none')) continue;
      const radius = style.borderRadius;
      if (!radius || /^(0px ?)+$/.test(radius)) continue;
      if (round.some(([of, drawn = '']) => drawn === part && el.matches(of))) continue;
      const up = el.parentElement;
      found.add(`${up ? `${name(up)} > ` : ''}${name(el)}${part}: ${radius}`);
    }
  }
  return [...found];
};
/** In the page: the corners of the asked rows while there is no --corner, as if its line were deleted. */
const unset = (asked) => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('html { --corner: initial !important; }');
  document.adoptedStyleSheets.push(sheet);
  const got = Object.entries(asked).map(([selector, row]) => {
    const [, of, part] = /^(.*?)(::before|::after)?$/.exec(selector);
    const el = [...document.querySelectorAll(of)].find((x) => x.getClientRects().length);
    return el ? Object.keys(row).map((n) => getComputedStyle(el, part).getPropertyValue(n)) : null;
  });
  document.adoptedStyleSheets.pop();
  return got;
};
/**
 * The corners of a screen in a look of the new design: none but the round ones, and without --corner each number that a
 * table keeps under `was` is there again.
 */
const corners = async (wc, look, table, screen) => {
  const where = `${table}, ${screen}, ${look}`;
  if (!NOT_YET_WINDOWS.includes(table)) {
    const found = await wc.executeJavaScript(
      `(${String(rounded)})(${JSON.stringify(ROUND)}, ${JSON.stringify(NOT_YET)})`,
    );
    check(`${where}: no corner but the round ones`, !found.length);
    for (const line of found) check(`${where}: a corner: ${line}`, false);
  }
  /** @type {Record<string, Record<string, string>>} */
  const was = {};
  for (const [selector, row] of Object.entries(TABLES[table]?.[screen] || {}))
    for (const [name, value] of Object.entries(row))
      if (typeof value !== 'string' && value.was !== undefined) (was[selector] ||= {})[name] = value.was;
  if (!Object.keys(was).length) return;
  const got = await wc.executeJavaScript(`(${String(unset)})(${JSON.stringify(was)})`);
  const wrong = [];
  let n = 0;
  for (const [k, [selector, row]] of Object.entries(was).entries())
    if (!got[k]) wrong.push(`${selector}: not on the screen`);
    else
      for (const [i, [name, want]] of Object.entries(row).entries()) {
        n++;
        if (got[k][i] !== want) wrong.push(`${selector} { ${name} } is ${got[k][i]}, it was ${want}`);
      }
  check(`${where}: ${n} corners as before without --corner`, !wrong.length);
  for (const line of wrong) check(`${where}: without --corner ${line}`, false);
};

/** The screens that were measured, `table, screen, look`. */
const measured = new Set();
/** The sizes that the page squeezes when the text grows: of these only what the styles give is held. */
const squeezed = new Set();
/** Holds the page to the rows of a screen in this look. Every number that differs has a line of its own. */
const sizes = async (wc, look, table, screen) => {
  const where = `${table}, ${screen}, ${look}`;
  measured.add(where);
  /** @type {Record<string, Record<string, string>>} */
  const asked = {};
  for (const [selector, row] of Object.entries(TABLES[table]?.[screen] || {}))
    for (const [name, value] of Object.entries(row)) {
      const want = wantedIn(value, look);
      if (want !== undefined) (asked[selector] ||= {})[name] = want;
    }
  const ask = () => wc.executeJavaScript(`(${String(read)})(${JSON.stringify(asked)}, ${JSON.stringify(OTHER_FONTS)})`);
  /** What is wrong with a number, nothing when all is right. `styles` and `page`: in the own font, then in the others. */
  const wrongIn = (selector, name, want, styles, page) => {
    if (styles[0] !== want)
      return page[0] === want
        ? `is ${want} on the page, and no number of the styles: they say ${styles[0] || 'nothing'}`
        : `is ${styles[0] || 'nothing'}, the table says ${want}`;
    // The size and the weight of a font are read in the own font alone: the other two change them.
    if (name.startsWith('font-')) return '';
    const moved = styles.find((x) => x !== want);
    if (moved) return `follows the text: ${want}, then ${moved}`;
    // A share of the room: the page makes a number of it that is nobody's.
    if (/%|fr\b|auto|calc|repeat/.test(want) || page[0] === want) return '';
    if (page.every((x) => x === page[0])) return `is ${page[0]} on the page, the styles say ${want}`;
    squeezed.add(`${where}: ${selector} { ${name} } is ${page.join(', then ')}, not ${want}`);
    return '';
  };
  let n = 0;
  /** What differs, a line for each. */
  const compare = (got) => {
    const wrong = [];
    const view = `${viewOf(look).width}x${viewOf(look).height} at 1`;
    if (got.view !== view) wrong.push(`the page is ${got.view}, not ${view}`);
    if (got.others.some((x) => x.word === got.own.word))
      wrong.push('another font changed nothing: what follows the text is not found');
    n = 0;
    for (const [k, selector] of Object.keys(asked).entries()) {
      if (!got.own.page[k]) wrong.push(`${selector}: not on the screen`);
      else
        for (const [i, name] of Object.keys(asked[selector]).entries()) {
          n++;
          const want = got.wanted[k][i];
          const [styles, page] = ['styles', 'page'].map((what) => [got.own, ...got.others].map((x) => x[what][k]?.[i]));
          const line = wrongIn(selector, name, want, styles, page);
          if (line) wrong.push(`${selector} { ${name} } ${line}`);
        }
    }
    return wrong;
  };
  // What main fills comes a moment after the screen itself: 3 s for an element that is not there, 1 s for a number.
  let wrong = [];
  let turn = 0;
  await until(async () => {
    const got = await ask();
    wrong = compare(got);
    return !wrong.length || (++turn >= 10 && got.own.page.every(Boolean));
  }, 30);
  check(`${where}: ${n} numbers`, n > 0 && !wrong.length);
  for (const line of wrong) check(`${where}: ${line}`, false);
  if (STRAIGHT.test(look)) await corners(wc, look, table, screen);
};

const steps = async (p, d) => {
  const { js } = p;
  let look = '';
  /** The pages of the other windows. */
  const others = {};
  const at = (table, screen, wc = p.wc) => sizes(wc, look, table, screen);
  const onScreen = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].some((x) => x.getClientRects().length > 0)`;
  /** Waits; what did not come, or did not go, is red. */
  const waited = async (what, wc, code) => {
    const came = !!(await until(() => wc.executeJavaScript(code)));
    if (!came) check(`${look}: ${what}`, false);
    return came;
  };
  const shown = (selector, wc = p.wc) => waited(`${selector} is on the screen`, wc, onScreen(selector));
  const gone = (selector, wc = p.wc) => waited(`${selector} is gone`, wc, `!(${onScreen(selector)})`);
  /** A press in the page of a window; no such element is red. */
  const press = (selector, wc = p.wc) =>
    waited(
      `${selector} is there to press`,
      wc,
      `(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const el = all.find((x) => x.getClientRects().length) || all[0];
        if (el) el.click();
        return !!el;
      })()`,
    );
  const escape = (wc = p.wc) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  };
  /** A press of a key with Ctrl held; the focus is not in a terminal, which would take it. */
  const withCtrl = (name) =>
    js(`document.activeElement?.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown',
      { key: ${JSON.stringify(name)}, code: ${JSON.stringify(name)}, ctrlKey: true, bubbles: true, cancelable: true })); true`);
  /** An event of the mouse in the terminal on the screen, `down` points under its first letters. */
  const mouse = (type, down = 0) =>
    js(`(() => {
      const el = document.querySelector('#panes > .pane.on .xterm-screen');
      const { x, y } = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent(${JSON.stringify(type)}, { clientX: x + 12, clientY: y + 6 + ${down}, bubbles: true, view: window }));
      return true;
    })()`);
  const wear = async (ui) => {
    look = ui;
    await js(`window.kermach.settings.set(${JSON.stringify({ ui })}).then(() => true)`);
    for (const wc of [p.wc, ...Object.values(others)]) {
      await until(() => wc.executeJavaScript(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
      await sized(wc, ui);
    }
  };
  const windowOf = async (name, page, open) => {
    await js(`${open}.then(() => true)`);
    const w = await until(
      () =>
        BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(page) && !x.webContents.isLoading()),
      200,
    );
    check(`the window opened: ${name}`, !!w);
    if (w) others[name] = await steady(w.webContents);
  };
  /** An item of the menu that is open. */
  const choose = async (id, wc = p.wc) => {
    const item = `.dlg-menu .item[data-id="${id}"]`;
    if (await shown(item, wc)) await press(item, wc);
  };

  await steady(p.wc);
  const own = String(new URL(p.wc.getURL()).searchParams.get('id'));
  ANSWERS['history history:waits'].counts[own] = 3;
  await windowOf('projects', 'renderer/dist/projects.html', 'window.kermach.projects.window()');
  const call = (id, ...args) => `window.kermach.plugin.call(${[id, ...args].map((x) => JSON.stringify(x)).join()})`;
  await windowOf('dashboard', 'plugins/dashboard/', call('dashboard', 'dashboard:open'));
  await windowOf('tasks', 'plugins/tasks/', call('tasks', 'tasks:open'));
  await windowOf('automations', 'plugins/automations/', call('automations', 'auto:open', { project: '' }));
  const { projects, dashboard, tasks, automations } = others;
  await tasks.executeJavaScript(
    "(async () => { for (const text of ['Buy paper p1', 'Call back']) await window.tasks.quick(text, ''); return true; })()",
  );
  for (const ui of LOOKS) {
    await wear(ui);
    await at('project', 'an empty window');
  }
  const said = "process.stdin.setRawMode(true); process.stdin.resume(); console.log('[Image #1] ready')";
  const sid = await d.tab('agent', 'claude', { args: ['-e', said] });
  await d.tab('shell', 'shell');
  const row = `#list .term[data-sid="${sid}"]`;
  /** The color of a kind of tab is no color of its own. */
  const KIND = '#ECA855';
  const colored = (color) =>
    js(`window.kermach.term.update(${JSON.stringify(sid)}, ${JSON.stringify({ color })}).then(() => true)`);
  /** The project gets a picture; an empty one takes it away. */
  const pictured = async (image) => {
    const said = await projects.executeJavaScript(
      `window.kermach.projects.update(${JSON.stringify(own)}, ${JSON.stringify({ image })})`,
    );
    if (!said?.ok) check(`${look}: the picture of the project is set: ${JSON.stringify(said)}`, false);
    // The projects at the left are read again at an event of the daemon or of a window: this is its signal.
    p.wc.send('projects:railChanged');
  };

  for (const ui of LOOKS) {
    await wear(ui);

    // ---- the project window: its frame, its menu, its layout ----
    await shown(row);
    await press(row);
    await at('project', 'the frame');
    await press('#plus');
    await shown('#adds');
    await at('project', 'the menu "+"');
    await press('#plus');
    await gone('#adds');
    await colored('#7B5CD6');
    await shown('.pane.on.tinted');
    await at('project', 'a tab with a color of its own');
    await colored(KIND);
    await gone('.pane.on.tinted');
    await withCtrl('Tab');
    await shown('#tabSwitcher');
    await at('project', 'the list of Ctrl+Tab');
    await withCtrl('Escape');
    await gone('#tabSwitcher');
    // The pointer comes from below to the first letters of the terminal: there is the name of a picture.
    // Once more while there is no card: the terminal may not have drawn its text yet.
    for (let i = 0, card = false; i < 5 && !card; i++) {
      await mouse('mousemove', 200);
      await mouse('mousemove');
      card = !!(await until(() => js(onScreen('.img-card img')), 15));
    }
    await shown('.pane.on .img-card img');
    await at('project', 'the card of a picture');
    await mouse('mouseleave');
    await gone('.img-card');
    await press('#layoutBtn');
    await choose('k:cols2');
    await shown('#panes > .lgrip.v');
    await at('project', 'two columns');
    await press('#layoutBtn');
    await choose('k:one');
    await gone('#panes > .lgrip.v');

    // ---- a picture of the project instead of its icon: it has a corner of its own ----
    await pictured(PICTURE);
    await shown('#sideProjList .tile > img');
    await at('project', 'a project with a picture');
    await shown('#list [data-id] img', projects);
    await at('projects', 'the list with a picture', projects);
    await press('[data-testid="projects.view-tiles"]', projects);
    await shown('#list .tile img', projects);
    await at('projects', 'the tiles with a picture', projects);
    await press('[data-testid="projects.view-list"]', projects);
    await pictured('');
    await gone('#sideProjList .tile > img');
    await gone('#list [data-id] img', projects);

    // ---- the dialogs ----
    const tabMenu = () =>
      js(`document.querySelector(${JSON.stringify(row)}).dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 }))`);
    await tabMenu();
    await shown('.dlg-menu');
    await at('dialogs', 'the menu of a tab');
    escape();
    await gone('.dlg-menu');
    for (const [id, screen] of [
      ['rename', 'Rename'],
      ['look', 'Color and icon'],
    ]) {
      await tabMenu();
      await choose(id);
      await shown('.dlg');
      await at('dialogs', screen);
      escape();
      await gone('.dlg');
    }
    await press('#plus');
    await press('#addAgentsDlg');
    await shown('.dlg');
    await at('dialogs', 'Agents');
    escape();
    await gone('.dlg');
    await js("window.dispatchEvent(new CustomEvent('kermach:handoff', { detail: {} })); true");
    await shown('#plugin-history-handoff [data-k="text"]');
    await at('dialogs', 'Hand off to another agent');
    await press('#plugin-history-handoff [data-do="no"]');
    await press('#plus');
    await press('#addGitMulti');
    await shown('.gitdlg .marows select');
    await at('dialogs', 'A task for several agents');
    await press('.gitdlg .cancel');
    if (ui === 'studio') await press('[data-testid="projects.new-project"]', projects);
    else {
      await press('[data-testid="projects.add-menu"]', projects);
      await choose('new', projects);
    }
    await shown('.dlg', projects);
    await at('dialogs', 'New project', projects);
    escape(projects);
    await gone('.dlg', projects);

    // ---- Settings ----
    await press('#hdrSet');
    await shown('.dlg.set');
    for (const section of Object.keys(TABLES.settings || {})) {
      await press(`[data-testid="settings.section"][data-id="${section}"]`);
      await shown(`.set-pane[data-p="${section}"]`);
      await at('settings', section);
    }
    escape();
    await gone('.dlg');

    // ---- the panels at the right ----
    for (const id of ['files', 'history', 'git']) {
      await press(`#plugin-${id}`);
      await shown(`#plugin-${id}-panel`);
      await at('panels', id);
      await press(`#plugin-${id}`);
      await gone(`#plugin-${id}-panel`);
    }

    // ---- the pages: each is a tab, closed by its cross ----
    for (const [screen, item, part] of [
      ['Browser', '#addBrowser', '.bbar'],
      ['Prompts', '#addPrompts', 'button'],
      ['Credits', '#plugin-credits', '#plugin-credits-panel'],
      ['A document', '', '.mdbar'],
    ]) {
      if (item.startsWith('#add')) await press('#plus');
      if (item) await press(item);
      else await js(`window.KermachMarkdownOpen(${JSON.stringify(NOTES)}).then(() => true)`);
      await shown(`#panes > .pane.page ${part}`);
      if (!item) await press('#panes > .pane.page .mdseg [data-v="edit"]');
      // The text of a file is behind its name.
      if (screen === 'Prompts' && (await shown('.prctx summary'))) await press('.prctx summary');
      await at('pages', screen);
      await press('#tabs .tab.on .x');
      await gone('#panes > .pane.page');
    }

    // ---- the window of the limits ----
    await press('#plugin-limits-continue button');
    await shown('#plugin-limits-dlg');
    await at('limits', 'Continue after reset');
    await press('#limitsContinueClose');

    // ---- the other windows ----
    await at('projects', 'the list', projects);
    await press('[data-testid="projects.view-tiles"]', projects);
    await at('projects', 'the tiles', projects);
    await press('[data-testid="projects.view-list"]', projects);
    await at('dashboard', 'the lanes', dashboard);
    await at('tasks', 'the list', tasks);
    await press('.task .more', tasks);
    await shown('#menu', tasks);
    await at('tasks', 'the menu of a task', tasks);
    escape(tasks);
    await gone('#menu', tasks);
    await press('.t[data-act="openTask"]', tasks);
    await shown('#dlg', tasks);
    await at('tasks', 'a task', tasks);
    escape(tasks);
    await gone('#dlg', tasks);
    await at('automations', 'the list', automations);
    for (const [screen, selector, part] of [
      ['an automation', '[data-open="C:/sample/a1"]', '#toEdit'],
      ['its settings', '#toEdit', '#form'],
    ]) {
      await press(selector, automations);
      await shown(part, automations);
      await at('automations', screen, automations);
    }
    await press('#fCancel', automations);
    await press('[data-run]', automations);
    await gone('[data-run]', automations);
    await at('automations', 'a run', automations);
    await press('#toBack', automations);
    await shown('#toEdit', automations);
    await press('#toBack', automations);
    await press('#new', automations);
    await shown('#cText', automations);
    await at('automations', 'a new one', automations);
    await press('#toBack', automations);
    await press('#toTpl', automations);
    await shown('#tplWhere', automations);
    await at('automations', 'the templates', automations);
    await press('#toBack', automations);
    await shown('[data-open]', automations);
  }

  // The last step: it leaves the pages small and in German.
  await menusInside({
    check,
    until,
    wear,
    set: (settings) => js(`window.kermach.settings.set(${JSON.stringify(settings)}).then(() => true)`),
    menus: [
      { name: 'the menu of a tab', wc: p.wc, of: row, id: 'rename', word: 'common.rename' },
      { name: 'the menu of a project', wc: projects, of: '#list [data-id]', id: 'look', word: 'projects.cvetIZnachok' },
    ],
  });

  const lost = [];
  for (const [table, screens] of Object.entries(TABLES))
    for (const screen of Object.keys(screens))
      for (const ui of LOOKS) if (!measured.has(`${table}, ${screen}, ${ui}`)) lost.push(`${table}, ${screen}, ${ui}`);
  check('every screen of the tables was measured in every look', !lost.length, lost.join(' | '));
  const spare = Object.keys(ANSWERS).filter((k) => !given.has(k));
  check('every made up answer was asked for', !spare.length, spare.join(', '));
  info(`${measured.size} screens in ${LOOKS.length} looks`);
  for (const line of squeezed) info(`held to the styles only, the text squeezes it: ${line}`);
};

run(steps);
