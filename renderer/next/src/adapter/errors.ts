// The adapter's errors (docs/renderer-design.md §1.6). The wire keeps the error shape of 1.2.0 through 05 (an answer
// `{ error }` inside the success); the adapter lifts it onto the error channel (lift.ts). No other tags in 05 (the
// owners' answer to Q8): a page shows the text, as the legacy page does.
import { Schema } from 'effect';

/** The answer was main's refusal (main/sender.ts refused()): the call did not come from a page of the program. */
export class Denied extends Schema.TaggedError<Denied, { readonly brand: unique symbol }>()('Denied', {
  channel: Schema.String,
}) {}

/**
 * The channel answered `{ error }` (`reason: "answer"`), or the invoke itself was rejected (`reason: "rejected"`, for
 * example a handler not registered yet). `message` is the answer's `error` text; `detail` the other fields of the error
 * member (`field` of projects:create, `dirty` of projects:removeCopy).
 */
export class IpcError extends Schema.TaggedError<IpcError, { readonly brand: unique symbol }>()('IpcError', {
  channel: Schema.String,
  reason: Schema.Literals(['answer', 'rejected']),
  message: Schema.String,
  detail: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
}) {}

/** What a lifted operation fails with. */
export const AdapterError = Schema.Union([Denied, IpcError]);
export type AdapterError = Denied | IpcError;
