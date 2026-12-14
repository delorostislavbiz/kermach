// Claude limits for the bottom row of the window (stage 6, t42).
// The file <data folder>\claude-rate-limits.json is written by the status-line wrapper (src\daemon\claude-statusline.js)
// after each model reply in a Claude tab. This module reads it. When Claude is silent the data goes stale,
// so the reply always carries the write time (ts), and the row decides what counts as an "old value" (t44).
// The shape is as in codex-limits.js: { source, status, reason, message, checked_ts, ts, rate_limits{five_hour, seven_day} }.
// We neither read nor return the Fable week (the user's decision on t54).
'use strict';
import fs from 'node:fs';
import path from 'node:path';

export const FILE_NAME = 'claude-rate-limits.json';

/** resets_at - Unix seconds */
export interface Window {
  used_percentage: number;
  resets_at: number | null;
}

export interface ClaudeLimits {
  source: 'claude';
  status: 'ok' | 'no_data';
  reason: 'no_file' | 'bad_file' | 'no_limits' | null;
  message: string | null;
  checked_ts: number | null;
  ts: number | null;
  sessionId: string;
  rate_limits: { five_hour?: Window; seven_day?: Window } | null;
}

function windowOf(w: any): Window | null {
  if (!w || typeof w.used_percentage !== 'number') return null;
  return { used_percentage: w.used_percentage, resets_at: typeof w.resets_at === 'number' ? w.resets_at : null };
}

function noData(reason: ClaudeLimits['reason'], message: string): ClaudeLimits {
  return {
    source: 'claude',
    status: 'no_data',
    reason,
    message,
    checked_ts: null,
    ts: null,
    sessionId: '',
    rate_limits: null,
  };
}

/**
 * Read the Claude limits file. Throws no exceptions: a missing file (Claude has not replied yet) or a broken one gives status no_data.
 */
export function read(dataDir: string): ClaudeLimits {
  let raw;
  try {
    raw = fs.readFileSync(path.join(dataDir, FILE_NAME), 'utf8');
  } catch {
    return noData('no_file', 'Claude ещё не отвечал: файла лимитов нет');
  }
  let d;
  try {
    d = JSON.parse(raw);
  } catch {
    return noData('bad_file', 'файл лимитов Claude не читается');
  }
  const five = windowOf(d && d.rate_limits && d.rate_limits.five_hour);
  const week = windowOf(d && d.rate_limits && d.rate_limits.seven_day);
  if (!five && !week) return noData('no_limits', 'в файле лимитов Claude нет окон 5 часов и недели');
  // A file of the old kind (t33) without ts: the write time is taken from savedAt.
  const saved = d.savedAt ? Date.parse(d.savedAt) : NaN;
  const ts = typeof d.ts === 'number' ? d.ts : Number.isFinite(saved) ? saved : null;
  return {
    source: 'claude',
    status: 'ok',
    reason: null,
    message: null,
    checked_ts: typeof d.checked_ts === 'number' ? d.checked_ts : ts,
    ts,
    sessionId: typeof d.sessionId === 'string' ? d.sessionId : '',
    rate_limits: { ...(five && { five_hour: five }), ...(week && { seven_day: week }) },
  };
}
