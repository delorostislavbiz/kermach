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
import { isMac } from '../shared/keys.ts';
import { offerScreen, readScreen } from './buffer.ts';
import { fit, sizeOf, type Size } from './fit.ts';
import { makeKeepCursor } from './keep-cursor.ts';
import { contrastOf, termOptions, type TermTheme } from './options.ts';
import { isRedraw, redraw } from './redraw.ts';
import { makeSwitchTime, type SwitchTime } from './switch-time.ts';
import { makeTexture, type Texture } from './texture.ts';
import { makeGl, type Gl, type GlOfTab } from './webgl.ts';
import { shareWidths } from './widths.ts';

/**
 * `on`: the tab is on the screen; `asked`: when the page was asked to show it (`performance.now()`), 0 for nobody asked.
 * `notice`: main's word on the tab, written in the terminal when it changes.
 */
type Given = {
  readonly font: number;
  readonly theme: TermTheme;
  readonly on?: boolean;
  readonly asked?: number;
  readonly notice?: string;
};
type Deps = {
  /** WebGL of the window, shared by its islands. */
  readonly webgl: Gl;
  readonly texture: Pick<Texture, 'clearAll'>;
  readonly time: Pick<SwitchTime, 'begin' | 'step' | 'drawn'>;
  /** The person asks for the screen again (X12): the page asks main for the attach. */
  readonly onRedraw: () => void;
  readonly stream: Pick<TermStreamShape, 'claim' | 'input'>;
  /** A line of the journal. */
  readonly log: (line: string) => void;
};

/** An island without the runtime: the terminal in `pane`, and what may change or end it. */
export const openIsland = (pane: HTMLElement, sid: string, given: Given, deps: Deps) => {
  const { stream, log, webgl, texture, time } = deps;
  const keep = makeKeepCursor(log, /Win/.test(navigator.platform));
  const mac = isMac();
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
  // Before WebGL: the table is the one of the DOM renderer.
  shareWidths(term);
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
  term.onRender(time.drawn);
  term.attachCustomKeyEventHandler((ev) => {
    if (!isRedraw(ev, mac)) return true;
    ev.preventDefault();
    if (!ev.repeat) redraw(gl, texture, deps.onRedraw);
    return false;
  });
  const sizes = new ResizeObserver(refit);
  sizes.observe(pane);
  const release = stream.claim(sid, term);
  const say = (text: string | undefined): void => {
    if (text) term.write(`\r\n\x1b[38;2;141;145;165m[${text}]\x1b[0m\r\n`);
  };
  say(given.notice);
  const focus = (): void => time.step('фокус', () => term.focus());
  if (given.on) {
    time.begin(log, given.asked);
    focus();
  }
  return {
    renderer,
    unicode: term.unicode.activeVersion,
    size: (): Size => ({ cols: term.cols, rows: term.rows }),
    read: () => readScreen(term),
    change: (next: Given): void => {
      if (JSON.stringify(next.theme) !== JSON.stringify(now.theme)) {
        term.options.theme = next.theme;
        term.options.minimumContrastRatio = contrastOf(next.theme);
        texture.clearAll();
      }
      if (next.font !== now.font) {
        term.options.fontSize = next.font;
        refit();
        texture.clearAll();
      }
      if (next.notice !== now.notice) say(next.notice);
      if (next.on && !now.on) time.begin(log, next.asked);
      gl.show(!!next.on);
      // Its pane has the class `on` by now: a hidden element takes no focus.
      if (next.on && !now.on) {
        time.step('подгонка', refit);
        focus();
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
 * What an island tells its page. `opened`: the tab is claimed, and it comes again when `link` is another one; `redraw`:
 * the person asks for the screen again, the tab is claimed as before. Both ask for the attach, and the size is the one
 * for it. The rest is for the
 * journal: what draws the terminal (`webgl` or `dom`) and the version of the widths.
 */
export const Told = Schema.Struct({
  what: Schema.Literals(['opened', 'redraw']),
  cols: Schema.Finite,
  rows: Schema.Finite,
  renderer: Schema.String,
  unicode: Schema.String,
});
export type Told = typeof Told.Type;

/** One for the page. */
const time = makeSwitchTime();
const texture = makeTexture(time.step);
const webgl = makeGl({ texture, step: time.step });

/** The work of a tab's pane. `font` is in px of the page (`fontPx`), `theme` is `themeOf` of the look. */
export const Xterm = Mount.makeStream(
  'Xterm',
  {
    args: {
      sid: Schema.String,
      font: Schema.Finite,
      theme: Schema.Record(Schema.String, Schema.String),
      on: Schema.Boolean,
      asked: Schema.Finite,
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
        texture.watch();
        const tell = (what: Told['what']): void => {
          const { renderer, unicode } = island;
          Queue.offerUnsafe(queue, { what, ...island.size(), renderer, unicode });
        };
        const island = yield* Effect.acquireRelease(
          Effect.sync(() =>
            openIsland(pane, sid, given, {
              stream,
              log: bridge.log,
              webgl,
              texture,
              time,
              onRedraw: () => tell('redraw'),
            }),
          ),
          (opened) => Effect.sync(opened.close),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => offerScreen(sid, island.read)),
          (off) => Effect.sync(off),
        );
        tell('opened');
        let round = link;
        yield* changes.pipe(
          Stream.runForEach((next) =>
            Effect.sync(() => {
              island.change(next);
              if (next.link === round) return;
              round = next.link;
              tell('opened');
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
