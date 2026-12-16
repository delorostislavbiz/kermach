// What the window "Settings" asks of main (docs/renderer-inventory.md S15–S18): one name per question. A change of the
// settings is not here: it goes through shared/settings.ts, which shows the new value at once. All are commands, asked
// anew each time the window opens, as in 1.3.0: the answers come from files and from the daemon.
import { UiRpc } from 'effect/ui';
import { PluginsClient, PluginsUi, SettingsClient, SettingsUi, TerminalsClient, TerminalsUi } from './clients.ts';

const settings = { group: SettingsUi, client: SettingsClient } as const;
const plugins = { group: PluginsUi, client: PluginsClient } as const;

/** Parts of the first read that the page did not keep from its start: the colour schemes. */
export class SettingsParts extends UiRpc.CommandService<SettingsParts>()('kermach/SettingsParts', {
  ...settings,
  tag: 'settings:first',
}) {}
/** The folder dialog of the system for one of the two folders: '' when cancelled. */
export class SettingsPickDir extends UiRpc.CommandService<SettingsPickDir>()('kermach/SettingsPickDir', {
  ...settings,
  tag: 'settings:pickDir',
}) {}
/** The plugins main found, the person's own too. "Browser" is not among them. */
export class PluginsList extends UiRpc.CommandService<PluginsList>()('kermach/PluginsList', {
  ...plugins,
  tag: 'plugins:list',
}) {}
/** Whether the running daemon refused the delay of the sleep: it is too old to know it (t1836). */
export class SleepState extends UiRpc.CommandService<SleepState>()('kermach/SleepState', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'term:sleepState',
}) {}
/** Turns "Browser" off. Main asks first when there are tabs with sites; `{ ok: true }` when it is off. */
export class BrowserDisable extends UiRpc.CommandService<BrowserDisable>()('kermach/BrowserDisable', {
  ...plugins,
  tag: 'plugin:call',
  args: {},
  request: () => ({ payload: ['browser', 'browser:disable', []] as const }),
}) {}
