// Ported checks of the legacy daemon (plan 6.2): the maintainer's own check scripts, run as child processes.
// A check passes when it exits with 0 and its last line starts with the Russian "result:" marker and reports no failure.
// Usage: node test/golden/ported.cjs [name ...]      (no names: all)      --list prints the table
// Without --daemon the checks run on the frozen legacy daemon (test/fixtures/legacy-daemon), the oracle.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFileSync } = require('child_process');

const DIR = path.join(__dirname, 'ported');
// The shared guard of every entry point (docs/answers-03-r30.md §2). A ported check names its pipe and its folder
// itself and reads nothing from here, so the guard goes into every Node process of the check: there net.connect and
// server.listen refuse the real pipes of this user.
const guard = require('../guard.cjs');
const { idOf, argsOf } = require('./ported-args.cjs');
/**
 * name, runtime, entry, needs ('ru'), screen ('wide'), pages (the app's switch `--pages`). One line per entry point; a
 * check may have several. A check that drives the pages of the app names them: 'legacy' is the check as it was written, on the
 * pages that are the way back since the flip of channel stable (S9). The twin of a window check on the new pages (docs/renderer-design.md §7.4) is a line of its own,
 * with 'projects:next,project:legacy' in the last column; the first twins come with the screens they drive (S5). The twins
 * with 'projects:next,project:next' (S7) drive the new project page too: their selectors come from _lib/projects-row.js.
 */
const CHECKS = [
  ['t85-daemon', 'node', 'check.js'],
  ['t333-title', 'node', 'check.js'],
  ['t334-states', 'node', 'check.js'],
  ['t1210-hooks', 'node', 'probe.js'],
  ['t82-clear', 'node', 'check.js'],
  ['t1013-race', 'node', 'run.js'],
  // No pages: it reads the title of the window only, so it runs on the pages the app opens by default.
  ['t1216-launch', 'node', 'quit.js', 'ru'],
  ['t1216-launch', 'node', 'pdaemon.js'],
  ['t1316-legacy', 'node', 'check.js'],
  ['t1315-moved', 'node', 'run-ui.js', 'ru', '', 'legacy'],
  ['t1464-redraw', 'node', 'probe.js'],
  ['t2152-field-mark', 'node', 'unit.js'],
  ['t141-own', 'electron-node', 'probe-own.js'],
  ['t1181-resize', 'node', 'gate.js'],
  // 'wide': on a GitHub runner the window is narrower, the top rule of the input field with the conversation name wraps
  // to a second row and the check cannot find the field (run 46745621187). Runs locally only.
  ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide', 'legacy'],
  // The twins of the two window checks that click a row of the Projects window (S5 PR 8): the same scenes, the window on its new page,
  // the project window on the old one. The row is found by its testid (_lib/projects-row.js), which only the new page has.
  ['t1315-moved', 'node', 'run-ui.js', 'ru', '', 'projects:next,project:legacy'],
  ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide', 'projects:next,project:legacy'],
  // The twins on both new pages (S7 request 22): the project window on its new page too.
  ['t1315-moved', 'node', 'run-ui.js', 'ru', '', 'projects:next,project:next'],
  ['t-warm-tab', 'electron', 'win.js', 'ru', 'wide', 'projects:next,project:next'],
  ['t2099-utf8', 'electron', 'probe.js'],
  ['t2059-safe', 'node', 'settings-probe.js'],
  ['t2059-safe', 'node', 'counter-probe.js'],
  ['t2059-safe', 'node', 'cursor-probe.js'],
  ['t2059-safe', 'node', 'oldsettings-probe.js'],
  ['t2059-safe', 'node', 'credclose-probe.js'],
];

if (process.argv.includes('--list')) {
  for (const [n, rt, e, , , pages] of CHECKS) console.log(`${n}\t${rt}\t${e}${pages ? `\t--pages=${pages}` : ''}`);
  process.exit(0);
}
// --daemon <file>: run on another daemon file. Only the checks that start the daemon file themselves can do it;
// the rest either read the daemon source as text or start the daemon through the app (daemon/client.js).
const di = process.argv.indexOf('--daemon');
const OTHER = di > 0 ? path.resolve(process.argv[di + 1]) : '';
const DAEMON = OTHER || path.join(__dirname, '..', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
if (!fs.existsSync(DAEMON)) {
  console.error(`no daemon file: ${DAEMON}`);
  process.exit(2);
}
const TAKES_DAEMON = [
  't85-daemon',
  't333-title',
  't334-states',
  't1210-hooks',
  't82-clear',
  't1013-race',
  't1464-redraw',
  't1316-legacy',
];
// These start the daemon through the app: daemon/client.js takes the file from KERMACH_DAEMON_ENTRY (not in an installed app).
// t1216-launch is not here: it stays green on a daemon file that throws — it checks how the app quits, not the daemon.
const VIA_APP = ['t1315-moved', 't-warm-tab', 't2099-utf8'];
const only = process.argv.slice(2).filter((a, i) => !a.startsWith('--') && i + 2 !== di + 1);
// A twin has its own name, `name/entry --pages=…` (the line of the log), so one twin can be run alone; `name` runs the check and its twins.
const todo = CHECKS.filter(
  (row) =>
    (!only.length || only.includes(row[0]) || only.includes(`${row[0]}/${row[2]}`) || only.includes(idOf(row))) &&
    (!OTHER || TAKES_DAEMON.includes(row[0]) || VIA_APP.includes(row[0])),
);
console.log(`daemon: ${DAEMON} (${todo.length} checks can run on it)`);
const electron = String(require('electron'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ported-'));

/** Processes started by this run and still alive: found by the work folder or the ported folder on the command line. */
function leftovers() {
  if (process.platform !== 'win32') return [];
  const esc = (s) => s.replace(/'/g, "''");
  const q = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -and ($_.CommandLine -like '*${esc(work)}*' -or $_.CommandLine -like '*${esc(DIR)}*') -and $_.Name -ne 'powershell.exe' } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`;
  try {
    // A time limit (issue #97): without it a stuck WMI query holds the job with no line in the log.
    return execFileSync('powershell', ['-NoProfile', '-Command', q], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
    })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (e) {
    console.log(`      the list of leftover processes failed (${e && e.code ? e.code : e})`);
    return [];
  }
}

/** The check runs at most this long; then spawnSync kills it (issue #97: the timeout does fire, a held pipe included). */
const CHECK_MS = 300000;
/** Starts the watcher of one check (test/golden/watch-ported.cjs): silent in the normal time, then it reports. */
function watch(label) {
  return spawn(process.execPath, [path.join(__dirname, 'watch-ported.cjs')], {
    env: {
      ...process.env,
      PORTED_WATCH_PARENT: String(process.pid),
      PORTED_WATCH_LABEL: label,
      PORTED_WATCH_WORK: work,
      PORTED_WATCH_DIR: DIR,
    },
    stdio: ['ignore', 'inherit', 'inherit'],
    windowsHide: true,
  });
}

// Checks marked 'ru' find the app window by its Russian title (the Projects window). The app takes its language from the
// system, so on a machine with another UI language they cannot pass and are skipped, loudly. GitHub runners are English.
// [kermach-next] The window checks start Electron with --lang=ru (app.getLocale() follows the switch), so the system
// language no longer matters; the probe runs the same way and stays as a guard.
const probe = spawnSync(electron, ['--lang=ru', path.join(__dirname, 'locale-probe.cjs')], {
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE')),
  encoding: 'utf8',
  timeout: 60000,
  windowsHide: true,
});
const russian = probe.status === 0;
console.log(
  `UI language: ${String(probe.stdout || '').trim() || 'unknown'} -> window checks ${russian ? 'run' : 'are skipped'}`,
);

/** Quarantined checks: "name/entry" → reason. A check that is not listed is never retried. */
const QUARANTINE = new Map(
  JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'quarantine.json'), 'utf8')).ported.map((q) => [
    q.id,
    q.reason,
  ]),
);
/** @type {Set<string>} */
const retried = new Set();
let failed = 0;
let skipped = 0;
for (const row of todo) {
  const [name, runtime, entry, needs, screen] = row;
  const id = idOf(row);
  if (screen === 'wide' && process.env.GITHUB_ACTIONS) {
    skipped++;
    console.log(`skip ${id}  needs a wide window: the runner's screen wraps the input field rule`);
    continue;
  }
  if (needs === 'ru' && !russian) {
    skipped++;
    console.log(`skip ${id}  needs a Russian UI language (window titles)`);
    continue;
  }
  const env = { ...process.env, KERMACH_CHECK_DIR: path.join(work, 'project') };
  for (const k of Object.keys(env))
    if (guard.aims(k) || /^(KERMACH|TERMINALUS)_(DATA|PIPE|CARD|CHANNEL|AUTOSTART|SOUND|HOOK_|TAB_KEY)/.test(k))
      delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  // Every check that opens the app gets the daemon of this run, t1216-launch too: the app starts the bundle by
  // itself, and a run on the oracle must not start another daemon (nor need the bundle to be built).
  env.KERMACH_DAEMON_ENTRY = DAEMON;
  // electron-node: the Electron binary as Node (node-pty built for Electron), no window.
  if (runtime === 'electron-node') env.ELECTRON_RUN_AS_NODE = '1';
  Object.assign(env, guard.childOptions(env));
  fs.mkdirSync(env.KERMACH_CHECK_DIR, { recursive: true });
  const t0 = Date.now();
  console.log(`start ${id}`);
  const watcher = watch(id);
  const r = spawnSync(
    runtime !== 'node' ? electron : process.execPath,
    argsOf(row, { dir: DIR, daemon: TAKES_DAEMON.includes(name) ? DAEMON : '' }),
    {
      cwd: path.join(DIR, name),
      env,
      encoding: 'utf8',
      timeout: CHECK_MS,
      windowsHide: true,
    },
  );
  // As a tree: the watcher may be in the middle of its PowerShell query.
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/T', '/F', '/PID', String(watcher.pid)], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30000,
    });
  else watcher.kill();
  const timedOut = Object(r.error).code === 'ETIMEDOUT';
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split(/\r?\n/);
  // Most checks write their report into result*.txt next to themselves, not to stdout: take the newest file of this run.
  let report = '';
  let newest = 0;
  for (const f of fs.readdirSync(path.join(DIR, name))) {
    if (!f.endsWith('.txt')) continue;
    const st = fs.statSync(path.join(DIR, name, f));
    if (!st.isFile() || st.mtimeMs < t0 || st.mtimeMs < newest) continue;
    const text = fs.readFileSync(path.join(DIR, name, f), 'utf8');
    if (!/^ИТОГ/m.test(text)) continue;
    newest = st.mtimeMs;
    report = text;
  }
  const lines = report ? report.trim().split(/\r?\n/) : out;
  const last = [...lines].reverse().find((l) => l.startsWith('ИТОГ')) || lines[lines.length - 1] || '';
  const ok = r.status === 0 && /ИТОГ/.test(last) && !/НЕТ|не прош|провал|сбой/i.test(last);
  const left = leftovers();
  for (const l of left)
    spawnSync('taskkill', ['/T', '/F', '/PID', l.split(' ')[0]], {
      stdio: 'ignore',
      windowsHide: true,
      timeout: 30000,
    });
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${id}  ${Math.round((Date.now() - t0) / 1000)} s  exit ${r.status}${r.signal ? ` ${r.signal}` : ''}${timedOut ? ` (timeout after ${CHECK_MS / 1000} s)` : ''}  ${last.slice(0, 160)}${left.length ? `  [left and killed: ${left.join(', ')}]` : ''}`,
  );
  if (!ok) {
    // Flake policy (plan 03 §4): a check listed in test/quarantine.json gets one more run; the second run must pass.
    if (QUARANTINE.has(id) && !retried.has(id)) {
      retried.add(id);
      todo.push(row);
      console.log(`      quarantined (${QUARANTINE.get(id)}): one retry at the end of the run`);
      continue;
    }
    failed++;
    const bad = lines.filter((l) => l.startsWith('НЕТ'));
    console.log(
      [...(bad.length ? bad : lines.slice(-12)), ...(report ? out.slice(-4) : [])]
        .map((l) => `      ${l.slice(0, 220)}`)
        .join('\n'),
    );
  }
}
try {
  fs.rmSync(work, { recursive: true, force: true });
} catch {
  // a check may still hold a file for a moment; the folder is in TEMP
}
const ran = todo.length - skipped - retried.size;
if (retried.size) console.log(`retried once (quarantine): ${[...retried].join(', ')}`);
console.log(
  failed
    ? `PORTED: FAILED (${failed} of ${ran})`
    : `PORTED: ok (${ran}${skipped ? `, skipped ${skipped}: see the skip lines above` : ''})`,
);
process.exit(failed ? 1 : 0);
