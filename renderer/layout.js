// @ts-check
// Layouts of the project window (t397): the middle of the window is split into parts, each with its own tab. This file holds only geometry and dividers;
// which tab sits in which part and where the focus is lives in project-page.js.
// Tabs do not move in the DOM: all stay in #panes, a part is set by inline left/top/width/height of the pane.
// Otherwise the webview is recreated and the site page reloads, which is what Orca does when a tab moves to another part.
// The fractions are as in Orca (store: 0.15-0.85). The handle uses pointer capture, like right-resize.js; while dragging, site pages ignore the mouse
// (body.rdrag / body.rdragh, index.html), otherwise the webview would take pointermove. Terminals are refitted on release (onEnd), not on every move:
// each refit sends the daemon a pty resize.
(() => {
  /** Number of parts in a layout. one is the single-part layout, as before t397. */
  const COUNT = /** @type {Record<string, number>} */ ({ one: 1, cols2: 2, cols3: 3, one2: 3, grid4: 4 });
  /** Default fractions: part borders measured from the left (top) edge of the area, 0...1. */
  const FR = /** @type {Record<string, number[]>} */ ({ one: [], cols2: [0.5], cols3: [1 / 3, 2 / 3], one2: [0.6, 0.5], grid4: [0.5, 0.5] });
  const MIN = 0.15;
  const MAX = 0.85;

  /** Fractions from a file or preset: wrong count or out of range gives the layout defaults. @param {string} kind @param {any} fr @returns {number[]} */
  function cleanFr(kind, fr) {
    const def = FR[kind] || [];
    if (!Array.isArray(fr) || fr.length !== def.length || !fr.every((v) => typeof v === 'number' && v >= MIN && v <= MAX)) return [...def];
    // Tolerance: 0.7 - 0.55 in floating point is below 0.15, and that is a result of dragging itself (t398).
    if (kind === 'cols3' && fr[1] - fr[0] < MIN - 1e-6) return [...def];
    return fr.map((v) => Math.round(v * 1e4) / 1e4);
  }

  /**
   * Part rectangles as fractions of the area, in part order. "1 + 2" is one big part on the left and two on the right, one above the other.
   * @param {string} kind @param {number[]} fr @returns {{ x: number, y: number, w: number, h: number }[]}
   */
  function rects(kind, fr) {
    const [a, b] = fr;
    if (kind === 'cols2') return [{ x: 0, y: 0, w: a, h: 1 }, { x: a, y: 0, w: 1 - a, h: 1 }];
    if (kind === 'cols3') return [{ x: 0, y: 0, w: a, h: 1 }, { x: a, y: 0, w: b - a, h: 1 }, { x: b, y: 0, w: 1 - b, h: 1 }];
    if (kind === 'one2') return [{ x: 0, y: 0, w: a, h: 1 }, { x: a, y: 0, w: 1 - a, h: b }, { x: a, y: b, w: 1 - a, h: 1 - b }];
    if (kind === 'grid4') return [{ x: 0, y: 0, w: a, h: b }, { x: a, y: 0, w: 1 - a, h: b }, { x: 0, y: b, w: a, h: 1 - b }, { x: a, y: b, w: 1 - a, h: 1 - b }];
    return [{ x: 0, y: 0, w: 1, h: 1 }];
  }

  /**
   * Dividers: i is the fraction index, v is a vertical line (dragged left-right), h is a horizontal one. from, to are where the line spans across, as fractions.
   * @param {string} kind @param {number[]} fr @returns {{ i: number, dir: 'v' | 'h', at: number, from: number, to: number }[]}
   */
  function lines(kind, fr) {
    const [a, b] = fr;
    if (kind === 'cols2') return [{ i: 0, dir: 'v', at: a, from: 0, to: 1 }];
    if (kind === 'cols3') return [{ i: 0, dir: 'v', at: a, from: 0, to: 1 }, { i: 1, dir: 'v', at: b, from: 0, to: 1 }];
    if (kind === 'one2') return [{ i: 0, dir: 'v', at: a, from: 0, to: 1 }, { i: 1, dir: 'h', at: b, from: a, to: 1 }];
    if (kind === 'grid4') return [{ i: 0, dir: 'v', at: a, from: 0, to: 1 }, { i: 1, dir: 'h', at: b, from: 0, to: 1 }];
    return [];
  }

  /** New fraction i kept within limits; in "3 columns" the middle part is also at least MIN wide. @param {string} kind @param {number[]} fr @param {number} i @param {number} v */
  function clamp(kind, fr, i, v) {
    let lo = MIN, hi = MAX;
    if (kind === 'cols3') { if (i === 0) hi = fr[1] - MIN; else lo = fr[0] + MIN; }
    return Math.round(Math.max(lo, Math.min(hi, v)) * 1e4) / 1e4;
  }

  const pct = (/** @type {number} */ v) => `${Math.round(v * 1e6) / 1e4}%`;
  /** Put a divider on line l. @param {HTMLElement} g @param {{ dir: 'v' | 'h', at: number, from: number, to: number }} l */
  function place(g, l) {
    if (l.dir === 'v') { g.style.left = pct(l.at); g.style.top = pct(l.from); g.style.height = pct(l.to - l.from); }
    else { g.style.top = pct(l.at); g.style.left = pct(l.from); g.style.width = pct(l.to - l.from); }
  }
  /** Put a pane into part r; pad is the terminal's inset inside the part (16, like inset of .pane), 0 for a page. @param {HTMLElement} el @param {{ x: number, y: number, w: number, h: number }} r @param {number} pad */
  function put(el, r, pad) {
    el.style.left = `calc(${pct(r.x)} + ${pad}px)`;
    el.style.top = `calc(${pct(r.y)} + ${pad}px)`;
    el.style.width = `calc(${pct(r.w)} - ${2 * pad}px)`;
    el.style.height = `calc(${pct(r.h)} - ${2 * pad}px)`;
  }
  /** Index of the part under a point (fx, fy as fractions of the area); -1 if the point is outside the area. @param {string} kind @param {number[]} fr @param {number} fx @param {number} fy */
  function partAt(kind, fr, fx, fy) {
    if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return -1;
    return rects(kind, fr).findIndex((r) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h);
  }
  /** Remove the parts: the pane fills the whole area again, as in the single-part layout. @param {HTMLElement} el */
  function clear(el) { for (const k of ['left', 'top', 'width', 'height']) el.style.removeProperty(k); }

  /**
   * Layout dividers in box (#panes): the old ones are removed, new ones are placed by the fractions. While dragging with the mouse, onMove(fr) runs every frame
   * (geometry only), onEnd(fr) runs once on release.
   * @param {HTMLElement} box @param {string} kind @param {number[]} fr
   * @param {(fr: number[]) => void} onMove @param {(fr: number[]) => void} onEnd
   */
  function grips(box, kind, fr, onMove, onEnd) {
    for (const g of [...box.querySelectorAll(':scope > .lgrip')]) g.remove();
    // The fractions are shared by all dividers of this layout: two fingers on two dividers do not overwrite each other's move (t1214, d305).
    const now = [...fr];
    for (const l of lines(kind, fr)) {
      const g = document.createElement('div');
      g.className = `lgrip ${l.dir}`;
      g.dataset.i = String(l.i);
      place(g, l);
      g.addEventListener('pointerdown', (ev) => {
        // A second finger on the same divider does not start a second drag (t430).
        if (ev.button !== 0 || g.classList.contains('drag')) return;
        ev.preventDefault();
        const r = box.getBoundingClientRect();
        let cur = [...now];
        let frame = 0;
        const cls = l.dir === 'v' ? 'rdrag' : 'rdragh';
        g.setPointerCapture(ev.pointerId);
        g.classList.add('drag');
        document.body.classList.add(cls);
        /** @param {PointerEvent} e */
        const move = (e) => {
          if (e.pointerId !== ev.pointerId) return;
          const v = l.dir === 'v' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
          now[l.i] = clamp(kind, now, l.i, v);
          cur = [...now];
          // All dividers follow the new fractions: in "1 + 2" the horizontal one starts at the vertical one and moves with it (t398).
          const all = box.querySelectorAll(':scope > .lgrip');
          lines(kind, cur).forEach((m, k) => { const x = /** @type {HTMLElement | undefined} */ (all[k]); if (x) place(x, m); });
          // The divider was removed before the frame (layout change, t429): the old layout's fractions are not written into the new one.
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (g.isConnected) onMove(cur); });
        };
        // The window listens for release and for lost capture: the divider can be removed in the middle of a drag (layout change, t422),
        // and then the lost capture goes to the document, not to the divider. If it was removed, the classes are cleared and the old layout's fractions are not saved.
        // The window lost focus (Alt+Tab with the button held, t430): the release may not arrive until the next mouse move,
        // and rdrag turns the mouse off for site pages, so the drag ends at once and the fractions are saved as on release.
        const end = () => {
          g.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('lostpointercapture', up, true);
          window.removeEventListener('blur', end);
          if (frame) { cancelAnimationFrame(frame); frame = 0; }
          g.classList.remove('drag');
          try { g.releasePointerCapture(ev.pointerId); } catch {}
          // The class is removed by the last drag: a second finger may still be dragging another divider or the edge of "Files" (right-resize.js).
          if (!document.querySelector(cls === 'rdrag' ? '.lgrip.v.drag, #rightGrip.drag' : '.lgrip.h.drag')) document.body.classList.remove(cls);
          if (g.isConnected) onEnd([...now]);
        };
        /** @param {PointerEvent} e */
        const up = (e) => { if (e.pointerId === ev.pointerId) end(); };
        g.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('lostpointercapture', up, true);
        window.addEventListener('blur', end);
      });
      box.appendChild(g);
    }
  }

  /** @type {any} */ (window).Layout = { COUNT, FR, MIN, MAX, cleanFr, rects, partAt, put, clear, grips };
})();
