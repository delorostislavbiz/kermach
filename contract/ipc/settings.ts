// The group `settings` (docs/main-design.md §1.1): 9 invoke, 5 sync. Handlers: main/settings.js, main/api-key.js
// (apikey:*), main/tab-look.js (tabIcons:*). The sync reads answer `null` or `[]` on refusal (§1.2).
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { orError } from '../errors.ts';
import { invoke0, invokeN, opt, sync0 } from '../op.ts';
import { ApiKeyState, Num, Settings } from '../shapes.ts';

/** The Telegram state that settings:set answers to a `telegramOp` (main/settings.js): the token only `masked`. */
const TelegramState = Schema.Struct({
  has: Schema.Boolean,
  masked: Schema.String,
  chat: Schema.String,
  owner: Schema.String,
  code: Schema.String,
  codeChanged: Schema.Boolean,
  checked: Num,
  dupDef: Num,
  dupMin: Num,
  win: Schema.Boolean,
});
const Colors = Schema.Record(Schema.String, Schema.String);
/** The look of the window (main/settings.js look): null when the window keeps the built-in look. */
const Look = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  ui: Schema.String,
  list: Schema.Array(Schema.Unknown),
  terminal: Colors,
  vars: Colors,
  window: Colors,
});
const IconList = Schema.Array(Schema.Unknown);
const Text = Schema.Union([Schema.String, Schema.Array(Schema.String)]);

export const settings = RpcGroup.make(
  invoke0('settings:get', orError(Settings)),
  // A patch; the handler cleans it (main/settings.js:588). A `telegramOp` answers the Telegram state instead.
  invokeN(
    'settings:set',
    [Schema.Record(Schema.String, Schema.Unknown)],
    orError(Schema.Union([Settings, TelegramState])),
  ),
  invokeN('settings:pickDir', [Schema.String], orError(Schema.String)),
  invokeN('settings:dir', [Schema.String, opt(Schema.String)], orError(Settings)),
  invoke0('apikey:get', orError(ApiKeyState)),
  // The key is in the payload: the report-mode line of S6 names the path, never the value (§1.3).
  invokeN('apikey:save', [Schema.Record(Schema.String, Schema.Unknown)], orError(ApiKeyState)),
  invoke0('apikey:check', orError(Schema.Struct({ ok: Schema.Boolean, error: Schema.optionalKey(Schema.String) }))),
  invokeN('tabIcons:add', [Schema.String, opt(Schema.String)], orError(Schema.Struct({ list: IconList }))),
  invokeN('tabIcons:remove', [Schema.String], orError(Schema.Struct({ list: IconList }))),
  sync0('settings:look', Schema.NullOr(Look), { refusal: null }),
  // The dictionary of the UI language and its code; null for Russian, the source language. A value is a text, or its
  // three plural forms (main/i18n.js:137).
  sync0(
    'settings:dict',
    Schema.NullOr(Schema.Struct({ lang: Schema.String, dict: Schema.Record(Schema.String, Text) })),
    {
      refusal: null,
    },
  ),
  sync0(
    'settings:schemes',
    Schema.Array(Schema.Struct({ id: Schema.String, kind: Schema.String, name: Schema.String })),
    { refusal: [], note: 'not before the first paint: async in 05 (§1.6)' },
  ),
  sync0('settings:version', Schema.NullOr(Schema.String), {
    refusal: null,
    note: 'not before the first paint: async in 05 (§1.6)',
  }),
  sync0('tabIcons:list', IconList, { refusal: [] }),
);
