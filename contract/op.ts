// How one channel is written (docs/main-design.md §1.2): `Rpc.make(<channel name>, { payload, success })`, the kind,
// the argument form and the refusal as annotations. Only `Rpc.make`, `rpc.annotate` and `Schema` are used.
import { type Context, Schema } from 'effect';
import { Rpc } from 'effect/rpc';
import { Access, type AccessRule, Args, IpcKind, Note, Refusal } from './annotations.ts';

type Extra = { readonly access?: AccessRule; readonly refusal?: unknown; readonly note?: string };

/** What `rpc.annotate` is for every Rpc (Rpc.ts:164): it returns the same Rpc type with one more annotation. */
interface Annotatable {
  annotate<I, S>(tag: Context.Key<I, S>, value: S): Annotatable;
}
const annotate = <R extends Rpc.Any>(
  rpc: R,
  kind: 'invoke' | 'send' | 'sync',
  args: 'none' | 'one' | 'positional',
  x: Extra,
): R => {
  // The tag of an Rpc is invariant, so a generic R is not assignable to a wider Rpc; the structural view is enough.
  let r = (rpc as unknown as Annotatable).annotate(IpcKind, kind).annotate(Args, args);
  if (x.access) r = r.annotate(Access, x.access);
  if ('refusal' in x) r = r.annotate(Refusal, { value: x.refusal });
  else if (kind === 'send') r = r.annotate(Refusal, { value: undefined });
  if (x.note) r = r.annotate(Note, x.note);
  return r as unknown as R;
};

/** An invoke without arguments. */
export const invoke0 = <const T extends string, S extends Schema.Top>(tag: T, success: S, x: Extra = {}) =>
  annotate(Rpc.make(tag, { success }), 'invoke', 'none', x);

/** An invoke with one argument: the payload is that argument. */
export const invoke1 = <const T extends string, P extends Schema.Top, S extends Schema.Top>(
  tag: T,
  payload: P,
  success: S,
  x: Extra = {},
) => annotate(Rpc.make(tag, { payload, success }), 'invoke', 'one', x);

/** An invoke with several arguments: the payload is their tuple. */
export const invokeN = <const T extends string, const E extends ReadonlyArray<Schema.Top>, S extends Schema.Top>(
  tag: T,
  elements: E,
  success: S,
  x: Extra = {},
) => annotate(Rpc.make(tag, { payload: Schema.Tuple(elements), success }), 'invoke', 'positional', x);

/** A send without arguments; it answers nothing. */
export const send0 = <const T extends string>(tag: T, x: Extra = {}) => annotate(Rpc.make(tag, {}), 'send', 'none', x);

/** A send with one argument. */
export const send1 = <const T extends string, P extends Schema.Top>(tag: T, payload: P, x: Extra = {}) =>
  annotate(Rpc.make(tag, { payload }), 'send', 'one', x);

/** A sync read without arguments: the success is the value `e.returnValue` gets. */
export const sync0 = <const T extends string, S extends Schema.Top>(tag: T, success: S, x: Extra = {}) =>
  annotate(Rpc.make(tag, { success }), 'sync', 'none', x);

/**
 * An argument the page may leave out. Electron passes `undefined` as it is, and a recorded transcript writes it as
 * `null` (JSON), so both are accepted.
 */
export const opt = <S extends Schema.Top>(s: S) => Schema.optional(Schema.NullOr(s));
