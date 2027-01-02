// "Do you trust this folder?" for what is started outside the model of the page: a link to a folder in a terminal, "New
// Claude Code" of the browser's annotations. The call waits here for the person; the page draws the question
// (trust-dialog.ts) and tells how it ended. One question at a time: a second one ends the first with "Not now".
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command } from 'effect/ui';
import { questionIn, TrustView, type TrustState } from '../adapter/trust.ts';

export const TrustAsk = Schema.Struct({ n: Schema.Finite, trust: TrustView });
export type TrustAsk = typeof TrustAsk.Type;

const host = () => {
  let n = 0;
  let current: { readonly ask: TrustAsk; readonly resolve: (yes: boolean) => void } | null = null;
  const watchers = new Set<(ask: TrustAsk | null) => void>();
  const tell = (): void => {
    for (const w of watchers) w(current?.ask ?? null);
  };
  return {
    /** True when the folder is trusted now. */
    ask: (trust: TrustState): Promise<boolean> =>
      new Promise((resolve) => {
        const before = current;
        current = { ask: { n: ++n, trust }, resolve };
        before?.resolve(false);
        tell();
      }),
    now: (): TrustAsk | null => current?.ask ?? null,
    answer: (k: number, yes: boolean): void => {
      if (!current || current.ask.n !== k) return;
      const { resolve } = current;
      current = null;
      resolve(yes);
      tell();
    },
    watch: (cb: (ask: TrustAsk | null) => void): (() => void) => {
      watchers.add(cb);
      return () => void watchers.delete(cb);
    },
  };
};
export const trustAsks = host();

/**
 * Runs a call the person has pressed for. When main refuses it for the folder, the person is asked, and after "Trust" it
 * runs once more. After "Not now" the answer is empty: the person knows why nothing has started.
 */
export const withTrust = async <R>(run: () => Promise<R>): Promise<R | Record<string, never>> => {
  const answer = await run();
  const trust = questionIn(answer);
  if (!trust) return answer;
  return (await trustAsks.ask(trust)) ? run() : {};
};

/** The question of the ask `n` is closed. */
export class TrustSaid extends Command.Service<TrustSaid>()('kermach/TrustSaid', {
  args: { n: Schema.Finite, yes: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ n, yes }) => Effect.sync(() => trustAsks.answer(n, yes))));
}

/** The question on the page now, null none. */
export const trustQuestions = Stream.callback<TrustAsk | null>((queue: Queue.Queue<TrustAsk | null, Cause.Done>) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const first = trustAsks.now();
      if (first) Queue.offerUnsafe(queue, first);
      return trustAsks.watch((ask) => void Queue.offerUnsafe(queue, ask));
    }),
    (off) => Effect.sync(off),
  ),
);
