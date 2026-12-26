// Runner for test/smoke/pages-next.cjs (Migration 05 S4): one start of the app with --pages=next on an isolated data
// dir; then the mixed case of D-036 (docs/answers-05-s4.md §2) on a second isolated data dir, two starts on it:
// --pages=projects:next,project:legacy, then --pages=next. Then pages-look.cjs on a third data dir: the look and the
// language at the first visible frame (S5). Then dialogs-next.cjs: the menu and the dialogs on a page of their own, built
// here, without the app (S5), and settings-next.cjs: the window "Settings" against the legacy one, on two such pages.
// Then pages-list.cjs twice, on a data dir each: the projects window of 1.3.0, and the new one against it (S5); twice more
// for its sections, groups and drags (S5 PR 9); and pages-menu.cjs twice in the same way: the menu of a project and
// "+ Project" (S5 PR 10). Then term-next.cjs: the terminals of the new project page, with a live
// daemon (S6), and project-next.cjs: the frame of the new project page against the record of the legacy one (S7). At the end
// upgrade-1.2.cjs: the preferences of a profile of 1.2.0 (S10). Then cleanup by PID, as test/smoke/run.cjs does.
// Usage: node test/smoke/run-pages.cjs     (SMOKE_ONLY=list,menu: the phases of pages-phases.cjs whose name begins so, for a leg of
// CI, test/smoke/legs.cjs, or by hand; SMOKE_SHOTS)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { PHASES: LISTED, pick } = require('./pages-phases.cjs');
const { emptyStart } = require('./after-start.cjs');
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
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-pages-'));
const project = path.join(base, 'project');
fs.mkdirSync(project);
// The shared guard of every entry point (docs/answers-03-r30.md §2): the pipe is made there, the folder is checked.
const guard = require('../guard.cjs');
/**
 * An isolated data dir and pipe: `next` for the checks of both new pages, `mixed` for the two starts of D-036, `look` for
 * the Light theme and Ukrainian of pages-look.cjs, `list-old` and `list-new` for the two pages of pages-list.cjs, `side-old`
 * and `side-new` for the same two pages and what a person does in the column and with the groups, `menu-old` and `menu-new` for
 * those of pages-menu.cjs, each with a folder of projects of its own (the two names are equally wide), `term` and `project`
 * for the terminals and the frame of the new project page, `live-site` and `live-refused` for the two starts of live-next.cjs, `own-old` and
 * `own-new` for the two pages of user-plugin.cjs, `browser-old` and `browser-new` for the two pages of browser-next.cjs,
 * `agent-old` and `agent-new` for those of browser-agent.cjs, `views-old` and `views-new` for those of browser-views.cjs,
 * `marks-old` and `marks-new` for those of browser-marks.cjs, `upgrade` for the two of upgrade-1.2.cjs; `agent` and `views` each with a temporary folder of its own.
 */
const PHASES = [
  'next',
  'mixed',
  'look',
  'list-old',
  'list-new',
  'side-old',
  'side-new',
  'menu-old',
  'menu-new',
  'term',
  'project',
  'live-site',
  'live-refused',
  'own-old',
  'own-new',
  'browser-old',
  'browser-new',
  'agent-old',
  'agent-new',
  'views-old',
  'views-new',
  'restart-old',
  'restart-new',
  'step-kermach-old',
  'step-kermach-new',
  'step-none-old',
  'step-none-new',
  'empty-old',
  'empty-new',
  'hide-old',
  'hide-new',
  'rename-old',
  'rename-new',
  'ends-old',
  'ends-new',
  'more-old',
  'more-new',
  'error-old',
  'error-new',
  'order-old',
  'order-new',
  'marks-old',
  'marks-new',
  'parts-old',
  'parts-new',
  'upgrade',
];
const runs = PHASES.map((name) => {
  // The pictures and downloads of browser-views.cjs and the screenshots of the command in browser-agent.cjs go to the
  // temporary folder, and the program removes old pictures there: each of their phases has one of its own, with the data
  // folder in it (test/guard.cjs asks for that).
  const temp = /^(views|agent|restart|step|empty|hide|rename|ends|more|error|order|parts)/.test(name)
    ? path.join(base, `temp-${name}`)
    : '';
  if (temp) fs.mkdirSync(temp);
  // plugin-parts.cjs asks for all that the panel of Git shows, and other phases leave files in the common folder: each of
  // its phases has a project of its own, of the same name.
  const own = name.startsWith('parts') ? path.join(base, name, 'project') : '';
  if (own) fs.mkdirSync(own, { recursive: true });
  const data = path.join(temp || base, `data-${name}`);
  fs.mkdirSync(data);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'smoke');
  const env = {
    ...guard.scrub(process.env),
    SMOKE_DATA: data,
    SMOKE_PIPE: pipe,
    SMOKE_PROJECT: own || project,
    SMOKE_NODE: process.execPath,
  };
  env.SMOKE_LEGACY = path.join(base, `legacy-${name.split('-')[0]}.json`);
  env.SMOKE_WORK = path.join(base, name === 'menu-old' ? 'work-ab' : 'work-ba');
  if (name.startsWith('menu')) fs.mkdirSync(env.SMOKE_WORK);
  if (temp) env.TEMP = env.TMP = env.SMOKE_TEMP = temp;
  delete env.ELECTRON_RUN_AS_NODE;
  return { name, data, pipe, env };
});

/**
 * The starts a phase may take. Two things are started again. Exit 3 (pages-next.cjs): the phase failed and main.log says
 * the snapshot of t1409 was not taken in 3 s, so the program itself puts the carry-over off to the next start on the same
 * data folder. A window measured to draw nothing (stuck.cjs, frozenStart; #216, #230): a start on a new data folder. Any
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
// By hand only, to see what a storage process that ends late gives: SMOKE_HOLD_STORE=<seconds> holds the store of the
// mixed case from before its second start (`after`). A window that opens meanwhile gets an empty localStorage.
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
  const data = path.join(path.dirname(run.data), `${path.basename(run.data)}-${n}`);
  fs.mkdirSync(data);
  const pipe = guard.mintPipe('smoke');
  guard.assertIsolated({ pipe, data }, 'smoke');
  if (phase.startsWith('menu')) {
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
  const next = { name: `${phase}, start ${n}`, data, pipe, env: { ...run.env, SMOKE_DATA: data, SMOKE_PIPE: pipe } };
  runs.push(next);
  return next;
};

let failed = false;
const started = new Set();
/** The phase `after` has had its one repeat (#280). */
let emptyRepeated = false;
const SCRIPT = {
  look: 'pages-look.cjs',
  'restart-old': 'parts-next.cjs',
  'restart-new': 'parts-next.cjs',
  'step-kermach-old': 'parts-next.cjs',
  'step-kermach-new': 'parts-next.cjs',
  'step-none-old': 'parts-next.cjs',
  'step-none-new': 'parts-next.cjs',
  'empty-old': 'parts-next.cjs',
  'empty-new': 'parts-next.cjs',
  'hide-old': 'parts-next.cjs',
  'hide-new': 'parts-next.cjs',
  'rename-old': 'parts-next.cjs',
  'rename-new': 'parts-next.cjs',
  'ends-old': 'parts-next.cjs',
  'ends-new': 'parts-next.cjs',
  'more-old': 'parts-next.cjs',
  'more-new': 'parts-next.cjs',
  'error-old': 'parts-next.cjs',
  'error-new': 'parts-next.cjs',
  'order-old': 'parts-next.cjs',
  'order-new': 'parts-next.cjs',
  'parts-old': 'plugin-parts.cjs',
  'parts-new': 'plugin-parts.cjs',
  dialogs: 'dialogs-next.cjs',
  settings: 'settings-next.cjs',
  'list-old': 'pages-list.cjs',
  'list-new': 'pages-list.cjs',
  'side-old': 'pages-list.cjs',
  'side-new': 'pages-list.cjs',
  'menu-old': 'pages-menu.cjs',
  'menu-new': 'pages-menu.cjs',
  term: 'term-next.cjs',
  project: 'project-next.cjs',
  'live-site': 'live-next.cjs',
  'live-refused': 'live-next.cjs',
  'own-old': 'user-plugin.cjs',
  'own-new': 'user-plugin.cjs',
  'browser-old': 'browser-next.cjs',
  'browser-new': 'browser-next.cjs',
  'agent-old': 'browser-agent.cjs',
  'agent-new': 'browser-agent.cjs',
  'views-old': 'browser-views.cjs',
  'views-new': 'browser-views.cjs',
  'marks-old': 'browser-marks.cjs',
  'marks-new': 'browser-marks.cjs',
  seed: 'upgrade-1.2.cjs',
  upgrade: 'upgrade-1.2.cjs',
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
  const limit = /^(side|agent|marks|parts)/.test(phase) ? 300000 : 120000;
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
    console.log(
      `the localStorage snapshot was not taken in 3 s: start ${n + 1} of ${STARTS} on the same data folder\n`,
    );
    return start(run, phase, title, n + 1);
  }
  if (phase === 'after' && !emptyRepeated && emptyStart(text)) {
    emptyRepeated = true;
    console.log('the page read null and nothing was imported: this phase starts once more on the same data folder\n');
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
start(runs[1], 'mixed', 'the mixed case, --pages=projects:next,project:legacy');
holdStore(runs[1]);
start(runs[1], 'after', 'the mixed case, then --pages=next on the same data folder');
// This phase asks nothing of the snapshot of the old localStorage, so it never exits with 3 and is never repeated.
start(runs[2], 'look', 'the look and the language at the first frame');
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
    ['settings', 'the window "Settings" against the one of 1.3.0'],
  ]) {
    const data = path.join(base, `data-${phase}`);
    fs.mkdirSync(data);
    const env = { ...runs[2].env, SMOKE_DATA: data, SMOKE_PIPE: guard.mintPipe('smoke'), SMOKE_PROBE: probe };
    start({ env, data }, phase, title);
  }
} else if (built) {
  console.log(`the pages of the dialogs were not built (exit ${built.status})\n${built.stdout}${built.stderr}`);
  failed = true;
}
start(runs[3], 'list-old', 'the projects window of 1.3.0');
start(runs[4], 'list-new', 'the new projects window against it');
start(runs[5], 'side-old', 'the sections, the groups and the drags of 1.3.0');
start(runs[6], 'side-new', 'the new ones against them');
start(runs[7], 'menu-old', 'the menu of a project and "+ Project" of 1.3.0');
start(runs[8], 'menu-new', 'the new ones against them');
start(runs[9], 'term', 'the terminals of the new project page');
start(runs[10], 'project', 'the frame of the new project page against the record of the legacy one');
start(runs[11], 'live-site', 'a site tab, an agent beside it and a plugin that throws, on the new project page');
start(runs[12], 'live-refused', 'a first list that main refuses, on the new project page');
start(runs[13], 'own-old', 'the plugins of a person in the project window of 1.3.0');
start(runs[14], 'own-new', 'the same plugins in the new one, against it');
start(runs[15], 'browser-old', 'the browser in the project window of 1.3.0');
start(runs[16], 'browser-new', 'the browser in the new project window');
start(runs[17], 'agent-old', 'the agent in the browser of the project window of 1.3.0');
start(runs[18], 'agent-new', 'the agent in the browser of the new project window');
start(runs[19], 'views-old', 'the views, pictures and downloads of the browser in the project window of 1.3.0');
start(runs[20], 'views-new', 'the same in the new project window');
start(runs[21], 'restart-old', 'the tabs of a layout after the daemon began again, in the project window of 1.3.0');
start(runs[22], 'restart-new', 'the same in the new project window');
start(runs[23], 'step-kermach-old', 'Ctrl+PgUp and Ctrl+PgDn in the look Kermach, in the project window of 1.3.0');
start(runs[24], 'step-kermach-new', 'the same in the new project window');
start(runs[25], 'step-none-old', 'the same keys with no look chosen, in the project window of 1.3.0');
start(runs[26], 'step-none-new', 'the same in the new project window');
start(runs[27], 'empty-old', 'an empty part of a layout and a new tab, in the project window of 1.3.0');
start(runs[28], 'empty-new', 'the same in the new project window');
start(runs[29], 'hide-old', 'a tab that goes to the background, in the project window of 1.3.0');
start(runs[30], 'hide-new', 'the same in the new project window');
start(runs[31], 'rename-old', 'F2 on a site tab, in the project window of 1.3.0');
start(runs[32], 'rename-new', 'the same in the new project window');
start(runs[33], 'ends-old', 'an agent that ends in the open tab, in the project window of 1.3.0');
start(runs[34], 'ends-new', 'the same in the new project window');
start(runs[35], 'more-old', 'the menu "⋯" of the right panel closed by Esc, in the project window of 1.3.0');
start(runs[36], 'more-new', 'the same in the new project window');
start(runs[37], 'error-old', 'the tooltip of a tab that did not start, in the project window of 1.3.0');
start(runs[38], 'error-new', 'the same in the new project window');
start(runs[39], 'order-old', 'a tab moved in the strip and the file of the layout, in the project window of 1.3.0');
start(runs[40], 'order-new', 'the same in the new project window');
start(runs[41], 'marks-old', 'the marks and bookmarks of the browser in the project window of 1.3.0');
start(runs[42], 'marks-new', 'the same in the new project window');
start(runs[43], 'parts-old', 'the stream scene in the project window of 1.3.0');
start(runs[44], 'parts-new', 'the same in the new project window');
start(runs[45], 'seed', 'the data folder that 1.2.0 leaves');
start(runs[45], 'upgrade', 'the first start of this version on it');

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
