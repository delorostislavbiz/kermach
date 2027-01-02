// Where the rows of the list of tabs stand, so that no row jumps under the hand (plan 1.5.0 §4.3 point 5):
// - a row goes to "Waiting for you" at once, and to another group when the new state has held for a second;
// - while the pointer moves over the list, and for a second after, nothing moves;
// - the row of the open tab does not move because the person looks at it, only when its state changes.
// Inside a group the order is the person's own: it is the order of the strip, and nothing here changes it.
// The mount of #list keeps the places and the clock of the words; the page keeps what it told last.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';
import type { Need } from '../../../../main/tab-need.ts';
import type { Bg, Pane } from './tabs.ts';
import { ageParts, groupOf, type RowFacts } from './tab-words.ts';
import { reveal } from './reveal.ts';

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

/** What the page knows of the rows: the group of each, and the time their words are said for (ms). */
export const Rows = Schema.Struct({ groups: Schema.Record(Schema.String, Group), now: Schema.Finite });
export type Rows = typeof Rows.Type;
export const NO_PLACES: Rows = { groups: {}, now: 0 };

/** A row: a tab with a pane, or one in the background. */
export type Row = { readonly pane: Pane } | { readonly back: Bg };
export type GroupName = Need | 'pages' | 'bg';
/**
 * The rows of the list from top to bottom, group by group; an empty group is not here. `panes` in the order of the tabs. A tab in
 * the background that needs the person stands in "Waiting for you", at the place it has among the others.
 */
export const inGroups = (
  panes: readonly Pane[],
  bg: readonly Bg[],
  { groups }: Rows,
): readonly { readonly g: GroupName; readonly rows: readonly Row[] }[] => {
  // A tab the mount has not seen yet stands where it belongs.
  const at = (x: PlacedTab) => groups[x.sid] ?? groupOf(x);
  const terms = panes.filter((p) => !p.page);
  const of = (g: Need): readonly Row[] => terms.filter((p) => at(p) === g).map((pane) => ({ pane }));
  const calls = bg.filter((x) => at(x) === 'you');
  const you = [
    ...terms.flatMap((pane, i) => (at(pane) === 'you' ? [{ i, row: { pane } }] : [])),
    ...calls.map((back) => ({ i: (back.after ?? terms.length) - 0.5, row: { back } })),
  ];
  return [
    { g: 'you' as const, rows: you.sort((a, b) => a.i - b.i).map(({ row }) => row) },
    { g: 'work' as const, rows: of('work') },
    { g: 'quiet' as const, rows: of('quiet') },
    { g: 'pages' as const, rows: panes.filter((p) => p.page).map((pane) => ({ pane })) },
    { g: 'bg' as const, rows: bg.filter((x) => at(x) !== 'you').map((back) => ({ back })) },
  ].filter(({ rows }) => rows.length > 0);
};

/** How many tabs the list has under "Waiting for you". */
export const needCount = (panes: readonly Pane[], bg: readonly Bg[], rows: Rows): number =>
  inGroups(panes, bg, rows).find(({ g }) => g === 'you')?.rows.length ?? 0;

export const sidOf = (r: Row): string => ('pane' in r ? r.pane.sid : r.back.sid);
/** The rows a person sees: of a folded group only the open tab. */
export const seenRows = (
  panes: readonly Pane[],
  bg: readonly Bg[],
  rows: Rows,
  folded: Readonly<Record<string, boolean>>,
  open: string,
): readonly Row[] =>
  inGroups(panes, bg, rows).flatMap(({ g, rows: all }) =>
    g !== 'you' && folded[g] ? all.filter((r) => 'pane' in r && r.pane.sid === open) : all,
  );

/** The head of a group as a place of the keys. */
export const headOf = (g: string): string => `grp ${g}`;
/** Where the arrows go, from the top: the rows a person sees, and the head of a folded group, because its rows are hidden. */
export const stopsOf = (...[panes, bg, rows, folded, open]: Parameters<typeof seenRows>): readonly string[] =>
  inGroups(panes, bg, rows).flatMap(({ g, rows: all }) => {
    const sids = all.map(sidOf);
    return g !== 'you' && folded[g] ? [headOf(g), ...sids.filter((sid) => sid === open)] : sids;
  });
/** The one place Tab goes to: where the arrows were last, else the open tab, else the first. */
export const stopOf = (stops: readonly string[], at: string, open: string): string =>
  [at, open].find((sid) => stops.includes(sid)) ?? stops[0] ?? '';
/** The place an arrow, Home or End goes to, '' none: the list has two ends and does not go round. */
export const rowBy = (stops: readonly string[], from: string, key: string): string => {
  const i = stops.indexOf(from);
  const to = key === 'Home' ? 0 : key === 'End' ? stops.length - 1 : i < 0 ? 0 : i + (key === 'ArrowDown' ? 1 : -1);
  return stops[to] ?? '';
};

const Flag = Schema.optional(Schema.Boolean);
const Fact = Schema.Struct({
  sid: Schema.String,
  state: Schema.String,
  alive: Flag,
  connecting: Flag,
  failed: Flag,
  unseen: Flag,
  hushed: Flag,
  asks: Flag,
  stateAt: Schema.optional(Schema.String),
});
/** What the mount reads of a tab: a pane, or a tab in the background. */
export const factOf = (x: PlacedTab): typeof Fact.Type => ({
  sid: x.sid,
  state: x.state,
  ...(x.alive === false ? { alive: false } : {}),
  ...(x.connecting ? { connecting: true } : {}),
  ...(x.failed ? { failed: true } : {}),
  ...(x.unseen ? { unseen: true } : {}),
  ...(x.hushed ? { hushed: true } : {}),
  ...(x.asks ? { asks: true } : {}),
  ...(x.stateAt ? { stateAt: x.stateAt } : {}),
});

/** How often the words are looked at again: the timer of the bottom line (bottom.ts). */
const CLOCK_MS = 15_000;

/**
 * #list: tells the groups of the rows and the time when the list has to be drawn anew, and nothing when it would say the same. It
 * brings the chosen row into view when it or the number of tabs changes (`key`), not on other redraws: a row that only changed its
 * group does not move the list.
 */
export const ListRows = Mount.makeStream(
  'ListRows',
  { args: { key: Schema.String, open: Schema.String, tabs: Schema.Array(Fact) } },
  (box: HTMLElement, first, changes) =>
    Stream.callback<Rows>((queue: Queue.Queue<Rows, Cause.Done>) =>
      Effect.gen(function* () {
        const signal = yield* Effect.abortSignal;
        let args = first;
        let places: Places = {};
        let stillUntil = 0;
        let later: ReturnType<typeof setTimeout> | undefined;
        let told = '';
        const look = (): void => {
          clearTimeout(later);
          const now = Date.now();
          const next = settle(places, args.tabs, { now, open: args.open, stillUntil });
          ({ places } = next);
          if (next.again) later = setTimeout(look, next.again);
          const groups = Object.fromEntries(Object.entries(places).map(([sid, p]) => [sid, p.group]));
          const says = JSON.stringify([groups, args.tabs.map((x) => ageParts(x.stateAt, now))]);
          if (says === told) return;
          told = says;
          Queue.offerUnsafe(queue, { groups, now });
        };
        const still = (): void => {
          stillUntil = Date.now() + HOLD_MS;
        };
        box.addEventListener('pointermove', still, { passive: true, signal });
        box.addEventListener('wheel', still, { passive: true, signal });
        reveal(box);
        look();
        const clock = setInterval(look, CLOCK_MS);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            clearInterval(clock);
            clearTimeout(later);
          }),
        );
        yield* changes.pipe(
          Stream.runForEach((next) =>
            Effect.sync(() => {
              const moved = next.key !== args.key;
              args = next;
              look();
              if (moved) reveal(box);
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
