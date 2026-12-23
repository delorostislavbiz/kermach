// kermach-transcript: the two reasons to begin a session again (replay.cjs), as test/smoke/run-pages.cjs does (NO_SNAPSHOT).
// One: main gives the snapshot of the old localStorage 3 s (main/legacy-storage.ts). When main stood still meanwhile, the page
// gets null and the run goes another way (ci run 49950671797). Two: the plugins started later than the 500 ms the pages
// wait for them, and the window measured its place without them (#339, ci run 51078215860; docs/answers-05-s8.md §3.1).
// Every other difference is final in the first start.
'use strict';

const STARTS = 3;
/** The line of main.log, whole: another reason in its brackets is another failure. */
const NO_SNAPSHOT = 'перенос localStorage: не снят (нет ответа за 3 с)';

/** Whether the main.log of a run has that line. @param {any[]} records normalized ones */
const said = (records) =>
  records.some(
    (r) =>
      r.k === 'log' &&
      r.file === 'main.log' &&
      (r.lines || []).some((l) => String(l).replace(/^\[<pid>\] /, '') === NO_SNAPSHOT),
  );
/** Whether the run had no snapshot for that reason, and the baseline does not say so. @param {any[]} base @param {any[]} now */
const noSnapshot = (base, now) => said(now) && !said(base);

/**
 * For each project window of each launch: its `plugin:call`s before and after its first `term:list` with `open: true`.
 * @param {any[]} records normalized ones
 */
const measured = (records) => {
  const windows = new Map();
  let launch = 0;
  for (const r of records) {
    if (r.k === 'launch') launch++;
    if (r.k !== 'ipc' || !String(r.win).startsWith('project:')) continue;
    const key = `${launch} ${r.win}`;
    const w = windows.get(key) || { before: [], after: [], listed: false };
    windows.set(key, w);
    if (r.ch === 'plugin:call') (w.listed ? w.after : w.before).push(`${r.args?.[0]}.${r.args?.[1]}`);
    else if (r.ch === 'term:list' && r.args?.[0]?.open === true) w.listed = true;
  }
  return windows;
};
const count = (calls, call) => calls.filter((c) => c === call).length;
/**
 * Whether a window of the run measured its place (the first `term:list`) before a call of a plugin that the baseline has
 * before it (#339): the pages wait 500 ms for the plugins at most, and then take their size without them. A call that
 * the run never makes is not this.
 * @param {any[]} base @param {any[]} now
 */
const pluginsLate = (base, now) => {
  const run = measured(now);
  return [...measured(base)].some(([key, b]) => {
    const n = run.get(key);
    if (!b.listed || !n?.listed) return false;
    return b.before.some((c) => count(n.before, c) < count(b.before, c) && n.after.includes(c));
  });
};

/**
 * Runs a session, and again while `again` says so, at most three times; the last run is the answer, whatever it is.
 * @template T
 * @param {(start: number) => Promise<T>} run @param {(r: T) => boolean} again
 * @param {(next: number) => void} tell before each further start
 * @returns {Promise<T>}
 */
async function inStarts(run, again, tell) {
  for (let start = 1; ; start++) {
    const r = await run(start);
    if (start === STARTS || !again(r)) return r;
    tell(start + 1);
  }
}

module.exports = { STARTS, NO_SNAPSHOT, noSnapshot, pluginsLate, inStarts };
