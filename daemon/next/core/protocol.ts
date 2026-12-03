// Protocol schemas (plan 7.1): what the daemon SENDS — events and answers — described with Effect Schema. The
// description is checked in tests against frames recorded from the legacy daemon and frames of a live next daemon;
// the running daemon does not validate with it (no cost per message). What the daemon RECEIVES is read softly by
// core/command.ts: the legacy daemon accepts numbers for texts, ignores unknown fields and treats a missing field as
// absent, and the app depends on that — a strict schema on input would change answers.
import { Schema } from 'effect';

/** Состояние агента вкладки: '' — нет. */
export const TabState = Schema.Literals(['', 'working', 'done', 'waiting', 'error', 'exited']);

/**
 * Описание вкладки, как его видит клиент (Session.info). Сверх этих полей идут поля описания, которые дал клиент при
 * create (демон хранит их как есть). title, color, icon, project клиент может прислать любыми — демон не приводит.
 */
export const SessionInfo = Schema.Struct({
  sid: Schema.String,
  title: Schema.Unknown,
  cwd: Schema.String,
  file: Schema.String,
  createdAt: Schema.String,
  autoTitle: Schema.String,
  titleManual: Schema.Boolean,
  /** 0 — вкладка спит: процесса нет. */
  pid: Schema.Number,
  cols: Schema.Number,
  rows: Schema.Number,
  /** Сколько клиентов подписано на вывод. */
  attached: Schema.Number,
  hook: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  state: TabState,
  stateAt: Schema.String,
  prompt: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  reply: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  unseen: Schema.Boolean,
  runs: Schema.String,
  runsKind: Schema.String,
  asleep: Schema.optional(Schema.Literal(true)),
  warmLast: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

/** События: демон шлёт их всем готовым клиентам (data — только подписанным на вкладку). */
export const DaemonEvent = Schema.Union([
  Schema.Struct({ ev: Schema.Literal('created'), session: SessionInfo }),
  Schema.Struct({ ev: Schema.Literal('updated'), session: SessionInfo }),
  Schema.Struct({ ev: Schema.Literal('data'), sid: Schema.String, data: Schema.String }),
  Schema.Struct({
    ev: Schema.Literal('exit'),
    sid: Schema.String,
    code: Schema.Number,
    state: Schema.Literals(['error', 'exited']),
  }),
  Schema.Struct({ ev: Schema.Literal('seen'), sid: Schema.String }),
  Schema.Struct({
    ev: Schema.Literal('state'),
    sid: Schema.String,
    state: TabState,
    /** Кто сменил: hook, title, screen, osc9, input, menu, kind, runs, … */
    by: Schema.String,
    at: Schema.String,
    unseen: Schema.optional(Schema.Boolean),
    loud: Schema.optional(Schema.Literal(true)),
  }),
  Schema.Struct({
    ev: Schema.Literal('hook'),
    sid: Schema.String,
    hook: Schema.Record(Schema.String, Schema.Unknown),
    prompt: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
    reply: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  }),
]);

/** Ответ на команду: id — тот, что прислал клиент. Отказ — ok: false и текст для человека. */
export const Reply = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(false), error: Schema.String }),
  // hello
  Schema.Struct({
    ok: Schema.Literal(true),
    v: Schema.Number,
    pid: Schema.Number,
    hooksSettings: Schema.String,
    codexHookArgs: Schema.Array(Schema.String),
  }),
  // create, update
  Schema.Struct({ ok: Schema.Literal(true), session: SessionInfo }),
  // list
  Schema.Struct({ ok: Schema.Literal(true), sessions: Schema.Array(SessionInfo) }),
  // attach
  Schema.Struct({
    ok: Schema.Literal(true),
    sid: Schema.String,
    snapshot: Schema.String,
    cols: Schema.Number,
    rows: Schema.Number,
  }),
  // read
  Schema.Struct({ ok: Schema.Literal(true), text: Schema.String }),
  // runs
  Schema.Struct({ ok: Schema.Literal(true), runs: Schema.String }),
  // sleep
  Schema.Struct({ ok: Schema.Literal(true), min: Schema.Number, env: Schema.Boolean }),
  // codexHook
  Schema.Struct({
    ok: Schema.Literal(true),
    args: Schema.Array(Schema.String),
    check: Schema.Record(Schema.String, Schema.Unknown),
  }),
  // write, detach, resize, seen, kill, shutdown
  Schema.Struct({ ok: Schema.Literal(true) }),
]);

export type SessionInfo = typeof SessionInfo.Type;
export type DaemonEvent = typeof DaemonEvent.Type;
export type Reply = typeof Reply.Type;
