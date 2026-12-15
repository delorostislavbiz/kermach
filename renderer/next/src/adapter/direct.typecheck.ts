// The spike's type check (not bundled): why the adapter lifts the contract's Rpc (terminals.ts). With the contract's
// own group, a flat client may not fail with the adapter's tagged errors, and the query's success keeps `{ error }`.
import { Context, Effect } from 'effect';
import type { RpcGroup } from 'effect/rpc';
import { UiRpc } from 'effect/ui';
import { terminals } from '../../../../contract/ipc/terminals.ts';
import { Denied } from './bridge.ts';

type ListRpc = Extract<RpcGroup.Rpcs<typeof terminals>, { readonly _tag: 'term:list' }>;
type Flat = UiRpc.Client<ListRpc, 'term:list'>;

// A flat client over the contract's Rpc cannot fail with Denied: the Rpc's error is Schema.Never.
type FlatFn = Extract<Flat, (...a: never[]) => unknown>;
type CanFailDenied = Denied extends Effect.Error<ReturnType<FlatFn>> ? true : false;
export const canFailDenied: CanFailDenied = false;

class DirectClient extends Context.Service<DirectClient, Flat>()('spike/DirectClient') {}
export class DirectList extends UiRpc.QueryService<DirectList>()('spike/DirectList', {
  group: terminals,
  client: DirectClient,
  tag: 'term:list',
  staleTime: 'Infinity',
}) {}
// The query's success is the contract's answer, `{ error }` included.
type DirectSuccess = Effect.Success<ReturnType<typeof DirectList.get>>;
export const keepsError: DirectSuccess = { error: 'still in the success' };
