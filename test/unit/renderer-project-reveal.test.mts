// The chosen tab comes into view within the redraw, as the legacy `revealActive` and `tabFades` do it inside `render`
// (renderer/project-page.js:914, :1396-1424), not a frame later: a reveal that waits for a frame scrolls the strip back
// after a wheel that came in between (the red of PR #261, run 50269471667). The bodies of the mounts of the strip and of
// the list run here on nodes of nothing; `requestAnimationFrame` is counted and never runs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Queue, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { StripScroll } from '../../renderer/next/src/project/strip.ts';
import { reveal } from '../../renderer/next/src/project/reveal.ts';
import { ListRows } from '../../renderer/next/src/project/tab-places.ts';

type Rect = { left: number; right: number; top: number; bottom: number };
/** A box of the strip or the list, 60 wide (or high), with a chosen tab at `at` of 96. */
const boxOf = (across: boolean, at: number) => {
  const r = (lo: number, hi: number): Rect =>
    across ? { left: lo, right: hi, top: 0, bottom: 30 } : { left: 0, right: 200, top: lo, bottom: hi };
  const classes = new Set<string>();
  const box = {
    scrollLeft: 0,
    scrollTop: 0,
    scrollWidth: across ? 196 : 200,
    clientWidth: across ? 60 : 200,
    getBoundingClientRect: () => r(0, 60),
    addEventListener: () => undefined,
    classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) },
    querySelector: () => chosen,
    classes,
  };
  // The place of the tab moves with the scroll, as on the screen.
  const scroll = () => (across ? box.scrollLeft : box.scrollTop);
  const chosen = {
    getBoundingClientRect: () => r(at - scroll(), at + 96 - scroll()),
    previousElementSibling: null,
    classList: { contains: () => false },
  };
  return box;
};

let frames = 0;
beforeEach(() => {
  frames = 0;
  vi.stubGlobal('requestAnimationFrame', () => ++frames);
  vi.stubGlobal('window', { addEventListener: () => undefined });
});
afterEach(() => void vi.unstubAllGlobals());

/** Runs the mount on `box` with these args, then the later ones, each read before the next one comes. */
const mounted = (
  mount: typeof StripScroll | typeof ListRows,
  box: unknown,
  keys: readonly string[],
  look: (i: number) => void,
) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const queue = yield* Queue.unbounded<{ key: string; open: string; tabs: [] }>();
        yield* Effect.forkScoped(
          Mount.run(mount, {
            node: box,
            args: { key: keys[0], open: '', tabs: [] },
            changes: Stream.fromQueue(queue),
            send: () => Effect.void,
          }),
        );
        yield* Effect.yieldNow;
        look(0);
        for (let i = 1; i < keys.length; i++) {
          yield* Queue.offer(queue, { key: keys[i], open: '', tabs: [] });
          yield* Effect.yieldNow;
          look(i);
        }
      }),
    ),
  );

describe('renderer/next: the chosen tab into view within the redraw (P15, revealActive)', () => {
  it('reveal scrolls the strip and the list at once, with no frame', () => {
    const strip = boxOf(true, 100);
    reveal(strip as never, true);
    expect([strip.scrollLeft, frames]).toEqual([100, 0]);
    const list = boxOf(false, 100);
    reveal(list as never, false);
    expect([list.scrollTop, frames]).toEqual([100, 0]);
  });

  it('the strip: the chosen tab is in view and the edges fade when it mounts and when the key changes, with no frame', async () => {
    const box = boxOf(true, 100);
    const seen: unknown[] = [];
    // The same key leaves the scroll of the person and only redraws the edges; another one brings the tab into view.
    await mounted(StripScroll, box, ['b|2', 'b|2', 'a|2'], (i) => {
      seen.push([box.scrollLeft, [...box.classes].sort().join(' '), frames]);
      if (i === 1) box.scrollLeft = 0;
    });
    expect(seen).toEqual([
      [100, 'fade-e fade-s', 0],
      [100, 'fade-e fade-s', 0],
      [100, 'fade-e fade-s', 0],
    ]);
  });

  it('the list: its chosen row is in view when it mounts and when the key changes, with no frame', async () => {
    const box = boxOf(false, 100);
    const seen: unknown[] = [];
    await mounted(ListRows, box, ['b|2', 'a|2'], (i) => {
      seen.push([box.scrollTop, frames]);
      if (i === 0) box.scrollTop = 0;
    });
    expect(seen).toEqual([
      [100, 0],
      [100, 0],
    ]);
  });
});
