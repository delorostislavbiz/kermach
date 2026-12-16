// The fake bridge (docs/renderer-design.md §1.3): a `KermachBridge` built from the contract's member table, for the unit
// tests and the workbench. It fakes the bridge, not the clients, so the lift, the flat clients, the retry rule and the
// EventHub run unchanged on it. It records every call in the order made, answers from the handlers it is given (a
// missing handler rejects, as an invoke without a handler does in Electron), and can fire every event. No user data:
// a test or a workbench case gives its own fixtures.
import { Layer } from 'effect';
import { BRIDGE, type KermachBridge } from '../../../../contract/bridge.ts';
import type { EventName } from '../../../../contract/index.ts';
import { Bridge } from './bridge.ts';

/** One recorded call: the channel and the member's arguments as given. */
export type FakeCall = { readonly ch: string; readonly args: readonly unknown[] };
/** A channel's answer for the member's arguments: a value, or a promise of one (a rejected promise is a rejected invoke). */
export type FakeHandler = (...args: never[]) => unknown;

export type Fake = {
  readonly bridge: KermachBridge;
  readonly calls: FakeCall[];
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
  const subs = new Map<string, Set<(...a: unknown[]) => void>>();
  const member = (e: Record<string, unknown>): unknown => {
    const kind = e.kind as string;
    const ch = e.ch as string;
    if (kind === 'invoke' || kind === 'plugin.call')
      return (...args: unknown[]) => {
        calls.push({ ch, args });
        const h = handlers[ch] as ((...a: unknown[]) => unknown) | undefined;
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
  return {
    bridge,
    calls,
    fire: (ev, ...args) => {
      // A copy: a listener may unsubscribe itself or subscribe another one.
      for (const cb of Array.from(subs.get(ev) ?? [])) cb(...args);
    },
    listeners: (ev) => subs.get(ev)?.size ?? 0,
    layer: Layer.succeed(Bridge, bridge),
  };
};
