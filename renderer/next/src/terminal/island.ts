// The island of a tab (docs/renderer-design.md §5.5, docs/renderer-inventory.md X1): an xterm in the pane of the tab, made
// when the pane is in the page and closed with it. The runtime draws the pane and nothing inside it.
// - The order: the terminal, its first size, then the claim of the tab's output (adapter/term-stream.ts), then `opened`.
//   The page asks main for the attach on `opened`, so the tab is claimed before the snapshot comes, and main knows its size.
// - A new font or theme changes the open terminal; nothing is made again, and the text stays.
// - A tab off the screen keeps its terminal and its output. The page hides a pane by `visibility`, so it has a size.
// An island holds one tab for its life: the pane is keyed by the sid.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Terminal } from '@xterm/xterm';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Bridge } from '../adapter/bridge.ts';
import { TermStream, type TermStreamShape } from '../adapter/term-stream.ts';
import { fit, sizeOf, type Size } from './fit.ts';
import { makeKeepCursor } from './keep-cursor.ts';
import { contrastOf, termOptions, type TermTheme } from './options.ts';

type Given = { readonly font: number; readonly theme: TermTheme };
type Deps = {
  readonly stream: Pick<TermStreamShape, 'claim' | 'input'>;
  /** A line of the journal. */
  readonly log: (line: string) => void;
};

/** An island without the runtime: the terminal in `pane`, and what may change or end it. */
export const openIsland = (pane: HTMLElement, sid: string, given: Given, { stream, log }: Deps) => {
  const keep = makeKeepCursor(log, /Win/.test(navigator.platform));
  let now = given;
  const term = new Terminal(termOptions(given.theme, given.font));
  // The widths of characters by Unicode 11: an emoji takes two cells.
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  const input = stream.input(sid);
  term.onData(input.write);
  // Before the first size: main makes a terminal of 80x24 and must hear the real one.
  term.onResize(({ cols, rows }) => input.resize(cols, rows));
  term.open(pane);
  // At once: the buffer is empty, so there is no cursor to keep.
  fit(term);
  const refit = (): void =>
    keep.keepCursor(
      term,
      () => fit(term),
      () => sizeOf(term),
    );
  const sizes = new ResizeObserver(refit);
  sizes.observe(pane);
  const release = stream.claim(sid, term);
  return {
    size: (): Size => ({ cols: term.cols, rows: term.rows }),
    change: (next: Given): void => {
      if (JSON.stringify(next.theme) !== JSON.stringify(now.theme)) {
        term.options.theme = next.theme;
        term.options.minimumContrastRatio = contrastOf(next.theme);
      }
      if (next.font !== now.font) {
        term.options.fontSize = next.font;
        refit();
      }
      now = next;
    },
    close: (): void => {
      release();
      sizes.disconnect();
      term.dispose();
    },
  };
};

/** What an island tells its page. `opened`: the tab is claimed; the size is the one for the attach. */
export const Told = Schema.Struct({ what: Schema.Literal('opened'), cols: Schema.Finite, rows: Schema.Finite });
export type Told = typeof Told.Type;

/** The work of a tab's pane. `font` is in px of the page (`fontPx`), `theme` is `themeOf` of the look. */
export const Xterm = Mount.makeStream(
  'Xterm',
  { args: { sid: Schema.String, font: Schema.Finite, theme: Schema.Record(Schema.String, Schema.String) } },
  (pane: HTMLElement, { sid, font, theme }, changes) =>
    Stream.callback<Told, never, Bridge | TermStream>((queue: Queue.Queue<Told, Cause.Done>) =>
      Effect.gen(function* () {
        const bridge = yield* Bridge;
        const stream = yield* TermStream;
        const island = yield* Effect.acquireRelease(
          Effect.sync(() => openIsland(pane, sid, { font, theme }, { stream, log: bridge.log })),
          (opened) => Effect.sync(opened.close),
        );
        Queue.offerUnsafe(queue, { what: 'opened', ...island.size() });
        yield* changes.pipe(
          Stream.runForEach((next) => Effect.sync(() => island.change(next))),
          Effect.forkScoped,
        );
      }),
    ),
);
