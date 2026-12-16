// The list "Theme" (docs/renderer-inventory.md S16: t723) and the settings: one item writes the fields of the theme
// together, and the chosen item is read back from them. From renderer/dialogs.js `themePatch`, `themeValue`.
// The items: `kermach:system`, `kermach:light`, `kermach:dark`, `termius`, `scheme:<id>`, `studio:…`, `deck:…`, and
// `glass:…` (macOS), which is in the list only while it is the chosen one.
import type { SettingsPatch, SettingsValue } from '../settings.ts';

/** What choosing an item changes. A scheme turns its plugin on (that plugin has no switch). */
export const themePatch = (item: string): SettingsPatch => {
  const at = item.indexOf(':');
  const ui = at < 0 ? item : item.slice(0, at);
  const rest = at < 0 ? '' : item.slice(at + 1);
  if (ui === 'scheme') return { ui: 'termius', theme: rest, plugins: { themes: true } };
  if (ui === 'termius') return { ui, theme: '' };
  return { ui, appearance: rest };
};

/**
 * The item of the settings. "Match system" of the older themes is the item of the look the system has now. A scheme counts
 * only if it is there and its plugin is on: without it the window is in Termius Dark (main/settings.ts).
 */
export const themeItem = (
  s: SettingsValue,
  schemes: readonly string[],
  pluginOn: boolean,
  systemDark: boolean,
): string => {
  const ui = s.ui || 'termius';
  const mode = s.appearance === 'light' || s.appearance === 'dark' ? s.appearance : null;
  if (ui === 'kermach') return `kermach:${mode ?? 'system'}`;
  if (ui === 'studio' || ui === 'deck' || ui === 'glass') return `${ui}:${mode ?? (systemDark ? 'dark' : 'light')}`;
  return pluginOn && s.theme && schemes.includes(s.theme) ? `scheme:${s.theme}` : 'termius';
};
