// The fake bridge (docs/renderer-design.md §1.3): a `KermachBridge` built from the contract's member table, for the unit
// tests and the workbench. It fakes the bridge, not the clients, so the lift, the flat clients, the retry rule and the
// EventHub run unchanged on it. It records every call in the order made, answers from the handlers it is given (a
// missing handler rejects, as an invoke without a handler does in Electron), and can fire every event. No user data:
// a test or a workbench case gives its own fixtures.
import { Layer } from 'effect';
import { type AnswerOf, BRIDGE, type KermachBridge, type Tag } from '../../../../contract/bridge.ts';
import type { EventName } from '../../../../contract/index.ts';
import { Bridge } from './bridge.ts';
import { claim } from './call.ts';

/** One recorded call: the channel and the member's arguments as given. */
export type FakeCall = { readonly ch: string; readonly args: readonly unknown[] };
/** A channel's answer for the member's arguments: a value, or a promise of one (a rejected promise is a rejected invoke). */
export type FakeHandler = (...args: never[]) => unknown;

export type Fake = {
  readonly bridge: KermachBridge;
  readonly calls: FakeCall[];
  /** The channels that were asked and had no handler, in order: a test of a page checks that its start has none (call.ts asks again every 100 ms). */
  readonly unanswered: string[];
  /**
   * Calls the listeners of an event with the member's callback arguments (`fields` in order, or the payload). For
   * `plugin:event` the argument is the message `{ id, event, payload }`: it reaches the listeners of that plugin and
   * that event, with the payload, as the preload does it.
   */
  readonly fire: (ev: EventName, ...args: unknown[]) => void;
  /** How many listeners an event has now. */
  readonly listeners: (ev: EventName) => number;
  /** The bridge as the page's `Bridge` service. */
  readonly layer: Layer.Layer<Bridge>;
};

export const makeFake = (handlers: Partial<Record<string, FakeHandler>> = {}): Fake => {
  const calls: FakeCall[] = [];
  const unanswered: string[] = [];
  const subs = new Map<string, Set<(...a: unknown[]) => void>>();
  const member = (e: Record<string, unknown>): unknown => {
    const kind = e.kind as string;
    const ch = e.ch as string;
    if (kind === 'invoke' || kind === 'plugin.call')
      return (...args: unknown[]) => {
        calls.push({ ch, args });
        const h = handlers[ch] as ((...a: unknown[]) => unknown) | undefined;
        if (!h) unanswered.push(ch);
        if (!h) return Promise.reject(new Error(`Error invoking remote method '${ch}': No handler registered`));
        try {
          return Promise.resolve(h(...args));
        } catch (err) {
          return Promise.reject(err);
        }
      };
    if (kind === 'send')
      return (...args: unknown[]) => {
        calls.push({ ch, args });
        (handlers[ch] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
      };
    if (kind === 'sync')
      return (...args: unknown[]) => {
        calls.push({ ch, args });
        return (handlers[ch] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
      };
    const listen = (cb: (...a: unknown[]) => void): (() => void) => {
      const ev = e.ev as string;
      let s = subs.get(ev);
      if (!s) subs.set(ev, (s = new Set()));
      s.add(cb);
      return () => void s.delete(cb);
    };
    if (kind === 'claim') return () => build(e.of as Record<string, unknown>);
    if (kind === 'on') return listen;
    if (kind === 'plugin.on')
      return (id: string, event: string, cb: (payload: unknown) => void) =>
        listen((m) => {
          const { id: from, event: name, payload } = m as { id: string; event: string; payload: unknown };
          if (from === id && name === event) cb(payload);
        });
    return () => undefined;
  };
  const build = (o: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(o).map(([k, v]) => {
        const e = v as Record<string, unknown>;
        return [k, typeof e.kind === 'string' ? member(e) : build(e)];
      }),
    );
  const bridge = build(BRIDGE as unknown as Record<string, unknown>) as unknown as KermachBridge;
  claim(bridge);
  return {
    bridge,
    calls,
    unanswered,
    fire: (ev, ...args) => {
      // A copy: a listener may unsubscribe itself or subscribe another one.
      for (const cb of Array.from(subs.get(ev) ?? [])) cb(...args);
    },
    listeners: (ev) => subs.get(ev)?.size ?? 0,
    layer: Layer.succeed(Bridge, bridge),
  };
};

/** A tab of the made-up project, as `term:create` answers it. */
const SESSION = {
  sid: 's1',
  kind: 'claude',
  title: 'Claude',
  ownTitle: '',
  color: '',
  icon: '',
  state: 'idle',
  alive: true,
  pics: false,
};
/**
 * A made-up answer for every channel of the project window (docs/renderer-inventory.md P17–P35), in the contract's shapes
 * and with no user data: the start of a test's or a workbench case's handlers, `makeFake({ ...PROJECT_WINDOW_ANSWERS })`.
 * Each call makes a new answer, so a case may change one without touching the next. The types hold the shapes: the
 * bridge does not decode an answer, so a wrong one would reach the page as it is.
 */
const answers = {
  'term:create': () => ({ session: { ...SESSION } }),
  'term:close': () => ({ ok: true }),
  'term:reorder': () => ({ ok: true, changed: true }),
  'term:hide': () => ({ ok: true }),
  'term:unhide': () => ({ ok: true }),
  'term:update': () => ({ ok: true, fields: { title: 'New' } }),
  'term:seen': () => undefined,
  'term:warm': () => ({ ok: true }),
  'term:ctxWin': () => ({ ok: true, ctxWin: '', ctxRun: '' }),
  'term:ctxDefault': () => ({ value: '' }),
  'term:restart': () => ({ ok: true }),
  'agents:named': () => [],
  // No key and no agents of the system: the menu "+" has neither "Claude Agent · credits" nor their items.
  'apikey:get': () => ({
    has: false,
    masked: '',
    mode: '',
    model: '',
    models: [],
    budget: 0,
    budgetDef: 0,
    cmd: '',
    win: true,
  }),
  'agents:list': () => [],
  'layout:get': () => null,
  'layout:set': () => ({ ok: true }),
  // The window's preferences (P3, P13): none changed yet.
  'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {} }),
  'projects:window': () => ({ ok: true }),
  'projects:canHistory': () => ({ git: true }),
  'projects:enableHistory': () => ({ ok: true, files: 0, n: 0, own: true }),
  'project:info': () => ({ id: 'p1', name: 'Project', path: 'C:/project', color: '#888888', icon: '' }),
  'trust:look': () => ({ st: 'yes', project: 'C:/project', top: '', ask: 'q1' }),
  'projects:rail': () => ({
    current: 'p1',
    projects: [
      {
        id: 'p1',
        name: 'Project',
        color: '#888888',
        icon: '',
        open: true,
        openedAt: '',
        pinned: false,
        place: 0,
        tabs: 1,
        waiting: 0,
        working: 0,
      },
    ],
  }),
  'app:autostart': () => '',
  'plugins:list': () => [],
  'plugin:call': () => null,
} satisfies { readonly [K in Tag]?: () => AnswerOf<K> };
export const PROJECT_WINDOW_ANSWERS: Readonly<Record<string, FakeHandler>> = answers;
