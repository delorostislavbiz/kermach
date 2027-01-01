// One call of a bridge member (docs/renderer-design.md §1.3, §1.5): the member of contract/bridge.ts BRIDGE that calls
// the channel, with the payload in its argument form; the promise as an Effect; the retry of reads; the lift of the
// answer. Every call of the adapter goes through here, so the adapter knows which calls have not answered yet (the
// EventHub's rule, events.ts).
import { Effect, Schedule } from 'effect';
import { BRIDGE, type AnswerOf, type KermachBridge, type PayloadOf, type Tag } from '../../../../contract/bridge.ts';
import { operations } from '../../../../contract/index.ts';
import type { Denied } from './errors.ts';
import { IpcError } from './errors.ts';
import { liftAnswer, type LiftedSuccess } from './lift.ts';

type Member = {
  readonly path: readonly string[];
  readonly kind: string;
  readonly fields?: readonly string[];
};

/** The first member of BRIDGE that calls each channel by invoke or send, and `plugin.call`. */
const MEMBERS = new Map<string, Member>();
{
  const walk = (o: Record<string, unknown>, path: string[]): void => {
    for (const [k, v] of Object.entries(o)) {
      if (!v || typeof v !== 'object') continue;
      const e = v as { kind?: unknown; ch?: unknown; fields?: readonly string[] };
      if (typeof e.kind === 'string' && typeof e.ch === 'string') {
        if ((e.kind === 'invoke' || e.kind === 'send' || e.kind === 'plugin.call') && !MEMBERS.has(e.ch))
          MEMBERS.set(e.ch, {
            path: [...path, k],
            kind: e.kind,
            ...(e.fields ? { fields: e.fields } : {}),
          });
      } else if (e.kind === undefined) walk(v as Record<string, unknown>, [...path, k]);
    }
  };
  walk(BRIDGE as unknown as Record<string, unknown>, []);
}
const OPS = new Map(operations().map((op) => [op.tag, op]));

/**
 * The reads (docs/renderer-design.md §1.5): retried at most twice, 100 ms apart, only when the invoke was rejected.
 * An `{ error }` answer is main's answer and is not retried; a write is never retried.
 */
const READ_TAGS = [
  'term:list',
  'term:sleepState',
  'term:ctxDefault',
  'term:image',
  'codexHook:status',
  'agents:list',
  'agents:named',
  'projects:list',
  'projects:presets',
  'projects:orcaHas',
  'projects:canCopy',
  'projects:isCopy',
  'projects:canHistory',
  'projects:rail',
  'project:info',
  'trust:look',
  'layout:get',
  'plugins:list',
  'settings:get',
  'apikey:get',
  'link:has',
  'prefs:get',
  'settings:first',
] as const satisfies readonly Tag[];
export const READS: ReadonlySet<string> = new Set(READ_TAGS);
/** `term:list` with `open: true` starts the tabs of the file again: a command, never retried. */
const isRead = (tag: string, payload: unknown): boolean =>
  READS.has(tag) &&
  !(tag === 'term:list' && typeof payload === 'object' && payload !== null && (payload as { open?: unknown }).open);

/**
 * The calls of each channel that have not answered yet, per bridge (a test's fake bridge has its own), and who waits
 * for an answer. A call counts from its first try to its last answer: a read between its retries is still out.
 */
type Outstanding = { readonly out: Map<string, number>; readonly settled: Map<string, Set<() => void>> };
const OUT = new WeakMap<KermachBridge, Outstanding>();
const of = (bridge: KermachBridge): Outstanding => {
  let o = OUT.get(bridge);
  if (!o) OUT.set(bridge, (o = { out: new Map(), settled: new Map() }));
  return o;
};
/** How many calls of `tag` are out now on this bridge. */
export const pending = (bridge: KermachBridge, tag: string): number => of(bridge).out.get(tag) ?? 0;
/** Run `fn` once, when no call of `tag` is out any more on this bridge (at once if none is). */
export const whenSettled = (bridge: KermachBridge, tag: string, fn: () => void): void => {
  if (!pending(bridge, tag)) return fn();
  const { settled } = of(bridge);
  let s = settled.get(tag);
  if (!s) settled.set(tag, (s = new Set()));
  s.add(fn);
};
const start = (bridge: KermachBridge, tag: string): void => void of(bridge).out.set(tag, pending(bridge, tag) + 1);
const done = (bridge: KermachBridge, tag: string): void => {
  const { out, settled } = of(bridge);
  const n = pending(bridge, tag) - 1;
  if (n > 0) return void out.set(tag, n);
  out.delete(tag);
  const s = settled.get(tag);
  settled.delete(tag);
  if (s) for (const fn of s) fn();
};

/** The arguments of the member for a payload: its fields, the positional tuple, the one argument, or none. */
const argsOf = (tag: string, m: Member, payload: unknown): unknown[] => {
  // The preload's member takes the plugin command's arguments one by one and makes the array of the payload itself.
  if (m.kind === 'plugin.call') {
    const [id, cmd, args] = payload as PayloadOf<'plugin:call'>;
    return [id, cmd, ...args];
  }
  if (m.fields) return m.fields.map((f) => (payload as Record<string, unknown> | undefined)?.[f]);
  const form = OPS.get(tag)?.args;
  if (form === 'none') return [];
  if (form === 'positional') return Array.isArray(payload) ? payload : [];
  return [payload];
};

type Trust = NonNullable<ReturnType<KermachBridge['trust']['claim']>>;
/**
 * The members each bridge gives once (contract/bridge.ts `claim`), as the page has taken them; a window has one bridge. They are
 * kept in plain variables and called by their names: a method of a Map or of a list may have been put there by a plugin, and it
 * would get the functions.
 */
type Claimed = { readonly bridge: KermachBridge; readonly trust: Trust; readonly before: Claimed | null };
let claimed: Claimed | null = null;
const claimedOf = (bridge: KermachBridge): Trust | null => {
  for (let c = claimed; c; c = c.before) if (c.bridge === bridge) return c.trust;
  return null;
};
/** Takes them, before the plugins load: whoever asks the bridge after it gets none. */
export const claim = (bridge: KermachBridge): void => {
  const trust = claimedOf(bridge) ? null : bridge.trust.claim();
  if (trust) claimed = { bridge, trust, before: claimed };
};
const callTrust = async (bridge: KermachBridge, tag: string, payload: unknown): Promise<unknown> => {
  const trust = claimedOf(bridge);
  if (!trust) throw new Error(`the bridge has no ${tag}`);
  if (tag === 'trust:look') {
    const asked = payload as PayloadOf<'trust:look'> | undefined;
    return asked?.length ? trust.look(asked[0]) : trust.look();
  }
  const said = payload as PayloadOf<'trust:answer'>;
  return trust.answer(said[0], said[1]);
};

/** The raw call of a channel's member: what the bridge answers, unlifted. Not for a sync read (no sendSync here). */
export const callRaw = (bridge: KermachBridge, tag: string, payload: unknown): Promise<unknown> => {
  if (tag === 'trust:look' || tag === 'trust:answer') return callTrust(bridge, tag, payload);
  const m = MEMBERS.get(tag);
  if (!m) return Promise.reject(new Error(`no member of the bridge invokes or sends ${tag}`));
  let fn: unknown = bridge;
  for (const k of m.path) fn = (fn as Record<string, unknown> | undefined)?.[k];
  if (typeof fn !== 'function') return Promise.reject(new Error(`the bridge has no ${m.path.join('.')}`));
  try {
    return Promise.resolve((fn as (...a: unknown[]) => unknown)(...argsOf(tag, m, payload)));
  } catch (e) {
    return Promise.reject(e);
  }
};

/** Runs a call of `tag` made past `call` (raw.ts), counted as one that is out until it has answered. */
export const counted = async <A>(bridge: KermachBridge, tag: Tag, run: () => Promise<A>): Promise<A> => {
  start(bridge, tag);
  try {
    return await run();
  } finally {
    done(bridge, tag);
  }
};

/**
 * One call of a channel, lifted: the value, or `Denied`, or `IpcError`. A read whose invoke was rejected is tried
 * twice more, 100 ms apart.
 */
export const call = <T extends Tag>(
  bridge: KermachBridge,
  tag: T,
  payload: PayloadOf<T>,
): Effect.Effect<LiftedSuccess<AnswerOf<T>>, Denied | IpcError> => {
  const op = OPS.get(tag);
  const once = Effect.tryPromise({
    try: () => callRaw(bridge, tag, payload) as Promise<AnswerOf<T>>,
    catch: (e) => new IpcError({ channel: tag, reason: 'rejected', message: String(e) }),
  });
  const tried = isRead(tag, payload)
    ? once.pipe(
        Effect.retry({
          schedule: Schedule.spaced('100 millis'),
          times: 2,
          while: (e) => e.reason === 'rejected',
        }),
      )
    : once;
  // Counted around every try, so `pending` stays above 0 between the retries of a read.
  return Effect.acquireUseRelease(
    Effect.sync(() => start(bridge, tag)),
    () => tried,
    () => Effect.sync(() => done(bridge, tag)),
  ).pipe(Effect.flatMap((answer) => (op ? liftAnswer(tag, op.success, answer) : Effect.succeed(answer as never))));
};
