// The channels of the contract as plain data, for the adapter at run time (docs/main-design.md §1.3, Migration 04 S6).
// The contract (contract/) is Effect code: with the Schema it needs it is its own bundle, dist/contract-main.cjs
// (build/contract-main.ts), about 18 ms to load in Electron 45 (re-exported whole into dist/effect-main.cjs it would add
// about 40 ms to the start). Registration needs only the kind, the argument form, the access rule and the refusal of
// each channel, so they are here as data, and the schemas are loaded by the payload check only (main/ipc/adapter.ts,
// at the first call that has a payload).
// test/unit/ipc-adapter.test.mts checks that this table is the contract's annotations exactly, channel for channel.
import type { AccessRule, ArgsForm, GroupName, Kind } from '../../contract/index.ts';

export interface Channel {
  readonly group: GroupName;
  readonly kind: Kind;
  readonly args: ArgsForm;
  readonly access: AccessRule;
  /** What a refused sender gets (the contract's `Refusal`); absent for a send. */
  readonly refusal?: unknown;
}

/** main/sender.js refused(). */
const REFUSED = { error: 'вызов не из окна программы' };

export const CHANNELS = {
  // projects
  'projects:list': { group: 'projects', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'projects:collapse': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:mode': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:section': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:pick': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:add': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:orcaHas': { group: 'projects', kind: 'invoke', args: 'none', access: 'app', refusal: false },
  'projects:orcaImport': { group: 'projects', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'projects:update': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:remove': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:canCopy': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: false },
  'projects:copy': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:isCopy': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: false },
  'projects:removeCopy': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:canHistory': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: false },
  'projects:enableHistory': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:presets': { group: 'projects', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'projects:create': { group: 'projects', kind: 'invoke', args: 'one', access: 'app', refusal: REFUSED },
  'projects:groupAdd': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:groupRename': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:groupMove': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:groupPlace': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:groupRemove': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:setGroup': { group: 'projects', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'projects:open': { group: 'projects', kind: 'send', args: 'one', access: 'app' },
  'projects:rail': { group: 'projects', kind: 'invoke', args: 'none', access: 'project', refusal: REFUSED },
  'projects:railOpen': { group: 'projects', kind: 'send', args: 'one', access: 'project' },
  'project:info': { group: 'projects', kind: 'invoke', args: 'none', access: 'project', refusal: REFUSED },
  'layout:get': { group: 'projects', kind: 'invoke', args: 'none', access: 'project', refusal: REFUSED },
  'layout:set': { group: 'projects', kind: 'invoke', args: 'positional', access: 'project', refusal: REFUSED },
  // terminals
  'term:sleepState': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'term:list': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:create': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:attach': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:update': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:unhide': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:hide': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:warm': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:ctxWin': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:ctxDefault': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'term:restart': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:reorder': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:close': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'term:paste': { group: 'terminals', kind: 'invoke', args: 'one', access: 'subscribed', refusal: false },
  'term:image': { group: 'terminals', kind: 'invoke', args: 'one', access: 'project', refusal: REFUSED },
  'codexHook:status': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'codexHook:recheck': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'agents:list': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'agents:named': { group: 'terminals', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'term:seen': { group: 'terminals', kind: 'send', args: 'one', access: 'project' },
  'term:write': { group: 'terminals', kind: 'send', args: 'one', access: 'subscribed' },
  'term:resize': { group: 'terminals', kind: 'send', args: 'one', access: 'subscribed' },
  // settings
  'settings:get': { group: 'settings', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'settings:set': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'settings:pickDir': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'settings:dir': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'apikey:get': { group: 'settings', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'apikey:save': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'apikey:check': { group: 'settings', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'tabIcons:add': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'tabIcons:remove': { group: 'settings', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  // Migration 05: the first read of a new page and the four preferences (main/window-prefs.ts).
  // Migration 05, the two new pages only (D-036): the adapter checks them with sender.allowedNext.
  'settings:first': { group: 'settings', kind: 'invoke', args: 'positional', access: 'next', refusal: REFUSED },
  'prefs:get': { group: 'settings', kind: 'invoke', args: 'none', access: 'next', refusal: REFUSED },
  'prefs:set': { group: 'settings', kind: 'invoke', args: 'positional', access: 'next', refusal: REFUSED },
  'prefs:import': { group: 'settings', kind: 'invoke', args: 'positional', access: 'next', refusal: REFUSED },
  'settings:look': { group: 'settings', kind: 'sync', args: 'none', access: 'app', refusal: null },
  'settings:dict': { group: 'settings', kind: 'sync', args: 'none', access: 'app', refusal: null },
  'settings:schemes': { group: 'settings', kind: 'sync', args: 'none', access: 'app', refusal: [] },
  'settings:version': { group: 'settings', kind: 'sync', args: 'none', access: 'app', refusal: null },
  'tabIcons:list': { group: 'settings', kind: 'sync', args: 'none', access: 'app', refusal: [] },
  // plugins
  'plugins:list': { group: 'plugins', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'plugin:call': { group: 'plugins', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'browser:picked': { group: 'plugins', kind: 'send', args: 'one', access: 'guest' },
  // windows
  'projects:window': { group: 'windows', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'win:min': { group: 'windows', kind: 'send', args: 'none', access: 'app' },
  'win:max': { group: 'windows', kind: 'send', args: 'none', access: 'app' },
  'win:close': { group: 'windows', kind: 'send', args: 'none', access: 'app' },
  'win:icon': { group: 'windows', kind: 'send', args: 'one', access: 'project' },
  'storage:legacy-done': { group: 'windows', kind: 'send', args: 'none', access: 'app' },
  'storage:legacy': { group: 'windows', kind: 'sync', args: 'none', access: 'app', refusal: null },
  'pluginWin:look': { group: 'windows', kind: 'sync', args: 'none', access: 'pluginWindow', refusal: null },
  'pluginWin:dict': { group: 'windows', kind: 'sync', args: 'none', access: 'pluginWindow', refusal: null },
  'pluginWin:win': { group: 'windows', kind: 'send', args: 'one', access: 'pluginWindow' },
  // app
  'app:stop-all': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'app:autostart': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'update:check': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'update:download': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'update:cancel': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'update:install': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'update:open': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'clip:read': { group: 'app', kind: 'invoke', args: 'none', access: 'app', refusal: REFUSED },
  'link:has': { group: 'app', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'link:open': { group: 'app', kind: 'invoke', args: 'positional', access: 'app', refusal: REFUSED },
  'link:project': { group: 'app', kind: 'invoke', args: 'positional', access: 'project', refusal: REFUSED },
  'link:terminal': { group: 'app', kind: 'invoke', args: 'positional', access: 'project', refusal: REFUSED },
  'clip:write': { group: 'app', kind: 'send', args: 'one', access: 'app' },
  'term:log': { group: 'app', kind: 'send', args: 'one', access: 'app' },
} as const satisfies Record<string, Channel>;

export type ChannelName = keyof typeof CHANNELS;
