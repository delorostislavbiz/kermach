// The island of a tab (docs/renderer-design.md §5.5, docs/renderer-inventory.md X1): an xterm in the pane of the tab, made
// when the pane is in the page and closed with it. The runtime draws the pane and nothing inside it.
// - The order: the terminal, its first size, then the claim of the tab's output (adapter/term-stream.ts), then `opened`.
//   The page asks main for the attach on `opened`, so the tab is claimed before the snapshot comes, and main knows its size.
// - A new font or theme changes the open terminal; nothing is made again, and the text stays.
// - A tab that is shown gets its size and the focus; nothing is attached again.
// - After a lost link the tab keeps its terminal and its claim; the page attaches again, and the mark of the stream
//   clears the old text before the snapshot.
// - A tab off the screen keeps its terminal and its output. The page hides a pane by `visibility`, so it has a size.
// - WebGL draws only a tab on the screen (X3, terminal/webgl.ts); the size is by its cell on the screen and off it.
// An island holds one tab for its life: the pane is keyed by the sid.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Terminal } from '@xterm/xterm';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Bridge } from '../adapter/bridge.ts';
import { TermStream, type TermStreamShape } from '../adapter/term-stream.ts';
import { offerScreen, readScreen } from './buffer.ts';
import { fit, sizeOf, type Size } from './fit.ts';
import { makeKeepCursor } from './keep-cursor.ts';
import { contrastOf, termOptions, type TermTheme } from './options.ts';
import { makeGl, type Gl, type GlOfTab } from './webgl.ts';

/** `on`: the tab is on the screen. `notice`: main's word on the tab, written in the terminal when it changes. */
type Given = {
  readonly font: number;
  readonly theme: TermTheme;
  readonly on?: boolean;
  readonly notice?: string;
};
type Deps = {
  /** WebGL of the window, shared by its islands. */
  readonly webgl: Gl;
  readonly stream: Pick<TermStreamShape, 'claim' | 'input'>;
  /** A line of the journal. */
  readonly log: (line: string) => void;
};

/** An island without the runtime: the terminal in `pane`, and what may change or end it. */
export const openIsland = (pane: HTMLElement, sid: string, given: Given, { stream, log, webgl }: Deps) => {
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
  const refit = (): void =>
    keep.keepCursor(
      term,
      () => fit(term, gl.cell),
      () => sizeOf(term, gl.cell),
    );
  // Before the first size, so that it is the one by the cell of WebGL.
  const gl: GlOfTab = webgl.of(term, { on: !!given.on, log, refit });
  /** At the opening: a tab that is not on the screen gives WebGL back right after. */
  const renderer = gl.renderer();
  // At once: the buffer is empty, so there is no cursor to keep.
  fit(term, gl.cell);
  const sizes = new ResizeObserver(refit);
  sizes.observe(pane);
  const release = stream.claim(sid, term);
  const say = (text: string | undefined): void => {
    if (text) term.write(`\r\n\x1b[38;2;141;145;165m[${text}]\x1b[0m\r\n`);
  };
  say(given.notice);
  if (given.on) term.focus();
  return {
    renderer,
    unicode: term.unicode.activeVersion,
    size: (): Size => ({ cols: term.cols, rows: term.rows }),
    read: () => readScreen(term),
    change: (next: Given): void => {
      if (JSON.stringify(next.theme) !== JSON.stringify(now.theme)) {
        term.options.theme = next.theme;
        term.options.minimumContrastRatio = contrastOf(next.theme);
      }
      if (next.font !== now.font) {
        term.options.fontSize = next.font;
        refit();
      }
      if (next.notice !== now.notice) say(next.notice);
      gl.show(!!next.on);
      // Its pane has the class `on` by now: a hidden element takes no focus.
      if (next.on && !now.on) {
        refit();
        term.focus();
      }
      now = next;
    },
    close: (): void => {
      release();
      sizes.disconnect();
      term.dispose();
      gl.closed();
    },
  };
};

/**
 * What an island tells its page. `opened`: the tab is claimed; the size is the one for the attach. It comes again when
 * `link` is another one. The rest is for the
 * journal: what draws the terminal (`webgl` or `dom`) and the version of the widths.
 */
export const Told = Schema.Struct({
  what: Schema.Literal('opened'),
  cols: Schema.Finite,
  rows: Schema.Finite,
  renderer: Schema.String,
  unicode: Schema.String,
});
export type Told = typeof Told.Type;

/** One for the page. */
const webgl = makeGl();

/** The work of a tab's pane. `font` is in px of the page (`fontPx`), `theme` is `themeOf` of the look. */
export const Xterm = Mount.makeStream(
  'Xterm',
  {
    args: {
      sid: Schema.String,
      font: Schema.Finite,
      theme: Schema.Record(Schema.String, Schema.String),
      on: Schema.Boolean,
      notice: Schema.String,
      /** Another number: the link was lost and is back, and the page needs the size for a new attach. */
      link: Schema.Finite,
    },
  },
  (pane: HTMLElement, { sid, link, ...given }, changes) =>
    Stream.callback<Told, never, Bridge | TermStream>((queue: Queue.Queue<Told, Cause.Done>) =>
      Effect.gen(function* () {
        const bridge = yield* Bridge;
        const stream = yield* TermStream;
        const island = yield* Effect.acquireRelease(
          Effect.sync(() => openIsland(pane, sid, given, { stream, log: bridge.log, webgl })),
          (opened) => Effect.sync(opened.close),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => offerScreen(sid, island.read)),
          (off) => Effect.sync(off),
        );
        const tell = () =>
          Queue.offerUnsafe(queue, {
            what: 'opened',
            ...island.size(),
            renderer: island.renderer,
            unicode: island.unicode,
          });
        tell();
        let round = link;
        yield* changes.pipe(
          Stream.runForEach((next) =>
            Effect.sync(() => {
              island.change(next);
              if (next.link === round) return;
              round = next.link;
              tell();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
