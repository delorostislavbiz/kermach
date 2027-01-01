// What counts as a press of "Trust" (docs/divergence-register.md D-106). The window of the automations, which loads no module,
// has the same in plugins/automations/trust-press.js; test/unit/renderer-trust-press.test.mts holds both to one rule.
// - In the first second after a question is shown the button is off: the press may be meant for what was there before, and
//   nobody has read the folder yet. The second begins again when the window gets the focus: the press that brings the window
//   forward is not meant for the button. Without the focus the button is off.
// - A press counts when it has begun on the button after that second: with the mouse, with Enter or Space, or by a screen
//   reader, which sends both. A key that is held has begun elsewhere, and a click made by a script has not begun at all.

/** How long "Trust" does nothing, ms. */
export const READ_MS = 1000;

type Button = Pick<HTMLButtonElement, 'addEventListener' | 'removeEventListener' | 'contains' | 'ownerDocument'> & {
  disabled: boolean;
};

/** For the button of a question that has just been shown. Returns what ends the listening. */
export const trustPress = (node: Button, say: () => void): (() => void) => {
  const doc = node.ownerDocument;
  // By the clock of the events: a press may wait in the queue of a page that is busy.
  let from = Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let begun = false;
  const press = (ev: Event): void => {
    const { key, repeat } = ev as KeyboardEvent;
    begun =
      ev.isTrusted &&
      !node.disabled &&
      ev.timeStamp >= from &&
      node.contains(ev.target as Node | null) &&
      (ev.type === 'mousedown' || (!repeat && (key === 'Enter' || key === ' ')));
  };
  const click = (ev: Event): void => {
    const counts = begun && ev.isTrusted;
    begun = false;
    if (counts) say();
  };
  const wait = (): void => {
    clearTimeout(timer);
    from = Infinity;
    begun = false;
    node.disabled = true;
  };
  const read = (): void => {
    wait();
    from = performance.now() + READ_MS;
    timer = setTimeout(() => void (node.disabled = false), READ_MS);
  };
  read();
  // A question that is shown while another window has the focus gets its `focus` later.
  const win = doc.defaultView;
  win?.addEventListener('blur', wait);
  win?.addEventListener('focus', read);
  doc.addEventListener('mousedown', press, true);
  doc.addEventListener('keydown', press, true);
  node.addEventListener('click', click);
  return () => {
    clearTimeout(timer);
    win?.removeEventListener('blur', wait);
    win?.removeEventListener('focus', read);
    doc.removeEventListener('mousedown', press, true);
    doc.removeEventListener('keydown', press, true);
    node.removeEventListener('click', click);
  };
};
