// D-019 (docs/main-design.md §6.7, Fix 1): the full stop when no client of the daemon is had. The full stop learns the
// daemon's pid only through a hello; a daemon that answers no window (a refused key, a hung hello) stayed alive, and
// the journal said «полная остановка: демона нет». Now the app's own daemon journal names the pid:
// 1. the pid of the last «слушаю …» line of DATA_DIR/logs/daemon.log (its last 64 KB; the prefix is `[pid]`,
//    daemon/next/infra/Log.ts, the line daemon/next/Daemon.ts writes once it serves);
// 2. it is ours only when that pid's command line in a process snapshot names this app's daemon entry and the process
//    started before that line (a reused pid is younger);
// 3. it is killed as killDaemon of stop-all.js kills: its tree, by pid and start time, never the shared Codex server.
// Not "the processes of the install folder": every daemon of one exe has the same command line, and test daemons with
// their own KERMACH_DATA run the same exe. The data folder's own journal tells them apart.
import fs from 'node:fs';

/** How much of the journal's end is read. */
export const LOG_TAIL_BYTES = 64 * 1024;

export interface Proc {
  readonly pid: number;
  readonly ppid: number;
  readonly started: number;
  readonly cmd: string;
}

/** The end of a file as text; '' when it cannot be read. */
export function readTail(file: string, bytes: number = LOG_TAIL_BYTES): string {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, bytes);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/** The pid and the time of the last «слушаю …» line of a daemon journal; null when there is none. */
export function lastListening(tail: string): { pid: number; at: number } | null {
  let found: { pid: number; at: number } | null = null;
  for (const line of tail.split(/\r?\n/)) {
    const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) \[(\d+)\] слушаю /.exec(line);
    if (!m) continue;
    const at = Date.parse(m[1]!);
    if (Number.isFinite(at)) found = { pid: Number(m[2]), at };
  }
  return found;
}

/** Whether a command line names the daemon entry: the path as is, case-insensitive on Windows. */
const names = (cmd: string, entry: string, platform: string): boolean =>
  platform === 'win32' ? cmd.toLowerCase().includes(entry.toLowerCase()) : cmd.includes(entry);

/**
 * The daemon of this app's data folder by its journal, checked in a process snapshot: `{ proc }` when it is ours,
 * otherwise `{ why }` — the reason for the journal line.
 */
export function ownDaemon(
  tail: string,
  snap: readonly Proc[],
  entry: string,
  platform: string = process.platform,
): { proc: Proc } | { why: string } {
  const last = lastListening(tail);
  if (!last) return { why: 'в журнале демона нет строки «слушаю»' };
  const proc = snap.find((p) => p.pid === last.pid);
  if (!proc) return { why: `процесса ${last.pid} нет в снимке процессов` };
  if (!entry || !names(proc.cmd, entry, platform)) return { why: `процесс ${last.pid} — не демон этой программы` };
  // A process that started after the line is another one with the reused pid. ps on macOS gives whole seconds.
  if (proc.started > last.at) return { why: `процесс ${last.pid} запущен позже строки журнала — номер занят другим` };
  return { proc };
}
