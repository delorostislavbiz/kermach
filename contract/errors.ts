// The error shapes on the wire, as 1.1.1 answers them (docs/main-design.md §1.3). Errors stay in the success schema
// of each operation in 04; the `error` channel of an Rpc is `Schema.Never`.
import { Schema } from 'effect';
import { TrustView } from './shapes.ts';

/** The refusal of a page that is not the program's (main/sender.js refused). */
export const Refused = Schema.Struct({ error: Schema.Literal('вызов не из окна программы') });

/** `{ error: string }`: most invokes, the refusal among them. */
export const ErrorAnswer = Schema.Struct({ error: Schema.String });

/** Nothing was started because the folder is not trusted: a window tells it by `code`, not by the text. */
export const Untrusted = Schema.Struct({
  error: Schema.String,
  code: Schema.Literal('UNTRUSTED'),
  trust: TrustView,
});

/** An answer of an invoke: its own value, or `{ error }`. */
export const orError = <S extends Schema.Top>(s: S) => Schema.Union([s, ErrorAnswer]);
