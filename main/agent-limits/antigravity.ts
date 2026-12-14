// Antigravity limits (t1737): the local server of agy itself, LanguageServerService/RetrieveUserQuotaSummary (the summary file of f50, [C-agy] CodexBar).
// Checked in agy.exe 1.5.2 (strings in the program file, 08.11.2026): the server is built into agy.exe, launch flags csrf_token,
// extension_server_port, extension_server_csrf_token; header x-codeium-csrf-token; package language_server_pb, service LanguageServerService;
// the reply holds BucketInfo with a Remaining field (remainingFraction) and a reset time. We have no real server reply (agy was never run),
// so parsing is tolerant and goes by field names, like grok.js.
// Order: agy not installed - no row; no agy process with csrf_token - "no data: the agy server is not running";
// otherwise POST to 127.0.0.1:<port> (the port from the launch line, else the process's ports from netstat), https with a self-signed certificate, then http.
// The token is taken from the process launch line and goes only into the request header: not into message, the journal or a file.
// We never open agy's login files.
'use strict';

import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { findProgram } from '../find-program.js';
import type { AgentRead, AgentWindow, Run } from './index.ts';

export const id = 'antigravity';
export const title = 'Antigravity';
export const kinds = ['agent:antigravity'];

export const METHOD = '/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary';
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

const num = (v: any) =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())
      ? Number(v)
      : null;

/**
 * Token and ports from the launch line: --csrf_token X, --csrf_token=X, --extension_server_port N, --*_port N.
 */
export function parseCmdline(cmd: string): { token: string | null; ports: number[] } {
  const s = String(cmd || '');
  const m = s.match(/--csrf_token(?:=|\s+)("?)([^\s"]+)\1/);
  const ports: number[] = [];
  for (const p of s.matchAll(/--([a-z_]*server_port)(?:=|\s+)(\d{2,5})/g)) {
    const n = Number(p[2]);
    // The server's own port goes first, the extension port last.
    if (n > 0 && n < 65536 && !ports.includes(n)) {
      if (p[1] === 'extension_server_port') ports.push(n);
      else ports.unshift(n);
    }
  }
  return { token: m ? m[2]! : null, ports };
}

/** The window name, from its name or length. */
function nameOf(s: string) {
  const t = String(s || '').toLowerCase();
  if (/(^|[^0-9])5\s*h|five|hour|session|300\s*min|18000/.test(t)) return 'five_hour';
  if (/week|7\s*d|seven|10080|604800/.test(t)) return 'seven_day';
  if (/month|30\s*d|43200|2592000/.test(t)) return 'month';
  return t.replace(/[^a-z0-9_]+/g, '_').slice(0, 40) || 'limit';
}

/** Reset time: an ISO string, a number (s or ms), or a Timestamp object { seconds }. */
function resetOf(o: any): number | null {
  for (const k of ['resetTime', 'reset_time', 'resetsAt', 'resets_at', 'resetAt', 'nextResetTime', 'refreshTime']) {
    const v = o[k];
    if (v == null) continue;
    if (typeof v === 'object' && num(v.seconds) !== null) return Math.round(num(v.seconds) as number);
    const n = num(v);
    if (n !== null) return Math.round(n > 1e12 ? n / 1000 : n);
    const t = Date.parse(String(v));
    if (!Number.isNaN(t)) return Math.round(t / 1000);
  }
  return null;
}

/** The used percentage, or null. */
function usedOf(o: any) {
  const rem = o.remaining && typeof o.remaining === 'object' ? o.remaining : o;
  for (const k of ['remainingFraction', 'remaining_fraction']) {
    const n = num(rem[k]);
    if (n !== null) return (1 - n) * 100;
  }
  for (const k of ['remainingPercentage', 'remaining_percentage', 'remainingPercent']) {
    const n = num(rem[k]);
    if (n !== null) return 100 - n;
  }
  for (const k of ['usedFraction', 'used_fraction']) {
    const n = num(o[k]);
    if (n !== null) return n * 100;
  }
  for (const k of ['usedPercentage', 'used_percentage', 'usedPercent']) {
    const n = num(o[k]);
    if (n !== null) return n;
  }
  return null;
}

/**
 * Windows from the RetrieveUserQuotaSummary reply. A window is an object with remainingFraction (directly or inside remaining). The name comes from the window's fields or its key.
 * Equal windows of different models: the most used one wins. A single window without a name is the five-hour one (the main AI Pro limit, [A1]).
 */
export function parse(j: any): AgentWindow[] {
  const by = new Map<string, AgentWindow>();
  const walk = (o: any, key: string, depth: number) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (Array.isArray(o)) {
      o.forEach((x) => walk(x, key, depth + 1));
      return;
    }
    const used = usedOf(o);
    if (used !== null) {
      const label =
        o.window ?? o.period ?? o.quotaWindow ?? o.windowDuration ?? o.bucketType ?? o.type ?? o.name ?? key;
      const name = nameOf(String(label ?? ''));
      const w = {
        name,
        used_percentage: Math.max(0, Math.min(100, Math.round(used * 10) / 10)),
        resets_at: resetOf(o) ?? resetOf(o.remaining || {}),
      };
      const old = by.get(name);
      if (!old || w.used_percentage > old.used_percentage) by.set(name, w);
      return;
    }
    for (const [k, v] of Object.entries(o))
      if (v && typeof v === 'object') walk(v, /^\d+$/.test(k) ? key : k, depth + 1);
  };
  walk(j, '', 0);
  const out = [...by.values()];
  if (out.length === 1 && !/^(five_hour|seven_day|month)$/.test(out[0]!.name)) out[0]!.name = 'five_hour';
  return out;
}

/**
 * One POST to the local server. Does not throw.
 */
function request({
  proto,
  port,
  token,
  timeoutMs,
  signal,
}: {
  proto: 'https' | 'http';
  port: number;
  token: string;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}): Promise<{ status: number; body: string } | { error: string }> {
  return new Promise((resolve) => {
    const lib = proto === 'https' ? https : http;
    const body = '{}';
    let done = false;
    const fin = (v: any) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    try {
      const req = lib.request(
        {
          host: '127.0.0.1',
          port,
          path: METHOD,
          method: 'POST',
          timeout: timeoutMs,
          signal,
          // agy's local server uses a self-signed certificate; the address is always 127.0.0.1.
          ...(proto === 'https' ? { rejectUnauthorized: false } : {}),
          headers: {
            'content-type': 'application/json',
            'connect-protocol-version': '1',
            'x-codeium-csrf-token': token,
            'content-length': Buffer.byteLength(body),
          },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (d) => {
            text = (text + d).slice(0, 500000);
          });
          res.on('end', () => fin({ status: res.statusCode || 0, body: text }));
          res.on('error', (e) => fin({ error: e.message }));
        },
      );
      req.on('timeout', () => {
        req.destroy(new Error('timeout'));
      });
      req.on('error', (e) => fin({ error: (e as any).code || e.message }));
      req.end(body);
    } catch (e) {
      fin({ error: String((e as any).message || e) });
    }
  });
}
export { request as _request };

/**
 * agy processes with csrf_token: PowerShell Get-CimInstance (only the pid and the launch line). Does not throw.
 * @returns null - the list could not be read
 */
async function listProcs(run: Run): Promise<{ pid: number; cmd: string }[] | null> {
  if (process.platform !== 'win32') {
    const r = await run({ file: '/bin/ps' }, ['-axo', 'pid=,command=']);
    if (r.code !== 0) return null;
    return r.stdout
      .split('\n')
      .map((l) => l.trim().match(/^(\d+)\s+(.*)$/))
      .filter(Boolean)
      .map((m) => ({ pid: Number((m as any)[1]), cmd: (m as any)[2] }))
      .filter((p) => /agy|language_server/i.test(p.cmd) && /--csrf_token/.test(p.cmd));
  }
  const ps = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script =
    "Get-CimInstance Win32_Process -Filter \"Name like 'agy%' or Name like 'language_server%'\" | Where-Object { $_.CommandLine -match '--csrf_token' } | ForEach-Object { [pscustomobject]@{ pid = $_.ProcessId; cmd = $_.CommandLine } } | ConvertTo-Json -Compress";
  const r = await run({ file: ps }, ['-NoProfile', '-NonInteractive', '-Command', script]);
  if (r.code !== 0 || r.error || r.timedOut) return null;
  const t = r.stdout.trim();
  if (!t) return [];
  try {
    const j = JSON.parse(t);
    return (Array.isArray(j) ? j : [j]).map((p) => ({ pid: Number(p.pid), cmd: String(p.cmd || '') }));
  } catch {
    return null;
  }
}

/** Ports the process listens on (netstat -ano). */
async function listPorts(run: any, pid: number): Promise<number[]> {
  if (process.platform !== 'win32') return [];
  const r = await run({ file: path.join(SYSTEM32, 'netstat.exe') }, ['-ano', '-p', 'TCP']);
  const out: number[] = [];
  for (const l of String(r.stdout || '').split(/\r?\n/)) {
    const m = l.trim().split(/\s+/);
    if (m.length >= 5 && /LISTEN/i.test(m[3]!) && Number(m[4]) === pid) {
      const port = Number(m[1]!.split(':').pop());
      if (port && !out.includes(port)) out.push(port);
    }
  }
  return out;
}

const none = (reason: string, message: string) => ({ status: 'no_data' as const, windows: [], reason, message });

/**
 * The read with replaceable parts; the probe spikes\t1737-antigravity runs it.
 */
export async function readWith(d: {
  installed: boolean;
  procs: () => Promise<{ pid: number; cmd: string }[] | null>;
  ports: (pid: number) => Promise<number[]>;
  request: typeof request;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}): Promise<AgentRead> {
  if (!d.installed) return none('not_installed', 'Antigravity не установлен');
  const list = await d.procs();
  if (list === null) return none('no_process_list', 'не удалось получить список процессов');
  const found = list.map((p) => ({ pid: p.pid, ...parseCmdline(p.cmd) })).filter((p) => p.token);
  if (!found.length) return none('no_server', 'сервер agy не запущен: запустите agy, чтобы видеть лимит');
  let last = none('no_server', 'сервер agy не отвечает');
  for (const p of found) {
    const ports = p.ports.length ? p.ports : await d.ports(p.pid);
    for (const port of ports) {
      for (const proto of ['https', 'http'] as ('https' | 'http')[]) {
        if (d.signal && d.signal.aborted) return none('stopped', 'чтение прервано');
        const r = await d.request({
          proto,
          port,
          token: p.token as string,
          timeoutMs: Math.min(d.timeoutMs || 10000, 10000),
          signal: d.signal,
        });
        if ('error' in r) {
          last = none(
            /timeout/i.test(r.error) ? 'timeout' : 'no_server',
            `сервер agy не отвечает (${String(r.error).slice(0, 40)})`,
          );
          continue;
        }
        // 401/403 comes in two kinds: the CSRF token was rejected (the body mentions csrf), or the account is not logged in (unauthenticated, sign in), in which case there is no row.
        if (r.status === 401 || r.status === 403) {
          if (
            !/csrf/i.test(r.body) &&
            /unauthenticated|not.?(signed|logged).?in|sign.?in|log.?in|auth_error/i.test(r.body)
          )
            return none('not_logged_in', 'в Antigravity не выполнен вход');
          return none('unauthorized', `сервер agy отказал (${r.status}): не принят CSRF-токен`);
        }
        if (r.status === 404) {
          last = none('no_method', 'сервер agy не знает RetrieveUserQuotaSummary (404): другая версия agy');
          continue;
        }
        if (r.status < 200 || r.status >= 300) {
          if (/unauthenticated|not.?(signed|logged).?in|auth_error|login/i.test(r.body))
            return none('not_logged_in', 'в Antigravity не выполнен вход');
          last = none('bad_response', `сервер agy ответил ${r.status}`);
          continue;
        }
        if (!r.body.trim()) return none('empty', 'сервер agy вернул пустой ответ');
        let j;
        try {
          j = JSON.parse(r.body);
        } catch {
          return none('bad_json', 'сервер agy вернул не JSON');
        }
        const windows = parse(j);
        if (!windows.length) {
          const keys = j && typeof j === 'object' ? Object.keys(j).slice(0, 12).join(', ') : typeof j;
          return none(keys ? 'bad_json' : 'empty', `в ответе agy нет remainingFraction; поля: ${keys || 'нет'}`);
        }
        return { status: 'ok' as const, windows, reason: null, message: null };
      }
    }
  }
  return last;
}

export function read({
  env,
  timeoutMs,
  signal,
  run,
}: {
  env: NodeJS.ProcessEnv;
  timeoutMs?: number;
  signal?: AbortSignal;
  run: any;
}): Promise<AgentRead> {
  return readWith({
    installed: !!findProgram('agy', env),
    procs: () => listProcs(run),
    ports: (pid) => listPorts(run, pid),
    request,
    timeoutMs,
    signal,
  });
}
