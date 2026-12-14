// Gemini limits (t1735): the Code Assist server, as in Orca 1.4.215 and CodexBar (the summary file of spikes\f50-limits-agents, [O1], [C-gem]).
//   1) POST https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist - find the Code Assist project (cloudaicompanionProject);
//   2) POST …/v1internal:retrieveUserQuota { project } - quotas per model: buckets[{ modelId, remainingFraction, resetTime }].
// The token is access_token from ~\.gemini\oauth_creds.json. The file is only read: we neither write it nor refresh the token (a refresh rewrites the file,
// and in Orca that risks breaking Gemini's own login). An expired token or a 401/403 reply means "no data: log in to Gemini".
// The token never reaches message or the journal: only status codes and field names go into texts.
// Windows: Gemini has daily quotas per model. The main model (pro) gives the shared daily window 'one_day' (the bar shows it), plus every model
// under its own name 'day:<model>' (kept in the summary file, not shown in the bar).
// The server address for probes is KERMACH_GEMINI_API (a stand-in server); by default the real one.
'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../find-program.ts';
import type { AgentWindow } from './index.ts';

export const id = 'gemini';
export const title = 'Gemini';
export const kinds = ['agent:gemini'];

const API = 'https://cloudcode-pa.googleapis.com/v1internal';

const num = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && /^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v.trim())
      ? Number(v)
      : null;

/**
 * Windows from the retrieveUserQuota reply. A pure function for the probe. A bucket without remainingFraction is skipped.
 */
export function parse(j: any): AgentWindow[] {
  const buckets = j && Array.isArray(j.buckets) ? j.buckets : [];
  const byName = new Map<string, AgentWindow>();
  for (const b of buckets) {
    if (!b || typeof b !== 'object') continue;
    const left = num(b.remainingFraction);
    if (left === null) continue;
    const model = String(b.modelId || 'all')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .slice(0, 60);
    const t = b.resetTime ? Date.parse(String(b.resetTime)) : NaN;
    const w = {
      name: `day:${model}`,
      used_percentage: Math.max(0, Math.min(100, Math.round((1 - left) * 1000) / 10)),
      resets_at: Number.isNaN(t) ? null : Math.round(t / 1000),
    };
    // One model in several buckets (token kinds): take the most used one.
    const old = byName.get(w.name);
    if (!old || w.used_percentage > old.used_percentage) byName.set(w.name, w);
  }
  const list = [...byName.values()].sort((a, b) => b.used_percentage - a.used_percentage);
  // The main model is the most used among pro (no pro: the most used overall); its window becomes the shared daily 'one_day' for the bar.
  const main = list.find((w) => /pro/i.test(w.name)) || list[0];
  return main ? [{ ...main, name: 'one_day' }, ...list] : list;
}

/**
 * POST JSON with the token. Does not throw.
 */
async function post(
  url: string,
  token: string,
  body: any,
  { timeoutMs = 30000, signal }: { timeoutMs?: number | undefined; signal?: AbortSignal | undefined },
): Promise<{ status: number; json: any; error?: string; timedOut?: boolean; stopped?: boolean }> {
  const ctrl = new AbortController();
  let timedOut = false;
  // On Effect's clock since Migration 04 S7 (main/limits-poll.ts readTimers: MainRuntime's in the app process).
  const timer = (require('../limits-poll') as typeof import('../limits-poll.ts')).readTimers().timer(timeoutMs, () => {
    timedOut = true;
    ctrl.abort();
  });
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    // The Http adapter (main/processes.ts; MainRuntime's in the app process): the platform's fetch, unchanged.
    const r = await (require('../processes') as typeof import('../processes.ts')).httpAdapter().fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    return { status: r.status, json };
  } catch (e) {
    return {
      status: 0,
      json: undefined,
      timedOut,
      stopped: !timedOut && !!(signal && signal.aborted),
      error: String((e as any).name || 'error'),
    };
  } finally {
    timer.cancel();
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export async function read({
  env,
  timeoutMs,
  signal,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
}) {
  const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });
  if (!findProgram('gemini', env)) return none('not_installed', 'Gemini не установлен');
  const file = path.join(env.USERPROFILE || env.HOME || os.homedir(), '.gemini', 'oauth_creds.json');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return (e as any).code === 'ENOENT'
      ? none('not_logged_in', 'в Gemini не выполнен вход через Google')
      : none('bad_file', 'файл входа Gemini не читается');
  }
  let creds: any;
  try {
    creds = JSON.parse(text);
  } catch {
    return none('bad_file', 'файл входа Gemini — не JSON');
  }
  const token = creds && typeof creds.access_token === 'string' ? creds.access_token : '';
  if (!token) return none('not_logged_in', 'в файле входа Gemini нет access_token');
  const exp = num(creds.expiry_date);
  if (exp !== null && exp <= Date.now())
    return none('expired', 'нет данных: войдите в Gemini (токен входа истёк, Kermach его не обновляет)');
  // A custom address is allowed only as local http on 127.0.0.1 (the probe); otherwise the login token would go to a foreign server (t1746).
  const own = String(env.KERMACH_GEMINI_API || '').trim();
  const api = (/^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/.test(own) ? own : API).replace(/\/+$/, '');
  const fail = (r: { status: number; error?: string; timedOut?: boolean; stopped?: boolean }, what: string) => {
    if (r.stopped) return none('stopped', 'чтение прервано');
    if (r.timedOut) return none('timeout', `${what}: сервер не ответил вовремя`);
    if (r.status === 401 || r.status === 403)
      return none('expired', `нет данных: войдите в Gemini (${what}: сервер ответил ${r.status})`);
    if (!r.status) return none('network', `${what}: нет связи с сервером (${r.error || 'error'})`);
    return none('bad_response', `${what}: сервер ответил ${r.status}`);
  };
  const load = await post(
    `${api}:loadCodeAssist`,
    token,
    { metadata: { ideType: 'GEMINI_CLI', pluginType: 'GEMINI' } },
    { timeoutMs, signal },
  );
  if (load.status !== 200) return fail(load, 'loadCodeAssist');
  const pj = load.json && load.json.cloudaicompanionProject;
  const project = typeof pj === 'string' ? pj : pj && typeof pj.id === 'string' ? pj.id : '';
  const q = await post(`${api}:retrieveUserQuota`, token, project ? { project } : {}, { timeoutMs, signal });
  if (q.status !== 200) return fail(q, 'retrieveUserQuota');
  if (!q.json || typeof q.json !== 'object') return none('bad_json', 'retrieveUserQuota вернул не JSON');
  const windows = parse(q.json);
  if (!windows.length)
    return none(
      'bad_json',
      `в ответе retrieveUserQuota нет квот; поля: ${Object.keys(q.json).slice(0, 12).join(', ') || 'нет'}`,
    );
  return { status: 'ok', windows, reason: null, message: null };
}
