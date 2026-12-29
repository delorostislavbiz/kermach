// The list of the projects window (docs/renderer-inventory.md W1, W2, W3, W5, W10, W14, W15, W20) on the new page: the
// page's own root component over the fake bridge, from the first read to what is drawn and what is asked of main.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Fiber, Layer, Stream } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectsFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { EMPTY, FULL, OLD, ProjectsFrameCases } from '../../renderer/next/src/projects/frame.cases.ts';
import { QUIET_MS, resorts } from '../../renderer/next/src/projects/order.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { fakeRoot, langOf, OLD_LOOK } from './legacy-page.mts';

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

/** `ms` of real time, or of the time of the test where it holds the clock itself (`vi.useFakeTimers`). */
const sleep = (ms: number) =>
  Effect.promise(() =>
    vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(ms) : new Promise((r) => setTimeout(r, ms)),
  );
type Page = {
  readonly fake: Fake;
  readonly all: (locator: Locator.Locator) => readonly TestHost.TestElement[];
  readonly one: (id: string) => TestHost.TestElement;
  readonly text: (locator: Locator.Locator) => readonly string[];
  readonly click: (id: string) => Effect.Effect<void>;
  /** What each commit since the last call changed on the page. A commit that changed nothing is not a redraw. */
  readonly redraws: () => readonly (readonly string[])[];
  /** Lets the page work for `ms` (see `sleep`), then until nothing is left to do. */
  readonly wait: (ms?: number) => Effect.Effect<void>;
};
const args = (page: Page, ch: string) => page.fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
const classes = (els: readonly TestHost.TestElement[]) => els.map((e) => e.attrs['class']);
const ids = (page: Page) => page.all(Locator.testId('projects.row')).map((r) => r.attrs['data-id']);
const firstOf = (look: unknown, dict: unknown = null) => ({
  'settings:first': () => ({ look, dict, tabIcons: [] }),
});

describe('renderer/next: the list of the projects window', () => {
  let root: ReturnType<typeof fakeRoot>;
  let win: EventTarget;
  let doc: EventTarget & { hidden: boolean };
  /** What the window's media queries answer. */
  let wide: boolean;
  beforeEach(() => {
    root = fakeRoot();
    wide = true;
    doc = Object.assign(new EventTarget(), { documentElement: root.el, title: '', hidden: false });
    const query = Object.defineProperty(new EventTarget(), 'matches', { get: () => wide });
    win = Object.assign(new EventTarget(), { matchMedia: () => query });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', win);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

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
      const drawn: (readonly string[])[] = [];
      host.clearOperations();
      host.onCommit(() => {
        if (host.operations().length) drawn.push([...host.operations()]);
        host.clearOperations();
      });
      const all = (locator: Locator.Locator) => page.all(locator) as readonly TestHost.TestElement[];
      return yield* use({
        fake,
        all,
        one: (id) => page.get(Locator.testId(id)) as TestHost.TestElement,
        text: (locator) => all(locator).map(Locator.textOf),
        click: (id) =>
          Effect.suspend(() => {
            Locator.fire(page.get(Locator.testId(id)), 'click', {});
            return wait();
          }),
        redraws: () => drawn.splice(0),
        wait,
      });
    });
    // The page listens to keys and to the window through the host's sources, and its commands ask the host (focus, measure).
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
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
    // The pause is 250 ms. By the clock of the computer, 100 ms of a busy one can be longer than that.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    let n = 0;
    await open({ 'projects:list': () => listOf([project('a', { name: `Name ${n++}` })]) }, (page) =>
      Effect.gen(function* () {
        const asked = () => page.fake.calls.filter((c) => c.ch === 'projects:list').length;
        // The first event after a quiet goes out at once; what follows it in the pause is the burst.
        page.fake.fire('projects:changed');
        yield* page.wait();
        expect([asked(), page.text(Locator.className('n'))]).toEqual([2, ['Name 1']]);
        // The second list also ends the coming in of the cards; from here on a list changes only what it changed.
        page.redraws();
        for (let i = 0; i < 5; i++) page.fake.fire('projects:changed');
        yield* page.wait(100);
        expect([asked(), page.redraws()]).toEqual([2, []]);
        yield* page.wait(300);
        expect([asked(), page.redraws()]).toEqual([3, [['attr <div> title="Name 2"', 'text "Name 1" -> "Name 2"']]]);
      }),
    );
  });

  it('W1: the three buttons of the window, each its own call; macOS is marked, its own buttons stay (t233)', async () => {
    await open({ 'projects:list': () => EMPTY }, (page) =>
      Effect.gen(function* () {
        for (const b of ['minimize', 'maximize', 'close']) yield* page.click(`projects.${b}`);
        expect(page.fake.calls.map((c) => c.ch).filter((c) => c.startsWith('win:'))).toEqual([
          'win:min',
          'win:max',
          'win:close',
        ]);
        expect(root.has('mac')).toBe(false);
      }),
    );
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    await open({ 'projects:list': () => EMPTY }, () => Effect.sync(() => expect(root.has('mac')).toBe(true)));
  });

  it('W2: the blocks and the order of the list (t164, t2168)', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.sync(() => {
        expect(page.text(Locator.className('gn'))).toEqual(['Pinned', 'Clients', 'Archive', 'Ideas', 'No group']);
        // p4 is in a collapsed group; inside a block the recently opened come first.
        expect(ids(page)).toEqual(['p1', 'p3', 'p2', 'p6', 'p5']);
        expect(page.text(Locator.className('gempty'))).toEqual(['Drag a project here']);
      }),
    );
  });

  it('W3: the table: the states in their columns, who runs, what is hidden (t2164)', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.sync(() => {
        // The column of the folders is there only when there is room, so its word is in no record of the smoke checks.
        expect(['nc', 'p'].map((c) => page.text(Locator.className(c))[0])).toEqual(['Project', 'Folder']);
        expect(page.text(Locator.className('hw'))).toEqual(['Waiting', 'Working', 'Done', 'Background', 'Agents']);
        expect(classes(page.all(Locator.testId('projects.row')))).toEqual([
          'row trow need',
          'row trow err',
          'row trow',
          'row trow',
          'row trow',
        ]);
        const cells = (row: number) => {
          const r = page.all(Locator.testId('projects.row'))[row] as TestHost.TestElement;
          return Locator.all(r, Locator.className('c')).map((c) => [
            (c as TestHost.TestElement).attrs['class'],
            Locator.textOf(c),
          ]);
        };
        expect(cells(0)).toEqual([
          ['c cw two', '1 needs a reply1 error'],
          ['c cr', '1 working'],
          ['c cd', '1 ready'],
          ['c cb', ' · 2 in background'],
          ['c ca', '×2'],
        ]);
        // Tabs without a state yet count as running.
        expect(cells(2)).toEqual([
          ['c cr cs', '1 running'],
          ['c ca', ''],
        ]);
        expect(page.all(Locator.className('agi')).map((a) => a.attrs['title'])).toEqual([
          '2 Claude',
          '1 Codex',
          '1 terminal',
          '1 unknown',
          '1 terminal',
        ]);
        // The last folder of a path stands apart, so it stays in view.
        expect([page.text(Locator.className('ph'))[0], page.text(Locator.className('pt'))[0]]).toEqual([
          'D:/work/',
          'shop',
        ]);
        expect(page.all(Locator.className('p')).map((p) => p.attrs['title'])[1]).toBe('D:/work/shop');
        expect(page.one('projects.list').attrs['class']).toBe('tbl');
      }),
    );
  });

  it('W3: the other themes keep the row of two lines and the older tile (t27)', async () => {
    let mode = 'list';
    await open({ ...firstOf(OLD), 'projects:list': () => ({ ...FULL, mode }) }, (page) =>
      Effect.gen(function* () {
        expect(page.all(Locator.className('trow'))).toHaveLength(0);
        expect(page.all(Locator.className('thead'))).toHaveLength(0);
        expect(page.text(Locator.className('right'))[1]).toBe('1 error');
        mode = 'tiles';
        page.fake.fire('projects:changed');
        yield* page.wait();
        expect(classes(page.all(Locator.testId('projects.row')))).toEqual([
          'tile need',
          'tile',
          'tile',
          'tile',
          'tile',
        ]);
        expect(page.all(Locator.className('tpath'))).toHaveLength(0);
      }),
    );
  });

  it('W3: "Tiles" asks main and shows its answer at once, no event follows; the next list wins', async () => {
    const handlers = {
      'projects:list': () => FULL,
      'projects:mode': () => ({ ok: true, mode: 'tiles' }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.click('projects.view-list');
        expect(args(page, 'projects:mode')).toEqual([]);
        yield* page.click('projects.view-tiles');
        yield* page.click('projects.view-tiles');
        expect(args(page, 'projects:mode')).toEqual([['tiles']]);
        expect(args(page, 'projects:list')).toHaveLength(1);
        expect(classes(page.all(Locator.testId('projects.row')))[0]).toBe('tile ktile need');
        const hidden = page.all(Locator.className('bg'))[0]!;
        expect([Locator.textOf(hidden), hidden.attrs['title']]).toEqual([' · 2 in background', '2 in background']);
        expect([page.one('projects.list').attrs['class'], page.one('projects.view-tiles').attrs['class']]).toEqual([
          'tl',
          'on',
        ]);
        page.fake.fire('projects:changed');
        yield* page.wait();
        // The same answer as before changes nothing in the cache, and still it is newer than the button's.
        expect(page.one('projects.list').attrs['class']).toBe('tbl');
      }),
    );
  });

  it('W3: while the list is asked again the page keeps the view the person chose, as 1.3.0 does (projects-page.js:505)', async () => {
    let main = 'list';
    let hold = false;
    let answer = (): void => {};
    const handlers = {
      'projects:list': () => {
        const list = listOf([project('a')], { mode: main });
        return hold ? new Promise((r) => (answer = () => r(list))) : list;
      },
      'projects:mode': () => ({ ok: true, mode: (main = 'tiles') }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        const view = () => page.one('projects.list').attrs['class'];
        yield* page.click('projects.view-tiles');
        expect(view()).toBe('tl');
        hold = true;
        page.fake.fire('projects:changed');
        yield* page.wait(300);
        expect(args(page, 'projects:list')).toHaveLength(2);
        expect(view()).toBe('tl');
        answer();
        yield* page.wait(50);
        expect(view()).toBe('tl');
      }),
    );
  });

  it('W2: an older main sends no states, kinds and hidden tabs: rows without them (t13)', async () => {
    const { states: _s, kinds: _k, bg: _b, ...old } = FULL;
    await open({ 'projects:list': () => old }, (page) =>
      Effect.sync(() => {
        expect(ids(page)).toHaveLength(5);
        expect(page.all(Locator.className('st')).length + page.all(Locator.className('agi')).length).toBe(0);
        expect(page.text(Locator.className('cs'))).toEqual(['4 running', '1 running', '1 running', '2 running']);
      }),
    );
  });

  it('W5: the counts, and the summary of a collapsed group', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.sync(() => {
        expect(['total', 'agents', 'need'].map((k) => Locator.textOf(page.one(`projects.${k}`)))).toEqual([
          '6 projects',
          '· 5 agents · 3 in background',
          '· 3 need a reply',
        ]);
        expect(page.text(Locator.className('sum'))).toEqual(['1 project · 1 agent']);
        expect(classes(page.all(Locator.testId('projects.group')))[2]).toBe('group shut need');
      }),
    );
  });

  it('W10: an opened project keeps its place until the window comes back', async () => {
    let at = '2026-12-01T10:00:00.000Z';
    const list = () => listOf([project('a', { openedAt: '2026-12-05T10:00:00.000Z' }), project('b', { openedAt: at })]);
    await open({ 'projects:list': list }, (page) =>
      Effect.gen(function* () {
        expect(ids(page)).toEqual(['a', 'b']);
        at = '2026-12-09T10:00:00.000Z';
        page.fake.fire('projects:changed');
        yield* page.wait();
        expect([ids(page), args(page, 'projects:list').length]).toEqual([['a', 'b'], 2]);
        win.dispatchEvent(new Event('focus'));
        yield* page.wait(QUIET_MS + 100);
        expect(ids(page)).toEqual(['b', 'a']);
      }),
    );
  });

  it('W14: the first run: what a project is, "Add folder", Orca only if it is there (t1266, t1206)', async () => {
    const orca = (has: boolean) => ({ 'projects:list': () => EMPTY, 'projects:orcaHas': () => has });
    await open(orca(false), (page) =>
      Effect.sync(() => {
        expect(page.text(Locator.className('ask'))).toEqual(['No projects yet']);
        expect(page.all(Locator.testId('projects.empty-orca'))).toHaveLength(0);
        expect(args(page, 'projects:orcaHas')).toHaveLength(1);
      }),
    );
    let dir = '';
    const handlers = {
      ...orca(true),
      'projects:pick': () => dir,
      'projects:add': () => ({ error: 'no such folder' }),
      'projects:orcaImport': () => ({ count: 2 }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.click('projects.empty-orca');
        expect(args(page, 'projects:orcaImport')).toEqual([[]]);
        // A cancelled dialog adds nothing.
        yield* page.click('projects.empty-add');
        expect(args(page, 'projects:add')).toEqual([]);
        dir = 'D:/new';
        yield* page.click('projects.empty-add');
        expect(args(page, 'projects:add')).toEqual([['D:/new']]);
        expect(Locator.textOf(page.one('projects.error'))).toBe('no such folder');
      }),
    );
  });

  it('W15: an error of main is in the bar until it is closed; a call that never reached main says nothing', async () => {
    let mode: FakeHandler = () => null;
    const handlers = { 'projects:list': () => FULL, 'projects:mode': () => mode() };
    for (const [look, display] of [
      [null, 'flex'],
      [OLD, 'block'],
    ] as const)
      await open({ ...firstOf(look), ...handlers }, (page) =>
        Effect.gen(function* () {
          const shown = () => {
            const bar = page.one('projects.error');
            return [Locator.textOf(bar), /display: ?(\w+)/.exec(bar.attrs['style'] ?? '')?.[1]];
          };
          expect(shown()).toEqual(['', undefined]);
          mode = () => ({ error: 'the file is read-only' });
          yield* page.click('projects.view-tiles');
          expect(shown()).toEqual(['the file is read-only', display]);
          yield* page.click('projects.error-close');
          expect(shown()).toEqual(['', undefined]);
          mode = () => Promise.reject(new Error('gone'));
          yield* page.click('projects.view-tiles');
          expect(shown()).toEqual(['', undefined]);
        }),
      );
  });

  it('W20: another language, theme or own icon draws the page again (t184, t185, t2117)', async () => {
    const icon = { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' };
    let now: Record<string, unknown> = { look: null, dict: null, tabIcons: [] };
    const list = { ...FULL, projects: [project('a', { icon: icon.id }), project('b')] };
    await open({ 'settings:first': () => now, 'projects:list': () => list }, (page) =>
      Effect.gen(function* () {
        const own = () => page.all(Locator.attr('data-own', icon.id)).length;
        expect([page.text(Locator.testId('projects.total')), own()]).toEqual([['2 projects'], 0]);
        expect(page.all(Locator.className('trow'))).toHaveLength(2);
        now = { look: OLD_LOOK, dict: langOf('uk'), tabIcons: [] };
        page.fake.fire('settings:changed', { uiZoom: 100, plugins: {}, agents: {} });
        yield* page.wait();
        expect(page.text(Locator.testId('projects.total'))).toEqual(['2 проєкти']);
        expect(page.all(Locator.className('trow'))).toHaveLength(0);
        page.fake.fire('tabIcons:changed', [icon]);
        yield* page.wait();
        expect(own()).toBe(1);
        expect(args(page, 'projects:list')).toHaveLength(1);
      }),
    );
  });

  it('the place of the sections follows the width, on a resize too: no change event in a hidden window (t2171)', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.gen(function* () {
        // The column itself stays in the page, as it did: in a narrow window it opens over the list. "New group" moves.
        const place = () => page.one('projects.new-group').parent?.attrs['id'];
        expect(place()).toBe('secs');
        wide = false;
        win.dispatchEvent(new Event('resize'));
        yield* page.wait();
        expect(place()).toBe('count');
      }),
    );
  });

  it('the cards come in one after another once (t664)', async () => {
    let n = 0;
    await open({ 'projects:list': () => listOf([project('a', { name: `Name ${n++}` })]) }, (page) =>
      Effect.gen(function* () {
        const coming = () => page.all(Locator.className('k-in')).length;
        expect(coming()).toBe(1);
        page.fake.fire('projects:changed');
        yield* page.wait();
        expect(coming()).toBe(0);
      }),
    );
  });

  it('every Case of the workbench shows its state, the older themes their own rows and tiles', async () => {
    // How many rows of the table, rows, new tiles, tiles, messages of the first run, buttons "from Orca", sections in the
    // column, phrases of an empty section, dialogs, and the notice.
    const SHOWN = [
      '.trow',
      '.row',
      '.ktile',
      '.tile',
      '.ask',
      'projects.empty-orca',
      'projects.side-item',
      'projects.side-empty',
      '.dlg',
    ];
    const want: Record<keyof typeof ProjectsFrameCases, readonly [...counts: number[], notice: string]> = {
      table: [5, 5, 0, 0, 0, 0, 8, 0, 0, ''],
      tiles: [0, 0, 5, 5, 0, 0, 8, 0, 0, ''],
      oldRows: [0, 5, 0, 0, 0, 0, 0, 0, 0, ''],
      oldTiles: [0, 0, 0, 5, 0, 0, 0, 0, 0, ''],
      first: [0, 0, 0, 0, 1, 0, 3, 0, 0, ''],
      firstWithOrca: [0, 0, 0, 0, 1, 1, 3, 0, 0, ''],
      notice: [5, 5, 0, 0, 0, 0, 8, 0, 0, 'The folder does not exist.'],
      oldNotice: [0, 5, 0, 0, 0, 0, 0, 0, 0, 'The folder does not exist.'],
      section: [2, 2, 0, 0, 0, 0, 8, 0, 0, ''],
      emptySection: [0, 0, 0, 0, 0, 0, 8, 1, 0, ''],
      newGroup: [5, 5, 0, 0, 0, 0, 8, 0, 1, ''],
    };
    const states = Object.keys(want) as (keyof typeof want)[];
    expect(Object.keys(ProjectsFrameCases)).toEqual(states);
    for (const state of states)
      await Effect.runPromise(
        Effect.gen(function* () {
          const page = yield* HtmlPlay.fromCase(ProjectsFrameCases[state]);
          yield* sleep(20);
          yield* TestHost.settle;
          const counts = want[state].slice(0, -1) as number[];
          for (const [i, n] of counts.entries()) {
            const name = SHOWN[i] as string;
            const locator = name.startsWith('.') ? Locator.className(name.slice(1)) : Locator.testId(name);
            yield* page.expect(locator).toHaveCount(n);
          }
          yield* page.expect(Locator.testId('projects.error')).toHaveText(want[state].at(-1) as string);
        }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
      );
  });
});

describe('when the order is taken again (W10, t2168)', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** The window, and how many times it asked for a new order. */
  const watch = async () => {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    const seen = { times: 0 };
    const count = Stream.runForEach(
      resorts(() => ({ win, doc })),
      () =>
        Effect.sync(() => {
          seen.times++;
        }),
    );
    const fiber = Effect.runFork(count);
    await vi.advanceTimersByTimeAsync(0);
    return {
      seen,
      fire: (...names: string[]) => names.forEach((name) => win.dispatchEvent(new Event(name))),
      hide: (hidden: boolean) => {
        doc.hidden = hidden;
        doc.dispatchEvent(new Event('visibilitychange'));
      },
      /** Time passes; the signal then takes a turn of the Effect scheduler to arrive. */
      pass: async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await vi.advanceTimersByTimeAsync(5);
      },
      close: () => Effect.runPromise(Fiber.interrupt(fiber)),
    };
  };

  it('half a second after the window came to the front by the keys', async () => {
    const w = await watch();
    w.fire('focus');
    await w.pass(QUIET_MS - 10);
    expect(w.seen.times).toBe(0);
    await w.pass(10);
    expect(w.seen.times).toBe(1);
    await w.close();
  });

  it('not when a click brought it there, before or after the focus', async () => {
    const w = await watch();
    w.fire('pointerdown', 'focus', 'pointerup');
    await w.pass(2000);
    w.fire('focus');
    await w.pass(100);
    w.fire('pointerdown', 'pointerup');
    await w.pass(2000);
    // A press less than half a second ago counts too.
    w.fire('pointerdown', 'pointerup');
    await w.pass(QUIET_MS - 10);
    w.fire('focus');
    await w.pass(2000);
    expect(w.seen.times).toBe(0);
    await w.close();
  });

  it('a button let go outside the window does not stay pressed', async () => {
    const w = await watch();
    w.fire('pointerdown', 'blur');
    await w.pass(1000);
    w.fire('focus');
    await w.pass(QUIET_MS);
    expect(w.seen.times).toBe(1);
    await w.close();
  });

  it('at once when the window is hidden, and nothing after the page is gone', async () => {
    const w = await watch();
    w.fire('focus');
    w.hide(true);
    await w.pass(0);
    expect(w.seen.times).toBe(1);
    w.hide(false);
    await w.pass(2000);
    expect(w.seen.times).toBe(1);
    w.fire('focus');
    await w.close();
    await w.pass(2000);
    w.hide(true);
    await w.pass(2000);
    expect(w.seen.times).toBe(1);
  });
});
