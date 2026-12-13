// kermach-transcript: the probe of the automation-run doubles (sessions/probe-automation.cjs), part 4 of S3. Green when
//   - every start of the app's own program with --automation (Run now, the catch-up) is recorded with double: true,
//     and there are at least two of them;
//   - no process of the app's own program with --automation appeared in the process table while the probe ran;
//   - no schtasks or reg ran for real (every such start recorded is doubled), and the scheduling reached the fake
//     schtasks of KERMACH_SCHTASKS with /Create;
//   - the run exited 0 and left nothing alive.
// Before the session the watch must see a control process of its own (control below), so a clean watch means something.
//   node test/transcripts/probe-automation.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { runSession } = require('./session.cjs');

const ELECTRON = String(require(path.join(__dirname, '..', '..', 'node_modules', 'electron'))).toLowerCase();
const PS = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);
const QUERY =
  "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--automation*' -or $_.CommandLine -like '*--browser-login*' } | ForEach-Object { \"$($_.ProcessId)|$($_.ExecutablePath)|$($_.CommandLine)\" }";

/** The processes with --automation or --browser-login whose program is this tree's electron. */
const look = () =>
  new Promise((resolve) => {
    execFile(
      PS,
      ['-NoProfile', '-NonInteractive', '-Command', QUERY],
      { windowsHide: true, timeout: 20000 },
      (err, out) => {
        const rows = String(out || '')
          .split(/\r?\n/)
          .filter(Boolean)
          .filter((l) => String(l.split('|')[1] || '').toLowerCase() === ELECTRON);
        resolve(rows);
      },
    );
  });

/**
 * The control of the watch: this tree's electron as plain node (no window, no app) with `--automation control` in its
 * command line, for up to 15 s. The watch must see it, or a clean watch below proves nothing. Killed by its pid.
 * @returns {Promise<string>} what is wrong, '' when the watch saw it
 */
async function control() {
  const { spawn } = require('child_process');
  const c = spawn(ELECTRON, ['-e', 'setTimeout(() => {}, 15000)', '--', '--automation', 'control'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    stdio: 'ignore',
  });
  const until = Date.now() + 12000;
  let saw = false;
  while (!saw && Date.now() < until) saw = (await look()).some((l) => l.startsWith(`${c.pid}|`));
  await new Promise((r) => execFile('taskkill', ['/T', '/F', '/PID', String(c.pid)], { windowsHide: true }, () => r()));
  const gone = !(await look()).some((l) => l.startsWith(`${c.pid}|`));
  process.stdout.write(
    `  control: pid ${c.pid} ${saw ? 'seen' : 'NOT seen'} by the watch, ${gone ? 'gone' : 'STILL ALIVE'}\n`,
  );
  return saw && gone ? '' : `the watch control failed (seen ${saw}, gone ${gone})`;
}

(async () => {
  const controlBad = await control();
  if (controlBad) {
    process.stdout.write(`PROBE-AUTOMATION: RED — ${controlBad}\n`);
    process.exit(1);
  }
  let running = true;
  const seen = [];
  const watcher = (async () => {
    while (running) {
      seen.push(...(await look()));
      await new Promise((r) => setTimeout(r, 300));
    }
  })();
  const run = await runSession('probe-automation', {
    appRoot: path.join(__dirname, '..', '..'),
    keep: true,
    log: (s) => process.stdout.write(`  ${s}\n`),
  });
  running = false;
  await watcher;
  const recs = run.launches.flatMap((l) => l.records);
  const edges = recs.filter((r) => r.k === 'edge' && Array.isArray(r.args));
  const children = edges.filter((e) => e.args.some((a) => /^--automation|^--browser-login$/.test(String(a))));
  for (const e of children) process.stdout.write(`  child: ${JSON.stringify(e)}\n`);
  const realTasks = edges.filter((e) => /(^|[\\/])(schtasks|reg)(\.exe)?$/i.test(String(e.file)) && e.double !== true);
  let calls = [];
  try {
    calls = fs
      .readFileSync(path.join(run.base, 'data', 'fake-schtasks', 'calls.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l).args);
  } catch {
    // no call reached the fake
  }
  for (const c of calls) process.stdout.write(`  fake schtasks: ${JSON.stringify(c)}\n`);
  const errors = recs.filter((r) => r.k === 'error');
  const bad = [];
  if (errors.length) bad.push(`errors: ${JSON.stringify(errors)}`);
  if (children.length < 2)
    bad.push(`${children.length} --automation starts recorded, 2 expected (Run now, the catch-up)`);
  if (children.some((e) => e.double !== true)) bad.push('an --automation start was not doubled');
  if (seen.length) bad.push(`an --automation process ran: ${[...new Set(seen)].join('; ')}`);
  if (realTasks.length) bad.push(`schtasks or reg ran for real: ${JSON.stringify(realTasks)}`);
  if (!calls.some((c) => String(c[0]).toLowerCase() === '/create')) bad.push('no /Create reached the fake schtasks');
  if (run.leftovers.length) bad.push(`left alive: ${run.leftovers.join(', ')}`);
  if (run.launches.some((l) => l.code !== 0)) bad.push(`exit codes ${run.launches.map((l) => l.code).join(', ')}`);
  try {
    fs.rmSync(run.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // left for a look
  }
  process.stdout.write(bad.length ? `PROBE-AUTOMATION: RED — ${bad.join('; ')}\n` : 'PROBE-AUTOMATION: green\n');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  process.stdout.write(`PROBE-AUTOMATION: RED — ${(e && e.stack) || e}\n`);
  process.exit(1);
});
