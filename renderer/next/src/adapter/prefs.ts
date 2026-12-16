// The query and the command of the four preferences (docs/renderer-design.md §3.2): `prefs:get` as a query with the
// Reactivity key `prefs`, which the EventHub publishes on `prefs:changed` (events.ts); `prefs:set` as a command with no
// `invalidates`, since the event comes back to the writing window too. The only UiRpc services of S4; the windows add
// theirs in S5–S8.
import { UiRpc } from 'effect/ui';
import { SettingsClient, SettingsUi } from './clients.ts';

/** The four preferences, kept fresh by `prefs:changed`. */
export class PrefsQuery extends UiRpc.QueryService<PrefsQuery>()('kermach/Prefs', {
  group: SettingsUi,
  client: SettingsClient,
  tag: 'prefs:get',
  staleTime: 'Infinity',
  reactivityKeys: () => ['prefs'],
}) {}

/** A change of the preferences (`prefs:set`): main answers with all four and tells every window. */
export class PrefsSet extends UiRpc.CommandService<PrefsSet>()('kermach/PrefsSet', {
  group: SettingsUi,
  client: SettingsClient,
  tag: 'prefs:set',
}) {}
