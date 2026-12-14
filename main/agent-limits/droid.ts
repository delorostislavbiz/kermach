// Droid limits (Factory, t1738): GET https://api.factory.ai/api/billing/limits with "Authorization: Bearer <key>".
// Reply shape from CodexBar, Sources/CodexBarCore/Providers/Factory/FactoryStatusProbe.swift (read 08.11.2026):
//   { usesTokenRateLimitsBilling, limits: { standard: { fiveHour, weekly, monthly }, core? }, extraUsageBalanceCents, … },
//   a window is { usedPercent (0-100), windowEnd (s, ms or ISO), secondsRemaining }.
// Key: the variable FACTORY_API_KEY, then the line FACTORY_API_KEY=… in ~\.factory\.env (as in CodexBar). The file is only read.
// droid's own login (~\.factory\auth.v2.keyring) is encrypted and we do not open it; without a key there is no row (not_logged_in).
// o.baseUrl and o.home are only for the probe spikes\t1738-droid-cc-zcode; index.js does not pass them.
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { findProgram } from '../find-program.ts';
import type { AgentWindow } from './index.ts';

export const id = 'droid';
export const title = 'Droid';
export const kinds = ['agent:droid'];

const BASE = 'https://api.factory.ai';

const num = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())
      ? Number(v)
      : null;

/** The window's reset time in Unix seconds, or null. @param now ms */
function resetOf(w: any, now: number) {
  const left = num(w.secondsRemaining);
  if (left !== null && left > 0) return Math.round(now / 1000 + left);
  const v = w.windowEnd;
  if (v == null) return null;
  const n = num(v);
  const s = n !== null ? (n > 1e12 ? n / 1000 : n) : Date.parse(String(v)) / 1000;
  return Number.isFinite(s) && s * 1000 > now ? Math.round(s) : null;
}

/**
 * Windows from the billing/limits reply. A pure function, run by the probe.
 * @param now ms
 */
export function parse(j: any, now: number = Date.now()): AgentWindow[] {
  const std = j && j.limits && j.limits.standard;
  if (!std || typeof std !== 'object') return [];
  const out: AgentWindow[] = [];
  for (const [key, name] of [
    ['fiveHour', 'five_hour'],
    ['weekly', 'seven_day'],
    ['monthly', 'month'],
  ] as const) {
    const w = std[key];
    const used = w && num(w.usedPercent);
    if (used === null || used === undefined) continue;
    out.push({
      name,
      used_percentage: Math.max(0, Math.min(100, Math.round(used * 10) / 10)),
      resets_at: resetOf(w, now),
    });
  }
  return out;
}

/** The Factory key: the variable, then ~\.factory\.env. Does not throw. */
export function keyOf(env: NodeJS.ProcessEnv, home: string): string | null {
  if (env.FACTORY_API_KEY && env.FACTORY_API_KEY.trim()) return env.FACTORY_API_KEY.trim();
  let text = '';
  try {
    text = fs.readFileSync(path.join(home, '.factory', '.env'), 'utf8');
  } catch {
    return null;
  }
  const m = /^\s*(?:export\s+)?FACTORY_API_KEY\s*=\s*["']?([^"'\r\n#]+)/m.exec(text);
  return m ? m[1]!.trim() || null : null;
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
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}`, 'x-factory-client': 'web-app' },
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
  baseUrl = BASE,
  home,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
  baseUrl?: string;
  home?: string;
}) {
  const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });
  if (!findProgram('droid', env)) return none('not_installed', 'Droid не установлен');
  const key = keyOf(env, home || env.USERPROFILE || env.HOME || (require('os') as typeof import('node:os')).homedir());
  if (!key) return none('not_logged_in', 'нет ключа FACTORY_API_KEY');
  const r = await getJson(`${baseUrl}/api/billing/limits`, key, timeoutMs, signal);
  if (r.stopped) return none('stopped', 'чтение прервано');
  if (r.timedOut) return none('timeout', `сервер Factory не ответил за ${Math.round(timeoutMs / 1000)} с`);
  if (r.http === 0) return none('network', `сервер Factory недоступен (${r.error})`);
  if (r.http === 401 || r.http === 403) return none('unauthorized', `сервер Factory не принял ключ (HTTP ${r.http})`);
  if (r.http !== 200) return none('http', `сервер Factory ответил HTTP ${r.http}`);
  if (r.json === undefined) return none('bad_json', 'сервер Factory вернул не JSON');
  if (r.json && r.json.usesTokenRateLimitsBilling === false)
    return none('no_plan', 'у аккаунта Factory нет лимитов по окнам (старый тариф)');
  const windows = parse(r.json);
  if (!windows.length) {
    const keys = r.json && typeof r.json === 'object' ? Object.keys(r.json).slice(0, 12).join(', ') : typeof r.json;
    return none('bad_json', `в ответе Factory нет окон лимита; поля: ${keys}`);
  }
  return { status: 'ok', windows, reason: null, message: null };
}
