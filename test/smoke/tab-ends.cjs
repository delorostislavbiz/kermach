// Whether the programs of the tabs that a live check made have ended. Without Electron, so that
// test/unit/smoke-tab-ends.test.mts can ask it of real processes.
'use strict';
const { execFile } = require('node:child_process');

/** @typedef {{ sid: string, pid: number, from: number, to: number }} Tab `from`..`to`: asked for, and its number seen (ms) */

const taken = (/** @type {number} */ pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/** The room around the time in which a tab was made, in ms. */
const ROOM_MS = 1000;

/**
 * When the programs with these numbers were started, by PowerShell. Asked here and not with the daemon's own-root.ts: a
 * daemon that takes its tab for a stranger does not end it, and the check must see that.
 * @param {number[]} pids
 * @returns {Promise<Map<number, number> | null>} ms, or NaN when it cannot be read; no number: no program; null: no answer
 */
const startsOf = (pids) =>
  new Promise((resolve) => {
    const script = `Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | ForEach-Object { $s = $_.StartTime; if ($s) { "$($_.Id) $(([DateTimeOffset]$s).ToUnixTimeMilliseconds())" } else { "$($_.Id) -" } }; exit 0`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 20_000 },
      (err, out) => {
        if (err) return resolve(null);
        const rows = String(out).matchAll(/^(\d+) (\d+|-)\r?$/gm);
        resolve(new Map([...rows].map((x) => [Number(x[1]), x[2] === '-' ? Number.NaN : Number(x[2])])));
      },
    );
  });

/**
 * The tabs whose program still runs (`alive`), and those whose number another program has now (`others`): Windows gives the
 * number of an ended program to a new one of anybody. A number is another's only when its start is known and lies outside
 * the time in which the tab was made; in doubt the tab runs.
 * @param {Tab[]} tabs
 * @param {typeof startsOf} [starts]
 * @returns {Promise<{ alive: Tab[], others: Tab[] }>}
 */
async function stillRunning(tabs, starts = startsOf) {
  const held = tabs.filter((t) => taken(t.pid));
  if (!held.length || process.platform !== 'win32') return { alive: held, others: [] };
  const at = await starts(held.map((t) => t.pid));
  const others = held.filter((t) => {
    const s = at?.get(t.pid);
    return s !== undefined && (s < t.from - ROOM_MS || s > t.to + ROOM_MS);
  });
  return { alive: held.filter((t) => !others.includes(t) && taken(t.pid)), others };
}

module.exports = { taken, stillRunning };
