// The terminals' output in the page (docs/renderer-design.md §5.2, docs/plan-migration-05.md §2.7): `term:data` split by
// tab, between main's events and the islands.
// - One listener on `term:data`, set when the page starts, before the first list, create or attach.
// - An inbox per tab: output of a tab no island holds yet waits there. When main creates a tab, its snapshot comes
//   before the page knows the tab.
// - An island claims its tab: the inbox is written to it at once, in order, and from then on each chunk is written in the
//   listener itself. No timer, no batching, no Effect per chunk: xterm does its own.
// - The mark `term:attached` (D-047): what came before it is old, and the snapshot after it holds it all. The inbox is
//   emptied, or the island's terminal gets RESET.
// - The keys and the sizes go to main by plain calls, for the same reason (the echo).
// - A tab being closed (P18, `closing` of project-page.js:2325): its output is dropped, written nowhere and kept for
//   nobody, until main refuses the close.
import { Context, Effect, Layer, Schema } from 'effect';
import { Command } from 'effect/ui';
import type { KermachBridge } from '../../../../contract/bridge.ts';
import { Bridge } from './bridge.ts';
import { pending } from './call.ts';

/**
 * ESC c, the full reset of a terminal. It is written, not called as `term.reset()`: xterm parses what is written later,
 * from a queue, and `reset()` works at once and leaves the queue alone, so output written before it would be drawn
 * after it, and the snapshot would repeat it. Through the queue the reset keeps its place. It also ends a control
 * sequence that the old output left open; a `reset()` in the callback of an empty write would not, and the snapshot
 * would be lost in it (test/unit/renderer-term-stream.test.mts).
 */
export const RESET = '\x1bc';

/** Where the output of a tab is written: an xterm. */
export type Writer = { readonly write: (data: string) => void };

/** What the person types in a tab, and the size of its terminal: sent as they are. */
export type Input = {
  readonly write: (data: string) => void;
  readonly resize: (cols: number, rows: number) => void;
};

export type TermStreamShape = {
  /**
   * The island of the tab takes its output from here on; what waited for it is written at once. Ask for the attach only
   * after the claim. A later claim of the same tab takes it over. Returns the release; output after it waits again.
   */
  readonly claim: (sid: string, writer: Writer) => () => void;
  readonly input: (sid: string) => Input;
  /**
   * Call it before the page asks for the list of the tabs, and the returned function with the tabs of the answer: the
   * output that waits for a tab no longer there is dropped. A tab that main is creating is not in the list yet, so its
   * output stays: nothing is dropped if a create was out at either moment, nor what came after the question.
   */
  readonly listing: () => (sids: Iterable<string>) => void;
  /** The link to the daemon is lost. A plain listener: main owns the reconnect, and the page never asks again by itself. */
  readonly onLost: (cb: () => void) => () => void;
  /** The tab is being closed: its output is dropped, and what waited for it too. Returns the end of it (main refused). */
  readonly closing: (sid: string) => () => void;
};

/** The stream over a bridge, and its end: every listener removed. */
export const makeTermStream = (bridge: KermachBridge): TermStreamShape & { readonly close: () => void } => {
  const inboxes = new Map<string, string[]>();
  const writers = new Map<string, Writer>();
  const lost = new Set<() => void>();
  const shut = new Set<string>();
  const creating = (): boolean => pending(bridge, 'term:create') > 0;
  const offs = [
    bridge.term.onData((sid, data) => {
      if (shut.has(sid)) return;
      const w = writers.get(sid);
      if (w) return w.write(data);
      const inbox = inboxes.get(sid);
      if (inbox) inbox.push(data);
      else inboxes.set(sid, [data]);
    }),
    bridge.term.onAttached((sid) => {
      inboxes.delete(sid);
      writers.get(sid)?.write(RESET);
    }),
    bridge.term.onLost(() => {
      for (const cb of Array.from(lost)) cb();
    }),
  ];
  return {
    claim: (sid, writer) => {
      writers.set(sid, writer);
      const waited = inboxes.get(sid);
      inboxes.delete(sid);
      if (waited) for (const data of waited) writer.write(data);
      return () => {
        if (writers.get(sid) === writer) writers.delete(sid);
      };
    },
    input: (sid) => ({
      write: (data) => bridge.term.write(sid, data),
      resize: (cols, rows) => bridge.term.resize(sid, cols, rows),
    }),
    listing: () => {
      const asked = creating() ? [] : Array.from(inboxes.keys());
      return (sids) => {
        if (creating()) return;
        const there = new Set(sids);
        for (const sid of asked) if (!there.has(sid)) inboxes.delete(sid);
      };
    },
    onLost: (cb) => {
      lost.add(cb);
      return () => void lost.delete(cb);
    },
    closing: (sid) => {
      shut.add(sid);
      inboxes.delete(sid);
      return () => void shut.delete(sid);
    },
    close: () => {
      for (const off of offs.splice(0)) off();
    },
  };
};

/** The page's one stream. Its listeners live as long as the scope of its layer. */
export class TermStream extends Context.Service<TermStream, TermStreamShape>()('kermach/TermStream') {
  static readonly layer = Layer.effect(
    TermStream,
    Effect.gen(function* () {
      const bridge = yield* Bridge;
      return yield* Effect.acquireRelease(
        Effect.sync(() => makeTermStream(bridge)),
        (stream) => Effect.sync(stream.close),
      );
    }),
  );
}

/** The output of a tab while main closes it (P18): `on` from the call, off again when main refuses it. */
export class TermQuiet extends Command.Service<TermQuiet>()('kermach/TermQuiet', {
  args: { sid: Schema.String, on: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const stream = yield* TermStream;
      const ends = new Map<string, () => void>();
      return ({ sid, on }) =>
        Effect.sync(() => {
          if (on) {
            if (!ends.has(sid)) ends.set(sid, stream.closing(sid));
            return;
          }
          ends.get(sid)?.();
          ends.delete(sid);
        });
    }),
  );
}
