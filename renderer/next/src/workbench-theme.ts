// The theme of the workbench (docs/architecture.md, "The workbench"): `?theme=termius|light|dark` in the address, Termius
// Dark without it. The looks are those main gives the windows (main/ui-themes.ts), so a colour is changed in one place.
// Development only: the workbench and the `Case`s import this file, the pages never do. In a unit test there is no address,
// so a `Case` has the look it had: null, which is Termius Dark.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { look } from '../../../main/ui-themes.ts';
import type { Bridge } from './adapter/bridge.ts';
import { pageLayer } from './mount.ts';
import { lookAtom, type LookValue } from './shared/look.ts';

/** The themes by their name in the address, the default first, with the name a person reads in Settings. */
export const THEMES = { termius: 'Termius Dark', light: 'Light', dark: 'Dark' } as const;
export type ThemeName = keyof typeof THEMES;

/** The theme an address asks for: `search` is its part from `?`. */
export const themeOf = (search: string): ThemeName => {
  const asked = new URLSearchParams(search).get('theme') ?? '';
  return Object.hasOwn(THEMES, asked) ? (asked as ThemeName) : 'termius';
};
/** What main answers for a theme. */
export const lookOf = (theme: ThemeName): LookValue =>
  look({ ui: theme === 'termius' ? 'termius' : 'kermach', appearance: theme, systemDark: true });

export const THEME: ThemeName = themeOf(typeof location === 'undefined' ? '' : location.search);
/** The look of the page this file is loaded in. */
export const LOOK: LookValue = lookOf(THEME);

/**
 * The services of a page for a `Case`, with the look in its registry: a component paints some things with a value of the
 * look and not with a variable of the sheets (an icon of a state, the terminal). <html> is workbench-setup.ts's.
 */
export const casePage = (bridge: Layer.Layer<Bridge>, look: LookValue = LOOK) =>
  Layer.effectDiscard(Effect.map(AtomRegistry.AtomRegistry, (registry) => registry.set(lookAtom, look))).pipe(
    Layer.provideMerge(pageLayer(bridge)),
  );
