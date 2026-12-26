// The corners of the looks of the new design: what stays round, and the walk of a page that names every other rounded
// corner. Used by the sizes probe and by the probes of the panels and pages.
'use strict';

/**
 * What stays round, `[selector, the drawn part]`: a switch, a dot of a state, a bubble with a count or with a number, a
 * sample of a colour, the ring of "working" when nothing may move.
 */
const ROUND = [
  ['input[type="checkbox"].k-switch, .dlg .chk input[type="checkbox"]'],
  ['input[type="checkbox"].k-switch, .dlg .chk input[type="checkbox"]', '::before'],
  ['.phead > i, #curTab > i, .status i, .cr > i, .nd, .dot'],
  ['#autosN.new', '::after'],
  ['.wn'],
  // The number of a mark in the list under the address: the same bubble as the mark on the page.
  ['.bnitem > .n'],
  ['.dlg .sw, .dlg .own > i'],
  ['.tab.busy .tt svg, .term.busy .tile svg'],
];

/**
 * In the page: every element and drawn part on the screen under `inside` that has a corner and is not in `round`, and how
 * many elements on the screen were looked at. The function goes to the page as text: it reads nothing from outside.
 */
const rounded = (round, inside) => {
  const found = new Set();
  let seen = 0;
  const name = (el) => el.localName + (el.id ? `#${el.id}` : '') + [...el.classList].map((c) => `.${c}`).join('');
  const all = [...document.querySelectorAll(inside)].flatMap((x) => [x, ...x.querySelectorAll('*')]);
  for (const el of all) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    seen++;
    for (const part of ['', '::before', '::after']) {
      const style = getComputedStyle(el, part || null);
      if (part && (style.content === 'none' || style.content === 'normal' || style.display === 'none')) continue;
      const radius = style.borderRadius;
      if (!radius || /^(0px ?)+$/.test(radius)) continue;
      if (round.some(([of, drawn = '']) => drawn === part && el.matches(of))) continue;
      const up = el.parentElement;
      found.add(`${up ? `${name(up)} > ` : ''}${name(el)}${part}: ${radius}`);
    }
  }
  return { seen, found: [...found] };
};

/**
 * Checks that what is on the screen under `inside` has straight corners in the new design, whatever look the page wears:
 * data-ui is "termius" for the time of the walk, which is one task of the page. Nothing on the screen there is red.
 */
const straight = async (wc, check, where, inside) => {
  const got = await wc.executeJavaScript(`(() => {
    const html = document.documentElement;
    const was = html.getAttribute('data-ui');
    const still = new CSSStyleSheet();
    still.replaceSync('*, *::before, *::after { transition: none !important; }');
    document.adoptedStyleSheets.push(still);
    html.setAttribute('data-ui', 'termius');
    const got = (${String(rounded)})(${JSON.stringify(ROUND)}, ${JSON.stringify(inside)});
    if (was === null) html.removeAttribute('data-ui');
    else html.setAttribute('data-ui', was);
    document.adoptedStyleSheets.pop();
    return got;
  })()`);
  check(`straight corners of the new design: ${where}`, got.seen > 0 && !got.found.length, got.found.join(' | '));
};

module.exports = { ROUND, rounded, straight };
