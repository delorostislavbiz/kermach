// Where the focus goes when the menu on the kit has gone. The kit has a way of its own, which does not know of `whenFree`
// (surface.ts) and comes a frame later: here it has nothing to give back to.
import { Effect, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { whenFree } from './surface.ts';

/** Whether the focus is nowhere: what had it has gone from the page. */
const lost = (doc: Document): boolean => !doc.activeElement || doc.activeElement === doc.body;

/**
 * The repeats of a key that is still down when the menu goes are for nobody: they would go on into the
 * terminal, or answer the dialog that an item opens. The next press ends it.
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

/**
 * What the kit leaves to the page. The focus goes back to what had it before the menu, when no menu and no dialog is open any
 * more (D-051, D-053), and only if nobody has taken it since. A key the menu took stays in it: Enter closes the menu
 * before the page hears the press, and a shortcut of the page would take it for its own.
 * `beforeCommit`: the kit moves the focus after the commit.
 */
export const GiveBack = Mount.makeStream('GiveBack', { beforeCommit: true }, (node: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        // It goes with the element, not before: the press that closes the menu is still on its way then.
        node.addEventListener('keydown', (ev) => {
          if (ev.defaultPrevented) ev.stopPropagation();
        });
        return node.ownerDocument.activeElement;
      }),
      (before) =>
        Effect.sync(() => {
          const doc = node.ownerDocument;
          const back = (): void => {
            if (before instanceof HTMLElement && before.isConnected && lost(doc)) before.focus({ preventScroll: true });
          };
          // After this update: an item of the menu may open a dialog in it, and that one is waited for too. And again after
          // the last of them has gone from the page. A plugin's own question, which `whenFree` does not know, keeps the focus.
          queueMicrotask(() => whenFree(doc, () => queueMicrotask(back)));
          dropRepeats(doc);
        }),
    ),
  ),
);
