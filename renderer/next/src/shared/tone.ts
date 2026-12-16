// A colour for a drawing (renderer/dialogs.js `tc`): an icon takes a colour by its value, not by a variable.
import { colorOf, type LookValue } from './look.ts';

/** The theme's colour; without a theme the variable of the CSS (theme.css); without that one `base`. */
export const tone = (look: LookValue, name: string, base: string): string => {
  const given = colorOf(look, name);
  if (given || typeof document === 'undefined' || typeof getComputedStyle === 'undefined') return given || base;
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || base;
};
