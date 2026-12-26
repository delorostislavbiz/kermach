// A click on a project (docs/renderer-inventory.md W9, t2168): it opens the project's window, but the second click of a double
// click opens nothing. The row may have moved by the time of the second click (the list is drawn again), and the click would
// land on another project and open that one. The browser counts the clicks of a series (`detail`), and the window's own
// listener, captured before the row's, keeps the count of the click in flight. Effect 4.2.2 gives the same number in the
// payload of a click (`clickCount`); it is not used yet.
import { Cause, Effect, Queue, Stream } from 'effect';

let detail = 1;
/** The place of the click in its series: 1 the first, 2 the second of a double click. */
export const clickNumber = (): number => Math.max(1, detail);
/** Whether the click in flight was made with the mouse: one that a script makes has no place in a series. */
export const byMouse = (): boolean => detail > 0;
/** Whether the click is one that opens: the first of its series. */
export const opens = (n: number): boolean => n <= 1;

/** Listens to the clicks of the window, before any element does; it says nothing, it only counts. */
export const counting = (page: () => EventTarget = () => window): Stream.Stream<never> =>
  Stream.callback<never>((_queue: Queue.Queue<never, Cause.Done>) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      page().addEventListener(
        'click',
        (e) => {
          detail = (e as MouseEvent).detail;
        },
        { capture: true, signal },
      );
    }),
  );
