// The search, the keys, the opening of a project and the zoom of the projects window (docs/renderer-inventory.md W4, W9, W19; the
// keys of §7.1 Ctrl+K, Esc in the search, the arrows, Enter, Ctrl with plus, minus and 0) on the new page: the page's own root
// component over the fake bridge.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

describe('renderer/next: the opening of a project (W9)', () => {
  let win: EventTarget;
  let doc: EventTarget;
  beforeEach(() => {
    ({ win, doc } = stubPage());
  });
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Parameters<typeof openPage>[0], use: (page: Page) => Effect.Effect<A>) =>
    openPage(handlers, use, { win, doc });
  const opened = (page: Page) => page.fake.calls.filter((c) => c.ch === 'projects:open').map((c) => c.args);

  it('W9: a click opens the project; the second click of a double click opens nothing (t2168)', async () => {
    const handlers = {
      'projects:list': () => listOf([project('a'), project('b')]),
      'projects:open': () => ({ ok: true }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.clickRow('a', 1);
        expect(opened(page)).toEqual([['a']]);
        // The first click opened it; the row under the pointer may have changed after a redraw, so the second opens nothing.
        yield* page.clickRow('a', 2);
        expect(opened(page)).toEqual([['a']]);
        // A third quick click is a click of the same series.
        yield* page.clickRow('b', 3);
        expect(opened(page)).toEqual([['a']]);
        // The next click that is a new one opens again.
        yield* page.clickRow('b', 1);
        expect(opened(page)).toEqual([['a'], ['b']]);
      }),
    );
  });
});
