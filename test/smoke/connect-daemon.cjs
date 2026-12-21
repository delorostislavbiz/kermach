// The first connection of the window checks T4 and T5 (app-smoke.cjs, listeners.cjs) to the daemon of the run.
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks until the daemon of the run answers: by default 60 asks 500 ms apart, 30 s.
 * @param {{ connect: (o: object) => Promise<any> }} client daemon/client.js
 * @param {{ tries?: number, ms?: number }} [o]
 * @returns {Promise<{ c: any, refused: string }>} c is null when nobody answered
 */
async function connectDaemon(client, { tries = 60, ms = 500 } = {}) {
  for (let i = 0; i < tries; i++) {
    const c = await client.connect({ log: () => {} });
    if (c) return { c, refused: '' };
    await sleep(ms);
  }
  return { c: null, refused: '' };
}

module.exports = { connectDaemon };
