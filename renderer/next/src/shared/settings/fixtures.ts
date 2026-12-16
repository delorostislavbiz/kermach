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
