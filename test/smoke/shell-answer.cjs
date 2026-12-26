// The waits of the check «shell tab answers» (test/smoke/app-smoke.cjs): for the size from the page, then for the answer.
// Without Electron, so that
// test/unit/smoke-shell-answer.test.mts can make it fail on purpose.
'use strict';
const READS = 20;
const PAUSE_MS = 500;
/** How much of the end of the screen a failure prints. */
const TAIL = 2000;
/**
 * The screen without its line ends. The daemon gives each row of the terminal on a line of its own, so a text that is longer
 * than the rest of the row is cut, and where depends on the width that the page gave. @param {string} text
 */
const joined = (text) => text.replace(/\r?\n/g, '');
const count = (/** @type {string} */ text) => (joined(text).match(/smoke-marker/g) || []).length;
/** Whether PowerShell waits for a command at the end of the screen. @param {string} text */
const prompted = (text) => /PS .*>\s*$/.test(joined(text));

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

const SIZE_READS = 100;
const SIZE_PAUSE_MS = 100;

/**
 * Waits until the page has attached to the new tab: it attaches with its own size, about 0.1 s after `create` (one change
 * of the size, seen on the legacy and the new pages). A command typed before that is echoed by ConPTY with cursor moves
 * for the old width after the daemon's copy of the screen is already narrower, so the typed line is cut and the answer is
 * written over its rest (#172). The sign is the attach, not a size other than that of `create`. 100 reads, 0.1 s apart.
 * @param {() => Promise<{ cols: number, rows: number, attached: number } | undefined>} info the tab in the daemon's list now
 * @param {(ms: number) => Promise<unknown>} sleep
 * @param {() => number} [now] the clock, in ms
 * @returns {Promise<{ ok: boolean, extra: string }>}
 */
async function pageSize(info, sleep, now = Date.now) {
  const start = now();
  let s;
  let reads = 0;
  while (reads < SIZE_READS) {
    s = await info();
    reads++;
    if (s && s.attached > 0) return { ok: true, extra: `the page gave ${s.cols}x${s.rows}` };
    await sleep(SIZE_PAUSE_MS);
  }
  const has = s ? `${s.cols}x${s.rows}, attached ${s.attached}` : 'no such tab';
  return {
    ok: false,
    extra: `the page did not attach to the tab in ${((now() - start) / 1000).toFixed(1)} s, ${reads} reads: the daemon has ${has}; nothing was typed`,
  };
}

module.exports = { shellAnswer, pageSize, prompted };
