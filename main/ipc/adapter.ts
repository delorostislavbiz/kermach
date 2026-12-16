// The adapter of main's IPC (Migration 04 S6, docs/main-design.md §1.3-§1.5, §1.8): the only module that calls
// ipcMain.handle or ipcMain.on. A module of main serves its part of a contract group where it registered its channels
// before, so the moment a channel appears does not change (§1.3; the oracle sees it: D-025).
//
// One call, in this order:
//   1. authorize: main/sender.js allowed(e, <channel>) as each handler did, before the payload is read (decision 7,
//      D-016); a channel of access `next` (Migration 05, D-036) by sender.allowedNext, the two new pages only. Refused: the contract's refusal value (D-015 for the four boolean channels) and nothing else. The
//      channels whose check is their own (OWN_CHECK) skip this step: their handler checks, as before.
//   2. the payload against the contract's schema, in report mode (decision 4, D-017): a call that does not fit writes
//      one line «вызов <ch>: данные не по договору (<path>: <expected>) — обработан как пришёл», never a value, and the
//      handler gets the arguments as they came. The raw data plane (serveRaw: term:write, term:resize) is not checked.
//   3. the handler, with the Electron event and the arguments as they came. Its value goes back as it is: an invoke
//      answers it (a throw rejects the invoke, as before), a sync read puts it into e.returnValue, a send's value is
//      returned to Electron's emitter (an async send's promise, term:seen, as before).
// Events go out through emit() (§1.4): the names and payloads of contract/events.ts.
import type { EventArgs, EventName, GroupName, Kind } from '../../contract/index.ts';
import type { AnswerOf, Tag } from '../../contract/bridge.ts';
import { ipcMain as electronIpc } from 'electron';
import * as sender from '../sender.ts';
import * as paths from '../paths.ts';
import { CHANNELS, type ChannelName } from './channels.ts';

/** The part of Electron's ipcMain the adapter uses. */
export interface IpcMainLike {
  handle(channel: string, listener: (e: any, ...args: any[]) => unknown): void;
  on(channel: string, listener: (e: any, ...args: any[]) => unknown): unknown;
}
/** A handler: the Electron event first (its `sender` is the window's webContents), then the arguments as they came. */
export type Handler = (e: any, ...args: any[]) => unknown;

type Table = typeof CHANNELS;
/** The channels of one group. */
export type TagsOf<G extends GroupName> = {
  [K in ChannelName]: Table[K]['group'] extends G ? K : never;
}[ChannelName];
/**
 * The handler of one channel: the arguments stay loose (the adapter is lenient on purpose, §1.3), the return value is
 * the contract's answer of the channel or a promise of it (docs/answers-05-s2.md §2).
 */
export type HandlerOf<K extends ChannelName> = K extends Tag
  ? (e: any, ...args: any[]) => AnswerOf<K> | Promise<AnswerOf<K>>
  : never;
/**
 * The handlers a module gives for its part of a group: a channel the group lacks, or an answer that leaves the
 * contract, fails the type check.
 */
export type Handlers<G extends GroupName> = { readonly [K in TagsOf<G>]?: HandlerOf<K> };

/**
 * The channels whose sender check is their handler's own, with the reason. The adapter registers them and checks the
 * payload, but does not call sender.allowed first: its line or its refusal would differ from 1.1.1's.
 */
export const OWN_CHECK: Readonly<Record<string, string>> = {
  // A core part's command is checked under its own name (plugin-bridge.js: «вызов <cmd> отклонён»), and some of its
  // commands are open to the editor window (core.own): one check of 'plugin:call' first would refuse or name them wrong.
  'plugin:call': 'the core part commands are checked under their own names; some are open to the snapshot editor',
  // Each plugin window's own check under its old channel name, and a foreign sender is refused by every window's check
  // with its own line (D-027, main/plugin-windows.js pass).
  'pluginWin:look': "each plugin window's own check under its old name (D-027)",
  'pluginWin:dict': "each plugin window's own check under its old name (D-027)",
  'pluginWin:win': "each plugin window's own check under its old name (D-027)",
  // A <webview> guest is not a page of the program: the browser checks that it is the guest it waits on (§8.3).
  'browser:picked': 'a <webview> guest the browser waits on, checked by the browser (§8.3)',
  // The snapshot is answered null without a check when the carry-over is done (main/legacy-storage.js): no refusal
  // line then, as in 1.1.1.
  'storage:legacy': 'no sender check once the carry-over is done (no refusal line then), as in 1.1.1',
};

let ipc: IpcMainLike | null = null;
let allowed: (e: any, channel: string) => boolean = (e, ch) => sender.allowed(e, ch);
let allowedNext: (e: any, channel: string) => boolean = (e, ch) => sender.allowedNext(e, ch);
let log: (m: string) => void = () => {};
/** What the adapter registered: channel -> kind. */
const served = new Map<string, Kind>();

/** The journal of main, from main.js (as sender.init). */
export function init(fn: (m: string) => void): void {
  log = fn;
}

/** For the unit test: another ipcMain and sender check. Not used by the app. */
export function _use(o: {
  ipcMain: IpcMainLike;
  allowed?: (e: any, ch: string) => boolean;
  allowedNext?: (e: any, ch: string) => boolean;
  log?: (m: string) => void;
  /** The delay of the schemas' load (the unit tests: 0). */
  loadAfterMs?: number;
}) {
  ipc = o.ipcMain;
  if (o.allowed) allowed = o.allowed;
  if (o.allowedNext) allowedNext = o.allowedNext;
  if (o.log) log = o.log;
  loadAfterMs = o.loadAfterMs ?? LOAD_AFTER_MS;
  served.clear();
  checker = null;
  pending.length = 0;
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = null;
  said.clear();
}

const ipcMain = (): IpcMainLike => ipc || electronIpc;

/** A fresh copy of a refusal value: the caller may keep it. */
const refusalOf = (ch: ChannelName): unknown => {
  const v = (CHANNELS[ch] as { refusal?: unknown }).refusal;
  return v && typeof v === 'object' ? structuredClone(v) : v;
};

// ---- the payload check, report mode (step 2) ----

type Check = (tag: string, args: ReadonlyArray<unknown>) => string | null;
/** dist/contract-main.cjs (build/contract-main.ts), loaded at the first call with a payload; false: it did not load. */
let checker: Check | null | false = null;
/** Calls that came before the checker was loaded: checked when it is. At most MAX_PENDING. */
const pending: Array<[string, ReadonlyArray<unknown>]> = [];
const MAX_PENDING = 200;
const LOAD_AFTER_MS = 1500;
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let loadAfterMs = LOAD_AFTER_MS;
/** The last time a line was written, per channel and line: at most one a second (as main/sender.js refusals). */
const said = new Map<string, number>();
const SAID_MAX = 1000;

const report = (tag: string, issue: string): void => {
  const line = `вызов ${tag}: данные не по договору (${issue}) — обработан как пришёл`;
  const now = Date.now();
  if (now - (said.get(line) || 0) < 1000) return;
  if (said.size >= SAID_MAX) said.clear();
  said.set(line, now);
  log(line);
};

const load = (): void => {
  try {
    const m = require(paths.TARGETS.contractCheck) as { check: Check };
    checker = m.check;
  } catch (err) {
    checker = false;
    log(`проверка данных вызовов не загрузилась: ${err instanceof Error ? err.message : String(err)}`);
  }
  for (const [tag, args] of pending.splice(0)) run(tag, args);
};

const run = (tag: string, args: ReadonlyArray<unknown>): void => {
  if (!checker) return;
  let issue: string | null = null;
  try {
    issue = checker(tag, args);
  } catch (err) {
    issue = `проверка упала: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
  }
  if (issue) report(tag, issue);
};

const checkPayload = (tag: ChannelName, args: ReadonlyArray<unknown>): void => {
  if (CHANNELS[tag].args === 'none' || checker === false) return;
  if (checker) return run(tag, args);
  // The first payload: the schemas load (~18 ms) LOAD_AFTER_MS later, after the first window is up, not in the way
  // of the start (the pages call with payloads while they load); the calls of that time are checked from the queue.
  if (pending.length < MAX_PENDING) pending.push([tag, args]);
  if (pending.length === 1 && !loadTimer) {
    loadTimer = setTimeout(load, loadAfterMs);
    loadTimer.unref?.();
  }
};

// ---- registration ----

const claim = (tag: string, kind: Kind, group?: GroupName): ChannelName => {
  if (!Object.hasOwn(CHANNELS, tag)) throw new Error(`ipc: канала ${tag} нет в договоре (contract/)`);
  const c = CHANNELS[tag as ChannelName];
  if (group && c.group !== group) throw new Error(`ipc: канал ${tag} из группы ${c.group}, не ${group}`);
  if (c.kind !== kind) throw new Error(`ipc: канал ${tag} в договоре ${c.kind}, а не ${kind}`);
  if (served.has(tag)) throw new Error(`ipc: канал ${tag} уже зарегистрирован`);
  served.set(tag, kind);
  return tag as ChannelName;
};

/** Register one channel of the contract with its handler, by its kind. */
function register(tag: ChannelName, fn: Handler, raw: boolean): void {
  const c = CHANNELS[tag];
  const own = Object.hasOwn(OWN_CHECK, tag);
  // Access `next`: one of the two new pages (D-036); a legacy page gets the refusal and one line, before the payload.
  const pass = (e: any): boolean => own || (c.access === 'next' ? allowedNext(e, tag) : allowed(e, tag));
  const check = raw ? () => {} : (args: ReadonlyArray<unknown>) => checkPayload(tag, args);
  if (c.kind === 'invoke') {
    ipcMain().handle(tag, (e, ...args) => {
      if (!pass(e)) return refusalOf(tag);
      check(args);
      return fn(e, ...args);
    });
  } else if (c.kind === 'sync') {
    ipcMain().on(tag, (e, ...args) => {
      if (!pass(e)) {
        e.returnValue = refusalOf(tag);
        return;
      }
      check(args);
      e.returnValue = fn(e, ...args);
    });
  } else {
    ipcMain().on(tag, (e, ...args) => {
      if (!pass(e)) return;
      check(args);
      return fn(e, ...args);
    });
  }
}

/**
 * A module's part of a contract group: one Electron channel per handler, registered now. A channel that the group
 * lacks, of another kind, or registered already, is an error at once (the start-up check of §1.8).
 */
export function serve<G extends GroupName>(group: G, handlers: Handlers<G>): void {
  for (const [tag, fn] of Object.entries(handlers) as Array<[string, Handler | undefined]>) {
    if (!fn) continue;
    const c = Object.hasOwn(CHANNELS, tag) ? CHANNELS[tag as ChannelName] : null;
    if (c && c.access === 'subscribed' && c.kind === 'send')
      throw new Error(`ipc: ${tag} — канал данных, через serveRaw`);
    register(claim(tag, c ? c.kind : 'invoke', group), fn, false);
  }
}

/**
 * A group's channels one at a time, for a module that registers them one by one where it registered them before:
 * `const serveProjects = part('projects'); serveProjects('projects:list', handler)` is `serve('projects', { … })`.
 */
export function part<G extends GroupName>(group: G): <K extends TagsOf<G>>(tag: K, fn: HandlerOf<K>) => void {
  // One entry of the group's table: TypeScript cannot see that `{ [tag]: fn }` is a Handlers<G>, K being generic.
  return (tag, fn) => serve(group, { [tag]: fn } as unknown as Handlers<G>);
}

/**
 * The raw data plane (§1.5): term:write and term:resize. The sender check, then the handler; no payload check and no
 * framing, they are on the path of every key press. Whether the window is attached to the sid stays the handler's,
 * after its early-input queue (main/terminals.js).
 */
export function serveRaw(tag: 'term:write' | 'term:resize', fn: Handler): void {
  register(claim(tag, 'send', 'terminals'), fn, true);
}

/** What is registered so far, channel -> kind. */
export function registered(): ReadonlyMap<string, Kind> {
  return served;
}

/** The channels of the contract not registered yet, by kind: empty once every kind of window has registered (§1.8). */
export function missing(): Record<Kind, string[]> {
  const out: Record<Kind, string[]> = { invoke: [], send: [], sync: [] };
  for (const [tag, c] of Object.entries(CHANNELS)) if (!served.has(tag)) out[c.kind].push(tag);
  return out;
}

// ---- events (§1.4) ----

/** Something an event can be sent to: a webContents. */
export interface EventTarget {
  send(channel: string, ...args: unknown[]): void;
}

/**
 * Send an event of the contract to a window. Types only: no schema runs here (term:data is on the hot path). A void
 * signal is sent with no argument, as before.
 */
export function emit<N extends EventName>(wc: EventTarget, name: N, ...payload: EventArgs<N>): void {
  wc.send(name, ...payload);
}
