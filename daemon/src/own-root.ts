// Whether the process under a terminal root's pid is our own (t141). Between "the root is alive" and taskkill /T the pid may go to a stranger:
// node-pty closes the process handle right after the process exits (conpty.cc, SetupExitCallback), and exitCode appears in JS later.
// The check compares the start time of the process under the pid with the window from the start of pty.spawn to the moment the root pid became visible (whenPid):
// in node-pty 1.1 the root is created inside pty.spawn, in 1.2 a little later, when the output stream has connected (t909).
// As in Orca (daemon-cgroup-scope, verifyTreeKillTarget === 'own', MIT), but by start time only, not by the chain of parents.
// PowerShell (Get-Process) reads the start time: Windows 11 has no wmic. One run takes 0.4–0.85 s, so the pids
// asked for within one 20 ms ("Stop all") go in a single run.
// Migration 04 S9: the source of daemon/own-root.js (build/pack-scripts.mjs); the daemon bundle imports this file.
import { execFile } from 'node:child_process';
import path from 'node:path';

const POWERSHELL = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);
const GATHER_MS = 20;
const QUERY_MS = 3000;
/** Tolerance between the time of pty.spawn and the process start time: one clock, the difference is milliseconds. */
const SKEW_MS = 1000;
/** How long to wait for the root pid: node-pty 1.2 waits for the output stream up to 5 s (CONNECTION_TIMEOUT, windowsPtyAgent.js), plus a margin. */
const PID_WAIT_MS = 6000;
const PID_POLL_MS = 5;

/**
 * Start times of processes. pid → ms (Unix), or NaN — the process exists but its time cannot be read (another user, the system).
 * A pid missing from the answer means no such process. null — PowerShell did not answer or failed.
 */
function query(pids: number[], timeoutMs: number = QUERY_MS): Promise<Map<number, number> | null> {
  const script =
    `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | % { $s = $_.StartTime; ` +
    `if ($s) { "$($_.Id) $(([DateTimeOffset]$s).ToUnixTimeMilliseconds())" } else { "$($_.Id) -" } }; exit 0`;
  return new Promise((resolve) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: timeoutMs },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        const m = new Map();
        for (const line of String(stdout).split(/\r?\n/)) {
          const x = /^(\d+) (\d+|-)$/.exec(line.trim());
          if (x) m.set(Number(x[1]), x[2] === '-' ? NaN : Number(x[2]));
        }
        resolve(m);
      },
    );
  });
}

interface Batch {
  pids: Set<number>;
  done: Promise<Map<number, number> | null>;
}
let batch: Batch | null = null;

/** Puts a pid into the shared run: all pids asked for within one GATHER_MS. */
function batched(pid: number): Promise<Map<number, number> | null> {
  let b = batch;
  if (!b) {
    const fresh: Batch = { pids: new Set(), done: Promise.resolve(null) };
    fresh.done = new Promise((r) => setTimeout(r, GATHER_MS)).then(() => {
      batch = null;
      return query([...fresh.pids]);
    });
    batch = fresh;
    b = fresh;
  }
  b.pids.add(pid);
  return b.done;
}

/**
 * Whether the process under the pid is our own.
 * own — the start time is inside [from − SKEW_MS, to + SKEW_MS], where from..to runs from the start of pty.spawn to whenPid;
 * foreign — the process exists, its time is different or cannot be read (own children of the same user are always readable);
 * absent — no process with this pid; unknown — PowerShell did not answer.
 * @param [o] timeoutMs — a separate run (for probes)
 */
async function check(
  pid: number,
  from: number,
  to: number,
  o: { timeoutMs?: number } = {},
): Promise<{ verdict: 'own' | 'foreign' | 'absent' | 'unknown'; started?: number }> {
  const m = o.timeoutMs ? await query([pid], o.timeoutMs) : await batched(pid);
  if (!m) return { verdict: 'unknown' };
  if (!m.has(pid)) return { verdict: 'absent' };
  const started = m.get(pid) as number;
  if (Number.isNaN(started)) return { verdict: 'foreign' };
  return { verdict: started >= from - SKEW_MS && started <= to + SKEW_MS ? 'own' : 'foreign', started };
}

/**
 * The terminal root pid and the time it became visible (t909). node-pty 1.1 gives pty.pid right after spawn,
 * 1.2 only after the output stream connects: usually 25–55 ms later, longer under load.
 * The root is created before the pid is visible, so `at` is the upper bound of the check window. If the terminal exited without a pid, or
 * the pid did not appear within maxMs, the pid is 0.
 * @param p the node-pty terminal
 */
function whenPid(
  p: { pid: number; onExit: (cb: () => void) => { dispose: () => void } },
  maxMs: number = PID_WAIT_MS,
): Promise<{ pid: number; at: number }> {
  if (p.pid) return Promise.resolve({ pid: p.pid, at: Date.now() });
  return new Promise((resolve) => {
    const t0 = Date.now();
    let exited = false;
    const sub = p.onExit(() => {
      exited = true;
    });
    const tick = () => {
      if (p.pid || exited || Date.now() - t0 >= maxMs) {
        try {
          sub.dispose();
        } catch {}
        resolve({ pid: p.pid || 0, at: Date.now() });
        return;
      }
      setTimeout(tick, PID_POLL_MS);
    };
    tick();
  });
}

export { check, query, whenPid, SKEW_MS, QUERY_MS, PID_WAIT_MS };
