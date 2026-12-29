// Where the rows of the list of tabs stand, so that no row jumps under the hand (plan 1.5.0 §4.3 point 5):
// - a row goes to "Needs you" at once, and to another group when the new state has held for a second;
// - while the pointer moves over the list, and for a second after, nothing moves;
// - the row of the open tab does not move because the person looks at it, only when its state changes.
// Inside a group the order is the person's own: it is the order of the strip, and nothing here changes it.
import { Schema } from 'effect';
import type { Need } from '../../../../main/tab-need.ts';
import { groupOf, type RowFacts } from './tab-words.ts';

/** How long a state holds before its row moves, and how long the list stands still after the pointer, in ms. */
export const HOLD_MS = 1000;

const Group = Schema.Literals(['you', 'work', 'quiet']);
export const Place = Schema.Struct({
  group: Group,
  /** The state the row came here with, kept until it moves: the open tab moves only when its state is another one. */
  state: Schema.String,
  /** The group it will go to, and since when it wants to; none when it stands where it belongs. */
  to: Schema.optional(Group),
  since: Schema.optional(Schema.Finite),
});
export type Place = typeof Place.Type;
export const Places = Schema.Record(Schema.String, Place);
export type Places = typeof Places.Type;

export type PlacedTab = RowFacts & { readonly sid: string };

/** What changes by itself and not because the person opened the tab. */
const stateKey = (x: RowFacts): string =>
  [x.state, x.failed && 'failed', x.connecting && 'connecting', x.alive === false && 'ended', x.hushed && 'hushed']
    .filter(Boolean)
    .join(' ');

/** One row: where it stands now, and in how many ms to look again (0: no need). */
const settleOne = (
  old: Place | undefined,
  x: PlacedTab,
  { now, open, stillUntil }: { readonly now: number; readonly open: string; readonly stillUntil: number },
): readonly [Place, number] => {
  const group: Need = groupOf(x);
  const state = stateKey(x);
  if (!old || old.group === group) return [{ group, state }, 0];
  // It was only looked at: it stays until its state changes or another tab is opened.
  if (x.sid === open && old.state === state) return [{ group: old.group, state }, 0];
  const since = old.to === group && old.since !== undefined ? old.since : now;
  const due = Math.max(stillUntil, group === 'you' ? now : since + HOLD_MS);
  return due <= now ? [{ group, state }, 0] : [{ group: old.group, state: old.state, to: group, since }, due - now];
};

/**
 * The places after a change of the tabs, of the open tab or of the clock. `again`: in how many ms to ask once more, 0 when
 * nothing waits. `stillUntil`: until then the pointer keeps the list still.
 */
export const settle = (
  old: Places,
  tabs: readonly PlacedTab[],
  at: { readonly now: number; readonly open: string; readonly stillUntil: number },
): { readonly places: Places; readonly again: number } => {
  const places: Record<string, Place> = {};
  let again = 0;
  for (const x of tabs) {
    const [place, wait] = settleOne(old[x.sid], x, at);
    places[x.sid] = place;
    if (wait > 0) again = again ? Math.min(again, wait) : wait;
  }
  return { places, again };
};

/** Whether two sets of places draw the same list. */
export const samePlaces = (a: Places, b: Places): boolean => {
  const sids = Object.keys(a);
  return (
    sids.length === Object.keys(b).length &&
    sids.every((sid) => {
      const [x, y] = [a[sid], b[sid]];
      return !!x && !!y && x.group === y.group && x.state === y.state && x.to === y.to && x.since === y.since;
    })
  );
};
