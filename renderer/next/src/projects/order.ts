// When the order "recent first" is taken again (docs/renderer-inventory.md W10, t2168).
// - The window came to the front by the keys or the taskbar, and the mouse was not pressed in it for half a second after.
//   Brought forward by a click, it keeps its order: the click went into a row, and the row must not move away under it.
// - The window is hidden: at once, nobody sees it.
import { Cause, Effect, Queue, Stream } from 'effect';

export const QUIET_MS = 500;
type Page = { readonly win: EventTarget; readonly doc: EventTarget & { readonly hidden: boolean } };

/** A signal each time the order has to be taken again. */
export const resorts = (page: () => Page = () => ({ win: window, doc: document })): Stream.Stream<void> =>
  Stream.callback<void>((queue: Queue.Queue<void, Cause.Done>) =>
    Effect.gen(function* () {
      const { win, doc } = page();
      const signal = yield* Effect.abortSignal;
      let down = false;
      let pressed = -Infinity;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stop = (): void => {
        clearTimeout(timer);
        timer = undefined;
      };
      const quiet = (): boolean => !down && Date.now() - pressed >= QUIET_MS;
      const on = (target: EventTarget, name: string, run: () => void, capture = false): void =>
        target.addEventListener(name, run, { capture, signal });
      // Captured: a menu or a row that stops the event does not hide the press from here.
      on(win, 'pointerdown', () => ((down = true), (pressed = Date.now()), stop()), true);
      on(win, 'pointerup', () => ((down = false), (pressed = Date.now())), true);
      on(win, 'blur', () => (down = false));
      on(win, 'focus', () => {
        if (!quiet()) return;
        stop();
        timer = setTimeout(() => {
          if (quiet()) Queue.offerUnsafe(queue, undefined);
        }, QUIET_MS);
      });
      on(doc, 'visibilitychange', () => {
        if (!doc.hidden) return;
        stop();
        Queue.offerUnsafe(queue, undefined);
      });
      yield* Effect.addFinalizer(() => Effect.sync(stop));
    }),
  );
