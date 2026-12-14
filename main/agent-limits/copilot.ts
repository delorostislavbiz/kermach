// GitHub Copilot limits (t1739): GET api.github.com/copilot_internal/user - quota_snapshots and quota_reset_date
// (CodexBar docs/copilot.md, the scouting result in the summary file of spikes\f50-limits-agents, the Copilot row).
// We look for the GitHub token where the copilot CLI itself does: the variables COPILOT_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN; ~\.copilot\config.json
// (the copilot_tokens field, when there is no system store); the fallback is `gh auth token`. We do not read the Windows system store:
// a login there counts for us as "no login", no row. Files are only read; the token goes only into the request header, not into the result or the journal.
// Monthly premium requests are the 'month' window (reset quota_reset_date). Unlimited ones and chat take no row.
// The server address for probes is KERMACH_LIMITS_COPILOT_URL (spikes\t1739-copilot-oc-amp, a stand-in server).
'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../find-program.ts';
import type { AgentWindow, Run } from './index.ts';

export const id = 'copilot';
export const title = 'GitHub Copilot';
export const kinds = ['agent:copilot'];

/**
 * GET with a JSON reply. Does not throw. The helper lives here, not in its own file, because index.js treats every *.js in the folder as a provider.
 * opencode.js uses it too. The response body never reaches the error, only the status code.
 */
export function getJson(
  url: string,
  headers: Record<string, string>,
  { timeoutMs = 30000, signal }: { timeoutMs?: number | undefined; signal?: AbortSignal | undefined } = {},
): Promise<{ status: number; json?: any; error?: string; message: string }> {
  return new Promise((resolve) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      resolve({ status: 0, error: 'bad_response', message: 'неверный адрес сервера' });
      return;
    }
    let done = false;
    const end = (r: any) => {
      if (!done) {
        done = true;
        timer.cancel();
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(r);
      }
    };
    let req: import('node:http').ClientRequest;
    const onAbort = () => {
      try {
        req.destroy();
      } catch {}
      end({ status: 0, error: 'stopped', message: 'чтение прервано' });
    };
    // On Effect's clock since Migration 04 S7 (main/limits-poll.ts readTimers: MainRuntime's in the app process).
    const timer = (require('../limits-poll') as typeof import('../limits-poll.ts'))
      .readTimers()
      .timer(timeoutMs, () => {
        try {
          req.destroy();
        } catch {}
        end({
          status: 0,
          error: 'timeout',
          message: `сервер ${u.host} не ответил за ${Math.round(timeoutMs / 1000)} с`,
        });
      });
    try {
      // The Http adapter (main/processes.ts; MainRuntime's in the app process): http(s).get by the protocol, unchanged.
      req = (require('../processes') as typeof import('../processes.ts')).httpAdapter().get(u, { headers }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => {
          if (body.length < 1000000) body += d;
        });
        res.on('end', () => {
          const status = res.statusCode || 0;
          let json;
          try {
            json = body.trim() ? JSON.parse(body) : undefined;
          } catch {
            json = undefined;
          }
          end({ status, json, message: '' });
        });
        res.on('error', () => end({ status: 0, error: 'network', message: `связь с ${u.host} оборвалась` }));
      });
      req.on('error', (e) =>
        end({ status: 0, error: 'network', message: `нет связи с ${u.host}: ${(e as any).code || 'ошибка'}` }),
      );
    } catch {
      end({ status: 0, error: 'network', message: `нет связи с ${u.host}` });
      return;
    }
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

const URL_DEFAULT = 'https://api.github.com/copilot_internal/user';

/** The token from the copilot CLI's config.json (JSON with comments). */
export function tokenFromConfig(env: NodeJS.ProcessEnv): string | null {
  const home = env.COPILOT_HOME || path.join(env.USERPROFILE || env.HOME || os.homedir(), '.copilot');
  let c;
  try {
    c = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  } catch {
    return null;
  }
  const t = c && c.copilot_tokens;
  if (!t || typeof t !== 'object') return null;
  const last = c.last_logged_in_user;
  const key = last && typeof last === 'object' && last.host && last.login ? `${last.host}:${last.login}` : null;
  const v = (key && t[key]) || Object.values(t).find((x) => typeof x === 'string' && x);
  return typeof v === 'string' && v ? v : null;
}

/** Unix seconds from ISO or YYYY-MM-DD (midnight UTC). */
function resetOf(v: any) {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : v);
  return Number.isNaN(t) ? null : Math.round(t / 1000);
}

/** @param s a quota snapshot */
function usedOf(s: any) {
  if (!s || typeof s !== 'object' || s.unlimited === true) return null;
  const pr = s.percent_remaining ?? s.percentRemaining;
  if (typeof pr === 'number' && Number.isFinite(pr)) return 100 - pr;
  const ent = s.entitlement,
    rem = s.remaining;
  if (typeof ent === 'number' && ent > 0 && typeof rem === 'number') return ((ent - rem) / ent) * 100;
  return null;
}

/**
 * Windows from the copilot_internal/user reply. A pure function, run by the probe.
 */
export function parse(j: any): AgentWindow[] {
  const q = j && (j.quota_snapshots || j.quotaSnapshots);
  if (!q || typeof q !== 'object') return [];
  const reset = resetOf(j.quota_reset_date ?? j.quotaResetDate ?? j.quota_reset_date_utc);
  const out = [];
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n * 10) / 10));
  const prem = usedOf(q.premium_interactions || q.premiumInteractions);
  if (prem !== null) out.push({ name: 'month', used_percentage: clamp(prem), resets_at: reset });
  const chat = usedOf(q.chat);
  if (chat !== null) out.push({ name: 'chat', used_percentage: clamp(chat), resets_at: reset });
  return out;
}

export async function read({
  env,
  timeoutMs = 30000,
  signal,
  run,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
  run: Run;
}) {
  const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });
  if (!findProgram('copilot', env)) return none('not_installed', 'GitHub Copilot CLI не установлен');
  let token = env.COPILOT_GITHUB_TOKEN || env.GH_TOKEN || env.GITHUB_TOKEN || tokenFromConfig(env);
  if (!token) {
    const gh = findProgram('gh', env);
    if (gh) {
      const r = await run(gh, ['auth', 'token']);
      const t = String(r.stdout || '').trim();
      if (r.code === 0 && /^[A-Za-z0-9_\-]{20,}$/.test(t)) token = t;
    }
  }
  if (!token) return none('not_logged_in', 'в GitHub Copilot не выполнен вход');
  // A custom address is allowed only as local http on 127.0.0.1 (the probe); otherwise the token would go to a foreign server (t1746).
  const own = String(env.KERMACH_LIMITS_COPILOT_URL || '').trim();
  const r = await getJson(
    /^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/.test(own) ? own : URL_DEFAULT,
    {
      Authorization: `token ${token}`,
      Accept: 'application/json',
      'User-Agent': 'Kermach',
      'X-Github-Api-Version': '2025-04-01',
    },
    { timeoutMs, signal },
  );
  if (r.status === 401 || r.status === 403) return none('unauthorized', `сервер GitHub не принял вход (${r.status})`);
  if (r.error) return none(r.error, r.message);
  if (r.status !== 200) return none('bad_response', `сервер GitHub ответил ${r.status}`);
  if (r.json === undefined) return none('bad_json', 'сервер GitHub вернул не JSON');
  const windows = parse(r.json);
  if (!windows.length) {
    const keys = r.json && typeof r.json === 'object' ? Object.keys(r.json).slice(0, 12).join(', ') : typeof r.json;
    return none('bad_json', `в ответе нет квоты premium-запросов; поля: ${keys}`);
  }
  return { status: 'ok', windows, reason: null, message: null };
}
