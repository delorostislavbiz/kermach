// The terminals domain of the adapter (docs/answers-05-outline.md §3.3, §3.4): `term:list` as a UiRpc.QueryService over
// a flat client on today's IPC, kept fresh by `term:changed` through Reactivity.
//
// The contract's Rpc for `term:list` has its error inside the success (`orError`, contract/errors.ts) and `Schema.Never`
// as its error. UiRpc derives the query's error schema from the Rpc, and a flat client may fail only with the Rpc's
// error, RpcClientError or a middleware's client error (UiRpc.ts, type `Client`, @since 4.2.1). So the adapter lifts
// the contract's Rpc into a renderer-side Rpc: the same tag and payload, the success without `{ error }`, and the
// adapter's tagged errors as its error. The type assertion below keeps the lifted Rpc equal to the contract's.
import { Context, Effect, Layer, Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';
import { UiRpc } from 'effect/ui';
import type { AnswerOf, PayloadOf } from '../../../../contract/bridge.ts';
import type { ErrorAnswer } from '../../../../contract/errors.ts';
import { terminals } from '../../../../contract/ipc/terminals.ts';
import { AdapterError, bridge, invoke } from './bridge.ts';

/** A contract Rpc whose success is `orError(s)`. */
interface OrErrorRpc {
  readonly _tag: string;
  readonly payloadSchema: Schema.Top;
  readonly successSchema: Schema.Union<readonly [Schema.Top, typeof ErrorAnswer]>;
}

/** The renderer-side Rpc of a contract Rpc: success without `{ error }`, the adapter's errors in the error channel. */
const lift = <R extends OrErrorRpc>(rpc: R) =>
  Rpc.make(rpc._tag as R['_tag'], {
    payload: rpc.payloadSchema as R['payloadSchema'],
    success: rpc.successSchema.members[0] as R['successSchema']['members'][0],
    error: AdapterError,
  });

type ContractRpc<T extends string> = Extract<RpcGroup.Rpcs<typeof terminals>, { readonly _tag: T }>;
const contractRpc = <T extends RpcGroup.Rpcs<typeof terminals>['_tag']>(tag: T): ContractRpc<T> =>
  terminals.requests.get(tag) as ContractRpc<T>;

/** The renderer's terminals group: the lifted reads. */
export const TerminalsUi = RpcGroup.make(lift(contractRpc('term:list')));
type UiRpcs = RpcGroup.Rpcs<typeof TerminalsUi>;
type UiRpcOf<T extends string> = Extract<UiRpcs, { readonly _tag: T }>;

// The lifted Rpc is the contract's: the same payload, and the success plus `{ error }` is the contract's answer.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameAnswer: Same<Rpc.Success<UiRpcOf<'term:list'>> | { readonly error: string }, AnswerOf<'term:list'>> = true;
const samePayload: Same<Rpc.Payload<UiRpcOf<'term:list'>>, PayloadOf<'term:list'>> = true;
void sameAnswer;
void samePayload;

type Tag = UiRpcs['_tag'];
type Flat = UiRpc.Client<UiRpcOf<'term:list'>, 'term:list'>;

/** The flat client `(tag, payload) => Effect` of §3.3, over window.kermach. */
export class TerminalsClient extends Context.Service<TerminalsClient, Flat>()('kermach/TerminalsClient') {
  static readonly layer = Layer.sync(TerminalsClient, (): Flat => {
    const calls: { readonly [T in Tag]: (p: Rpc.Payload<UiRpcOf<T>>) => Effect.Effect<Rpc.Success<UiRpcOf<T>>, Rpc.Error<UiRpcOf<T>>> } = {
      // An idempotent read: retried on a short schedule (§3.4).
      // KermachBridge types this member as `(...a: never[])` (contract/bridge.ts ChannelArgs), so its own type is
      // restated here from the contract.
      'term:list': (p) =>
        invoke('term:list', () => (bridge().term.list as (p: PayloadOf<'term:list'>) => Promise<AnswerOf<'term:list'>>)(p), true),
    };
    return (tag, payload) => calls[tag](payload);
  });
}

/** The tabs of this window, refetched when `term:changed` publishes `term:list`. */
export class TermList extends UiRpc.QueryService<TermList>()('kermach/TermList', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'term:list',
  staleTime: 'Infinity',
  reactivityKeys: () => ['term:list'],
}) {}

/** The spike's control: the same read without the key, so it stays as first fetched. */
export class TermListUnkeyed extends UiRpc.QueryService<TermListUnkeyed>()('kermach/TermListUnkeyed', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'term:list',
  staleTime: 'Infinity',
}) {}
