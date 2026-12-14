// OpenCode Go limits (t1739): GET opencode.ai/zen/go/v1/usage, windows 5 hours / week / month (CodexBar docs/opencode.md,
// the summary file of spikes\f50-limits-agents). One row for OpenCode and OpenCode 2: the Go subscription is shared per account.
// Key: the variable OPENCODE_API_KEY or the OpenCode login file <XDG_DATA_HOME or ~\.local\share>\opencode\auth.json, the entry
// 'opencode-go' or 'opencode' of the form { type: 'api', key }. The file is only read; the key goes only into the request header.
// Whether OpenCode 2 writes its login into the same auth.json, we have no data (the summary file of f50); another file counts for us as "no login", no row.
// Reply shape: usage.rolling/weekly/monthly.percent and resetInSec, or rollingUsage/weeklyUsage/monthlyUsage.usagePercent.
// The server address for probes is KERMACH_LIMITS_OPENCODE_URL (spikes\t1739-copilot-oc-amp).
'use strict';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findProgram } from '../find-program.js';
import { getJson } from './copilot.ts';
import type { AgentWindow } from './index.ts';

export const id = 'opencode';
export const title = 'OpenCode Go';
export const kinds = ['agent:opencode', 'agent:opencode2'];

const URL_DEFAULT = 'https://opencode.ai/zen/go/v1/usage';

/** The path of the login file. */
export function authPath(env: NodeJS.ProcessEnv): string {
  const base = env.XDG_DATA_HOME || path.join(env.USERPROFILE || env.HOME || os.homedir(), '.local', 'share');
  return path.join(base, 'opencode', 'auth.json');
}

/** The OpenCode Go key from the login file, or null. */
function keyOf(env: NodeJS.ProcessEnv) {
  if (env.OPENCODE_API_KEY) return env.OPENCODE_API_KEY;
  let a;
  try {
    a = JSON.parse(fs.readFileSync(authPath(env), 'utf8'));
  } catch {
    return null;
  }
  for (const id of ['opencode-go', 'opencode']) {
    const e = a && a[id];
    const k = e && (e.key || e.apiKey || e.access);
    if (typeof k === 'string' && k) return k;
  }
  return null;
}

const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Windows from the /usage reply. A pure function, run by the probe.
 * @param now ms
 */
export function parse(j: any, now: number = Date.now()): AgentWindow[] {
  const out = [];
  const u = (j && (j.usage || (j.data && j.data.usage))) || j || {};
  for (const [name, a, b] of [
    ['five_hour', 'rolling', 'rollingUsage'],
    ['seven_day', 'weekly', 'weeklyUsage'],
    ['month', 'monthly', 'monthlyUsage'],
  ] as const) {
    const w = (u && (u[a] || u[b])) || (j && j[b]);
    if (!w || typeof w !== 'object') continue;
    const p = num(w.percent) ?? num(w.usagePercent) ?? num(w.usedPercent);
    if (p === null) continue;
    const inSec = num(w.resetInSec) ?? num(w.reset_in_sec);
    const at = typeof w.resetAt === 'string' ? Date.parse(w.resetAt) : NaN;
    out.push({
      name,
      used_percentage: Math.max(0, Math.min(100, Math.round(p * 10) / 10)),
      resets_at: inSec !== null ? Math.round(now / 1000 + inSec) : !Number.isNaN(at) ? Math.round(at / 1000) : null,
    });
  }
  return out;
}

export async function read({
  env,
  timeoutMs = 30000,
  signal,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
}) {
  const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });
  if (!findProgram('opencode', env) && !findProgram('opencode2', env))
    return none('not_installed', 'OpenCode не установлен');
  const key = keyOf(env);
  if (!key) return none('not_logged_in', 'в OpenCode нет ключа OpenCode Go');
  // A custom address is allowed only as local http on 127.0.0.1 (the probe); otherwise the key would go to a foreign server (t1746).
  const own = String(env.KERMACH_LIMITS_OPENCODE_URL || '').trim();
  const r = await getJson(
    /^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/.test(own) ? own : URL_DEFAULT,
    { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': 'Kermach' },
    { timeoutMs, signal },
  );
  if (r.status === 401 || r.status === 403) return none('unauthorized', `сервер OpenCode не принял ключ (${r.status})`);
  if (r.error) return none(r.error, r.message);
  if (r.status !== 200) return none('bad_response', `сервер OpenCode ответил ${r.status}`);
  if (r.json === undefined) return none('bad_json', 'сервер OpenCode вернул не JSON');
  const windows = parse(r.json);
  if (!windows.length) {
    const keys = r.json && typeof r.json === 'object' ? Object.keys(r.json).slice(0, 12).join(', ') : typeof r.json;
    return none('bad_json', `в ответе нет процента окон Go; поля: ${keys}`);
  }
  return { status: 'ok', windows, reason: null, message: null };
}
