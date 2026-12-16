// Dragging in the projects window (docs/renderer-inventory.md W8, t774, t803, t2155), from renderer/projects-page.js: a project onto
// the block of a group or onto a group in the column, and a group onto another one in the column, to its place.
// - Mouse events, not the HTML5 drag: on Windows that one runs a loop of the system, and no check of the window reaches it.
// - One stream of the page follows the mouse. It tells the page when a drag begins, what is under the pointer when that
//   changes, and how the drag ends; a move of the mouse alone says nothing, so the page is not drawn again for it. The ghost
//   under the cursor follows the mouse by itself (`Follow`).
// - A move under DRAG_MIN is a click. The click that ends a drag opens and collapses nothing.
// - Esc, the window that loses the focus, and a button released outside the window cancel a drag.
// What is dropped where is decided by the page (frame.ts); while the drag lasts it shows the list as it was at its beginning.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { NO_GROUP } from './feed.ts';

const DRAG_MIN = 4;
/** How long after the release the click that the browser makes of it is held back. */
const CLICK_MS = 80;

const Kind = Schema.Literals(['project', 'group']);
type Kind = typeof Kind.Type;
/** What is under the pointer: a block of the list or a row of the column, by the group's id or NO_GROUP. */
export const Over = Schema.Struct({ place: Schema.Literals(['list', 'side']), key: Schema.String });
export type Over = typeof Over.Type;

export const DragSays = UiSchema.TaggedEnum({
  /** The mouse went far enough with the button down: `x`, `y` is where it is now. */
  Began: { kind: Kind, id: Schema.String, x: Schema.Finite, y: Schema.Finite },
  Aimed: { over: Schema.NullOr(Over) },
  /** Released over `to`, or over nothing; null also when it was cancelled. */
  Ended: { to: Schema.NullOr(Over) },
});
export type DragSays = typeof DragSays.Type;

/** The press that may become a drag, and the drag itself. The page has one mouse, so this is one for the page. */
let press: {
  readonly kind: Kind;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Where the mouse was seen last: the wheel moves the list under it. */
  at: readonly [x: number, y: number];
  on: boolean;
  over: Over | null;
} | null = null;
/** A project is pressed or dragged: the arrows and Enter of the list wait. */
export const projectHeld = (): boolean => press?.kind === 'project';
/** Anything is pressed or dragged. */
export const held = (): boolean => press !== null;

const same = (a: Over | null, b: Over | null): boolean => a?.place === b?.place && a?.key === b?.key;

/** The drags of the page, from the first press to the last release. */
export const drags: Stream.Stream<DragSays> = Stream.callback<DragSays>((queue: Queue.Queue<DragSays, Cause.Done>) =>
  Effect.gen(function* () {
    const signal = yield* Effect.abortSignal;
    /** The click that ended a drag must not reach the page. After Esc this lasts until the button is released. */
    let deaf = false;
    const hearSoon = (): void => void setTimeout(() => (deaf = false), CLICK_MS);
    const say = (what: DragSays): void => void Queue.offerUnsafe(queue, what);

    /** Where the thing held would go from a point: a project into a block or a row of the column, a group to another's place. */
    const placeAt = (p: { readonly kind: Kind; readonly id: string }, x: number, y: number): Over | null => {
      const el = document.elementFromPoint(x, y);
      const item = el?.closest<HTMLElement>(p.kind === 'group' ? '#secList .si[data-gid]' : '#secList .si[data-drop]');
      if (item) {
        const key = item.dataset['gid'] || NO_GROUP;
        return p.kind === 'group' && key === p.id ? null : { place: 'side', key };
      }
      if (p.kind === 'group') return null;
      // "Pinned" has no key: a project is pinned by its menu.
      const key = el?.closest('#list .gcard')?.querySelector<HTMLElement>('.group[data-key]')?.dataset['key'];
      return key ? { place: 'list', key } : null;
    };
    const aim = (): void => {
      if (!press?.on) return;
      const over = placeAt(press, ...press.at);
      if (same(over, press.over)) return;
      press.over = over;
      say(DragSays.Aimed({ over }));
    };
    /** `release`: the mouse let go here; without it the drag is cancelled. */
    const end = (release?: MouseEvent): void => {
      const p = press;
      press = null;
      if (!p?.on) return;
      deaf = true;
      if (release || p.kind === 'group') hearSoon();
      say(DragSays.Ended({ to: release ? placeAt(p, release.clientX, release.clientY) : null }));
    };
    const on = <E extends Event>(name: string, run: (e: E) => void): void =>
      window.addEventListener(name, (e) => run(e as E), { capture: true, signal });

    on<MouseEvent>('mousedown', (e) => {
      const el = e.target as HTMLElement | null;
      const hold = (kind: Kind, id: string | undefined): void => {
        if (id) press = { kind, id, x: e.clientX, y: e.clientY, at: [e.clientX, e.clientY], on: false, over: null };
      };
      if (el?.closest?.('#secList')) {
        deaf = false;
        if (e.button === 0 && !el.closest('.more'))
          hold('group', el.closest<HTMLElement>('.si[data-gid]')?.dataset['gid']);
      } else if (el?.closest?.('#list')) {
        end();
        deaf = false;
        if (e.button === 0) hold('project', el.closest<HTMLElement>('.row, .tile')?.dataset['id']);
      }
    });
    on<MouseEvent>('mousemove', (e) => {
      if (!press) return;
      // The button was released outside the window, and the mouse came back.
      if (!(e.buttons & 1)) return end();
      if (!press.on) {
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_MIN) return;
        press.on = true;
        say(DragSays.Began({ kind: press.kind, id: press.id, x: e.clientX, y: e.clientY }));
      }
      press.at = [e.clientX, e.clientY];
      aim();
    });
    // The wheel moves the list under a still mouse: another block is under it.
    on('scroll', (e) => {
      if (press?.kind === 'project' && (e.target as HTMLElement | null)?.id === 'list') aim();
    });
    on<MouseEvent>('mouseup', (e) => {
      if (e.button !== 0) return;
      if (press) end(press.on ? e : undefined);
      else if (deaf) hearSoon();
    });
    window.addEventListener('blur', () => end(), { signal });
    on<KeyboardEvent>('keydown', (e) => {
      if (e.key !== 'Escape' || !press?.on) return;
      e.preventDefault();
      // Nobody else gets this Esc: not the search, not the column over the list.
      e.stopImmediatePropagation();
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
      }),
    );
  }),
);

/** The ghost keeps to the cursor, from the point where the drag began; the cursor of the whole page is a closed hand meanwhile. */
const Follow = Mount.make('Follow', { args: { x: Schema.Finite, y: Schema.Finite } }, (node: HTMLElement, { x, y }) =>
  Effect.gen(function* () {
    const signal = yield* Effect.abortSignal;
    const { body } = node.ownerDocument;
    const put = (left: number, top: number): void => {
      node.style.transform = `translate(${left + 12}px, ${top + 8}px)`;
    };
    put(x, y);
    body.classList.add('drag-on');
    window.addEventListener('mousemove', (e) => put(e.clientX, e.clientY), { capture: true, signal });
    yield* Effect.addFinalizer(() => Effect.sync(() => body.classList.remove('drag-on')));
    return Component.noop;
  }),
);
/** The name of what is carried, under the cursor. */
export const ghost = <M>(h: Html.H<M>, g: { readonly name: string; readonly x: number; readonly y: number }) =>
  h.div
    .key('ghost')
    .class('dghost')
    .onMount(Follow({ x: g.x, y: g.y }))
    .children(g.name);
