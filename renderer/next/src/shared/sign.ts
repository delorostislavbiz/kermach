// The signs "more", "open" and "folded" of the new pages (D-066): the drawings of icons-data.ts in the colour of the text,
// not the characters U+22EF, U+25BE and U+25B8. Segoe UI does not have those, and each made Chromium ask Windows for
// another font at the start. The panels of the plugins take the same two chevrons from ui.css (--sign-r, --sign-d).
import type { Html } from 'effect/ui/html';
import { SVC } from './icons-data.ts';
import { drawing } from './svg.ts';

type Sign = 'more' | 'chevD' | 'chevR';
/** A chevron fills half of its drawing; without the edges it is as big as the triangle was. */
export const CHEVRON_BOX = '5 5 14 14';

export const sign = <M>(h: Html.H<M>, name: Sign, size: number, style = '') =>
  h
    .el('svg')
    .attrs({
      width: String(size),
      height: String(size),
      viewBox: name === 'more' ? '0 0 24 24' : CHEVRON_BOX,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'data-sign': name,
      'aria-hidden': 'true',
      // `display`: a sheet of a page may make every svg a block, and the sign would leave the line of its words.
      style: `display: inline-block; vertical-align: middle; flex-shrink: 0;${style}`,
    })
    .children(...drawing(h, SVC[name] ?? ''));
