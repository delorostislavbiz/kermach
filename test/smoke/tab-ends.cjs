// Whether the programs of the tabs that a live check made have ended. Without Electron, so that
// test/unit/smoke-tab-ends.test.mts can ask it of real processes.
'use strict';

/** @typedef {{ sid: string, pid: number, from: number, to: number }} Tab `from`..`to`: asked for, and its number seen (ms) */

const taken = (/** @type {number} */ pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

/**
 * The tabs whose program still runs.
 * @param {Tab[]} tabs
 * @returns {Promise<{ alive: Tab[], others: Tab[] }>}
 */
async function stillRunning(tabs) {
  return { alive: tabs.filter((t) => taken(t.pid)), others: [] };
}

module.exports = { taken, stillRunning };
