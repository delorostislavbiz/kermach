// What the window "Settings" and the window of the agents ask of main (docs/renderer-inventory.md S15–S21): one name per question. A change of the
// settings is not here: it goes through shared/settings.ts, which shows the new value at once. All are commands, asked
// anew each time the window opens, as in 1.3.0: the answers come from files and from the daemon.
import { Schema } from 'effect';
import { UiRpc } from 'effect/ui';
import {
  AppClient,
  AppUi,
  PluginsClient,
  PluginsUi,
  SettingsClient,
  SettingsUi,
  TerminalsClient,
  TerminalsUi,
} from './clients.ts';

const settings = { group: SettingsUi, client: SettingsClient } as const;
const plugins = { group: PluginsUi, client: PluginsClient } as const;

/** A part of the first read that the page did not keep from its start: the version of the program. */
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

/** The sizes of the views of a site tab (S19): `{ mobile, tablet, custom }` as the browser's main part keeps them. */
export class BrowserViews extends UiRpc.CommandService<BrowserViews>()('kermach/BrowserViews', {
  ...plugins,
  tag: 'plugin:call',
  args: {},
  request: () => ({ payload: ['browser', 'browser:views', []] as const }),
}) {}
/**
 * Writes the sizes: `{ mobile: { width } }` for one number, `{ custom }` for the whole list of own sizes. Main takes what it
 * accepts and answers with the views it has now.
 */
export class BrowserViewsSet extends UiRpc.CommandService<BrowserViewsSet>()('kermach/BrowserViewsSet', {
  ...plugins,
  tag: 'plugin:call',
  args: { patch: Schema.Unknown },
  request: ({ patch }) => ({ payload: ['browser', 'browser:views-set', [patch]] as const }),
}) {}
/** The agents of the catalogue and whether each is found in the system (S20, S21). */
export class AgentsList extends UiRpc.CommandService<AgentsList>()('kermach/AgentsList', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'agents:list',
}) {}
/** The daemon's last check of the Codex hook: null until it has run. */
export class CodexHookStatus extends UiRpc.CommandService<CodexHookStatus>()('kermach/CodexHookStatus', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'codexHook:status',
}) {}
/** The check once more, from "Settings". */
export class CodexHookRecheck extends UiRpc.CommandService<CodexHookRecheck>()('kermach/CodexHookRecheck', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'codexHook:recheck',
}) {}
/** The clipboard of the system takes a text. */
export class ClipWrite extends UiRpc.CommandService<ClipWrite>()('kermach/ClipWrite', {
  group: AppUi,
  client: AppClient,
  tag: 'clip:write',
}) {}
/** The page of an agent in the browser of the system; the second argument says who asks. */
export class LinkOpen extends UiRpc.CommandService<LinkOpen>()('kermach/LinkOpen', {
  group: AppUi,
  client: AppClient,
  tag: 'link:open',
  args: { url: Schema.String },
  request: ({ url }) => ({ payload: [url, 'agents'] as const }),
}) {}

/** The state of the API key as main keeps it: only `masked` of the key, S22. A read, tried again when rejected. */
export class ApiKeyGet extends UiRpc.CommandService<ApiKeyGet>()('kermach/ApiKeyGet', {
  ...settings,
  tag: 'apikey:get',
}) {}
/**
 * Writes the key, the command that prints it, the limit or the model: `{ key }`, `{ cmd }`, `{ clear: true }`, `{ budget }`,
 * `{ model }`. Main answers with the state. The key is in the payload, never in a log line (contract/ipc/settings.ts).
 */
export class ApiKeySave extends UiRpc.CommandService<ApiKeySave>()('kermach/ApiKeySave', {
  ...settings,
  tag: 'apikey:save',
  args: { patch: Schema.Record(Schema.String, Schema.Unknown) },
  request: ({ patch }) => ({ payload: [patch] as const }),
}) {}
/** A short request to Haiku with the key. */
export class ApiKeyCheck extends UiRpc.CommandService<ApiKeyCheck>()('kermach/ApiKeyCheck', {
  ...settings,
  tag: 'apikey:check',
}) {}
/** The credit grants, a command of the plugin "credits" (docs/main-design.md §8.3): `op` is `list`, `add` or `remove`. */
export class CreditGrants extends UiRpc.CommandService<CreditGrants>()('kermach/CreditGrants', {
  ...plugins,
  tag: 'plugin:call',
  args: { op: Schema.String, arg: Schema.Unknown },
  request: ({ op, arg }) => ({ payload: ['credits', 'credits:grants', [op, arg]] as const }),
}) {}
/**
 * The Telegram token, the group and the minutes: `settings:set { telegramOp }`. Main answers with the state of Telegram and
 * changes no setting.
 */
export class TelegramOp extends UiRpc.CommandService<TelegramOp>()('kermach/TelegramOp', {
  ...settings,
  tag: 'settings:set',
  args: { op: Schema.Record(Schema.String, Schema.Unknown) },
  request: ({ op }) => ({ payload: [{ telegramOp: op }] as const }),
}) {}
