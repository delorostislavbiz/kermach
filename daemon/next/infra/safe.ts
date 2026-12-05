// Two small imperative pieces that the code outside `infra/` needs and must not write itself (plan 03 §7: no
// `new Promise` and no empty `catch` outside `infra/`).

/** A promise that is settled from outside: `open` resolves it, `fail` rejects it. */
export interface Gate<A> {
  readonly wait: Promise<A>;
  readonly open: (a: A) => void;
  readonly fail: (e: unknown) => void;
}

export const gate = <A>(): Gate<A> => {
  let open!: (a: A) => void;
  let fail!: (e: unknown) => void;
  const wait = new Promise<A>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { wait, open, fail };
};

/**
 * Do something for a side that may be gone already (a process that has exited, a closed connection). If it is gone
 * there is nothing to tell and nobody to tell it to: the failure is dropped. Only for such calls.
 */
export const quiet = (f: () => void): void => {
  try {
    f();
  } catch {
    // the other side is gone
  }
};
