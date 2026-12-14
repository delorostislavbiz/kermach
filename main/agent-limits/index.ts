// The shared provider of subscription limits for agents other than Claude and Codex (t1734, phase f51).
// Claude writes its limits itself (daemon\claude-statusline.js), Codex is polled by main\codex-limits.js; this module leaves both alone.
//
// HOW TO ADD A PROVIDER (the other cards of the phase write only their own file):
//   1. Put a file <agent>.ts next to this one, for example gemini.ts. It is built to <agent>.js, and index.js finds the built file by itself:
//      no edits here, in main.js or in the plugin.
//   2. The file exports { id, title, kinds, read }:
//        id     - the file name without .js; the result is stored in <data folder>\agent-limits\<id>.json;
//        title  - the label in the "Limits" row, for example "Grok: used 12 %";
//        kinds  - the agent's tab kinds ('agent:grok'): the row is shown only while the project has a live tab of this kind;
//        read(o) - one read, o = { dataDir, env, cwd, timeoutMs, signal, log, run }. Throws no exceptions, returns
//          { status: 'ok', windows: [{ name, used_percentage, resets_at }], reason: null, message: null }
//          or { status: 'no_data', windows: [], reason, message }.
//        name - 'five_hour' | 'seven_day' | 'month' (the row shows them the same way as for Codex), 'one_day' - a day (t1735, Gemini has daily
//          quotas: the row says used N % per day), or a custom name (kept in the file, not shown in the row).
//        used_percentage - the used share, 0-100; resets_at - Unix seconds or null.
//   3. reason: 'not_installed' and 'not_logged_in' mean no row at all (the agent is not installed or not logged in);
//      any other code gives "Agent: no data", and the hint text comes from the key limits.why.<id>.<reason> in the dictionaries
//      src\plugins\translate\*.json (no key: message as it is). Add the keys to all 4 dictionaries.
//   4. Start an external program through o.run(file, args): it gives a timeout, kills the tree by pid, and a clean working folder of its own.
//   5. Never: overwrite the agent's login files, or write tokens into message, the journal or the result file. message is short and
//      holds no values from the server reply (only field names); index.js also cuts out long token-like strings.
//
// Polling is as for Codex (codex-limits.start, both on main/limits-poll.ts since Migration 04 S7): at once, then no more often than every 5 minutes,
// reads never overlap, and the journal gets only a change of state. On an error the earlier numbers and their time stay in the file; only status, reason and message change.
// The off switch is the same as for Codex: KERMACH_CODEX_LIMITS=0 (the gate sets it for all probes), and separately KERMACH_AGENT_LIMITS=0.
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

export const DIR_NAME = 'agent-limits';
export const MIN_INTERVAL_MS = 5 * 60 * 1000;
/** Reasons for which the agent has no row at all. */
export const HIDDEN = new Set(['not_installed', 'not_logged_in']);
/** Variables that must not reach another agent, like FOREIGN_ENV in codex-limits. */
const FOREIGN_ENV = /^(CLAUDE|ANTHROPIC_|MCP_|ORCA_|ELECTRON_|CCD_|KERMACH_)/i;

export interface AgentWindow {
  name: string;
  used_percentage: number;
  resets_at: number | null;
}
export interface AgentRead {
  status: 'ok' | 'no_data';
  windows: AgentWindow[];
  reason: string | null;
  message: string | null;
}
export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  error?: string;
  timedOut?: boolean;
  stopped?: boolean;
}
export interface Provider {
  id: string;
  title: string;
  kinds: string[];
  read: (o: any) => Promise<AgentRead>;
}
/** A program as find-program finds it. */
export interface Prog {
  file: string;
  pre?: string[];
}
/** o.run of a provider's read. */
export type Run = (prog: Prog, args: string[]) => Promise<RunResult>;

/** Long strings that look like keys and tokens are cut out of the text for the journal and the file. */
export const scrub = (s: string): string =>
  String(s || '')
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/[A-Za-z0-9_\-+/=.]{32,}/g, '…')
    .slice(0, 400);

/** Providers: every *.js next to this file except index.js. A broken file does not take down the others. */
export function providers(log: (m: string) => void = () => {}): Provider[] {
  const out: Provider[] = [];
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(__dirname)
      .filter((f) => f.endsWith('.js') && f !== 'index.js')
      .sort();
  } catch {}
  for (const f of names) {
    try {
      const p = require(path.join(__dirname, f));
      if (p && p.id === f.slice(0, -3) && typeof p.read === 'function' && Array.isArray(p.kinds)) out.push(p);
      else log(`лимиты агентов: ${f} — не поставщик (нет id, kinds или read)`);
    } catch (e) {
      log(`лимиты агентов: ${f} не загружен: ${(e as any).message}`);
    }
  }
  return out;
}

/**
 * Kill the tree of our own live process. Only while the root is alive: the pid of an exited process may have been given to someone else (like killTree in codex-limits, t98).
 */
function killTree(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {}
    }
    return Promise.resolve();
  }
  // taskkill /T by full path with its 10 s bound: the Processes adapter (main/processes.ts, Migration 04 S7).
  return (require('../processes') as typeof import('../processes.ts'))
    .processes()
    .killTree(child)
    .then(() => {});
}

/**
 * Run the agent's program once and collect the output. Does not throw. A .cmd file is run through cmd.exe (find-program: pre).
 */
export function run(
  prog: Prog,
  args: string[],
  {
    env = process.env,
    cwd,
    timeoutMs = 30000,
    signal,
  }: { env?: NodeJS.ProcessEnv; cwd: string; timeoutMs?: number; signal?: AbortSignal | undefined },
): Promise<RunResult> {
  const childEnv: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!FOREIGN_ENV.test(k)) childEnv[k] = v;
  try {
    fs.mkdirSync(cwd, { recursive: true });
  } catch {}
  // The read's limit is on Effect's clock (main/limits-poll.ts, Migration 04 S7): MainRuntime's in the app process.
  const timers = (require('../limits-poll') as typeof import('../limits-poll.ts')).readTimers();
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = (require('../processes') as typeof import('../processes.ts'))
        .processes()
        .spawn(prog.file, [...(prog.pre || []), ...args], {
          cwd,
          env: childEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          detached: process.platform !== 'win32',
        });
    } catch (e) {
      resolve({ code: null, stdout: '', stderr: '', error: String((e as any).message || e) });
      return;
    }
    let out = '';
    let err = '';
    let done = false;
    const finish = async (extra: Partial<RunResult>) => {
      if (done) return;
      done = true;
      timer.cancel();
      if (signal) signal.removeEventListener('abort', onAbort);
      if (extra.timedOut || extra.stopped) await killTree(child);
      resolve({ code: child.exitCode, stdout: out, stderr: err, ...extra });
    };
    const onAbort = () => finish({ stopped: true });
    const timer = timers.timer(timeoutMs, () => finish({ timedOut: true }));
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    child.stdout &&
      child.stdout.on('data', (d) => {
        out = (out + d).slice(-200000);
      });
    child.stderr &&
      child.stderr.on('data', (d) => {
        err = (err + d).slice(-20000);
      });
    child.on('error', (e) => finish({ error: e.message }));
    child.on('close', (code) => finish({ code }));
  });
}

/** The agent's result file. */
const fileOf = (dataDir: string, id: string) => path.join(dataDir, DIR_NAME, `${id}.json`);

/**
 * Windows by the names of the "Limits" row: { five_hour, one_day, seven_day, month }, the same shape as rate_limits in Codex.
 */
export function rateOf(
  windows: AgentWindow[],
): Record<string, { used_percentage: number; resets_at: number | null }> | null {
  const r: Record<string, { used_percentage: number; resets_at: number | null }> = {};
  for (const w of windows || []) {
    if (/^(five_hour|one_day|seven_day|month)$/.test(w.name) && typeof w.used_percentage === 'number' && !r[w.name])
      r[w.name] = { used_percentage: w.used_percentage, resets_at: w.resets_at ?? null };
  }
  return Object.keys(r).length ? r : null;
}

/**
 * Write the result of a read. On an error the earlier numbers and their ts are kept. The write goes through a temporary file and a rename.
 */
export function save(dataDir: string, id: string, res: AgentRead, now: number = Date.now()) {
  const file = fileOf(dataDir, id);
  let old: any = null;
  try {
    old = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const ok = res.status === 'ok';
  const windows = ok ? res.windows : (old && old.windows) || [];
  const data = {
    source: id,
    status: ok ? 'ok' : 'no_data',
    reason: ok ? null : res.reason || 'bad_response',
    message: ok ? null : scrub(res.message || ''),
    checked_ts: now,
    ts: ok ? now : (old && old.ts) || null,
    windows,
    rate_limits: rateOf(windows),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
  return data;
}

/**
 * Read the result file for the "Limits" row. Does not throw: no file gives null (the agent was not polled yet, so no row), a broken file gives no_data.
 */
export function readFile(dataDir: string, id: string) {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(fileOf(dataDir, id), 'utf8'));
  } catch (e) {
    return (e as any).code === 'ENOENT'
      ? null
      : {
          source: id,
          status: 'no_data',
          reason: 'bad_file',
          message: 'файл лимитов не читается',
          checked_ts: null,
          ts: null,
          rate_limits: null,
        };
  }
  return {
    source: id,
    status: d.status === 'ok' ? 'ok' : 'no_data',
    reason: d.reason || null,
    message: d.message || null,
    checked_ts: typeof d.checked_ts === 'number' ? d.checked_ts : null,
    ts: typeof d.ts === 'number' ? d.ts : null,
    rate_limits: rateOf(Array.isArray(d.windows) ? d.windows : []),
  };
}

/**
 * One read of one provider with the shared services. A provider's exception becomes no_data and does not crash the polling.
 */
export async function readOne(
  p: Provider,
  {
    dataDir,
    env = process.env,
    timeoutMs = 30000,
    signal,
    log = () => {},
  }: {
    dataDir: string;
    env?: NodeJS.ProcessEnv | undefined;
    timeoutMs?: number | undefined;
    signal?: AbortSignal | undefined;
    log?: (m: string) => void;
  },
): Promise<AgentRead> {
  const cwd = path.join(dataDir, DIR_NAME, `${p.id}-cwd`);
  try {
    const r = await p.read({
      dataDir,
      env,
      cwd,
      timeoutMs,
      signal,
      log,
      run: (prog: Prog, args: string[]) => run(prog, args, { env, cwd, timeoutMs, signal }),
    });
    if (!r || (r.status !== 'ok' && r.status !== 'no_data'))
      return { status: 'no_data', windows: [], reason: 'bad_response', message: 'поставщик вернул не тот вид' };
    if (r.status === 'ok' && !(r.windows || []).length)
      return { status: 'no_data', windows: [], reason: 'bad_response', message: 'в ответе нет окон лимита' };
    return r;
  } catch (e) {
    return { status: 'no_data', windows: [], reason: 'bad_response', message: scrub(String((e as any).message || e)) };
  }
}

/**
 * Polling of all providers: at once, then every intervalMs (no more often than every 5 minutes). Providers go one after another and never overlap.
 */
export function start({
  dataDir,
  log = () => {},
  intervalMs = MIN_INTERVAL_MS,
  env,
  timeoutMs,
  list,
}: {
  dataDir: string;
  log?: (m: string) => void;
  intervalMs?: number;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  list?: Provider[];
}): { stop: () => Promise<void>; readNow: () => Promise<Record<string, AgentRead> | null> } {
  const all = list || providers(log);
  const lastState = new Map<string, string>();
  // The loop (at once, then every intervalMs, no overlap, the stop) is main/limits-poll.ts on Effect's clock since
  // Migration 04 S7: MainRuntime's in the app process.
  return (require('../limits-poll') as typeof import('../limits-poll.ts')).pollTicks().loop({
    intervalMs: Math.max(MIN_INTERVAL_MS, intervalMs),
    read: async (signal: AbortSignal, stopped: () => boolean) => {
      const res: Record<string, AgentRead> = {};
      for (const p of all) {
        if (stopped()) break;
        const r = await readOne(p, { dataDir, env, timeoutMs, signal, log });
        if (stopped()) break;
        res[p.id] = r;
        try {
          save(dataDir, p.id, r);
        } catch (e) {
          log(`лимиты ${p.title}: файл не записан: ${(e as any).message}`);
        }
        const state = r.status === 'ok' ? 'ok' : String(r.reason);
        if (state !== lastState.get(p.id))
          log(
            r.status === 'ok'
              ? `лимиты ${p.title}: прочитаны`
              : `лимиты ${p.title}: нет данных (${r.reason}): ${scrub(r.message || '')}`,
          );
        lastState.set(p.id, state);
      }
      return res;
    },
  });
}
