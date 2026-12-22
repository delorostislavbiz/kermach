// The wait of the size check of the Projects pages (test/smoke/pages-list.cjs): a hidden window is given a width, and
// the check waits until the page has it and has heard its `resize`. Without Electron, so that
// test/unit/smoke-window-size.test.mts can make it fail on purpose (issue #230).
'use strict';

const plural = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Gives the window a size and waits: until the page has the width (60 reads), then, when the width changed, until the
 * page has heard `resize` (60 reads). The header is measured after the page's `resize`, which a hidden window may get
 * later than its new innerWidth.
 * @param {number} width
 * @param {number} height
 * @param {{
 *   js: (code: string) => Promise<any>,
 *   win: { setContentSize: (w: number, h: number) => void, getContentSize: () => number[] },
 *   until: (fn: () => Promise<unknown>, tries: number) => Promise<unknown>,
 *   now?: () => number,
 * }} o the page, the window, the wait of the file
 * @returns {Promise<{ ok: boolean, extra: string }>} `extra` of a failure: what it wanted and what it saw, on one line
 */
async function sizeTo(width, height, o) {
  const { js, win, until, now = Date.now } = o;
  const was = await js(
    `window.__resized = 0; window.__resizeHeard = 0; window.__framed = 0; requestAnimationFrame(() => { window.__framed = 1; }); addEventListener('resize', () => { window.__resizeHeard = 1; setTimeout(() => { window.__resized = 1; }, 50); }, { once: true }); innerWidth`,
  );
  const winWas = win.getContentSize();
  const start = now();
  win.setContentSize(width, height);
  let reads = 0;
  // A scaled screen rounds the size.
  const right = await until(() => {
    reads++;
    return js(`Math.abs(innerWidth - ${width}) <= 2`);
  }, 60);
  const ok =
    (await js('innerWidth')) === was ? !!right : !!right && !!(await until(() => js('window.__resized === 1'), 60));
  if (ok) return { ok, extra: '' };
  const end = await js('innerWidth');
  const heard = await js('window.__resizeHeard === 1');
  // Whether the page drew anything since the size was asked: without a frame Chromium runs no `resize` and sends no next
  // size. Such a page may still be "visible" (#230).
  const framed = await js('window.__framed === 1');
  // A renderer that Chromium holds hidden has no frame, so it runs no `resize` and takes no new width (#230).
  const seen = await js('document.visibilityState');
  const extra =
    `wanted ${width}x${height}; the page: innerWidth ${was} before, ${end} at the end; ` +
    `the window: ${winWas.join('x')} before, ${win.getContentSize().join('x')} at the end; ` +
    `waited ${((now() - start) / 1000).toFixed(1)} s, ${plural(reads, 'read')} for the width; ` +
    `resize ${heard ? 'came' : 'did not come'}; ${framed ? 'an' : 'no'} animation frame came; the page is ${seen}`;
  return { ok, extra };
}

module.exports = { sizeTo };
