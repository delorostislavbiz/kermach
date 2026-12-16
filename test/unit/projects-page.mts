// The projects page over the fake bridge, for the tests of the search, the keys and the opening (S5 PR 8): the page's own root
// component on Effect's TestHost, with the fake source of document events (TestGlobalEvents), so a test presses a key as
// the browser would. `window` and `document` are made-up targets: the page listens to the real ones with its own streams
// (the count of a click, the time of the window), and a test fires on them.
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { vi } from 'vite-plus/test';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectsFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { fakeRoot } from './legacy-page.mts';

export const project = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  name: `Name ${id}`,
  path: `D:\\work\\${id}`,
  color: '#3366cc',
  icon: 'folder',
  group: null,
  ...more,
});
export const listOf = (projects: readonly unknown[], more: Record<string, unknown> = {}) => ({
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
/** The key a test presses: what the page's handlers read of it. */
export type Press = {
  readonly key: string;
  readonly code?: string;
  readonly ctrl?: boolean;
  readonly meta?: boolean;
  readonly alt?: boolean;
  readonly shift?: boolean;
};
export type Page = {
  readonly fake: Fake;
  readonly all: (locator: Locator.Locator) => readonly TestHost.TestElement[];
  readonly one: (id: string) => TestHost.TestElement;
  readonly text: (locator: Locator.Locator) => readonly string[];
  readonly click: (id: string) => Effect.Effect<void>;
  /** A click on a project's row, as the browser makes it: the window sees the press first, with the number of the click. */
  readonly clickRow: (id: string, detail?: number) => Effect.Effect<void>;
  /** Types into the search field. */
  readonly type: (value: string) => Effect.Effect<void>;
  /** Presses a key on the field (`on: 'field'`) or on the document; says whether the page cancelled what the browser does with it. */
  readonly press: (key: Press, on?: 'field' | 'document') => Effect.Effect<boolean>;
  readonly wait: (ms?: number) => Effect.Effect<void>;
  /** The ids of the rows and tiles that have the class `kb`. */
  readonly selected: () => readonly (string | undefined)[];
  /** The ids of the rows and tiles on the page, in the order of the page. */
  readonly ids: () => readonly (string | undefined)[];
  readonly win: EventTarget;
  /** The work of the elements (`onMount`), which a test answers for: its body does not run here. */
  readonly mounts: () => readonly TestHost.TestMount[];
};

/** Opens the projects page on the fake bridge; `use` works with it while it is open. */
export const openPage = <A,>(
  handlers: Record<string, FakeHandler>,
  use: (page: Page) => Effect.Effect<A>,
  { win, doc }: { win: EventTarget; doc: EventTarget },
) => {
  const fake = makeFake({
    'settings:first': () => ({ look: null, dict: null, tabIcons: [] }),
    'settings:get': () => ({ uiZoom: 100, plugins: {}, agents: {} }),
    'projects:orcaHas': () => false,
    ...handlers,
  });
  doc;
  const program = Effect.gen(function* () {
    yield* startShell('Projects');
    const page = yield* TestHost.mount(ProjectsFrame, {});
    const { host } = yield* TestHost.TestHost;
    const context = yield* Effect.context<TestHost.TestHost | TestGlobalEvents.TestGlobalEvents>();
    const wait = (ms = 20) =>
      Effect.gen(function* () {
        yield* sleep(ms);
        yield* TestHost.settle;
      }).pipe(Effect.orDie, Effect.provideContext(context));
    yield* wait();
    const all = (locator: Locator.Locator) => page.all(locator) as readonly TestHost.TestElement[];
    const one = (id: string) => page.get(Locator.testId(id)) as TestHost.TestElement;
    const rows = () => all(Locator.testId('projects.row'));
    return yield* use({
      fake,
      all,
      one,
      win,
      mounts: host.mounts,
      text: (locator) => all(locator).map(Locator.textOf),
      click: (id) =>
        Effect.suspend(() => {
          Locator.fire(one(id), 'click', {});
          return wait();
        }),
      clickRow: (id, detail = 1) =>
        Effect.suspend(() => {
          const row = rows().find((r) => r.attrs['data-id'] === id) as TestHost.TestElement;
          win.dispatchEvent(Object.assign(new Event('click'), { detail }));
          Locator.fire(row, 'click', {});
          return wait();
        }),
      type: (value) =>
        Effect.suspend(() => {
          Locator.fire(one('projects.search'), 'input', { value, composing: false, inputType: 'insertText' });
          return wait();
        }),
      press: (key, on = 'field') =>
        Effect.gen(function* () {
          const payload = {
            key: key.key,
            code: key.code ?? key.key,
            ctrl: key.ctrl ?? false,
            meta: key.meta ?? false,
            alt: key.alt ?? false,
            shift: key.shift ?? false,
            editable: on === 'field',
          };
          let cancelled = false;
          if (on === 'field') Locator.fire(one('projects.search'), 'keydown', payload);
          cancelled = yield* TestGlobalEvents.fire('document', 'keydown', payload).pipe(Effect.provideContext(context));
          yield* wait();
          return cancelled;
        }),
      wait,
      selected: () =>
        rows()
          .filter((r) => / kb\b|\bkb /.test(` ${r.attrs['class']} `))
          .map((r) => r.attrs['data-id']),
      ids: () => rows().map((r) => r.attrs['data-id']),
    });
  });
  const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
  return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
};

/** The globals a page reads: its `<html>`, `document` and `window` as targets of events. */
export const stubPage = () => {
  const root = fakeRoot();
  const doc = Object.assign(new EventTarget(), { documentElement: root.el, title: '', hidden: false });
  const query = Object.defineProperty(new EventTarget(), 'matches', { get: () => true });
  const win = Object.assign(new EventTarget(), { matchMedia: () => query });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  return { root, doc, win };
};
