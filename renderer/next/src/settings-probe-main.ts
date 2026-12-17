// Main, as far as the window "Settings" needs it, for the two pages of test/smoke/settings-next.cjs: the legacy window
// (settings-legacy.probe.ts) and the new one (settings.probe.ts) get the same answers. Never part of the app
// (vite.probe.config.ts). The looks, the dictionaries, the plugins and the schemes are those of the program: the check
// reads them with main's own modules and serves them as /data.js. The settings are made up and live in the page.
import { makeFake } from './adapter/fake.ts';
import type { SettingsValue } from './shared/settings.ts';
import {
  AGENTS,
  HOOK,
  KEY_SET,
  PLUGINS,
  SETTINGS,
  TG_SET,
  mainOf,
  serving,
  type Serves,
} from './shared/settings/fixtures.ts';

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
  /** What main does with the sizes of the views: it takes the numbers it likes, or the call is rejected. */
  views: (mode: 'take' | 'reject') => void;
  /** What main answers of the Codex hook: `status` at once; `recheck` when `finish` is called with its answer. */
  hook: (status: unknown) => void;
  finish: (answer: unknown) => void;
  /** What the legacy window and the new one wrote to the clipboard and what they opened. */
  clips: string[];
  /**
   * What main says of the API key, the credit grants, Telegram and the update; also given at the start in the address
   * (`?serve=`, a JSON). `credits: false` is a program without the plugin credits.
   */
  serve: (more: Partial<Serves> & { credits?: boolean }) => void;
  /** The download of the update stays open until `endDownload` says how it ends. */
  holdDownload: () => void;
  endDownload: (answer: unknown) => void;
  /** An event of main, as `update:progress`. */
  fire: (ev: never, ...args: unknown[]) => void;
};
const hooks = (window as unknown as { probe: Hooks }).probe;
let viewsMode: 'take' | 'reject' = 'take';
let hookStatus: unknown = HOOK;
hooks.views = (mode) => void (viewsMode = mode);
hooks.hook = (status) => void (hookStatus = status);
hooks.clips = [];
/** The state of the key, the grants, Telegram and the update: the one of a person who has set nothing up. */
const live: Serves = serving();
let hasCredits = true;
const query = new URLSearchParams(location.search).get('serve');
const serveNow = (more: Partial<Serves> & { credits?: boolean }): void => {
  const { credits, ...rest } = more;
  if (credits !== undefined) hasCredits = credits;
  Object.assign(live, rest);
};
if (query) serveNow(JSON.parse(query) as Partial<Serves> & { credits?: boolean });
hooks.serve = serveNow;
let endDownload: (answer: unknown) => void = () => {};
hooks.holdDownload = () => void (live.update.download = new Promise((resolve) => (endDownload = resolve)));
hooks.endDownload = (answer) => endDownload(answer);
KEY_SET;
TG_SET;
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

type Size = { width: number; height: number };
type Custom = Size & { id: string; name: string };
type Views = { mobile: Size; tablet: Size; custom: Custom[] };
let views: Views = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
/** As plugins/browser/main.js `cleanSize`, `cleanCustom`, `setViews`: a number from 200 to 4000, a wrong one keeps the old. */
const one = (v: unknown, d: number): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 200 && n <= 4000 ? n : d;
};
const size = (raw: Partial<Size> | undefined, base: Size): Size => ({
  width: one(raw?.width, base.width),
  height: one(raw?.height, base.height),
});
const setViews = (patch: { mobile?: Partial<Size>; tablet?: Partial<Size>; custom?: unknown } | undefined): Views => {
  const had = views;
  if (Array.isArray(patch?.custom) && patch.custom.length > 6) return had;
  const custom = Array.isArray(patch?.custom) ? (patch.custom as Partial<Custom>[]) : had.custom;
  const next: Custom[] = [];
  for (const r of custom) {
    if (
      next.length >= 6 ||
      typeof r.id !== 'string' ||
      !/^[0-9a-z]{1,16}$/i.test(r.id) ||
      next.some((c) => c.id === r.id)
    )
      continue;
    const was = had.custom.find((c) => c.id === r.id);
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 40) : '';
    const z = size(r, was ?? { width: 0, height: 0 });
    if (z.width && z.height && (name || was)) next.push({ id: r.id, name: name || was!.name, ...z });
  }
  return (views = { mobile: size(patch?.mobile, had.mobile), tablet: size(patch?.tablet, had.tablet), custom: next });
};
/** The Codex hook: the answer of "check again" comes when the check says so. */
let recheck: (answer: unknown) => void = () => {};
hooks.finish = (answer) => recheck(answer);

const own = mainOf(
  {},
  () => null,
  () => ({}),
  live,
);
export const fake = makeFake({
  ...own,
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
  'settings:set': (patch: Patch & { telegramOp?: unknown }) =>
    patch.telegramOp ? (own['settings:set'] as (p: unknown) => unknown)(patch) : write(patch),
  'settings:dir': (key: string, dir: string) =>
    dir.endsWith('no') ? { error: `No such folder: ${dir}` } : write({ [key]: dir.replaceAll('/', '\\') }),
  'settings:pickDir': () => 'D:/picked',
  'plugins:list': () => plugins.map((p) => ({ enabled: true, ...p })),
  'term:sleepState': () => ({ refused: now.sleepMin === 25 }),
  'tabIcons:list': () => [],
  'agents:list': () => AGENTS,
  'codexHook:status': () => hookStatus,
  'codexHook:recheck': () => new Promise((resolve) => (recheck = resolve)),
  'clip:write': (text: string) => void hooks.clips.push(text),
  'link:open': () => ({}),
  'plugin:call': (id: string, name: string, patch?: Parameters<typeof setViews>[0], ...more: unknown[]) => {
    if (id === 'credits')
      return hasCredits
        ? (own['plugin:call'] as (...a: unknown[]) => unknown)(id, name, patch, ...more)
        : Promise.reject(new Error('no plugin'));
    if (name === 'browser:views') return views;
    if (name === 'browser:views-set')
      return viewsMode === 'reject' ? Promise.reject(new Error('refused')) : setViews(patch);
    if (name !== 'browser:disable') return null;
    return new Promise((resolve) => {
      hooks.answer = (ok) => {
        if (ok) write({ plugins: { browser: false } });
        resolve(ok ? { ok: true } : { ok: false });
      };
    });
  },
});
hooks.calls = fake.calls;
hooks.fire = (ev, ...args) => fake.fire(ev, ...args);
hooks.put = (patch) => void write(patch);
export const ready = (): void => document.documentElement.setAttribute('data-ready', '');
