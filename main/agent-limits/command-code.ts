// Command Code limits (t1738): GET https://api.commandcode.ai/alpha/billing/credits and …/alpha/billing/subscriptions,
// "Authorization: Bearer <key user_…>". Reply shape from CodexBar, Providers/CommandCode/CommandCodeUsageFetcher.swift (08.11.2026):
//   credits: { credits: { monthlyCredits (the remainder), monthlyCreditsGranted, … }, windowLimits: { fiveHour, weekly } }
//     (windowLimits may also sit inside credits), a window is { cap, used, resetAt (s, ms or ISO) };
//   subscriptions: { success, data: null | { planId, status, currentPeriodEnd } } - only the month's reset time; if it fails, nothing else is affected.
// Key: the variable COMMAND_CODE_API_KEY, then ~\.commandcode\auth.json (written by `cmd login`). CodexBar does not name the field in
// auth.json, so we take the first of apiKey, api_key, key, token, accessToken, access_token. The file is only read.
// o.baseUrl and o.home are only for the probe spikes\t1738-droid-cc-zcode; index.js does not pass them.
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { findProgram } from '../find-program.ts';
import type { AgentWindow } from './index.ts';

export const id = 'command-code';
export const title = 'Command Code';
export const kinds = ['agent:command-code'];

const BASE = 'https://api.commandcode.ai';
const KEY_FIELDS = ['apiKey', 'api_key', 'key', 'token', 'accessToken', 'access_token'];

const num = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())
      ? Number(v)
      : null;

/** Time in Unix seconds: a number above 1e10 is ms, a string is ISO. */
function timeOf(v: any) {
  if (v == null) return null;
  const n = num(v);
  const s = n !== null ? (n > 1e10 ? n / 1000 : n) : Date.parse(String(v)) / 1000;
  return Number.isFinite(s) ? Math.round(s) : null;
}

const clamp = (p: number) => Math.max(0, Math.min(100, Math.round(p * 10) / 10));

/**
 * Windows from the credits and subscriptions replies. A pure function, run by the probe.
 */
export function parse(credits: any, sub?: any): AgentWindow[] {
  const out: AgentWindow[] = [];
  if (!credits || typeof credits !== 'object') return out;
  const wl = credits.windowLimits || (credits.credits && credits.credits.windowLimits) || null;
  for (const [key, name] of [
    ['fiveHour', 'five_hour'],
    ['weekly', 'seven_day'],
  ] as const) {
    const w = wl && wl[key];
    const cap = w && num(w.cap);
    if (!cap || cap <= 0) continue;
    out.push({ name, used_percentage: clamp(((num(w.used) || 0) / cap) * 100), resets_at: timeOf(w.resetAt) });
  }
  const c = credits.credits;
  const left = c && num(c.monthlyCredits);
  const granted = c && num(c.monthlyCreditsGranted);
  if (left !== null && left !== undefined && granted && granted > 0) {
    const end = sub && sub.success === true && sub.data ? timeOf(sub.data.currentPeriodEnd) : null;
    out.push({ name: 'month', used_percentage: clamp(((granted - left) / granted) * 100), resets_at: end });
  }
  return out;
}

/** The Command Code key: the variable, then auth.json. Does not throw. */
export function keyOf(env: NodeJS.ProcessEnv, home: string): string | null {
  if (env.COMMAND_CODE_API_KEY && env.COMMAND_CODE_API_KEY.trim()) return env.COMMAND_CODE_API_KEY.trim();
  let j;
  try {
    j = JSON.parse(fs.readFileSync(path.join(home, '.commandcode', 'auth.json'), 'utf8'));
  } catch {
    return null;
  }
  for (const o of [j, j && j.auth, j && j.credentials]) {
    if (!o || typeof o !== 'object') continue;
    for (const k of KEY_FIELDS) if (typeof o[k] === 'string' && o[k].trim()) return o[k].trim();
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
  if (!findProgram('command-code', env)) return none('not_installed', 'Command Code не установлен');
  const key = keyOf(env, home || env.USERPROFILE || env.HOME || (require('os') as typeof import('node:os')).homedir());
  if (!key) return none('not_logged_in', 'в Command Code не выполнен вход: нет ключа в auth.json');
  const r = await getJson(`${baseUrl}/alpha/billing/credits`, key, timeoutMs, signal);
  if (r.stopped) return none('stopped', 'чтение прервано');
  if (r.timedOut) return none('timeout', `сервер Command Code не ответил за ${Math.round(timeoutMs / 1000)} с`);
  if (r.http === 0) return none('network', `сервер Command Code недоступен (${r.error})`);
  if (r.http === 401 || r.http === 403)
    return none('unauthorized', `сервер Command Code не принял ключ (HTTP ${r.http})`);
  if (r.http !== 200) return none('http', `сервер Command Code ответил HTTP ${r.http}`);
  if (r.json === undefined) return none('bad_json', 'сервер Command Code вернул не JSON');
  // The month's reset time is a separate request; if it fails, the month stays without a time instead of becoming "no data".
  const s = await getJson(`${baseUrl}/alpha/billing/subscriptions`, key, timeoutMs, signal);
  const windows = parse(r.json, s.http === 200 ? s.json : null);
  if (!windows.length) {
    const keys = r.json && typeof r.json === 'object' ? Object.keys(r.json).slice(0, 12).join(', ') : typeof r.json;
    return none('bad_json', `в ответе Command Code нет окон лимита; поля: ${keys}`);
  }
  return { status: 'ok', windows, reason: null, message: null };
}
