// The group `settings` (docs/main-design.md §1.1): 13 invoke, 5 sync. Handlers: main/settings.js, main/api-key.js
// (apikey:*), main/tab-look.js (tabIcons:*), main/window-prefs.ts (prefs:*, Migration 05). The sync reads answer
// `null` or `[]` on refusal (§1.2).
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { orError } from '../errors.ts';
import { invoke0, invokeN, opt, sync0 } from '../op.ts';
import { ApiKeyState, LangDict, Look, Num, Pages, Prefs, Rail, Settings } from '../shapes.ts';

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
const IconList = Schema.Array(Schema.Unknown);
const Schemes = Schema.Array(Schema.Struct({ id: Schema.String, kind: Schema.String, name: Schema.String }));
/** The answers of the sync reads (#138, #147), one schema each: the first read's parts are the same schemas. */
const LookAnswer = Schema.NullOr(Look);
const VersionAnswer = Schema.NullOr(Schema.String);

/** The parts of the first read (Migration 05, docs/renderer-design.md §2.1). */
export const FirstPart = Schema.Literals(['look', 'dict', 'schemes', 'version', 'tabIcons', 'prefs', 'pages']);
/**
 * The first read of a new page: what the legacy page reads by its sync channels before its first paint, and the
 * preferences and the pages, in one call. Each part is there when it was asked for (all of them without `parts`), and
 * each part is the schema of the answer it stands for: settings:look, settings:dict, settings:schemes,
 * settings:version, tabIcons:list, prefs:get.
 */
export const FirstRead = Schema.Struct({
  look: Schema.optionalKey(LookAnswer),
  dict: Schema.optionalKey(LangDict),
  schemes: Schema.optionalKey(Schemes),
  version: Schema.optionalKey(VersionAnswer),
  tabIcons: Schema.optionalKey(IconList),
  prefs: Schema.optionalKey(Prefs),
  pages: Schema.optionalKey(Pages),
});
/** A change of the preferences: `rightWidth` null is the default; `sideOff` merges (false removes a path). */
export const PrefsPatch = Schema.Struct({
  rightWidth: Schema.optionalKey(Schema.NullOr(Num)),
  sideOff: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  rail: Schema.optionalKey(Rail),
  grpOff: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
});
/** The four values a new page read from its localStorage, as found there (renderer/next/src/adapter/prefs-import.ts). */
export const PrefsFound = Schema.Struct({
  rightWidth: Schema.optionalKey(Schema.String),
  sideOff: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  rail: Schema.optionalKey(Schema.String),
  railOff: Schema.optionalKey(Schema.String),
  grpOff: Schema.optionalKey(Schema.String),
});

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
  invokeN(
    'tabIcons:add',
    [Schema.String, opt(Schema.String)],
    orError(Schema.Struct({ id: Schema.String, list: IconList })),
  ),
  invokeN('tabIcons:remove', [Schema.String], orError(Schema.Struct({ list: IconList }))),
  // Migration 05 (docs/renderer-design.md §2, §3): the first read of a new page, and the four preferences. The legacy
  // pages never call them, and a call from one is refused (access `next`, D-036).
  invokeN(
    'settings:first',
    [opt(Schema.Struct({ parts: Schema.optionalKey(Schema.Array(FirstPart)) }))],
    orError(FirstRead),
    { access: 'next' },
  ),
  invoke0('prefs:get', orError(Prefs), { access: 'next' }),
  invokeN('prefs:set', [PrefsPatch], orError(Prefs), { access: 'next' }),
  invokeN('prefs:import', [PrefsFound], orError(Schema.Struct({ imported: Schema.Boolean, prefs: Prefs })), {
    access: 'next',
  }),
  sync0('settings:look', LookAnswer, { refusal: null }),
  // The dictionary of the UI language and its code; null for Russian until S10 (main/i18n.ts:9); English is the source
  // language since S3. A value is a text, or its
  // three plural forms (main/i18n.js:137).
  sync0('settings:dict', LangDict, {
    refusal: null,
  }),
  sync0('settings:schemes', Schemes, {
    refusal: [],
    note: 'not before the first paint: async in 05 (§1.6)',
  }),
  sync0('settings:version', VersionAnswer, {
    refusal: null,
    note: 'not before the first paint: async in 05 (§1.6)',
  }),
  sync0('tabIcons:list', IconList, { refusal: [] }),
);
