// The group `terminals` (docs/main-design.md §1.1): 19 invoke, 3 send. Handlers: main/terminals.js, main/agents.js
// (agents:*). `term:write` and `term:resize` are the raw data plane (§1.5): they are here for the channel set, and
// contract/data-plane.ts has their plain types; S6's serveRaw() checks no schema on them.
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { ErrorAnswer, orError, Untrusted } from '../errors.ts';
import { invoke0, invoke1, send1 } from '../op.ts';
import { Num, Session } from '../shapes.ts';

const Sid = Schema.Struct({ sid: Schema.String });
const Ok = Schema.Struct({ ok: Schema.Boolean });
/**
 * The daemon's check of the Codex hook (t797), passed on as the daemon sent it (`r.check`, main/codex-hook.ts). Its
 * shape is the daemon's code, the same in both daemons: `CodexHookCheck` of daemon/next/infra/HookFiles.ts (made there
 * and in daemon/next/core/line.ts, «у демона нет хука Codex») and of the legacy daemon
 * (test/fixtures/legacy-daemon/daemon/daemon.js, its typedef CodexHookCheck). The daemon's reply schema has it as an
 * open bag (daemon/next/core/protocol.ts ReplyOk.codexHook), so this is the one place it is written down. One soft
 * spot: a check read back from the daemon's saved file (HookFiles.ts, CODEX_HOOK_FILE) is checked only for its `args`;
 * that file is written by the same code. The baselines hold none (no Codex where they were recorded).
 */
const CodexHookCheck = Schema.Struct({
  // The -c flags the tabs get; [] when the hook is off.
  args: Schema.Array(Schema.String),
  state: Schema.Literals(['ok', 'fixed', 'off']),
  // Codex's version, '' when it did not answer.
  version: Schema.String,
  // Why it is off or was fixed ('' when ok).
  why: Schema.String,
  // When it was checked, Date.now().
  at: Num,
});
const tab = { access: 'project' } as const;

export const terminals = RpcGroup.make(
  invoke0('term:sleepState', orError(Schema.Struct({ refused: Schema.Boolean }))),
  // `open || {}` in the preload (main/preload.cjs:87).
  invoke1(
    'term:list',
    Schema.Struct({
      open: Schema.optionalKey(Schema.Boolean),
      cols: Schema.optionalKey(Num),
      rows: Schema.optionalKey(Num),
    }),
    orError(Schema.Struct({ sessions: Schema.Array(Session) })),
    tab,
  ),
  invoke1(
    'term:create',
    Schema.Struct({
      kind: Schema.String,
      cols: Num,
      rows: Num,
      // Passed on to the launch (main/terminals.js:2191): the handler cleans it.
      opts: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))),
    }),
    Schema.Union([Schema.Struct({ session: Session }), Untrusted, ErrorAnswer]),
    tab,
  ),
  invoke1('term:attach', Schema.Struct({ sid: Schema.String, cols: Num, rows: Num }), orError(Ok), tab),
  invoke1(
    'term:update',
    Schema.Struct({ sid: Schema.String, fields: Schema.Record(Schema.String, Schema.Unknown) }),
    orError(Schema.Struct({ ok: Schema.Boolean, fields: Schema.Record(Schema.String, Schema.Unknown) })),
    tab,
  ),
  invoke1('term:unhide', Sid, orError(Ok), tab),
  invoke1('term:hide', Sid, orError(Ok), tab),
  invoke1('term:warm', Schema.Struct({ sid: Schema.String, on: Schema.Boolean }), orError(Ok), tab),
  invoke1(
    'term:ctxWin',
    Schema.Struct({ sid: Schema.String, value: Schema.Union([Schema.String, Num]) }),
    // The window now set ('' — as for all) and the one the running tab started with ('' when unknown).
    orError(Schema.Struct({ ok: Schema.Boolean, ctxWin: Schema.String, ctxRun: Schema.String })),
    tab,
  ),
  // autoCompactWindow of Claude's settings.json as written, a number or a string; '' when absent
  // (main/terminals/conversations.ts claudeCtxDefault).
  invoke0('term:ctxDefault', orError(Schema.Struct({ value: Schema.Union([Schema.String, Num]) }))),
  invoke1('term:restart', Schema.Struct({ sid: Schema.String, cols: Num, rows: Num }), orError(Ok), tab),
  invoke1(
    'term:reorder',
    Schema.Struct({ sids: Schema.Array(Schema.String) }),
    orError(Schema.Struct({ ok: Schema.Boolean, changed: Schema.Boolean })),
    tab,
  ),
  invoke1('term:close', Sid, orError(Ok), tab),
  // `false` on refusal (main/terminals.js:2531), not `{ error }`; `true` when the text went in.
  invoke1(
    'term:paste',
    Schema.Struct({ sid: Schema.String, text: Schema.String, mode: Schema.optional(Schema.String) }),
    Schema.Boolean,
    { access: 'subscribed', refusal: false },
  ),
  // `{ missing: true }` when there is no picture (main/terminals.js:2539); the picture itself otherwise.
  invoke1(
    'term:image',
    Schema.Struct({ sid: Schema.String, n: Num }),
    // claude-images.imageOf: the picture as a data: address.
    Schema.Union([Schema.Struct({ missing: Schema.Boolean }), Schema.Struct({ url: Schema.String }), ErrorAnswer]),
    tab,
  ),
  // null until the daemon's hook check has run (main/terminals.js:2459).
  invoke0('codexHook:status', Schema.Union([Schema.Null, CodexHookCheck, ErrorAnswer])),
  // The check again from Settings: the new check; null when the daemon sent none and none was made before (the line
  // «хук Codex проверен снова из «Настроек»: итога нет», main/terminals.js); `{ error }` when it cannot be checked.
  invoke0('codexHook:recheck', Schema.Union([Schema.Null, CodexHookCheck, ErrorAnswer])),
  invoke0(
    'agents:list',
    orError(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          file: Schema.String,
          builtin: Schema.Boolean,
          enabled: Schema.Boolean,
          found: Schema.Boolean,
          pics: Schema.Boolean,
        }),
      ),
    ),
  ),
  // Named agents of the user (main/agents.js:792): none in the baselines.
  invoke0('agents:named', orError(Schema.Array(Schema.Unknown))),
  send1('term:seen', Sid, tab),
  send1('term:write', Schema.Struct({ sid: Schema.String, data: Schema.String }), { access: 'subscribed' }),
  send1('term:resize', Schema.Struct({ sid: Schema.String, cols: Num, rows: Num }), { access: 'subscribed' }),
);
