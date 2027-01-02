// The section "Projects" of the left panel of the project page (docs/renderer-inventory.md P7, the menu §7.2 "Projects section
// "..."", m05 S7, request 14; the look of 1.5.0, D-100): what each row says of its project, the heading, the order and the
// choice of the projects, the menu, the height. The case of five projects is `rail` of frame.cases.ts. The settings are main's
// (`prefs:get`, `prefs:set { rail }`, `prefs:changed`, D-036), not the window's localStorage.
// Not here: the picture of a project (ProjectArt, renderer-icons.test.mts), the drag of the handle with a live mouse
// (test/smoke/project-next.cjs), the sizes and the colours.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { FIVE, ProjectFrameCases, railProject } from '../../renderer/next/src/project/frame.cases.ts';
import { ProjectMessage } from '../../renderer/next/src/project/frame.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { cleanRail } from '../../main/window-prefs.ts';
import { stubPage } from './projects-page.mts';

type Root = { readonly all: (l: Locator.Locator) => readonly unknown[] };
const find = (root: Root, l: Locator.Locator) => root.all(l) as readonly TestHost.TestElement[];
/** The first element inside `el` that is so. */
const inside = (
  el: TestHost.TestElement,
  is: (attrs: Readonly<Record<string, string>>) => boolean,
): TestHost.TestElement | undefined => {
  for (const n of el.children) {
    if (n._tag === 'Text') continue;
    const hit = is(n.attrs) ? n : inside(n, is);
    if (hit) return hit;
  }
  return undefined;
};
/** The words of the element of a class inside a row or the heading; '' none. */
const said = (el: TestHost.TestElement, cls: string): string => {
  const hit = inside(el, (a) => a['class']?.split(' ').includes(cls) ?? false);
  return hit ? Locator.textOf(hit) : '';
};
/** The section as a person sees it: the words of the heading, which way its chevron looks, and each row. */
const seen = (root: Root) => {
  const [box] = find(root, Locator.attr('id', 'sideProj'));
  const [cap] = find(root, Locator.attr('id', 'sideProjCap'));
  if (!box || !cap) return null;
  return {
    heading: said(cap, 'tx'),
    waits: said(cap, 'w'),
    chevron: inside(cap, (a) => a['data-sign']?.startsWith('chev') ?? false)?.attrs['data-sign'],
    folded: String(box.attrs['class']).split(' ').includes('off'),
    rows: find(root, Locator.className('prow')).map((r) =>
      [r.attrs['data-id'], said(r, 'n'), said(r, 'k')].join(' | '),
    ),
  };
};
const boxOf = (root: Root) => find(root, Locator.attr('id', 'sideProj'))[0]?.attrs;

const DEFAULT_RAIL = { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' };

type Page = {
  readonly fake: Fake;
  readonly root: TestHost.Root<any, typeof ProjectMessage.Type, any, any>;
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

  it('P7: each project says in words how many of its tabs need the person, or else work; the hint has the rest', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(ProjectFrameCases.rail);
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
        yield* TestHost.settle;
        // The one that waits first, then the ones last used.
        expect(seen(page.root)).toEqual({
          heading: 'Projects, 5',
          waits: '',
          chevron: 'chevD',
          folded: false,
          rows: [
            'p2 | Blog | 1 waiting for you',
            'p5 | Site | 2 working',
            'p3 | Docs <a & "b"> | ',
            'p1 | Shop | 1 working',
            'p4 | Old | ',
          ],
        });
        const rows = find(page.root, Locator.className('prow'));
        expect(rows.map((r) => r.attrs['title'])).toEqual([
          'Blog — agent is waiting for your reply, window not open (Ctrl+1)',
          'Site — agent is working, tabs: 3 (Ctrl+2)',
          'Docs <a & "b"> — quiet, tabs: 0 (Ctrl+3)',
          'Shop — agent is working, tabs: 2 (Ctrl+4)',
          'Old — quiet, window not open (Ctrl+5)',
        ]);
        // The tile has the colour of the project; one that is no colour gets the usual one.
        const colours = rows.map((r) => inside(r, (x) => x['class'] === 'ptile')?.attrs['style']);
        expect(colours).toEqual(['--p:#ECA855', '--p:#2091F6', '--p:#3366cc', '--p:#3366cc', '--p:#737373']);
        expect(rows.map((r) => r.attrs['class'])).toEqual(['prow', 'prow open', 'prow open', 'prow on open', 'prow']);
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
    );
  });

  it('P7: main\'s settings hold: pinned only, as in "Projects", a height of its own', async () => {
    const rail = { show: 'pinned', height: 'px', px: 180, order: 'list', back: 'full' };
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.sync(() => {
        expect(boxOf(page.root)).toMatchObject({ class: 'h-px', style: '--rows: 3; --own: 180px; height: 180px' });
        // The pinned ones, the window's own project and the one that waits, in the order of the list of projects.
        expect(rows(page)).toEqual(['p2', 'p5', 'p1']);
      }),
    );
  });

  it('P7, N6: "..." opens the menu of the section; "Pinned only" sends one prefs:set with the whole rail', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.click(page.byId('sideProjMore'));
        expect(page.menu()).toEqual([
          { id: 'h-show', label: 'Show', disabled: true },
          { id: 'show:all', label: 'All projects', icon: 'check' },
          { id: 'show:pinned', label: 'Pinned only' },
          { id: 'show:open', label: 'Only with an open window' },
          '-',
          { id: 'h-height', label: 'Height', disabled: true },
          { id: 'height:half', label: 'Fit projects, at most half', icon: 'check' },
          { id: 'height:full', label: 'Full height (collapse tabs)' },
          { id: 'height:cap', label: 'Collapse to header' },
          '-',
          { id: 'h-order', label: 'Order', disabled: true },
          { id: 'order:wait', label: 'Waiting for reply first, then recent', icon: 'check' },
          { id: 'order:list', label: 'As in the Projects window' },
        ]);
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

  it('P7: a click on the heading folds the section, which then says how many tabs need the person, and opens it at the height before', async () => {
    const rail = { ...DEFAULT_RAIL, height: 'full' };
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.gen(function* () {
        yield* page.click(page.byId('sideProjCap'));
        expect(seen(page.root)).toMatchObject({
          heading: 'Projects, 5',
          waits: '1 waiting for you',
          chevron: 'chevR',
          folded: true,
        });
        yield* page.click(page.byId('sideProjCap'));
        expect(page.args('prefs:set')).toEqual([
          [{ rail: { ...rail, height: 'cap', back: 'full' } }],
          [{ rail: { ...rail, height: 'full', back: 'full' } }],
        ]);
        expect(seen(page.root)).toMatchObject({ waits: '', chevron: 'chevD', folded: false });
        expect(boxOf(page.root)?.['class']).toBe('h-full');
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
        expect(seen(page.root)).toMatchObject({
          heading: 'Projects, 2',
          rows: ['p2 | Blog | 1 waiting for you', 'p1 | Shop | 1 working'],
        });
        answer = FIVE;
        page.fake.fire('win:focus');
        yield* page.wait();
        expect(page.args('projects:rail').length).toBe(asked + 2);
        expect(rows(page)).toHaveLength(5);
      }),
    );
  });

  it('L5: the old kermach.railOff comes by the import (main cleanRail): the section is folded', async () => {
    const rail = cleanRail(null, true);
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.sync(() => {
        expect(rail.height).toBe('cap');
        expect(seen(page.root)).toMatchObject({ folded: true, waits: '1 waiting for you' });
      }),
    );
  });

  it('P7, L4, D-036: the settings another window wrote come by prefs:changed', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        const rail = { ...DEFAULT_RAIL, order: 'list', height: 'cap' };
        page.fake.fire('prefs:changed', { imported: true, sideOff: {}, grpOff: {}, rail });
        yield* page.wait();
        expect(seen(page.root)?.folded).toBe(true);
        // As in "Projects": the pinned ones first.
        expect(rows(page)).toEqual(['p2', 'p5', 'p1', 'p3', 'p4']);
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
        expect(boxOf(page.root)?.['style']).toContain('height: 164px');
      }),
    );
  });

  it('P7: the words have the number: tabs of one project, and folded, those of all of them', async () => {
    const projects = [
      railProject('p1', 'Shop', 0, { open: true, tabs: 9, waiting: 2, working: 3 }),
      railProject('p2', 'Blog', 1, { open: true, tabs: 5, waiting: 5 }),
      railProject('p3', 'Site', 2, { open: true, tabs: 1, working: 1 }),
    ];
    await open({ 'projects:rail': () => ({ current: 'p1', projects }) }, (page) =>
      Effect.gen(function* () {
        expect(seen(page.root)?.rows.map((r) => r.split(' | ')[2])).toEqual([
          '2 waiting for you',
          '5 waiting for you',
          '1 working',
        ]);
        yield* page.click(page.byId('sideProjCap'));
        expect(seen(page.root)?.waits).toBe('7 waiting for you');
      }),
    );
  });
});
