// The EventHub (docs/renderer-design.md §1.3): one subscription per event channel, made on the page's start through the
// bridge's `on…` members, every listener removed with the hub's scope.
// - A coarse "ask again" event publishes a Reactivity key. For `term:list` and `projects` the legacy rule stays: the
//   first event after a quiet publishes at once, later ones in the pause of 250 ms publish once at its end, and no key
//   is published while a call of the channel is out (call.ts counts them); the hub notes the event and publishes when
//   the answer arrives.
// - An event a component acts on is a stream of the hub (`stream(name)`); `events(name)` is the same, subscribed before
//   it returns, for the page's start (shared/shell.ts). `settings:changed` and `tabIcons:changed` are both a key and a
//   stream: the page takes their payload, as the legacy one. So is `projects:changed`: "waiting for you" is asked after
//   it with a pause of its own (projects/asks.ts). Such a channel still has one listener.
// - `plugin:event` carries the events of every plugin, so it has a stream per plugin and event (`plugin(id, event)`).
//   The bridge's `plugin.on` picks them out of its one listener; this one is added when the stream runs and removed when
//   it ends. The hub publishes no key on them: how often a plugin may be asked again is the page's rule.
// Not here: `term:data`, `term:attached` and `term:lost`, which the TermStream hears (term-stream.ts). `term:lost` is a plain
// listener, never retried: main owns the reconnect.
import { Context, Effect, Layer, PubSub, Queue, type Scope, Stream } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { BRIDGE, type KermachBridge } from '../../../../contract/bridge.ts';
import type { EventArgs, EventName } from '../../../../contract/index.ts';
import { Bridge } from './bridge.ts';
import { pending, whenSettled } from './call.ts';

/** The coarse events: the Reactivity key each publishes, and the channel whose outstanding call holds it back. */
export const KEYS = {
  'term:changed': { key: 'term:list', held: 'term:list' },
  'projects:changed': { key: 'projects', held: 'projects:list' },
  'projects:railChanged': { key: 'rail', held: null },
  'project:changed': { key: 'project', held: null },
  'settings:changed': { key: 'settings', held: null },
  'prefs:changed': { key: 'prefs', held: null },
  'tabIcons:changed': { key: 'tabIcons', held: null },
} as const satisfies Partial<Record<EventName, { key: string; held: string | null }>>;
/** The events a component acts on. */
export const STREAMS = [
  'term:changed',
  'term:exit',
  'term:show',
  'term:hide',
  'win:blur',
  'win:focus',
  'update:progress',
  'projects:changed',
  'settings:changed',
  'tabIcons:changed',
  'prefs:changed',
] as const satisfies readonly EventName[];
export type StreamName = (typeof STREAMS)[number];
/** What a stream of the hub carries: the event's payload, `undefined` for a signal. */
export type Payload<N extends EventName> = EventArgs<N> extends readonly [infer P] ? P : undefined;

/** The pause between two publications of a held key (SYNC_GAP of project-page.js, GAP of projects-page.js). */
export const GAP_MS = 250;

type OnEntry = { readonly path: readonly string[]; readonly fields?: readonly string[]; readonly whole?: true };
/** The first `on` member of BRIDGE for each event. */
const ON = new Map<string, OnEntry>();
{
  const walk = (o: Record<string, unknown>, path: string[]): void => {
    for (const [k, v] of Object.entries(o)) {
      if (!v || typeof v !== 'object') continue;
      const e = v as { kind?: unknown; ev?: unknown; fields?: readonly string[]; whole?: true };
      if (e.kind === 'on' && typeof e.ev === 'string') {
        if (!ON.has(e.ev))
          ON.set(e.ev, {
            path: [...path, k],
            ...(e.fields ? { fields: e.fields } : {}),
            ...(e.whole ? { whole } : {}),
          });
      } else if (e.kind === undefined) walk(v as Record<string, unknown>, [...path, k]);
    }
  };
  const whole = true as const;
  walk(BRIDGE as unknown as Record<string, unknown>, []);
}

/** Subscribe to one event through its bridge member; the callback gets the payload rebuilt. Returns the removal. */
const subscribe = (bridge: KermachBridge, name: EventName, cb: (payload: unknown) => void): (() => void) => {
  const e = ON.get(name);
  if (!e) throw new Error(`no member of the bridge subscribes to ${name}`);
  let fn: unknown = bridge;
  for (const k of e.path) fn = (fn as Record<string, unknown> | undefined)?.[k];
  if (typeof fn !== 'function') throw new Error(`the bridge has no ${e.path.join('.')}`);
  const fields = e.fields;
  const listener = fields
    ? (...a: unknown[]) => cb(Object.fromEntries(fields.map((f, i) => [f, a[i]])))
    : e.whole
      ? (p: unknown) => cb(p)
      : () => cb(undefined);
  const off = (fn as (l: (...a: never[]) => void) => unknown)(listener);
  return typeof off === 'function' ? (off as () => void) : () => {};
};

/**
 * The publisher of one held key: the pause and the "no second call while the first is out" rule. `publish` is called
 * for each event; the key goes out at once after a quiet, once at the end of a pause, and after the answer of an
 * outstanding call.
 */
export const heldPublisher = (o: {
  readonly bridge: KermachBridge;
  readonly held: string | null;
  readonly publish: () => void;
  readonly gapMs?: number;
}): { readonly event: () => void; readonly close: () => void } => {
  const gap = o.gapMs ?? GAP_MS;
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirty = false;
  let waiting = false;
  let closed = false;
  const schedule = (): void => {
    if (closed || timer || waiting || !dirty) return;
    if (o.held && pending(o.bridge, o.held)) {
      waiting = true;
      whenSettled(o.bridge, o.held, () => {
        waiting = false;
        schedule();
      });
      return;
    }
    const wait = last + gap - Date.now();
    if (wait > 0) {
      timer = setTimeout(() => {
        timer = null;
        schedule();
      }, wait);
      return;
    }
    dirty = false;
    last = Date.now();
    o.publish();
  };
  const event = (): void => {
    dirty = true;
    schedule();
  };
  return {
    event,
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
    },
  };
};

/** The hub of the page: its streams. Its subscriptions live as long as the scope of its layer. */
export class EventHub extends Context.Service<
  EventHub,
  {
    readonly stream: <N extends StreamName>(name: N) => Stream.Stream<Payload<N>>;
    /** The same, subscribed already: nothing that comes after it is lost. */
    readonly events: <N extends StreamName>(name: N) => Effect.Effect<Stream.Stream<Payload<N>>, never, Scope.Scope>;
    /** The payloads of one event of one plugin (`ctx.send(event, payload)` of its main part). */
    readonly plugin: (id: string, event: string) => Stream.Stream<unknown>;
  }
>()('kermach/EventHub') {
  static readonly layer = Layer.effect(
    EventHub,
    Effect.gen(function* () {
      const bridge = yield* Bridge;
      const reactivity = yield* Reactivity.Reactivity;
      const hubs = new Map<StreamName, PubSub.PubSub<unknown>>();
      for (const name of STREAMS) hubs.set(name, yield* PubSub.unbounded<unknown>());
      const offs: Array<() => void> = [];
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const off of offs.splice(0)) off();
        }),
      );
      const keys: Partial<Record<EventName, { key: string; held: string | null }>> = KEYS;
      for (const name of new Set<EventName>([...(Object.keys(KEYS) as Array<keyof typeof KEYS>), ...STREAMS])) {
        const k = keys[name];
        const pub = k && heldPublisher({ bridge, held: k.held, publish: () => reactivity.invalidateUnsafe([k.key]) });
        const hub = hubs.get(name as StreamName);
        if (pub) offs.push(pub.close);
        offs.push(
          subscribe(bridge, name, (p) => {
            if (hub) PubSub.publishUnsafe(hub, p);
            pub?.event();
          }),
        );
      }
      return {
        stream: <N extends StreamName>(name: N) =>
          Stream.fromPubSub(hubs.get(name) as PubSub.PubSub<unknown>) as Stream.Stream<Payload<N>>,
        events: <N extends StreamName>(name: N) =>
          Effect.map(
            PubSub.subscribe(hubs.get(name) as PubSub.PubSub<unknown>),
            (sub) => Stream.fromSubscription(sub) as Stream.Stream<Payload<N>>,
          ),
        plugin: (id: string, event: string) =>
          Stream.callback<unknown>((queue) =>
            Effect.acquireRelease(
              Effect.sync(() =>
                bridge.plugin.on(id, event, (payload: unknown) => void Queue.offerUnsafe(queue, payload)),
              ),
              (off) => Effect.sync(off),
            ),
          ),
      };
    }),
  );
}
