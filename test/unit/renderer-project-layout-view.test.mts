// The layouts on the new project page (docs/renderer-inventory.md P34, P35, N4, P19 inside a part; m05 S7, request 11,
// part 2): the page's own root over the fake bridge. The model of the parts is tested against the legacy page in
// renderer-project-layout.test.mts; here it is what the page makes of it: which panes are shown and where, the empty
// part and its list, the dividers, the menu "Layout" with its presets, and what is read and written (`layout:get`,
// `layout:set`, `settings:set`). The work of the elements does not run: the test answers for the area (it is measured),
// for the islands (a terminal is open) and for a divider (`Grip`: a drag is told as the fraction it came to).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { RETRY_PAUSE_MS } from '../../renderer/next/src/project/layout-view.ts';
import { stubPage } from './projects-page.mts';

const tab = (sid: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title: sid,
  alive: true,
  pid: 7,
  ...more,
});
const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const SIZE = { cols: 120, rows: 40 };
const LIST = 'term:list';
const GET = 'layout:get';
const SET = 'layout:set';
/** a, c are shells (the first and the second one), b is Claude. */
const THREE = [tab('a'), tab('b', { kind: 'claude' }), tab('c')];
const key = (sid: string, kind: string, n: number) => ({ sid, kind, n });

type Page = {
  readonly fake: Fake;
  /** Each pane: its tab, whether it is shown, whether it has the focus of the layout. */
  readonly panes: () => readonly (readonly [string | undefined, boolean, boolean])[];
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  readonly measured: () => Effect.Effect<void>;
  readonly click: (el: TestHost.TestElement | undefined) => Effect.Effect<void>;
  readonly press: (id: string) => Effect.Effect<void>;
  /** A press of the mouse on an element. */
  readonly down: (el: TestHost.TestElement | undefined) => Effect.Effect<void>;
  readonly items: () => readonly (string | undefined)[];
  /** The element that has this class. */
  readonly byClass: (name: string) => readonly TestHost.TestElement[];
  /** The buttons in the empty parts, one for each tab not in view. */
  readonly slotButtons: () => readonly TestHost.TestElement[];
  readonly byTestId: (id: string) => readonly TestHost.TestElement[];
  /** The arguments of the terminal of a tab. */
  readonly given: (sid: string) => any;
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  readonly textOf: (id: string) => string;
  readonly item: (id: string) => TestHost.TestElement | undefined;
  /** A divider tells where it was dragged to. */
  readonly drag: (i: number, v: number, end?: boolean) => Effect.Effect<void>;
  /** The panel tells that "Files" is there, open or not, and the look of the window. */
  readonly files: (on: boolean) => Effect.Effect<void>;
  /** The last ask of the panel: what, and the row of the plugin. */
  readonly asked: () => readonly unknown[];
  /** What the plugins tell the page. */
  readonly told: (what: Record<string, unknown>) => Effect.Effect<void>;
  /** Whether the page tab of a plugin is in view. */
  readonly pageOn: (sid: string) => boolean | undefined;
  readonly type: (value: string) => Effect.Effect<void>;
  readonly dialogs: () => readonly string[];
  /** The cross of the i-th tab. */
  readonly cross: (i: number) => TestHost.TestElement | undefined;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the layouts of the project page', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: [] }),
      'term:attach': () => ({ ok: true }),
      'prefs:get': () => ({ imported: true, rightWidth: 410, sideOff: {}, grpOff: {} }),
      'prefs:set': () => ({ imported: true, sideOff: {}, grpOff: {} }),
      'project:info': () => PROJECT,
      [LIST]: () => ({ sessions: THREE }),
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
      const { fire, testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      const classes = (el: TestHost.TestElement) => (el.attrs['class'] ?? '').split(' ');
      const click = (el: TestHost.TestElement | undefined) =>
        Effect.suspend(() => {
          if (el) fire(el, 'click', {});
          return wait();
        });
      return yield* use({
        fake,
        panes: () =>
          all('project.pane').map((p) => [
            p.attrs['data-sid'],
            classes(p).includes('on'),
            classes(p).includes('focus'),
          ]),
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        measured: () =>
          Effect.suspend(() => {
            host
              .mounts()
              .filter((m) => m.mount.name === 'TermArea')
              .at(-1)
              ?.answer({ font: true, ...SIZE });
            return wait();
          }),
        click,
        down: (el) =>
          Effect.suspend(() => {
            if (el) fire(el, 'mousedown', { button: 0 });
            return wait();
          }),
        press: (id) => click(page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined),
        items: () => all('menu.item').map((i) => i.attrs['data-id']),
        item: (id) => all('menu.item').find((i) => i.attrs['data-id'] === id),
        byClass: (name) => page.all(Locator.className(name)) as readonly TestHost.TestElement[],
        slotButtons: () =>
          page.all(Locator.and(Locator.tag('button'), Locator.attr('data-sid'))) as readonly TestHost.TestElement[],
        byTestId: all,
        given: (sid) =>
          host
            .mounts()
            .filter((m) => m.mount.name === 'Xterm' && (m.mount.args as any).sid === sid)
            .at(-1)?.mount.args,
        byId: (id) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        textOf: (id) => page.all(Locator.attr('id', id)).map(textOf).join(''),
        drag: (i, v, end = true) =>
          Effect.suspend(() => {
            host
              .mounts()
              .filter((m) => m.mount.name === 'Grip' && (m.mount.args as any).i === i)
              .at(-1)
              ?.answer({ i, v, end });
            return wait();
          }),
        files: (on) =>
          Effect.suspend(() => {
            const right = host
              .mounts()
              .filter((m) => m.mount.name === 'RightPanel')
              .at(-1);
            right?.answer({ what: 'sized', mainW: 1600, sideW: 250, ui: 'kermach' });
            right?.answer({
              what: 'rows',
              rows: { shown: on, tabs: [{ op: 'plugin-files', text: 'Files', on }], more: [], badge: null },
            });
            return wait();
          }),
        asked: () => {
          const act = (
            host
              .mounts()
              .filter((m) => m.mount.name === 'RightPanel')
              .at(-1)?.mount.args as any
          ).act;
          return [act.n, act.what, act.id];
        },
        told: (what) =>
          Effect.suspend(() => {
            host
              .mounts()
              .filter((m) => m.mount.name === 'Plugins')
              .at(-1)
              ?.answer(what);
            return wait();
          }),
        pageOn: (sid) =>
          (
            host
              .mounts()
              .filter((m) => m.mount.name === 'Plugins')
              .at(-1)?.mount.args as any
          ).pages.find((p: { sid: string }) => p.sid === sid)?.on,
        type: (value) =>
          Effect.suspend(() => {
            for (const el of all('dialog.field').slice(0, 1)) fire(el, 'input', { value });
            return wait();
          }),
        dialogs: () => all('dialog.root').map(textOf),
        cross: (i) => all('project.tab-close')[i],
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('N4: the menu "Layout" has the five layouts; one of them shows two tabs, side by side, the focused one first', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.panes()).toEqual([
          ['a', true, false],
          ['b', false, false],
          ['c', false, false],
        ]);
        expect(page.textOf('layoutBtn')).toContain('single');
        yield* page.press('layoutBtn');
        expect(page.items()).toEqual(['k:one', 'k:cols2', 'k:cols3', 'k:one2', 'k:grid4']);
        yield* page.click(page.item('k:cols2'));
        expect(page.panes()).toEqual([
          ['a', true, true],
          ['b', true, false],
          ['c', false, false],
        ]);
        expect(page.byId('panes')?.attrs['class']).toContain('split');
        expect(page.textOf('layoutBtn')).toContain('2 columns');
        // Back to "Single": the tab on the screen stays, the split is gone.
        yield* page.press('layoutBtn');
        yield* page.click(page.item('k:one'));
        expect(page.panes()).toEqual([
          ['a', true, false],
          ['b', false, false],
          ['c', false, false],
        ]);
        expect(page.byId('panes')?.attrs['class'] ?? '').not.toContain('split');
      }),
    );
  });

  it('P35: a change is written once, 300 ms after it, with a key for each part; "Single" is written as "one"', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('layoutBtn');
        yield* page.click(page.item('k:cols2'));
        expect(page.args(SET)).toEqual([]);
        yield* page.wait(450);
        expect(page.args(SET)).toEqual([
          [{ v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 }],
        ]);
        yield* page.press('layoutBtn');
        yield* page.click(page.item('k:one'));
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([{ v: 1, kind: 'one' }]);
        expect(page.args(SET)).toHaveLength(2);
      }),
    );
  });

  it('P35: a write that waits for its 300 ms goes at once when the window is closed (beforeunload), and only once', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('layoutBtn');
        yield* page.click(page.item('k:cols2'));
        expect(page.args(SET)).toEqual([]);
        window.dispatchEvent(new Event('beforeunload'));
        yield* page.wait(20);
        expect(page.args(SET)).toEqual([
          [{ v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 }],
        ]);
        // The one that was waiting does not write again, and a close with nothing waiting writes nothing.
        yield* page.wait(450);
        window.dispatchEvent(new Event('beforeunload'));
        yield* page.wait(20);
        expect(page.args(SET)).toHaveLength(1);
      }),
    );
  });

  it('P35: after a failed write the same layout is not written again for 5 s, then it is (t399)', async () => {
    let answer: unknown = { error: 'disk full' };
    await open({ [SET]: () => answer }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('layoutBtn');
        yield* page.click(page.item('k:cols2'));
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(1);
        // Main shows the tab again: nothing changed, so nothing is written while the pause lasts.
        page.fake.fire('term:show', 'a');
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(1);
        yield* page.wait(RETRY_PAUSE_MS);
        answer = { ok: true };
        page.fake.fire('term:show', 'a');
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(2);
        expect(page.args(SET)[1]).toEqual(page.args(SET)[0]);
        // And a good write is not repeated.
        page.fake.fire('term:show', 'a');
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(2);
      }),
    );
  }, 20000);

  it('P35: the layout of the file is read before the first list; each key finds its tab, by its sid or by its kind and place', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.3], parts: [key('gone', 'shell', 1), key('b', 'claude', 0)], focus: 1 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const order = page.fake.calls.map((c) => c.ch);
        expect(order.indexOf(GET)).toBeGreaterThanOrEqual(0);
        expect(order.indexOf(GET)).toBeLessThan(order.indexOf(LIST));
        expect(page.panes()).toEqual([
          ['a', false, false],
          ['b', true, true],
          ['c', true, false],
        ]);
        expect(page.textOf('layoutBtn')).toContain('2 columns');
        // What came from the file is not written back as it is read.
        yield* page.wait(450);
        expect(page.args(SET)).toEqual([[{ ...saved, parts: [key('c', 'shell', 1), key('b', 'claude', 0)] }]]);
      }),
    );
  });

  it('P35: a tab that the daemon started again goes back into its part and takes the focus; its key waits 5 s from the loss (t192, t398)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 1 };
    const waits = { alive: false, connecting: true };
    let sessions = [tab('a', waits), tab('b', { kind: 'claude', ...waits }), tab('c')];
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.wait(3000);
        // `a` is back in the same list. `b` is not: its part is empty, it keeps the focus, and the file keeps its kind and place.
        sessions = [tab('a2'), tab('c')];
        page.fake.fire('term:changed');
        yield* page.wait(500);
        expect(page.panes()).toEqual([
          ['c', false, false],
          ['a2', true, false],
        ]);
        expect(page.byClass('lslot')).toHaveLength(1);
        yield* page.wait(500);
        const kept = { v: 1, kind: 'cols2', fr: [0.5], focus: 1 };
        expect(page.args(SET).at(-1)).toEqual([{ ...kept, parts: [key('a2', 'shell', 0), { kind: 'claude', n: 0 }] }]);
        // 6 s after the first list, 3 s after the loss: the end of the first wait does not end this one.
        yield* page.wait(2000);
        sessions = [tab('a2'), tab('b2', { kind: 'claude' }), tab('c')];
        page.fake.fire('term:changed');
        yield* page.wait(500);
        expect(page.panes()).toEqual([
          ['c', false, false],
          ['a2', true, false],
          ['b2', true, true],
        ]);
        expect(page.given('b2').focus).toBeGreaterThan(0);
        yield* page.wait(500);
        expect(page.args(SET).at(-1)).toEqual([{ ...kept, parts: [key('a2', 'shell', 0), key('b2', 'claude', 0)] }]);
      }),
    );
  }, 20000);

  it('P34: an empty part with the focus stays empty when the lists come, the first one too (project-page.js:2296)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), null], focus: 1 };
    let sessions = THREE;
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const shown = () => page.panes().filter(([, on]) => on);
        expect(shown()).toEqual([['a', true, false]]);
        expect(page.byClass('lslot')).toHaveLength(1);
        sessions = [...THREE, tab('d')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.panes()).toHaveLength(4);
        expect(shown()).toEqual([['a', true, false]]);
      }),
    );
  });

  it('P35: a page tab of the file that comes after the list goes into its part, and its new address is written (project-page.js:492, :2387)', async () => {
    const part = { sid: 'md:1', kind: 'md', url: 'a.md' };
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [part, key('a', 'shell', 0)], focus: 1 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.told({ what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 3 });
        expect(page.pageOn('md:1')).toBe(true);
        yield* page.told({ what: 'pageSet', sid: 'md:1', url: 'b.md' });
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([{ ...saved, parts: [{ ...part, url: 'b.md' }, saved.parts[1]] }]);
      }),
    );
  });

  it('P35, P25: while a tab is being made, one that waited for its start stays until its new one is known (project-page.js:2245)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 1 };
    let sessions = [tab('a', { alive: false, connecting: true }), tab('b', { kind: 'claude' })];
    let made: (v: unknown) => void = () => {};
    const create = () => new Promise((r) => void (made = r));
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }), 'term:create': create }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('addShell');
        sessions = [tab('a2'), tab('b', { kind: 'claude' })];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.panes().map(([sid]) => sid)).toEqual(['a', 'b']);
        sessions = [...sessions, tab('new')];
        made({ session: tab('new') });
        yield* page.wait(400);
        const at = Object.fromEntries(page.panes().map(([sid, on, focus]) => [sid, [on, focus]]));
        expect(at).toEqual({ a2: [true, false], b: [false, false], new: [true, true] });
      }),
    );
  });

  it('P34: a part with no tab shows the tabs not in view; a choice puts the tab there and gives the part the focus', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), null], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const slot = page.byClass('lslot');
        expect(slot).toHaveLength(1);
        expect(slot[0]?.attrs['data-part']).toBe('1');
        const buttons = page.slotButtons();
        expect(buttons.map((b) => b.attrs['data-sid'])).toEqual(['b', 'c']);
        yield* page.click(buttons[1]);
        expect(page.panes()).toEqual([
          ['a', true, false],
          ['b', false, false],
          ['c', true, true],
        ]);
        expect(page.byClass('lslot')).toHaveLength(0);
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([
          { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('c', 'shell', 1)], focus: 1 },
        ]);
      }),
    );
  });

  it('P34, t398: an agent that a plugin shows goes beside the page of the plugin; a shell, or a tab main shows, takes its place', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    // d is a shell where an agent was started by hand: main says that it takes a snapshot (t416, t417).
    const sessions = [...THREE, tab('d', { pics: true })];
    const shows = (
      sid: string,
      by: 'plugin' | 'main',
      wanted: readonly (readonly [string, boolean, boolean])[],
      page: boolean,
    ) =>
      open({ [GET]: () => saved, [LIST]: () => ({ sessions }) }, (at) =>
        Effect.gen(function* () {
          yield* at.measured();
          yield* at.told({ what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 9 });
          yield* at.told({ what: 'show', sid: 'md:1' });
          if (by === 'plugin') yield* at.told({ what: 'show', sid });
          else {
            at.fake.fire('term:show', sid);
            yield* at.wait();
          }
          expect(at.panes(), `${by} ${sid}`).toEqual(wanted);
          expect(at.pageOn('md:1'), `${by} ${sid}`).toBe(page);
        }),
      );
    // The page is in the part 0, which has the focus: the agent goes into the part 1, in place of b.
    const a = ['a', false, false] as const;
    const b = ['b', true, false] as const;
    await shows('d', 'plugin', [a, ['b', false, false], ['c', false, false], ['d', true, true]], true);
    await shows('c', 'plugin', [a, b, ['c', true, true], ['d', false, false]], false);
    await shows('d', 'main', [a, b, ['c', false, false], ['d', true, true]], false);
  });

  it('P34: a divider is kept within 0.15 and 0.85; the shares are written when it is let go, not while it moves', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.byClass('lgrip')).toHaveLength(1);
        // The first list brings the keys of the tabs: that is written once, as the legacy page does.
        yield* page.wait(450);
        expect(page.args(SET)).toEqual([[saved]]);
        yield* page.drag(0, 0.99, false);
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(1);
        yield* page.drag(0, 0.99, true);
        yield* page.wait(450);
        expect(page.args(SET)).toEqual([[saved], [{ ...saved, fr: [0.85] }]]);
      }),
    );
  });

  it('P34: in 3 columns the middle part is 0.15 wide at least, whichever divider is dragged', async () => {
    const saved = {
      v: 1,
      kind: 'cols3',
      fr: [0.3, 0.6],
      parts: [key('a', 'shell', 0), key('b', 'claude', 0), key('c', 'shell', 1)],
      focus: 0,
    };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.wait(450);
        yield* page.drag(0, 0.9);
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([{ ...saved, fr: [0.45, 0.6] }]);
      }),
    );
  });

  it('P34: a click in a part gives it the focus; the tab there is on the screen', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.panes().map((p) => p[2])).toEqual([true, false, false]);
        const pane = (yield* Effect.succeed(page.byClass('pane'))).find((p) => p.attrs['data-sid'] === 'b');
        yield* page.down(pane);
        expect(page.panes().map((p) => p[2])).toEqual([false, true, false]);
        expect(page.textOf('curTab')).toContain('b');
      }),
    );
  });

  it('P34: the focus that comes into a part without a press chooses it too, a terminal or an empty part (project-page.js:724)', async () => {
    const parts = [key('a', 'shell', 0), key('b', 'claude', 0), null];
    const saved = { v: 1, kind: 'cols3', fr: [0.3, 0.6], parts, focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const come = (el: TestHost.TestElement | undefined) => {
          if (el) Locator.fire(el, 'focusin', { within: false });
          return page.wait();
        };
        yield* come(page.byClass('pane').find((p) => p.attrs['data-sid'] === 'b'));
        expect(page.panes().map((p) => p[2])).toEqual([false, true, false]);
        yield* come(page.byClass('lslot')[0]);
        expect(page.panes().map((p) => p[2])).toEqual([false, false, false]);
        expect(page.byClass('lslot')[0]?.attrs['class']).toContain('focus');
      }),
    );
  });

  it('P34: only the terminal of the tab on the screen is asked to take the focus; one in view in another part is when chosen (project-page.js:596)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        // 0: it does not take the focus (island.ts).
        const takes = () => ['a', 'b', 'c'].map((sid) => page.given(sid).focus > 0);
        expect(page.panes().map((p) => p[1])).toEqual([true, true, false]);
        expect(takes()).toEqual([true, false, false]);
        yield* page.click(page.byTestId('project.tab')[1]);
        expect(takes()).toEqual([false, true, false]);
      }),
    );
    // A layout of the file: the keys go to the part that had the focus when it was saved.
    await open({ [GET]: () => ({ ...saved, focus: 1 }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(['a', 'b', 'c'].map((sid) => page.given(sid).focus > 0)).toEqual([false, true, false]);
        expect(page.panes().map((p) => p[2])).toEqual([false, true, false]);
      }),
    );
  });

  it('P34: a click on a tab moves the focus to its part; a tab not in view takes the place in the focused part, in the strip and in the list (project-page.js:596, :605)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    for (const id of ['project.tab', 'project.row'])
      await open({ [GET]: () => saved }, (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          const click = (sid: string) => page.click(page.byTestId(id).find((e) => e.attrs['data-sid'] === sid));
          const takes = () => ['a', 'b', 'c'].filter((sid) => page.given(sid).focus > 0);
          yield* click('b');
          expect([page.panes(), takes()], id).toEqual([
            [
              ['a', true, false],
              ['b', true, true],
              ['c', false, false],
            ],
            ['b'],
          ]);
          yield* click('c');
          expect([page.panes(), takes()], id).toEqual([
            [
              ['a', true, false],
              ['b', false, false],
              ['c', true, true],
            ],
            ['c'],
          ]);
          yield* page.wait(450);
          expect(page.args(SET).at(-1), id).toEqual([
            { ...saved, parts: [key('a', 'shell', 0), key('c', 'shell', 1)], focus: 1 },
          ]);
        }),
      );
  });

  it('P34, P29: a new tab, or the tab of an error, takes the focused part at once, before any list (project-page.js:596, :605)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 1 };
    for (const [name, answer] of [
      ['made', () => ({ session: tab('new') })],
      ['refused', () => ({ error: 'no' })],
    ] as const)
      await open({ [GET]: () => saved, 'term:create': answer }, (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          const lists = page.args(LIST).length;
          yield* page.press('addShell');
          expect(page.args(LIST), name).toHaveLength(lists);
          expect(
            page.panes().map(([, on, focus]) => [on, focus]),
            name,
          ).toEqual([
            [true, false],
            [false, false],
            [false, false],
            [true, true],
          ]);
        }),
      );
  });

  /** A tab as main gives it to a plugin that opened it. */
  const openedTab = (sid: string, kind: string) => ({
    sid,
    kind,
    title: sid,
    color: '',
    runs: '',
    icon: '',
    bypass: false,
    warm: false,
    warmLast: null,
    ...{
      ctxWin: '',
      ctxRun: '',
      card: false,
      state: '',
      alive: true,
      hidden: false,
      connecting: false,
    },
    ...{
      failed: false,
      notice: '',
    },
  });

  it('P35: a part that waits for its tab takes one that a plugin opened and does not show, at once; the keys stay (project-page.js:759)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('gone', 'claude', 1)], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const keys = page.given('a').focus;
        expect(page.byClass('lslot')).toHaveLength(1);
        yield* page.told({ what: 'opened', tab: openedTab('quiet', 'claude'), focus: false });
        expect(page.panes()).toContainEqual(['a', true, true]);
        expect(page.panes()).toContainEqual(['quiet', true, false]);
        expect(page.byClass('lslot')).toHaveLength(0);
        expect(page.given('a').focus).toBe(keys);
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([{ ...saved, parts: [key('a', 'shell', 0), key('quiet', 'claude', 1)] }]);
      }),
    );
  });

  it('P34: `host.pages.show` of a tab that is not on the page does nothing, and does not show it when it comes (project-page.js:2390)', async () => {
    let sessions = THREE;
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.wait(300);
        const lists = page.args(LIST).length;
        yield* page.told({ what: 'show', sid: 'd' });
        yield* page.wait(300);
        expect(page.args(LIST)).toHaveLength(lists);
        sessions = [...THREE, tab('d')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.panes().filter(([, on]) => on)).toEqual([['a', true, false]]);
      }),
    );
  });

  it('P34: a tab a plugin opened takes the focused part, and with `focus: false` it takes none and the keys stay (t706)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 1 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const opened = (sid: string, focus: boolean) => {
          const session = { kind: 'shell', color: '', runs: '', icon: '', bypass: false, warm: false, warmLast: null };
          const more = {
            ctxWin: '',
            ctxRun: '',
            card: false,
            state: '',
            alive: true,
            hidden: false,
            connecting: false,
          };
          const made = { ...session, ...more, sid, title: sid, failed: false, notice: '' };
          return page.told({ what: 'opened', tab: made, focus });
        };
        const keys = page.given('b').focus;
        yield* opened('quiet', false);
        expect(page.panes().find(([sid]) => sid === 'quiet')).toEqual(['quiet', false, false]);
        expect(page.panes()).toContainEqual(['b', true, true]);
        expect(page.given('b').focus).toBe(keys);
        yield* opened('loud', true);
        expect(page.panes()).toContainEqual(['a', true, false]);
        expect(page.panes()).toContainEqual(['b', false, false]);
        expect(page.panes()).toContainEqual(['loud', true, true]);
      }),
    );
  });

  it('P14, P34: a tab in view in another part is marked `vis` in the list and in the strip (project-page.js:871)', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    await open({ [GET]: () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const marks = (id: string) =>
          page.byTestId(id).map((e) => (e.attrs['class'] ?? '').split(' ').filter((c) => c === 'on' || c === 'vis'));
        const want = { a: ['on'], b: ['vis'], c: [] };
        for (const id of ['project.row', 'project.tab'])
          expect(Object.fromEntries(page.byTestId(id).map((e, i) => [e.attrs['data-sid'], marks(id)[i]]))).toEqual(
            want,
          );
      }),
    );
  });

  it('P34: a preset gives each part the first tab of its kind, and its shares; the preset is a choice of the menu', async () => {
    const presets = [
      { name: 'Two', kind: 'cols2', fr: [0.4], parts: ['claude', 'terminal'], files: { open: true, width: 520 } },
    ];
    await open(
      { 'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: presets }) },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.files(false);
          yield* page.press('layoutBtn');
          expect(page.items()).toEqual(['k:one', 'k:cols2', 'k:cols3', 'k:one2', 'k:grid4', 'p:0', 'del']);
          yield* page.click(page.item('p:0'));
          expect(page.panes().map((p) => p[1])).toEqual([true, true, false]);
          // "Files": the width of the right panel is the preset's.
          expect(page.args('prefs:set')).toEqual([[{ rightWidth: 520 }]]);
          yield* page.wait(450);
          expect(page.args(SET)).toEqual([
            [{ v: 1, kind: 'cols2', fr: [0.4], parts: [key('b', 'claude', 0), key('a', 'shell', 0)], focus: 1 }],
          ]);
        }),
    );
  });

  it('N4: "Save as preset" asks for a name and adds the preset, with the kinds of the tabs, to the settings; the 21st is refused', async () => {
    let list: unknown[] = [];
    await open(
      {
        'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: list }),
        'settings:set': () => ({ ok: true }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.press('layoutBtn');
          // Not in "Single": nothing to save.
          expect(page.items()).not.toContain('save');
          yield* page.click(page.item('k:cols2'));
          yield* page.press('layoutBtn');
          expect(page.items().slice(-1)).toEqual(['save']);
          yield* page.click(page.item('save'));
          expect(page.dialogs()).toHaveLength(1);
          yield* page.type('Mine');
          yield* page.click(page.byClass('ok')[0]);
          const sent = page.args('settings:set');
          expect(sent).toHaveLength(1);
          expect(sent[0]?.[0]).toMatchObject({
            layoutPresets: [
              {
                name: 'Mine',
                kind: 'cols2',
                fr: [0.5],
                parts: ['terminal', 'claude'],
                files: { open: false, width: 410 },
              },
            ],
          });
        }),
    );
    list = Array.from({ length: 20 }, (_, i) => ({
      name: `p${i}`,
      kind: 'cols2',
      fr: [0.5],
      parts: ['', ''],
      files: { open: false, width: 350 },
    }));
    await open(
      { 'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: list }) },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.press('layoutBtn');
          yield* page.click(page.item('k:cols2'));
          yield* page.press('layoutBtn');
          yield* page.click(page.item('save'));
          yield* page.type('Twenty one');
          yield* page.click(page.byClass('ok')[0]);
          expect(page.args('settings:set')).toEqual([]);
          expect(page.dialogs()).toHaveLength(1);
          expect(page.dialogs()[0]).toContain('20');
        }),
    );
  });

  it('P34: a preset opens or closes "Files" by the row of the plugin, and is saved with "Files" as it is now (project-page.js:1874, :1910)', async () => {
    const parts = ['terminal', 'claude'];
    const presets = [
      { name: 'Open', kind: 'cols2', fr: [0.5], parts, files: { open: true, width: 520 } },
      { name: 'Shut', kind: 'cols2', fr: [0.5], parts, files: { open: false, width: 300 } },
    ];
    await open(
      {
        'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: presets }),
        'settings:set': () => ({ ok: true }),
        // No width was chosen: the one of the look is kept in the preset.
        'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {} }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          const item = (id: string) =>
            Effect.gen(function* () {
              yield* page.press('layoutBtn');
              yield* page.click(page.item(id));
            });
          const saved = (name: string) =>
            Effect.gen(function* () {
              yield* item('save');
              yield* page.type(name);
              yield* page.click(page.byClass('ok')[0]);
              const last = page.args('settings:set').at(-1)?.[0] as { layoutPresets: { files: unknown }[] };
              return last.layoutPresets.at(-1)?.files;
            });
          // The plugin "Files" is not on the page: neither its panel nor the width is touched.
          yield* item('p:0');
          expect([page.asked()[0], page.args('prefs:set')]).toEqual([0, []]);
          yield* page.files(false);
          expect(yield* saved('A')).toEqual({ open: false, width: 380 });
          // Closed already: nothing is pressed, and the width of a preset with "Files" closed is not taken.
          yield* item('p:1');
          expect([page.asked()[0], page.args('prefs:set')]).toEqual([0, []]);
          yield* item('p:0');
          expect([page.asked(), page.args('prefs:set')]).toEqual([[1, 'row', 'plugin-files'], [[{ rightWidth: 520 }]]]);
          yield* page.files(true);
          expect(yield* saved('B')).toEqual({ open: true, width: 520 });
          // Open already: no press.
          yield* item('p:0');
          expect(page.asked()[0]).toBe(1);
          yield* item('p:1');
          expect(page.asked()).toEqual([2, 'row', 'plugin-files']);
        }),
    );
  });

  it('N4, P34: after a layout is chosen, a preset is saved or its delete is left, the tab on the screen gets the focus back (project-page.js:843, :1898-1928)', async () => {
    const presets = [
      { name: 'One', kind: 'cols2', fr: [0.5], parts: ['terminal', 'claude'], files: { open: false, width: 350 } },
    ];
    await open(
      {
        'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: presets }),
        'settings:set': () => ({ ok: true }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          const focus = () => page.given('a').focus as number;
          const start = focus();
          const item = (id: string) =>
            Effect.gen(function* () {
              yield* page.press('layoutBtn');
              yield* page.click(page.item(id));
            });
          yield* item('k:cols2');
          expect(focus()).toBe(start + 1);
          yield* item('p:0');
          expect(focus()).toBe(start + 2);
          // While the name is asked, the focus is of the dialog.
          yield* item('save');
          expect(focus()).toBe(start + 2);
          yield* page.type('Mine');
          yield* page.click(page.byClass('ok')[0]);
          expect(focus()).toBe(start + 3);
          yield* item('del');
          yield* page.click(page.item('0'));
          expect([page.dialogs().length, focus()]).toEqual([1, start + 3]);
          yield* page.click(page.byClass('cancel')[0]);
          expect([page.dialogs().length, focus()]).toEqual([0, start + 4]);
        }),
    );
  });

  it('N4: "Delete preset" asks which one and then whether; only a yes takes it out of the settings', async () => {
    const presets = [
      { name: 'One', kind: 'cols2', fr: [0.5], parts: ['', ''], files: { open: false, width: 350 } },
      { name: 'Two', kind: 'cols3', fr: [0.3, 0.6], parts: ['', '', ''], files: { open: false, width: 350 } },
    ];
    await open(
      {
        'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: presets }),
        'settings:set': () => ({ ok: true }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.press('layoutBtn');
          expect(page.items().slice(-1)).toEqual(['del']);
          yield* page.click(page.item('del'));
          expect(page.items()).toEqual(['0', '1']);
          yield* page.click(page.item('1'));
          expect(page.dialogs()).toHaveLength(1);
          expect(page.dialogs()[0]).toContain('Two');
          yield* page.click(page.byClass('cancel')[0]);
          expect(page.args('settings:set')).toEqual([]);
          yield* page.press('layoutBtn');
          yield* page.click(page.item('del'));
          yield* page.click(page.item('0'));
          yield* page.click(page.byClass('yes')[0]);
          expect(page.args('settings:set')).toEqual([[{ layoutPresets: [presets[1]] }]]);
        }),
    );
  });

  it('P19: a tab that goes to the background leaves its part; the focused part takes a tab that is not in view', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'claude', 0)], focus: 0 };
    let sessions: unknown[] = THREE;
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        page.fake.fire('term:hide', 'a');
        sessions = [tab('a', { hidden: true }), tab('b', { kind: 'claude' }), tab('c')];
        yield* page.wait(350);
        expect(page.panes()).toEqual([
          ['b', true, false],
          ['c', true, true],
        ]);
      }),
    );
  });
  it('P19: a closed tab leaves its part; the focused part takes a tab that is not in view, and the layout is written', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('c', 'shell', 1)], focus: 0 };
    let sessions: unknown[] = THREE;
    const close = (sid: string) => {
      sessions = sessions.filter((x) => (x as { sid: string }).sid !== sid);
      return { ok: true };
    };
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }), 'term:close': close }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.click(page.cross(0));
        expect(page.args('term:close')).toEqual([['a']]);
        expect(page.panes()).toEqual([
          ['b', true, true],
          ['c', true, false],
        ]);
        expect(page.byClass('lslot')).toHaveLength(0);
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([
          { v: 1, kind: 'cols2', fr: [0.5], parts: [key('b', 'claude', 0), key('c', 'shell', 0)], focus: 0 },
        ]);
      }),
    );
  });

  it('P19: a tab closed in a part without the focus leaves that part empty; the focus stays', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('c', 'shell', 1)], focus: 0 };
    let sessions: unknown[] = THREE;
    const close = (sid: string) => {
      sessions = sessions.filter((x) => (x as { sid: string }).sid !== sid);
      return { ok: true };
    };
    await open({ [GET]: () => saved, [LIST]: () => ({ sessions }), 'term:close': close }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.click(page.cross(2));
        expect(page.args('term:close')).toEqual([['c']]);
        expect(page.panes()).toEqual([
          ['a', true, true],
          ['b', false, false],
        ]);
        expect(page.byClass('lslot')).toHaveLength(1);
        yield* page.wait(450);
        expect(page.args(SET).at(-1)).toEqual([
          { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), null], focus: 0 },
        ]);
      }),
    );
  });

  it('P19: a close that main refuses keeps the layout as it is, and nothing is written', async () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('c', 'shell', 1)], focus: 0 };
    await open({ [GET]: () => saved, 'term:close': () => ({ error: 'busy' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        // A list after the read writes the layout once as it is (`written` starts empty); the close comes after it.
        page.fake.fire('term:changed');
        yield* page.wait(450);
        const before = page.args(SET).length;
        yield* page.click(page.cross(0));
        expect(page.args('term:close')).toEqual([['a']]);
        expect(page.panes()).toEqual([
          ['a', true, true],
          ['b', false, false],
          ['c', true, false],
        ]);
        yield* page.wait(450);
        expect(page.args(SET)).toHaveLength(before);
      }),
    );
  });
});
