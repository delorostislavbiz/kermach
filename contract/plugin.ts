// Plugin interface v1 (docs/main-design.md §8.6), published and frozen: what a plugin may rely on. The guide for plugin
// authors is docs/plugins-api.md. Types only, plus the key lists that test/unit/plugin-contract.test.mts holds against
// the code: main/plugins.ts (plugin.json), main/plugin-bridge.ts (the main part and its ctx), renderer/plugin-worker.js
// (a user plugin's host and its messages), renderer/next/src/plugins/host.ts (the host of a built-in plugin).
//
// v1 is the interface of Kermach 1.1.1, unchanged. A change that breaks a v1 plugin is v2: a new `apiVersion`, a new file
// of types, and v1 plugins keep loading as long as the app can serve them. Adding an optional field is not a change of v1.
//
// The interface `BuiltInHost` at the end is for the program's own plugins only and is NOT part of v1: it changes with the
// program, without a new apiVersion.
import type { RpcGroup } from 'effect/rpc';
import type { events } from './events.ts';
import type { plugins } from './ipc/plugins.ts';

/** The only plugin interface this app has. A plugin.json without `apiVersion` means this one. */
export const API_VERSION = 1 as const;

// ---------------------------------------------------------------------------------------------------------------------
// plugin.json (main/plugins.ts `full`)

/** A language of the plugin (main/i18n.ts `langs`): the dictionary file, or `{ file, name }` with the language's own name. */
export type PluginLang = string | { readonly file: string; readonly name?: string };

/**
 * `plugin.json` in the plugin's folder. The folder name is the plugin's id: Latin letters, digits, `_ . -`, up to 64.
 * A user plugin with the folder name of a bundled one is skipped.
 */
export interface PluginJson {
  /** Shown in Settings. Required, not empty. */
  readonly name: string;
  /** The window code, inside the folder; default `window.js`. The file must exist. */
  readonly window?: string;
  /** The main part, inside the folder: a module `(ctx) => ({ handle, stop })`. A user plugin's main part runs only with its checkbox. */
  readonly main?: string;
  /** Bundled plugins only: `false` means off until turned on. A user plugin is always off until the person turns it on. */
  readonly enabled?: boolean;
  /** Dictionaries of the program's interface: a language code to its file. */
  readonly lang?: Readonly<Record<string, PluginLang>>;
  /** The plugin interface the plugin is written for. Missing means 1. Any other value: the plugin is skipped with a journal line. */
  readonly apiVersion?: typeof API_VERSION;
}

// ---------------------------------------------------------------------------------------------------------------------
// The main part (main/plugin-bridge.ts `instOf`)

/** The project a main-part instance belongs to; constant for the instance. Empty strings for the instance outside a project window. */
export interface PluginProject {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}

/**
 * A live tab of the project, as main describes it to plugins (main/terminals/tab-view.ts `pick`). Other fields can appear; they are
 * the program's own and are not part of v1.
 */
export interface PluginTab {
  readonly sid: string;
  readonly kind: string;
  readonly title: string;
  /** The title given at opening, without the agent's own title: a plugin recognises its tab by it. */
  readonly ownTitle: string;
  readonly color: string;
  readonly icon: string;
  readonly pid: number;
  readonly createdAt: string;
  readonly alive: boolean;
  /** A state code (`working`, `waiting`, `done`, …) or `''`. */
  readonly state: string;
  readonly stateAt?: string;
  readonly claudeSessionId?: string;
  readonly codexSessionId?: string;
  readonly hidden?: boolean;
}

/** A change of a tab's state (`ctx.onState`). `by: 'first-list'` with `sid: ''` means the window did not ask for its tabs in time. */
export interface TabStateChange {
  readonly sid: string;
  readonly state: string;
  readonly by: string;
  readonly at: number;
}

/** What `ctx.openTab` takes. main checks every field (main/terminals/launch-spec.ts `checkExtra`) and answers `{ error }` on a bad one. */
export interface OpenTabOptions {
  /** `claude`, `codex`, `shell`, or `agent:<id>` of a found agent. */
  readonly kind: string;
  /** Up to 32 strings; never for `shell`. */
  readonly args?: ReadonlyArray<string>;
  /** A folder inside the project. */
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly title?: string;
  /** The first message, given at launch. */
  readonly prompt?: string;
  /** `false`: the window does not switch to the new tab. */
  readonly focus?: boolean;
  /** A named Claude agent (kind `claude`). */
  readonly agent?: string;
  /** A Claude or Codex conversation to continue; it must exist on disk. */
  readonly resume?: string;
  /** Claude MCP server names. */
  readonly mcp?: ReadonlyArray<string>;
  /** A tab that works and is not drawn until `showTab`. */
  readonly hidden?: boolean;
  /** A file in the project folder where the tab's screen is written on exit. */
  readonly logPath?: string;
}

export type Failure = { readonly error: string };

/**
 * `ctx`, given once to the factory of the main part. Calls on a stopped instance answer `{ error }` or do nothing.
 * The keys are held by test/unit/plugin-contract.test.mts against a real instance.
 */
export interface MainCtx {
  /** The plugin id (its folder name). */
  readonly id: string;
  readonly project: PluginProject;
  /** `<data>\plugins-data\<id>`, created before the factory runs. */
  readonly dataDir: string;
  /** A line in main.log, prefixed «плагин <id>:». */
  readonly log: (text: string) => void;
  /**
   * The plugin's own settings bag. `set` replaces the whole bag (`set({ ...get(), field })` to add a field; `null` deletes
   * it) and answers the bag as written. A bag over the size limit is refused: the answer is the previous bag with a
   * non-enumerable `refused`, the reason.
   */
  readonly settings: {
    readonly get: () => Record<string, unknown>;
    readonly set: (bag: Record<string, unknown> | null) => Record<string, unknown> & { readonly refused?: string };
  };
  /** An event to the project window: `host.on(event, cb)` there. `false` when there is no window or the instance stopped. */
  readonly send: (event: string, payload?: unknown) => boolean;
  /** The text (or ANSI) of a project tab. */
  readonly readTab: (sid: string, format?: 'text' | 'ansi') => Promise<{ readonly text: string } | Failure>;
  /** Bytes into a project tab, Enter is `'\r'`; up to 65536 characters. The journal gets the length, not the text. */
  readonly writeTab: (sid: string, data: string) => Promise<{ readonly ok: true } | Failure>;
  /** The agents that can be opened in a tab. */
  readonly agents: () => Promise<
    ReadonlyArray<{ readonly id: string; readonly title: string; readonly prompt: boolean }>
  >;
  /** The project's live tabs; `waiting` are tabs of the layout whose terminal is still starting. */
  readonly terminals: () => Promise<
    { readonly tabs: ReadonlyArray<PluginTab>; readonly waiting: ReadonlyArray<string> } | Failure
  >;
  /** A tab state change of the project; the answer unsubscribes. Unsubscribed by itself when the instance stops. */
  readonly onState: (cb: (change: TabStateChange) => void) => () => void;
  /** Open a tab in the project window. */
  readonly openTab: (options: OpenTabOptions) => Promise<{ readonly session: PluginTab } | Failure>;
  /** Show a hidden tab; `focus: false` keeps the selected tab. */
  readonly showTab: (sid: string, options?: { readonly focus?: boolean }) => Promise<{ readonly ok: true } | Failure>;
  /** Hide a shown tab; the terminal keeps working. */
  readonly hideTab: (sid: string) => Promise<{ readonly ok: true } | Failure>;
  /** A Windows notification about a tab of the project, `text` in place of the tab name; a click opens the tab. */
  readonly notify: (n: { readonly sid: string; readonly state: 'waiting' | 'done'; readonly text: string }) => void;
}

/** What the factory returns. A thrown error or a rejected promise of `handle` reaches the window as `{ error }`. */
export interface MainApi {
  /** One command of the window's `host.call(cmd, ...args)`. */
  handle(cmd: string, ...args: ReadonlyArray<unknown>): unknown;
  /**
   * Stop timers and watchers: the project window closed, the plugin was turned off, or the main-part checkbox was
   * cleared. Without `stop` the instance lives until the program exits and is not replaced by new code.
   */
  stop?(why?: string): void;
}

/** The main part's module: `module.exports = (ctx) => ({ handle, stop })`, or the same function as `default`. */
export type MainPart = (ctx: MainCtx) => MainApi;

// ---------------------------------------------------------------------------------------------------------------------
// A user plugin's window part: a Web Worker (renderer/plugin-worker.js)

/** The project as the window gives it to a plugin's window part. */
export interface WindowProject {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly color: string;
  readonly icon: string;
}

/** A terminal of the window (`host.terminals()`). */
export interface WindowTab {
  readonly sid: string;
  readonly kind: string;
  readonly title: string;
  readonly color: string;
  readonly icon: string;
  readonly alive: boolean;
  /** A state code or `''`. */
  readonly state: string;
  readonly claudeSessionId?: string | undefined;
  readonly codexSessionId?: string | undefined;
}

/** The places of the window a user plugin may put a line in. */
export type ShowPlace = 'bottom' | 'side' | 'right';

/**
 * The host a user plugin's setup gets, in its Web Worker: no `window.kermach`, no DOM, no network, no `importScripts`.
 * The keys are held by test/unit/plugin-contract.test.mts against the Worker.
 */
export interface UserHost {
  readonly project: WindowProject;
  /** A line in main.log, «[окно] плагин <id>: …». */
  readonly log: (text: unknown) => void;
  /** A copy of the window's terminals. */
  readonly terminals: () => ReadonlyArray<WindowTab>;
  /** Called when the terminal list changed. There is no unsubscribe: the subscriptions end when the plugin is turned off. */
  readonly onTerminals: (cb: () => void) => void;
  /** A command of the plugin's own main part; the answer of `handle`, or `{ error }` (off, no main part, its checkbox not set). */
  readonly call: (cmd: string, ...args: ReadonlyArray<unknown>) => Promise<unknown>;
  /** An event of the main part's `ctx.send`; the answer unsubscribes. */
  readonly on: (event: string, cb: (payload: unknown) => void) => () => void;
  /**
   * A text line in a window place; empty text removes it. With `onClick` the line is a button. Text only, up to 500
   * characters; at most 20 lines per plugin.
   */
  readonly show: (place: ShowPlace, key: string, text: string, onClick?: () => void) => void;
}

/** The plugin's setup; it may return its stop function. Called again each time the plugin is turned on. */
export type UserSetup = (host: UserHost) => void | (() => void);

/** In the Worker the plugin code calls `kermachPlugin(setup)` once. */
export type KermachPlugin = (setup: UserSetup) => void;

/**
 * `terminalusPlugin(setup)`, the name of `kermachPlugin` from before t1307: the same function in the Worker.
 * @deprecated Use `kermachPlugin`. Part of v1: it works as long as v1 does and may go only with `apiVersion` 2
 * (docs/answers-04-s10.md §2, item 7).
 */
export type TerminalusPlugin = KermachPlugin;

/** The window to the plugin's Worker (`worker.postMessage`). */
export type WindowToWorker =
  | { readonly t: 'load'; readonly url: string; readonly project: WindowProject }
  | { readonly t: 'start' }
  | { readonly t: 'stop' }
  | { readonly t: 'terms'; readonly list: ReadonlyArray<WindowTab> }
  | { readonly t: 'reply'; readonly n: number; readonly value: unknown }
  | { readonly t: 'event'; readonly event: string; readonly payload: unknown }
  | { readonly t: 'click'; readonly key: string };

/** The plugin's Worker to the window (`postMessage` inside the Worker). The window checks each one: it is foreign code. */
export type WorkerToWindow =
  | { readonly t: 'ready'; readonly setup: boolean }
  | { readonly t: 'started'; readonly ok: boolean }
  | { readonly t: 'failed' }
  | { readonly t: 'log'; readonly m: string }
  | { readonly t: 'call'; readonly n: number; readonly cmd: string; readonly args: ReadonlyArray<unknown> }
  | { readonly t: 'on'; readonly event: string }
  | {
      readonly t: 'show';
      readonly place: string;
      readonly key: string;
      readonly text: string;
      readonly button: boolean;
    };

/**
 * The names of v1 as published, from the plugin's side.
 * @deprecated Use `WindowToWorker`: these are the window's messages to the Worker (docs/answers-04-s10.md §2, item 11).
 */
export type WorkerToPlugin = WindowToWorker;
/**
 * @deprecated Use `WorkerToWindow`: these are the Worker's messages to the window (docs/answers-04-s10.md §2, item 11).
 */
export type PluginToWorker = WorkerToWindow;

// ---------------------------------------------------------------------------------------------------------------------
// The two channels under the hosts. A plugin never uses them directly: `host.call` and `host.on` do. Their schemas are
// the main-owned entries `plugin:call` (contract/ipc/plugins.ts) and `plugin:event` (contract/events.ts); the types
// below are the same shapes, checked against those schemas by the compiler.

/** `plugin:call`: the page's `plugin.call(id, cmd, ...args)` sends `(id, cmd, args)`; the answer is the plugin's `handle`, or `{ error }`. */
export type PluginCall = readonly [id: string, cmd: string, args: ReadonlyArray<unknown>];

/** `plugin:event`: a main part's `ctx.send(event, payload)`, delivered to the page's `plugin.on(id, event, cb)`. */
export interface PluginEvent {
  readonly id: string;
  readonly event: string;
  readonly payload: unknown;
}

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type PluginEventMatchesSchema = Assert<Same<PluginEvent, (typeof events)['plugin:event']['Type']>>;
export type PluginCallMatchesSchema = Assert<
  Same<PluginCall, Extract<RpcGroup.Rpcs<typeof plugins>, { readonly _tag: 'plugin:call' }>['payloadSchema']['Type']>
>;

// ---------------------------------------------------------------------------------------------------------------------
// The key lists the contract test compares with the code, and their completeness, checked by the compiler.

type Assert<T extends true> = T;
type Covers<T, K extends ReadonlyArray<PropertyKey>> = [Exclude<keyof T, K[number]>] extends [never] ? true : false;

export const PLUGIN_JSON_KEYS = [
  'name',
  'window',
  'main',
  'enabled',
  'lang',
  'apiVersion',
] as const satisfies ReadonlyArray<keyof PluginJson>;
export type PluginJsonKeysComplete = Assert<Covers<PluginJson, typeof PLUGIN_JSON_KEYS>>;

export const MAIN_CTX_KEYS = [
  'id',
  'project',
  'dataDir',
  'log',
  'settings',
  'send',
  'readTab',
  'writeTab',
  'agents',
  'terminals',
  'onState',
  'openTab',
  'showTab',
  'hideTab',
  'notify',
] as const satisfies ReadonlyArray<keyof MainCtx>;
export type MainCtxKeysComplete = Assert<Covers<MainCtx, typeof MAIN_CTX_KEYS>>;

export const USER_HOST_KEYS = [
  'project',
  'log',
  'terminals',
  'onTerminals',
  'call',
  'on',
  'show',
] as const satisfies ReadonlyArray<keyof UserHost>;
export type UserHostKeysComplete = Assert<Covers<UserHost, typeof USER_HOST_KEYS>>;

export const WINDOW_TO_WORKER = [
  'load',
  'start',
  'stop',
  'terms',
  'reply',
  'event',
  'click',
] as const satisfies ReadonlyArray<WindowToWorker['t']>;
export type WindowToWorkerComplete = Assert<
  [Exclude<WindowToWorker['t'], (typeof WINDOW_TO_WORKER)[number]>] extends [never] ? true : false
>;

export const WORKER_TO_WINDOW = [
  'ready',
  'started',
  'failed',
  'log',
  'call',
  'on',
  'show',
] as const satisfies ReadonlyArray<WorkerToWindow['t']>;
export type WorkerToWindowComplete = Assert<
  [Exclude<WorkerToWindow['t'], (typeof WORKER_TO_WINDOW)[number]>] extends [never] ? true : false
>;

/** @deprecated Use `WINDOW_TO_WORKER` (docs/answers-04-s10.md §2, item 11). */
export const WORKER_TO_PLUGIN = WINDOW_TO_WORKER;
/** @deprecated Use `WORKER_TO_WINDOW` (docs/answers-04-s10.md §2, item 11). */
export const PLUGIN_TO_WORKER = WORKER_TO_WINDOW;
/** @deprecated Use `WindowToWorkerComplete`. */
export type WorkerToPluginComplete = WindowToWorkerComplete;
/** @deprecated Use `WorkerToWindowComplete`. */
export type PluginToWorkerComplete = WorkerToWindowComplete;

// The old names stay the same types, so code written against them still compiles (item 11).
export type WorkerToPluginKept = Assert<Same<WorkerToPlugin, WindowToWorker>>;
export type PluginToWorkerKept = Assert<Same<PluginToWorker, WorkerToWindow>>;
export type TerminalusPluginKept = Assert<Same<TerminalusPlugin, KermachPlugin>>;

// ---------------------------------------------------------------------------------------------------------------------
// Built-in only, NOT part of v1: the host of the program's own plugins (renderer/next/src/plugins/host.ts `makeHost`,
// `makeCaps`, `kermachPluginCore`). It runs in the project page itself, so a user plugin never gets it.

/** The capabilities of docs/main-design.md §8.1, each a thin function over the page's bridge, with its answer. */
export interface Caps {
  readonly links: {
    readonly open: (target: string, from?: string) => Promise<Record<string, never> | Failure>;
    readonly has: (
      target: string,
    ) => Promise<{ readonly has: boolean; readonly dir?: boolean; readonly error?: string }>;
  };
  readonly settings: {
    /** The program's settings, the answer of `settings:get`. */
    readonly get: () => Promise<unknown>;
    readonly set: (patch: Readonly<Record<string, unknown>>) => Promise<unknown>;
    readonly onChanged: (cb: (settings: unknown) => void) => () => void;
  };
  readonly clipboard: { readonly write: (text: string) => void };
  readonly projects: {
    /** The answer of `projects:list`. */
    readonly list: () => Promise<unknown>;
    readonly open: (id: string) => void;
    readonly copy: (id: string) => Promise<unknown>;
    readonly removeCopy: (id: string, force: boolean) => Promise<unknown>;
    readonly update: (id: string, look: Readonly<Record<string, unknown>>) => Promise<{ readonly ok: true } | Failure>;
  };
  /** Close a tab with no question; it leaves the strip. */
  readonly tabs: { readonly closeSilently: (sid: string) => Promise<{ readonly ok: true } | Failure> };
  readonly agents: { readonly list: () => Promise<ReadonlyArray<unknown>> };
  /** Their answer is the real unsubscribe (S6); a plugin's activation drops them with its other subscriptions. */
  readonly project: { readonly info: () => Promise<unknown>; readonly onChanged: (cb: () => void) => () => void };
  readonly window: {
    readonly onBlur: (cb: () => void) => () => void;
    readonly onFocus: (cb: () => void) => () => void;
  };
}

/** An element of the page (an `HTMLElement`; the contract is built without the DOM library). */
export type PageElement = object;

/** The host of a built-in plugin's `kermachPlugin(setup)` in the project page. */
export interface BuiltInHost {
  readonly id: string;
  readonly project: WindowProject;
  /** The bottom line, the right panel, the bottom of the left panel (on the screen in no theme since D-090; its lines are in the menu "..." of the right panel): hidden until the plugin shows them. */
  readonly bottom: PageElement;
  readonly right: PageElement;
  readonly side: PageElement;
  readonly terminals: () => ReadonlyArray<WindowTab>;
  readonly onTerminals: (cb: () => void) => void;
  /**
   * The agent of the tab on the screen, also of one started by hand in a terminal; with a page or a plain terminal there, the
   * agent whose tab was open last. `kind` as tabs have it ('claude', 'codex', 'agent:grok'), '' when none was open yet.
   * `onTerminals` is called when it changes.
   */
  readonly openAgent: () => { readonly kind: string; readonly name: string };
  readonly log: (text: string) => void;
  readonly caps: Caps;
  /** Page tabs in the shared strip and items of the "+" menu (addTab, removeTab, setTab, show, isActive, addButton, removeButton). */
  readonly pages: Readonly<Record<string, (...args: ReadonlyArray<never>) => unknown>>;
  readonly call: (cmd: string, ...args: ReadonlyArray<unknown>) => Promise<unknown>;
  readonly openTab: (options: OpenTabOptions) => Promise<{ readonly session: PluginTab } | Failure>;
  readonly on: (event: string, cb: (payload: unknown) => void) => () => void;
}

/** `kermachPluginCore(setup)`: called at load whether the plugin is on or not, for helpers that work while it is off. */
export interface CoreHook {
  readonly id: string;
  readonly caps: Caps;
  readonly call: (cmd: string, ...args: ReadonlyArray<unknown>) => Promise<unknown>;
}
