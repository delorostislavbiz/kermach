// The sizes of every window against the tables of test/fixtures/look-sizes/: heights, widths, paddings, gaps and corners that
// the styles give as a number. Each window has a table of its own; each of its screens names elements and what they measure.
//   "28px"                                 the same in every look
//   { "studio": "36px", "deck": "36px", "new": "46px" }    "new" is Kermach and Termius Dark; a look that is not named has
//                                          no such element, or its styles give no number for it
// A selector may end with ::before or ::after: the part that the styles draw is measured.
// A size that follows from the text does not belong in a table: the fonts of a runner of CI are others. The check holds that
// itself: each screen is measured twice, the second time in another, far larger font, and a number that moved is red.
// The scale and the size of the page are set here, so the screen of the computer does not matter either.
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
    if (channel !== 'plugin:call' || !(key in ANSWERS)) return answer(e, ...args);
    given.add(key);
    return ANSWERS[key];
  });

const { check, info, until, run, DATA, PROJECT, BrowserWindow } = require('./browser-common.cjs');

// The agents are found in the PATH: stand-ins, never the real ones.
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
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
/** The page of every window: larger than any step of the styles for a narrow or a low one. */
const VIEW = { width: 1440, height: 900 };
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
// Far larger than any font of a runner: an element that gives way only when the text around it grows is found too.
const OTHER_FONT = `* {
  font: 22px/2.2 "Courier New", monospace !important;
  letter-spacing: 6px !important;
}`;
/**
 * In the page: of each selector, what its first element on the screen has for each property, null when there is no such
 * element; the same in the other font; the size of a word in the two, which must differ; the size and the scale of the page.
 * It is one task of the page: no frame is drawn in the other font, and nothing of the page learns of it.
 */
const read = (asked, font) => {
  const found = Object.entries(asked).map(([selector, names]) => {
    // A drawn part is not an element: its element is looked for, and the styles are asked for the part. A part that the
    // styles do not draw has numbers too, so its content is looked at.
    const [, of, part] = /^(.*?)(::before|::after)?$/.exec(selector);
    const seen = (el) => {
      if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') return false;
      const style = part && getComputedStyle(el, part);
      return !style || (style.content !== 'none' && style.display !== 'none');
    };
    return { names, part, el: [...document.querySelectorAll(of)].find(seen) };
  });
  const word = document.createElement('span');
  word.textContent = 'illustration';
  word.style.position = 'fixed';
  document.body.append(word);
  const now = () => {
    const { width, height } = word.getBoundingClientRect();
    const rows = found.map(({ names, part, el }) => {
      const style = el && getComputedStyle(el, part);
      return style ? names.map((n) => style.getPropertyValue(n)) : null;
    });
    return { rows, word: `${width}x${height}` };
  };
  const own = now();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(font);
  document.adoptedStyleSheets.push(sheet);
  const other = now();
  document.adoptedStyleSheets.pop();
  word.remove();
  return { own, other, page: `${innerWidth}x${innerHeight} at ${devicePixelRatio}` };
};

/** The page of a window gets the size and the scale of this check. */
const steady = async (wc) => {
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: 1, mobile: false });
  await wc.executeJavaScript(`(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(${JSON.stringify(STILL)});
    document.adoptedStyleSheets.push(sheet);
  })()`);
  return wc;
};

/** The screens that were measured, `table, screen, look`. */
const measured = new Set();
/** Holds the page to the rows of a screen in this look. Every number that differs has a line of its own. */
const sizes = async (wc, look, table, screen) => {
  const where = `${table}, ${screen}, ${look}`;
  measured.add(where);
  /** @type {Record<string, Record<string, string>>} */
  const wanted = {};
  for (const [selector, row] of Object.entries(TABLES[table]?.[screen] || {}))
    for (const [name, value] of Object.entries(row)) {
      const want = wantedIn(value, look);
      if (want !== undefined) (wanted[selector] ||= {})[name] = want;
    }
  const asked = Object.fromEntries(Object.entries(wanted).map(([s, row]) => [s, Object.keys(row)]));
  const ask = () => wc.executeJavaScript(`(${String(read)})(${JSON.stringify(asked)}, ${JSON.stringify(OTHER_FONT)})`);
  let n = 0;
  /** What differs, a line for each. */
  const compare = (got) => {
    const wrong = [];
    const page = `${VIEW.width}x${VIEW.height} at 1`;
    if (got.page !== page) wrong.push(`the page is ${got.page}, not ${page}`);
    if (got.own.word === got.other.word)
      wrong.push('the other font changed nothing: what follows the text is not found');
    n = 0;
    for (const [k, [selector, row]] of Object.entries(wanted).entries()) {
      const [first, second] = [got.own.rows[k], got.other.rows[k]];
      if (!first) wrong.push(`${selector}: not on the screen`);
      else
        for (const [i, [name, want]] of Object.entries(row).entries()) {
          n++;
          const is = first[i];
          if (is !== want) wrong.push(`${selector} { ${name} } is ${is || 'nothing'}, the table says ${want}`);
          else if (second?.[i] !== is)
            wrong.push(`${selector} { ${name} } follows the text: ${is}, then ${second?.[i]}`);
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
    return !wrong.length || (++turn >= 10 && got.own.rows.every(Boolean));
  }, 30);
  check(`${where}: ${n} numbers`, n > 0 && !wrong.length);
  for (const line of wrong) check(`${where}: ${line}`, false);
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
  const wear = async (ui) => {
    look = ui;
    await js(`window.kermach.settings.set(${JSON.stringify({ ui })}).then(() => true)`);
    for (const wc of [p.wc, ...Object.values(others)])
      await until(() => wc.executeJavaScript(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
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
  const sid = await d.tab('agent', 'claude');
  await d.tab('shell', 'shell');
  const row = `#list .term[data-sid="${sid}"]`;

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
    await press('#layoutBtn');
    await choose('k:cols2');
    await shown('#panes > .lgrip.v');
    await at('project', 'two columns');
    await press('#layoutBtn');
    await choose('k:one');
    await gone('#panes > .lgrip.v');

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

  const lost = [];
  for (const [table, screens] of Object.entries(TABLES))
    for (const screen of Object.keys(screens))
      for (const ui of LOOKS) if (!measured.has(`${table}, ${screen}, ${ui}`)) lost.push(`${table}, ${screen}, ${ui}`);
  check('every screen of the tables was measured in every look', !lost.length, lost.join(' | '));
  const spare = Object.keys(ANSWERS).filter((k) => !given.has(k));
  check('every made up answer was asked for', !spare.length, spare.join(', '));
  info(`${measured.size} screens in ${LOOKS.length} looks`);
};

run(steps);
