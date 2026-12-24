// Hiding the left panel (docs/renderer-inventory.md P3) and folding the groups of its list (P13) on the new project page
// (m05 S7, request 13): the first `prefs:set` of the page. The values are main's (`window-prefs.json`), not the
// `localStorage` of the legacy page (D-036): hiding the panel writes `sideOff` of this project's folder, folding a group
// writes `grpOff` whole, and what `prefs:changed` brings from another window is shown here too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { stubPage } from './projects-page.mts';

const PATH = 'D:/work/shop';
const PROJECT = { id: 'p1', name: 'Shop', path: PATH, color: '#3366cc', icon: 'folder' };
const prefs = (more: Record<string, unknown> = {}) => ({ imported: true, sideOff: {}, grpOff: {}, ...more });

type Page = {
  readonly fake: Fake;
  /** Whether `<html>` has the class `side-off`. */
  readonly hidden: () => boolean;
  readonly press: (id: string) => Effect.Effect<void>;
  readonly pressGroup: (g: string) => Effect.Effect<void>;
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  readonly head: (g: string) => TestHost.TestElement | undefined;
  /** Which sign the head of a group has: open or folded. */
  readonly signOf: (g: string) => string | undefined;
  readonly sets: () => readonly (readonly unknown[])[];
  /** Another window changed the preferences. */
  readonly changed: (p: unknown) => Effect.Effect<void>;
};

describe('renderer/next: hiding the left panel and folding the groups', () => {
  let page: ReturnType<typeof stubPage>;
  beforeEach(() => void (page = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'prefs:get': () => prefs(),
      'prefs:set': () => prefs(),
      'project:info': () => PROJECT,
      'term:list': () => ({ sessions: [{ sid: 'a', kind: 'shell', title: 'a', alive: true, pid: 7 }] }),
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const root = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      host
        .mounts()
        .filter((m) => m.mount.name === 'TermArea')
        .at(-1)
        ?.answer({ font: true, cols: 120, rows: 40 });
      yield* wait();
      const byId = (id: string) => root.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
      const click = (el: TestHost.TestElement | undefined) =>
        Effect.suspend(() => {
          if (el) Locator.fire(el, 'click', {});
          return wait();
        });
      const head = (g: string) => root.all(Locator.attr('data-grp', g))[0] as TestHost.TestElement | undefined;
      return yield* use({
        fake,
        hidden: () => page.root.has('side-off'),
        press: (id) => click(byId(id)),
        pressGroup: (g) => click(head(g)),
        byId,
        head,
        signOf: (g) => {
          const signs = (e: TestHost.TestElement): string[] => [
            ...(e.attrs['data-sign'] ? [e.attrs['data-sign']] : []),
            ...e.children.flatMap((c) => ('attrs' in c ? signs(c as TestHost.TestElement) : [])),
          ];
          const el = head(g);
          return el && signs(el)[0];
        },
        sets: () => fake.calls.filter((c) => c.ch === 'prefs:set').map((c) => c.args),
        changed: (p) =>
          Effect.suspend(() => {
            fake.fire('prefs:changed', p);
            return wait();
          }),
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('P3, L3: "Hide sidebar" writes sideOff of the project folder once and hides the panel; "Show sidebar" writes false', async () => {
    await open({}, (p) =>
      Effect.gen(function* () {
        expect(p.hidden()).toBe(false);
        expect(p.sets()).toEqual([]);
        yield* p.press('sideHide');
        expect(p.sets()).toEqual([[{ sideOff: { [PATH]: true } }]]);
        expect(p.hidden()).toBe(true);
        yield* p.press('sideShow');
        expect(p.sets()).toEqual([[{ sideOff: { [PATH]: true } }], [{ sideOff: { [PATH]: false } }]]);
        expect(p.hidden()).toBe(false);
      }),
    );
  });

  it('P3: a panel hidden before is hidden at the start; the choice of another folder does not hide this one', async () => {
    await open({ 'prefs:get': () => prefs({ sideOff: { [PATH]: true } }) }, (p) =>
      Effect.sync(() => expect(p.hidden()).toBe(true)),
    );
    await open({ 'prefs:get': () => prefs({ sideOff: { 'D:/other': true } }) }, (p) =>
      Effect.sync(() => expect(p.hidden()).toBe(false)),
    );
  });

  it('P3: prefs:changed from another window hides and shows the panel here', async () => {
    await open({}, (p) =>
      Effect.gen(function* () {
        yield* p.changed(prefs({ sideOff: { [PATH]: true } }));
        expect(p.hidden()).toBe(true);
        yield* p.changed(prefs({ sideOff: { 'D:/other': true } }));
        expect(p.hidden()).toBe(false);
        expect(p.sets()).toEqual([]);
      }),
    );
  });

  it('P13, L6: a click on the head of "Agents" writes grpOff whole and folds the group; a second click unfolds it', async () => {
    await open({}, (p) =>
      Effect.gen(function* () {
        expect(p.byId('list')?.attrs['class'] ?? '').not.toContain('g-agents');
        yield* p.pressGroup('agents');
        expect(p.sets()).toEqual([[{ grpOff: { agents: true } }]]);
        expect(p.byId('list')?.attrs['class']).toContain('g-agents');
        expect(p.head('agents')?.attrs['class']).toContain('off');
        expect(p.signOf('agents')).toBe('chevR');
        yield* p.pressGroup('agents');
        // Whole map: main keeps only the folded ones (D-036), so an open group is a map without it.
        expect(p.sets().at(-1)).toEqual([{ grpOff: {} }]);
        expect(p.byId('list')?.attrs['class'] ?? '').not.toContain('g-agents');
        expect(p.signOf('agents')).toBe('chevD');
      }),
    );
  });

  it('P13: a group folded before is folded at the start, and prefs:changed folds and unfolds it here', async () => {
    await open({ 'prefs:get': () => prefs({ grpOff: { agents: true } }) }, (p) =>
      Effect.gen(function* () {
        expect(p.byId('list')?.attrs['class']).toContain('g-agents');
        yield* p.changed(prefs({ grpOff: {} }));
        expect(p.byId('list')?.attrs['class'] ?? '').not.toContain('g-agents');
        yield* p.changed(prefs({ grpOff: { agents: true } }));
        expect(p.byId('list')?.attrs['class']).toContain('g-agents');
        expect(p.sets()).toEqual([]);
      }),
    );
  });
});
