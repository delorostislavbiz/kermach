// The new pages in the app (Migration 05 S4, docs/renderer-design.md §4, §8): both windows load their page of
// renderer/dist/ from the scheme. Runs the tree's main (dist/main/main.js) inside Electron with its
// own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/pages-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_SLOW)
// The carry-over of t1409 (main/legacy-storage.ts) gives up after 3 s, then leaves no mark kermach.legacy and tries again
// at the next start. Without the mark no page imports. SMOKE_SLOW=1 makes that start here: its hidden page never loads.
// SMOKE_SLOW=page: only the first hidden page never loads. The project page then has no mark, and the projects page,
// opened later in the same start, carries the store over and writes legacy-storage.done (run 49921212204).
// SMOKE_CUT=1: the program is ended as by the task manager, so what is only in its memory is lost. Such an end has no
// exit code of its own: the line `cut <code>` of the result has it.
// A phase that failed in such a start exits with 3, not 1: run-pages.cjs starts it once more, as a person would.
// Checked for each window: the address, the production CSP of its <meta>, no CSP violation in its console,
// ../theme.css applied, the root mounted and `data-ready` set, and a call of the bridge answered (the sender check
// of D-033). And for the run: main.log has no «схема: не отдан» and no refusal of a new page.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = process.env.SMOKE_OUT;
const lines = [];
const logText = () => {
  try {
    return fs.readFileSync(path.join(String(process.env.KERMACH_DATA), 'logs', 'main.log'), 'utf8');
  } catch {
    return '';
  }
};
/** main.log as the starts before this one on the same data folder left it. */
let logBefore = '';
/** What this start wrote about the carry-over: a snapshot not taken explains a missing import. */
const carryOver = () =>
  logText()
    .slice(logBefore.length)
    .split(/\r?\n/)
    .filter((l) => /перенос localStorage/.test(l));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The files of Chromium's localStorage (LevelDB) of this data folder hold these bytes. */
const inStore = (bytes) => {
  const dir = path.join(String(process.env.KERMACH_DATA), 'chromium', 'Local Storage', 'leveldb');
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /\.(log|ldb)$/.test(f))
      .some((f) => fs.readFileSync(path.join(dir, f)).includes(bytes));
  } catch {
    return false;
  }
};
const STORE_WAIT = 15000;
/**
 * What a page puts in localStorage is in memory first. Chromium writes it seconds later or when the program ends, and a
 * slow machine may end the storage process before that: the next start then finds no mark kermach.legacy, while
 * legacy-storage.done says that the carry-over is over (run 49921212204). So a start waits until it is in the files.
 */
const stored = async (bytes, what) => {
  const from = Date.now();
  while (!inStore(bytes) && Date.now() - from < STORE_WAIT) {
    for (const w of wins()) w.webContents.session.flushStorageData();
    await sleep(200);
  }
  lines.push(`info ${what} in the files of the store: ${inStore(bytes)}, after ${Date.now() - from} ms`);
};
const done = async (ok) => {
  if (carryOver().some((l) => /метка записана/.test(l))) await stored('kermach.legacy', 'the mark of the carry-over');
  if (!ok) lines.push(...carryOver().map((l) => `info main.log: ${l}`));
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  const code = ok ? 0 : carryOver().some((l) => /не снят/.test(l)) ? 3 : 1;
  if (process.env.SMOKE_CUT === '1') {
    fs.appendFileSync(String(OUT), `cut ${code}\n`);
    process.kill(process.pid, 'SIGKILL');
  }
  electron.app.exit(code);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
logBefore = logText();
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'pages-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];

const { CSP } = require('../../build/renderer-check.cjs');
const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const SLOW = process.env.SMOKE_SLOW;
if (SLOW) {
  const loadFile = BrowserWindow.prototype.loadFile;
  let asked = 0;
  BrowserWindow.prototype.loadFile = function (file, ...rest) {
    const never = String(file).endsWith('legacy-storage.html') && (++asked === 1 || SLOW === '1');
    return never ? new Promise(() => {}) : loadFile.call(this, file, ...rest);
  };
}
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
/** The console lines of every page, by its address: a CSP violation is reported there. */
const consoleOf = new Map();
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (ev) => {
    const url = wc.getURL();
    consoleOf.set(url, [...(consoleOf.get(url) || []), String(ev.message)]);
  });
});
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const PAGE = {
  project: 'kermach-app://app/renderer/dist/project.html',
  projects: 'kermach-app://app/renderer/dist/projects.html',
};
/** The window whose page is `url`, loaded. */
const loadedAt = (url) =>
  wins().find((w) => w.webContents.getURL().split(/[?#]/)[0] === url && !w.webContents.isLoading());

/** What a page says about itself. */
const PAGE_STATE = `(async () => {
  const cs = getComputedStyle(document.documentElement);
  const answer = await window.kermach.projects.list().catch((e) => ({ error: 'rejected: ' + e }));
  return {
    ready: document.documentElement.hasAttribute('data-ready'),
    visible: getComputedStyle(document.body).visibility,
    root: document.querySelectorAll('[data-testid$=".root"]').length,
    csp: [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => m.content),
    theme: [...document.styleSheets].some((s) => /\\/renderer\\/theme\\.css$/.test(s.href || '')),
    bg: cs.getPropertyValue('--bg').trim(),
    answered: !(answer && typeof answer === 'object' && 'error' in answer),
    error: answer && answer.error,
  };
})()`;

/** The first read (settings:first, D-036): all of it, two parts of it, and the preferences by their own channel. */
const FIRST_STATE = `(async () => {
  const k = window.kermach;
  const all = await k.settings.first();
  const two = await k.settings.first({ parts: ['schemes', 'version'] });
  const prefs = await k.prefs.get();
  return { all, two, prefs };
})()`;

const json = (...f) => JSON.parse(fs.readFileSync(path.join(ROOT, ...f), 'utf8').replace(/^\uFEFF/, ''));
/**
 * What each part must be: the files of the program (the dictionary of the language, ru.json under Russian, D-037; the
 * schemes of the Themes plugin without the built-in one; package.json), no icons in a new data folder, and the look main
 * holds in this process.
 */
const wanted = (lang) => ({
  look: require(path.join(require('../app-entry.cjs').appEntry(ROOT).mainDir, 'settings.js')).look(),
  dict: { lang: lang || 'ru', dict: json('plugins', 'translate', `${lang || 'ru'}.json`) },
  schemes: json('plugins', 'themes', 'themes.json')
    .themes.filter((t) => t.id !== 'termius-dark')
    .map((t) => ({ id: t.id, name: t.name, kind: t.kind === 'light' ? 'light' : 'dark' })),
  version: json('package.json').version,
  tabIcons: [],
});

const nextRun = async () => {
  let ok = true;
  const check = (name, cond, extra = '') => {
    lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
    if (!cond) ok = false;
  };
  try {
    let project = null;
    for (let i = 0; i < 60 && !project; i++) {
      await sleep(500);
      project = loadedAt(PAGE.project) || null;
    }
    const urls = () =>
      wins()
        .map((w) => w.webContents.getURL())
        .join(', ');
    check('the project window loads dist/project.html from the scheme', !!project, urls());
    if (!project) return done(false);
    // The Projects window, opened from the project page as its header button does.
    await project.webContents.executeJavaScript('window.kermach.projects.window()').catch(() => {});
    let projects = null;
    for (let i = 0; i < 40 && !projects; i++) {
      await sleep(500);
      projects = loadedAt(PAGE.projects) || null;
    }
    check('the projects window loads dist/projects.html from the scheme', !!projects, urls());
    for (const [name, w] of [
      ['project.html', project],
      ['projects.html', projects],
    ]) {
      if (!w) continue;
      let s = null;
      for (let i = 0; i < 20 && !(s && s.ready); i++) {
        s = await w.webContents.executeJavaScript(PAGE_STATE).catch((e) => ({ failed: String(e) }));
        if (!s.ready) await sleep(250);
      }
      check(
        `${name}: mounted, data-ready set, the body visible`,
        s.ready && s.root === 1 && s.visible === 'visible',
        JSON.stringify(s),
      );
      check(
        `${name}: its production CSP, once`,
        JSON.stringify(s.csp) === JSON.stringify([CSP[name]]),
        JSON.stringify(s.csp),
      );
      check(`${name}: ../theme.css applied`, s.theme && s.bg !== '', `--bg ${s.bg}`);
      check(`${name}: the bridge answers (the sender check, D-033)`, s.answered, String(s.error || ''));
      let f = {};
      for (const lang of ['uk', '']) {
        f = await w.webContents
          .executeJavaScript(`window.kermach.settings.set({ lang: '${lang}' }).then(() => ${FIRST_STATE})`)
          .catch((e) => ({ failed: String(e) }));
        const want = wanted(lang);
        const differ = f.all
          ? Object.keys(want).filter((p) => JSON.stringify(f.all[p] ?? null) !== JSON.stringify(want[p] ?? null))
          : ['no answer'];
        check(
          `${name}: each part of settings:first is what the program has, in ${lang ? 'Ukrainian' : 'Russian'}`,
          differ.length === 0 && want.schemes.length > 0,
          `differ: ${differ.join(',')}`,
        );
      }
      const keys = f.all ? Object.keys(f.all).sort().join(',') : '';
      check(
        `${name}: settings:first without parts answers all six parts`,
        keys === 'dict,look,prefs,schemes,tabIcons,version',
        f.failed || keys,
      );
      check(
        `${name}: settings:first with parts answers only those`,
        f.two && Object.keys(f.two).sort().join(',') === 'schemes,version',
        JSON.stringify(f.two && Object.keys(f.two)),
      );
      check(
        `${name}: settings:first gives the preferences main has`,
        f.all && JSON.stringify(f.all.prefs) === JSON.stringify(f.prefs),
        JSON.stringify(f.all && f.all.prefs),
      );
      const csp = (consoleOf.get(w.webContents.getURL()) || []).filter((l) => /Content Security Policy|CSP/i.test(l));
      check(`${name}: no CSP violation in its console`, csp.length === 0, csp.join(' | ').slice(0, 300));
    }
    // A foreign page with the program's preload (a data: address): the four channels of 05 refuse it, write nothing,
    // and tell no window (D-036). The project page counts the prefs:changed it hears.
    await project.webContents.executeJavaScript(
      'window.__prefsSeen = 0; window.kermach.prefs.onChanged(() => { window.__prefsSeen++; }); 0',
    );
    const before = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8');
    const foreign = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'dist', 'main', 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        partition: 'pages-next-foreign',
      },
    });
    await foreign.loadURL('data:text/html,<p>foreign</p>');
    const refused = await foreign.webContents
      .executeJavaScript(
        `Promise.all([
          window.kermach.settings.first(),
          window.kermach.prefs.get(),
          window.kermach.prefs.set({ rightWidth: 999 }),
          window.kermach.prefs.import({ rightWidth: '999' }),
        ])`,
      )
      .catch((e) => [{ failed: String(e) }]);
    // The foreign window stays open and listens: a window not on a new page gets no prefs:changed (D-036), not even
    // after the project page's own write below.
    await foreign.webContents.executeJavaScript(
      'window.__prefsSeen = 0; window.kermach.prefs.onChanged(() => { window.__prefsSeen++; }); 0',
    );
    await sleep(300);
    const after = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8');
    const seen = await project.webContents.executeJavaScript('window.__prefsSeen');
    const REFUSAL = JSON.stringify({ error: 'вызов не из окна программы' });
    check(
      'a foreign page: settings:first and prefs:* answer the refusal, window-prefs.json unchanged, no prefs:changed',
      refused.length === 4 && refused.every((r) => JSON.stringify(r) === REFUSAL) && before === after && seen === 0,
      JSON.stringify({ refused, same: before === after, seen }).slice(0, 300),
    );
    // And the project page itself may write: the file changes and the event comes back to it too.
    const wrote = await project.webContents.executeJavaScript('window.kermach.prefs.set({ rightWidth: 420 })');
    await sleep(300);
    const disk = JSON.parse(fs.readFileSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'), 'utf8'));
    const seen2 = await project.webContents.executeJavaScript('window.__prefsSeen');
    check(
      'the project page: prefs:set writes window-prefs.json and prefs:changed comes back',
      wrote.rightWidth === 420 && disk.rightWidth === 420 && disk.v === 1 && seen2 === 1,
      JSON.stringify({ wrote, disk, seen2 }).slice(0, 300),
    );
    // A patch that changes nothing (the owners, report item 2 (a)): the current values, no write, no prefs:changed. The
    // file is taken away first, so a write would bring it back.
    fs.rmSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'));
    const noop = await project.webContents.executeJavaScript(
      'Promise.all([window.kermach.prefs.set({}), window.kermach.prefs.set({ rightWidth: 420 }), window.kermach.prefs.set({ rightWidth: "x" })])',
    );
    await sleep(300);
    const seen3 = await project.webContents.executeJavaScript('window.__prefsSeen');
    const rewritten = fs.existsSync(path.join(process.env.KERMACH_DATA, 'window-prefs.json'));
    check(
      'the project page: a prefs:set that changes nothing answers the current values, writes nothing, sends no prefs:changed',
      noop.every((p) => p && p.rightWidth === 420) && !rewritten && seen3 === 1,
      JSON.stringify({ noop, rewritten, seen3 }).slice(0, 300),
    );
    const seenForeign = await foreign.webContents.executeJavaScript('window.__prefsSeen');
    foreign.destroy();
    check(
      'a window not on a new page: no prefs:changed after the project page wrote',
      seenForeign === 0,
      JSON.stringify({ seenForeign }),
    );
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    await sleep(500);
    const log = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'logs', 'main.log'), 'utf8');
    const bad = log.split(/\r?\n/).filter((l) => /схема: не отдан|отклонён.*renderer\/dist/.test(l));
    check('main.log: no «схема: не отдан», no refusal of a new page', bad.length === 0, bad.join(' | ').slice(0, 300));
    // Two new pages on a clean data folder: one import, by the project page (docs/renderer-design.md §3.3, D-036). Here
    // the project window opens first, so this count cannot tell the pages apart; test/unit/renderer-entries.test.mts does.
    const imported = log.split(/\r?\n/).filter((l) => /настройки окна: перенесены из localStorage/.test(l));
    check('main.log: the preferences imported once, by the project page', imported.length === 1, imported.join(' | '));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
};

app.whenReady().then(nextRun);

process.argv.push('--project', String(process.env.SMOKE_PROJECT));
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
