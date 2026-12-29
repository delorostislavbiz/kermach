// @ts-check
// The "Project frame" plugin (t484): along the edge of the project window runs a stripe in the project color, 6 px by default. It shows which project's window you work in.
// A focused window has a bright frame and an unfocused one a paler frame: so you see both the project and the window where the cursor is. The "Projects" window does not load plugins, so it has no frame.
// The frame is a layer over the whole window (and over Dialogs windows, z-index 1000) with pointer-events: none: clicks and title dragging pass through it.
// The window content is moved inward by the frame thickness (body padding): at 6-8 px the layer would otherwise cover the terminal scrollbar,
// the close button and the text of the bottom row.
// The thickness of 4, 6 or 8 px is pluginSettings.frame.width in settings.json, the "Thickness" row in Settings under "Plugins" (renderer\dialogs.js frameRow).
// Values of 2 and 3 px saved before 12.10 are not in the list, and the frame takes 6.
// Bridge subscriptions are set once at load: ipcRenderer.on in the preload has no removal, and the plugin is turned on and off many times.
(function () {
  const w = /** @type {any} */ (window);
  /**
   * The capabilities at load (docs/main-design.md §8.1): the page's kermachPluginCore gives them once per page, whether the plugin is on or not.
   * It is given while this script runs, so it is asked for here, at the top. @type {any}
   */
  let core = null;
  if (typeof w.kermachPluginCore === 'function') w.kermachPluginCore((/** @type {any} */ c) => { core = c; });
  const caps = core ? core.caps : null;
  const WIDTHS = [4, 6, 8];
  const WIDTH = 6;
  /** The paleness of the frame of an unfocused window. */
  const DIM = 0.45;
  const colorOf = (/** @type {string} */ c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : w.Icons.DEFAULT_COLOR);
  /** @type {HTMLElement | null} */
  let el = null;
  /** The drag strip at the top edge of a maximized window (d195). @type {HTMLElement | null} */
  let grip = null;
  let color = '';
  let width = WIDTH;
  let focused = document.hasFocus();

  // The thickness is a whole number of screen dots: at a fractional scale (110%, 125%) 6 CSS px is 6.6 or 7.5 dots.
  // At the right or bottom edge the stripe is still sometimes one dot thinner: this depends on the window size, and is the same for border, shadow, outline
  // and four stripes (probe spikes\t484-frame\edge\probe.js).
  const paint = () => {
    if (!el) return;
    const k = window.devicePixelRatio || 1;
    const px = Math.max(1, Math.round(width * k)) / k;
    el.style.border = `${px}px solid ${color}`;
    el.style.opacity = focused ? '1' : String(DIM);
    document.body.style.boxSizing = 'border-box';
    document.body.style.padding = `${px}px`;
    // For what reaches the corner of the window over the frame: the window buttons (renderer/ui-kermach-project.css).
    document.body.style.setProperty('--frame', `${px}px`);
    // A maximized window (d195): the top screen edge is the place to drag the window, and below it is the body padding, not the header.
    // The drag strip of the frame thickness exists only for a maximized window: for a normal window that is the edge used for resizing.
    // It stands in the markup before the header: the window buttons' no-drag comes later and overlaps it, and the corner point stays "Close" (t761).
    if (grip) {
      const max = window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight;
      grip.style.height = `${px}px`;
      grip.hidden = !max;
    }
  };

  // If the project color was changed in the "Projects" window, the frame is recolored at once; while the plugin is off, the color is just remembered.
  if (caps) {
    caps.project.onChanged(async () => {
      const p = await caps.project.info().catch(() => null);
      if (p) { color = colorOf(p.color); paint(); }
    });
    // Focus leaving the window comes from the main process (t154): a page blur also happens on moving into a site page inside the same window.
    // Returning also comes from the main process: the page focus does not arrive if a click went straight into a site tab.
    caps.window.onBlur(() => { focused = false; paint(); });
    caps.window.onFocus(() => { focused = true; paint(); });
  }
  window.addEventListener('focus', () => { focused = true; paint(); });
  // If the window font (the page zoom) changed or the window moved to a screen with another scale, recompute the dots.
  window.addEventListener('resize', paint);
  // The thickness comes from the plugin's own settings; a foreign value becomes 6 px.
  w.Dialogs.onSettings((/** @type {any} */ s) => {
    const v = s && s.pluginSettings && s.pluginSettings.frame ? Number(s.pluginSettings.frame.width) : WIDTH;
    width = WIDTHS.includes(v) ? v : WIDTH;
    paint();
  });

  if (typeof w.kermachPlugin === 'function') w.kermachPlugin((/** @type {any} */ host) => {
    if (!color) color = colorOf(host.project.color);
    el = document.createElement('div');
    el.id = 'project-frame';
    el.style.cssText = 'position:fixed;inset:0;box-sizing:border-box;z-index:10000;pointer-events:none';
    document.body.appendChild(el);
    // A tab waits for an answer, so the frame blinks (d234): the window sets body.waiting (project-page.js). If system motion is reduced, it does not blink.
    if (!document.getElementById('project-frame-style')) {
      const st = document.createElement('style');
      st.id = 'project-frame-style';
      st.textContent = '@keyframes project-frame-pulse{50%{opacity:.25}}body.waiting #project-frame{animation:project-frame-pulse 1.6s ease-in-out infinite}@media (prefers-reduced-motion: reduce){body.waiting #project-frame{animation:none}}';
      document.head.appendChild(st);
    }
    grip = document.createElement('div');
    grip.id = 'project-frame-grip';
    grip.style.cssText = 'position:fixed;top:0;left:0;right:0;-webkit-app-region:drag';
    // Before the title, in its own parent: <body> on the legacy page, the root of the new page (Migration 05 S7).
    const title = document.getElementById('title');
    ((title && title.parentElement) || document.body).insertBefore(grip, title);
    focused = document.hasFocus() || focused;
    paint();
    return () => {
      if (el) el.remove();
      if (grip) grip.remove();
      const st = document.getElementById('project-frame-style');
      if (st) st.remove();
      el = null;
      grip = null;
      document.body.style.padding = '';
      document.body.style.removeProperty('--frame');
      document.body.style.boxSizing = '';
    };
  });
})();
