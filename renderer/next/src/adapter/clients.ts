// The renderer side of the contract's six groups (docs/renderer-design.md §1.3, §1.4): each group lifted (lift.ts) and
// its flat client `(tag, payload) => Effect` over the bridge (call.ts). No member is written by hand: call.ts finds each
// tag's member in contract/bridge.ts BRIDGE. The flat client of a group fits the UiRpc query and command services of any
// of its non-streaming tags (UiRpc.ts Target: "a client for a larger group fits").
import { Context, Effect, Layer } from 'effect';
import type { Rpc, RpcGroup } from 'effect/rpc';
import { groups } from '../../../../contract/index.ts';
import type { Tag } from '../../../../contract/bridge.ts';
import { Bridge } from './bridge.ts';
import { call } from './call.ts';
import { liftGroup } from './lift.ts';

export const ProjectsUi = liftGroup(groups.projects);
export const TerminalsUi = liftGroup(groups.terminals);
export const SettingsUi = liftGroup(groups.settings);
export const PluginsUi = liftGroup(groups.plugins);
export const WindowsUi = liftGroup(groups.windows);
export const AppUi = liftGroup(groups.app);

/** The flat client of a lifted group: one function over every tag, typed per tag. */
export type Flat<R extends Rpc.Any> = <T extends R['_tag']>(
  tag: T,
  payload: Rpc.PayloadConstructor<Rpc.ExtractTag<R, T>>,
) => Effect.Effect<Rpc.Success<Rpc.ExtractTag<R, T>>, Rpc.Error<Rpc.ExtractTag<R, T>>>;

type FlatOf<G> = G extends RpcGroup.RpcGroup<infer R> ? Flat<R> : never;

/** The flat client over the page's bridge: every tag goes through call.ts (its retry, its count, its lift). */
const clientOf = <G>(_group: G): Effect.Effect<FlatOf<G>, never, Bridge> =>
  Effect.gen(function* () {
    const bridge = yield* Bridge;
    return ((tag: Tag, payload: never) => call(bridge, tag, payload)) as unknown as FlatOf<G>;
  });

export class ProjectsClient extends Context.Service<ProjectsClient, FlatOf<typeof ProjectsUi>>()(
  'kermach/ProjectsClient',
) {
  static readonly layer = Layer.effect(ProjectsClient, clientOf(ProjectsUi));
}
export class TerminalsClient extends Context.Service<TerminalsClient, FlatOf<typeof TerminalsUi>>()(
  'kermach/TerminalsClient',
) {
  static readonly layer = Layer.effect(TerminalsClient, clientOf(TerminalsUi));
}
export class SettingsClient extends Context.Service<SettingsClient, FlatOf<typeof SettingsUi>>()(
  'kermach/SettingsClient',
) {
  static readonly layer = Layer.effect(SettingsClient, clientOf(SettingsUi));
}
export class PluginsClient extends Context.Service<PluginsClient, FlatOf<typeof PluginsUi>>()('kermach/PluginsClient') {
  static readonly layer = Layer.effect(PluginsClient, clientOf(PluginsUi));
}
export class WindowsClient extends Context.Service<WindowsClient, FlatOf<typeof WindowsUi>>()('kermach/WindowsClient') {
  static readonly layer = Layer.effect(WindowsClient, clientOf(WindowsUi));
}
export class AppClient extends Context.Service<AppClient, FlatOf<typeof AppUi>>()('kermach/AppClient') {
  static readonly layer = Layer.effect(AppClient, clientOf(AppUi));
}

/** The six flat clients over the page's bridge. */
export const ClientsLayer = Layer.mergeAll(
  ProjectsClient.layer,
  TerminalsClient.layer,
  SettingsClient.layer,
  PluginsClient.layer,
  WindowsClient.layer,
  AppClient.layer,
);
