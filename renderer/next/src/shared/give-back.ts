// Where the focus goes when the menu on the kit has gone. The kit has a way of its own, which does not know of `whenFree`
// (surface.ts) and comes a frame later: here it has nothing to give back to.
// - It goes where the last letters went. The press that opens a menu has often taken it from there already: a press on a
//   row, a button or a panel moves it, and the menu comes after. So the page remembers what had it when the press began.
// - A press that puts it into a field or a terminal is a choice of the person, and stays.
// - After an item with `leads` it goes nowhere: a new tab comes a while later and takes it, and the letters typed until then
//   are not for the tab before.
import { Effect, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { whenFree } from './surface.ts';

/** Whether the focus is nowhere: what had it has gone from the page. */
const lost = (doc: Document): boolean => !doc.activeElement || doc.activeElement === doc.body;

/** Whether letters go somewhere from there: a field, a terminal (it reads a field of its own), the page of a site. */
const takesLetters = (el: Element | null): boolean =>
  !!el && ((el as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT|WEBVIEW|IFRAME)$/.test(el.tagName));

/** What had the focus when the last press began. A key ends it: what a key opens, it opens from where the focus is. */
const pressedFrom = new WeakMap<Document, Element>();

/** The page remembers it for its menus, from its start on: when a menu comes, it is too late to ask. */
export const rememberPresses = (doc: Document): void => {
  // The focus has left the page of a site before a press beside it is told; the site hears of it only after the press.
  let site: Element | null = null;
  const sites = (ev: Event): void => {
    const el = ev.target as Element;
    if (el.tagName === 'WEBVIEW') site = ev.type === 'focus' ? el : null;
  };
  const press = (ev: Event): void => {
    const from = lost(doc) && site ? site : doc.activeElement;
    // A press in another part of a layout has chosen that part, and the focus must not choose the first one again.
    const pane = (ev.target as Element | null)?.closest?.('.pane');
    if (from && (!pane || pane.contains(from))) pressedFrom.set(doc, from);
    else pressedFrom.delete(doc);
  };
  doc.addEventListener('focus', sites, { capture: true });
  doc.addEventListener('blur', sites, { capture: true });
  doc.addEventListener('pointerdown', press, { capture: true });
  doc.addEventListener('keydown', () => void pressedFrom.delete(doc), { capture: true });
};

/** Who may have the focus after a menu that opens now, the first one that can take it. */
export const giveBackTo = (doc: Document): readonly Element[] => {
  const now = doc.activeElement;
  const from = takesLetters(now) ? null : (pressedFrom.get(doc) ?? null);
  return (takesLetters(from) ? [from, now] : [now, from]).filter((el) => !!el);
};

/**
 * The repeats of a key that is still down when the menu comes or goes are for nobody: they would choose its first item, go
 * on into the terminal, or answer the dialog that an item opens. The next press ends it.
 */
const dropRepeats = (doc: Document): void => {
  const win = doc.defaultView;
  const key = (ev: KeyboardEvent): void => {
    if (!ev.repeat) return win?.removeEventListener('keydown', key, { capture: true });
    ev.preventDefault();
    ev.stopPropagation();
  };
  win?.addEventListener('keydown', key, { capture: true });
};

/** What an item is chosen by: a press, a click of a program, a key. */
const CHOOSING = ['pointerup', 'click', 'keydown'] as const;

/**
 * What the kit leaves to the page. The focus goes back to where the letters went before the menu, when no menu and no dialog
 * is open any more (D-051, D-053), and only if nobody has taken it since. A key the menu took stays in it: Enter closes the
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
        return giveBackTo(node.ownerDocument);
      }),
      (before) =>
        Effect.sync(() => {
          const doc = node.ownerDocument;
          for (const type of CHOOSING) doc.defaultView?.removeEventListener(type, chosen, { capture: true });
          // The terminal of a tab that has left the screen takes no focus: then the next one is asked.
          const back = (): void => {
            for (const el of before)
              if (lost(doc) && el instanceof HTMLElement && el.isConnected) el.focus({ preventScroll: true });
          };
          // After this update: an item of the menu may open a dialog in it, and that one is waited for too. And again after
          // the last of them has gone from the page. A plugin's own question, which `whenFree` does not know, keeps the focus.
          if (!leads) queueMicrotask(() => whenFree(doc, () => queueMicrotask(back)));
          dropRepeats(doc);
        }),
    );
  }),
);
