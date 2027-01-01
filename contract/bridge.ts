// The page's bridge, `window.kermach` (docs/main-design.md §1.7): every member of main/preload.ts, the channel it
// calls and how, as a table. `KermachBridge` is built from it and the contract's groups: an invoke member returns
// `Promise<Rpc.Success>`, a send member `void`, a sync member the value, a subscription `() => void`. The preload ends
// its bridge object with `satisfies KermachBridge`, so a member whose arguments or answer leave the contract fails the
// type check. test/unit/preload-bridge.test.mts holds the table against the contract (each channel's kind) and against
// the built preload (each member calls its channel, with its arguments in this order).
//
// The preload uses this file for types only: it runs sandboxed before the first paint, and requires nothing but
// `electron` (§3.2).
import type { Rpc, RpcGroup } from 'effect/rpc';
import type { EventArgs, EventName } from './events.ts';
import type { groups } from './index.ts';
import type { PluginCall, PluginEvent } from './plugin.ts';

type AnyRpc = { [G in keyof typeof groups]: RpcGroup.Rpcs<(typeof groups)[G]> }[keyof typeof groups];
/** A main-owned channel of the contract. */
export type Tag = AnyRpc['_tag'];
type RpcOf<T extends Tag> = Extract<AnyRpc, { readonly _tag: T }>;
/** What the page passes: the payload schema's type (a positional payload is the tuple of the arguments). */
export type PayloadOf<T extends Tag> = Rpc.Payload<RpcOf<T>>;
/** What the channel answers: the success schema's type (errors and the refusal are in it, §1.3). */
export type AnswerOf<T extends Tag> = Rpc.Success<RpcOf<T>>;

/**
 * One member of the bridge.
 * - `invoke`, `send`, `sync`: the ipcRenderer call of the channel. `fields` — the member takes the fields of the
 *   channel's one-object payload as its arguments, in this order (`term.create(kind, cols, rows, opts)` sends
 *   `{ kind, cols, rows, opts }`); without it the member takes the payload as the channel's arguments (none, the one
 *   argument, or the positional tuple spread).
 * - `on`: a subscription to an event; `fields` — the callback gets these fields of the event's payload in this order,
 *   `whole` — the payload itself, neither — nothing (a void signal).
 * - `claim`: the members in `of`, given to the first caller only; later calls get null. The page takes them before its
 *   plugins load (renderer/next/src/adapter/bridge.ts), so a plugin does not find them on `window.kermach`.
 * - `plugin`: the members of plugin interface v1 under the hosts (contract/plugin.ts), `local`: no channel.
 */
export type Entry =
  | { readonly kind: 'invoke' | 'send' | 'sync'; readonly ch: Tag; readonly fields?: ReadonlyArray<string> }
  | { readonly kind: 'on'; readonly ev: EventName; readonly fields?: ReadonlyArray<string>; readonly whole?: true }
  | { readonly kind: 'plugin.call'; readonly ch: 'plugin:call' }
  | { readonly kind: 'plugin.on'; readonly ev: 'plugin:event' }
  | { readonly kind: 'claim'; readonly of: Readonly<Record<string, Entry>> }
  | { readonly kind: 'local' };

/**
 * The `fields` of an entry, when the helper was given them. `F` comes from the argument only: under the table's
 * `satisfies` an inference from the expected type would make it `readonly string[]` (Entry's `fields`), and a member
 * without fields would take `(...a: never[])`, any argument list (docs/answers-05-spikes.md §2).
 */
type FieldsOf<F> = [F] extends [never] ? unknown : { readonly fields: F };
const invoke = <const T extends Tag, const F extends ReadonlyArray<string> = never>(ch: T, fields?: F) =>
  (fields ? { kind: 'invoke', ch, fields } : { kind: 'invoke', ch }) as {
    readonly kind: 'invoke';
    readonly ch: T;
  } & FieldsOf<NoInfer<F>>;
const send = <const T extends Tag, const F extends ReadonlyArray<string> = never>(ch: T, fields?: F) =>
  (fields ? { kind: 'send', ch, fields } : { kind: 'send', ch }) as {
    readonly kind: 'send';
    readonly ch: T;
  } & FieldsOf<NoInfer<F>>;
const sync = <const T extends Tag>(ch: T) => ({ kind: 'sync', ch }) as { readonly kind: 'sync'; readonly ch: T };
const on = <const N extends EventName, const F extends ReadonlyArray<string> = never>(ev: N, fields?: F) =>
  (fields ? { kind: 'on', ev, fields } : { kind: 'on', ev }) as {
    readonly kind: 'on';
    readonly ev: N;
  } & FieldsOf<NoInfer<F>>;
const onWhole = <const N extends EventName>(ev: N) =>
  ({ kind: 'on', ev, whole: true }) as { readonly kind: 'on'; readonly ev: N; readonly whole: true };
const local = { kind: 'local' } as const;

/** Every member of `window.kermach`, by its place in the object. */
export const BRIDGE = {
  win: {
    minimize: send('win:min'),
    maximize: send('win:max'),
    close: send('win:close'),
    onBlur: on('win:blur'),
    onFocus: on('win:focus'),
  },
  app: {
    stopAll: invoke('app:stop-all'),
    autostart: invoke('app:autostart'),
  },
  projects: {
    list: invoke('projects:list'),
    pickFolder: invoke('projects:pick'),
    presets: invoke('projects:presets'),
    create: invoke('projects:create'),
    add: invoke('projects:add'),
    orcaHas: invoke('projects:orcaHas'),
    orcaImport: invoke('projects:orcaImport'),
    open: send('projects:open'),
    window: invoke('projects:window'),
    update: invoke('projects:update'),
    remove: invoke('projects:remove'),
    canCopy: invoke('projects:canCopy'),
    copy: invoke('projects:copy'),
    isCopy: invoke('projects:isCopy'),
    removeCopy: invoke('projects:removeCopy'),
    canHistory: invoke('projects:canHistory'),
    enableHistory: invoke('projects:enableHistory'),
    collapse: invoke('projects:collapse'),
    setMode: invoke('projects:mode'),
    setSection: invoke('projects:section'),
    groupPlace: invoke('projects:groupPlace'),
    groupAdd: invoke('projects:groupAdd'),
    groupRename: invoke('projects:groupRename'),
    groupMove: invoke('projects:groupMove'),
    groupRemove: invoke('projects:groupRemove'),
    setGroup: invoke('projects:setGroup'),
    onChanged: on('projects:changed'),
  },
  project: {
    info: invoke('project:info'),
    setIcon: send('win:icon'),
    onChanged: on('project:changed'),
  },
  // The question about a folder (main/trust-ask.ts): only the page itself answers it.
  trust: {
    claim: { kind: 'claim', of: { look: invoke('trust:look'), answer: invoke('trust:answer') } },
  },
  rail: {
    list: invoke('projects:rail'),
    open: send('projects:railOpen'),
    onChanged: on('projects:railChanged'),
  },
  layout: {
    get: invoke('layout:get'),
    set: invoke('layout:set'),
  },
  term: {
    list: invoke('term:list'),
    sleepState: invoke('term:sleepState'),
    create: invoke('term:create', ['kind', 'cols', 'rows', 'opts']),
    attach: invoke('term:attach', ['sid', 'cols', 'rows']),
    write: send('term:write', ['sid', 'data']),
    paste: invoke('term:paste', ['sid', 'text', 'mode']),
    image: invoke('term:image', ['sid', 'n']),
    resize: send('term:resize', ['sid', 'cols', 'rows']),
    update: invoke('term:update', ['sid', 'fields']),
    close: invoke('term:close', ['sid']),
    reorder: invoke('term:reorder', ['sids']),
    unhide: invoke('term:unhide', ['sid']),
    seen: send('term:seen', ['sid']),
    hide: invoke('term:hide', ['sid']),
    warm: invoke('term:warm', ['sid', 'on']),
    ctxWin: invoke('term:ctxWin', ['sid', 'value']),
    ctxDefault: invoke('term:ctxDefault'),
    restart: invoke('term:restart', ['sid', 'cols', 'rows']),
    onHide: on('term:hide', ['sid']),
    onData: on('term:data', ['sid', 'data']),
    onAttached: on('term:attached', ['sid']),
    onExit: on('term:exit', ['sid', 'code', 'state']),
    onChanged: on('term:changed'),
    onLost: on('term:lost'),
    onShow: on('term:show', ['sid']),
  },
  plugins: {
    list: invoke('plugins:list'),
  },
  plugin: {
    call: { kind: 'plugin.call', ch: 'plugin:call' } as const,
    on: { kind: 'plugin.on', ev: 'plugin:event' } as const,
  },
  settings: {
    get: invoke('settings:get'),
    set: invoke('settings:set'),
    pickDir: invoke('settings:pickDir'),
    dir: invoke('settings:dir'),
    onChanged: onWhole('settings:changed'),
    // Migration 05: the first read of a page (docs/renderer-design.md §2.4).
    first: invoke('settings:first'),
  },
  // Migration 05: the four preferences main keeps (docs/renderer-design.md §3).
  prefs: {
    get: invoke('prefs:get'),
    set: invoke('prefs:set'),
    import: invoke('prefs:import'),
    onChanged: onWhole('prefs:changed'),
  },
  update: {
    check: invoke('update:check'),
    download: invoke('update:download'),
    cancel: invoke('update:cancel'),
    install: invoke('update:install'),
    open: invoke('update:open'),
    onProgress: onWhole('update:progress'),
  },
  apiKey: {
    get: invoke('apikey:get'),
    save: invoke('apikey:save'),
    check: invoke('apikey:check'),
  },
  agents: {
    list: invoke('agents:list'),
    named: invoke('agents:named'),
  },
  codexHook: {
    status: invoke('codexHook:status'),
    recheck: invoke('codexHook:recheck'),
  },
  tabIcons: {
    add: invoke('tabIcons:add'),
    remove: invoke('tabIcons:remove'),
    onChanged: onWhole('tabIcons:changed'),
  },
  log: send('term:log'),
  filePath: local,
  openLink: invoke('link:open'),
  linkHas: invoke('link:has'),
  linkProject: invoke('link:project'),
  linkTerminal: invoke('link:terminal'),
  clipRead: invoke('clip:read'),
  clipWrite: send('clip:write'),
} as const satisfies Readonly<Record<string, Entry | Readonly<Record<string, Entry>>>>;

// ---- the type of the bridge, from the table ----

/** The arguments of a channel's call as the page passes them: none, the one argument, or the positional tuple. */
type ChannelArgs<T extends Tag> = [PayloadOf<T>] extends [void]
  ? []
  : PayloadOf<T> extends ReadonlyArray<unknown>
    ? PayloadOf<T>
    : [PayloadOf<T>];
/** The fields of an object, as a tuple of their types in the order given. */
type FieldArgs<O, F extends ReadonlyArray<string>> = {
  -readonly [I in keyof F]: F[I] extends keyof O ? O[F[I]] : never;
};
type ArgsOf<E> = E extends { readonly ch: infer T extends Tag; readonly fields: infer F extends ReadonlyArray<string> }
  ? FieldArgs<PayloadOf<T>, F>
  : E extends { readonly ch: infer T extends Tag }
    ? ChannelArgs<T>
    : never;

/** The event's payload, or nothing for a void signal. */
type EventPayload<N extends EventName> = EventArgs<N> extends [infer P] ? P : undefined;
type CallbackOf<E> = E extends {
  readonly ev: infer N extends EventName;
  readonly fields: infer F extends ReadonlyArray<string>;
}
  ? (...a: FieldArgs<EventPayload<N>, F>) => void
  : E extends { readonly ev: infer N extends EventName; readonly whole: true }
    ? (payload: EventPayload<N>) => void
    : () => void;

/** The `File` of a dropped file: an object of the page (the contract is built without the DOM library). */
export type PageFile = object;

type MemberOf<E> = E extends { readonly kind: 'invoke'; readonly ch: infer T extends Tag }
  ? (...a: ArgsOf<E>) => Promise<AnswerOf<T>>
  : E extends { readonly kind: 'send' }
    ? (...a: ArgsOf<E>) => void
    : E extends { readonly kind: 'sync'; readonly ch: infer T extends Tag }
      ? () => AnswerOf<T>
      : E extends { readonly kind: 'on' }
        ? (cb: CallbackOf<E>) => () => void
        : E extends { readonly kind: 'plugin.call' }
          ? (id: PluginCall[0], cmd: PluginCall[1], ...args: PluginCall[2]) => Promise<AnswerOf<'plugin:call'>>
          : E extends { readonly kind: 'plugin.on' }
            ? (
                id: PluginEvent['id'],
                event: PluginEvent['event'],
                cb: (payload: PluginEvent['payload']) => void,
              ) => () => void
            : E extends { readonly kind: 'claim'; readonly of: infer O }
              ? () => { readonly [M in keyof O]: MemberOf<O[M]> } | null
              : (file: PageFile) => string;

type Table = typeof BRIDGE;
/** `window.kermach` (and its old name `window.terminalus`). */
export type KermachBridge = {
  readonly [K in keyof Table]: Table[K] extends { readonly kind: string }
    ? MemberOf<Table[K]>
    : { readonly [M in keyof Table[K]]: MemberOf<Table[K][M]> };
};
