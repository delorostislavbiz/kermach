// The section "Projects" of the left panel of the new project page (docs/renderer-inventory.md P7, the menu §7.2
// "Projects section "..."", m05 S7, request 14) held to the drawings of the legacy page for the same projects and settings
// (test/fixtures/legacy-pages/rail-drawings.json): the same elements, classes, attributes and words, in the same order.
// The case of five projects is `rail` of frame.cases.ts. The settings are main's (`prefs:get`, `prefs:set { rail }`,
// `prefs:changed`, D-036), not the window's localStorage.
// Not here: the picture of a project (ProjectArt, renderer-icons.test.mts), the drag of the handle with a live mouse
// (test/smoke/project-next.cjs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { FIVE, ProjectFrameCases } from '../../renderer/next/src/project/frame.cases.ts';
import { ProjectMessage } from '../../renderer/next/src/project/frame.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { cleanRail } from '../../main/window-prefs.ts';
import { drawingLines, recordedCases } from './legacy-record.mts';
import { stubPage } from './projects-page.mts';

type Node = { readonly tag: string; readonly attrs: Record<string, string>; readonly kids: readonly Node[] } | string;

/** divergence: D-066. The character of the legacy page that a drawing of the new one stands for. */
const SIGNS: Record<string, string> = { more: '⋯', chevD: '▾', chevR: '▸' };
const signOf = (n: TestHost.TestElement): string | undefined => SIGNS[n.attrs['data-sign'] ?? ''];
/** An element of the test host as the same tree. */
const hostTree = (n: TestHost.TestNode): Node =>
  n._tag === 'Text'
    ? n.text
    : signOf(n)
      ? String(signOf(n))
      : { tag: n.tag, attrs: { ...n.attrs }, kids: n.children.map(hostTree) };
/** What is compared: the classes in any order, a style without spaces, no testids, the text joined, no empty text. */
function plain(nodes: readonly Node[]): unknown[] {
  const out: unknown[] = [];
  for (const n of nodes) {
    if (typeof n === 'string') {
      if (typeof out.at(-1) === 'string') out[out.length - 1] += n;
      else out.push(n);
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(n.attrs)) {
      if (k === 'data-testid' || k === 'xmlns') continue;
      attrs[k] =
        k === 'class'
          ? v
              .split(/\s+/)
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b))
              .join(' ')
          : k === 'style'
            ? v.replace(/\s*([:;])\s*/g, '$1').replace(/;$/, '')
            : v;
    }
    if (attrs['class'] === '') delete attrs['class'];
    if (attrs['style'] === '') delete attrs['style'];
    out.push({
      tag: n.tag,
      attrs: Object.fromEntries(Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b))),
      kids: plain(n.kids),
    });
  }
  return out.filter((n) => typeof n !== 'string' || n.trim() !== '');
}

// Each drawing and the menu as the legacy page made them.
const record = recordedCases('rail-drawings');
/** The section is the recorded one. */
const same = (key: string, now: readonly unknown[]): void => record.now(key, drawingLines(now));

const DEFAULT_RAIL = { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' };

type Page = {
  readonly fake: Fake;
  readonly root: TestHost.Root<any, typeof ProjectMessage.Type, any, any>;
  /** #sideProj as the new page draws it. */
  readonly drawn: () => unknown[];
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  readonly click: (el: TestHost.TestElement | undefined) => Effect.Effect<void>;
  readonly args: (ch: string) => unknown[][];
  readonly mount: (name: string) => { readonly answer: (v: unknown) => void } | undefined;
  readonly menu: () => unknown[];
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the section "Projects" of the left panel (S7, request 14)', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
      'term:list': () => ({ sessions: [] }),
      'term:attach': () => ({ ok: true }),
      'projects:rail': () => ({ current: 'p1', projects: FIVE }),
      'prefs:set': () => undefined,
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
      const mount = (name: string) =>
        host
          .mounts()
          .filter((m) => m.mount.name === name)
          .at(-1);
      mount('TermArea')?.answer({ font: true, cols: 120, rows: 40 });
      yield* wait();
      const byId = (id: string) => root.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
      return yield* use({
        fake,
        root: root as never,
        drawn: () => {
          const box = byId('sideProj');
          return box ? plain([hostTree(box)]) : [];
        },
        byId,
        click: (el) =>
          Effect.suspend(() => {
            if (el) Locator.fire(el, 'click', {});
            return wait();
          }),
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        mount,
        menu: () =>
          (root.all(Locator.className('dlg-menu'))[0] as TestHost.TestElement | undefined)?.children.map((n) => {
            const el = n as TestHost.TestElement;
            const cls = el.attrs['class'] ?? '';
            if (cls.includes('sep')) return '-';
            if (cls.includes('ghead')) return { head: Locator.textOf(el) };
            const icon = el.children.some((k) => k._tag === 'Element' && k.tag === 'svg');
            const off = cls.split(' ').includes('off');
            return {
              id: el.attrs['data-id'],
              label: Locator.textOf(el),
              ...(icon && { icon: 'check' }),
              ...(off && { disabled: true }),
            };
          }) ?? [],
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const rows = (page: Page) =>
    (page.byId('sideProjList')?.children ?? []).map((n) => (n as TestHost.TestElement).attrs['data-id']);

  it('P7: the case of five projects is the legacy section: rows, dots, numbers, the heading and its "waiting"', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(ProjectFrameCases.rail);
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
        yield* TestHost.settle;
        const box = page.root.all(Locator.attr('id', 'sideProj'))[0] as TestHost.TestElement | undefined;
        same('five projects', box ? plain([hostTree(box)]) : []);
        const list = page.root.all(Locator.attr('id', 'sideProjList'))[0] as TestHost.TestElement | undefined;
        expect(list?.children.map((n) => (n as TestHost.TestElement).attrs['data-id'])).toEqual([
          'p2',
          'p5',
          'p3',
          'p1',
          'p4',
        ]);
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
    );
  });

  it('P7: with main\'s settings (pinned only, as in "Projects", a height of its own) it is the legacy section too', async () => {
    const rail = { show: 'pinned', height: 'px', px: 180, order: 'list', back: 'full' };
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.sync(() => {
        same('pinned only, as in the list, 180 px', page.drawn());
        // The pinned ones, the window's own project and the one that waits, in the order of the list of projects.
        expect(rows(page)).toEqual(['p2', 'p5', 'p1']);
      }),
    );
  });

  it('P7, N6: "..." is the legacy menu; "Pinned only" sends one prefs:set with the whole rail', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.click(page.byId('sideProjMore'));
        record.now('the menu', page.menu());
        // A click on "..." does not fold the section.
        expect(page.args('prefs:set')).toEqual([]);
        const pinned = page.root.all(Locator.attr('data-id', 'show:pinned'))[0] as TestHost.TestElement;
        yield* page.click(pinned);
        expect(page.args('prefs:set')).toEqual([[{ rail: { ...DEFAULT_RAIL, show: 'pinned' } }]]);
        expect(page.menu()).toEqual([]);
        expect(rows(page)).toEqual(['p2', 'p5', 'p1']);
      }),
    );
  });

  it('P7: a click on the heading folds the section to it and opens it again at the height before', async () => {
    const rail = { ...DEFAULT_RAIL, height: 'full' };
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.gen(function* () {
        yield* page.click(page.byId('sideProjCap'));
        same('folded by a click', page.drawn());
        yield* page.click(page.byId('sideProjCap'));
        expect(page.args('prefs:set')).toEqual([
          [{ rail: { ...rail, height: 'cap', back: 'full' } }],
          [{ rail: { ...rail, height: 'full', back: 'full' } }],
        ]);
        same('opened again by a click', page.drawn());
      }),
    );
  });

  it('P7: a click on a row brings that project forward (rail.open); the row of this window does nothing', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        const row = (id: string) =>
          page.root.all(Locator.attr('data-id', id)).find((e) => e.attrs['class']?.includes('prow')) as
            | TestHost.TestElement
            | undefined;
        yield* page.click(row('p4'));
        yield* page.click(row('p1'));
        expect(page.args('projects:railOpen')).toEqual([['p4']]);
      }),
    );
  });

  it('P7, K6: Ctrl+1...9 open the rows 1...9 in the order of the section; the row of this window and no row do nothing', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        page.root.send(ProjectMessage.PressedProject({ n: 2 }));
        yield* page.wait();
        page.root.send(ProjectMessage.PressedProject({ n: 4 }));
        page.root.send(ProjectMessage.PressedProject({ n: 9 }));
        yield* page.wait();
        expect(page.args('projects:railOpen')).toEqual([['p5']]);
      }),
    );
  });

  it('P7: projects:railChanged and the focus of the window ask main for the section again', async () => {
    let answer: readonly Record<string, unknown>[] = FIVE;
    await open({ 'projects:rail': () => ({ current: 'p1', projects: answer }) }, (page) =>
      Effect.gen(function* () {
        const asked = page.args('projects:rail').length;
        answer = FIVE.slice(0, 2);
        page.fake.fire('projects:railChanged');
        yield* page.wait();
        expect(page.args('projects:rail').length).toBe(asked + 1);
        same('two projects', page.drawn());
        answer = FIVE;
        page.fake.fire('win:focus');
        yield* page.wait();
        expect(page.args('projects:rail').length).toBe(asked + 2);
        same('five projects again', page.drawn());
      }),
    );
  });

  it('L5: the old kermach.railOff comes by the import (main cleanRail): the section is folded as on the legacy page', async () => {
    const rail = cleanRail(null, true);
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.sync(() => {
        expect(rail.height).toBe('cap');
        same('folded by the import of kermach.railOff', page.drawn());
      }),
    );
  });

  it('P7, L4, D-036: the settings another window wrote come by prefs:changed', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        const rail = { ...DEFAULT_RAIL, order: 'list', height: 'cap' };
        page.fake.fire('prefs:changed', { imported: true, sideOff: {}, grpOff: {}, rail });
        yield* page.wait();
        same('folded, as in the list, by prefs:changed', page.drawn());
        expect(page.args('prefs:set')).toEqual([]);
      }),
    );
  });

  it('P7: the handle sets a height of its own while it is dragged, and main gets it once, when the mouse is let go', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        page.mount('RailGrip')?.answer({ phase: 'down', px: 120 });
        yield* page.wait();
        page.mount('RailGrip')?.answer({ phase: 'move', px: 150 });
        yield* page.wait();
        page.mount('RailGrip')?.answer({ phase: 'move', px: 164 });
        yield* page.wait();
        expect(page.args('prefs:set')).toEqual([]);
        page.mount('RailGrip')?.answer({ phase: 'up', px: 164 });
        yield* page.wait();
        const rail = { ...DEFAULT_RAIL, height: 'px', px: 164 };
        expect(page.args('prefs:set')).toEqual([[{ rail }]]);
        same('a height of its own, 164 px', page.drawn());
      }),
    );
  });
});
