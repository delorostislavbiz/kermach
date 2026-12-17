// kermach-transcript: when a step is over (record.cjs `settle`): no record came for a while, and the pages could have made
// one. A page that stands still makes no record either (run 49942358728: its calls fell in the next step), so every open
// window is asked at each look, the last one at the end of the quiet. Apart from Electron: test/unit/transcripts-quiet.test.mts.
'use strict';

const TICK_MS = 100;
/**
 * A look that took this much longer than it should: a page, or main itself, stood still, and what it had to do comes now
 * or begins now. The quiet is counted again from there. A shorter stop fits in the margin between the pages' 1.5 s timers and
 * the quiet of 2.2 s.
 */
const LATE_MS = 300;

/**
 * Asks the page of a window to run one empty turn. Its timers run in the order of their time, so the answer comes after all
 * that was due. It makes no call of the bridge and leaves nothing in the page. Resolves also when the window is closed.
 * @param {any} w a BrowserWindow @returns {Promise<void>}
 */
function ask(w) {
  return new Promise((resolve) => {
    if (w.isDestroyed()) return resolve();
    const wc = w.webContents;
    // Nothing is loaded and nothing is being loaded: there is no page to ask.
    if (!wc.getURL() && !wc.isLoading()) return resolve();
    const done = () => {
      wc.removeListener('destroyed', done);
      resolve();
    };
    wc.once('destroyed', done);
    // While the page loads, Electron runs this after the loading. A page that is left by a navigation or a crash may give an
    // error or no answer at all; the second is the caller's to tell.
    wc.executeJavaScript('new Promise((r) => { setTimeout(() => r(0), 0); })').then(done, done);
  });
}

/**
 * Waits until no record came for `quiet` ms and every page answered, at most `max` ms.
 * @param {{ quiet: number, max: number, lastAt: () => number, windows: () => any[], name: (w: any) => string,
 *   ask?: (w: any) => Promise<void>, now?: () => number, sleep: (ms: number) => Promise<void>, diag: (m: string) => void }} o
 * @returns {Promise<boolean>} whether it became quiet
 */
async function quietPages(o) {
  const { quiet, max, lastAt, windows, name, sleep, diag } = o;
  const now = o.now || Date.now;
  const askOne = o.ask || ask;
  const start = now();
  /** The end of the last look that was late. */
  let late = 0;
  const wasLate = (ms, what) => {
    late = now();
    diag(`${what} stood still for ${ms} ms: the quiet is counted again`);
  };
  while (now() - start < max) {
    const t = now();
    const silent = new Set(windows());
    const answers = Promise.all([...silent].map((w) => askOne(w).then(() => void silent.delete(w))));
    let over = false;
    await Promise.race([
      answers,
      // In short sleeps: none of them outlives the look by long.
      (async () => {
        while (!over && now() - start < max) await sleep(TICK_MS);
      })(),
    ]);
    over = true;
    if (silent.size) {
      diag(`no answer of ${[...silent].map(name).join(', ')} within the ${max} ms of a step: it ends without them`);
      return false;
    }
    if (now() - t > LATE_MS) wasLate(now() - t, 'a page');
    // A record that came while the pages were asked has moved `lastAt`.
    if (now() - Math.max(lastAt(), late) >= quiet) return true;
    const s = now();
    await sleep(TICK_MS);
    if (now() - s > TICK_MS + LATE_MS) wasLate(now() - s, 'main');
  }
  diag(`not quiet within the ${max} ms of a step`);
  return false;
}

module.exports = { quietPages, ask, LATE_MS, TICK_MS };
