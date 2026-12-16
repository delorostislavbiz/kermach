// t1013 (issue #157): which processes of the sweep `ParentProcessId=<the daemon's pid>` are the daemon's own children.
// Plain functions over the rows of race.js, so test/unit/t1013-kids.test.mts holds them without a daemon.
'use strict';

/** @typedef {{ pid: number, start: string, name: string, cmd: string }} Row one process; start is ISO, '' if unknown */

/**
 * Windows keeps an orphan's parent number and reuses process numbers, so the sweep also finds a process whose real parent
 * died long ago and had the same number. A child of the daemon cannot be older than the daemon. A start that is not
 * known counts as a child: the check is never weaker than the facts.
 * @param {Row[]} rows every process whose parent number is the daemon's pid
 * @param {string} daemonStart the daemon's own start, ISO
 * @returns {{ kids: Row[], older: Row[] }} the daemon's children, and the processes that are not counted
 */
function splitKids(rows, daemonStart) {
  const from = Date.parse(daemonStart);
  /** @param {Row} r */
  const isOlder = (r) => Date.parse(r.start) < from;
  return { kids: rows.filter((r) => !isOlder(r)), older: rows.filter(isOlder) };
}

/** One line about a process for the report. @param {Row} r */
const about = (r) => `${r.pid} ${r.name || '?'}, начат ${r.start || '?'}`;

module.exports = { splitKids, about };
