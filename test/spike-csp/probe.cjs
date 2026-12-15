// The spike's probe (docs/answers-05-outline.md §6 (2), branch m05/spike-csp-adapter, never merged). Electron main:
// the real app from dist/main/ with its own data folder and pipe, no window ever shown. It writes what the new pages
// found, every address the scheme served, the console of each page, and the sender check on a list of addresses.
// Started only by test/spike-csp/run.cjs. Env: SPIKE_OUT, SPIKE_DATA, SPIKE_PIPE, SPIKE_PROJECT, KERMACH_NEXT_PAGES.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const OUT = process.env.SPIKE_OUT;
const result = { lines: [], served: [], console: [] };
let finished = false;
const done = (ok) => {
  if (finished) return;
  finished = true;
  result.ok = ok;
  try {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
  } catch {
    // the runner says that the result file is missing
  }
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  result.lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SPIKE_DATA;
process.env.KERMACH_PIPE = process.env.SPIKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'spike-csp');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];
const NEXT = process.env.KERMACH_NEXT_PAGES === '1';

const { app, BrowserWindow, protocol } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());

// Every address the scheme answers, with its status (main/app-scheme.ts register).
const handle = protocol.handle.bind(protocol);
protocol.handle = (scheme, handler) =>
  handle(scheme, async (req) => {
    const res = await handler(req);
    result.served.push(`${res.status} ${req.url}`);
    return res;
  });
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', (e, level, message) => {
    const m = e && typeof e === 'object' && 'message' in e ? e : { level, message };
    result.console.push(`${wc.id} ${m.level}: ${String(m.message).slice(0, 400)}`);
  });
  wc.on('render-process-gone', (_ev, d) => result.lines.push(`render-process-gone ${wc.id}: ${d.reason}`));
});

const find = (re) => wins().find((w) => re.test(w.webContents.getURL()) && !w.webContents.isLoading());
async function waitWin(re, ms) {
  for (let t = 0; t < ms; t += 250) {
    const w = find(re);
    if (w) return w;
    await sleep(250);
  }
  return null;
}
async function waitPage(w, ms) {
  for (let t = 0; t < ms; t += 250) {
    const ok = await w.webContents.executeJavaScript('!!(window.__spike && window.__spike.done)').catch(() => false);
    if (ok) return true;
    await sleep(250);
  }
  return false;
}
const js = (w, code) => w.webContents.executeJavaScript(code);
const sids = (w, id) =>
  js(
    w,
    `(() => { const e = document.getElementById(${JSON.stringify(id)}); return e ? { state: e.dataset.state, sids: e.dataset.sids ?? null, text: e.textContent.slice(0, 300) } : null })()`,
  );

void app.whenReady().then(async () => {
  try {
    const projectRe = NEXT
      ? /kermach-app:\/\/app\/renderer\/dist\/project\.html/
      : /kermach-app:\/\/app\/renderer\/index\.html/;
    const pw = await waitWin(projectRe, 30000);
    result.projectUrl = pw ? pw.webContents.getURL() : wins().map((w) => w.webContents.getURL());
    if (!pw) return done(false);
    const client = require(path.join(ROOT, 'daemon', 'client.js'));
    let c = null;
    for (let i = 0; i < 60 && !c; i++) {
      c = await client.connect({ log: () => {} });
      if (c) guard.guardClient(c, process.env.KERMACH_PIPE);
      if (!c) await sleep(500);
    }
    result.daemon = !!c;
    if (!NEXT) {
      // The legacy page with the narrowed sender check: its own calls still get answers.
      await sleep(3000);
      result.legacy = {
        termList: await js(pw, 'window.kermach.term.list({}).then((a) => JSON.stringify(a).slice(0, 200))'),
      };
      await js(pw, 'window.kermach.projects.window()').catch(() => {});
      const lw = await waitWin(/projects\.html/, 15000);
      result.legacy.projectsUrl = lw ? lw.webContents.getURL() : null;
      if (lw)
        result.legacy.projectsList = await js(
          lw,
          'window.kermach.projects.list().then((a) => JSON.stringify(a).slice(0, 120))',
        );
      return done(true);
    }
    result.projectPage = { done: await waitPage(pw, 20000) };
    Object.assign(result.projectPage, await js(pw, 'window.__spike'));
    // The adapter check (§3.3): the list now, then a tab made through the daemon client; term:changed reaches the
    // window, and only the query that declares the key refetches.
    for (let i = 0; i < 40; i++) {
      const k = await sids(pw, 'keyed');
      if (k && k.state !== 'initial') break;
      await sleep(250);
    }
    const before = { keyed: await sids(pw, 'keyed'), unkeyed: await sids(pw, 'unkeyed') };
    const made = await c.request('create', {
      kind: 'shell',
      file: process.env.ComSpec || 'cmd.exe',
      args: [],
      cwd: process.env.SPIKE_PROJECT,
      project: process.env.SPIKE_PROJECT,
      cols: 80,
      rows: 24,
      title: 'spike',
    });
    const sid = made.session && made.session.sid;
    let after = null;
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      after = { keyed: await sids(pw, 'keyed'), unkeyed: await sids(pw, 'unkeyed') };
      if (
        after.keyed &&
        String(after.keyed.sids || '')
          .split(',')
          .includes(sid)
      )
        break;
    }
    result.adapter = { sid, before, after };
    // The new projects page, opened the way the header button opens it.
    await js(pw, 'window.kermach.projects.window()').catch((e) => result.lines.push(`projects.window: ${e}`));
    const lw = await waitWin(/kermach-app:\/\/app\/renderer\/dist\/projects\.html/, 15000);
    result.projectsUrl = lw ? lw.webContents.getURL() : wins().map((w) => w.webContents.getURL());
    if (lw) {
      result.projectsPage = { done: await waitPage(lw, 20000) };
      Object.assign(result.projectsPage, await js(lw, 'window.__spike'));
      result.projectsPage.mounted = await js(lw, 'document.getElementById("mounted")?.textContent ?? null');
    }
    // The sender check (main/sender.ts) on a list of addresses, through main's own module.
    const { mainDir } = require('../app-entry.cjs').appEntry(ROOT);
    const sender = require(path.join(mainDir, 'sender.js'));
    const renderer = path.join(ROOT, 'renderer');
    const fileUrl = (p) => pathToFileURL(path.join(renderer, p)).href;
    const S = 'kermach-app://app/renderer/';
    const cases = [
      [`${S}dist/project.html`, true],
      [`${S}dist/projects.html`, true],
      [`${S}dist/project.html?x=1#y`, true],
      [`${S}index.html`, true],
      [fileUrl('projects.html'), true],
      [fileUrl('index.html'), true],
      [fileUrl('dist/project.html'), false],
      [fileUrl('dist/projects.html'), false],
      [`${S}dist/other.html`, false],
      [`${S}dist/assets/lazy.js`, false],
      [`${S}next/project.html`, false],
      [`${S}plugin-worker.js`, false],
      [`${S}projects-page.js`, false],
      ['kermach-app://app/own/spike-own/plugin.js', false],
      ['kermach-app://evil/renderer/dist/project.html', false],
      ['https://example.com/renderer/dist/project.html', false],
    ];
    const ev = (url, sub) => {
      const frame = { url };
      const main = sub ? { url } : frame;
      return { senderFrame: frame, sender: { mainFrame: main, getType: () => 'window', id: 0 } };
    };
    result.sender = cases.map(([url, want]) => ({ url, want, got: sender.allowed(ev(url, false), 'spike') }));
    result.sender.push({
      url: `${S}dist/project.html (subframe)`,
      want: false,
      got: sender.allowed(ev(`${S}dist/project.html`, true), 'spike'),
    });
    done(true);
  } catch (e) {
    result.lines.push(`failed: ${(e && e.stack) || e}`);
    done(false);
  }
});

process.argv.push('--project', process.env.SPIKE_PROJECT);
require(require('../app-entry.cjs').appEntry(ROOT).entry);
