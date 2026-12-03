// Protocol schemas (plan 7.1): what the daemon SENDS — events and answers — described with Effect Schema. The
// description is checked in unit tests against frames recorded from the legacy daemon (the scenarios compare the next
// daemon with the same records); the running daemon does not validate with it (no cost per message). The check is
// exact: a field that is not described fails it. The event `data` is not in the records and is described by the code only.
// What the daemon RECEIVES is read softly by core/command.ts: the legacy daemon accepts numbers for texts, ignores
// unknown fields and treats a missing field as absent, and the app depends on that — a strict schema on input would
// change answers.
import { Schema } from 'effect';

/** Состояние агента вкладки: '' — нет. */
export const TabState = Schema.Literals(['', 'working', 'done', 'waiting', 'error', 'exited']);

const Bag = Schema.Record(Schema.String, Schema.Unknown);

/**
 * Описание вкладки, как его видит клиент (Session.info). title, color, icon, project клиент может прислать любыми —
 * демон их не приводит (число остаётся числом).
 */
export const SessionInfo = Schema.Struct({
  sid: Schema.String,
  project: Schema.Unknown,
  title: Schema.Unknown,
  color: Schema.Unknown,
  icon: Schema.Unknown,
  cwd: Schema.String,
  file: Schema.String,
  args: Schema.Array(Schema.String),
  /** Обычно объект; create с текстом хранит текст. */
  meta: Schema.Unknown,
  createdAt: Schema.String,
  autoTitle: Schema.String,
  titleManual: Schema.Boolean,
  /** 0 — вкладка спит: процесса нет. */
  pid: Schema.Number,
  cols: Schema.Number,
  rows: Schema.Number,
  /** Сколько клиентов подписано на вывод. */
  attached: Schema.Number,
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
    hook: Bag,
    prompt: Schema.optional(Bag),
    reply: Schema.optional(Bag),
  }),
]);

/** Отказ: текст для человека. */
export const ReplyFail = Schema.Struct({ ok: Schema.Literal(false), error: Schema.String });

const Ok = Schema.Struct({ ok: Schema.Literal(true) });
const OkSession = Schema.Struct({ ok: Schema.Literal(true), session: SessionInfo });

/** Удачный ответ на каждую команду (без id: он тот, что прислал клиент). */
export const ReplyOk = {
  hello: Schema.Struct({
    ok: Schema.Literal(true),
    v: Schema.Number,
    pid: Schema.Number,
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
    cols: Schema.Number,
    rows: Schema.Number,
  }),
  read: Schema.Struct({ ok: Schema.Literal(true), text: Schema.String }),
  runs: Schema.Struct({ ok: Schema.Literal(true), runs: Schema.String }),
  sleep: Schema.Struct({ ok: Schema.Literal(true), min: Schema.Number, env: Schema.Boolean }),
  codexHook: Schema.Struct({ ok: Schema.Literal(true), args: Schema.Array(Schema.String), check: Bag }),
  write: Ok,
  detach: Ok,
  resize: Ok,
  seen: Ok,
  kill: Ok,
  shutdown: Ok,
} as const;

/** Любой ответ демона. */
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
