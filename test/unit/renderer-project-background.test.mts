// The tabs in the background on the new project page (docs/renderer-inventory.md P23, the menu row N5; m05 S7, request
// 12), over the fake bridge, against the group "In background" of renderer/project-page.js `render` (:891-898) and its
// click (:2187-2190). The button "in background: N" with its list went with 1.5.0 (D-100): the group is what is left; and the "looked at" mark the page sends (P24, `markSeen`, :80-90, :851). The whole of it with a live daemon is test/smoke/term-next.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { stubPage } from './projects-page.mts';

const tab = (sid: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title: sid,
  alive: true,
  ...more,
});
const SIZE = { cols: 120, rows: 40 };
const OK = () => ({ ok: true });

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The tabs that are not in the background, in the order of the list. */
  readonly shown: () => readonly string[];
  /** The rows of the group "In background" on the left, and the text of its head. */
  readonly bgRows: () => readonly string[];
  readonly bgHead: () => string;
  /** A click on the row of a tab in the background. */
  readonly bring: (sid: string) => Effect.Effect<void>;
  /** The island of a tab tells the page something. */
  readonly tells: (sid: string, told: object) => Effect.Effect<void>;
  readonly questions: () => readonly string[];
  readonly given: (sid: string) => any;
  readonly wait: (ms?: number) => Effect.Effect<void>;
  /** The mount of "looked at" says a change of the tab on the screen, or the focus of the window (looked.ts). */
  readonly glance: (focused: boolean, refocus?: boolean) => Effect.Effect<void>;
};

describe('renderer/next: the tabs in the background (S7, request 12)', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 125, termFont: 20, plugins: {}, agents: {} }),
      'term:attach': OK,
      'project:info': () => ({ id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' }),
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
      'layout:get': () => null,
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const page = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      const mount = (name: string, sid?: string) =>
        host
          .mounts()
          .filter((m) => m.mount.name === name && (sid === undefined || (m.mount.args as any).sid === sid))
          .at(-1);
      mount('TermArea')?.answer({ font: true, ...SIZE });
      yield* wait();
      const { fire, testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      const then = (f: () => void) =>
        Effect.suspend(() => {
          f();
          return wait();
        });
      return yield* use({
        fake,
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        shown: () => all('project.row').flatMap((r) => r.attrs['data-sid'] ?? []),
        bgRows: () => page.all(Locator.className('bgrow')).map((el) => textOf(el as TestHost.TestElement)),
        bgHead: () =>
          page
            .all(Locator.attr('data-grp', 'bg'))
            .map((el) => textOf(el as TestHost.TestElement))
            .join(''),
        bring: (sid) =>
          then(() => {
            const el = page.all(Locator.attr('data-bgsid', sid))[0] as TestHost.TestElement | undefined;
            if (el) fire(el, 'click', {});
          }),
        glance: (focused, refocus = false) => then(() => mount('Looked')?.answer({ focused, refocus })),
        tells: (sid, what) =>
          then(() => {
            mount('Xterm', sid)?.answer(what);
          }),
        questions: () => all('dialog.root').map(textOf),
        given: (sid) => mount('Xterm', sid)?.mount.args,
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  // divergence: D-100
  it('P23, N5: two tabs hidden are rows of the list, a click on one sends term:unhide, and the tab comes back at its place', async () => {
    let sessions = [tab('a'), tab('b', { title: 'Build' }), tab('c', { kind: 'claude', title: 'Fix' }), tab('d')];
    await open({ 'term:list': () => ({ sessions }), 'term:unhide': OK }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        expect(page.bgHead()).toBe('');
        page.fake.fire('term:hide', 'b');
        page.fake.fire('term:hide', 'c');
        sessions = [
          tab('a'),
          tab('b', { title: 'Build', hidden: true }),
          tab('c', { kind: 'claude', title: 'Fix', hidden: true, state: 'waiting' }),
          tab('d'),
        ];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.shown()).toEqual(['a', 'd']);
        expect(page.bgHead()).toBe('In background, 1');
        // The one that waits stands in "Waiting for you" and says where it is.
        expect(page.bgRows()).toEqual(['FixClaudeWaits for your answer, in background', 'Build']);
        yield* page.bring('b');
        expect(page.args('term:unhide')).toEqual([['b']]);
        sessions = [
          tab('a'),
          tab('b', { title: 'Build' }),
          tab('c', { kind: 'claude', title: 'Fix', hidden: true, state: 'waiting' }),
          tab('d'),
        ];
        page.fake.fire('term:show', 'b');
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.shown()).toEqual(['a', 'b', 'd']);
        expect(page.bgHead()).toBe('');
        // The one in "Waiting for you" is brought back the same way.
        yield* page.bring('c');
        expect(page.args('term:unhide')).toEqual([['b'], ['c']]);
      }),
    );
  });

  it('P23: a refusal of main is in the journal, and the tab stays in the background; the last one back takes the group away', async () => {
    let sessions = [tab('a'), tab('b', { hidden: true })];
    await open({ 'term:list': () => ({ sessions }), 'term:unhide': () => ({ error: 'no link' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(300);
        expect([page.bgHead(), page.bgRows()]).toEqual(['In background, 1', ['b']]);
        yield* page.bring('b');
        expect(page.args('term:unhide')).toEqual([['b']]);
        yield* page.wait(50);
        expect(page.args('term:log').map((a) => a[0])).toContain('вкладка b из «В фоне» не показана: no link');
        expect(page.bgRows()).toEqual(['b']);
        sessions = [tab('a'), tab('b')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect([page.bgHead(), page.bgRows()]).toEqual(['', []]);
        expect(page.shown()).toEqual(['a', 'b']);
      }),
    );
  });

  // divergence: D-055
  it('D-055: a tab that goes to the background while its question about a paste is open takes the question with it; nothing is pasted', async () => {
    await open({ 'term:list': () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        yield* page.tells('a', { what: 'ask', id: 1, lines: 3 });
        expect(page.questions()).toHaveLength(1);
        page.fake.fire('term:hide', 'a');
        yield* page.wait(50);
        // The question is gone with its tab: no «Paste» can go to a program the person does not see.
        expect(page.questions()).toEqual([]);
        expect(page.given('a')).toBeUndefined();
        expect(page.given('b').answer).toBeNull();
      }),
    );
  });

  it('P24: the tab that comes on the screen is told once per change, not while the window is out of focus; the focus tells it again', async () => {
    await open({ 'term:list': () => ({ sessions: [tab('a'), tab('b'), tab('c')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        yield* page.glance(true);
        expect(page.args('term:seen')).toEqual([['a']]);
        // The same tab again: nothing (project-page.js:851).
        yield* page.glance(true);
        expect(page.args('term:seen')).toEqual([['a']]);
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        yield* page.glance(true);
        expect(page.args('term:seen')).toEqual([['a'], ['b']]);
        // Out of focus the change is not told, and it is not told later as a change either.
        page.fake.fire('term:show', 'c');
        yield* page.wait();
        yield* page.glance(false);
        yield* page.glance(true);
        expect(page.args('term:seen')).toEqual([['a'], ['b']]);
        // The focus of the window tells the open tab, told before or not (project-page.js:87).
        yield* page.glance(true, true);
        yield* page.glance(true, true);
        expect(page.args('term:seen')).toEqual([['a'], ['b'], ['c'], ['c']]);
      }),
    );
  });

  it('P24: with a layout of the file, the tab that has the focused part for a moment before the one main asked to show is told too (project-page.js:851)', async () => {
    vi.stubGlobal('document', { ...globalThis.document, addEventListener: () => {}, hasFocus: () => true });
    const part = (sid: string, n: number) => ({ sid, kind: 'shell', n });
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [part('a', 0), part('b', 1)], focus: 0 };
    let answer: (v: unknown) => void = () => {};
    const first = new Promise((r) => void (answer = r));
    await open({ 'layout:get': () => saved, 'term:list': () => first }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        yield* page.glance(true);
        page.fake.fire('term:show', 'c');
        yield* page.wait(50);
        answer({ sessions: [tab('a'), tab('b'), tab('c')] });
        yield* page.wait(300);
        expect(page.args('term:seen')).toEqual([['a']]);
        yield* page.glance(true);
        expect(page.args('term:seen')).toEqual([['a'], ['c']]);
      }),
    );
  });

  it('P24: an agent that finishes in the tab on the screen is told as looked at (t1470), only with the focus of the window', async () => {
    let focused = true;
    vi.stubGlobal('document', { ...globalThis.document, addEventListener: () => {}, hasFocus: () => focused });
    let sessions = [tab('a', { state: 'working' }), tab('b', { state: 'working' })];
    await open({ 'term:list': () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        yield* page.glance(true);
        const states = (a: string, b: string) => {
          sessions = [tab('a', { state: a }), tab('b', { state: b })];
          page.fake.fire('term:changed');
          return page.wait(300);
        };
        expect(page.args('term:seen')).toEqual([['a']]);
        // The other tab: its mark stays.
        yield* states('working', 'done');
        expect(page.args('term:seen')).toEqual([['a']]);
        yield* states('done', 'done');
        expect(page.args('term:seen')).toEqual([['a'], ['a']]);
        // Told once.
        yield* states('done', 'done');
        expect(page.args('term:seen')).toEqual([['a'], ['a']]);
        focused = false;
        yield* states('working', 'done');
        yield* states('done', 'done');
        expect(page.args('term:seen')).toEqual([['a'], ['a']]);
      }),
    );
  });
});
