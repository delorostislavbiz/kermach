// The island of a tab (docs/renderer-design.md §5.5, docs/renderer-inventory.md X1): an xterm in the pane of the tab, made
// when the pane is in the page and closed with it. The runtime draws the pane and nothing inside it.
// - The order: the terminal, its first size, then the claim of the tab's output (adapter/term-stream.ts), then `opened`.
//   The page asks main for the attach on `opened`, so the tab is claimed before the snapshot comes, and main knows its size.
// - A new font or theme changes the open terminal; nothing is made again, and the text stays.
// - A tab that is shown gets its size and the focus; nothing is attached again. While a question or a menu is open the
//   focus stays there, and the tab gets it when that has gone (D-053).
// - After a lost link the tab keeps its terminal and its claim; the page attaches again, and the mark of the stream
//   clears the old text before the snapshot.
// - A tab off the screen keeps its terminal and its output. The page hides a pane by `visibility`, so it has a size.
// - The keys, the mouse, the paste and the drop (X4-X7) are input.ts, the links (X8-X10) open-link.ts. What only the page
//   can do, the page is told: a key of the tabs, the question about a paste of several lines, the menu of a link; the answer
//   comes back with the arguments. The focus comes back only to a tab on the screen, and not under another menu (D-051).
// - WebGL draws only a tab on the screen (X3, terminal/webgl.ts); the size is by its cell on the screen and off it.
// An island holds one tab for its life: the pane is keyed by the sid.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { Terminal } from '@xterm/xterm';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { Bridge } from '../adapter/bridge.ts';
import { System, type SystemShape } from '../adapter/system.ts';
import { TermStream, type TermStreamShape } from '../adapter/term-stream.ts';
import { isMac } from '../shared/keys.ts';
import { whenFree } from '../shared/surface.ts';
import { withTrust } from '../shared/trust-host.ts';
import { offerScreen, readScreen } from './buffer.ts';
import { fit, sizeOf, type Size } from './fit.ts';
import { openImageCard } from './image-card.ts';
import { openInput } from './input.ts';
import { makeKeepCursor } from './keep-cursor.ts';
import { TabKey } from './keys.ts';
import { Chosen, Hints, LinkMenu, openLinks, type Openers } from './open-link.ts';
import { pluginOpeners } from './openers.ts';
import { contrastOf, termOptions, type TermTheme } from './options.ts';
import { Answer, oneQuestion, type Question } from './paste.ts';
import { oneAtATime } from './question.ts';
import { redraw } from './redraw.ts';
import { makeSwitchTime, type SwitchTime } from './switch-time.ts';
import { makeTexture, type Texture } from './texture.ts';
import { makeGl, type Gl, type GlOfTab } from './webgl.ts';
import { shareWidths } from './widths.ts';

/**
 * `on`: the tab is on the screen; `asked`: when the page was asked to show it (`performance.now()`), 0 for nobody asked.
 * `notice`: main's word on the tab, written in the terminal when it changes. `copySelect`: the setting, on when there is none.
 * `answer`: the one to the last question of this terminal about a paste; `chosen`: the one to its last menu of a link.
 * `hints`: the ones of a link under the mouse, in the language of the page. `failure`: why the tab of an "Error" has no
 * terminal (P26), written in red once, when it opens. `focus`: 0 is a terminal in view in a part of a layout that is not the
 * tab on the screen, and it takes no focus (P34, project-page.js:596); another number gives the focus to the one on the
 * screen, or gives it back (the legacy `refocus`, after the "+" menu is closed with Esc).
 */
type Given = {
  readonly font: number;
  readonly theme: TermTheme;
  readonly on?: boolean;
  readonly asked?: number;
  readonly notice?: string;
  readonly copySelect?: boolean;
  readonly answer?: Answer | null;
  readonly chosen?: Chosen | null;
  readonly hints?: Hints;
  readonly failure?: string;
  readonly focus?: number;
};
/** The menu of a link, at a point of the window. */
type MenuAt = { readonly id: number; readonly menu: LinkMenu; readonly x: number; readonly y: number };
type Deps = {
  /** WebGL of the window, shared by its islands. */
  readonly webgl: Gl;
  readonly texture: Pick<Texture, 'clearAll'>;
  readonly time: Pick<SwitchTime, 'begin' | 'step' | 'drawn'>;
  /** The person asks for the screen again (X12): the page asks main for the attach. */
  readonly onRedraw: () => void;
  /** A key of the tabs, which the program does not get. */
  readonly onTabKey: (key: TabKey, shift: boolean) => void;
  readonly onAsk: (question: Question) => void;
  readonly onMenu: (menu: MenuAt) => void;
  readonly openers: () => Openers;
  readonly system: Omit<SystemShape, 'log'>;
  readonly stream: Pick<TermStreamShape, 'claim' | 'input'>;
  /** A line of the journal. */
  readonly log: (line: string) => void;
};

/** In view, and the tab on the screen: the focus is for it. */
const takes = (given: Given): boolean => !!given.on && given.focus !== 0;

/** An island without the runtime: the terminal in `pane`, and what may change or end it. */
export const openIsland = (pane: HTMLElement, sid: string, given: Given, deps: Deps) => {
  const { stream, log, webgl, texture, time } = deps;
  const keep = makeKeepCursor(log, /Win/.test(navigator.platform));
  let now = given;
  const term = new Terminal(termOptions(given.theme, given.font));
  // The widths of characters by Unicode 11: an emoji takes two cells.
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  const input = stream.input(sid);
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
  const say = (text: string | undefined): void => {
    if (text) term.write(`\r\n\x1b[38;2;141;145;165m[${text}]\x1b[0m\r\n`);
  };
  const { ask, answer } = oneQuestion(deps.onAsk);
  const menus = oneAtATime<Omit<MenuAt, 'id'>, string>(deps.onMenu);
  let noFocus = (): void => {};
  const focusBy = (work: () => void): void => {
    noFocus();
    noFocus = whenFree(pane.ownerDocument, work);
  };
  /** After a question or a menu of this terminal. The tab may have left the screen since it was asked. */
  const refocus = (): void => {
    if (takes(now)) focusBy(() => term.focus());
  };
  const mac = isMac();
  const { clipRead, clipWrite, filePath, openLink, linkHas, linkProject, linkTerminal, image } = deps.system;
  const closeInput = openInput(pane, term, {
    clipRead,
    clipWrite,
    filePath,
    mac,
    write: input.write,
    copySelect: () => now.copySelect !== false,
    tabKey: deps.onTabKey,
    redraw: () => redraw(gl, texture, deps.onRedraw),
    ask,
    say,
    focus: refocus,
  });
  const card = openImageCard(pane, term, {
    text: (of) => now.hints?.[of] ?? '',
    image,
    sid: () => sid,
  });
  // After the input, whose listeners of the mouse come first. All that xterm has for the program goes through it.
  const links = openLinks(pane, term, {
    openLink,
    linkHas,
    linkProject,
    // A press in the menu of the link: the question is about that folder.
    linkTerminal: (target) => withTrust(() => linkTerminal(target)),
    clipWrite,
    mac,
    write: input.write,
    say,
    openers: deps.openers,
    menu: (menu, x, y) => menus.ask({ menu, x, y }),
    hint: (of) => now.hints?.[of] ?? '',
    images: card,
    focus: refocus,
  });
  term.onData(links.data);
  const sizes = new ResizeObserver(refit);
  sizes.observe(pane);
  const release = stream.claim(sid, term);
  say(given.notice);
  // As the legacy `errorTab`: red, without the brackets of a word of main.
  if (given.failure) term.write(`\x1b[31m${given.failure.replace(/\n/g, '\r\n')}\x1b[0m\r\n`);
  const focus = (): void => focusBy(() => time.step('фокус', () => term.focus()));
  if (takes(given)) {
    time.begin(log, given.asked);
    focus();
  }
  // In view in another part and pressed, or the focus came into it: its part is chosen, and the press has given the focus
  // already (project-page.js:702 `focusPart`). A word pressed beside the terminal must not send the keys into it.
  let pressed = false;
  const press = (): void => void (pressed = !!now.on && !takes(now));
  pane.addEventListener('mousedown', press, true);
  pane.addEventListener('focusin', press, true);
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
      // Another tab is on the screen, one in view in another part too (project-page.js:588).
      const chosen = takes(next) && !takes(now) && !pressed;
      if (chosen) time.begin(log, next.asked);
      if (takes(now) && takes(next) && next.focus !== now.focus) refocus();
      gl.show(!!next.on);
      // Its pane has the class `on` by now: a hidden element takes no focus.
      if (chosen) time.step('подгонка', refit);
      else if (next.on && !now.on) refit();
      if (!takes(next)) noFocus();
      else if (chosen) focus();
      if (takes(next) || !next.on) pressed = false;
      now = next;
      if (next.answer) answer(next.answer);
      if (next.chosen) menus.answer(next.chosen.id, next.chosen.pick);
    },
    close: (): void => {
      noFocus();
      pane.removeEventListener('mousedown', press, true);
      pane.removeEventListener('focusin', press, true);
      release();
      closeInput();
      links.close();
      card.close();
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
export const Claimed = Schema.Struct({
  what: Schema.Literals(['opened', 'redraw']),
  cols: Schema.Finite,
  rows: Schema.Finite,
  renderer: Schema.String,
  unicode: Schema.String,
});
export type Claimed = typeof Claimed.Type;
/**
 * `tab`: a key of the tabs; `ask`: whether to paste this many lines; `menu`: what to do with a link. The answers go into the
 * arguments.
 */
export const Told = Schema.Union([
  Claimed,
  Schema.Struct({ what: Schema.Literal('tab'), key: TabKey, shift: Schema.Boolean }),
  Schema.Struct({ what: Schema.Literal('ask'), id: Schema.Finite, lines: Schema.Finite }),
  Schema.Struct({
    what: Schema.Literal('menu'),
    id: Schema.Finite,
    menu: LinkMenu,
    x: Schema.Finite,
    y: Schema.Finite,
  }),
]);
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
      copySelect: Schema.Boolean,
      answer: Schema.NullOr(Answer),
      chosen: Schema.NullOr(Chosen),
      hints: Hints,
      failure: Schema.String,
      focus: Schema.Finite,
      /** Another number: the link was lost and is back, and the page needs the size for a new attach. */
      link: Schema.Finite,
    },
  },
  (pane: HTMLElement, { sid, link, ...given }, changes) =>
    Stream.callback<Told, never, Bridge | System | TermStream>((queue: Queue.Queue<Told, Cause.Done>) =>
      Effect.gen(function* () {
        const bridge = yield* Bridge;
        const stream = yield* TermStream;
        const system = yield* System;
        texture.watch();
        const tell = (what: Claimed['what']): void => {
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
              onTabKey: (key, shift) => void Queue.offerUnsafe(queue, { what: 'tab', key, shift }),
              onAsk: ({ id, lines }) => void Queue.offerUnsafe(queue, { what: 'ask', id, lines }),
              onMenu: (menu) => void Queue.offerUnsafe(queue, { what: 'menu', ...menu }),
              openers: pluginOpeners,
              system,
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
