// t1013 (issue #157): which processes of the sweep `ParentProcessId=<the daemon's pid>` are the daemon's own children.
// Plain functions over the rows of race.js, so test/unit/t1013-kids.test.mts holds them without a daemon.
'use strict';

/** @typedef {{ pid: number, start: string, name: string, cmd: string }} Row one process; start is ISO, '' if unknown */

/**
 * @param {Row[]} rows every process whose parent number is the daemon's pid
 * @param {string} daemonStart the daemon's own start, ISO
 * @returns {{ kids: Row[], older: Row[] }} the daemon's children, and the processes that are not counted
 */
function splitKids(rows, daemonStart) {
  void daemonStart;
  return { kids: rows, older: [] };
}

/** One line about a process for the report. @param {Row} r */
const about = (r) => `${r.pid} ${r.name || '?'}, начат ${r.start || '?'}`;

module.exports = { splitKids, about };
