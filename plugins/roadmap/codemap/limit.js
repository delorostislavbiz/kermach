// @ts-check
// The time one file may take in the code map. All projects share one map process and its jobs go one at a time, so a strange file (300 KB of open
// brackets, macros nested a thousand deep) would stop the maps of all of them for minutes. Such a file is left out, and the answers name it.
// What is counted is the time of the CPU and not the clock: on a busy computer an ordinary file waits long, and it must not fall out of the map.
// Parsing is synchronous, so nothing can stop it from outside: the parser asks through its callback, and the loops of our own code call tick().
'use strict';

/** A file of 1 MB takes 0.2 to 1 s. */
const FILE_MS = Number(process.env.KERMACH_CODEMAP_FILE_MS) || 5000;
/** The clock is looked at once in so many ticks: asking the system costs more than a step of a loop. */
const STEP = 32;

const spent = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
let end = Infinity;
let ticks = 0;

/** The file took too long. */
class Slow extends Error {}

/** Is the time of the file over. */
const over = () => spent() > end;
/** One step of a loop over the nodes of a file: throws Slow when the time is over. */
const tick = () => { if (++ticks % STEP === 0 && over()) throw new Slow(`дольше ${FILE_MS} мс`); };
/** Work on one file with the limit. @template T @param {() => T} job @returns {T} */
function limited(job) {
  end = spent() + FILE_MS;
  try { return job(); } finally { end = Infinity; }
}

module.exports = { FILE_MS, Slow, over, tick, limited };
