// The widths of letters of the DOM renderer, shared by the terminals of the window (docs/renderer-inventory.md X3: t2132),
// ported from renderer/terminal.js (`shareWidths`, `widthMemo`). A tab that gave WebGL back gets a new DOM renderer with an
// empty table of its own, and it would measure every letter of the screen: about 100 ms after each switch.
// The key is all that a width depends on: the font and its size, the DPI, the weight and the slant, the text. xterm sets the
// font on the container of its measuring elements, not on the elements, so it is read from the table's own fields; without
// them there is no shared table (t2132). Zero is not kept, as in xterm.
import type { Terminal } from '@xterm/xterm';

/** The private table of xterm 6.0.0 (`WidthCache`). */
type Table = {
  readonly _font?: string;
  readonly _fontSize?: number;
  readonly _measureElements?: readonly (HTMLElement | undefined)[];
};
type Measure = (this: Table, text: string, variant: number) => number;
type Proto = { _measure?: Measure };
type Core = {
  readonly _core: {
    readonly _renderService?: { readonly _renderer?: { readonly value?: { readonly _widthCache?: Table } } };
  };
};

const MOST = 20000;
const widths = new Map<string, number>();
const patched = new WeakSet<Proto>();

/** The DPI changed or a font came: the widths are other ones. */
export const forgetWidths = (): void => widths.clear();

/**
 * Puts the shared table under xterm's own: `_measure` of the prototype is replaced, once. Call it on an open terminal
 * before its WebGL, while the DOM renderer is there. Another xterm without these fields measures by itself.
 */
export const shareWidths = (term: Terminal): void => {
  const table = (term as unknown as Core)._core._renderService?._renderer?.value?._widthCache;
  const proto: Proto | null = table ? Object.getPrototypeOf(table) : null;
  const own = proto?._measure;
  if (!proto || typeof own !== 'function' || patched.has(proto)) return;
  patched.add(proto);
  proto._measure = function (text, variant) {
    const style = this._measureElements?.[variant]?.style;
    if (!style || !this._font || !this._fontSize) return own.call(this, text, variant);
    const key = `${this._font}|${this._fontSize}|${window.devicePixelRatio}|${style.fontWeight}|${style.fontStyle}|${text}`;
    const known = widths.get(key);
    if (known !== undefined) return known;
    const width = own.call(this, text, variant);
    if (width > 0) {
      if (widths.size > MOST) widths.clear();
      widths.set(key, width);
    }
    return width;
  };
};
