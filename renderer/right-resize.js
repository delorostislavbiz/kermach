// @ts-check
// Width of the right panel of the project window (t347): the left edge of #right is dragged with the mouse by #rightGrip, the width is kept in the window's localStorage.
// In a narrow window the panel shrinks by itself: the tab keeps at least TAB_MIN px. The default is 380 px in Kermach and Termius Dark (layout, t2143),
// and 350 in old themes, as in Orca (rightSidebarWidth).
// Terminals are refitted by the observer of #panes in project-page.js: the panel width changes the tab area, fit hands the new size to the daemon.
(() => {
  const KEY = 'kermach.rightWidth';
  /** Default width belongs to the theme: the default is not written to localStorage, and a theme change changes it. */
  const defaultW = () => (/^(kermach|termius)$/.test(document.documentElement.dataset.ui || '') ? 380 : 350);
  // 150, not 160: the Kermach left panel with its margin is 252 (t655), and in a 1024 window at 125 % the tab would otherwise keep only 397.
  const PANEL_MIN = 150;
  const TAB_MIN = 400;
  const main = /** @type {HTMLElement} */ (document.getElementById('main'));
  const side = /** @type {HTMLElement} */ (document.getElementById('side'));
  const right = /** @type {HTMLElement} */ (document.getElementById('right'));
  const grip = /** @type {HTMLElement} */ (document.getElementById('rightGrip'));
  if (!main || !side || !right || !grip) return;

  /** The width the person chose, 0 if none; on screen it may be smaller when the window is narrow. */
  let want = Number(localStorage.getItem(KEY)) || 0;
  const wanted = () => want || defaultW();

  // The left panel width includes its outer margins: in the Kermach theme the panel floats, with an 8 margin on the left (t655).
  // A hidden panel (t678, display: none) counts as 0, its margins do not count either.
  const sideW = () => { if (!side.offsetWidth) return 0; const cs = getComputedStyle(side); return side.offsetWidth + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0); };
  /** The largest panel width that still leaves the tab TAB_MIN; not below PANEL_MIN. */
  const most = () => Math.max(PANEL_MIN, main.clientWidth - sideW() - TAB_MIN);
  /** Width fitted to content (t1234): the only plugin in the panel, Git, asks for a width that fits its longest line; null removes it. Dragging the edge removes it too. */
  let fit = null;
  /** The person dragged the edge: the fit-to-content width does not come back until the plugin clears it (fit(null): the panel was closed or another one opened next to it). */
  let manual = false;
  const apply = () => { right.style.width = `${Math.round(Math.min(fit == null ? wanted() : fit, most()))}px`; };

  apply();
  new ResizeObserver(apply).observe(main);
  // The left panel was hidden or shown (class side-off, t678) or the theme changed (the panel gets another width and margin): #main keeps its width, so its observer stays silent.
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-ui'] });

  grip.addEventListener('pointerdown', (ev) => {
    // A second finger on the edge does not start a second drag (t430).
    if (ev.button !== 0 || grip.classList.contains('drag')) return;
    ev.preventDefault();
    manual = true;
    if (fit != null) { want = Math.round(right.getBoundingClientRect().width); fit = null; }
    const x0 = ev.clientX;
    const w0 = right.getBoundingClientRect().width;
    grip.setPointerCapture(ev.pointerId);
    grip.classList.add('drag');
    document.body.classList.add('rdrag');
    /** @param {PointerEvent} e */
    const move = (e) => {
      if (e.pointerId !== ev.pointerId) return;
      want = Math.max(PANEL_MIN, Math.min(most(), w0 + x0 - e.clientX));
      apply();
    };
    // End: released, lost capture, or the window lost focus (Alt+Tab with the button held, t430); the width is saved.
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('lostpointercapture', up);
      window.removeEventListener('blur', end);
      grip.classList.remove('drag');
      try { grip.releasePointerCapture(ev.pointerId); } catch {}
      // The class is removed by the last drag: a second finger may still be dragging a part divider (layout.js).
      if (!document.querySelector('.lgrip.v.drag')) document.body.classList.remove('rdrag');
      // A click on the edge without movement does not choose a width: the theme default is not saved (t2143).
      if (!want) return;
      want = Math.round(want);
      localStorage.setItem(KEY, String(want));
    };
    /** @param {PointerEvent} e */
    const up = (e) => { if (e.pointerId === ev.pointerId) end(); };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('lostpointercapture', up);
    window.addEventListener('blur', end);
  });

  // A layout preset (t397, project-page.js) sets the width of "Files": the same saved value as after a drag.
  /** @type {any} */ (window).RightResize = {
    fit: (/** @type {number | null} */ px) => { if (px == null) manual = false; else if (manual) return; fit = px == null ? null : Math.max(PANEL_MIN, Math.round(px)); apply(); },
    get: () => Math.round(wanted()),
    set: (/** @type {number} */ px) => { want = Math.max(PANEL_MIN, Math.round(px)); apply(); localStorage.setItem(KEY, String(want)); },
  };
})();
