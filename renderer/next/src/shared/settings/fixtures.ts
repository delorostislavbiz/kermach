// The settings and the plugins of a person who is nobody, for the `Case`s, the unit tests and the probe page. Not part of
// the program.
import type { AnswerOf } from '../../../../../contract/bridge.ts';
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
