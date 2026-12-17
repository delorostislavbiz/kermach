// The wait of the check «shell tab answers» (test/smoke/app-smoke.cjs), without Electron, so that
// test/unit/smoke-shell-answer.test.mts can make it fail on purpose.
'use strict';
const READS = 20;
const PAUSE_MS = 500;
/** How much of the end of the screen a failure prints. */
const TAIL = 2000;
const count = (/** @type {string} */ text) => (text.match(/smoke-marker/g) || []).length;

/**
 * Reads the screen of the tab until the marker is there twice: once typed, once printed. 20 reads, 0.5 s apart.
 * @param {() => Promise<string>} read the text of the screen now
 * @param {(ms: number) => Promise<unknown>} sleep
 * @param {() => number} [now] the clock, in ms
 * @returns {Promise<{ ok: boolean, extra: string }>} `extra` of a failure: the time waited and the text read last, on one line
 */
async function shellAnswer(read, sleep, now = Date.now) {
  const start = now();
  let text = '';
  let reads = 0;
  for (; reads < READS && count(text) < 2; reads++) {
    await sleep(PAUSE_MS);
    text = await read();
  }
  const ok = count(text) >= 2;
  if (ok) return { ok, extra: '' };
  const times = count(text) === 1 ? '1 time' : `${count(text)} times`;
  const cut = text.length > TAIL ? `, its last ${TAIL}` : '';
  const extra =
    `waited ${((now() - start) / 1000).toFixed(1)} s, ${reads} reads; the marker is there ${times}, not 2; ` +
    `the screen, ${text.length} characters${cut}: ${JSON.stringify(text.slice(-TAIL))}`;
  return { ok, extra };
}

module.exports = { shellAnswer };
