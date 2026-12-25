// What is painted on a page of the projects window, for the checks that hold it to the record of the one of 1.3.0.
'use strict';

/**
 * What is painted under the parts of the page (`PARTS`): each element with its classes, tooltip, own text, place, the styles that
 * a person sees, and the attributes by which plugins and probes find it. Two classes are left out: `k-in`, the coming in
 * of the cards, which ends with the second list, and `nokbd`, the hint of the search. Of a part that is not shown only the
 * part itself is told. `xmlns` in the text of a drawing says nothing in HTML.
 */
const PAINTED = `(() => {
  const STYLES = ['display', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight',
    'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-overflow', 'white-space', 'text-align', 'border-top',
    'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'outline', 'opacity', 'padding', 'margin',
    'overflow', 'cursor', 'visibility', 'transition', 'fill', 'stroke', 'transform', '-webkit-app-region', '--c'];
  // Compared on their own (what a field holds is item.value below), or a name that the legacy page did not have. data-i18n was how i18n.js found its texts.
  const OWN = ['class', 'id', 'style', 'title', 'value', 'checked', 'type', 'data-testid', 'data-focus'];
  // The hooks of the new window "Settings" (data-id of a section and so on): the legacy page had none; settings-next.cjs leaves them out too.
  const HOOKS = ['data-id', 'data-plugin', 'data-z', 'data-w', 'data-bad', 'data-ids'];
  const SVG = 'http://www.w3.org/2000/svg';
  // A hidden window makes no frames, so a change of the look would leave a colour half way: the transitions end here.
  // By hand only, to see what a slow runner gives: SMOKE_HOLD_TURN=1 holds the arrow of a group at the start of its turn
  // (kTurnOpen and kTurnShut of renderer/ui-kermach-projects.css, 0.25 s).
  const turns = document.getAnimations().filter((a) => /^kTurn/.test(a.animationName || ''));
  if (${process.env.SMOKE_HOLD_TURN === '1'}) for (const a of turns) { a.pause(); a.currentTime = 0; }
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  // So does the turn of an arrow: how far it has come says when the page was read, not how it looks (run 49930918660).
  for (const a of turns) a.finish();
  const out = [];
  const walk = (el, at) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const svg = el.namespaceURI === SVG;
    const classes = [...el.classList].filter((c) => c !== 'k-in' && c !== 'nokbd').sort();
    const name = at + '/' + el.localName + (el.id && !svg ? '#' + el.id : '') + classes.map((c) => '.' + c).join('');
    const item = { name, svg, title: el.getAttribute('title') || '', box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(' ') };
    item.text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
    if (svg) item.attrs = [...el.attributes].filter((a) => a.name !== 'style' && a.name !== 'xmlns').map((a) => a.name + '=' + a.value).sort().join(' ');
    else item.attrs = [...el.attributes].filter((a) => !OWN.includes(a.name) && !a.name.startsWith('data-i18n') && !(HOOKS.includes(a.name) && el.closest('.dlg.set'))).map((a) => a.name + '=' + a.value).sort().join(' ');
    if (el.localName === 'input') item.value = [el.type, el.value, el.checked].join(' ');
    if (el.localName === 'img') item.attrs = el.getAttribute('src').slice(0, 60);
    for (const s of STYLES) item[s] = cs.getPropertyValue(s);
    out.push(item);
    if (!svg && cs.display === 'none') return;
    // An element with display:contents has no box: its children are the ones of its parent (the bottom of the new "Settings").
    const kids = (e) => [...e.children].flatMap((c) => (getComputedStyle(c).display === 'contents' ? kids(c) : [c]));
    const shown = kids(el).filter((c) => svg || getComputedStyle(c).display !== 'none');
    shown.forEach((c, i) => walk(c, name + '[' + i + ']'));
  };
  for (const at of PARTS) {
    const el = document.querySelector(at);
    if (el) walk(el, '');
    else out.push({ name: 'no ' + at });
  }
  return out;
})`;
exports.paintedOf = (...parts) => `${PAINTED.replace('PARTS', JSON.stringify(parts))}()`;
