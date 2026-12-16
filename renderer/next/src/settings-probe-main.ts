// Main, as far as the window "Settings" needs it, for the two pages of test/smoke/settings-next.cjs: the legacy window
// (settings-legacy.probe.ts) and the new one (settings.probe.ts) get the same answers. Never part of the app
// (vite.probe.config.ts). The looks, the dictionaries, the plugins and the schemes are those of the program: the check
// reads them with main's own modules and serves them as /data.js. The settings are made up and live in the page.
import { makeFake } from './adapter/fake.ts';
import type { SettingsValue } from './shared/settings.ts';
import { PLUGINS, SETTINGS } from './shared/settings/fixtures.ts';

type Data = {
  /** By `ui:mode`, and a scheme by `scheme:<id>`. */
  readonly looks: Record<string, unknown>;
  readonly dicts: Record<string, unknown>;
  readonly plugins: readonly { readonly id: string; readonly langs?: Record<string, string> }[];
  readonly schemes: readonly { readonly id: string }[];
};
type Patch = Partial<SettingsValue>;
/** What the check reaches from outside. */
type Hooks = {
  readonly data: Data;
  calls: unknown;
  /** A change made in another window. */
  put: (patch: Patch) => void;
  /** Main's answer to "turn Browser off". */
  answer: (ok: boolean) => void;
};
const hooks = (window as unknown as { probe: Hooks }).probe;
const { looks, dicts, schemes } = hooks.data;
/** The plugins of the program, then the two own ones of the fixtures. */
const plugins = [...hooks.data.plugins, ...PLUGINS.filter((p) => p.own)];

let now: SettingsValue = {
  ...SETTINGS,
  lang: 'en',
  ...(JSON.parse(new URLSearchParams(location.search).get('settings') ?? '{}') as Patch),
};
const on = (id: string): boolean => now.plugins[id] !== false;
const look = (): unknown => {
  if (now.ui === 'termius')
    return looks[on('themes') && now.theme ? `scheme:${now.theme}` : 'termius'] ?? looks.termius;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  return looks[`${now.ui}:${now.appearance === 'system' ? (dark ? 'dark' : 'light') : now.appearance}`];
};
/** `first`: for the new page, which has a dictionary for Russian too (D-037). */
const dict = (first: boolean): unknown => {
  const code = on('translate') ? now.lang : '';
  if (!code) return first ? { lang: 'ru', dict: dicts.ru } : null;
  return { lang: code, dict: dicts[code] };
};
/** Written, then told to every window, this one too. */
const write = (patch: Patch): SettingsValue => {
  now = {
    ...now,
    ...patch,
    plugins: { ...now.plugins, ...patch.plugins },
    pluginMain: { ...now.pluginMain, ...patch.pluginMain },
  };
  setTimeout(() => fake.fire('settings:changed', now), 10);
  return now;
};

export const fake = makeFake({
  'settings:get': () => now,
  'settings:look': look,
  'settings:dict': () => dict(false),
  'settings:schemes': () => schemes,
  'settings:version': () => '1.3.0',
  'settings:first': ({ parts }: { parts?: readonly string[] } = {}) => {
    const all: Record<string, unknown> = { look: look(), dict: dict(true), schemes, version: '1.3.0', tabIcons: [] };
    return Object.fromEntries(Object.entries(all).filter(([k]) => !parts || parts.includes(k)));
  },
  // "Telegram" of the legacy window asks for its state by the same channel; it changes no setting here.
  'settings:set': (patch: Patch & { telegramOp?: unknown }) => (patch.telegramOp ? {} : write(patch)),
  'settings:dir': (key: string, dir: string) =>
    dir.endsWith('no') ? { error: `No such folder: ${dir}` } : write({ [key]: dir.replaceAll('/', '\\') }),
  'settings:pickDir': () => 'D:/picked',
  'plugins:list': () => plugins.map((p) => ({ enabled: true, ...p })),
  'term:sleepState': () => ({ refused: now.sleepMin === 25 }),
  'tabIcons:list': () => [],
  // The section "Agents" is not in the new window yet: without an answer the legacy one does not paint itself once more.
  'agents:list': () => new Promise(() => {}),
  'plugin:call': (_id: string, name: string) =>
    name === 'browser:disable'
      ? new Promise((resolve) => {
          hooks.answer = (ok) => {
            if (ok) write({ plugins: { browser: false } });
            resolve(ok ? { ok: true } : { ok: false });
          };
        })
      : null,
});
hooks.calls = fake.calls;
hooks.put = (patch) => void write(patch);
export const ready = (): void => document.documentElement.setAttribute('data-ready', '');
