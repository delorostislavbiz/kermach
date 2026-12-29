// The chosen tab comes into view within the redraw, as the legacy `revealActive` does it inside `render`
// (renderer/project-page.js:914, :1396-1424), not a frame later: a reveal that waits for a frame scrolls the list back
// after a wheel that came in between (the red of PR #261, run 50269471667). The body of the mount of the list runs here
// on nodes of nothing; `requestAnimationFrame` is counted and never runs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Queue, Stream } from 'effect';
import { Mount } from 'effect/ui';
import { reveal } from '../../renderer/next/src/project/reveal.ts';
import { ListRows } from '../../renderer/next/src/project/tab-places.ts';

type Rect = { left: number; right: number; top: number; bottom: number };
/** A list 60 high, with a chosen row at `at`, 96 high; `head`: the row is the first of its group, with a head of 24 over it. */
const boxOf = (at: number, head = false) => {
  const r = (lo: number, hi: number): Rect => ({ left: 0, right: 200, top: lo, bottom: hi });
  const box = {
    scrollTop: 0,
    getBoundingClientRect: () => r(0, 60),
    addEventListener: () => undefined,
    querySelector: () => chosen,
  };
  // The place of the row moves with the scroll, as on the screen.
  const chosen = {
    getBoundingClientRect: () => r(at - box.scrollTop, at + 96 - box.scrollTop),
    previousElementSibling: head
      ? {
          classList: { contains: (c: string) => c === 'grp' },
          getBoundingClientRect: () => r(at - 24 - box.scrollTop, at - box.scrollTop),
        }
      : null,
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
const mounted = (box: unknown, keys: readonly string[], look: (i: number) => void) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const queue = yield* Queue.unbounded<{ key: string; open: string; tabs: [] }>();
        yield* Effect.forkScoped(
          Mount.run(ListRows, {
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

describe('renderer/next: the chosen tab into view within the redraw (revealActive)', () => {
  it('reveal scrolls the list at once, with no frame', () => {
    const list = boxOf(100);
    reveal(list as never);
    expect([list.scrollTop, frames]).toEqual([100, 0]);
  });

  it('the first row of a group brings the head of its group with it', () => {
    const list = boxOf(100, true);
    reveal(list as never);
    // The head begins at 76; 6 px of air stay over it.
    expect([list.scrollTop, frames]).toEqual([70, 0]);
  });

  it('the list: its chosen row is in view when it mounts and when the key changes, with no frame', async () => {
    const box = boxOf(100);
    const seen: unknown[] = [];
    // The same key leaves the scroll of the person; another one brings the row into view.
    await mounted(box, ['b|2', 'b|2', 'a|2'], (i) => {
      seen.push([box.scrollTop, frames]);
      box.scrollTop = 0;
    });
    expect(seen).toEqual([
      [100, 0],
      [0, 0],
      [100, 0],
    ]);
  });
});
