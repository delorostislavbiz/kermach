// The first connection of the window checks T4 and T5 (app-smoke.cjs, listeners.cjs) to the daemon of the run. The daemon
// takes the pipe first and writes daemon.key after it (D-013), so a client that comes in between is refused with the code
// `key`: "not ready yet", as connectSettled of daemon/client.js takes it (#319). Any other error ends the run at once.
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks until the daemon of the run answers: by default 60 asks 500 ms apart, 30 s. `refused` is the text of the last
 * refusal of the key when none of them was answered, for the line of the check.
 * @param {{ connect: (o: object) => Promise<any> }} client daemon/client.js
 * @param {{ tries?: number, ms?: number }} [o]
 * @returns {Promise<{ c: any, refused: string }>} c is null when nobody answered
 */
async function connectDaemon(client, { tries = 60, ms = 500 } = {}) {
  let refused = '';
  for (let i = 0; i < tries; i++) {
    try {
      const c = await client.connect({ log: () => {} });
      if (c) return { c, refused: '' };
    } catch (e) {
      if (e.code !== 'key') throw e;
      refused = e.message;
    }
    await sleep(ms);
  }
  return { c: null, refused };
}

module.exports = { connectDaemon };
