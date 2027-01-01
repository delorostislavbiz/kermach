// @ts-check
'use strict';
// What counts as a press of "Trust" (docs/divergence-register.md D-106), for the window of the automations: the same as
// renderer/next/src/shared/trust-press.ts, which says why. test/unit/renderer-trust-press.test.mts holds both to one rule.

/** How long "Trust" does nothing after a question is shown, ms. */
const READ_MS = 1000;

/**
 * What counts from the moment a question is shown: a press that has begun after the second, which begins again with the focus of
 * the window, and is here from its beginning to its end. Returns what ends the listening.
 * @param {HTMLElement} node @param {() => void} say @param {(target: any) => boolean} here @param {boolean} keys Enter and Space count too @param {(on: boolean) => void} [turn] on or off, for the look
 * @returns {() => void}
 */
function pressOf(node, say, here, keys, turn = () => {}) {
  const doc = node.ownerDocument;
  // By the clock of the events: a press may wait in the queue of a page that is busy.
  let from = Infinity;
  /** @type {any} */
  let timer;
  let on = false;
  let begun = false;
  /** @param {any} ev */
  const press = (ev) => {
    begun = ev.isTrusted && on && ev.timeStamp >= from && here(ev.target)
      && (ev.type === 'mousedown' || (keys && !ev.repeat && (ev.key === 'Enter' || ev.key === ' ')));
  };
  /** @param {Event} ev */
  const click = (ev) => {
    const counts = begun && ev.isTrusted && here(ev.target);
    begun = false;
    if (counts) say();
  };
  /** @param {boolean} to */
  const set = (to) => { on = to; turn(to); };
  const wait = () => {
    clearTimeout(timer);
    from = Infinity;
    begun = false;
    set(false);
  };
  const read = () => {
    wait();
    from = performance.now() + READ_MS;
    timer = setTimeout(() => set(true), READ_MS);
  };
  read();
  const win = doc.defaultView;
  if (win) { win.addEventListener('blur', wait); win.addEventListener('focus', read); }
  doc.addEventListener('mousedown', press, true);
  doc.addEventListener('keydown', press, true);
  node.addEventListener('click', click);
  return () => {
    clearTimeout(timer);
    if (win) { win.removeEventListener('blur', wait); win.removeEventListener('focus', read); }
    doc.removeEventListener('mousedown', press, true);
    doc.removeEventListener('keydown', press, true);
    node.removeEventListener('click', click);
  };
}

/** For the button of a question that has just been shown. @param {HTMLButtonElement} node @param {() => void} say */
const trustPress = (node, say) => pressOf(node, say, (x) => node.contains(x), true, (on) => { node.disabled = !on; });

/**
 * For the dimmed window around the question, which means "Not now": the second half of a double click on what was there before is no
 * answer. The dialogs of renderer/next are not closed by such a press at all. @param {HTMLElement} box @param {() => void} say
 */
const besidePress = (box, say) => pressOf(box, say, (x) => x === box, false);

if (typeof module === 'object') module.exports = { trustPress, besidePress };
