// WebGL of the terminals, only for the tabs on the screen (docs/renderer-inventory.md X3: t1074, t1214, D-271, t1687,
// t1732), ported from renderer/terminal.js (`glOn`, `glOff`, `glSync`, `glLose`, `glCell`). Chromium allows 16 contexts in
// a window: at the 17th the oldest one is lost, and that tab falls back to the DOM renderer.
// - A tab takes a context when it is shown and gives it back 300 ms after it left the screen. Back before that: the
//   context is intact, nothing is made again.
// - A new tab takes one at once while there are few, also when it is not shown yet: so the first size is the one of the
//   WebGL cell, and the first line of the journal says «webgl». It gives it back in the same tick if it is not shown.
// - A lost context: a line of the journal, and the DOM renderer draws the whole screen. The next show tries again.
// - The cell of WebGL is wider than the one of the DOM renderer, so every tab counts its size by the cell of WebGL of its
//   font: otherwise each switch of the tabs would send the program a new size.
// The letter texture (texture.ts), the shared widths (widths.ts) and the time of a switch (switch-time.ts) are beside it.
import type { Terminal } from '@xterm/xterm';
import { WebglAddon } from '@xterm/addon-webgl';
import type { SwitchTime } from './switch-time.ts';
import type { Texture } from './texture.ts';

/** A cell in px of the page. */
export type Cell = { readonly width: number; readonly height: number };
/** How many live contexts there may be for a new tab to take one before it is shown. */
export const GL_START = 8;
/** How long after leaving the screen a tab gives its context back. Giving back is the longest step of a switch. */
export const GL_RELEASE_MS = 300;

type Context = Pick<WebGL2RenderingContext, 'isContextLost' | 'getExtension'>;
type Addon = Pick<WebglAddon, 'activate' | 'dispose' | 'onContextLoss' | 'clearTextureAtlas'>;
const newAddon = (): Addon => new WebglAddon();

/**
 * Turns WebGL on in an open terminal; throws when there is none. `lose` gives the context back to the browser at once: the
 * addon's `dispose` removes the canvas, but the context lives until the garbage is collected (t1732). Call it last.
 */
export const turnOn = (term: Terminal, make = newAddon) => {
  const addon = make();
  term.loadAddon(addon);
  // The private part of addon-webgl 0.19 (test/smoke/term-next.cjs looks that the contexts do end).
  const context = (addon as unknown as { readonly _renderer?: { readonly _gl?: Context } })._renderer?._gl;
  const lose = (): void => {
    try {
      if (context && !context.isContextLost()) context.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Already lost.
    }
  };
  return { addon, lose };
};

/** What a terminal has of the window's WebGL. */
export type GlOfTab = {
  readonly renderer: () => 'webgl' | 'dom';
  /** The cell to count the size by; `own` is the one of the renderer of now. */
  readonly cell: (own: Cell) => Cell;
  /** The tab came on the screen or left it. */
  readonly show: (on: boolean) => void;
  /** Its WebGL is made anew, when it has one (the redraw, X12). */
  readonly again: () => void;
  /** The terminal is disposed: its context goes back at once (D-049). */
  readonly closed: () => void;
};
type Tab = {
  readonly on: boolean;
  readonly log: (line: string) => void;
  /** Counts the size again; the renderer has changed. */
  readonly refit: () => void;
};

type Shared = { readonly texture: Pick<Texture, 'add' | 'drop' | 'shown'>; readonly step: SwitchTime['step'] };

/** WebGL of one window: the contexts and the cells are shared by its terminals. */
export const makeGl = ({ texture, step }: Shared, make = newAddon) => {
  const live = new Set<Terminal>();
  /** The cell of WebGL by the size of the font. */
  const cells = new Map<number, Cell>();

  /** WebGL of a terminal that is open in its pane and has no size yet. */
  const of = (term: Terminal, tab: Tab): GlOfTab => {
    let now: ReturnType<typeof turnOn> | null = null;
    let on = tab.on;
    let shown = tab.on;
    let failed = false;
    let closed = false;
    let release: ReturnType<typeof setTimeout> | undefined;

    const turnOff = (): void => {
      const gl = now;
      if (!gl) return;
      now = null;
      live.delete(term);
      texture.drop(term);
      try {
        gl.addon.dispose();
      } catch {
        // The context is already lost.
      }
      gl.lose();
    };
    /** Another renderer draws from here on: the size (the same one, as a rule) and the whole screen. */
    const redraw = (): void => {
      tab.refit();
      term.refresh(0, term.rows - 1);
    };
    const turnOnHere = (): void => {
      if (now) return;
      try {
        const gl = turnOn(term, make);
        now = gl;
        live.add(term);
        texture.add(term, () => gl.addon.clearTextureAtlas());
        gl.addon.onContextLoss(() => {
          if (now !== gl) return;
          tab.log('webgl потерян, перешёл на DOM');
          turnOff();
          redraw();
        });
      } catch (e) {
        if (!failed) tab.log(`webgl не загрузился: ${String(e)}`);
        failed = true;
      }
    };
    const sync = (): void => {
      if (closed) return;
      if (on && release !== undefined) {
        clearTimeout(release);
        release = undefined;
      }
      if (on === !!now) return;
      if (on) {
        shown = true;
        step('webgl создать', turnOnHere);
        if (now) texture.shown();
        step('подгонка', redraw);
      } else if (!shown) {
        turnOff();
        redraw();
      } else {
        // After the frame of the tab that is shown instead: the person waits only for that one (t1687).
        release ??= setTimeout(() => {
          release = undefined;
          step('webgl отдать', turnOff);
          redraw();
        }, GL_RELEASE_MS);
      }
    };

    if (live.size < GL_START) turnOnHere();
    queueMicrotask(sync);
    return {
      renderer: () => (now ? 'webgl' : 'dom'),
      cell: (own) => {
        const px = term.options.fontSize ?? 0;
        if (now && own.width && own.height) cells.set(px, { width: own.width, height: own.height });
        return cells.get(px) ?? own;
      },
      show: (next) => {
        // Only a change: after a lost context the DOM renderer stays until the tab is shown anew.
        if (next === on) return;
        on = next;
        sync();
      },
      again: () => {
        if (!now) return;
        turnOff();
        turnOnHere();
      },
      closed: () => {
        closed = true;
        clearTimeout(release);
        live.delete(term);
        texture.drop(term);
        now?.lose();
        now = null;
      },
    };
  };
  return { of };
};
export type Gl = ReturnType<typeof makeGl>;
