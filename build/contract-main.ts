// The payload check of main's IPC adapter, in one CommonJS file: dist/contract-main.cjs (Migration 04 S6,
// docs/main-design.md §1.3 step 2, decision 4: report mode). It holds the contract and the Effect it needs (Schema).
// Why a file of its own and not a part of dist/effect-main.cjs: Schema re-exported there costs about 40 ms more at
// every start in Electron 45; this file loads in about 18 ms, and main/ipc/adapter.ts loads it only at the first call
// that has a payload to check, after the answer of that call. Plain values go in and out (a tag, the arguments, a line or null), so no Effect
// object of this copy meets one of dist/effect-main.cjs.
import { Cause, Exit, Schema, SchemaIssue } from 'effect';
import { operations, payloadOf, type Operation } from '../contract/index.ts';

const ops = new Map<string, Operation>(operations().map((o) => [o.tag, o]));
const decoders = new Map<string, (v: unknown) => Exit.Exit<unknown, Schema.SchemaError>>();

/** A leaf issue without the value that came: the line names the path and what was expected, never a value (§1.3). */
const valueless = (i: SchemaIssue.Leaf): SchemaIssue.Leaf => {
  switch (i._tag) {
    case 'InvalidType':
      return new SchemaIssue.InvalidType(i.ast);
    case 'InvalidValue':
      return new SchemaIssue.InvalidValue(i.annotations);
    case 'OneOf':
      return new SchemaIssue.OneOf(i.ast, i.successes);
    case 'UnexpectedKey':
      return new SchemaIssue.UnexpectedKey(i.ast);
    case 'Forbidden':
      return new SchemaIssue.Forbidden(i.annotations);
    default:
      return i;
  }
};
const format = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: (i) => SchemaIssue.defaultLeafHook(valueless(i)),
  // A check's own message ("Expected a finite number"); its input is not added.
  checkHook: (f) => SchemaIssue.defaultCheckHook(new SchemaIssue.Filter(f.filter, f.issue)),
});

/** `[1].cols`, `opts.cols`: the path of the issue in the payload (a positional payload is a tuple). */
const pathText = (p: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>): string =>
  p
    .map((k) => (typeof k === 'object' ? k.key : k))
    .map((k, i) => (typeof k === 'number' ? `[${k}]` : `${i ? '.' : ''}${String(k).slice(0, 40)}`))
    .join('');

/**
 * The payload of one call against the contract's schema. Returns null when it fits (or the channel has no payload, or
 * the contract has no such channel), otherwise «<path>: <what was expected>» of the first issue.
 */
export function check(tag: string, args: ReadonlyArray<unknown>): string | null {
  const op = ops.get(tag);
  if (!op || op.args === 'none') return null;
  let decode = decoders.get(tag);
  if (!decode) {
    decode = Schema.decodeUnknownExit(op.payload as Schema.Codec<unknown, unknown>);
    decoders.set(tag, decode);
  }
  const exit = decode(payloadOf(op, args));
  if (Exit.isSuccess(exit)) return null;
  const err = Cause.squash(exit.cause);
  if (!Schema.isSchemaError(err)) return 'не разобрано';
  const first = format(err.issue).issues[0];
  if (!first) return 'не разобрано';
  const at = pathText(first.path ?? []);
  return `${at || 'аргумент'}: ${first.message}`;
}
