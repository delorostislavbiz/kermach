// Codex limits for the bottom row of the window (stage 6, t43).
// Every few minutes the main process starts a hidden `codex app-server` over stdio, asks for
// account/rateLimits/read and closes it. The result is <data folder>\codex-rate-limits.json, read by the "Limits" row (t44).
// The protocol is as in Orca (ref\orca-out\main\index.js): initialize → the initialized notification → account/rateLimits/read.
// No --managed-daemon: we leave the shared Codex server alone; the app-server lives only for the read and exits when stdin ends.
// Reading the limits spends no quota and creates no conversations.
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';
import { findProgram, notFound } from './find-program.js';
import { snapshot, parseSnapshot } from './proc-table.js';

// System programs are run by full path (t802): the program's PATH may be trimmed, as the daemon's is (TASKKILL in daemon/next/infra/ProcessTree.ts).
// The process snapshot too: without it killOrphans and sweep got an empty list on a trimmed PATH and killed nothing.
// Since Migration 04 S7 the spawn and the taskkill go through the Processes adapter (main/processes.ts; MainRuntime's in the app process),
// loaded inside readOnce: the launch thread of exec-worker.js requires this file for snapshot and pickTree and never loads Effect.

export const FILE_NAME = 'codex-rate-limits.json';
/** A window is identified by its length in minutes, not by the name primary/secondary, as in Orca. The names are those of Claude's rate_limits. */
const WINDOWS: Record<number, keyof Limits> = { 300: 'five_hour', 10080: 'seven_day', 43200: 'month' };
/** Variables that must not reach Codex (the decisions file, the section on environment variables in terminals). */
const FOREIGN_ENV = /^(?!CLAUDE_CONFIG_DIR$)(CLAUDE|ANTHROPIC_|MCP_|ORCA_|ELECTRON_|CCD_)/i;
/**
 * Replies that mean "not logged in". Without a login the app-server says "codex account authentication required to read rate limits",
 * with only an API key, "chatgpt authentication required…". The rest comes from Orca's shared\codex-auth-errors.js.
 */
const AUTH_ERROR =
  /authentication required|not logged in|not signed in|sign in again|reauthenticate|could not be refreshed|refresh token|token data is not available/i;
/** Flags as in Orca, plus no update check. The app-server does not start MCP servers for this request (checked in t43). */
const ARGS = [
  '-c',
  'approval_policy=never',
  '-c',
  'features.plugins=false',
  '-c',
  'check_for_update_on_startup=false',
  '-s',
  'read-only',
  '-a',
  'never',
  'app-server',
];

/** resets_at - Unix seconds, as for Claude */
export type Window = { used_percentage: number; resets_at: number | null };
export type Limits = { five_hour?: Window; seven_day?: Window; month?: Window };
export type Reason = 'not_installed' | 'not_logged_in' | 'timeout' | 'bad_response' | 'stopped';
export type ReadResult =
  | {
      ok: true;
      rate_limits: Limits;
      extra: Record<string, Limits & { name: string | null; model: string | null }>;
      plan_type: string | null;
    }
  | { ok: false; reason: Reason; message: string };
/** A process of a snapshot (proc-table.js). */
type Proc = { pid: number; ppid: number; pgid: number; started: number; cmd: string };

/**
 * Where Codex lives: the same function as for the Codex tab (find-program.js, t71).
 * The environment is a parameter, so a probe can remove Codex from the search.
 */
export const findCodex = (env: NodeJS.ProcessEnv): { file: string; pre: string[] } | null => findProgram('codex', env);

/** The windows of one limit from the app-server reply: { five_hour, seven_day }. */
function windowsOf(limit: any): Limits {
  const out: Limits = {};
  for (const w of [limit && limit.primary, limit && limit.secondary]) {
    const key = (w && WINDOWS[w.windowDurationMins]) as keyof Limits | undefined;
    if (key && typeof w.usedPercent === 'number')
      out[key] = { used_percentage: w.usedPercent, resets_at: w.resetsAt ?? null };
  }
  return out;
}

/**
 * Kills the process tree: cmd.exe → node → codex.exe. child.kill() would kill only cmd.exe.
 * /T does not touch foreign processes here (t98): it is called only for our own live process, whose handle Node holds, so the pid cannot go to another process.
 * A foreign orphan with the same parent pid could only be older than our process, and taskkill /T does not touch those:
 * probe spikes\t71-find\taskkill-probe.txt, Windows 11 26300.
 * @param child our own live child (the adapter kills only while Node holds its handle)
 * @param log a line for main.log if taskkill failed while the root is alive (a non-zero code can be legitimate, if the root exited by itself while taskkill ran)
 */
function killTree(child: ChildProcess, log: (m: string) => void = () => {}): Promise<void> {
  const pid = child.pid as number;
  // macOS (t229): there is no taskkill, so the tree comes from a ps snapshot: members of the root's group (it is started detached) and its descendants; the shared server is left alone.
  if (process.platform !== 'win32') {
    return snapshot().then((all) => {
      for (const p of pickTree(all, pid, 0, Date.now() + 1000 * 60 * 60 * 24)) {
        try {
          process.kill(p.pid, 'SIGKILL');
        } catch {}
      }
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    });
  }
  // A timeout, as for taskkill in exec-worker.js: without it a hung taskkill would block stopping the polling and the program's exit (t480 b).
  // taskkill's text is in the console encoding and is not written to the journal: only the code.
  return (require('./processes') as typeof import('./processes.ts'))
    .processes()
    .killTree(child)
    .then((r: any) => {
      const err = r && r.err;
      if (err && child.exitCode === null && child.signalCode === null)
        log(`лимиты Codex: taskkill дерева ${pid} — ${err.killed ? 'не ответил за 10 с' : `код ${err.code}`}`);
    });
}

/** The shared Codex server: the person's own Codex uses it, so we never kill it, even if it ended up in our tree. */
const SHARED = /app-server\b.*--managed-daemon|pid-update-loop/i;

/**
 * What to kill from a snapshot: a pure function (t229). root - the root pid, from - the time before spawn, to - the root's exit or "now".
 * win32: as since t118, a child of the root is started between from and to (±50 ms), and further down no older than its parent.
 * macOS: when the root has exited its children pass to launchd (ppid 1), so they cannot be found by ppid. The root is started in a separate process group
 * (detached), so ours are the members of root's group, root's children and their descendants by ppid (those that left for their own group). ps time is to the second and rounded down:
 * the real start lies in [started, started+999], so the lower bound is from rounded down to the second, not from - 50 ms.
 * The upper bound is to + 50 ms, as on Windows. A foreign process with the root's pid appears after the root exited, that is after to;
 * within one second of to it cannot be told apart, but on a Mac pids are handed out cyclically, so a repeat within seconds is impossible.
 */
export function pickTree(
  all: Proc[],
  root: number,
  from: number,
  to: number,
  platform: NodeJS.Platform = process.platform,
): Proc[] {
  const kids = new Map<number, Proc[]>();
  for (const p of all) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid)!.push(p);
  }
  const win = platform === 'win32';
  const lo = win ? from - 50 : Math.floor(from / 1000) * 1000;
  const inWindow = (p: { started: number }) => p.started >= lo && p.started <= to + 50;
  const q = win
    ? (kids.get(root) || []).filter((p) => p.pid !== root && inWindow(p))
    : all.filter((p) => p.pid !== root && (p.pgid === root || p.ppid === root) && inWindow(p));
  const out: Proc[] = [];
  const seen = new Set<number>();
  while (q.length) {
    const p = q.shift()!;
    if (seen.has(p.pid)) continue;
    seen.add(p.pid);
    out.push(p);
    if (!win && SHARED.test(p.cmd)) continue; // on a Mac the children of the shared server belong to it, not to us
    for (const c of kids.get(p.pid) || []) if (c.pid !== root && c.started >= p.started) q.push(c);
  }
  return out.filter((p) => !SHARED.test(p.cmd));
}

/**
 * Kill what is left of our tree when the root is already gone (t118): codex.cmd exited, but a grandchild (start /b) holds the output.
 * taskkill /T must not be aimed at the pid of an exited root (t98), so the tree comes from a snapshot, by pid and start time, as in the gate:
 * a child of the root was started between our spawn and the root's exit (later, it is a child of a foreign process that received the same pid);
 * a child of the others is no older than its parent. We never search by name. Descendants of a dead intermediate process cannot be reached, as they have no live link to the root.
 * We kill with process.kill by pid right after the snapshot: the window is milliseconds, the same tolerance as in the gate.
 * @param from the time before spawn @param to the root's exit time (or now)
 * @returns the killed pids
 */
async function killOrphans(root: number, from: number, to: number): Promise<number[]> {
  const out = pickTree(await snapshot(), root, from, to);
  const killed: number[] = [];
  for (const p of out) {
    try {
      process.kill(p.pid, process.platform === 'win32' ? undefined : 'SIGKILL');
      killed.push(p.pid);
    } catch {
      /* already exited */
    }
  }
  return killed;
}

/**
 * Read the limits once. Throws no exceptions: any trouble gives { ok: false, reason, message }.
 */
export function readOnce({
  dataDir,
  env = process.env,
  cwd,
  timeoutMs = 30000,
  signal,
  log = () => {},
}: {
  dataDir: string;
  env?: NodeJS.ProcessEnv | undefined;
  cwd?: string | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
  log?: (m: string) => void;
}): Promise<ReadResult> {
  const found = findCodex(env);
  if (!found)
    return Promise.resolve({ ok: false, reason: 'not_installed', message: `Codex не найден: ${notFound(['codex'])}.` });
  const childEnv: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!FOREIGN_ENV.test(k)) childEnv[k] = v;
  // An empty working folder of our own, as in Orca: it has no .codex, so Codex does not complain about an untrusted folder.
  const dir = cwd || path.join(dataDir, 'codex-limits');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}

  // The read's timers are on Effect's clock (main/limits-poll.ts, Migration 04 S7): MainRuntime's in the app process.
  // Loaded here, not at the top: the launch thread of exec-worker.js requires this file for snapshot and pickTree and
  // never loads Effect.
  const timers = (require('./limits-poll') as typeof import('./limits-poll.ts')).readTimers();
  const wait = (ms: number) =>
    new Promise((r) => {
      timers.timer(ms, () => r(undefined));
    });
  return new Promise((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    // Time bounds for finding grandchildren that outlived the root (killOrphans).
    const spawnedAt = Date.now();
    let exitedAt = 0;
    try {
      child = (require('./processes') as typeof import('./processes.ts'))
        .processes()
        .spawn(found.file, [...found.pre, ...ARGS], {
          cwd: dir,
          env: childEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          detached: process.platform !== 'win32',
        }) as ChildProcessWithoutNullStreams;
    } catch (e) {
      resolve({ ok: false, reason: 'bad_response', message: `Codex не запустился: ${(e as any).message}` });
      return;
    }
    let done = false;
    let closed = false;
    let stdout = '';
    let stderr = '';
    let timer: { cancel: () => void } | null = null;
    const closedPromise = new Promise((r) =>
      child.once('close', (code) => {
        closed = true;
        r(code);
      }),
    );
    child.once('exit', () => {
      exitedAt = Date.now();
    });

    /** Deliver the answer once, then close the process: end stdin, after 5 s kill the tree by PID. */
    const finish = async (result: ReadResult, kill = false) => {
      if (done) return;
      done = true;
      if (timer) timer.cancel();
      if (signal) signal.removeEventListener('abort', onAbort);
      try {
        child.stdin.end();
      } catch {}
      if (!kill) await Promise.race([closedPromise, wait(5000)]);
      // Only while the root is alive (t98): after 'exit' Node closes its handle and the pid may go to a foreign process,
      // while 'close' also waits for a grandchild that holds the output (spikes\t71-find\exit-vs-close.txt).
      if (!closed && child.pid && child.exitCode === null && child.signalCode === null) {
        await killTree(child, log);
        await Promise.race([closedPromise, wait(3000)]);
      }
      // The root exited but the output is still held: a grandchild outlived the root (t118).
      if (!closed && child.pid) {
        await killOrphans(child.pid, spawnedAt, exitedAt || Date.now());
        await Promise.race([closedPromise, wait(3000)]);
      }
      resolve(result);
    };
    const onAbort = () => finish({ ok: false, reason: 'stopped', message: 'чтение прервано' }, true);
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    timer = timers.timer(timeoutMs, () =>
      finish({ ok: false, reason: 'timeout', message: `Codex не ответил за ${Math.round(timeoutMs / 1000)} с` }, true),
    );
    const tail = () =>
      stderr
        .replace(/\x1b\[[0-9;]*m/g, '')
        .trim()
        .split(/\r?\n/)
        .slice(-3)
        .join(' | ')
        .slice(0, 500);
    const send = (obj: unknown) => {
      try {
        child.stdin.write(JSON.stringify(obj) + '\n');
      } catch {}
    };

    child.on('error', (e) =>
      finish({ ok: false, reason: 'bad_response', message: `Codex не запустился: ${e.message}` }, true),
    );
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-20000);
    });
    closedPromise.then((code) => {
      const text = tail();
      finish(
        AUTH_ERROR.test(text)
          ? { ok: false, reason: 'not_logged_in', message: text }
          : {
              ok: false,
              reason: 'bad_response',
              message: `Codex закрылся раньше ответа (код ${code})${text ? `: ${text}` : ''}`,
            },
      );
    });
    child.stdout.on('data', (d) => {
      stdout += d;
      let i;
      while ((i = stdout.indexOf('\n')) !== -1) {
        const line = stdout.slice(0, i).trim();
        stdout = stdout.slice(i + 1);
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        // Notifications (configWarning, account/updated…) come without an id, so we skip them.
        if (!m || m.id == null) continue;
        if (m.id === 1) {
          if (m.error) {
            finish({
              ok: false,
              reason: 'bad_response',
              message: `initialize: ${m.error.message || JSON.stringify(m.error)}`,
            });
            return;
          }
          send({ jsonrpc: '2.0', method: 'initialized', params: {} });
          send({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read', params: {} });
        } else if (m.id === 2) {
          if (m.error) {
            const msg = String(m.error.message || JSON.stringify(m.error));
            finish({ ok: false, reason: AUTH_ERROR.test(msg) ? 'not_logged_in' : 'bad_response', message: msg });
            return;
          }
          const r = m.result || {};
          const main = r.rateLimits || {};
          const rate = windowsOf(main);
          if (!rate.five_hour && !rate.seven_day && !rate.month) {
            finish({
              ok: false,
              reason: 'bad_response',
              message: `в ответе нет окон 5 часов, недели и 30 дней: ${JSON.stringify(r).slice(0, 300)}`,
            });
            return;
          }
          // Other limits (for example Luna Reserve, base_model_inference): whether to show them is decided by t54; we put them into the file.
          const extra: Record<string, Limits & { name: string | null; model: string | null }> = {};
          for (const [id, lim] of Object.entries<any>(r.rateLimitsByLimitId || {})) {
            if (id === main.limitId || !lim) continue;
            extra[id] = { name: lim.limitName ?? null, model: lim.normalModelSlug ?? null, ...windowsOf(lim) };
          }
          finish({ ok: true, rate_limits: rate, extra, plan_type: main.planType ?? null });
          return;
        }
      }
    });
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'kermach', version: require('../package.json').version } },
    });
  });
}

/**
 * Write the result into <dataDir>\codex-rate-limits.json. On an error the earlier numbers and their time are kept.
 * The shape is as in the Claude limits file ({ ts, rate_limits }) plus the state: the "Limits" row reads both the same way.
 * The write goes through a temporary file and a rename, so a reader never sees half a file.
 */
export function save(dataDir: string, result: ReadResult, now: number = Date.now()) {
  const file = path.join(dataDir, FILE_NAME);
  let old: any = null;
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const data = result.ok
    ? {
        source: 'codex',
        status: 'ok',
        reason: null,
        message: null,
        checked_ts: now,
        ts: now,
        rate_limits: result.rate_limits,
        extra: result.extra,
        plan_type: result.plan_type,
      }
    : {
        source: 'codex',
        status: 'no_data',
        reason: result.reason,
        message: result.message,
        checked_ts: now,
        ts: (old && old.ts) || null,
        rate_limits: (old && old.rate_limits) || null,
        extra: (old && old.extra) || {},
        plan_type: (old && old.plan_type) || null,
      };
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
  return data;
}

/**
 * Polling: at once, then every intervalMs. Reads never overlap: while one runs, the next tick is skipped.
 * The journal gets only a change of state, not every read.
 */
export function start({
  dataDir,
  log = () => {},
  intervalMs = 5 * 60 * 1000,
  env,
  cwd,
  timeoutMs,
}: {
  dataDir: string;
  log?: (m: string) => void;
  intervalMs?: number;
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  timeoutMs?: number;
}): { stop: () => Promise<void>; readNow: () => Promise<ReadResult | null> } {
  let lastState: string | null = null;
  // The loop (at once, then every intervalMs, no overlap, the stop) is main/limits-poll.ts on Effect's clock since
  // Migration 04 S7: MainRuntime's in the app process.
  return (require('./limits-poll') as typeof import('./limits-poll.ts')).pollTicks().loop({
    intervalMs,
    read: (signal: AbortSignal) =>
      readOnce({ dataDir, env, cwd, timeoutMs, signal, log }).then((r) => {
        if (r.ok || r.reason !== 'stopped') {
          try {
            save(dataDir, r);
          } catch (e) {
            log(`лимиты Codex: файл не записан: ${(e as any).message}`);
          }
          const state = r.ok ? 'ok' : r.reason;
          if (state !== lastState)
            log(r.ok ? 'лимиты Codex: прочитаны' : `лимиты Codex: нет данных (${r.reason}): ${r.message}`);
          lastState = state;
        }
        return r;
      }),
  });
}

export { parseSnapshot, snapshot };
