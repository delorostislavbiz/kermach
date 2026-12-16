// The states of the window "Settings" and of its sections as `Case`s (docs/renderer-design.md §8.3), over the fake bridge.
// A section stands here without its window: its props are SECTION, its settings come with the layer.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Case } from 'effect/ui/testing';
import { makeFake, type FakeHandler } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { settingsAtom, type SettingsValue } from '../settings.ts';
import { SettingsWindow } from './dialog.ts';
import { PLUGINS, SCHEMES, SETTINGS } from './fixtures.ts';
import { GeneralSection } from './general.ts';
import { LookSection } from './look.ts';
import { PluginsSection } from './plugins.ts';
import { pluginsOf, type SectionProps } from './section.ts';

/** A page whose settings are SETTINGS with `more` over them; main answers with them and takes every change. */
export const settingsPage = (more: Partial<SettingsValue> = {}, handlers: Record<string, FakeHandler> = {}) => {
  let now: SettingsValue = { ...SETTINGS, ...more };
  const fake = makeFake({
    'settings:first': () => ({ schemes: SCHEMES }),
    'settings:set': (patch: Partial<SettingsValue>) => (now = { ...now, ...patch }),
    'plugins:list': () => PLUGINS,
    'term:sleepState': () => ({ refused: false }),
    ...handlers,
  });
  const read = Effect.map(AtomRegistry.AtomRegistry, (registry) => registry.set(settingsAtom, now));
  return Layer.effectDiscard(read).pipe(Layer.provideMerge(pageLayer(fake.layer)));
};
/** What the window gives a section. */
export const SECTION: SectionProps = { shown: true, plugins: pluginsOf(PLUGINS), schemes: SCHEMES, enters: 0 };

export const SettingsWindowCases = Case.make(SettingsWindow, {
  opened: { props: {}, layer: settingsPage() },
});
export const LookCases = Case.make(LookSection, {
  kermach: { props: SECTION, layer: settingsPage() },
  scheme: { props: SECTION, layer: settingsPage({ ui: 'termius', theme: 'night', plugins: { themes: true } }) },
  glassWithoutFrame: {
    props: SECTION,
    layer: settingsPage({ ui: 'glass', appearance: 'light', plugins: { frame: false } }),
  },
});
export const GeneralCases = Case.make(GeneralSection, {
  plain: { props: SECTION, layer: settingsPage() },
  neverSleeps: {
    props: SECTION,
    layer: settingsPage({ sleepMin: 0, inboxDir: 'D:/tasks' }, { 'term:sleepState': () => ({ refused: true }) }),
  },
  oneLanguage: { props: SECTION, layer: settingsPage({ plugins: { translate: false } }) },
});
export const PluginsCases = Case.make(PluginsSection, {
  all: { props: SECTION, layer: settingsPage({ plugins: { build: true }, pluginMain: { build: true } }) },
  notYet: { props: { ...SECTION, plugins: null }, layer: settingsPage() },
});
