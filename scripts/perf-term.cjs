// A measurement, not a check: S1 of docs/plan-migration-05.md, the terminal of the project page (answers-05-outline.md
// §3.9). A staged app of channel next (build/stage.mts --channel next --stage-only) is started
// under the Electron binary of node_modules with its own data folder, pipe and APPDATA, and nothing on the screen
// (scripts/perf-term-main.cjs). No product code is changed. Three kinds of start, each with a project of its own:
//
//   echo   one shell tab (cmd.exe); a key «~» goes into xterm by webContents.sendInputEvent, the time is taken until
//          xterm has drawn its echo (PT_KEYS keys a start)
//   pour1  one tab of scripts/perf-term-pour.cjs; it pours --mb MB, the time is taken until xterm has parsed all of it
//   pour3  three such tabs pour at once (one of them is the visible tab)
//
// The tabs are made once, in the daemon the app started (as scripts/perf-baseline.cjs does for its tabs), and every
// start attaches them again. A round is one start of each kind, in this order: echo, pour1, pour3.
//
//   node scripts/perf-term.cjs --app <out/stage/app> [--ui legacy] [--rounds 5] [--keys 40] [--pours 3] [--mb 4]
//                              [--kinds echo,pour1,pour3] [--label b1] [--out rows.jsonl]
//   node scripts/perf-term-sum.cjs rows.jsonl [more.jsonl ...]      the summary, pooled over files
//   node scripts/perf-term.cjs --ab pages --dir <folder> --sitting <0|1|2> --app <app>     the A/B of the pages, scripts/perf-term-ab.cjs
//   node scripts/perf-term-sum.cjs --ab pages --dir <folder>                               its verdict (+10 %), docs/migration-05-measure-desktop.md §10
//
// --ui: the setting of plan §2.6 (`ui: "legacy" | "next"`), taken at the start so that S6 and S9 run this as an A/B
// (each side its own --label, the same build, alternating). The setting and its command-line switch do not exist
// yet (S4): `legacy` runs the app as it is; `next` is refused until the switch is there. The marks of
// perf-term-main.cjs wrap the global `Terminal` of the legacy page; the new page brings xterm in its bundle, so the
// new side needs the same points (write, its callback, onRender, onData) from the island.
//
// KERMACH_PERF_STOP=<file>: when that file exists the run stops before the next start (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const guard = require('../test/guard.cjs');

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv[i + 1];
};
if (argv.includes('--ab')) require('./perf-term-ab.cjs').runAb(argv, __filename);
const APP = path.resolve(opt('app', ''));
const rounds = Number(opt('rounds', '5'));
const KEYS = Number(opt('keys', '40'));
const POURS = Number(opt('pours', '3'));
const MB = Number(opt('mb', '4'));
const OUT = opt('out', '');
const KINDS = String(opt('kinds', 'echo,pour1,pour3')).split(',');
const LABEL = opt('label', new Date().toISOString());
const UI = opt('ui', 'legacy');
if (UI !== 'legacy') {
  console.error(
    `perf-term: --ui ${UI}: the new side is not made yet (request 16b of S6: the window of the new page, the same terminal size); only legacy`,
  );
  process.exit(2);
}
const entryOf = (dir) => {
  try {
    return path.join(dir, JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).main || 'main/main.js');
  } catch {
    return path.join(dir, 'main', 'main.js');
  }
};
if (!fs.existsSync(entryOf(APP)) || !(rounds >= 1) || !(MB > 0)) {
  console.error(
    'usage: node scripts/perf-term.cjs --app <staged app folder> [--rounds N] [--keys N] [--pours N] [--mb N]',
  );
  process.exit(2);
}
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
if (pkg.channel !== 'next') {
  console.error(`perf-term: ${APP} is not a build of channel next (channel: ${pkg.channel || 'none'})`);
  process.exit(2);
}
const ELECTRON = /** @type {string} */ (/** @type {unknown} */ (require('electron')));
const STOP = process.env.KERMACH_PERF_STOP || '';
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-term-'));
const DATA = path.join(BASE, 'data');
const APPDATA = path.join(BASE, 'appdata');
const PROJ = { echo: path.join(BASE, 'p-echo'), pour1: path.join(BASE, 'p-pour1'), pour3: path.join(BASE, 'p-pour3') };
for (const d of [DATA, APPDATA, ...Object.values(PROJ)]) fs.mkdirSync(d, { recursive: true });
const PIPE = guard.mintPipe('perf');
guard.assertIsolated({ pipe: PIPE, data: DATA, appdata: APPDATA }, 'perf-term');
const RESULT = OUT ? path.resolve(OUT) : path.join(BASE, 'rows.jsonl');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freeMb = () => Math.round(os.freemem() / 1048576);

const env = (extra) => ({
  ...guard.scrub(process.env),
  KERMACH_DATA: DATA,
  KERMACH_PIPE: PIPE,
  KERMACH_GUARD_APPDATA: process.env.APPDATA || '',
  APPDATA,
  KERMACH_IDLE_MS: '600000',
  PT_APP: APP,
  PT_OUT: RESULT,
  PT_NOTES: path.join(BASE, 'notes.txt'),
  ...extra,
});
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = PIPE;
const client = require(path.join(APP, 'daemon', 'client.js'));

async function stopDaemon() {
  const c = await client.connect({ role: 'client', name: 'perf-term' }).catch(() => null);
  if (!c) return;
  guard.assertOwn(PIPE);
  // The pour programs are told to quit first; the daemon closes the shells.
  const list = (await c.request('list', {}).catch(() => ({ sessions: [] }))).sessions || [];
  for (const s of list) c.send('write', { sid: s.sid, data: 'q' });
  await sleep(300);
  await c.request('shutdown').catch(() => {});
  c.close();
  for (let i = 0; i < 100; i++) {
    if (!(await client.connect({}).catch(() => null))) break;
    await sleep(100);
  }
}

/** The tabs of the three projects, in the daemon the app started (never one started here: it would run under Node). */
async function makeTabs() {
  const c = await client.connect({ role: 'client', name: 'perf-term' });
  if (!c) throw new Error('no daemon for the tabs');
  guard.assertOwn(PIPE);
  const tab = async (project, title, file, args) =>
    (
      await c.request('create', {
        file,
        args,
        cwd: project,
        cols: 120,
        rows: 30,
        project,
        title,
        meta: { kind: 'shell' },
      })
    ).session.sid;
  const pour = path.join(__dirname, 'perf-term-pour.cjs');
  const bytes = String(Math.round(MB * 1048576));
  const tabs = {
    echo: [{ sid: await tab(PROJ.echo, 'echo', process.env.ComSpec || 'cmd.exe', []), ping: '\r' }],
    pour1: [
      { sid: await tab(PROJ.pour1, 'pour', process.execPath, [pour, bytes, path.join(BASE, 'pour1.stat')]), ping: 'p' },
    ],
    pour3: [],
  };
  for (let i = 1; i <= 3; i++)
    tabs.pour3.push({
      sid: await tab(PROJ.pour3, `pour ${i}`, process.execPath, [pour, bytes, path.join(BASE, `pour3-${i}.stat`)]),
      ping: 'p',
    });
  c.close();
  return tabs;
}

async function start(kind, round, tabs) {
  const extra = {
    PT_MODE: kind === 'ready' ? 'ready' : kind === 'echo' ? 'echo' : 'pour',
    PT_SIDS: JSON.stringify(tabs || []),
    PT_KEYS: String(KEYS),
    PT_POURS: String(POURS),
    PT_TAG: `${LABEL}/${kind}:${round}`,
    PT_KIND: kind,
    PT_UI: UI,
    PT_LABEL: LABEL,
    PT_THROTTLE: process.env.PT_THROTTLE || 'off',
    PT_RENDER: process.env.PT_RENDER || 'osr',
    PT_FPS: process.env.PT_FPS || '60',
  };
  const args = [path.join(__dirname, 'perf-term-main.cjs')];
  if (PROJ[kind]) args.push('--project', PROJ[kind]);
  const p = spawn(ELECTRON, args, { env: env(extra), stdio: 'ignore', windowsHide: true, cwd: os.homedir() });
  let code = null;
  const exited = new Promise((r) => p.on('exit', (c) => r((code = c))));
  await Promise.race([exited, sleep(300000)]);
  if (code === null) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true });
    await Promise.race([exited, sleep(5000)]);
    return 'killed';
  }
  return code;
}

const { summarize, read } = require('./perf-term-sum.cjs');

void (async () => {
  console.log(`perf-term: ${APP} (${pkg.productName} ${pkg.version}, channel ${pkg.channel}); ${ELECTRON}`);
  console.log(
    `  ${rounds} rounds of ${KINDS.join(', ')}; ${KEYS} keys, ${POURS} pours of ${MB} MB; free ${freeMb()} MB`,
  );
  console.log(`  data ${DATA}; rows ${RESULT}`);
  const RENDER = process.env.PT_RENDER || 'osr';
  const run = {
    kind: 'run',
    label: LABEL,
    app_version: `${pkg.productName} ${pkg.version}`,
    rounds,
    kinds: KINDS,
    ui: UI,
  };
  fs.appendFileSync(RESULT, `${JSON.stringify({ ...run, keys: KEYS, pours: POURS, mb: MB, render: RENDER })}\n`);
  let stopped = false;
  let failed = false;
  await stopDaemon();
  // The start that spawns the daemon (under Electron, as the app does) and reads the files into the disk cache.
  console.log(`  warm-up: exit ${await start('ready', 0)}`);
  const tabs = await makeTabs();
  for (let r = 1; r <= rounds && !stopped; r++)
    for (const kind of KINDS) {
      if (STOP && fs.existsSync(STOP)) {
        stopped = true;
        console.log(`stopped before round ${r}: ${STOP} exists`);
        break;
      }
      await sleep(1500);
      const code = await start(kind, r, tabs[kind]);
      if (code !== 0) failed = true;
      console.log(`  round ${r} ${kind}: exit ${code}`);
    }
  await stopDaemon();

  // What the pour programs wrote, and the notes that tell of a failure, go into the rows: the folder is removed below.
  for (const f of fs.readdirSync(BASE).filter((x) => x.endsWith('.stat')))
    for (const l of fs.readFileSync(path.join(BASE, f), 'utf8').split('\n').filter(Boolean))
      fs.appendFileSync(RESULT, `${JSON.stringify({ kind: 'source', label: LABEL, file: f, ...JSON.parse(l) })}\n`);
  try {
    for (const l of fs.readFileSync(path.join(BASE, 'notes.txt'), 'utf8').split('\n'))
      if (/fail|uncaught|showErrorBox|not done|hook (?!ok)/.test(l))
        fs.appendFileSync(RESULT, `${JSON.stringify({ kind: 'error', label: LABEL, tag: LABEL, error: l })}\n`);
  } catch {
    // no notes
  }
  console.log(summarize(read(RESULT).filter((x) => x.label === LABEL)).join('\n'));
  console.log(`free memory at the end ${freeMb()} MB`);
  try {
    fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch {
    // a journal may still be open for a moment; the folder is in TEMP
  }
  process.exit(stopped ? 3 : failed ? 1 : 0);
})();
