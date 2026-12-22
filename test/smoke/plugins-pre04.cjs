// The fixture "a user plugin from before 04 still loads" (docs/main-design.md §8.7), run by Electron itself.
// The app's own main (dist/main/main.js) starts on an isolated data folder whose plugins\ holds the two plugins of
// test/fixtures/plugins-pre04, both turned on with their "main part" checkbox, and opens a hidden project window.
// Checked: pre04 (no apiVersion) loads, its main part is attached, call -> handle -> answer and the event reach the
// plugin, its show lines are in the DOM; pre04-v2 ("apiVersion": 2) is skipped with its journal line, is absent from
// plugins:list, and none of its code ran.
// Usage: electron test/smoke/plugins-pre04.cjs   (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_PROJECT, SMOKE_OUT; SMOKE_PAGES: the
// value of the app's switch --pages, for the new pages, without it the app gets no switch; the runner is
// test/smoke/run-plugins-pre04.cjs)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = process.env.SMOKE_OUT;
const lines = [];
const done = (ok) => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {
    // no result file: the runner reports the exit code instead
  }
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
const DATA = String(process.env.SMOKE_DATA);
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: DATA }, 'plugins-pre04');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

// The page of the project window in this run: the switch, or else the default of the channel (pages-of-run.cjs).
const PAGES = process.env.SMOKE_PAGES || '';
const NEW = require('./pages-of-run.cjs').nextPages(PAGES, process.env.KERMACH_CHANNEL).project;
const PAGE = NEW ? '/renderer/dist/project.html' : '/index.html';

// The data folder: the two fixture plugins in plugins\, and settings.json that turns them and their main parts on.
const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'plugins-pre04');
const IDS = ['pre04', 'pre04-v2'];
for (const id of IDS) fs.cpSync(path.join(FIXTURE, id), path.join(DATA, 'plugins', id), { recursive: true });
fs.writeFileSync(
  path.join(DATA, 'settings.json'),
  JSON.stringify({
    lang: 'ru',
    plugins: Object.fromEntries(IDS.map((id) => [id, true])),
    pluginMain: Object.fromEntries(IDS.map((id) => [id, true])),
  }),
);

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const journal = () => {
  try {
    return fs.readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8');
  } catch {
    return '';
  }
};

void app.whenReady().then(async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  try {
    // The project window: its page under the app's scheme (main/project-window.js).
    let win = null;
    for (let i = 0; i < 60 && !win; i++) {
      await sleep(500);
      win =
        wins().find((w) => !w.webContents.isLoading() && w.webContents.getURL().split(/[?#]/)[0].endsWith(PAGE)) ||
        null;
    }
    check(
      'the project window loaded',
      !!win,
      wins()
        .map((w) => w.webContents.getURL())
        .join(', '),
    );
    if (!win) return done(false);
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );

    // Everything the old plugin does ends with the event's line in the DOM; wait for it (or for 30 s).
    const bottom = () =>
      win.webContents.executeJavaScript(
        `[...document.querySelectorAll('#bottom [data-plugin]')].map((el) => el.dataset.plugin + '|' + el.dataset.key + '|' + el.textContent)`,
      );
    /** @type {string[]} */
    let shown = [];
    for (let i = 0; i < 60 && !shown.some((s) => s.startsWith('pre04|event|')); i++) {
      await sleep(500);
      shown = await bottom();
    }
    const log = journal();
    const has = (re) => re.test(log);
    check('journal: «плагин pre04: загружен»', has(/плагин pre04: загружен/));
    check('journal: «плагин pre04: главная часть подключена»', has(/плагин pre04: главная часть подключена для /));
    check('journal: handle got the call', has(/плагин pre04: pre04 main: ping 41/));
    check('journal: the answer reached the plugin', has(/плагин pre04: pre04: answer \{"n":42\}/));
    check('journal: the event reached the plugin', has(/плагин pre04: pre04: event \{"n":43\}/));
    check('DOM: the answer line of show', shown.includes('pre04|answer|pre04 answer 42'), shown.join('; '));
    check('DOM: the event line of show', shown.includes('pre04|event|pre04 event 43'), shown.join('; '));

    // The plugin of interface 2: skipped with its line, not listed, none of its code ran.
    const skip = log.match(/плагин pre04-v2 пропущен: [^\n]*/);
    check(
      'journal: «плагин pre04-v2 пропущен: apiVersion 2 не поддерживается (нужна 1)»',
      !!skip && /пропущен: apiVersion 2 не поддерживается \(нужна 1\) \(.*plugin\.json\)$/.test(skip[0].trim()),
      skip ? skip[0].trim() : 'no line',
    );
    const ids = await win.webContents.executeJavaScript(
      `window.kermach.plugins.list().then((l) => l.map((p) => p.id))`,
    );
    check('plugins:list has pre04', ids.includes('pre04'), ids.join(','));
    check('plugins:list has no pre04-v2', !ids.includes('pre04-v2'), ids.join(','));
    check(
      'none of the pre04-v2 code ran',
      !/pre04-v2: setup ran|pre04-v2 main: made/.test(log) && !shown.some((s) => s.startsWith('pre04-v2|')),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    lines.push('info journal lines of the two plugins:');
    for (const l of log.split(/\r?\n/))
      if (/плагин pre04|pre04-v2/.test(l)) lines.push(`  ${l.replace(/^\S+ \[\d+\] /, '')}`);
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
});

if (PAGES) process.argv.push(`--pages=${PAGES}`);
process.argv.push('--project', String(process.env.SMOKE_PROJECT));
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
