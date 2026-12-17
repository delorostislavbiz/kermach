// A question of a terminal to the person (docs/renderer-inventory.md X5, X9): the page shows it, and its answer comes later
// with the arguments of the island.

/** The number of the last question of the page: one row for all terminals, so an old answer fits no new question. */
let last = 0;
/**
 * One question at a time: a new one takes the place of the one before, which is answered with null. An answer has the
 * number of its question, so one that comes late is not taken for the next.
 */
export const oneAtATime = <Asked extends object, A>(show: (question: Asked & { readonly id: number }) => void) => {
  let id = 0;
  let waits: ((answer: A | null) => void) | null = null;
  return {
    ask: (what: Asked): Promise<A | null> =>
      new Promise((resolve) => {
        waits?.(null);
        waits = resolve;
        id = ++last;
        show({ ...what, id });
      }),
    answer: (to: number, answer: A | null): void => {
      if (to !== id) return;
      waits?.(answer);
      waits = null;
    },
  };
};
