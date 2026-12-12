// Protocol schemas (plan 7.1): what the daemon SENDS — events and answers — described with Effect Schema. The
// description is checked in unit tests against frames recorded from the legacy daemon (the scenarios compare the next
// daemon with the same records); the running daemon does not validate with it (no cost per message). The check is
// exact: a field that is not described fails it. The event `data` is not in the records and is described by the code only.
// What the daemon RECEIVES is read softly by core/command.ts: the legacy daemon accepts numbers for texts, ignores
// unknown fields and treats a missing field as absent, and the app depends on that — a strict schema on input would
// change answers.
import { Schema } from 'effect';

/** The state of the agent of a tab: '' — none. */
export const TabState = Schema.Literals(['', 'working', 'done', 'waiting', 'error', 'exited']);

const Bag = Schema.Record(Schema.String, Schema.Unknown);

/** The description of a tab (`Tab.desc`): what outlives the window and is written to sessions.json. */
const descFields = {
  sid: Schema.String,
  project: Schema.Unknown,
  title: Schema.Unknown,
  color: Schema.Unknown,
  icon: Schema.Unknown,
  cwd: Schema.String,
  file: Schema.String,
  args: Schema.Array(Schema.String),
  /** Usually an object; a create with text stores the text. */
  meta: Schema.Unknown,
  createdAt: Schema.String,
  autoTitle: Schema.String,
  titleManual: Schema.Boolean,
};

/**
 * sessions.json (plan 03 S8): what the daemon WRITES — the descriptions of the live tabs. The daemon never reads the
 * file back, and nothing else of the program does: this is the edge of a written document. The check is exact, as
 * for a frame: a field that is not described fails it — what a tab keeps in memory only (the recipe of waking with
 * its env, the hook, the prompt) must not get into the file.
 * `file` and the items of `args` are texts: a `create` with another type is refused by the start of the process
 * and no tab is made (recorded from legacy: test/golden/transcripts/crooked.json, «create: file is a number»,
 * «create: an argument is a number»).
 */
export const SessionsFile = Schema.Struct({
  v: Schema.Literal(1),
  savedAt: Schema.String,
  sessions: Schema.Array(Schema.Struct(descFields)),
});

const decodeSessionsFile = Schema.decodeUnknownOption(SessionsFile, { onExcessProperty: 'error' });
/** The document is as the Schema says: for a reader of the file (the main process, Migration 04) and for the tests. */
export const isSessionsFile = (doc: unknown): boolean => decodeSessionsFile(doc)._tag === 'Some';

const encodeSessionsFile = Schema.encodeUnknownResult(SessionsFile, { onExcessProperty: 'error' });
/**
 * Build the document of sessions.json from the descriptions of the live tabs: the only place that does
 * (docs/answers-03-r24.md §3). `defect` is empty when the document went through the Schema. When it did not, the
 * document is still given, in the form legacy writes — the list of a user's tabs is never lost because of the
 * Schema — and `defect` says where the Schema stopped (the path of the field, never its value).
 */
export function sessionsFile(
  savedAt: string,
  sessions: readonly unknown[],
): { readonly doc: unknown; readonly defect: string } {
  const legacy = { v: 1, savedAt, sessions };
  const r = encodeSessionsFile(legacy);
  if (r._tag === 'Success') return { doc: r.success, defect: '' };
  return { doc: legacy, defect: String(r.failure).split(/\s+/).join(' ').slice(0, 300) };
}

/**
 * The description of a tab as the client sees it (Session.info). The client may send any value for title, color, icon and project —
 * the daemon does not convert them (a number stays a number).
 */
export const SessionInfo = Schema.Struct({
  ...descFields,
  /** 0 — the tab is asleep: there is no process. */
  pid: Schema.Finite,
  cols: Schema.Finite,
  rows: Schema.Finite,
  /** How many clients are subscribed to the output. */
  attached: Schema.Finite,
  hook: Schema.NullOr(Bag),
  state: TabState,
  stateAt: Schema.String,
  prompt: Schema.NullOr(Bag),
  reply: Schema.NullOr(Bag),
  unseen: Schema.Boolean,
  runs: Schema.String,
  runsKind: Schema.String,
  asleep: Schema.optional(Schema.Literal(true)),
  warmLast: Schema.optional(Bag),
});

/** Events: the daemon sends them to all ready clients (data — only to those subscribed to the tab). */
export const DaemonEvent = Schema.Union([
  Schema.Struct({ ev: Schema.Literal('created'), session: SessionInfo }),
  Schema.Struct({ ev: Schema.Literal('updated'), session: SessionInfo }),
  Schema.Struct({ ev: Schema.Literal('data'), sid: Schema.String, data: Schema.String }),
  Schema.Struct({
    ev: Schema.Literal('exit'),
    sid: Schema.String,
    code: Schema.Finite,
    state: Schema.Literals(['error', 'exited']),
  }),
  Schema.Struct({ ev: Schema.Literal('seen'), sid: Schema.String }),
  Schema.Struct({
    ev: Schema.Literal('state'),
    sid: Schema.String,
    state: TabState,
    /** Who changed it: hook, title, screen, osc9, input, menu, kind, runs, … */
    by: Schema.String,
    at: Schema.String,
    unseen: Schema.optional(Schema.Boolean),
    loud: Schema.optional(Schema.Literal(true)),
  }),
  Schema.Struct({
    ev: Schema.Literal('hook'),
    sid: Schema.String,
    hook: Bag,
    prompt: Schema.optional(Bag),
    reply: Schema.optional(Bag),
  }),
]);

/** A refusal: the text is for a person. */
export const ReplyFail = Schema.Struct({ ok: Schema.Literal(false), error: Schema.String });

const Ok = Schema.Struct({ ok: Schema.Literal(true) });
const OkSession = Schema.Struct({ ok: Schema.Literal(true), session: SessionInfo });

/** A successful reply to each command (without id: it is the one the client sent). */
export const ReplyOk = {
  hello: Schema.Struct({
    ok: Schema.Literal(true),
    v: Schema.Finite,
    pid: Schema.Finite,
    hooksSettings: Schema.String,
    codexHookArgs: Schema.Array(Schema.String),
  }),
  create: OkSession,
  update: OkSession,
  list: Schema.Struct({ ok: Schema.Literal(true), sessions: Schema.Array(SessionInfo) }),
  attach: Schema.Struct({
    ok: Schema.Literal(true),
    sid: Schema.String,
    snapshot: Schema.String,
    cols: Schema.Finite,
    rows: Schema.Finite,
  }),
  read: Schema.Struct({ ok: Schema.Literal(true), text: Schema.String }),
  runs: Schema.Struct({ ok: Schema.Literal(true), runs: Schema.String }),
  sleep: Schema.Struct({ ok: Schema.Literal(true), min: Schema.Finite, env: Schema.Boolean }),
  codexHook: Schema.Struct({ ok: Schema.Literal(true), args: Schema.Array(Schema.String), check: Bag }),
  write: Ok,
  detach: Ok,
  resize: Ok,
  seen: Ok,
  kill: Ok,
  shutdown: Ok,
} as const;

/** Any reply of the daemon. */
export const Reply = Schema.Union([
  ReplyFail,
  ReplyOk.hello,
  OkSession,
  ReplyOk.list,
  ReplyOk.attach,
  ReplyOk.read,
  ReplyOk.runs,
  ReplyOk.sleep,
  ReplyOk.codexHook,
  Ok,
]);

export type SessionInfo = typeof SessionInfo.Type;
export type DaemonEvent = typeof DaemonEvent.Type;
export type Reply = typeof Reply.Type;
