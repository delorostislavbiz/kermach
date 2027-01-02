// Runner for the checks of the pages in the app: test/smoke/pages-next.cjs (Migration 05 S4), one start on an isolated data
// dir. Then pages-look.cjs on a second data dir: the look and the language at the first visible frame (S5). Then
// dialogs-next.cjs: the menu and the dialogs on a page of their own, built here, without the app (S5), and settings-next.cjs:
// the window "Settings" on such a page. Then pages-list.cjs twice: the projects window, and its sections, groups and drags;
// and pages-menu.cjs: the menu of a project and "+ Project". Then term-next.cjs: the terminals of the project page, with a
// live daemon (S6), project-next.cjs: its frame (S7), and the other checks of the project window, each on a data dir of its own.
// The phases settings, list, side, menu, project and own are held to records of what the pages of 1.3.0 said. At the end
// upgrade-1.2.cjs: the preferences of a profile of 1.2.0 (S10). Then cleanup by PID, as test/smoke/run.cjs does.
// Usage: node test/smoke/run-pages.cjs     (SMOKE_ONLY=list,menu: the phases of pages-phases.cjs whose name begins so, for a leg of
// CI, test/smoke/legs.cjs, or by hand; SMOKE_SHOTS)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();
const { PHASES: LISTED, pick } = require('./pages-phases.cjs');
const { frozenStart } = require('./stuck.cjs');

const ROOT = path.join(__dirname, '..', '..');
const electron = String(require('electron'));
// The app runs from its build (dist/main/), the pages from theirs (renderer/dist/): a missing or old build fails here
// with one line, before Electron starts.
try {
  require('../app-entry.cjs').appEntry(ROOT);
} catch (e) {
  console.error(`PAGES: FAILED — ${e.message}`);
  process.exit(1);
}
const { names: asked, unknown } = pick(process.env.SMOKE_ONLY || '');
if (unknown.length) {
  console.error(`PAGES: FAILED — no phase begins with ${unknown.join(', ')}`);
  process.exit(1);
}
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-'));
const project = path.join(base, 'project');
fs.mkdirSync(project);
// The shared guard of every entry point (docs/answers-03-r30.md §2): the pipe is made there, the folder is checked.
const guard = require('../guard.cjs');
// No tab starts in a folder the person has not answered for (D-106): each data folder has the answer about its project.
const { trustFolders } = require('../trusted.cjs');
/**
 * An isolated data dir and pipe for each phase; `upgrade` is for the two of upgrade-1.2.cjs, and `look` lends its environment to
 * the phases that start no app (`dialogs`, `settings`).
 */
const PHASES = [
  'next',
  'look',
  'list',
  'side',
  'menu',
  'term',
  'project',
  'live-site',
  'live-refused',
  'own',
  'browser',
  'agent',
  'views',
  'restart',
  'step-kermach',
  'step-none',
  'empty',
  'hide',
  'rename',
  'ends',
  'more',
  'error',
  'order',
  'marks',
  'parts',
  'upgrade',
  'windows',
  'plugin-pages',
  'trust',
  'eight',
];
const runs = PHASES.map((name, i) => {
  // Short names, `r<number>/1`: on macOS the socket of the browser commands in the data folder has to fit (test/own-temp.cjs).
  const home = path.join(base, `r${i}`);
  fs.mkdirSync(home);
  // The pictures and downloads of browser-views.cjs and the screenshots of the command in browser-agent.cjs go to the
  // temporary folder, and the program removes old pictures there: each of their phases has one of its own, with the data
  // folder in it (test/guard.cjs asks for that).
  const temp =
    /^(views|agent|restart|eight|step|empty|hide|rename|ends|more|error|order|parts|windows|plugin-pages|trust)/.test(
      name,
    )
      ? home
      : '';
  // plugin-parts.cjs asks for all that the panel of Git shows, and other phases leave files in the common folder: each of
  // its phases has a project of its own, of the same name.
  const own = /^(parts|windows|plugin-pages|trust)/.test(name) ? path.join(base, name, 'project') : '';
  if (own) fs.mkdirSync(own, { recursive: true });
  // The question about trust names a folder in full; the temporary folder of GitHub has a short name (RUNNER~1).
  const shown = name === 'trust' ? fs.realpathSync.native(own) : own;
  const data = path.join(home, '1');
  fs.mkdirSync(data);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'smoke');
  const env = {
    ...guard.scrub(process.env),
    SMOKE_DATA: data,
    SMOKE_PIPE: pipe,
    SMOKE_PROJECT: shown || project,
    SMOKE_NODE: process.execPath,
  };
  // `trust` is about a folder that nobody has answered for.
  if (name !== 'trust') trustFolders(data, env.SMOKE_PROJECT);
  env.SMOKE_WORK = path.join(base, 'work-ba');
  if (name === 'menu') fs.mkdirSync(env.SMOKE_WORK);
  if (temp) env.TEMP = env.TMP = env.SMOKE_TEMP = temp;
  delete env.ELECTRON_RUN_AS_NODE;
  return { name, data, pipe, env };
});

/**
 * The starts a phase may take. Two things are started again. Exit 3 (pages-next.cjs): the phase failed and main.log says
 * the snapshot of t1409 was not taken in 3 s, so the program itself puts the carry-over off to the next start on the same
 * data folder. The same exit of `upgrade` (upgrade-1.2.cjs, docs/answers-05-s10.md §2.10): the page did not see the store
 * (#280), so the program put the import of the preferences off to the next start on the same data folder.
 * A window measured to draw nothing (stuck.cjs, frozenStart; #216, #230): a start on a new data folder. Any
 * other failure is final at once; a snapshot that is never taken and a window that never draws stay a failure.
 */
const STARTS = 3;
const NO_SNAPSHOT = 3;
// By hand only, to see what a slow machine gives: SMOKE_SLOW_SNAPSHOT=first (the first start of each phase), =always, or
// =page (in the first start only the first of its two windows gets no snapshot, SMOKE_SLOW in pages-next.cjs).
const SLOW = process.env.SMOKE_SLOW_SNAPSHOT;

/** The lock of a data folder's localStorage (Chromium's LevelDB): held by the storage process of a running program. */
const lockOf = (run) => path.join(run.data, 'chromium', 'Local Storage', 'leveldb', 'LOCK');
/** Whether the store is held: a read of the locked file is refused (EBUSY). No file yet: free. */
const held = (run) => {
  try {
    fs.readFileSync(lockOf(run));
    return false;
  } catch (e) {
    return e.code !== 'ENOENT';
  }
};
/**
 * The exit code of a start; of one that was cut off (SMOKE_CUT in pages-next.cjs) the code it would have had. A process
 * killed at the limit of its phase, or that did not start, has no code: null, never 0, so it is not taken for a success.
 */
const codeOf = (status, text) => {
  const cut = /^cut (\d)$/m.exec(text);
  return cut ? Number(cut[1]) : status;
};
/** How a start ended, for its title: `exit 1`, `killed after 300 s`, or the signal or the error it ended with. */
const endOf = (r, status, limit) => {
  if (status !== null) return `exit ${status}`;
  if (r.error?.code === 'ETIMEDOUT') return `killed after ${limit / 1000} s`;
  return r.signal ? `ended by ${r.signal}` : `not started: ${r.error?.code || 'no reason given'}`;
};
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/**
 * Before a start on a data folder: the storage process of the start before it must have ended. It may outlive the
 * program by a moment, and a window that opens meanwhile gets an empty localStorage. Still held after the wait: the
 * start goes on and its checks say what they see.
 */
const waitStore = (run) => {
  const from = Date.now();
  while (held(run) && Date.now() - from < STORE_WAIT) pause(100);
  if (Date.now() - from > 100) console.log(`waited ${Date.now() - from} ms for the store, held: ${held(run)}\n`);
};
const STORE_WAIT = 30000;
// By hand only, to see what a storage process that ends late gives: SMOKE_HOLD_STORE=<seconds> holds the store of
// upgrade-1.2.cjs from before its second start (`upgrade`). A window that opens meanwhile gets an empty localStorage.
const holdStore = (run) => {
  const s = Number(process.env.SMOKE_HOLD_STORE || 0);
  if (!s) return;
  const file = lockOf(run).replace(/'/g, "''");
  const hold = `$f = [IO.File]::Open('${file}', 'Open', 'ReadWrite', 'None'); Start-Sleep ${s}; $f.Close()`;
  spawn('powershell', ['-NoProfile', '-Command', hold], { stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 100 && !held(run); i++) pause(100);
  console.log(`the store of the run ${run.name} is held for ${s} s: ${held(run)}\n`);
};

const stopDaemon = (run) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
    env: { ...run.env, KERMACH_DATA: run.data, KERMACH_PIPE: run.pipe, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  console.log(`daemon of the run ${run.name}: ${String(r.stdout || '').trim() || `no answer (exit ${r.status})`}`);
};
/**
 * The run of a phase with a new data folder, pipe and daemon; its daemon is stopped with the others at the end. The folder
 * of projects of the phase keeps its path, which is on the screen, and begins empty. Only for phases that read nothing
 * from their data folder.
 */
const fresh = (run, phase, n) => {
  const data = path.join(path.dirname(run.data), String(n));
  fs.mkdirSync(data);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'smoke');
  if (phase === 'menu') {
    // The daemon of the start before may stand in a folder of a project.
    stopDaemon(run);
    try {
      fs.rmSync(run.env.SMOKE_WORK, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      fs.mkdirSync(run.env.SMOKE_WORK);
    } catch (e) {
      // Not a throw: the cleanup at the end stops the daemons of the phases before. The checks say what they see.
      console.log(`the folder of projects was not emptied: ${e.message}\n`);
    }
  }
  trustFolders(data, run.env.SMOKE_PROJECT);
  const next = { name: `${phase}, start ${n}`, data, pipe, env: { ...run.env, SMOKE_DATA: data, SMOKE_PIPE: pipe } };
  runs.push(next);
  return next;
};

let failed = false;
const started = new Set();
const SCRIPT = {
  look: 'pages-look.cjs',
  restart: 'parts-next.cjs',
  eight: 'parts-next.cjs',
  'step-kermach': 'parts-next.cjs',
  'step-none': 'parts-next.cjs',
  empty: 'parts-next.cjs',
  hide: 'parts-next.cjs',
  rename: 'parts-next.cjs',
  ends: 'parts-next.cjs',
  more: 'parts-next.cjs',
  error: 'parts-next.cjs',
  order: 'parts-next.cjs',
  parts: 'plugin-parts.cjs',
  dialogs: 'dialogs-next.cjs',
  settings: 'settings-next.cjs',
  list: 'pages-list.cjs',
  side: 'pages-list.cjs',
  menu: 'pages-menu.cjs',
  term: 'term-next.cjs',
  project: 'project-next.cjs',
  'live-site': 'live-next.cjs',
  'live-refused': 'live-next.cjs',
  own: 'user-plugin.cjs',
  browser: 'browser-next.cjs',
  agent: 'browser-agent.cjs',
  views: 'browser-views.cjs',
  marks: 'browser-marks.cjs',
  seed: 'upgrade-1.2.cjs',
  upgrade: 'upgrade-1.2.cjs',
  windows: 'windows-open.cjs',
  'plugin-pages': 'plugin-pages.cjs',
  trust: 'trust-next.cjs',
};
/**
 * What is wrong in the error output of a phase: Chromium's report of an event handler that walked its observers again
 * (a download cancelled from its own event). Without the line of the probe the output was not kept at all.
 */
const errorOutput = (fd, file) => {
  fs.closeSync(fd);
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes('views: the error output is kept')) return 'the error output of the program was not kept';
  const line = text.split(/\r?\n/).find((l) => l.includes('check_reentrancy'));
  return line ? `B10: Chromium reports a reentrancy error: ${line.slice(0, 250)}` : '';
};
const start = (run, phase, title, n = 1) => {
  // Not a throw: the cleanup below stops the daemons of the phases before.
  if (!LISTED.some((p) => p.name === phase)) {
    console.log(`the phase ${phase} is not in pages-phases.cjs`);
    failed = true;
    return;
  }
  if (!asked.includes(phase)) return;
  started.add(phase);
  const out = path.join(base, `result-${phase}-${n}.txt`);
  waitStore(run);
  const busy = held(run);
  // The steps of `side` are made one after another, and each waits for the answer of the page; those of `agent` start a
  // process for each command, and `marks` starts agents.
  const limit = /^(side|agent|eight|marks|parts|windows|plugin-pages|trust)/.test(phase) ? 300000 : 120000;
  // The error output of the program is kept for the phases of browser-views.cjs only, to be searched after them (#363).
  const errors = phase.startsWith('views') ? path.join(base, `stderr-${phase}-${n}.txt`) : '';
  const fd = errors ? fs.openSync(errors, 'w') : 0;
  const r = spawnSync(electron, [path.join(__dirname, SCRIPT[phase] || 'pages-next.cjs')], {
    cwd: ROOT,
    env: {
      ...run.env,
      SMOKE_OUT: out,
      SMOKE_PHASE: phase,
      SMOKE_SLOW: SLOW === 'always' || (SLOW === 'first' && n === 1) ? '1' : SLOW === 'page' && n === 1 ? 'page' : '',
    },
    stdio: ['ignore', 'ignore', fd || 'ignore'],
    timeout: limit,
    windowsHide: true,
  });
  let text = '';
  try {
    text = fs.readFileSync(out, 'utf8');
  } catch {}
  const status = codeOf(r.status, text);
  console.log(`--- ${title}${n > 1 ? `, start ${n}` : ''} (${endOf(r, status, limit)})\n${text || 'no result file'}`);
  // Before a repeat of the start: each one closes its file and has its own output searched.
  const wrong = errors ? errorOutput(fd, errors) : '';
  if (wrong) {
    failed = true;
    console.log(`FAIL ${wrong}\n`);
  }
  if (status === NO_SNAPSHOT && n < STARTS) {
    const why =
      phase === 'upgrade'
        ? 'the page did not see the localStorage, the import is put off'
        : 'the localStorage snapshot was not taken in 3 s';
    console.log(`${why}: start ${n + 1} of ${STARTS} on the same data folder\n`);
    return start(run, phase, title, n + 1);
  }
  if (status !== 0 && frozenStart(text) && n < STARTS) {
    console.log(`the window drew nothing: start ${n + 1} of ${STARTS} on a new data folder\n`);
    return start(fresh(run, phase, n + 1), phase, title, n + 1);
  }
  if (status !== 0 || !/RESULT: ok/.test(text) || wrong) {
    failed = true;
    console.log(`info the localStorage of this data folder was held by another process at the start: ${busy}\n`);
  }
};
start(runs[0], 'next', 'the new pages');
// This phase asks nothing of the snapshot of the old localStorage, so it never exits with 3 and is never repeated.
start(runs[1], 'look', 'the look and the language at the first frame');
// The menu and the dialogs, and "Settings": the pages are built into the folder of this run (renderer/next/vite.probe.config.ts). No app is
// started on this data dir, so it has no daemon and is not in `runs`.
const probe = path.join(base, 'probe');
/** Whether SMOKE_ONLY asks for these phases: their pages are not built for nothing. */
const probes = ['dialogs', 'settings'].some((p) => asked.includes(p));
const built =
  probes &&
  spawnSync(
    process.execPath,
    [path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp'), 'build', '-c', 'renderer/next/vite.probe.config.ts'],
    {
      cwd: ROOT,
      env: { ...process.env, KERMACH_PROBE_OUT: probe },
      encoding: 'utf8',
      timeout: 120000,
      windowsHide: true,
    },
  );
if (built && built.status === 0) {
  for (const [phase, title] of [
    ['dialogs', 'the menu and the dialogs'],
    ['settings', 'the window "Settings" against its record'],
  ]) {
    const data = path.join(base, `data-${phase}`);
    fs.mkdirSync(data);
    const env = { ...runs[1].env, SMOKE_DATA: data, SMOKE_PIPE: guard.mintPipe('smoke'), SMOKE_PROBE: probe };
    start({ env, data }, phase, title);
  }
} else if (built) {
  console.log(`the pages of the dialogs were not built (exit ${built.status})\n${built.stdout}${built.stderr}`);
  failed = true;
}
start(runs[2], 'list', 'the projects window against its record');
start(runs[3], 'side', 'its sections, groups and drags against the record');
start(runs[4], 'menu', 'the menu of a project and "+ Project" against the record');
start(runs[5], 'term', 'the terminals of the new project page');
start(runs[6], 'project', 'the frame of the new project page against the record of 1.3.0');
start(runs[7], 'live-site', 'a site tab, an agent beside it and a plugin that throws, on the new project page');
start(runs[8], 'live-refused', 'a first list that main refuses, on the new project page');
start(runs[9], 'own', 'the plugins of a person in the project window, against the record');
start(runs[10], 'browser', 'the browser in the project window');
start(runs[11], 'agent', 'the agent in the browser of the project window');
start(runs[12], 'views', 'the views, pictures and downloads of the browser');
start(runs[13], 'restart', 'the tabs of a layout after the daemon began again');
start(runs[14], 'step-kermach', 'Ctrl+PgUp and Ctrl+PgDn in the look Kermach');
start(runs[15], 'step-none', 'the same keys with no look chosen');
start(runs[16], 'empty', 'an empty part of a layout and a new tab');
start(runs[17], 'hide', 'a tab that goes to the background');
start(runs[18], 'rename', 'F2 on a site tab');
start(runs[19], 'ends', 'an agent that ends in the open tab');
start(runs[20], 'more', 'the menus of the right panel closed without a choice');
start(runs[21], 'error', 'the tooltip of a tab that did not start');
start(runs[22], 'order', 'a tab moved in the strip and the file of the layout');
start(runs[23], 'marks', 'the marks and bookmarks of the browser');
start(runs[24], 'parts', 'the stream scene and the built-in parts of the project window');
start(runs[25], 'seed', 'the data folder that 1.2.0 leaves');
holdStore(runs[25]);
start(runs[25], 'upgrade', 'the first start of this version on it');
start(runs[26], 'windows', 'the windows and screens that no other check opens, and a menu at an edge of the page');
start(runs[27], 'plugin-pages', 'the pages and windows of the plugins and what they ask main for');
start(runs[28], 'trust', 'the question about a folder that is not trusted');
start(runs[29], 'eight', 'eight saved tabs after the daemon began again, three times');

const missed = asked.filter((p) => !started.has(p));
if (missed.length) {
  console.log(`not started: ${missed.join(', ')}`);
  failed = true;
}

// Cleanup, step 1: ask the daemon of each data dir to stop on its own pipe (test/smoke/run.cjs says why).
for (const run of runs) stopDaemon(run);
// Step 2: what is found by the data dir on the command line, killed as a tree by PID. Never by name.
// The query's own powershell has the folder in its command line too: `$PID` leaves it out (#267).
if (process.platform === 'win32') {
  try {
    const q = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${base.replace(/'/g, "''")}*' } | ForEach-Object { $_.ProcessId }`;
    const pids = execFileSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', windowsHide: true })
      .split(/\s+/)
      .filter(Boolean);
    for (const pid of pids) spawnSync('taskkill', ['/T', '/F', '/PID', pid], { stdio: 'ignore', windowsHide: true });
    console.log(`left after the run and killed: ${pids.length}`);
  } catch (e) {
    console.log(`cleanup query failed: ${e.message}`);
  }
}
try {
  fs.rmSync(base, { recursive: true, force: true });
} catch {}
console.log(failed ? 'PAGES: FAILED' : 'PAGES: ok');
process.exit(failed ? 1 : 0);
