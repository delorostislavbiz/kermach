// The part that the live checks of the browser share (Migration 05 S8): one start of the app on its own data dir and pipe,
// with the project window of the page that SMOKE_PHASE names (`...-old`: renderer/index.html, `...-new`: the new one), so
// the same checks show first how the legacy page behaves and then ask it of the new one. No window is ever shown, the
// browser of Windows is replaced before the app starts, and no name but 127.0.0.1 resolves.
// The window, its page and the daemon are those of live-next.cjs.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = String(process.env.SMOKE_OUT);
const DATA = String(process.env.SMOKE_DATA);
const PROJECT = String(process.env.SMOKE_PROJECT);
const PHASE = String(process.env.SMOKE_PHASE);
const OLD = PHASE.endsWith('-old');
const lines = [];
let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) ok = false;
};
/** Ends the programs of the tabs of this run; set when there are any. */
let endTabs = async () => {};
const done = async () => {
  await endTabs().catch((e) => check('the programs of the tabs are ended', false, String(e)));
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  void done();
});

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
// The shared guard of every entry point (docs/answers-03-r30.md §2), before anything of daemon/ is required.
const guard = require('../guard.cjs');
const { taken, stillRunning } = require('./tab-ends.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: DATA }, 'browser-next');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];
// The look with a strip of tabs on the screen (Kermach and Termius hide it). Russian is set before the start: the checks
// read the words of the page, and a system of CI is an English one.
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ ui: 'studio', lang: 'ru' }));

const { app, BrowserWindow, ipcMain, shell, webContents } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
/** What the program asked the browser of Windows to open. */
const opened = [];
shell.openExternal = async (url) => void opened.push(String(url));
/** The files the program asked the system to open with its own program; none is started. */
const programs = [];
shell.openPath = async (file) => (programs.push(String(file)), '');
/** The questions of the program; each is answered with its first button, and no dialog is drawn. */
const asked = [];
electron.dialog.showMessageBox = async (...args) => {
  asked.push(String(args[args.length - 1].detail || ''));
  return { response: 0, checkboxChecked: false };
};
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('no-proxy-server');
const errors = [];
electron.dialog.showErrorBox = (_t, m) => {
  errors.push(String(m));
};
const PAGE = `kermach-app://app/renderer/${OLD ? 'index.html' : 'dist/project.html'}`;
/** The errors and warnings in the console of the page. */
const said = [];
/**
 * A script that fails in a page or in the page of a site says only "Script failed to execute". The failed scripts and the
 * errors of the consoles are kept aside and printed only when the phase ends with an error (#372). The call stays as it
 * was, for the phase and for the program, which the phase runs: the same promise, the same error.
 */
const failed = [];
const consoleErrors = [];
const namedScripts = (wc) => {
  wc.on('console-message', (ev) => {
    if (String(ev.level) === 'error')
      consoleErrors.push({ at: Date.now(), url: wc.getURL(), message: String(ev.message).slice(0, 300) });
  });
  const run = wc.executeJavaScript.bind(wc);
  wc.executeJavaScript = (code, ...more) => {
    const url = wc.getURL();
    const asked = run(code, ...more);
    void asked.catch((e) => failed.push({ at: Date.now(), url, code: String(code).slice(0, 200), message: e.message }));
    return asked;
  };
};
/** The last five failed scripts and console errors. Some are the program's own and expected: the cause is among the last. */
const failures = async () => {
  // The console message comes apart from the answer of the script, sometimes after it.
  const last = failed.at(-1)?.at;
  if (last) await until(() => (consoleErrors.at(-1)?.at || 0) >= last, 10);
  const row = (x) => JSON.stringify({ ...x, at: new Date(x.at).toISOString() });
  return [
    ...failed.slice(-5).map((x) => `info failed script ${row(x)}`),
    ...consoleErrors.slice(-5).map((x) => `info console error ${row(x)}`),
  ];
};
app.on('web-contents-created', (_e, wc) => {
  namedScripts(wc);
  wc.on('console-message', (ev) => {
    if (wc.getURL().split(/[?#]/)[0] === PAGE && ['error', 'warning'].includes(String(ev.level)))
      said.push(`${ev.level}: ${ev.message}`);
  });
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks until the answer is true, 8 s at most; the last answer. */
const until = async (ask, tries = 80) => {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await Promise.resolve()
      .then(ask)
      .catch(() => undefined);
    if (last) return last;
    await sleep(100);
  }
  return last;
};
/** What `read` gives once it is as wanted, or what it still is after the same time, for the words of a red check. */
const settled = async (read, wanted) => {
  let got = await read();
  await until(async () => wanted((got = await read())));
  return got;
};
const mainLog = () => fs.readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8').split(/\r?\n/);
/** The site tabs as main keeps them for the next start. */
const siteTabs = () => {
  try {
    const dir = path.join(DATA, 'tabs');
    const file = fs.readdirSync(dir).find((n) => n.endsWith('.browser.json'));
    return JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).tabs;
  } catch {
    return [];
  }
};

/** The window, its page and what a hand does in it; `not` is a window that is not meant (the one of another project). */
const openWindow = async (not) => {
  const w = await until(async () => {
    const x = BrowserWindow.getAllWindows().find(
      (one) =>
        one !== not &&
        !one.isDestroyed() &&
        one.webContents.getURL().split(/[?#]/)[0] === PAGE &&
        !one.webContents.isLoading(),
    );
    // The browser puts its item in "+" once main gave it its tabs: the last thing the checks below need.
    return (
      x &&
      (await x.webContents.executeJavaScript(
        `(${OLD} || document.documentElement.hasAttribute('data-ready')) && !!document.getElementById('addBrowser') && !!document.getElementById('addPrompts')`,
      )) &&
      x
    );
  }, 300);
  if (!w) return null;
  const wc = w.webContents;
  // The window is never shown, so the system gives it no focus, and a page without it tells no `focusin`. The page is told it
  // has the focus; what takes it inside the page is as in a window on the screen.
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
  await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  const js = (code) => wc.executeJavaScript(code);
  const press = (selector) =>
    js(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.click(); return !!el; })()`,
    );
  /** The middle of an element in the points of the input events; null when it has no size. */
  const middle = async (selector) => {
    const r = await js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return b.width && b.height ? { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width } : null;
    })()`);
    const zoom = wc.getZoomFactor();
    return r && { x: Math.round(r.x * zoom), y: Math.round(r.y * zoom), w: Math.round(r.w * zoom) };
  };
  const mouse = (type, { x, y }) =>
    wc.sendInputEvent({
      type,
      x,
      y,
      button: 'left',
      clickCount: type === 'mouseMove' ? 0 : 1,
      modifiers: type === 'mouseUp' ? [] : ['leftButtonDown'],
    });
  /** A press with the mouse in the middle of an element; false when there is nothing to press. */
  const hit = async (selector) => {
    const at = await middle(selector);
    if (!at) return false;
    mouse('mouseDown', at);
    mouse('mouseUp', at);
    return true;
  };
  return { w, wc, js, press, middle, hit };
};

/** The daemon of this run, and tabs made through it: `name` is the title, `kind` the kind main knows it by. */
const daemon = async () => {
  const client = require(path.join(ROOT, 'daemon', 'client.js'));
  const c = await until(() => client.connect({ log: () => {} }), 150);
  if (!c) return null;
  guard.guardClient(c, process.env.KERMACH_PIPE);
  const made = [];
  endTabs = async () => {
    for (const t of made) await c.request('kill', { sid: t.sid }).catch(() => {});
    await until(() => !made.some((t) => taken(t.pid)), 100);
    const { alive, others } = await stillRunning(made);
    if (others.length)
      lines.push(`info another program has the number of an ended tab: ${others.map((t) => t.pid).join()}`);
    check('the programs of the tabs have ended', !alive.length, alive.map((t) => t.pid).join());
  };
  /** A tab that the page made: its program must end with the others. `from` is the time before it was asked for. */
  const own = async (sid, from) => {
    const s = (await c.request('list', {})).sessions.find((x) => x.sid === sid);
    made.push({ sid, pid: s.pid, from, to: Date.now() });
  };
  /** The program of a tab keeps all it gets in `<name>.got`; at Enter its title says that it works, as the title of Claude. */
  const got = (name) => {
    try {
      return fs.readFileSync(path.join(PROJECT, `${name}.got`), 'utf8');
    } catch {
      return '';
    }
  };
  const tab = async (name, kind, more = {}) => {
    const program = `process.stdin.setRawMode(true);process.stdin.on('data',(d)=>require('fs').appendFileSync(${JSON.stringify(`${name}.got`)},d));process.stdin.on('data',(d)=>{if(String(d).includes('\\r'))process.stdout.write('\\x1b]0;\\u25d0 agent\\x07')});console.log('ready')`;
    const from = Date.now();
    const r = await c.request('create', {
      kind,
      meta: { kind },
      file: String(process.env.SMOKE_NODE),
      args: ['-e', program],
      cwd: PROJECT,
      project: PROJECT,
      cols: 100,
      rows: 30,
      title: name,
      ...more,
    });
    made.push({ sid: r.session.sid, pid: r.session.pid, from, to: Date.now() });
    await until(async () => String((await c.request('read', { sid: r.session.sid })).text).includes('ready'));
    return r.session.sid;
  };
  return { c, tab, own, got };
};

/** The checks of one start; the app and its end as in live-next.cjs. @param {(p: any, d: any) => Promise<void>} steps */
const run = (steps) => {
  app.whenReady().then(async () => {
    const from = Date.now();
    try {
      const p = await openWindow();
      check('the project window is open, with the items of Browser and Prompts in "+"', !!p);
      const d = p && (await daemon());
      check('the daemon answers on the pipe of this run', !!d);
      if (d) await steps(p, d);
      check('no error or warning in the console of the page', said.length === 0, said.join(' | ').slice(0, 400));
      check(
        'no window is visible',
        BrowserWindow.getAllWindows().every((x) => !x.isVisible()),
      );
      check('nothing went to the browser of Windows', opened.length === 0, opened.join(' | ').slice(0, 300));
      check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    } catch (e) {
      lines.push(`error: ${(e && e.stack) || e}`);
      lines.push(...(await failures()));
      ok = false;
    }
    lines.push(`info the checks took ${Math.round((Date.now() - from) / 1000)} s`);
    await done();
  });
  process.argv.push(`--pages=${OLD ? 'projects:next,project:legacy' : 'next'}`, '--project', PROJECT);
  // The tree's own entry: dist/main/main.js, the build of main/ (test/app-entry.cjs).
  require(require('../app-entry.cjs').appEntry(ROOT).entry);
};

module.exports = {
  app,
  webContents,
  DATA,
  PROJECT,
  OLD,
  check,
  info: (line) => lines.push(`info ${line}`),
  sleep,
  until,
  settled,
  siteTabs,
  asked,
  opened,
  programs,
  openWindow,
  run,
  BrowserWindow,
  ipcMain,
  mainLog,
  DATA,
  PROJECT,
};
