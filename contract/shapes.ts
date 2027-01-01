// Shapes shared by several groups. Built from the answers of 1.1.1 in test/transcripts/main/*.jsonl and from the
// handlers named next to each.
import { Schema } from 'effect';

export const Num = Schema.Finite;
/** A text of a language dictionary: one form, or its three plural forms (main/i18n.js:137). */
const Text = Schema.Union([Schema.String, Schema.Array(Schema.String)]);
const Colors = Schema.Record(Schema.String, Schema.String);
/** The look of the window (main/settings.js look); settings:first and pluginWin:look answer it or null (the built-in look). */
export const Look = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  ui: Schema.String,
  // No page reads it.
  list: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  terminal: Colors,
  vars: Colors,
  window: Colors,
});
/**
 * The dictionary of the UI language and its code. pluginWin:dict gives null for Russian: the
 * plugins' own windows carry their own Russian texts (main/i18n.ts). settings:first gives plugins/translate/ru.json there
 * (Migration 05 S5, D-037). English is the source language since Migration 04 S3.
 */
export const LangDict = Schema.NullOr(Schema.Struct({ lang: Schema.String, dict: Schema.Record(Schema.String, Text) }));
/** A map whose values the baselines do not show (always empty there): typed in S6 proper from its handler. */
export const OpenMap = Schema.Record(Schema.String, Schema.Unknown);

/** How many of something, by a project's id or by a name. */
export const Counts = Schema.Record(Schema.String, Num);

/**
 * A project as main/projects.ts keeps it. `openedAt` once the project was opened; `group` null outside a group. `image`
 * (its own picture, a data URL), `pinned` and `bypass` (new Claude tabs without permission questions) only when set:
 * setLook deletes the key, it never writes undefined or false.
 */
export const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  group: Schema.NullOr(Schema.String),
  openedAt: Schema.optionalKey(Schema.String),
  image: Schema.optionalKey(Schema.String),
  pinned: Schema.optionalKey(Schema.Boolean),
  bypass: Schema.optionalKey(Schema.Boolean),
});

export const Group = Schema.Struct({ id: Schema.String, name: Schema.String });

/**
 * Whether a folder is trusted (main/folder-trust.ts Trust), for a window. `ask`: the number of the question to the person
 * (main/trust-ask.ts), there when an answer can change the state and the window may show it. `project` and `top` are for the
 * eyes of the person (main/shown-path.ts): what is not seen in a name is there by its code. `left`: the trust is taken back,
 * and the tabs in the folder could not be stopped. `auto`: an automation may work in the folder until the person says "no".
 */
export const TrustView = Schema.Struct({
  st: Schema.Literals(['yes', 'no', 'ask', 'broken']),
  project: Schema.String,
  top: Schema.String,
  why: Schema.optionalKey(Schema.Literals(['damaged', 'offline', 'list', 'path'])),
  ask: Schema.optionalKey(Schema.String),
  left: Schema.optionalKey(Schema.Literal(true)),
  auto: Schema.optionalKey(Schema.Literal(true)),
});

/**
 * A tab of a window (term:list, term:create), as main/terminals/tab-view.ts makes it. Main names every field, so one that
 * has no value is there as `undefined`; the baselines are JSON and lose it. `pid` is undefined without a live terminal.
 * `connecting`, `failed` and `notice` (why there is no terminal) only then.
 */
export const Session = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  ownTitle: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  state: Schema.String,
  alive: Schema.Boolean,
  pics: Schema.Boolean,
  pid: Schema.optional(Num),
  // A tab of an old file may have none.
  createdAt: Schema.optional(Schema.String),
  stateAt: Schema.optional(Schema.String),
  hidden: Schema.optional(Schema.Boolean),
  claudeSessionId: Schema.optional(Schema.String),
  codexSessionId: Schema.optional(Schema.String),
  resumeId: Schema.optional(Schema.String),
  bypass: Schema.optional(Schema.Boolean),
  warm: Schema.optional(Schema.Boolean),
  ctxWin: Schema.optional(Schema.String),
  ctxRun: Schema.optional(Schema.String),
  card: Schema.optional(Schema.Boolean),
  warmLast: Schema.optional(Schema.Struct({ how: Schema.String, why: Schema.String, at: Num })),
  hook: Schema.optional(Schema.Struct({ event: Schema.String, tool: Schema.String, what: Schema.String })),
  reply: Schema.optional(Schema.Struct({ ask: Schema.String })),
  /** The turn ended and the tab was not opened since; its question is with the main session. Only when it is so. */
  unseen: Schema.optional(Schema.Boolean),
  hushed: Schema.optional(Schema.Boolean),
  /** The name of a system agent; the colour or the icon are not those of the kind. Only when it is so. */
  agentName: Schema.optional(Schema.String),
  ownLook: Schema.optional(Schema.Boolean),
  /** The agent started by hand in a plain terminal. */
  runs: Schema.optionalKey(Schema.String),
  connecting: Schema.optionalKey(Schema.Boolean),
  failed: Schema.optionalKey(Schema.Boolean),
  notice: Schema.optionalKey(Schema.String),
  /** The reason in short, for the row of the tab and its header; absent: `notice` is the reason there too. */
  why: Schema.optionalKey(Schema.String),
});

/** The settings object (main/settings.js get): the keys the baselines show; the rest of the file passes as it is. */
export const Settings = Schema.Struct({
  agents: OpenMap,
  appearance: Schema.String,
  copySelect: Schema.Boolean,
  inboxDir: Schema.String,
  lang: Schema.String,
  layoutPresets: Schema.Array(Schema.Unknown),
  mdShift: Num,
  notify: Schema.Boolean,
  pluginMain: OpenMap,
  pluginSettings: OpenMap,
  plugins: Schema.Record(Schema.String, Schema.Boolean),
  projectsBase: Schema.String,
  sleepMin: Num,
  sound: Schema.Boolean,
  termFont: Num,
  theme: Schema.String,
  ui: Schema.String,
  uiZoom: Num,
});

/** The section «Projects» of the project window's left panel (renderer/next/src/project/rail.ts). */
export const Rail = Schema.Struct({
  show: Schema.String,
  height: Schema.String,
  px: Num,
  order: Schema.String,
  back: Schema.String,
});
/**
 * The four preferences of the shell's windows that main keeps (Migration 05, docs/renderer-design.md §3,
 * main/window-prefs.ts): the right panel's width (absent: the theme's default), the left panel hidden per project
 * path, the section «Projects», the collapsed groups of the tab list. `imported`: the one-time import from a new
 * page's localStorage is done.
 */
export const Prefs = Schema.Struct({
  imported: Schema.Boolean,
  rightWidth: Schema.optionalKey(Num),
  sideOff: Schema.Record(Schema.String, Schema.Boolean),
  rail: Schema.optionalKey(Rail),
  grpOff: Schema.Record(Schema.String, Schema.Boolean),
});

/** The API key state (main/api-key.js): never the key itself, only `masked`. */
export const ApiKeyState = Schema.Struct({
  has: Schema.Boolean,
  masked: Schema.String,
  mode: Schema.String,
  model: Schema.String,
  models: Schema.Array(Schema.String),
  budget: Num,
  budgetDef: Num,
  cmd: Schema.String,
  win: Schema.Boolean,
});
