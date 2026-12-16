// The list of the projects window (docs/renderer-inventory.md W1, W2, W3, W5, W10, W14, W15, W20) on the new page: the
// page's own root component over the fake bridge, from the first read to what is drawn and what is asked of main.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectsFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { fakeRoot } from './legacy-page.mts';

const PICTURE = `data:image/png;base64,${'A'.repeat(40)}=`;
const project = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  name: `Name ${id}`,
  path: `D:\\work\\${id}`,
  color: '#3366cc',
  icon: 'folder',
  group: null,
  ...more,
});
const listOf = (projects: readonly unknown[], more: Record<string, unknown> = {}) => ({
  groups: [],
  projects,
  counts: {},
  agents: {},
  kinds: {},
  states: {},
  bg: {},
  collapsed: [],
  mode: 'list',
  section: 'all',
  ...more,
});

const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
type Page = {
  readonly fake: Fake;
  readonly all: (locator: Locator.Locator) => readonly TestHost.TestElement[];
  readonly one: (id: string) => TestHost.TestElement;
  readonly text: (locator: Locator.Locator) => readonly string[];
  readonly commits: () => number;
  /** Lets the page work for `ms` of real time, then until nothing is left to do. */
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the list of the projects window', () => {
  let root: ReturnType<typeof fakeRoot>;
  let win: EventTarget & Record<string, unknown>;
  let doc: EventTarget & { hidden: boolean };
  beforeEach(() => {
    root = fakeRoot();
    doc = Object.assign(new EventTarget(), { documentElement: root.el, title: '', hidden: false });
    win = new EventTarget() as typeof win;
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);
  });
  afterEach(() => void vi.unstubAllGlobals());

  /** Opens the projects page on the fake bridge. */
  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [] }),
      'settings:get': () => ({ uiZoom: 100, plugins: {}, agents: {} }),
      'projects:orcaHas': () => false,
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Projects');
      const page = yield* TestHost.mount(ProjectsFrame, {});
      const context = yield* Effect.context<TestHost.TestHost>();
      const { host } = yield* TestHost.TestHost;
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* sleep(ms);
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      const all = (locator: Locator.Locator) => page.all(locator) as readonly TestHost.TestElement[];
      return yield* use({
        fake,
        all,
        one: (id) => page.get(Locator.testId(id)) as TestHost.TestElement,
        text: (locator) => all(locator).map(Locator.textOf),
        commits: () => host.commits(),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('W3: a project with a picture shows it in its row (t1659)', async () => {
    await open({ 'projects:list': () => listOf([project('a', { image: PICTURE }), project('b')]) }, ({ all }) =>
      Effect.sync(() => {
        const rows = all(Locator.testId('projects.row'));
        expect(rows.map((r) => r.attrs['data-id'])).toEqual(['a', 'b']);
        expect(rows.map((r) => Locator.all(r, Locator.tag('img')).length)).toEqual([1, 0]);
        expect(all(Locator.tag('img'))[0]?.attrs['src']).toBe(PICTURE);
      }),
    );
  });

  it('W2: a burst of projects:changed is one question and one redraw (t63)', async () => {
    let n = 0;
    await open({ 'projects:list': () => listOf([project('a', { name: `Name ${n++}` })]) }, (page) =>
      Effect.gen(function* () {
        const asked = () => page.fake.calls.filter((c) => c.ch === 'projects:list').length;
        // The first event after a quiet goes out at once; what follows it in the pause is the burst.
        page.fake.fire('projects:changed');
        yield* page.wait();
        expect([asked(), page.text(Locator.className('n'))]).toEqual([2, ['Name 1']]);
        const drawn = page.commits();
        for (let i = 0; i < 5; i++) page.fake.fire('projects:changed');
        yield* page.wait(100);
        expect([asked(), page.commits() - drawn]).toEqual([2, 0]);
        yield* page.wait(300);
        expect([asked(), page.text(Locator.className('n')), page.commits() - drawn]).toEqual([3, ['Name 2'], 1]);
      }),
    );
  });
});
