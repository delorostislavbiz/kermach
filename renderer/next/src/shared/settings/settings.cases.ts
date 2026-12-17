// The states of the window "Settings" and of its sections as `Case`s (docs/renderer-design.md §8.3), over the fake bridge.
// A section stands here without its window: its props are SECTION, its settings come with the layer.
import { Effect, Layer } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Case } from 'effect/ui/testing';
import { makeFake, type FakeHandler } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { settingsAtom, type SettingsValue } from '../settings.ts';
import { SettingsWindow } from './dialog.ts';
import { AgentsDialog } from '../agents-dialog.ts';
import {
  AGENTS,
  GRANTS_NONE,
  HOOK,
  KEY_SET,
  PLUGINS,
  SCHEMES,
  SETTINGS,
  TG_GROUP,
  TG_SET,
  VIEWS,
  mainOf,
  type Serves,
} from './fixtures.ts';
import { CreditsSection } from './credits.ts';
import { Footer } from './footer.ts';
import { TelegramSection } from './telegram.ts';
import { AgentsSection } from './agents.ts';
import { BrowserSection } from './browser.ts';
import { GeneralSection } from './general.ts';
import { LookSection } from './look.ts';
import { PluginsSection } from './plugins.ts';
import { pluginsOf, type SectionProps } from './section.ts';

/** A page whose settings are SETTINGS with `more` over them; main answers with them and takes every change. */
export const settingsPage = (
  more: Partial<SettingsValue> = {},
  handlers: Record<string, FakeHandler> = {},
  serves: Partial<Serves> = {},
) => {
  let now: SettingsValue = { ...SETTINGS, ...more };
  const fake = makeFake({
    'plugins:list': () => PLUGINS,
    'term:sleepState': () => ({ refused: false }),
    'agents:list': () => AGENTS,
    'codexHook:status': () => HOOK,
    ...mainOf(
      serves,
      () => VIEWS,
      (patch: Partial<SettingsValue>) => (now = { ...now, ...patch }),
    ),
    ...handlers,
  });
  const read = Effect.map(AtomRegistry.AtomRegistry, (registry) => registry.set(settingsAtom, now));
  return Layer.effectDiscard(read).pipe(Layer.provideMerge(pageLayer(fake.layer)));
};
/** What the window gives a section. */
export const SECTION: SectionProps = { shown: true, plugins: pluginsOf(PLUGINS), schemes: SCHEMES, enters: 0, came: 2 };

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

const never = () => new Promise(() => {});
export const BrowserCases = Case.make(BrowserSection, {
  views: { props: SECTION, layer: settingsPage() },
  noOwnSizes: { props: SECTION, layer: settingsPage({}, { 'plugin:call': () => ({ ...VIEWS, custom: [] }) }) },
  full: {
    props: SECTION,
    layer: settingsPage(
      {},
      {
        'plugin:call': () => ({
          ...VIEWS,
          custom: Array.from({ length: 6 }, (_, i) => ({
            id: `s${i}`,
            name: `Size ${i + 1}`,
            width: 1000,
            height: 700,
          })),
        }),
      },
    ),
  },
  off: { props: SECTION, layer: settingsPage({ plugins: { browser: false } }) },
  notYet: { props: { ...SECTION, plugins: null }, layer: settingsPage() },
  noAnswer: { props: SECTION, layer: settingsPage({}, { 'plugin:call': never }) },
});
export const AgentsCases = Case.make(AgentsSection, {
  found: { props: SECTION, layer: settingsPage({ agents: { cursor: true } }) },
  waiting: { props: SECTION, layer: settingsPage({}, { 'agents:list': never }) },
  noneFound: {
    props: SECTION,
    layer: settingsPage({}, { 'agents:list': () => AGENTS.filter((a) => !a.found) }),
  },
  hookNotYet: { props: SECTION, layer: settingsPage({}, { 'codexHook:status': () => null }) },
  hookOff: {
    props: SECTION,
    layer: settingsPage(
      {},
      { 'codexHook:status': () => ({ ...HOOK, state: 'off', args: [], why: 'no hooks in this version' }) },
    ),
  },
  hookError: { props: SECTION, layer: settingsPage({}, { 'codexHook:status': () => ({ error: 'no codex' }) }) },
});
export const AgentsDialogCases = Case.make(AgentsDialog, {
  catalogue: { props: { focus: '' }, layer: settingsPage({ agents: { gemini: true } }) },
  atAgent: { props: { focus: 'gemini' }, layer: settingsPage() },
  atNew: { props: { focus: 'new' }, layer: settingsPage() },
  allInstalled: {
    props: { focus: '' },
    layer: settingsPage({}, { 'agents:list': () => AGENTS.filter((a) => a.found) }),
  },
});

export const CreditsCases = Case.make(CreditsSection, {
  noKey: { props: SECTION, layer: settingsPage() },
  keySet: { props: SECTION, layer: settingsPage({}, {}, { key: KEY_SET }) },
  noGrants: { props: SECTION, layer: settingsPage({}, {}, { grants: GRANTS_NONE }) },
  noPlugin: {
    props: SECTION,
    layer: settingsPage({}, { 'plugin:call': () => Promise.reject(new Error('no plugin credits')) }),
  },
  noAnswer: { props: SECTION, layer: settingsPage({}, { 'apikey:get': never, 'plugin:call': never }) },
});
export const TelegramCases = Case.make(TelegramSection, {
  noToken: { props: SECTION, layer: settingsPage() },
  token: { props: SECTION, layer: settingsPage({}, {}, { tg: TG_SET }) },
  group: { props: SECTION, layer: settingsPage({}, {}, { tg: TG_GROUP }) },
});
export const FooterCases = Case.make(Footer, {
  plain: { props: { version: '9.9.9' }, layer: settingsPage() },
  noVersion: { props: { version: '' }, layer: settingsPage() },
});
