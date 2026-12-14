// The watcher of one ported check (issue #97), started by test/golden/ported.cjs next to each check and killed when the check
// ends. Silent while the check is in its normal time; past PORTED_WATCH_QUIET_MS it prints, every PORTED_WATCH_EVERY_MS, how
// long the check runs, the free memory and the processes of this run. ported.cjs is blocked in spawnSync meanwhile, so this is
// the only voice of the job: on 14.12.2026 two hung ported jobs (runs 352 and 335) lost their log, and only the live log was
// seen. It writes to the job's stdout directly (inherited) and exits by itself when ported.cjs is gone.
// The paths come in the environment, not on the command line: ported.cjs finds the leftovers of a check by their command line.
'use strict';
const os = require('os');
const { execFileSync } = require('child_process');

const { PORTED_WATCH_PARENT, PORTED_WATCH_LABEL, PORTED_WATCH_WORK, PORTED_WATCH_DIR } = process.env;
const QUIET = Number(process.env.PORTED_WATCH_QUIET_MS || 120000);
const EVERY = Number(process.env.PORTED_WATCH_EVERY_MS || 30000);
const t0 = Date.now();
let last = 0;

/** The processes whose command line names the work folder or the ported folder, as leftovers() of ported.cjs finds them. */
function processes() {
  if (process.platform !== 'win32') return '';
  const esc = (s) => String(s).replace(/'/g, "''");
  const q = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.ProcessId -ne ${Number(PORTED_WATCH_PARENT)} -and $_.CommandLine -and ($_.CommandLine -like '*${esc(PORTED_WATCH_WORK)}*' -or $_.CommandLine -like '*${esc(PORTED_WATCH_DIR)}*') -and $_.Name -ne 'powershell.exe' } | ForEach-Object { "$($_.ProcessId) $($_.Name) $([int]($_.WorkingSetSize / 1MB)) MB" }`;
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', q], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
    });
    return out.split(/\r?\n/).filter(Boolean).join(', ') || 'none';
  } catch (e) {
    return `the process list failed (${e && e.code ? e.code : e})`;
  }
}

setInterval(() => {
  try {
    process.kill(Number(PORTED_WATCH_PARENT), 0);
  } catch {
    process.exit(0);
  }
  const ran = Date.now() - t0;
  if (ran < QUIET || Date.now() - last < EVERY) return;
  last = Date.now();
  const free = Math.round(os.freemem() / 1048576);
  const total = Math.round(os.totalmem() / 1048576);
  process.stdout.write(
    `      still running ${PORTED_WATCH_LABEL}  ${Math.round(ran / 1000)} s  free memory ${free} of ${total} MB  processes: ${processes()}\n`,
  );
}, 1000);
