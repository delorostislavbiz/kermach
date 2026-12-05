// The tests of the rules of sleep, waking and warm were written when a tab had the flags `ready`, `sleep`, `killed`
// and the queue `wakeQ` (before plan 03 S7.7). Their cases and their expectations stay as they were written: this
// helper turns the flags of a fixture into the stage of the life of the tab, and the stage in a patch of a rule back
// into the flags that changed.
import { RUNNING, STARTING, acting, heldOf, type Life, type Live } from '../../../daemon/next/core/life.ts';

export interface OldFlags {
  ready?: boolean;
  sleep?: '' | 'going' | 'asleep';
  wakeQ?: readonly string[] | null;
  killed?: boolean;
}
/** A fixture written with the flags. */
export type Old<T> = Partial<T> & OldFlags;

export const lifeOf = (f: OldFlags = {}): Life => {
  const q = f.wakeQ ?? null;
  const live: Live =
    f.ready === false
      ? STARTING
      : f.sleep === 'going'
        ? { _tag: 'falling', held: q }
        : f.sleep === 'asleep'
          ? { _tag: 'asleep', held: q }
          : q
            ? { _tag: 'waking', held: q }
            : RUNNING;
  return f.killed ? { _tag: 'closing', from: live } : live;
};

/** The flags of a stage. */
export const flagsOf = (life: Life): Required<OldFlags> => {
  const a = acting(life);
  return {
    ready: a._tag !== 'starting',
    sleep: a._tag === 'falling' ? 'going' : a._tag === 'asleep' ? 'asleep' : '',
    wakeQ: heldOf(life),
    killed: life._tag === 'closing',
  };
};

/** A fixture with the flags → the tab a rule reads. */
export const withLife = <T extends object>(o: T): any => {
  const { ready, sleep, wakeQ, killed, ...rest } = o as T & OldFlags;
  return { ...rest, life: lifeOf({ ready: ready ?? true, sleep, wakeQ, killed }) };
};

/** The patch of a rule with `life` written as the flags that changed against the stage before. */
export const oldPatch = (before: Life, patch: Record<string, unknown>): Record<string, unknown> => {
  if (!('life' in patch)) return patch;
  const { life, ...rest } = patch;
  const was = flagsOf(before);
  const now = flagsOf(life as Life);
  const out: Record<string, unknown> = { ...rest };
  for (const k of ['ready', 'sleep', 'wakeQ', 'killed'] as const)
    if (JSON.stringify(was[k]) !== JSON.stringify(now[k])) out[k] = now[k];
  return out;
};

/** A rule whose first argument is the tab: its patch comes back in the old flags. */
export const old =
  <T extends { life: Life }, A extends unknown[], S extends { patch: object; actions: readonly unknown[] }>(
    rule: (t: T, ...a: A) => S,
  ) =>
  (t: T, ...a: A): { patch: any; actions: S['actions'] } => {
    const step = rule(t, ...a);
    return { ...step, patch: oldPatch(t.life, step.patch as Record<string, unknown>) };
  };
