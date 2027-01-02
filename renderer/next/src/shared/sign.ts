// The signs "more", "open" and "folded" of the new pages (D-066): the drawings of icons-data.ts in the colour of the text,
// not the characters U+22EF, U+25BE and U+25B8. Segoe UI does not have those, and each made Chromium ask Windows for
// another font at the start. The panels of the plugins take the same two chevrons from ui.css (--sign-r, --sign-d).
// `wide` and `narrow` stand for U+2922 and U+2921, which it does not have either.
import type { Html } from 'effect/ui/html';
import { SVC } from './icons-data.ts';
import { drawing } from './svg.ts';

type Sign = 'more' | 'chevD' | 'chevR' | 'x' | 'plus' | keyof typeof OWN;
/** The drawings that are only signs: the arrows out of the middle and back to it. */
const OWN = {
  wide: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  narrow: '<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/>',
};
/** A chevron fills half of its drawing; without the edges it is as big as the triangle was. */
export const CHEVRON_BOX = '5 5 14 14';

/** The sign of an error before its words, in its own colour: the shared part .k-sign (ui-kermach.css). */
export const errorSign = <M>(h: Html.H<M>) => h.i.class('k-sign').attrs({ 'data-k': 'stopped', 'aria-hidden': 'true' });

export const sign = <M>(h: Html.H<M>, name: Sign, size: number, style = '') =>
  h
    .el('svg')
    .attrs({
      width: String(size),
      height: String(size),
      viewBox: name === 'chevD' || name === 'chevR' ? CHEVRON_BOX : '0 0 24 24',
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
    .children(...drawing(h, name in OWN ? OWN[name as keyof typeof OWN] : (SVC[name] ?? '')));
