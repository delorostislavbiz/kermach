// The process table (t1189): one for everyone. Before, codex-limits.js and stop-all.js each kept their own copy, and a fix in one drifted from the other.
// Pid, parent, group (macOS only), start time (ms), command. It is asynchronous, so the main process does not freeze.
import path from 'node:path';
import { execFile } from 'node:child_process';

// powershell by full path (t802): the program's PATH may be trimmed, as the daemon's is. Without it the snapshot is empty on a trimmed PATH.
const POWERSHELL = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);
const PS_COMMAND =
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds())|$($_.CommandLine)" }';
const MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};
/** The default timeout, ms. */
const DEFAULT_MS = 20000;

/** pgid is 0 on Windows */
export interface Proc {
  pid: number;
  ppid: number;
  pgid: number;
  started: number;
  cmd: string;
}

/**
 * Parsing a process snapshot: a pure function, the branch is set by a parameter (t229; on Windows the macOS branch is tested).
 * win32: lines "pid|parent|Unix ms|command" from powershell. Otherwise the output of `LC_ALL=C ps -axo pid=,ppid=,pgid=,lstart=,command=`,
 * where the start time lstart looks like "Mon Oct  5 22:10:00 2026", local, with one-second precision (ms are rounded down).
 */
export function parseSnapshot(text: string, platform: NodeJS.Platform = process.platform): Proc[] {
  const lines = String(text).split(/\r?\n/);
  if (platform === 'win32') {
    return lines
      .map((l) => /^(\d+)\|(\d+)\|(\d+)\|(.*)$/.exec(l))
      .filter((m): m is RegExpExecArray => Boolean(m))
      .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), pgid: 0, started: Number(m[3]), cmd: m[4]! }));
  }
  const out: Proc[] = [];
  for (const l of lines) {
    const m =
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+[A-Z][a-z]{2}\s+([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d\d):(\d\d):(\d\d)\s+(\d{4})\s+(.*)$/.exec(
        l,
      );
    if (!m || !(m[4]! in MONTHS)) continue;
    const started = new Date(
      Number(m[9]),
      MONTHS[m[4]!]!,
      Number(m[5]),
      Number(m[6]),
      Number(m[7]),
      Number(m[8]),
    ).getTime();
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), started, cmd: m[10]! });
  }
  return out;
}

/**
 * A process snapshot. A failure or a timeout gives an empty list.
 * @param ms the timeout, ms
 */
export function snapshot(ms: number = DEFAULT_MS): Promise<Proc[]> {
  if (process.platform !== 'win32') {
    return new Promise((resolve) =>
      execFile(
        'ps',
        ['-axo', 'pid=,ppid=,pgid=,lstart=,command='],
        { encoding: 'utf8', timeout: ms, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } },
        (err, out) => resolve(err ? [] : parseSnapshot(out, process.platform)),
      ),
    );
  }
  return new Promise((resolve) =>
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-Command', PS_COMMAND],
      { encoding: 'utf8', windowsHide: true, timeout: ms, maxBuffer: 64 * 1024 * 1024 },
      (err, out) => {
        if (err) return resolve([]);
        resolve(parseSnapshot(out, 'win32'));
      },
    ),
  );
}
