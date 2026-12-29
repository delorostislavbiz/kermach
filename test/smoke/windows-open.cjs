// The windows and screens that no other check opens in the app: "Dashboard", "Tasks" and "Automations" with their screens, the
// menu and the dialogs of a tab, "Agents", and the picture of a project in each place that shows it. Each comes after its
// press and goes after the one that closes it. Then menu-inside.cjs: a menu at an edge of the page is whole inside it.
// Nothing of the look is held here.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=windows); env as in browser-views.cjs.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');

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
/**
 * The answers this file gives instead of main: the automations and the cards of the dashboard are made up, so nothing of the
 * person is read, no task goes to the Task Scheduler and no agent starts.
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
    nodes: [card('one', 'wait', { perm: { tool: 'Bash', what: 'ls' } }), card('two', 'quiet', { open: false })],
  },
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

const { check, until, run, DATA, BrowserWindow } = require('./browser-common.cjs');
const menusInside = require('./menu-inside.cjs');
const { emit } = require('../../dist/main/ipc/adapter');

// The agents are found in the PATH: stand-ins, never the real ones. One more than Claude and Codex, which are built in: only
// such an agent has a tick in the dialog "Agents".
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex', 'grok']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

const steps = async (p, d) => {
  const { js, wc } = p;
  const onScreen = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].some((x) => x.getClientRects().length > 0)`;
  const shown = async (what, selector, page = wc) =>
    check(`${what}: it is on the screen`, !!(await until(() => page.executeJavaScript(onScreen(selector)))), selector);
  const gone = async (what, selector, page = wc) =>
    check(`${what}: it is gone`, !!(await until(() => page.executeJavaScript(`!(${onScreen(selector)})`))), selector);
  /** A press in the page of a window; no such element on the screen is red. */
  const press = async (selector, page = wc) => {
    const there = await until(() =>
      page.executeJavaScript(`(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length);
        if (el) el.click();
        return !!el;
      })()`),
    );
    if (!there) check(`${selector} is there to press`, false);
  };
  const escape = (page = wc) => {
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  };
  const windowOf = async (name, page, open) => {
    await js(`${open}.then(() => true)`);
    const w = await until(
      () =>
        BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(page) && !x.webContents.isLoading()),
      200,
    );
    check(`the window "${name}" opens`, !!w);
    if (!w) throw new Error(`no window "${name}"`);
    w.webContents.debugger.attach('1.3');
    return w.webContents;
  };
  const call = (id, ...args) => `window.kermach.plugin.call(${[id, ...args].map((x) => JSON.stringify(x)).join()})`;

  const own = String(new URL(wc.getURL()).searchParams.get('id'));
  const projects = await windowOf('Projects', 'renderer/dist/projects.html', 'window.kermach.projects.window()');
  const dashboard = await windowOf('Dashboard', 'plugins/dashboard/', call('dashboard', 'dashboard:open'));
  const tasks = await windowOf('Tasks', 'plugins/tasks/', call('tasks', 'tasks:open'));
  const automations = await windowOf(
    'Automations',
    'plugins/automations/',
    call('automations', 'auto:open', { project: '' }),
  );
  const sid = await d.tab('agent', 'claude');
  const row = `#list .term[data-sid="${sid}"]`;
  await shown('the row of the tab', row);
  await press(row);

  // ---- the menu of a tab and its dialogs ----
  for (const [id, part] of [
    ['rename', '.dlg input'],
    ['look', '.dlg'],
    ['ctx', '.dlg.ctx .seg > [data-v="own"]'],
  ]) {
    await js(`document.querySelector(${JSON.stringify(row)}).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); true`);
    await press(`.dlg-menu .item[data-id="${id}"]`);
    await shown(`"${id}" of the menu of a tab`, part);
    escape();
    await gone(`"${id}" after Esc`, '.dlg');
  }
  await press('#newTab');
  await press('#adds [data-id="addAgentsDlg"]');
  await shown('"Agents" with an agent that was found', '.dlg input[type="checkbox"]');
  escape();
  await gone('"Agents" after Esc', '.dlg');

  // ---- a picture of the project instead of its icon ----
  const pictured = async (image) => {
    const said = await projects.executeJavaScript(
      `window.kermach.projects.update(${JSON.stringify(own)}, ${JSON.stringify({ image })})`,
    );
    check(`the picture of the project is ${image ? 'set' : 'taken away'}`, !!said?.ok, JSON.stringify(said));
    // The projects at the left are read again at an event of the daemon or of a window, those of "Tasks" when a file of a task
    // changes: these are the two signals, given by the check.
    wc.send('projects:railChanged');
    emit(tasks, 'plugin:event', { id: 'tasks', event: 'changed' });
  };
  const places = [
    ['the picture at the left of the project window', '#sideProjList .ptile > img', wc],
    ['the picture in the list of projects', '#list [data-id] img', projects],
    ['the picture in "Tasks"', '.nav > img', tasks],
  ];
  await pictured(PICTURE);
  for (const [what, selector, page] of places) await shown(what, selector, page);
  await press('[data-testid="projects.view-tiles"]', projects);
  await shown('the picture in a tile', '#list .tile img', projects);
  await press('[data-testid="projects.view-list"]', projects);
  await pictured('');
  for (const [what, selector, page] of places) await gone(what, selector, page);

  // ---- "Dashboard" ----
  const words = await until(() =>
    dashboard.executeJavaScript(
      `['Project one', 'Project two'].every((x) => document.body.innerText.includes(x)) && document.body.innerText`,
    ),
  );
  check('"Dashboard" has a card of each project', !!words);

  // ---- "Tasks" ----
  await tasks.executeJavaScript("window.tasks.quick('Buy paper p1', '').then(() => true)");
  await press('.task .more', tasks);
  await shown('the menu of a task', '#menu', tasks);
  escape(tasks);
  await gone('the menu of a task after Esc', '#menu', tasks);
  await press('.t[data-act="openTask"]', tasks);
  await shown('a task', '#dlg', tasks);
  escape(tasks);
  await gone('the task after Esc', '#dlg', tasks);

  // ---- "Automations" ----
  await press('[data-open="C:/sample/a1"]', automations);
  await shown('an automation', '#toEdit', automations);
  await press('#toEdit', automations);
  await shown('its settings', '#form', automations);
  await press('#fCancel', automations);
  await press('[data-run]', automations);
  await gone('the list of the runs, when one is open', '[data-run]', automations);
  check(
    'a run shows its answer',
    !!(await until(() => automations.executeJavaScript(`document.body.innerText.includes('The answer.')`))),
  );
  await press('#toBack', automations);
  await shown('the automation again', '#toEdit', automations);
  await press('#toBack', automations);
  await press('#new', automations);
  await shown('a new automation', '#cText', automations);
  await press('#toBack', automations);
  await press('#toTpl', automations);
  await shown('the templates', '#tplWhere', automations);
  await press('#toBack', automations);
  await shown('the list again', '[data-open]', automations);

  // The last step: it leaves the pages small and in German.
  const set = (settings) => js(`window.kermach.settings.set(${JSON.stringify(settings)}).then(() => true)`);
  await menusInside({
    check,
    until,
    set,
    wear: async (ui) => {
      await set({ ui });
      for (const page of [wc, projects])
        await until(() => page.executeJavaScript(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
    },
    menus: [
      { name: 'the menu of a tab', wc, of: row, id: 'rename', word: 'common.rename' },
      { name: 'the menu of a project', wc: projects, of: '#list [data-id]', id: 'look', word: 'projects.cvetIZnachok' },
    ],
  });

  const spare = Object.keys(ANSWERS).filter((k) => !given.has(k));
  check('every made up answer was asked for', !spare.length, spare.join(', '));
};

run(steps);
