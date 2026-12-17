// The size of a terminal in its pane (docs/renderer-inventory.md X1), from renderer/terminal.js (`proposed`, `fit`,
// `measureTerminal`): the sums of @xterm/addon-fit, with a check that xterm still draws.
// One function for a tab and for the measuring, so a tab that main creates has the size its island will ask for.
// The cell is the one of WebGL, also for a tab off the screen, which the DOM renderer draws (X3, terminal/webgl.ts).
import { Terminal } from '@xterm/xterm';
import type { ITerminalOptions } from '@xterm/xterm';
import { turnOn, type Cell } from './webgl.ts';

export type Size = { readonly cols: number; readonly rows: number };

/** The private part of xterm 6.0.0 the sums read, as addon-fit does: `dimensions` throws when there is no renderer. */
type Core = {
  readonly _renderService?: {
    readonly _renderer?: { readonly value?: unknown };
    readonly dimensions: { readonly css: { readonly cell: Cell } };
    clear: () => void;
  };
};
const coreOf = (term: Terminal): Core => (term as unknown as { readonly _core: Core })._core;
/** The scroll bar xterm keeps room for when nobody sets its width. */
const SCROLL_BAR = 14;
const px = (value: string): number => parseInt(value, 10);

/**
 * What fits the parent of the terminal. null: nothing to measure yet, or the terminal is closed (t207, t1586).
 * @param cellOf the cell to count by, from the one of the renderer of now (`GlOfTab.cell`)
 */
export const sizeOf = (term: Terminal, cellOf = (own: Cell): Cell => own): Size | null => {
  const render = coreOf(term)._renderService;
  const el = term.element;
  const parent = el?.parentElement;
  if (!el || !parent || !render?._renderer?.value) return null;
  const cell = cellOf(render.dimensions.css.cell);
  if (!cell.width || !cell.height) return null;
  const box = getComputedStyle(parent);
  const own = getComputedStyle(el);
  const pad = (side: string): number => px(own.getPropertyValue(`padding-${side}`)) || 0;
  const bar = term.options.scrollback === 0 ? 0 : term.options.overviewRuler?.width || SCROLL_BAR;
  const width = Math.max(0, px(box.getPropertyValue('width'))) - pad('left') - pad('right') - bar;
  const height = px(box.getPropertyValue('height')) - pad('top') - pad('bottom');
  const cols = Math.max(2, Math.floor(width / cell.width));
  const rows = Math.max(1, Math.floor(height / cell.height));
  return Number.isNaN(cols) || Number.isNaN(rows) ? null : { cols, rows };
};

/** Gives the terminal the size of its pane; `onResize` tells the program. The same size changes nothing. */
export const fit = (term: Terminal, cellOf?: (own: Cell) => Cell): void => {
  const size = sizeOf(term, cellOf);
  if (!size || (size.cols === term.cols && size.rows === term.rows)) return;
  coreOf(term)._renderService?.clear();
  term.resize(size.cols, size.rows);
};

/**
 * The size for main while the window has no tab yet (t277): a terminal of the same options in a pane of the same place,
 * and the same renderer for a moment. null: the place has no size yet.
 */
export const measureTerminal = (host: HTMLElement, options: ITerminalOptions): Size | null => {
  const pane = host.ownerDocument.createElement('div');
  pane.className = 'pane';
  host.append(pane);
  if (!pane.clientWidth || !pane.clientHeight) {
    pane.remove();
    return null;
  }
  const term = new Terminal(options);
  let lose = (): void => {};
  try {
    term.open(pane);
    try {
      lose = turnOn(term).lose;
    } catch {
      // As for a tab: the DOM renderer stays.
    }
    return sizeOf(term);
  } catch {
    return null;
  } finally {
    term.dispose();
    lose();
    pane.remove();
  }
};
