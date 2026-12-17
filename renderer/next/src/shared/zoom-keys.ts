// Ctrl with plus, minus and 0 in the project window (docs/renderer-inventory.md S14), from renderer/dialogs.js `zoomKeys`: in a
// terminal they change its font, elsewhere the zoom of the window (settings.ts `termFontPatch`, `zoomPatch`).
// A listener of its own, not HtmlSubscription: that one cannot stop the event, and xterm would send Ctrl+Shift+minus to the program.
import { Effect, Queue, Stream } from 'effect';
import { zoom } from './keys.ts';

/** 1 larger, -1 smaller, 0 back to normal; `terminal`: the focus is in a terminal. */
export type ZoomKey = { readonly dir: 1 | -1 | 0; readonly terminal: boolean };

/** The presses, for as long as it runs. The page runs it when the settings are read: until then the keys are not its own. */
export const zoomKeys = (mac: boolean): Stream.Stream<ZoomKey> =>
  Stream.callback<ZoomKey>((queue) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      const press = (ev: KeyboardEvent): void => {
        const dir = zoom({ code: ev.code, ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey }, mac);
        if (dir === null) return;
        ev.preventDefault();
        ev.stopPropagation();
        // A page of a plugin stands in a pane too, and is not a terminal.
        const terminal = !!document.activeElement?.closest('.pane:not(.page)');
        Queue.offerUnsafe(queue, { dir, terminal });
      };
      window.addEventListener('keydown', press, { capture: true, signal });
    }),
  );
