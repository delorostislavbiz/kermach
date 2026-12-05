// The names of the edges of the life of a tab (core/life.ts), for the ratchet: `<stage> + <event>`.
// A stage with held input is written `+q`; `Rest` is two events — nothing left (`Rest:null`) or something
// (`Rest:some`). Types only from the core: this file is loaded before the core may be wrapped.
import type { Life, LifeEvent } from '../daemon/next/core/life.ts';

export const stageName = (life: Life): string => {
  if (life._tag === 'closing') {
    const from = stageName(life.from);
    return from.endsWith('+q') ? `closing(${from.slice(0, -2)})+q` : `closing(${from})`;
  }
  return 'held' in life && life.held ? `${life._tag}+q` : life._tag;
};

export const eventName = (ev: LifeEvent): string =>
  ev._tag === 'Rest' ? (ev.held ? 'Rest:some' : 'Rest:null') : ev._tag;

export const edgeName = (life: Life, ev: LifeEvent): string => `${stageName(life)} + ${eventName(ev)}`;

const LIVE: readonly Life[] = [
  { _tag: 'starting' },
  { _tag: 'running' },
  { _tag: 'falling', held: null },
  { _tag: 'falling', held: ['x'] },
  { _tag: 'asleep', held: null },
  { _tag: 'asleep', held: ['x'] },
  { _tag: 'waking', held: ['x'] },
];

/** Every stage a tab can be in. In `exited` one event is legal: a late end (D-007). */
export const STAGES: readonly Life[] = [
  ...LIVE,
  ...LIVE.map((from) => ({ _tag: 'closing', from }) as Life),
  { _tag: 'exited', code: 0, state: 'exited' },
];

export const EVENTS: readonly LifeEvent[] = [
  { _tag: 'PidKnown' },
  { _tag: 'Fall' },
  { _tag: 'SleepCancelled' },
  { _tag: 'Slept' },
  { _tag: 'Hold', piece: 'y' },
  { _tag: 'Wake' },
  { _tag: 'WakeFailed' },
  { _tag: 'Rest', held: null },
  { _tag: 'Rest', held: ['z'] },
  { _tag: 'Kill' },
  { _tag: 'End', code: 0, state: 'exited' },
];
