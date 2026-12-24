// What is painted on a page of the projects window, for the checks that hold the new page against the one of 1.3.0.
'use strict';

/**
 * What is painted under the parts of the page (`PARTS`): each element with its classes, tooltip, own text, place, the styles that
 * a person sees, and the attributes by which plugins and probes find it. Two classes are left out: `k-in`, the coming in
 * of the cards, which ends with the second list, and `nokbd`, the hint of the search. Of a part that is not shown only the
 * part itself is told. `xmlns` in the text of a legacy drawing says nothing in HTML.
 */
const PAINTED = `(() => {
  // divergence: D-066
  // The new page draws the signs "more", "open" and "next menu", the legacy one writes characters. In these places, and in
  // no other, a character of the legacy page gives way to the drawing of the new one (renderer/next/src/shared/sign.ts) with
  // its size, and the rest is compared as it was. A character left on the new page has no drawing, and is a difference:
  // only the legacy page is changed here.
  const DRAWN = {
    '⋯': { box: '0 0 24 24', body: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>', name: 'more' },
    '▾': { box: '5 5 14 14', body: '<path d="M6 9l6 6 6-6"/>', name: 'chevD' },
    '▸': { box: '5 5 14 14', body: '<path d="M9 6l6 6-6 6"/>', name: 'chevR' },
  };
  const PLACES = [['#addMenu .dd', 9, ''], ['#navMore', 16, ''], ['#secList .more', 15, ''], ['#list .more', 15, ''], ['.dlg-menu .item span', 9, 'margin-left: 5px']];
  if (!location.pathname.includes('/dist/'))
    for (const [place, size, style] of PLACES)
      for (const el of document.querySelectorAll(place))
        for (const n of [...el.childNodes]) {
          const d = n.nodeType === 3 && DRAWN[n.data.trim().slice(-1)];
          if (!d) continue;
          const t = document.createElement('template');
          t.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="' + d.box + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" data-sign="' + d.name + '" aria-hidden="true" style="display: inline-block; vertical-align: middle; flex-shrink: 0; ' + style + '">' + d.body + '</svg>';
          n.data = n.data.trim().slice(0, -1).trim();
          n.after(t.content);
        }
  const STYLES = ['display', 'color', 'background-color', 'background-image', 'font-family', 'font-size', 'font-weight',
    'font-style', 'line-height', 'letter-spacing', 'text-transform', 'text-overflow', 'white-space', 'text-align', 'border-top',
    'border-right', 'border-bottom', 'border-left', 'border-radius', 'box-shadow', 'outline', 'opacity', 'padding', 'margin',
    'overflow', 'cursor', 'visibility', 'transition', 'fill', 'stroke', 'transform', '-webkit-app-region', '--c'];
  // Compared on their own (what a field holds is item.value below), or a name that only the new page has. data-i18n is how i18n.js finds the texts of 1.3.0.
  const OWN = ['class', 'id', 'style', 'title', 'value', 'checked', 'type', 'data-testid', 'data-focus'];
  // The hooks of the new window "Settings" (data-id of a section and so on): the new page has them, the legacy one has not; settings-next.cjs leaves them out too.
  const HOOKS = ['data-id', 'data-plugin', 'data-z', 'data-w', 'data-bad', 'data-ids'];
  const SVG = 'http://www.w3.org/2000/svg';
  // A hidden window makes no frames, so a change of the look would leave a colour half way: the transitions end here.
  // By hand only, to see what a slow runner gives: SMOKE_HOLD_TURN=1 holds the arrow of a group at the start of its turn
  // (kTurnOpen and kTurnShut of renderer/ui-kermach-projects.css, 0.25 s) in the phases of the new page.
  const turns = document.getAnimations().filter((a) => /^kTurn/.test(a.animationName || ''));
  if (${process.env.SMOKE_HOLD_TURN === '1' && String(process.env.SMOKE_PHASE).endsWith('-new')}) for (const a of turns) { a.pause(); a.currentTime = 0; }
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

/** The first differences of two paintings, '' when they are the same. */
exports.differences = (was, now) => {
  const bad = [];
  for (let i = 0; i < Math.max(was.length, now.length) && bad.length < 8; i++) {
    const a = was[i];
    const b = now[i];
    if (!a || !b || a.name !== b.name) {
      bad.push(`element ${i}: ${a ? a.name : 'none'} → ${b ? b.name : 'none'}`);
      break;
    }
    const keys = Object.keys(a).filter((k) => a[k] !== b[k]);
    if (keys.length) bad.push(`${a.name}: ${keys.map((k) => `${k} «${a[k]}» → «${b[k]}»`).join(', ')}`);
  }
  return bad.join('\n       ');
};
