// A value of a page that follows a change late: the width of a terminal after its pane changed (term-next.cjs).
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The value after the change: read 600 ms after it. */
async function settled(read) {
  await sleep(600);
  return { value: await read(), ok: true };
}

module.exports = { settled };
