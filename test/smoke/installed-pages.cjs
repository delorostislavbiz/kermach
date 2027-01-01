// The pages in an INSTALLED app (Migration 05 S4, docs/plan-migration-05.md §5 S4/S5): the install smoke starts the
// installed Kermach.exe and checks that both windows load their page of renderer/dist/ from the scheme. test/smoke/pages-next.cjs does it for the tree's main
// inside the tree's Electron; here the program is the exe that was installed, so the exe is not ours to patch.
//
// How it looks inside without product code: the exe is started with `--inspect-brk=127.0.0.1:<port>` (the Electron
// fuse of the command-line inspector is on by default; build/stage.mts changes no fuse). It stops at the first line of
// main. Over the DevTools protocol this script runs a preamble there (no window is ever shown, no error dialog, every
// console line of every page is kept by its address), lets main go, and then asks the pages what they say about
// themselves, with the same questions as pages-next.cjs: the address, the production CSP of the <meta>, no CSP violation
// in the console, ../theme.css applied, the root mounted, `data-ready` set, a call of the bridge answered (the sender
// check of D-033). Then the terminal: a shell opened from the page, a typed line, the output. And for the run: main.log
// has no «схема: не отдан» and no refusal of a new page.
//
// Usage: node test/smoke/installed-pages.cjs --exe <Kermach.exe> --data <dir> --pipe <name> --project <dir>
//        [--root <folder of the install: every process of it is stopped at the end>] [--timeout <ms>]
// Exit code 0: every check passed. Needs Node 22+ (the global WebSocket). The data folder and the pipe go through the
// shared guard (test/guard.cjs): they must be the test's own.
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const guard = require('../guard.cjs');
const { CSP } = require('../../build/renderer-check.cjs');
const newTabMenu = require('./new-tab.cjs');

const arg = (k, d = '') => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const EXE = path.resolve(arg('--exe'));
const DATA = path.resolve(arg('--data'));
const PIPE = arg('--pipe');
const PROJECT = path.resolve(arg('--project'));
const ROOT = arg('--root') ? path.resolve(arg('--root')) : '';
const TIMEOUT = Number(arg('--timeout', '120000'));
guard.assertIsolated({ pipe: PIPE, data: DATA }, 'installed-pages');
// No tab starts in a folder the person has not answered for (D-106). The folder is made first: the answer is kept under its real
// path, and the temporary folder of GitHub has a short name (RUNNER~1) until then.
fs.mkdirSync(PROJECT, { recursive: true });
require('../trusted.cjs').trustFolders(DATA, PROJECT);

const PAGE = {
  project: 'kermach-app://app/renderer/dist/project.html',
  projects: 'kermach-app://app/renderer/dist/projects.html',
};
let failed = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = /** @type {import('net').AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });

/** What runs in main before its first line: the same guards as pages-next.cjs and test/smoke/start-hidden.cjs. */
const PREAMBLE = `(() => {
  const electron = require('electron');
  const kp = (globalThis.__kp = { errors: [], consoleOf: new Map() });
  electron.dialog.showErrorBox = (_t, m) => { kp.errors.push(String(m)); };
  for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize'])
    electron.BrowserWindow.prototype[k] = function () {};
  electron.app.on('web-contents-created', (_e, wc) => {
    wc.on('console-message', (ev) => {
      const url = wc.getURL();
      kp.consoleOf.set(url, [...(kp.consoleOf.get(url) || []), String(ev.message)]);
    });
  });
  kp.wins = () => electron.BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
  kp.urls = () => kp.wins().map((w) => w.webContents.getURL());
  kp.loadedAt = (url) =>
    kp.wins().find((w) => w.webContents.getURL().split(/[?#]/)[0] === url && !w.webContents.isLoading());
  kp.run = (url, js) => {
    const w = kp.loadedAt(url);
    return w ? w.webContents.executeJavaScript(js) : Promise.resolve({ noWindow: url });
  };
  kp.type = (url, text) => {
    const w = kp.loadedAt(url);
    return w ? w.webContents.insertText(text) : undefined;
  };
  kp.consoleAt = (url) => kp.consoleOf.get(url) || [];
  kp.anyVisible = () => kp.wins().some((w) => w.isVisible());
})()`;

/** What a page says about itself (as pages-next.cjs). */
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

/**
 * The terminal of the page: which of its renderers draws, and the row of the cursor. xterm moves its text field to the
 * cursor when it has read the output, so the row says that the output of the shell came to the page (0: none yet).
 */
const TERMINAL = `(() => {
  const el = document.querySelector('.xterm');
  const field = el && el.querySelector('.xterm-helper-textarea');
  if (!field) return null;
  const box = el.querySelector('.xterm-screen').getBoundingClientRect();
  return {
    draws: el.querySelector('.xterm-rows') ? 'dom' : el.querySelector('canvas') ? 'webgl' : '',
    wide: box.width > 100 && box.height > 50,
    left: parseFloat(field.style.left) || 0,
    top: parseFloat(field.style.top) || 0,
  };
})()`;
const FOCUS = `document.querySelector('.xterm .xterm-helper-textarea').focus()`;
const ENTER = `document.querySelector('.xterm .xterm-helper-textarea').dispatchEvent(
  new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))`;

/** A minimal DevTools protocol client over the global WebSocket. */
const connect = (url) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const waiting = new Map();
    const listeners = [];
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id && waiting.has(msg.id)) {
        const { ok, bad } = waiting.get(msg.id);
        waiting.delete(msg.id);
        if (msg.error) bad(new Error(msg.error.message));
        else ok(msg.result);
      } else if (msg.method) for (const l of listeners) l(msg);
    });
    ws.addEventListener('error', () => reject(new Error('the inspector socket failed')));
    ws.addEventListener('open', () =>
      resolve({
        send: (method, params = {}) =>
          new Promise((ok, bad) => {
            const n = ++id;
            waiting.set(n, { ok, bad });
            ws.send(JSON.stringify({ id: n, method, params }));
          }),
        on: (l) => listeners.push(l),
        close: () => ws.close(),
      }),
    );
  });

const killTree = (pid) =>
  spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
/** The processes whose exe lies inside the install folder (the detached daemon is not a child of the app). */
const under = (root) => {
  try {
    return execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith('${root.toLowerCase().replace(/'/g, "''")}') } | ForEach-Object { $_.ProcessId }`,
      ],
      { encoding: 'utf8', windowsHide: true },
    )
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
};

(async () => {
  const port = await freePort();
  fs.mkdirSync(DATA, { recursive: true });
  const env = { ...guard.scrub(process.env), KERMACH_DATA: DATA, KERMACH_PIPE: PIPE };
  for (const k of ['KERMACH_CHANNEL', 'ELECTRON_RUN_AS_NODE', 'KERMACH_SOUND', 'KERMACH_AUTOSTART']) delete env[k];
  Object.assign(env, { KERMACH_CODEX_LIMITS: '0', KERMACH_AGENT_LIMITS: '0' });
  const child = spawn(EXE, [`--inspect-brk=127.0.0.1:${port}`, '--project', PROJECT], {
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  let exited = null;
  child.on('exit', (code) => (exited = code));
  const timer = setTimeout(() => {
    console.log(`FAIL the whole probe took longer than ${TIMEOUT} ms`);
    killTree(child.pid);
    if (ROOT) for (const p of under(ROOT)) killTree(Number(p));
    process.exit(1);
  }, TIMEOUT);
  try {
    // The inspector of main: the address appears a moment after the start.
    let target = '';
    for (let i = 0; i < 120 && !target && exited === null; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = (list[0] && list[0].webSocketDebuggerUrl) || '';
      } catch {
        // not yet
      }
      if (!target) await sleep(250);
    }
    check(
      'the installed exe opens the inspector of main (--inspect-brk)',
      !!target,
      exited === null ? '' : `exit ${exited}`,
    );
    if (!target) return;
    const cdp = await connect(target);
    const paused = new Promise((r) => cdp.on((m) => m.method === 'Debugger.paused' && r(m.params)));
    await cdp.send('Runtime.enable');
    await cdp.send('Debugger.enable');
    await cdp.send('Runtime.runIfWaitingForDebugger');
    const stop = await Promise.race([paused, sleep(30000).then(() => null)]);
    check('main stops at its first line', !!stop);
    if (!stop) return;
    const pre = await cdp.send('Debugger.evaluateOnCallFrame', {
      callFrameId: stop.callFrames[0].callFrameId,
      expression: PREAMBLE,
      returnByValue: true,
    });
    check(
      'the preamble ran in main',
      !pre.exceptionDetails,
      pre.exceptionDetails ? JSON.stringify(pre.exceptionDetails).slice(0, 300) : '',
    );
    if (pre.exceptionDetails) return;
    await cdp.send('Debugger.resume');
    const inMain = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
      return r.result.value;
    };
    const urls = async () => (await inMain('__kp.urls().join(", ")').catch(() => '')) || '';
    const loaded = async (url) => await inMain(`!!__kp.loadedAt(${JSON.stringify(url)})`).catch(() => false);

    let projectUp = false;
    for (let i = 0; i < 120 && !projectUp; i++) {
      projectUp = await loaded(PAGE.project);
      if (!projectUp) await sleep(500);
    }
    check('the project window loads dist/project.html from the scheme', projectUp, await urls());
    if (!projectUp) return;
    // The Projects window, opened from the project page as its header button does.
    await inMain(`__kp.run(${JSON.stringify(PAGE.project)}, 'window.kermach.projects.window()').catch(() => {})`).catch(
      () => {},
    );
    let projectsUp = false;
    for (let i = 0; i < 80 && !projectsUp; i++) {
      projectsUp = await loaded(PAGE.projects);
      if (!projectsUp) await sleep(500);
    }
    check('the projects window loads dist/projects.html from the scheme', projectsUp, await urls());

    for (const [name, url, up] of [
      ['project.html', PAGE.project, projectUp],
      ['projects.html', PAGE.projects, projectsUp],
    ]) {
      if (!up) continue;
      let s = null;
      for (let i = 0; i < 20 && !(s && s.ready); i++) {
        s = await inMain(`__kp.run(${JSON.stringify(url)}, ${JSON.stringify(PAGE_STATE)})`).catch((e) => ({
          failed: String(e),
        }));
        if (!(s && s.ready)) await sleep(250);
      }
      s = s || {};
      check(
        `${name}: mounted, data-ready set, the body visible`,
        !!s.ready && s.root === 1 && s.visible === 'visible',
        JSON.stringify(s),
      );
      check(
        `${name}: its production CSP, once`,
        JSON.stringify(s.csp) === JSON.stringify([CSP[name]]),
        JSON.stringify(s.csp),
      );
      check(`${name}: ../theme.css applied`, !!s.theme && s.bg !== '', `--bg ${s.bg}`);
      check(`${name}: the bridge answers (the sender check, D-033)`, !!s.answered, String(s.error || ''));
      const lines = await inMain(`__kp.consoleAt(${JSON.stringify(url)})`).catch(() => []);
      const csp = lines.filter((l) => /Content Security Policy|CSP/i.test(l));
      check(`${name}: no CSP violation in its console`, csp.length === 0, csp.join(' | ').slice(0, 300));
    }
    // The terminal of the installed app. xterm and its WebGL are inside the built page, their packages are not shipped
    // (docs/answers-05-s10.md §2.5): a shell is opened from the page, a line is typed into the page's terminal, the shell
    // runs it, and what the shell prints comes back to the terminal.
    {
      const onPage = (js) => inMain(`__kp.run(${JSON.stringify(PAGE.project)}, ${JSON.stringify(js)})`);
      const until = async (ask, ms = 30000) => {
        const end = Date.now() + ms;
        for (;;) {
          const got = await Promise.resolve()
            .then(ask)
            .catch(() => null);
          if (got || Date.now() > end) return got;
          await sleep(200);
        }
      };
      const typed = path.join(PROJECT, 'typed-in-the-terminal.txt');
      await onPage(newTabMenu.choose('addShell'));
      const prompt = await until(async () => {
        const t = await onPage(TERMINAL);
        return t && t.left > 0 ? t : null;
      });
      check(
        'the terminal: a shell opened from the page prints its prompt there',
        !!prompt && !!prompt.draws && prompt.wide,
        JSON.stringify(prompt || (await onPage(TERMINAL).catch(String))),
      );
      if (prompt) {
        await onPage(`${FOCUS}; true`);
        await inMain(`__kp.type(${JSON.stringify(PAGE.project)}, 'echo typed > typed-in-the-terminal.txt')`);
        await onPage(`${ENTER}; true`);
        check('the terminal: a line typed into it runs in the shell', !!(await until(() => fs.existsSync(typed))));
        const next = await until(async () => {
          const t = await onPage(TERMINAL);
          return t && t.top > prompt.top ? t : null;
        });
        check('the terminal: the output that follows comes to the page', !!next, JSON.stringify(next));
      }
    }
    check('no window is visible', !(await inMain('__kp.anyVisible()').catch(() => true)));
    const errors = await inMain('__kp.errors').catch(() => ['unreadable']);
    check('no error dialogs', errors.length === 0, errors.join(' | ').slice(0, 300));
    await sleep(500);
    let log = '';
    try {
      log = fs.readFileSync(path.join(DATA, 'logs', 'main.log'), 'utf8');
    } catch {
      // the check below says that the log is missing
    }
    check('main.log exists', log !== '');
    const bad = log.split(/\r?\n/).filter((l) => /схема: не отдан|отклонён.*renderer\/dist/.test(l));
    check('main.log: no «схема: не отдан», no refusal of a new page', bad.length === 0, bad.join(' | ').slice(0, 300));
  } catch (e) {
    check('the probe itself', false, String((e && e.stack) || e).slice(0, 400));
  } finally {
    clearTimeout(timer);
    killTree(child.pid);
    // The daemon the app started is detached from its tree: stop what is left of this install.
    if (ROOT) for (const p of under(ROOT)) killTree(Number(p));
    console.log(`RESULT: ${failed ? 'FAILED' : 'ok'}`);
    process.exit(failed ? 1 : 0);
  }
})();
