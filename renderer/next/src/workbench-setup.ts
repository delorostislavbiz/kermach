// What each page of the workbench runs first: the look of the chosen theme on <html>, which in the program the start of a
// page writes (shared/shell.ts), and the switch of the themes. vite.dev.config.ts names it for the `Case`s; the two pages
// of the workbench import it. `?bare` leaves the switch out, as it leaves out the inspector: for a picture.
import { lookWriter } from './shared/look.ts';
import { LOOK, THEME, THEMES, type ThemeName } from './workbench-theme.ts';

lookWriter(document.documentElement)(LOOK);

/** The same address in another theme: the page loads again, so nothing of the theme before stays. */
const addressIn = (theme: ThemeName): string => {
  const url = new URL(location.href);
  url.searchParams.set('theme', theme);
  return url.href;
};

if (!new URLSearchParams(location.search).has('bare')) {
  // Over the page and out of its layout; in a shadow root, so that the sheets of the program do not reach it.
  const host = document.createElement('div');
  host.setAttribute('data-workbench-theme', '');
  host.style.cssText = 'all: initial; color-scheme: inherit; position: fixed; top: 4px; left: 50%; translate: -50%;';
  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Theme');
  // The colours of the system: they follow the color-scheme of the look.
  nav.style.cssText =
    'display: flex; gap: 10px; padding: 3px 10px; font: 12px system-ui; background: Canvas; border: 1px solid GrayText; border-radius: 6px;';
  for (const [theme, name] of Object.entries(THEMES) as [ThemeName, string][]) {
    const link = document.createElement('a');
    link.textContent = name;
    link.href = addressIn(theme);
    link.style.color = 'CanvasText';
    if (theme === THEME) {
      link.setAttribute('aria-current', 'true');
      link.style.fontWeight = '700';
      link.style.textDecoration = 'none';
    }
    nav.append(link);
  }
  host.attachShadow({ mode: 'open' }).append(nav);
  document.body.append(host);
  // A menu or a dialog is in the top layer (shared/top-layer.css), and its cover takes the presses. The last one shown there
  // is on top, so the switch is shown again after each of them, whenever it opens. The inspector does the same: neither
  // answers to its own, and the switch not to the inspector, or the two would take turns for ever.
  host.popover = 'manual';
  host.showPopover();
  const own = '[data-workbench-theme], [data-effect-ui-devtools], [data-effect-ui-devtools-highlight]';
  document.addEventListener(
    'toggle',
    ({ target }) => {
      if (!(target instanceof Element) || !target.matches(':popover-open') || target.matches(own)) return;
      host.hidePopover();
      host.showPopover();
    },
    { capture: true },
  );
}
