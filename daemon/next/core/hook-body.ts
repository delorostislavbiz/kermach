// Pure core (plan 03 S8): the edge of hook events. A hook body is whatever a program on this machine posts to the
// receiver — any JSON value. This Schema is the only reader of it: the body must be an object, and of it the daemon
// takes the fields named here and nothing else. The values stay `unknown`: every rule that uses a field brings it to
// the type it needs the way legacy did (`String(x || '')`, `typeof x === 'string'`), so a crooked field never
// refuses an event — only a body that is not an object does.
import { Schema } from 'effect';

const field = Schema.optionalKey(Schema.Unknown);

/** The fields of a hook body the daemon reads (Claude Code and Codex hooks, the status line of Claude). */
export const HookBody = Schema.Struct({
  hook_event_name: field,
  session_id: field,
  /** Codex `SessionStart`: what started the conversation. */
  source: field,
  /** The status line of Claude: when its process started. */
  startedAt: field,
  /** A nested agent of Claude. */
  agent_id: field,
  transcript_path: field,
  prompt: field,
  last_assistant_message: field,
  tool_name: field,
  tool_input: field,
  notification_type: field,
});
export type HookBody = typeof HookBody.Type;

/** Why a hook body is refused. Plain records: `core/` takes nothing from Effect but `Schema`. */
export type HookBodyError = { readonly _tag: 'HookBodyNull' };

const decode = Schema.decodeUnknownOption(HookBody);
const EMPTY: HookBody = {};

/**
 * Read a hook body.
 * - An object: its known fields.
 * - `null`: refused (D-008). Legacy read a field of it and crashed into the journal.
 * - Any other value that is not an object (a number, a string, a boolean, an array): an event without a name and
 *   without fields, as legacy read it (`e.hook_event_name` of such a value is `undefined`).
 */
export function readHookBody(raw: unknown): HookBody | HookBodyError {
  if (raw === null) return { _tag: 'HookBodyNull' };
  const body = decode(raw);
  return body._tag === 'Some' ? body.value : EMPTY;
}

export const isHookBodyError = (x: HookBody | HookBodyError): x is HookBodyError => '_tag' in x;
