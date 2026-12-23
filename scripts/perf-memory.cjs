// The hour of memory of the project page (docs/plan-migration-05.md, the row "Memory"; docs/answers-05-s8.md §4): tabs
// open and close with output in them, and the renderer of the project window is sampled once a minute. A staged app of
// channel next is run under the Electron binary of node_modules with its own data folder, pipe and APPDATA, and nothing on
// the screen (scripts/perf-memory-main.cjs). No product code is changed.
//
//   node scripts/perf-memory.cjs --app <staged app folder> --ui legacy|next --out <result.md> [--minutes 60]
//                                [--base 10] [--settle 30] [--leak] [--who]
//
// It passes when all three hold: the working set at the end is within +10 % of the one at minute --base; the listeners and
// the timers at the end are no more than at the start (the timers in total and of each delay, or with --who of each delay
// and line that set it). The start, the minute --base and the end are taken alike: the tabs
// of the load are closed, the window rests --settle seconds, the garbage is collected, and of 15 reads of
// the timers a second apart the one with the fewest is taken.
// Passed or failed is decided by --ui next (docs/plan-migration-05.md, the Memory line): the run on legacy is for comparison
// only, its exit code is the same kind and it may say FAILED.
// The run stops with an error if the history of a settled sample is not empty: then the page read someone's journals.
// --who: the result names the line that set each pending timer.
// --leak puts a leak into the page on purpose (a listener, a timer and megabytes per tab): the run must then fail.
// A run of fewer than 60 minutes checks the script and says nothing about the page.
// KERMACH_PERF_STOP=<file>: when that file exists the run stops (a load flag).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const guard = require('../test/guard.cjs');
const side = require('./perf-term-side.cjs');
const { count, verdict } = require('./perf-memory-verdict.cjs');

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i < 0 ? fallback : argv[i + 1];
};
const APP = path.resolve(opt('app', ''));
const UI = opt('ui', 'next');
const OUT = opt('out', '');
const MINUTES = Number(opt('minutes', '60'));
// A short run has no minute 10: its base is a third of the way.
const BASE_MINUTE = Number(opt('base', String(MINUTES > 10 ? 10 : Math.max(1, Math.floor(MINUTES / 3)))));
const SETTLE = Number(opt('settle', '30'));
const LEAK = argv.includes('--leak');
const WHO = argv.includes('--who');
if (
  !OUT ||
  !opt('app', '') ||
  !fs.existsSync(path.join(APP, 'package.json')) ||
  (UI !== 'legacy' && UI !== 'next') ||
  !(MINUTES >= 1) ||
  !(BASE_MINUTE >= 1 && BASE_MINUTE <= MINUTES)
) {
  console.error(
    'usage: node scripts/perf-memory.cjs --app <staged app folder> --ui legacy|next --out <result.md> [--minutes 60] [--base 10] [--settle 30] [--leak] [--who]',
  );
  process.exit(2);
}
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
if (pkg.channel !== 'next') {
  console.error(`perf-memory: ${APP} is not a build of channel next (channel: ${pkg.channel || 'none'})`);
  process.exit(2);
}
const ELECTRON = /** @type {string} */ (/** @type {unknown} */ (require('electron')));
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-memory-'));
const DATA = path.join(BASE, 'data');
const APPDATA = path.join(BASE, 'appdata');
const PROJECT = path.join(BASE, 'project');
// Its own home too: the history, prompts, limits and credits plugins read what is under it, and journals that live agents
// write while the run goes would set timers in the page.
const HOME = path.join(BASE, 'home');
const LOCALAPPDATA = path.join(BASE, 'localappdata');
for (const d of [DATA, APPDATA, PROJECT, HOME, LOCALAPPDATA]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(
  path.join(PROJECT, 'flood.cjs'),
  "for (let i = 0; i < 3000; i++) console.log(`${i} ${'x'.repeat(90)}`);\nconsole.log(['FLOOD', 'END'].join('-'));\n",
);
const PIPE = guard.mintPipe('perf');
guard.assertIsolated({ pipe: PIPE, data: DATA, appdata: APPDATA }, 'perf-memory');
const ROWS = path.join(BASE, 'rows.jsonl');
const NOTES = path.join(BASE, 'notes.txt');
fs.writeFileSync(ROWS, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = {
  ...guard.scrub(process.env),
  KERMACH_DATA: DATA,
  KERMACH_PIPE: PIPE,
  KERMACH_GUARD_APPDATA: process.env.APPDATA || '',
  APPDATA,
  LOCALAPPDATA,
  HOME,
  USERPROFILE: HOME,
  KERMACH_IDLE_MS: '600000',
  PM_APP: APP,
  PM_OUT: ROWS,
  PM_NOTES: NOTES,
  PM_MINUTES: String(MINUTES),
  PM_BASE: String(BASE_MINUTE),
  PM_SETTLE_MS: String(SETTLE * 1000),
  PM_LEAK: LEAK ? '1' : '0',
  PM_UI: UI,
  PM_WHO: WHO ? '1' : '0',
  PM_PROJECT: PROJECT,
};
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'KERMACH_HISTORY_ROOTS']) delete env[k];
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = PIPE;
const client = require(path.join(APP, 'daemon', 'client.js'));

async function stopDaemon() {
  const c = await client.connect({ role: 'client', name: 'perf-memory' }).catch(() => null);
  if (!c) return;
  guard.assertOwn(PIPE);
  await c.request('shutdown').catch(() => {});
  c.close();
  for (let i = 0; i < 100; i++) {
    if (!(await client.connect({}).catch(() => null))) break;
    await sleep(100);
  }
}

/** What the three numbers do not hold; printed in every result. */
const NOT_COUNTED = [
  'Not counted: the timers of the preload, of workers and of guest pages (site tabs); whether the listeners of the preload are in the count of the renderer was not checked.',
  'The working set is that of the renderer process of the project window: the preload and dedicated workers are in it, guest pages are processes of their own and are not. The JS heap is that of the page, without workers.',
];

function report(rows) {
  const v = verdict(rows);
  const load = rows.find((r) => r.kind === 'load');
  const out = [
    `# Memory of the project window: ${UI}${LEAK ? ', with the leak made on purpose' : ''}`,
    '',
    `${pkg.productName} ${pkg.version}; ${MINUTES} min of load, base at minute ${BASE_MINUTE}, rest ${SETTLE} s.`,
    MINUTES < 60 ? 'A SHORT RUN: it checks the script and says nothing about the page.' : '',
    ...NOT_COUNTED,
    `Conversations in the history of the run (the settled samples): ${
      rows
        .filter((r) => 'conversations' in r)
        .map((r) => r.conversations)
        .join(', ') || 'not read'
    }.`,
    load ? `Tabs opened ${load.opened}, closed ${load.closed}, outputs of 3000 lines ${load.floods}.` : '',
    '',
    '| minute | sample | working set, MB | JS heap, MB | listeners | timeouts | intervals | DOM nodes | tabs |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows
      .filter((r) => r.kind === 'sample')
      .map(
        (r) =>
          `| ${r.minute} | ${r.phase} | ${r.working_set_mb} | ${r.js_heap_mb} | ${r.listeners} | ${r.timeouts} | ${r.intervals} | ${r.nodes} | ${r.tabs} |`,
      ),
    '',
    `**${v.passed ? 'PASSED' : 'FAILED'}**`,
    '',
    ...(v.lines ? v.lines.map((l) => `- ${l.ok ? 'ok' : 'NOT OK'}: ${l.text}`) : [`- the run did not end: ${v.why}`]),
    '',
    ...['start', 'end'].flatMap((phase) => {
      const r = rows.find((x) => x.kind === 'sample' && x.phase === phase);
      return r ? [`Timers pending at the ${phase}:`, '', ...count(r.pending).map((x) => `- ${x}`), ''] : [];
    }),
  ];
  return { text: out.filter((l, i) => l !== '' || out[i - 1] !== '').join('\n'), passed: v.passed };
}

void (async () => {
  console.log(`perf-memory: ${UI}, ${MINUTES} min${LEAK ? ', with a leak' : ''}; data ${DATA}`);
  const args = [path.join(__dirname, 'perf-memory-main.cjs'), side.pagesSwitch(UI), '--project', PROJECT];
  const p = spawn(ELECTRON, args, { env, stdio: 'ignore', windowsHide: true, cwd: HOME });
  let code = null;
  const exited = new Promise((r) => p.on('exit', (c) => r((code = c))));
  // The load, the three rests and a margin for the start.
  await Promise.race([exited, sleep((MINUTES * 60 + 3 * (SETTLE + 15) + 300) * 1000)]);
  if (code === null) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true });
    await Promise.race([exited, sleep(5000)]);
  }
  await stopDaemon();
  const rows = fs
    .readFileSync(ROWS, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  if (code !== 0 && !rows.some((r) => r.kind === 'error'))
    rows.push({
      kind: 'error',
      error: code === null ? 'killed at the time limit' : `the app ended with ${String(code)}`,
    });
  const { text, passed } = report(rows);
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(path.resolve(OUT), text);
  if (fs.existsSync(NOTES)) fs.copyFileSync(NOTES, `${path.resolve(OUT)}.notes.txt`);
  console.log(text);
  try {
    fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch {
    // a journal may still be open for a moment; the folder is in TEMP
  }
  process.exit(passed ? 0 : 1);
})();
