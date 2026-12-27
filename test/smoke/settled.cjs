// A value of a page that follows a change late: the width of a terminal after its pane changed (term-next.cjs).
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Asks until `done` takes the answer and the answer before it was the same, or until `limit` ms are gone. A wait of a
 * fixed length reads the old value when the page draws late.
 * @param {() => any} read
 * @param {(value: any) => boolean} done
 * @param {{ limit?: number, ms?: number }} [o]
 * @returns {Promise<{ value: any, ok: boolean }>} ok false: the limit came first, the value is the last answer
 */
async function settled(read, done, { limit = 10000, ms = 100 } = {}) {
  const end = Date.now() + limit;
  let before;
  for (;;) {
    const value = await read();
    const text = JSON.stringify(value);
    if (text === before && done(value)) return { value, ok: true };
    if (Date.now() >= end) return { value, ok: false };
    before = text;
    await sleep(ms);
  }
}

module.exports = { settled };
