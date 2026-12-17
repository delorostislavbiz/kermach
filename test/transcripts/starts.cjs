// kermach-transcript: the one reason to begin a session again (replay.cjs), as test/smoke/run-pages.cjs does (NO_SNAPSHOT).
// Main gives the snapshot of the old localStorage 3 s (main/legacy-storage.ts). When main stood still meanwhile, the page
// gets null and the run goes another way (ci run 49950671797). Every other difference is final in the first start.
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

module.exports = { STARTS, NO_SNAPSHOT, noSnapshot, inStarts };
