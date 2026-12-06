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

/**
 * Try a step that may fail for a reason the caller names in a comment (no journal to rotate yet, the journal itself
 * cannot be written), where there is nothing better to do than to go on. The failure is dropped.
 */
export const attempt = (f: () => void): void => {
  try {
    f();
  } catch {
    // the reason is at the call
  }
};

/** The value of `f`, or `fallback` when getting it fails: a file that is not there, a text that is not JSON. */
export const orElse = <A>(f: () => A, fallback: A): A => {
  try {
    return f();
  } catch {
    return fallback;
  }
};
