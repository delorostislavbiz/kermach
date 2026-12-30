// A measurement, not a check: the baseline of Migration 04 (docs/answers-03-r42.md §2, docs/migration-04-baseline.md).
// A staged app of channel next (build/stage.mts --channel next --stage-only, out/stage/app) is started again and again
// under the Electron binary of node_modules, with its own data folder, pipe and APPDATA, and nothing on the screen unless --show
// (scripts/perf-baseline-main.cjs). Three kinds of start, one of each a round, in this order:
//
//   cold  no daemon: the app starts it          — program start → first window ready, → connected to the daemon
//   warm  the daemon of the last start is alive — program start → first window ready, → connected
//   tabs  the daemon holds three shell tabs of a project, the app is started with --project of it
//                                               — program start → the third tab attached in the project window
//
// After each start the memory of the app's processes and of the daemon is taken (working set and private bytes),
// PB_SAMPLE ms after the first window is ready. "Program start" is the moment the script spawns the process.
//
//   node scripts/perf-baseline.cjs --app <out/stage/app> [--rounds 7] [--out file.jsonl] [--first-only] [--pages v] [--show]
//
// --pages v (Migration 05 S4): the app is started with --pages=v (main/pages.ts).
// --show (answers-05-fcp §2.1): the windows are shown at their ready-to-show, as the app does (PB_SHOW=1 of
// perf-baseline-main.cjs); without it they stay hidden and have no first contentful paint.
// Every row has `fp_ms` and `fcp_ms`, program start → the first window's page made its first paint and its first contentful
// paint, and a row whose first window is a new page has `data_ms`, program start → its mark `data-ready`
// (docs/renderer-design.md §2.6). All three are read from the page's performance buffer (docs/answers-05-s7.md §5). The gap
// of perf-gate.cjs, fp_ms − window_ms, is not a field of the row.
//
// --first-only: one cold start and nothing else — no warm-up start, no warm and tabs starts (docs/main-design.md §10:
// the start after a reboot, files not in the disk cache; scripts/perf-reboot.cjs runs it once per reboot).
//
// KERMACH_PERF_STOP=<file>: when that file exists the run stops before the next start (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();
const guard = require('../test/guard.cjs');

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv[i + 1];
};
const APP = path.resolve(opt('app', ''));
const FIRST_ONLY = argv.includes('--first-only');
const rounds = FIRST_ONLY ? 1 : Number(opt('rounds', '7'));
const OUT = opt('out', '');
const PAGES = opt('pages', '');
const SHOW = argv.includes('--show');
const SAMPLE_MS = Number(process.env.PB_SAMPLE || 8000);
// The app's entry is its package.json `main`: main/main.js up to 1.1.1, dist/main/main.js from Migration 04 S4.
const entryOf = (dir) => {
  try {
    return path.join(dir, JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).main || 'main/main.js');
  } catch {
    return path.join(dir, 'main', 'main.js');
  }
};
if (!fs.existsSync(entryOf(APP)) || !(rounds >= 1)) {
  console.error('usage: node scripts/perf-baseline.cjs --app <staged app folder> [--rounds N] [--out file]');
  process.exit(2);
}
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
if (pkg.channel !== 'next') {
  console.error(`perf-baseline: ${APP} is not a build of channel next (channel: ${pkg.channel || 'none'})`);
  process.exit(2);
}
// The electron package exports the path of its binary.
const ELECTRON = /** @type {string} */ (/** @type {unknown} */ (require('electron')));
const STOP = process.env.KERMACH_PERF_STOP || '';
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-baseline-'));
const DATA = path.join(BASE, 'data');
const APPDATA = path.join(BASE, 'appdata');
const PROJECT = path.join(BASE, 'project');
for (const d of [DATA, APPDATA, PROJECT]) fs.mkdirSync(d, { recursive: true });
const PIPE = guard.mintPipe('perf');
guard.assertIsolated({ pipe: PIPE, data: DATA, appdata: APPDATA }, 'perf-baseline');
const MAIN_LOG = path.join(DATA, 'logs', 'main.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freeMb = () => Math.round(os.freemem() / 1048576);

const env = (notes) => ({
  ...guard.scrub(process.env),
  KERMACH_DATA: DATA,
  KERMACH_PIPE: PIPE,
  KERMACH_GUARD_APPDATA: process.env.APPDATA || '',
  APPDATA,
  KERMACH_IDLE_MS: '600000',
  PB_APP: APP,
  PB_NOTES: notes,
  PB_HOLD: String(SAMPLE_MS + 1500),
  ...(PAGES ? { PB_PAGES: PAGES } : {}),
  ...(SHOW ? { PB_SHOW: '1' } : {}),
});
// The client of this script reads its pipe and data folder from the environment when it is loaded, as the app does.
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = PIPE;
const client = require(path.join(APP, 'daemon', 'client.js'));

/** All processes of the machine: pid, parent, working set and private bytes. */
function processes() {
  const r = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.WorkingSetSize) $($_.PrivatePageCount) $($_.Name)" }',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return r.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [pid, ppid, ws, priv, ...name] = l.split(' ');
      return { pid: Number(pid), ppid: Number(ppid), ws: Number(ws), priv: Number(priv), name: name.join(' ') };
    });
}
/** The process and all its descendants. */
function tree(all, root) {
  const out = [];
  // Each pid once: Windows reuses pids, and a dead parent's pid can go to a child of its own child (a ring).
  const seen = new Set();
  const take = (pid) => {
    if (seen.has(pid)) return;
    seen.add(pid);
    const p = all.find((x) => x.pid === pid);
    if (!p) return;
    out.push(p);
    for (const c of all.filter((x) => x.ppid === pid && x.pid !== pid)) take(c.pid);
  };
  take(root);
  return out;
}
const mb = (b) => Math.round((b / 1048576) * 10) / 10;
const sum = (ps, k) => mb(ps.reduce((a, p) => a + p[k], 0));

const daemonPid = () => {
  const m = /подключился к демону, pid (\d+)/.exec(lastStartLog());
  return m ? Number(m[1]) : 0;
};
let logFrom = 0;
const lastStartLog = () => {
  try {
    // logFrom counts bytes: the journal is Cyrillic, so it is cut as bytes, not as characters.
    return fs.readFileSync(MAIN_LOG).subarray(logFrom).toString('utf8');
  } catch {
    return '';
  }
};
const at = (line) => Date.parse(line.slice(0, 24));

async function stopDaemon() {
  const c = await client.connect({ role: 'client', name: 'perf-baseline' }).catch(() => null);
  if (!c) return;
  guard.assertOwn(PIPE);
  await c.request('shutdown').catch(() => {});
  c.close();
  for (let i = 0; i < 100; i++) {
    if (!(await client.connect({}).catch(() => null))) break;
    await sleep(100);
  }
  // What the stopped daemon and the window saved of the tabs: a window would bring those tabs back (as the app does
  // after a reboot), and the next start of kind tabs would hold more than three.
  for (const f of ['sessions.json', 'sessions.previous.json', 'tabs'])
    fs.rmSync(path.join(DATA, f), { recursive: true, force: true });
}

async function threeTabs() {
  // The daemon the app started: never one started by this script (it would run under Node, not Electron).
  const c = await client.connect({ role: 'client', name: 'perf-baseline' });
  if (!c) throw new Error('no daemon for the tabs');
  // The daemon holds only the tabs of this script (cold stops it each round), so all of them are counted.
  const list = (await c.request('list', {})).sessions;
  for (let i = list.length; i < 3; i++)
    await c.request('create', {
      file: process.env.ComSpec || 'cmd.exe',
      args: [],
      cwd: PROJECT,
      cols: 120,
      rows: 30,
      project: PROJECT,
      title: `tab ${i + 1}`,
      meta: { kind: 'shell' },
    });
  c.close();
}

let n = 0;
async function start(kind) {
  const id = ++n;
  const notes = path.join(BASE, `notes-${id}.txt`);
  try {
    logFrom = fs.statSync(MAIN_LOG).size;
  } catch {
    logFrom = 0;
  }
  const args = [path.join(__dirname, 'perf-baseline-main.cjs')];
  if (kind === 'tabs') args.push('--project', PROJECT);
  const t0 = Date.now();
  // windowsHide puts SW_HIDE into the STARTUPINFO of the process, and Windows may apply it to the first ShowWindow of
  // the app, the first window that is measured: with --show it is off (answers-05-fcp §2.1). Electron is a GUI program,
  // so no console window comes of it.
  const p = spawn(ELECTRON, args, { env: env(notes), stdio: 'ignore', windowsHide: !SHOW, cwd: os.homedir() });
  let exited = false;
  p.on('exit', () => (exited = true));
  const row = { kind, id, free_mb_before: freeMb() };
  let sampled = false;
  for (let i = 0; i < 600 && !exited; i++) {
    await sleep(100);
    let text = '';
    try {
      text = fs.readFileSync(notes, 'utf8');
    } catch {
      // not written yet
    }
    const ready = /^(\d+) \d+ ready-to-show/m.exec(text);
    const born = /^\d+ \d+ born (\d+)/m.exec(text);
    if (ready && row.window_ms === undefined) {
      row.window_ms = Number(ready[1]) - t0;
      if (born) row.before_js_ms = Number(born[1]) - t0;
    }
    // The first window's page: the first note of each mark after its ready-to-show.
    const dataReady = ready && /^\d+ \d+ data-ready (\d+)/m.exec(text);
    if (dataReady && row.data_ms === undefined) row.data_ms = Number(dataReady[1]) - t0;
    const fp = ready && /^\d+ \d+ fp (\d+)/m.exec(text);
    if (fp && row.fp_ms === undefined) row.fp_ms = Number(fp[1]) - t0;
    const fcp = ready && /^\d+ \d+ fcp (\d+)/m.exec(text);
    if (fcp && row.fcp_ms === undefined) row.fcp_ms = Number(fcp[1]) - t0;
    if (ready && !sampled && Date.now() - Number(ready[1]) >= SAMPLE_MS) {
      sampled = true;
      const all = processes();
      const app = tree(all, p.pid);
      const d = daemonPid();
      const daemon = d ? tree(all, d) : [];
      row.app_ws_mb = sum(app, 'ws');
      row.app_private_mb = sum(app, 'priv');
      row.app_processes = app.length;
      row.daemon_ws_mb = sum(daemon.slice(0, 1), 'ws');
      row.daemon_private_mb = sum(daemon.slice(0, 1), 'priv');
      row.daemon_tree_processes = daemon.length;
    }
  }
  if (!exited) spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 100 && !exited; i++) await sleep(50);
  const log = lastStartLog();
  const conn = log.split('\n').find((l) => l.includes('подключился к демону'));
  if (conn) row.connected_ms = at(conn) - t0;
  row.spawned_daemon = !!(conn && conn.includes('запустил его сам'));
  const attached = log.split('\n').filter((l) => l.includes('подключился к живому'));
  row.tabs_attached = attached.length;
  if (kind === 'tabs' && attached.length >= 3) row.three_tabs_ms = at(attached[2]) - t0;
  const errs = fs.existsSync(notes)
    ? fs
        .readFileSync(notes, 'utf8')
        .split('\n')
        .filter((l) => /uncaught|showErrorBox|not done/.test(l))
    : [];
  if (errs.length) row.errors = errs;
  return row;
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

void (async () => {
  console.log(`perf-baseline: ${APP} (${pkg.productName} ${pkg.version}, channel ${pkg.channel}); ${ELECTRON}`);
  console.log(
    `  ${rounds} rounds of cold, warm, tabs; sample at ${SAMPLE_MS} ms; free memory ${freeMb()} MB; data ${DATA}`,
  );
  const rows = [];
  let stopped = false;
  // Not counted: one start that reads the files of the app and Electron into the disk cache. Not with --first-only:
  // the files not in the cache are what that start measures.
  await stopDaemon();
  if (!FIRST_ONLY) console.log(`  warm-up: ${JSON.stringify(await start('cold'))}`);
  const kinds = FIRST_ONLY ? ['cold'] : ['cold', 'warm', 'tabs'];
  for (let r = 0; r < rounds && !stopped; r++) {
    // Always in this order: cold stops the daemon, so warm meets a daemon without tabs and tabs makes exactly three.
    for (const kind of kinds) {
      if (STOP && fs.existsSync(STOP)) {
        stopped = true;
        console.log(`stopped before round ${r + 1}: ${STOP} exists`);
        break;
      }
      if (kind === 'cold') await stopDaemon();
      if (kind === 'warm') {
        const c = await client.connect({ role: 'client', name: 'perf-baseline' });
        if (!c) throw new Error('no daemon for a warm start');
        c.close();
      }
      if (kind === 'tabs') await threeTabs();
      if (!FIRST_ONLY) await sleep(1500);
      const row = { round: r + 1, ...(await start(kind)) };
      rows.push(row);
      console.log(`  ${JSON.stringify(row)}`);
      if (OUT) fs.appendFileSync(OUT, `${JSON.stringify(row)}\n`);
    }
  }
  await stopDaemon();
  const stat = (kind, k) => {
    const v = rows.filter((x) => x.kind === kind && Number.isFinite(x[k])).map((x) => x[k]);
    return v.length ? `${median(v)} [${Math.min(...v)}..${Math.max(...v)}] n=${v.length}` : 'none';
  };
  for (const kind of kinds) {
    console.log(`${kind}:`);
    for (const k of [
      'window_ms',
      'connected_ms',
      'three_tabs_ms',
      'before_js_ms',
      'app_ws_mb',
      'app_private_mb',
      'daemon_ws_mb',
      'daemon_private_mb',
    ])
      if (rows.some((x) => x.kind === kind && x[k] !== undefined)) console.log(`  ${k}: ${stat(kind, k)}`);
  }
  console.log(`free memory at the end ${freeMb()} MB`);
  try {
    fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch {
    // a journal may still be open for a moment; the folder is in TEMP
  }
  process.exit(stopped ? 3 : rows.some((x) => x.errors) ? 1 : 0);
})();
