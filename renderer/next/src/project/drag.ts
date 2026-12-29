// Dragging tabs with the mouse (docs/renderer-inventory.md P20; t211, t408, d136), from renderer/project-page.js
// `dropAt`, `markAt`, `moveTab`, `endDrag`, `partUnder`, `dropInPart` and the edge roll (:1435-1612).
// - A tab is taken by its row in the list or its tab in the strip, not by its cross; both share one order (`moved`,
//   `term:reorder`). A move under DRAG_MIN is a click. The click that ends a drag neither chooses nor closes.
// - Mouse events of the window, not the HTML5 drag: on Windows that one runs a loop of the system (projects/drag.ts).
// - In a layout the tab can be dropped on a part: the part is lit, the tab goes there, the one there goes to its old
//   place. Gone over the parts and then out of its own box: the person changed their mind, the order does not change.
// - Esc, a lost focus of the window, a press with any button, a move without the left button and a release outside the
//   window cancel it. The place and the part are found again at the release, from its point.
// - Near the edge of its box the box scrolls, by a timer while the mouse stays there.
// One stream follows the mouse and tells the page where it is; the page keeps the drag in its model.
// The marks (`drag-src`, `ins-before`, `ins-after`, `.ldrop`) are drawn by the page from its model.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { UiSchema } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { partAt, placeOf, rects, type Layout } from './layout.ts';
import { paneCorners } from './layout-view.ts';

export const DRAG_MIN = 6;
/** How long after the end of a drag the click the browser makes of the release is held back. */
const CLICK_MS = 80;
/** The edge of a box where it scrolls, in px. */
const EDGE = 32;

/** Where a tab lands, as the rows tell it: before the tab `before`, or after the tab `after`; neither: at the end. */
export const Place = Schema.Struct({ before: Schema.NullOr(Schema.String), after: Schema.NullOr(Schema.String) });
export type Place = typeof Place.Type;
/**
 * What is under the mouse: the place in the box, whether the mouse is over the box, and the point over #panes in shares of
 * it (-1: #panes has no size). The page finds the part from its own layout (`partUnder`).
 */
export const Spot = Schema.Struct({ place: Place, over: Schema.Boolean, fx: Schema.Finite, fy: Schema.Finite });
export type Spot = typeof Spot.Type;
const Box = Schema.Literals(['list', 'tabs']);

export const TabDragSays = UiSchema.TaggedEnum({
  /** The mouse went far enough with the left button down. */
  Began: { sid: Schema.String },
  Aimed: { spot: Spot },
  /** Let go at `spot`; null: cancelled. */
  Ended: { spot: Schema.NullOr(Spot) },
});
export type TabDragSays = typeof TabDragSays.Type;

/** The drag in the model of the page: the place in the order of the strip, the part, and whether it went over the parts. */
export const Drag = Schema.Struct({
  sid: Schema.String,
  at: Schema.Finite,
  /** The row or the tab the line is drawn at. */
  place: Place,
  part: Schema.Finite,
  parted: Schema.Boolean,
});
export type Drag = typeof Drag.Type;

/** A row as `dropAt` sees it: its tab, its group, its place on the screen. */
export type Row = {
  readonly sid: string;
  readonly g: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

/**
 * Where a tab is let go among the visible rows of its box (`dropAt`): before the first row whose middle is past the point.
 * At the junction of two groups it is after the row above, so the tab stays in the group it is dropped in.
 */
export const placeAt = (rows: readonly Row[], x: number, y: number, across: boolean): Place => {
  const i = rows.findIndex((r) => (across ? x < r.left + r.width / 2 : y < r.top + r.height / 2));
  const before = rows[i - 1];
  if (i > 0 && before && rows[i]?.g !== before.g) return { before: null, after: before.sid };
  if (i >= 0) return { before: rows[i]?.sid ?? null, after: null };
  const last = rows.at(-1);
  return last ? { before: null, after: last.sid } : { before: null, after: null };
};

/** The index in the order of the strip that a place stands for (a place means before the tab with that index). */
export const indexOf = (keys: readonly string[], { before, after }: Place): number =>
  before !== null ? Math.max(0, keys.indexOf(before)) : after !== null ? keys.indexOf(after) + 1 : keys.length;

/** The part of the layout under the mouse (`partUnder`); -1: no layout, or not over the parts. */
const partOf = (lay: Layout | null, { fx, fy }: Spot): number => (lay ? partAt(lay.kind, lay.fr, fx, fy) : -1);

/** The mouse moved: the part under it, or the place in the box while it has not gone over the parts. */
export const aimed = (d: Drag, spot: Spot, keys: readonly string[], lay: Layout | null): Drag => {
  const part = partOf(lay, spot);
  if (part >= 0) return { ...d, part, parted: true };
  const parted = spot.over ? false : d.parted;
  return { ...d, part: -1, parted, ...(parted ? {} : { at: indexOf(keys, spot.place), place: spot.place }) };
};

/** What a release does: a part takes the tab, the tab moves to its place, or nothing. */
export const ended = (
  d: Drag,
  spot: Spot,
  keys: readonly string[],
  lay: Layout | null,
): { readonly drop: 'part'; readonly j: number } | { readonly drop: 'move'; readonly at: number } | null => {
  const j = partOf(lay, spot);
  if (j >= 0) return { drop: 'part', j };
  const parted = spot.over ? false : d.parted;
  return parted ? null : { drop: 'move', at: indexOf(keys, spot.place) };
};

/** The marks of a drag (`markAt`, `drag-src`): the tab carried, and the line before one tab or after the last. */
export type Marks = { readonly src: string; readonly before: string; readonly after: string };
export const NO_MARKS: Marks = { src: '', before: '', after: '' };
export const marksOf = (d: Drag | null): Marks => {
  if (!d) return NO_MARKS;
  if (d.part >= 0 || d.parted || d.at < 0) return { ...NO_MARKS, src: d.sid };
  return { src: d.sid, before: d.place.before ?? '', after: d.place.after ?? '' };
};
/** The classes a row or a tab takes from the marks. */
export const markClasses = (m: Marks | undefined, sid: string) => [
  m?.src === sid && 'drag-src',
  m?.before === sid && 'ins-before',
  m?.after === sid && 'ins-after',
];

/** The lit part where the tab will land (`markPart`). */
export const ldrop = <M>(h: Html.H<M>, lay: Layout | null, d: Drag | null) => {
  const r = lay && d && d.part >= 0 ? rects(lay.kind, lay.fr)[d.part] : undefined;
  return r
    ? [
        h.div
          .key('ldrop')
          .class('ldrop')
          .attr('data-part', String(d?.part))
          .style({ ...placeOf(r, 0), ...paneCorners(lay, d?.part ?? -1) }),
      ]
    : [];
};

/** The press that may become a drag. The page has one mouse, so this is one for the page. */
let press: {
  readonly sid: string;
  readonly box: typeof Box.Type;
  readonly x: number;
  readonly y: number;
  on: boolean;
} | null = null;
/** The drags of the tabs, from the first press to the last release. */
export const tabDrags: Stream.Stream<TabDragSays> = Stream.callback<TabDragSays>(
  (queue: Queue.Queue<TabDragSays, Cause.Done>) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      let deaf = false;
      let roll: { readonly el: HTMLElement; readonly across: boolean; readonly by: number } | null = null;
      let timer = 0;
      const say = (what: TabDragSays): void => void Queue.offerUnsafe(queue, what);
      const boxOf = (box: typeof Box.Type): HTMLElement | null => document.getElementById(box);
      const inside = (e: MouseEvent, el: HTMLElement | null): boolean => {
        const r = el?.getBoundingClientRect();
        return !!r && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
      };
      /** The point over #panes, in shares of it. */
      const shares = (e: MouseEvent): { fx: number; fy: number } => {
        const r = document.getElementById('panes')?.getBoundingClientRect();
        if (!r || !r.width || !r.height) return { fx: -1, fy: -1 };
        return { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height };
      };
      const spotOf = (e: MouseEvent, box: typeof Box.Type): Spot => {
        const el = boxOf(box);
        const all = el ? Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-sid]')) : [];
        // A row moves inside its own group: the group says the state of the tab, not a wish of the person.
        const g = all.find((r) => r.dataset['sid'] === press?.sid)?.dataset['g'];
        const rows: Row[] = [];
        for (const r of all) {
          // A row of a folded group is not on the screen (t2108).
          if (!r.offsetParent || r.dataset['g'] !== g) continue;
          const b = r.getBoundingClientRect();
          rows.push({
            sid: r.dataset['sid'] ?? '',
            g: r.dataset['g'] ?? '',
            left: b.left,
            top: b.top,
            width: b.width,
            height: b.height,
          });
        }
        return { place: placeAt(rows, e.clientX, e.clientY, box === 'tabs'), over: inside(e, el), ...shares(e) };
      };
      const stopRoll = (): void => {
        if (timer) clearInterval(timer);
        timer = 0;
        roll = null;
      };
      /** Near an edge of its box the box scrolls, and goes on by a timer while the mouse stays there (d136). */
      const edge = (e: MouseEvent, box: typeof Box.Type): void => {
        const el = boxOf(box);
        if (!el || !inside(e, el)) return stopRoll();
        const across = box === 'tabs';
        const r = el.getBoundingClientRect();
        const p = across ? e.clientX : e.clientY;
        const lo = (across ? r.left : r.top) + EDGE;
        const hi = (across ? r.right : r.bottom) - EDGE;
        const by = Math.round(p < lo ? -(lo - p) / 2 : p > hi ? (p - hi) / 2 : 0);
        if (by) el[across ? 'scrollLeft' : 'scrollTop'] += by;
        if (!by) return stopRoll();
        roll = { el, across, by };
        if (!timer)
          timer = window.setInterval(() => {
            if (!roll || !press?.on) return stopRoll();
            roll.el[roll.across ? 'scrollLeft' : 'scrollTop'] += roll.by;
          }, 30);
      };
      /** `release`: let go here; without it the drag is cancelled. */
      const end = (release?: MouseEvent): void => {
        const p = press;
        press = null;
        stopRoll();
        if (!p?.on) return;
        document.body.classList.remove('dragging');
        deaf = true;
        setTimeout(() => (deaf = false), CLICK_MS);
        const out =
          !release ||
          release.clientX < 0 ||
          release.clientY < 0 ||
          release.clientX >= window.innerWidth ||
          release.clientY >= window.innerHeight;
        say(TabDragSays.Ended({ spot: out ? null : spotOf(release, p.box) }));
      };
      const on = <E extends Event>(name: string, run: (e: E) => void): void =>
        window.addEventListener(name, (e) => run(e as E), { capture: true, signal });

      on<MouseEvent>('mousedown', (e) => {
        // The release before may have been outside the window: a new press, with any button, cancels that drag.
        if (press?.on) end();
        press = null;
        if (e.button !== 0) return;
        const t = e.target as HTMLElement | null;
        const el = t?.closest?.<HTMLElement>('#list .term, #tabs .tab');
        const sid = el?.dataset['sid'];
        if (!el || !sid || t?.closest?.('[data-close]')) return;
        press = { sid, box: el.closest('#tabs') ? 'tabs' : 'list', x: e.clientX, y: e.clientY, on: false };
      });
      on<MouseEvent>('mousemove', (e) => {
        if (!press) return;
        // The button was let go outside the window, and the mouse came back: cancelled at once.
        if (!(e.buttons & 1)) return end();
        if (!press.on) {
          if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_MIN) return;
          press.on = true;
          document.body.classList.add('dragging');
          say(TabDragSays.Began({ sid: press.sid }));
        }
        edge(e, press.box);
        say(TabDragSays.Aimed({ spot: spotOf(e, press.box) }));
      });
      on<MouseEvent>('mouseup', (e) => {
        if (e.button === 0) end(e);
      });
      window.addEventListener('blur', () => end(), { signal });
      on<KeyboardEvent>('keydown', (e) => {
        if (e.key !== 'Escape' || !press?.on) return;
        e.preventDefault();
        e.stopPropagation();
        end();
      });
      on('click', (e) => {
        if (!deaf) return;
        e.stopPropagation();
        e.preventDefault();
      });
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          press = null;
          stopRoll();
        }),
      );
    }),
);
