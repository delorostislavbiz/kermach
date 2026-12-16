// The type test of the lift (docs/renderer-design.md §1.4), under scripts/typecheck.cjs: for every operation of the six
// lifted groups, the lifted payload is the contract's (`PayloadOf`), and the lifted success together with the error
// members is the contract's answer (`AnswerOf`). It runs over the tags by a mapped type, so an operation added to the
// contract is checked without a line written for it. A wrong lift fails the type check here; nothing runs.
import type { Rpc, RpcGroup } from 'effect/rpc';
import type { AnswerOf, PayloadOf, Tag } from '../../../../contract/bridge.ts';
import type { AppUi, PluginsUi, ProjectsUi, SettingsUi, TerminalsUi, WindowsUi } from './clients.ts';
import type { ErrorPart, LiftedSuccess } from './lift.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Lifted =
  | RpcGroup.Rpcs<typeof ProjectsUi>
  | RpcGroup.Rpcs<typeof TerminalsUi>
  | RpcGroup.Rpcs<typeof SettingsUi>
  | RpcGroup.Rpcs<typeof PluginsUi>
  | RpcGroup.Rpcs<typeof WindowsUi>
  | RpcGroup.Rpcs<typeof AppUi>;
type LiftedOf<T extends Tag> = Extract<Lifted, { readonly _tag: T }>;

/** Each tag: `true` when both checks hold. */
type Checks = {
  readonly [T in Tag]: [
    Same<Rpc.Payload<LiftedOf<T>>, PayloadOf<T>>,
    Same<Rpc.Success<LiftedOf<T>> | ErrorPart<AnswerOf<T>>, AnswerOf<T>>,
  ];
};
/** The tags where a check fails; `never` when the lift is right. */
type Wrong = { readonly [T in Tag]: Checks[T] extends [true, true] ? never : T }[Tag];
export const noWrong: Same<Wrong, never> = true;
// Every tag of the contract is lifted, and nothing else.
export const allLifted: Same<Lifted['_tag'], Tag> = true;
// A lifted operation needs no service of its schemas: with one unknown, the layer of every UiRpc query and command needs
// `unknown`, and no page that uses it can be run.
export const noServices: Same<Rpc.ServicesClient<Lifted>, never> = true;

// The first read's parts are the answers of the reads they stand for (#138, #147; docs/renderer-design.md §2.1): a
// part that drifts from its sync read fails here.
type First = LiftedSuccess<AnswerOf<'settings:first'>>;
type Part<K extends keyof First> = Exclude<First[K], undefined>;
export const firstParts: [
  Same<Part<'look'>, AnswerOf<'settings:look'>>,
  Same<Part<'dict'>, AnswerOf<'settings:dict'>>,
  Same<Part<'schemes'>, AnswerOf<'settings:schemes'>>,
  Same<Part<'version'>, AnswerOf<'settings:version'>>,
  Same<Part<'tabIcons'>, AnswerOf<'tabIcons:list'>>,
  Same<Part<'prefs'>, LiftedSuccess<AnswerOf<'prefs:get'>>>,
] = [true, true, true, true, true, true];
