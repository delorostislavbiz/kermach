// ZCode limits (GLM Coding Plan, t1738): GET https://api.z.ai/api/monitor/usage/quota/limit with "Authorization: Bearer <Z.ai key>",
// for the Chinese BigModel the same path on https://open.bigmodel.cn. Reply shape from CodexBar docs/zai.md (08.11.2026):
//   { data: { limits: [{ type: TOKENS_LIMIT | CREDIT_LIMIT | TIME_LIMIT, unit, number, percentage, usage, currentValue, remaining,
//   nextResetTime (ms) }], planName } }. The plan windows are TOKENS_LIMIT and CREDIT_LIMIT; TIME_LIMIT is the MCP limit and gets no row.
// Where ZCode keeps the key (checked 08.11.2026 by field names, without values): ~\.zcode\v2\config.json,
//   provider["builtin:zai-coding-plan"].options.apiKey (address api.z.ai) and provider["builtin:bigmodel-coding-plan"] (open.bigmodel.cn).
//   Keys of *-start-plan go to zcode.z.ai/api/v1/zcode-plan; their limit cannot be read at this address, so we skip them.
// The file is only read. o.baseUrl and o.home are only for the probe spikes\t1738-droid-cc-zcode; index.js does not pass them.
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { findProgram } from '../find-program.ts';
import type { AgentWindow } from './index.ts';

export const id = 'zcode';
export const title = 'ZCode';
export const kinds = ['agent:zcode'];

/** Providers in ZCode's config.json and their servers, in order of preference. */
const PLANS = [
  ['builtin:zai-coding-plan', 'https://api.z.ai'],
  ['builtin:bigmodel-coding-plan', 'https://open.bigmodel.cn'],
] as const;
const UNIT_MIN: Record<string, number> = {
  minute: 1,
  minutes: 1,
  hour: 60,
  hours: 60,
  day: 1440,
  days: 1440,
  week: 10080,
  weeks: 10080,
  month: 43200,
  months: 43200,
};

const num = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())
      ? Number(v)
      : null;

/** The window length in minutes when the unit is a word (HOUR, DAY…). Numeric unit codes are not documented, so null. */
function minutesOf(l: any) {
  const u = typeof l.unit === 'string' ? UNIT_MIN[l.unit.toLowerCase()] : undefined;
  const n = num(l.number);
  return u && n ? u * n : null;
}

/**
 * Windows from the quota/limit reply. A pure function, run by the probe.
 * The window name goes by length (up to 6 hours five_hour, up to 8 days seven_day, longer month); if the length is unknown, by reset time:
 * the nearest is five_hour, the next is seven_day (the plan has 5 hours and a week, the summary file of f50).
 */
export function parse(j: any): AgentWindow[] {
  const limits = j && j.data && Array.isArray(j.data.limits) ? j.data.limits : [];
  const rows = [];
  for (const l of limits) {
    if (!l || (l.type !== 'TOKENS_LIMIT' && l.type !== 'CREDIT_LIMIT')) continue;
    const total = num(l.usage);
    const cur = num(l.currentValue);
    const rem = num(l.remaining);
    let used = null;
    if (total && total > 0 && cur !== null) used = (cur / total) * 100;
    else if (total && total > 0 && rem !== null) used = ((total - rem) / total) * 100;
    else used = num(l.percentage);
    if (used === null) continue;
    const r = num(l.nextResetTime);
    rows.push({
      min: minutesOf(l),
      used: Math.max(0, Math.min(100, Math.round(used * 10) / 10)),
      reset: r === null ? null : Math.round(r > 1e12 ? r / 1000 : r),
    });
  }
  const known = rows.every((x) => x.min !== null);
  rows.sort((a, b) => (known ? (a.min as number) - (b.min as number) : (a.reset ?? Infinity) - (b.reset ?? Infinity)));
  const out: AgentWindow[] = [];
  const seen = new Set();
  rows.forEach((x, i) => {
    const name = known
      ? (x.min as number) <= 360
        ? 'five_hour'
        : (x.min as number) <= 11520
          ? 'seven_day'
          : 'month'
      : rows.length === 1
        ? 'five_hour'
        : ['five_hour', 'seven_day', 'month'][i] || `limit_${i}`;
    if (seen.has(name)) return;
    seen.add(name);
    out.push({ name, used_percentage: x.used, resets_at: x.reset });
  });
  return out;
}

/** The plan key from ZCode's config.json. Does not throw. */
export function keyOf(home: string): { key: string; base: string } | null | 'no_file' {
  let j;
  try {
    j = JSON.parse(fs.readFileSync(path.join(home, '.zcode', 'v2', 'config.json'), 'utf8'));
  } catch {
    return 'no_file';
  }
  const prov = (j && j.provider) || {};
  for (const [id, base] of PLANS) {
    const k = prov[id] && prov[id].options && prov[id].options.apiKey;
    if (typeof k === 'string' && k.trim()) return { key: k.trim(), base };
  }
  return null;
}

/**
 * GET JSON with a timeout. Does not throw. The result holds neither the key nor the response body, only the status code and the parsed JSON.
 */
async function getJson(
  url: string,
  key: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ http: number; json?: any; error?: string; timedOut?: boolean; stopped?: boolean }> {
  const c = new AbortController();
  let timedOut = false;
  // On Effect's clock since Migration 04 S7 (main/limits-poll.ts readTimers: MainRuntime's in the app process).
  const timer = (require('../limits-poll') as typeof import('../limits-poll.ts')).readTimers().timer(timeoutMs, () => {
    timedOut = true;
    c.abort();
  });
  const onAbort = () => c.abort();
  if (signal) {
    if (signal.aborted) c.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    // The Http adapter (main/processes.ts; MainRuntime's in the app process): the platform's fetch, unchanged.
    const r = await (require('../processes') as typeof import('../processes.ts')).httpAdapter().fetch(url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
      signal: c.signal,
    });
    const text = await r.text();
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {}
    return { http: r.status, json };
  } catch (e) {
    return {
      http: 0,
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
  timeoutMs = 30000,
  signal,
  baseUrl,
  home,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
  baseUrl?: string;
  home?: string;
}) {
  const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });
  if (!findProgram('zcode', env)) return none('not_installed', 'ZCode не установлен');
  const k = keyOf(home || env.USERPROFILE || env.HOME || (require('os') as typeof import('node:os')).homedir());
  if (!k || k === 'no_file') return none('not_logged_in', 'в ZCode нет ключа Coding Plan (Z.ai или BigModel)');
  const r = await getJson(`${baseUrl || k.base}/api/monitor/usage/quota/limit`, k.key, timeoutMs, signal);
  if (r.stopped) return none('stopped', 'чтение прервано');
  if (r.timedOut) return none('timeout', `сервер Z.ai не ответил за ${Math.round(timeoutMs / 1000)} с`);
  if (r.http === 0) return none('network', `сервер Z.ai недоступен (${r.error})`);
  if (r.http === 401 || r.http === 403) return none('unauthorized', `сервер Z.ai не принял ключ (HTTP ${r.http})`);
  if (r.http !== 200) return none('http', `сервер Z.ai ответил HTTP ${r.http}`);
  if (r.json === undefined) return none('bad_json', 'сервер Z.ai вернул не JSON');
  const windows = parse(r.json);
  if (!windows.length) {
    const keys = r.json && typeof r.json === 'object' ? Object.keys(r.json).slice(0, 12).join(', ') : typeof r.json;
    return none('bad_json', `в ответе Z.ai нет окон Coding Plan; поля: ${keys}`);
  }
  return { status: 'ok', windows, reason: null, message: null };
}
