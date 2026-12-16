// The lift (docs/renderer-design.md §1.4, answers-05-spikes §1.3): the wire keeps the error shape of 1.2.0, an answer
// `{ error }` inside the success, and the renderer side moves it onto the error channel. One helper over a group,
// `liftGroup`: for each Rpc of the contract an Rpc with the same tag and payload, the success without its error members,
// and `Denied | IpcError` as its error. lift.typecheck.ts proves, for every operation, that the payloads are equal and
// that the lifted success plus the error members is the contract's answer. The lift goes when errors move onto the
// wire, after 05.
import { Effect, Schema, SchemaAST } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';
import { Refused } from '../../../../contract/errors.ts';
import { AdapterError, Denied, IpcError } from './errors.ts';

/** An error member of a contract answer: an object with a required `error` text (and maybe more fields). */
export type ErrorMember = { readonly error: string };
/** The lifted success of an answer: the answer without its error members. */
export type LiftedSuccess<A> = Exclude<A, ErrorMember>;
/** The error members of an answer. */
export type ErrorPart<A> = Extract<A, ErrorMember>;

/** The schema of a lifted success; it needs the services of the contract's schema (none). */
type LiftedSchema<S extends Schema.Top> = Schema.Codec<
  LiftedSuccess<S['Type']>,
  unknown,
  S['DecodingServices'],
  S['EncodingServices']
>;

/** The lifted Rpc of a contract Rpc. */
export type LiftedRpc<R> =
  R extends Rpc.Rpc<infer Tag, infer P, infer S, infer _E, infer _M, infer _Q>
    ? Rpc.Rpc<Tag, P, LiftedSchema<S>, typeof AdapterError>
    : never;

/** The refusal's text, from the contract (contract/errors.ts Refused): one source for main and the pages. */
export const REFUSED: string = Refused.fields.error.literal;

type Members = { readonly error: ReadonlyArray<Schema.Top>; readonly value: ReadonlyArray<Schema.Top> };

const isStruct = (s: Schema.Top): s is Schema.Top & { readonly fields: Schema.Struct.Fields } =>
  'fields' in s && typeof s.fields === 'object' && s.fields !== null;
const membersOfUnion = (s: Schema.Top): ReadonlyArray<Schema.Top> =>
  'members' in s && Array.isArray(s.members) ? (s.members as ReadonlyArray<Schema.Top>) : [s];

/**
 * The members of a success schema, split: an error member is a struct whose `error` key is required (`{ error }`,
 * `{ error, field? }`, the refusal); an optional `error` (`apikey:check`, `link:has`) is part of the value.
 */
export const membersOf = (success: Schema.Top): Members => {
  const error: Schema.Top[] = [];
  const value: Schema.Top[] = [];
  for (const m of membersOfUnion(success)) {
    const e = isStruct(m) ? m.fields['error'] : undefined;
    if (e && !SchemaAST.isOptional(e.ast)) error.push(m);
    else value.push(m);
  }
  return { error, value };
};

const cache = new WeakMap<Schema.Top, Members>();
const split = (success: Schema.Top): Members => {
  let m = cache.get(success);
  if (!m) cache.set(success, (m = membersOf(success)));
  return m;
};

/** The lifted success schema: the value members, one or their union; the schema itself when it has no error member. */
export const liftedSuccess = (success: Schema.Top): Schema.Top => {
  const { error, value } = split(success);
  if (!error.length) return success;
  if (value.length === 1 && value[0]) return value[0];
  return Schema.Union(value);
};

/**
 * Whether an answer is an error member. The members are tested in the union's order, the error members last: an
 * answer that fits a value member is a value (layout:get's record fits `{ error }` too), unless it is only an `error`
 * text.
 */
const isError = (success: Schema.Top, answer: unknown): answer is ErrorMember => {
  if (typeof answer !== 'object' || answer === null || typeof (answer as { error?: unknown }).error !== 'string')
    return false;
  const { error, value } = split(success);
  if (!error.some((m) => Schema.is(m as Schema.Codec<unknown>)(answer))) return false;
  if (Object.keys(answer).length === 1) return true;
  return !value.some((m) => Schema.is(m as Schema.Codec<unknown>)(answer));
};

/** One answer of a contract operation, lifted: the value, or `Denied`, or `IpcError` with the error member's fields. */
export const liftAnswer = <A>(
  channel: string,
  success: Schema.Top,
  answer: A,
): Effect.Effect<LiftedSuccess<A>, Denied | IpcError> => {
  if (!isError(success, answer)) return Effect.succeed(answer as LiftedSuccess<A>);
  if (answer.error === REFUSED && Object.keys(answer).length === 1) return Effect.fail(new Denied({ channel }));
  const { error: message, ...rest } = answer as ErrorMember & Record<string, unknown>;
  return Effect.fail(
    new IpcError({ channel, reason: 'answer', message, ...(Object.keys(rest).length ? { detail: rest } : {}) }),
  );
};

/** The lifted Rpc of one contract Rpc. */
const liftRpc = (rpc: Rpc.AnyWithProps): Rpc.AnyWithProps =>
  Rpc.make(rpc._tag, {
    payload: rpc.payloadSchema,
    success: liftedSuccess(rpc.successSchema),
    error: AdapterError,
  }) as unknown as Rpc.AnyWithProps;

/** The renderer-side group of a contract group: every Rpc lifted. */
export const liftGroup = <R extends Rpc.Any>(group: RpcGroup.RpcGroup<R>): RpcGroup.RpcGroup<LiftedRpc<R>> =>
  RpcGroup.make(
    ...[...(group as unknown as RpcGroup.RpcGroup<Rpc.AnyWithProps>).requests.values()].map(liftRpc),
  ) as unknown as RpcGroup.RpcGroup<LiftedRpc<R>>;
