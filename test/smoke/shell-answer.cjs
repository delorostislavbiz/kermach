// The wait of the check «shell tab answers» (test/smoke/app-smoke.cjs), without Electron, so that
// test/unit/smoke-shell-answer.test.mts can make it fail on purpose.
'use strict';
const READS = 20;
const PAUSE_MS = 500;
const count = (/** @type {string} */ text) => (text.match(/smoke-marker/g) || []).length;

/**
 * Reads the screen of the tab until the marker is there twice: once typed, once printed. 20 reads, 0.5 s apart.
 * @param {() => Promise<string>} read the text of the screen now
 * @param {(ms: number) => Promise<unknown>} sleep
 * @returns {Promise<{ ok: boolean, extra: string }>}
 */
async function shellAnswer(read, sleep) {
  let text = '';
  for (let i = 0; i < READS && count(text) < 2; i++) {
    await sleep(PAUSE_MS);
    text = await read();
  }
  return { ok: count(text) >= 2, extra: '' };
}

module.exports = { shellAnswer };
