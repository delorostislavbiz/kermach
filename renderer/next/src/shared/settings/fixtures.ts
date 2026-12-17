// The settings and the plugins of a person who is nobody, for the `Case`s, the unit tests and the probe page. Not part of
// the program.
import type { AnswerOf } from '../../../../../contract/bridge.ts';
import type { FakeHandler } from '../../adapter/fake.ts';
import type { SettingsValue } from '../settings.ts';

/** The defaults of main/settings.ts. */
export const SETTINGS: SettingsValue = {
  agents: {},
  appearance: 'system',
  copySelect: true,
  inboxDir: '',
  lang: '',
  layoutPresets: [],
  mdShift: 0,
  notify: true,
  pluginMain: {},
  pluginSettings: {},
  plugins: {},
  projectsBase: '',
  sleepMin: 60,
  sound: true,
  termFont: 17,
  theme: '',
  ui: 'kermach',
  uiZoom: 100,
};

const plugin = (id: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  name,
  url: `kermach://app/plugins/${id}/`,
  enabled: true,
  defaultOn: true,
  own: false,
  ...more,
});
/** Those of the program, one of them off by default, and two own ones: without and with a main part. */
export const PLUGINS = [
  plugin('frame', 'Рамка проекта'),
  plugin('git', 'Git'),
  plugin('stream', 'Сцена стрима', { defaultOn: false, enabled: false }),
  plugin('themes', 'Темы'),
  plugin('translate', 'Перевод программы', { langs: { uk: 'Українська', en: 'English', de: 'Deutsch' } }),
  plugin('notes', 'Notes', { defaultOn: false, enabled: false, own: true }),
  plugin('build', 'Build', { defaultOn: false, enabled: false, own: true, hasMain: true }),
] satisfies AnswerOf<'plugins:list'>;
export const SCHEMES = [
  { id: 'night', name: 'Night' },
  { id: 'paper', name: 'Paper' },
];

/** The views of the browser, as its main part answers `browser:views`: the two of the program and two own sizes. */
export const VIEWS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  custom: [
    { id: 'a1', name: 'Laptop', width: 1280, height: 720 },
    { id: 'b2', name: 'Wide', width: 1920, height: 1080 },
  ],
};
const agent = (id: string, title: string, found: boolean, more: Record<string, unknown> = {}) => ({
  id,
  title,
  file: found ? `C:/tools/${id}.exe` : '',
  builtin: false,
  enabled: false,
  found,
  pics: false,
  ...more,
});
/** The catalogue as `agents:list` answers it: Claude and Codex are built in; two others are found, three are not (one has no command). */
export const AGENTS = [
  agent('claude', 'Claude', true, { builtin: true, enabled: true }),
  agent('codex', 'Codex', true, { builtin: true, enabled: true }),
  agent('gemini', 'Gemini CLI', true),
  agent('cursor', 'Cursor', true, { file: '' }),
  agent('amp', 'Amp', false),
  agent('antigravity', 'Antigravity', false),
  agent('zcode', 'ZCode', false),
] satisfies AnswerOf<'agents:list'>;
/** What `codexHook:status` answers when the check was made. */
export const HOOK = { args: ['-c', 'hooks=on'], state: 'ok' as const, version: '0.1.0', why: '', at: 1 };

/**
 * What main answers of the API key and of Telegram (made up: a masked key is the last four signs only), of the credit grants,
 * and of the version. Never a real key or token.
 */
export const KEY_NONE = { has: false, mode: '', masked: '', cmd: '', budget: 5, model: '' };
export const KEY_SET = { has: true, mode: 'key', masked: '••••wxyz', cmd: '', budget: 7.5, model: 'sonnet' };
export const GRANTS = {
  grants: [
    { amount: 20, from: '2026-12-01', expires: '2027-01-01', left: 12.345 },
    { amount: 10, from: '', expires: '2027-02-01', left: 10 },
  ],
  suggest: { amount: 20, from: '2027-01-01', expires: '2027-02-01' },
};
export const GRANTS_NONE = { grants: [], suggest: { amount: 10, from: '2026-12-17', expires: '2027-01-17' } };
export const TG_NONE = { has: false, masked: '', chat: '', owner: '', code: '', codeChanged: false, dupMin: 15 };
export const TG_SET = {
  has: true,
  masked: '••••9876',
  chat: '',
  owner: '',
  code: '4321',
  codeChanged: false,
  dupMin: 20,
};
export const TG_GROUP = {
  has: true,
  masked: '••••9876',
  chat: 'Team',
  owner: 'owner1',
  code: '',
  codeChanged: false,
  dupMin: 20,
};
export const VERSION = '9.9.9';

/** What a probe says of each thing the bottom, the credits and Telegram ask of main; a state of a Case or of a test is a change of these. */
export type Serves = {
  key: typeof KEY_NONE;
  grants: typeof GRANTS | typeof GRANTS_NONE;
  tg: typeof TG_NONE;
  /** The answer of the checks: `{ ok }` or `{ error }`. */
  keyCheck: unknown;
  tgCheck: unknown;
  /** What `apikey:save` answers instead of the state: its text, '' for none. */
  keySaveError: string;
  /** The answers of the update calls. */
  update: {
    check: unknown;
    download: unknown;
    install: unknown;
    cancel: unknown;
    stopAll: unknown;
  };
};
export const serving = (more: Partial<Serves> = {}): Serves => ({
  key: KEY_NONE,
  grants: GRANTS,
  tg: TG_NONE,
  keyCheck: { ok: true },
  tgCheck: undefined,
  keySaveError: '',
  update: {
    check: { state: 'latest' },
    download: { ok: true },
    install: { ok: true },
    cancel: {},
    stopAll: true,
  },
  ...more,
});
/**
 * The handlers of the channels of "API credits", "Telegram" and the bottom of the window, over a state that a save changes as
 * main does (the key masked, the token masked, a new code). `plugin:call` is the views of the browser unless it is the plugin
 * credits. `others` takes the rest of the channels, the two that need the settings too: `settings:set` is asked by `merge`
 * first for a patch that is no `telegramOp`.
 */
export const mainOf = (
  more: Partial<Serves> = {},
  views: () => unknown = () => VIEWS,
  merge: (patch: never) => unknown = () => ({}),
  /** A state the caller keeps and changes while the page runs (the probe): the handlers read it at each call. */
  into?: Serves,
): Record<string, FakeHandler> => {
  const it = into ?? serving(more);
  let key = it.key;
  let tg = it.tg;
  const mask = (text: string) => `••••${text.slice(-4)}`;
  return {
    'settings:first': () => ({ schemes: SCHEMES, version: VERSION }),
    'apikey:get': () => key,
    'apikey:save': ((patch: Record<string, unknown>) => {
      if (it.keySaveError) return { error: it.keySaveError };
      if ('key' in patch) key = { ...key, has: true, mode: 'key', masked: mask(String(patch['key'])) };
      if ('cmd' in patch)
        key = {
          ...key,
          has: !!patch['cmd'] || key.mode === 'key',
          mode: patch['cmd'] ? 'cmd' : key.mode,
          cmd: String(patch['cmd']),
        };
      if (patch['clear']) key = KEY_NONE;
      if ('budget' in patch) key = { ...key, budget: Number(patch['budget']) };
      if ('model' in patch) key = { ...key, model: String(patch['model']) };
      return key;
    }) as FakeHandler,
    'apikey:check': () => it.keyCheck,
    'plugin:call': ((id: string, _cmd: string, op: string, arg: never) => {
      if (id !== 'credits') return views();
      if (op === 'add') return { ...it.grants, grants: [...it.grants.grants, { ...(arg as object), left: 0 }] };
      if (op === 'remove') return { ...it.grants, grants: it.grants.grants.filter((g) => g.expires !== arg) };
      return it.grants;
    }) as FakeHandler,
    'settings:set': ((patch: Record<string, unknown>) => {
      const o = patch['telegramOp'] as Record<string, unknown> | undefined;
      if (!o) return merge(patch as never);
      // A new token has a code for the group, while there is no group.
      if (o['op'] === 'save' && 'token' in o)
        tg = { ...tg, has: true, masked: mask(String(o['token'])), code: tg.chat ? '' : '4321' };
      if (o['op'] === 'save' && 'dupMin' in o) tg = { ...tg, dupMin: Number(o['dupMin']) };
      if (o['op'] === 'clear') tg = TG_NONE;
      if (o['op'] === 'code') tg = { ...tg, code: '8765', codeChanged: true };
      if (o['op'] === 'check') return it.tgCheck ?? { ...tg, ok: true };
      return tg;
    }) as FakeHandler,
    'update:check': () => it.update.check,
    'update:download': () => it.update.download,
    'update:install': () => it.update.install,
    'update:cancel': () => it.update.cancel,
    'update:open': () => ({}),
    'app:stop-all': () => it.update.stopAll,
  };
};
