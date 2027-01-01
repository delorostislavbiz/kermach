// Where the focus goes when a menu or a dialog on the kit has gone. The kit has a way of its own, which does not know of
// `whenFree` (surface.ts) and comes a frame later: here it has nothing to give back to.
// - It goes where the last letters went. The press that opens a menu has often taken it from there already: a press on a
//   row, a button or a panel moves it, and the menu comes after. So the page remembers what had it when the press began.
// - A press that puts it into a field or a terminal is a choice of the person, and stays.
// - After an item with `leads` it goes nowhere: a new tab comes a while later and takes it, and the letters typed until then
//   are not for the tab before.
import { Effect, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { isOpen, whenFree } from './surface.ts';

/** Whether the focus is nowhere: what had it has gone from the page. */
const lost = (doc: Document): boolean => !doc.activeElement || doc.activeElement === doc.body;

/** Whether letters go somewhere from there: a field, a terminal (it reads a field of its own), the page of a site. */
const takesLetters = (el: Element | null): boolean =>
  !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT|WEBVIEW|IFRAME)$/.test(el.tagName));

/** What had the focus when the last press began. A key ends it: what a key opens, it opens from where the focus is. */
const pressedFrom = new WeakMap<Document, Element>();

/** The page remembers it for its menus and dialogs, from its start on: when one comes, it is too late to ask. */
export const rememberPresses = (doc: Document): void => {
  // The focus has left the page of a site before a press beside it is told. That the site has it is known only by the
  // window, which loses the keys to it: the `focus` of the element itself does not come every time.
  let site: Element | null = null;
  const gone = (): void => {
    if (doc.activeElement?.tagName === 'WEBVIEW') site = doc.activeElement;
  };
  const taken = (ev: Event): void => {
    if ((ev.target as Element).tagName !== 'WEBVIEW') site = null;
  };
  const press = (ev: Event): void => {
    const from = lost(doc) && site ? site : doc.activeElement;
    site = null;
    // A press in another part of a layout has chosen that part, and the focus must not choose the first one again.
    const pane = (ev.target as Element | null)?.closest?.('.pane');
    if (from && (!pane || pane.contains(from))) pressedFrom.set(doc, from);
    else pressedFrom.delete(doc);
  };
  doc.defaultView?.addEventListener('blur', gone);
  doc.addEventListener('focus', taken, { capture: true });
  doc.addEventListener('pointerdown', press, { capture: true });
  const key = (): void => {
    pressedFrom.delete(doc);
    if (lost(doc)) site = null;
  };
  doc.addEventListener('keydown', key, { capture: true });
};

/** Who may have the focus after a menu or a dialog that opens now, the first one that can take it. */
export const giveBackTo = (doc: Document): readonly Element[] => {
  const now = doc.activeElement;
  const from = takesLetters(now) ? null : (pressedFrom.get(doc) ?? null);
  // The keys were the page's before the mouse pressed a button: the button must not have its arrows and its Enter after it.
  if (from === doc.body && now?.tagName === 'BUTTON') return [];
  return (takesLetters(from) ? [from, now] : [now, from]).filter((el) => !!el);
};

/** The listener of `dropRepeats` that the page has, or had last. */
const dropping = new WeakMap<Document, (ev: KeyboardEvent) => void>();

/**
 * The repeats of a key that is still down when the menu or the dialog comes or goes are for nobody: they would choose the
 * first item of a menu, go on into the terminal, or answer the dialog that an item opens. The next press ends it.
 * One listener a page: whoever opens and closes menus by the mouse alone presses no key, and they would pile up.
 */
export const dropRepeats = (doc: Document): void => {
  const win = doc.defaultView;
  const before = dropping.get(doc);
  if (before) win?.removeEventListener('keydown', before, { capture: true });
  const key = (ev: KeyboardEvent): void => {
    if (!ev.repeat) return win?.removeEventListener('keydown', key, { capture: true });
    ev.preventDefault();
    ev.stopPropagation();
  };
  dropping.set(doc, key);
  win?.addEventListener('keydown', key, { capture: true });
};

/** What an item is chosen by: a press, a click of a program, a key. */
const CHOOSING = ['pointerup', 'click', 'keydown'] as const;

/**
 * What the kit leaves to the page. The focus goes back to where the letters went before it, when no menu and no dialog
 * is open any more (D-051, D-053), and only if nobody has taken it since. A key it took stays in it: Enter closes a
 * menu before the page hears the press, and a shortcut of the page would take it for its own.
 * `beforeCommit`: the kit moves the focus after the commit.
 */
export const GiveBack = Mount.makeStream('GiveBack', { beforeCommit: true }, (node: HTMLElement) =>
  Stream.callback<never>(() => {
    let leads = false;
    const chosen = (ev: Event): void => {
      const on = ev.target as Element | null;
      const key = ev instanceof KeyboardEvent ? ev : null;
      const chooses = !key || key.key === 'Enter' || key.key === ' ';
      // The press that opened the menu beside an item has put the focus on the first item there: held on, it would choose it.
      if (chooses && key?.repeat && on?.closest?.('[role="menuitem"]')) {
        key.preventDefault();
        return key.stopPropagation();
      }
      leads = chooses && !!on?.closest?.('[data-leads]');
    };
    return Effect.acquireRelease(
      Effect.sync(() => {
        // It goes with the element, not before: the press that closes the menu is still on its way then.
        node.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented) ev.stopPropagation();
        });
        dropRepeats(node.ownerDocument);
        // Heard on the window, before the kit: it chooses in the same event, and the menu has gone after it.
        for (const type of CHOOSING) node.ownerDocument.defaultView?.addEventListener(type, chosen, { capture: true });
        const now = node.ownerDocument.activeElement;
        const before = [...giveBackTo(node.ownerDocument)];
        // A dialog that takes longer to come than the menu that opened it: the menu has given the focus back meanwhile.
        const comes = ({ relatedTarget: from }: FocusEvent): void => {
          if (!(from instanceof Element) || from === now || node.contains(from)) return;
          if (takesLetters(from)) before.unshift(from);
          else before.push(from);
        };
        node.addEventListener('focusin', comes, { once: true });
        return before;
      }),
      (before) =>
        Effect.sync(() => {
          const doc = node.ownerDocument;
          for (const type of CHOOSING) doc.defaultView?.removeEventListener(type, chosen, { capture: true });
          // The terminal of a tab that has left the screen takes no focus: then the next one is asked.
          const back = (): void => {
            if (isOpen(doc)) return wait();
            for (const el of before)
              if (lost(doc) && el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true });
          };
          const wait = (): void => void whenFree(doc, () => queueMicrotask(back));
          // After this update: an item of the menu may open a dialog in it, and that one is waited for too. And again after
          // the last of them has gone from the page: another may have come in its place. A plugin's own question, which
          // `whenFree` does not know, keeps the focus.
          if (!leads) queueMicrotask(wait);
          dropRepeats(doc);
        }),
    );
  }),
);
