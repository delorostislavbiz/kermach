// The list "Theme" (docs/renderer-inventory.md S16: t723) and the settings: one item writes the fields of the theme
// together, and the chosen item is read back from them. The items: `kermach:system`, `kermach:light`, `kermach:dark` and
// `termius` (D-090).
import type { SettingsPatch, SettingsValue } from '../settings.ts';

/** What choosing an item changes. */
export const themePatch = (item: string): SettingsPatch => {
  const [ui = '', appearance] = item.split(':');
  return appearance ? { ui, appearance } : { ui };
};

/** The item of the settings. */
export const themeItem = (s: SettingsValue): string =>
  s.ui !== 'kermach'
    ? 'termius'
    : `kermach:${s.appearance === 'light' || s.appearance === 'dark' ? s.appearance : 'system'}`;
