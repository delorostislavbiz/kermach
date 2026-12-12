// t310: a snapshot of a hidden window (capturePage) with a retry on UnknownVizError.
// Under the full gate a snapshot of a hidden window sometimes fails with UnknownVizError: the window has no frame yet (orch-0348 t07-t09, orch-0438 step3-6),
// and the same check run alone is green. So on UnknownVizError: invalidate, a pause, two requestAnimationFrame frames, retry.
// Up to 3 tries in all; another error or a third failure is thrown on, as without the helper.
// Before every snapshot (t1207): invalidate() and up to two requestAnimationFrame frames, no longer than 500 ms.
// The retry is visible in the result: report(lines) writes a line saying how many times the snapshot was retried.
//
// In a check:
//   const shot = require(path.join(__dirname, '..', '_lib', 'shot.js'));
//   const img = await shot.capture(wc);          // or shot.capture(wc, rect)
//   at the end, before the result line: shot.report(lines);
// T310_FAKE_VIZ=1 - the red way: the first capturePage call in the process throws UnknownVizError (the spikes\t310-viz\ probe).

const TRIES = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Retries: what was captured and which error. @type {string[]} */
const retried = [];
let fake = process.env.T310_FAKE_VIZ === '1';
/** Windows that already had a trial snapshot (t1263). @type {WeakSet<Electron.WebContents>} */
const warmed = new WeakSet();

/** Two frames of the page; a hidden page may not paint at all - then no longer than 2 s. @param {Electron.WebContents} wc */
const frames = (wc) => Promise.race([
  wc.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))').catch(() => false),
  sleep(2000),
]);

/**
 * capturePage with a retry on UnknownVizError.
 * @param {Electron.WebContents} wc @param {Electron.Rectangle} [rect] @param {string} [what] the snapshot name for the result line
 * @returns {Promise<Electron.NativeImage>}
 */
async function capture(wc, rect, what) {
  // t1207: before every snapshot - a repaint and up to two frames, but no longer than 500 ms. Without this a hidden window
  // returned the previous frame after a view change (d42, d69, d79; t14, t484, t768). On Electron 44.5.1 it did not recur
  // in any of 20 runs (spikes\t1207-checks\shot-result-old.txt); the guard was left cheap.
  try { wc.invalidate(); } catch {}
  await Promise.race([frames(wc), sleep(500)]);
  // t1263: the first snapshot of a window returns a frame painted long before the snapshot, even after invalidate and the frames
  // (t1237: the board instead of the open card, spikes\t1263-checks\shots\). A trial snapshot that is not saved - once per window.
  if (!warmed.has(wc)) {
    warmed.add(wc);
    try { await wc.capturePage(); } catch {}
    try { wc.invalidate(); } catch {}
    await Promise.race([frames(wc), sleep(500)]);
  }
  for (let i = 1; ; i++) {
    try {
      if (fake) { fake = false; throw new Error('UnknownVizError'); }
      return rect ? await wc.capturePage(rect) : await wc.capturePage();
    } catch (e) {
      if (i >= TRIES || !/UnknownVizError/.test(String(e))) throw e;
      retried.push(`${what || wc.getURL().split('/').pop()}: попытка ${i} — ${e}`);
      try { wc.invalidate(); } catch {}
      await sleep(300);
      await frames(wc);
      await sleep(300);
    }
  }
}

/** The result line saying how many times the snapshot was retried, and the reasons for the retries. @param {string[]} lines */
function report(lines) {
  lines.push('', `снимок повторён ${retried.length} раз${retried.length ? ':' : ''}`, ...retried.map((x) => `  ${x}`));
}

module.exports = { capture, report, retried: () => retried.length };
