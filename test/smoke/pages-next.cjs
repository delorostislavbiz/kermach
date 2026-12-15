// The new pages in the app (Migration 05 S4, docs/renderer-design.md §4, §8): started with `--pages=next`, both windows
// load their page of renderer/dist/ from the scheme. Runs the tree's main (dist/main/main.js) inside Electron with its
// own data dir and daemon pipe; no window is ever shown.
// Usage: electron test/smoke/pages-next.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT)
// Checked for each window: the address, the production CSP of its <meta>, no CSP violation in its console, the legacy
// CSS (../theme.css) applied, the root mounted and `data-ready` set, and a call of the bridge answered (the sender check
// of D-033). And for the run: main.log has no «схема: не отдан» and no refusal of a new page.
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
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

app.whenReady().then(async () => {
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
      const csp = (consoleOf.get(w.webContents.getURL()) || []).filter((l) => /Content Security Policy|CSP/i.test(l));
      check(`${name}: no CSP violation in its console`, csp.length === 0, csp.join(' | ').slice(0, 300));
    }
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    await sleep(500);
    const log = fs.readFileSync(path.join(process.env.KERMACH_DATA, 'logs', 'main.log'), 'utf8');
    const bad = log.split(/\r?\n/).filter((l) => /схема: не отдан|отклонён.*renderer\/dist/.test(l));
    check('main.log: no «схема: не отдан», no refusal of a new page', bad.length === 0, bad.join(' | ').slice(0, 300));
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done(ok);
});

process.argv.push('--pages=next', '--project', String(process.env.SMOKE_PROJECT));
// The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
require(require('../app-entry.cjs').appEntry(ROOT).entry);
