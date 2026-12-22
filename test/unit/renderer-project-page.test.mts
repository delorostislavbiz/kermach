// The minimal project page (docs/plan-migration-05.md S6, docs/renderer-inventory.md P25, P37, P38): the page's own root
// component over the fake bridge. The work of the elements does not run here: the test answers for the area of the
// terminals (the font is there, the place is measured) and for the islands (the terminal is open). The whole of it with a
// live daemon is test/smoke/term-next.cjs.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { ProjectFrameCases } from '../../renderer/next/src/project/frame.cases.ts';
import { mainOf, PLUGINS, SETTINGS } from '../../renderer/next/src/shared/settings/fixtures.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { legacyLines, russianTexts } from './journal-lines.mts';
import { ROOT } from './legacy-page.mts';
import { stubPage } from './projects-page.mts';

/** A tab as main gives it: the fields the page reads, and one it does not. */
const tab = (sid: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title: sid,
  alive: true,
  pid: 7,
  ...more,
});
/** The project of the window, as main gives it (`project:info`). */
const PROJECT = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' };
const SIZE = { cols: 120, rows: 40 };
const LIST = 'term:list';

type Page = {
  readonly fake: Fake;
  /** Each pane: its tab, and whether it is shown. */
  readonly panes: () => readonly (readonly [string | undefined, boolean])[];
  /** The arguments of the calls of a channel. */
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The area of the terminals is measured (its font is loaded). */
  readonly measured: () => Effect.Effect<void>;
  /** The island of a tab is open and has claimed it. */
  readonly opened: (sid: string) => Effect.Effect<void>;
  /** The person asks for the screen of a tab again, with Ctrl+Shift+R. */
  readonly redraw: (sid: string) => Effect.Effect<void>;
  /** The island of a tab tells the page something. */
  readonly tells: (sid: string, told: object) => Effect.Effect<void>;
  /** The questions on the page, by their words. */
  readonly questions: () => readonly string[];
  readonly click: (id: string) => Effect.Effect<void>;
  /** The items of the menu on the page. */
  readonly items: () => readonly (string | undefined)[];
  /** What the island of a tab is given now. */
  readonly given: (sid: string) => any;
  /** What the function for `kermach tab buffer` knows. */
  readonly offered: () => unknown;
  readonly wait: (ms?: number) => Effect.Effect<void>;
  /** The element with this id of the legacy markup. */
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  /** Its text. */
  readonly textOf: (id: string) => string;
  /** A click on it. */
  readonly press: (id: string) => Effect.Effect<void>;
  /** The live mount of the island of a tab: the same one while the island is not made again. */
  readonly island: (sid: string) => unknown;
};

describe('renderer/next: the minimal project page', () => {
  let stub: ReturnType<typeof stubPage>;
  beforeEach(() => void (stub = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 125, termFont: 20, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'project:info': () => PROJECT,
      // The menu "+" reads the agents as the page starts (request 9 of S7): none, and no key.
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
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
      const tells = (sid: string, what: object) =>
        Effect.suspend(() => {
          mount('Xterm', sid)?.answer(what);
          return wait();
        });
      const told = (sid: string, what: string) => tells(sid, { what, ...SIZE, renderer: 'dom', unicode: '11' });
      const { fire, testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      return yield* use({
        fake,
        panes: () =>
          all('project.pane').map((p) => [p.attrs['data-sid'], (p.attrs['class'] ?? '').split(' ').includes('on')]),
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        measured: () =>
          Effect.suspend(() => {
            mount('TermArea')?.answer({ font: true, ...SIZE });
            return wait();
          }),
        opened: (sid) => told(sid, 'opened'),
        redraw: (sid) => told(sid, 'redraw'),
        tells,
        questions: () => all('dialog.root').map(textOf),
        items: () => all('menu.item').map((i) => i.attrs['data-id']),
        click: (id) =>
          Effect.suspend(() => {
            for (const el of all(id).slice(0, 1)) fire(el, 'click', {});
            return wait();
          }),
        given: (sid) => mount('Xterm', sid)?.mount.args,
        offered: () => mount('TermBuffer')?.mount.args,
        wait,
        byId: (id) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        textOf: (id) => page.all(Locator.attr('id', id)).map(textOf).join(''),
        press: (id) =>
          Effect.suspend(() => {
            for (const el of page.all(Locator.attr('id', id)).slice(0, 1)) fire(el, 'click', {});
            return wait();
          }),
        island: (sid) => mount('Xterm', sid),
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  it('P37: the first list has `open` and the measured size, the next ones nothing (project-page.js:2803)', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        expect(page.args(LIST)).toEqual([]);
        yield* page.measured();
        expect(page.args(LIST)).toEqual([[{ open: true, ...SIZE }], [undefined]]);
        // The area may tell its size again; main would start again a tab the person has ended.
        yield* page.measured();
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.args(LIST)).toEqual([[{ open: true, ...SIZE }], [undefined], [undefined]]);
      }),
    );
  });

  it('P37: the place is measured with the font of the settings, divided by the zoom, and not before they are read', async () => {
    let answer: (settings: unknown) => void = () => {};
    const slow = new Promise((r) => (answer = r));
    await open({ 'settings:get': () => slow, [LIST]: () => ({ sessions: [tab('a')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.wait();
        answer({ uiZoom: 125, termFont: 20, plugins: {}, agents: {} });
        yield* page.wait();
        yield* page.measured();
        expect(page.given('a')).toMatchObject({ sid: 'a', font: 16, on: true, notice: '' });
      }),
    );
  });

  it('P37: no tabs: no second list until something changes', async () => {
    let sessions: unknown[] = [];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.args(LIST)).toHaveLength(1);
        sessions = [tab('a')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.args(LIST)).toEqual([[{ open: true, ...SIZE }], [undefined]]);
        expect(page.panes()).toEqual([['a', true]]);
      }),
    );
  });

  it('P25: a pane for each tab, the first one shown; a tab in the background has none', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('h', { hidden: true }), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.panes()).toEqual([
          ['a', true],
          ['b', false],
        ]);
        expect(page.given('b')).toMatchObject({ on: false });
      }),
    );
  });

  it('P38: each tab is attached when its terminal is open, with its size; showing another attaches nothing', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.args('term:attach')).toEqual([]);
        yield* page.opened('a');
        yield* page.opened('b');
        const both = [
          ['a', SIZE.cols, SIZE.rows],
          ['b', SIZE.cols, SIZE.rows],
        ];
        expect(page.args('term:attach')).toEqual(both);
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.panes()).toEqual([
          ['a', false],
          ['b', true],
        ]);
        expect(page.given('b')).toMatchObject({ on: true });
        expect(page.args('term:attach')).toEqual(both);
      }),
    );
  });

  // divergence: D-056
  it('D-056: the second tab of a list is attached while the attach of the first has no answer', async () => {
    const answer = (sid: string) => (sid === 'a' ? new Promise(() => {}) : { ok: true });
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }), 'term:attach': answer }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        yield* page.opened('b');
        expect(page.args('term:attach').map(([sid]) => sid)).toEqual(['a', 'b']);
      }),
    );
  });

  it('P38: main shows the tab on the screen once more: its terminal gets the focus back, as the legacy `show` (:596)', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        const focus = Number(page.given('a')['focus']);
        page.fake.fire('term:show', 'a');
        yield* page.wait();
        expect(page.given('a')).toMatchObject({ on: true, focus: focus + 1 });
        // Another tab gets the focus as it comes on the screen, and the one it left gets none.
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.given('b')).toMatchObject({ on: true });
        expect(page.given('a')).toMatchObject({ on: false, focus: 0 });
      }),
    );
  });

  it('P38: a tab to show that is not here yet: the list is asked, and the tab is shown when it comes', async () => {
    let sessions = [tab('a')];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        sessions = [tab('a'), tab('b')];
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.args(LIST)).toHaveLength(3);
        expect(page.panes()).toEqual([
          ['a', false],
          ['b', true],
        ]);
      }),
    );
  });

  it('P38: a tab to show in a window without tabs: the list is asked then too (t253)', async () => {
    let sessions: unknown[] = [];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        sessions = [tab('a'), tab('b')];
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.args(LIST)).toHaveLength(2);
        expect(page.panes()).toEqual([
          ['a', false],
          ['b', true],
        ]);
      }),
    );
  });

  it('P25: a tab without a live terminal says why and is not attached; the one that starts takes its place', async () => {
    let sessions = [tab('a', { alive: false, connecting: true, notice: 'connecting…' }), tab('b')];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        expect(page.args('term:attach')).toEqual([]);
        expect(page.given('a')).toMatchObject({ on: true, notice: 'connecting…' });
        sessions = [tab('a2'), tab('b')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        // The pane of `b` is not moved: the new one is added after it.
        expect(page.panes()).toEqual([
          ['b', false],
          ['a2', true],
        ]);
      }),
    );
  });

  it('request 19: a tab the page made (term:create) or a plugin opened is attached by main already: its first claim asks for no attach; a redraw does', async () => {
    await open(
      {
        [LIST]: () => ({ sessions: [tab('a')] }),
        'term:create': () => ({ session: tab('made') }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.opened('a');
          yield* page.click('project.new-tab');
          yield* page.click('project.plus.shell');
          yield* page.opened('made');
          expect(page.args('term:attach').map(([sid]) => sid)).toEqual(['a']);
          yield* page.redraw('made');
          expect(page.args('term:attach').map(([sid]) => sid)).toEqual(['a', 'made']);
        }),
    );
  });
  it('request 19: the window asks main for its project once, and once more after `project:changed`, as the legacy page (project-page.js:39-43)', async () => {
    let project = PROJECT;
    await open({ [LIST]: () => ({ sessions: [tab('a')] }), 'project:info': () => project }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.args('project:info')).toHaveLength(1);
        expect(page.textOf('pName')).toBe('Shop');
        project = { ...PROJECT, name: 'Store' };
        page.fake.fire('project:changed');
        yield* page.wait(60);
        expect(page.args('project:info')).toHaveLength(2);
        expect(page.textOf('pName')).toBe('Store');
      }),
    );
  });
  it('request 19: a list that comes while a new tab is being made does not add that tab: it comes with the answer of term:create, as the legacy `creating` holds it', async () => {
    let answer: (v: unknown) => void = () => {};
    const sessions = [tab('a')];
    await open(
      {
        [LIST]: () => ({ sessions }),
        'term:create': () => new Promise((r) => (answer = r)),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.opened('a');
          yield* page.click('project.new-tab');
          yield* page.click('project.plus.shell');
          sessions.push(tab('made'));
          page.fake.fire('term:changed');
          yield* page.wait(60);
          expect(page.panes().map(([sid]) => sid)).toEqual(['a']);
          answer({ session: tab('made') });
          yield* page.wait(60);
          expect(page.panes().map(([sid]) => sid)).toEqual(['a', 'made']);
          yield* page.opened('made');
          expect(page.args('term:attach').map(([sid]) => sid)).toEqual(['a']);
        }),
    );
  });
  for (const [end, made] of [
    ['the tab', { session: tab('made') }],
    ['a refusal', { error: 'no shell' }],
  ] as const)
    it(`request 19: a list that comes during term:create keeps the background, and a tab of another maker in it is shown once term:create answers with ${end} (project-page.js:2215, :2245, :1633)`, async () => {
      let answer: (v: unknown) => void = () => {};
      const sessions = [tab('a'), tab('back', { hidden: true })];
      await open(
        { [LIST]: () => ({ sessions: [...sessions] }), 'term:create': () => new Promise((r) => (answer = r)) },
        (page) =>
          Effect.gen(function* () {
            yield* page.measured();
            const back = () => (page.offered() as { hidden: string[] }).hidden;
            expect(back()).toEqual(['back']);
            yield* page.click('project.new-tab');
            yield* page.click('project.plus.shell');
            sessions.push(tab('other'));
            page.fake.fire('term:changed');
            yield* page.wait(60);
            expect(back()).toEqual(['back']);
            expect(page.panes().map(([sid]) => sid)).toEqual(['a']);
            answer(made);
            // The list is asked again by the page itself: no event comes any more.
            yield* page.wait(400);
            expect(page.panes().map(([sid]) => sid)).toContain('other');
            expect(back()).toEqual(['back']);
          }),
      );
    });
  // Main writes a new tab into the project's file after it is attached; a list asked before that appends the tab itself and
  // says so in main.log. The legacy page never asks then (`creating`, project-page.js:2208, 2318).
  for (const [what, before] of [
    ['the first tab of the window', []],
    ['one more tab', [tab('a')]],
  ] as const)
    it(`P37: term:changed during term:create of ${what}: the list is asked after the answer, once`, async () => {
      let answer: (v: unknown) => void = () => {};
      const sessions = [...before];
      await open(
        { [LIST]: () => ({ sessions: [...sessions] }), 'term:create': () => new Promise((r) => (answer = r)) },
        (page) =>
          Effect.gen(function* () {
            yield* page.measured();
            yield* page.wait(300);
            const asked = page.args(LIST).length;
            yield* page.click('project.new-tab');
            yield* page.click('project.plus.shell');
            sessions.push(tab('made'));
            page.fake.fire('term:changed');
            yield* page.wait(60);
            page.fake.fire('term:changed');
            yield* page.wait(400);
            expect(page.args('term:create')).toHaveLength(1);
            expect(page.args(LIST)).toHaveLength(asked);
            answer({ session: tab('made') });
            yield* page.wait(400);
            expect(page.args(LIST)).toHaveLength(asked + 1);
            expect(page.panes().map(([sid]) => sid)).toEqual([...before.map((t) => t.sid), 'made']);
          }),
      );
    });
  it('X12: a redraw is one more attach of that tab; a tab that waits for its start or has ended asks for none', async () => {
    const sessions = [tab('a'), tab('b', { connecting: true }), tab('c', { alive: false })];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        for (const sid of ['a', 'b', 'c']) yield* page.opened(sid);
        const before = page.args('term:attach').length;
        for (const sid of ['a', 'b', 'c']) yield* page.redraw(sid);
        expect(page.args('term:attach').slice(before)).toEqual([['a', SIZE.cols, SIZE.rows]]);
      }),
    );
  });

  it('X12: a redraw that main refuses says why; the tab has no terminal then, so the next redraw asks nothing', async () => {
    let answer: unknown = { ok: true };
    const handlers = { [LIST]: () => ({ sessions: [tab('a')] }), 'term:attach': () => answer };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        answer = { error: 'no link' };
        yield* page.redraw('a');
        expect(page.given('a')).toMatchObject({ notice: 'no link' });
        yield* page.redraw('a');
        expect(page.args('term:attach')).toHaveLength(2);
      }),
    );
  });

  it('X12: a redraw whose call fails says why; the tab lives on, so the next redraw asks again (project-page.js:447)', async () => {
    let answer = (): unknown => ({ ok: true });
    const handlers = { [LIST]: () => ({ sessions: [tab('a')] }), 'term:attach': () => answer() };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        for (const attaches of [2, 3]) {
          let fail: (e: Error) => void = () => {};
          answer = () => new Promise((_, reject) => (fail = reject));
          yield* page.redraw('a');
          expect(page.args('term:attach')).toHaveLength(attaches);
          // The words of the time before are forgotten, so the same ones are written again.
          expect(page.given('a')).toMatchObject({ notice: '' });
          fail(new Error('no handler'));
          yield* page.wait();
          expect(page.given('a')).toMatchObject({ notice: 'no handler' });
        }
        answer = () => ({ ok: true });
        yield* page.redraw('a');
        expect(page.args('term:attach')).toHaveLength(4);
        expect(page.given('a')).toMatchObject({ notice: '' });
        // It is alive for a lost link too.
        page.fake.fire('term:lost');
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.given('a')).toMatchObject({ link: 1 });
      }),
    );
  });

  it('divergence: D-052 an attach whose call fails, the first or after a lost link: the tab says why and lives on, the others are attached', async () => {
    const answer = (sid: string) => (sid === 'a' ? Promise.reject(new Error('no handler')) : { ok: true });
    const handlers = { [LIST]: () => ({ sessions: [tab('a'), tab('b')] }), 'term:attach': answer };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        for (const link of [0, 1]) {
          const was = page.args('term:attach').length;
          yield* page.opened('a');
          yield* page.opened('b');
          expect(page.args('term:attach').slice(was)).toEqual([
            ['a', SIZE.cols, SIZE.rows],
            ['b', SIZE.cols, SIZE.rows],
          ]);
          expect(page.given('a')).toMatchObject({ link, notice: 'no handler' });
          expect(page.given('b')).toMatchObject({ link, notice: '' });
          yield* page.redraw('a');
          expect(page.args('term:attach')).toHaveLength(was + 3);
          page.fake.fire('term:lost');
          page.fake.fire('term:changed');
          yield* page.wait(300);
        }
      }),
    );
  });

  it('X3: a tab that main asks to show knows when it was asked; the one that came by itself does not', async () => {
    let sessions = [tab('a'), tab('b', { connecting: true })];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.given('a').asked).toBe(0);
        const from = performance.now();
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        const { asked } = page.given('b');
        expect(asked).toBeGreaterThanOrEqual(from);
        expect(asked).toBeLessThanOrEqual(performance.now());
        // The same tab asked for again is not a switch.
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.given('b').asked).toBe(asked);
        // It did not start, and its neighbour takes its place.
        sessions = [tab('a')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.given('a')).toMatchObject({ on: true, asked: 0 });
      }),
    );
  });

  it('P22: a lost link is written in each live tab; after it each is attached again, with the size it has then (t150)', async () => {
    const lost = 'connection to the terminal daemon lost — waiting for it to come back';
    let sessions = [tab('a'), tab('b'), tab('c')];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        for (const sid of ['a', 'b', 'c']) yield* page.opened(sid);
        for (const round of [1, 2]) {
          const was = page.args('term:attach').length;
          page.fake.fire('term:lost');
          yield* page.wait();
          expect(page.given('a')).toMatchObject({ notice: lost });
          expect(page.args('term:attach')).toHaveLength(was);
          // The link is back, the list is the same but for a tab that the daemon does not have any more.
          sessions = [tab('a'), tab('b')];
          page.fake.fire('term:changed');
          yield* page.wait(300);
          // The island is asked for its size again, and the words are forgotten: a second loss writes them again.
          expect(page.given('a')).toMatchObject({ link: round, notice: '' });
          expect(page.given('b')).toMatchObject({ link: round });
          expect(page.given('c')).toMatchObject({ link: 0 });
          yield* page.opened('a');
          expect(page.args('term:attach').slice(was)).toEqual([['a', SIZE.cols, SIZE.rows]]);
        }
        expect(page.args('term:log')).toHaveLength(1);
      }),
    );
  });

  it('P23: a tab that goes to the background leaves the page, and a list on its way does not bring it back (d307)', async () => {
    let sessions = [tab('a'), tab('b'), tab('c')];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        page.fake.fire('term:show', 'c');
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        page.fake.fire('term:hide', 'b');
        yield* page.wait(300);
        // The one that was open before it is shown (t76).
        expect(page.panes()).toEqual([
          ['a', false],
          ['c', true],
        ]);
        // Nobody asked for it now, so its switch is not counted from the old question (X3).
        expect(page.given('c')).toMatchObject({ asked: 0 });
        sessions = [tab('a'), tab('b', { hidden: true }), tab('c')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.panes()).toHaveLength(2);
        sessions = [tab('a'), tab('b'), tab('c')];
        page.fake.fire('term:show', 'b');
        yield* page.wait(300);
        expect(page.panes()).toEqual([
          ['a', false],
          ['c', false],
          ['b', true],
        ]);
        yield* page.opened('b');
        expect(page.args('term:attach')).toEqual([['b', SIZE.cols, SIZE.rows]]);
      }),
    );
  });

  it('P38: the end of a program is written in its tab, in the language of the window (t281)', async () => {
    const dict = { lang: 'uk', dict: { 'page.zavershilsyaKod': '{title} завершився, код {code}' } };
    const first = () => ({ look: null, dict, tabIcons: [], prefs: { imported: true } });
    await open({ 'settings:first': first, [LIST]: () => ({ sessions: [tab('a', { title: 'Claude 2' })] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        page.fake.fire('term:exit', 'a', 3, 'error');
        yield* page.wait();
        expect(page.given('a')).toMatchObject({ notice: 'Claude 2 завершився, код 3' });
        // Its terminal is gone, so a lost link is not its trouble.
        page.fake.fire('term:lost');
        yield* page.wait();
        expect(page.given('a')).toMatchObject({ notice: 'Claude 2 завершився, код 3' });
      }),
    );
  });

  it('t1231: the read of a buffer knows the open tabs, as the last list and their end have them, and the ones in the background', async () => {
    const sessions = [
      tab('a', { kind: 'claude', title: 'Claude 2', state: 'waiting' }),
      tab('b'),
      tab('c', { hidden: true }),
      tab('d', { hidden: true, alive: false }),
    ];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.offered()).toEqual({
          tabs: [
            { sid: 'a', kind: 'claude', title: 'Claude 2', state: 'waiting' },
            { sid: 'b', kind: 'shell', title: 'b', state: '' },
          ],
          hidden: ['c'],
        });
        page.fake.fire('term:exit', 'b', 1, 'error');
        yield* page.wait();
        expect(page.offered()).toMatchObject({ tabs: [{ state: 'waiting' }, { state: 'error' }] });
      }),
    );
  });

  it('P38: a refused attach is written in the terminal, with the text of main', async () => {
    const handlers = { [LIST]: () => ({ sessions: [tab('a')] }), 'term:attach': () => ({ error: 'no link' }) };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        expect(page.given('a')).toMatchObject({ notice: 'no link' });
      }),
    );
  });

  it('P37: the journal has one line on the first terminal, and one on a list that did not come', async () => {
    let answer: unknown = { sessions: [tab('a'), tab('b')] };
    await open({ [LIST]: () => answer }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.opened('a');
        yield* page.opened('b');
        expect(page.args('term:log')).toEqual([['шрифт из папки: да; отрисовка: dom; unicode 11; размер 120×40']]);
        answer = { error: 'no link' };
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.args('term:log').slice(1)).toEqual([['список терминалов не получен: no link']]);
        expect(page.panes()).toHaveLength(2);
      }),
    );
  });

  it('X5: the question about a paste of several lines; the answer goes to the island that asked', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.questions()).toEqual([]);
        yield* page.tells('a', { what: 'ask', id: 1, lines: 3 });
        const [words] = page.questions();
        expect(words).toContain('Paste several lines?');
        expect(words).toContain('The text has 3 lines.');
        expect(page.given('a').answer).toBeNull();
        yield* page.click('dialog.ok');
        expect(page.questions()).toEqual([]);
        expect([page.given('a').answer, page.given('b').answer]).toEqual([{ id: 1, yes: true }, null]);
        yield* page.tells('b', { what: 'ask', id: 2, lines: 2 });
        yield* page.click('dialog.cancel');
        expect(page.questions()).toEqual([]);
        expect([page.given('a').answer, page.given('b').answer]).toEqual([
          { id: 1, yes: true },
          { id: 2, yes: false },
        ]);
      }),
    );
  });

  // divergence: D-050
  it('X5: a second question takes the place of the first: one is on the page, and the first island is told so', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.tells('a', { what: 'ask', id: 1, lines: 2 });
        yield* page.tells('b', { what: 'ask', id: 2, lines: 5 });
        expect(page.questions()).toHaveLength(1);
        expect(page.questions()[0]).toContain('The text has 5 lines.');
        expect([page.given('a').answer, page.given('b').answer]).toEqual([{ id: 1, yes: null }, null]);
        yield* page.click('dialog.ok');
        expect(page.given('b').answer).toEqual({ id: 2, yes: true });
        expect(page.given('a').answer).toEqual({ id: 1, yes: null });
      }),
    );
  });

  it('X9: the menu of a link; the choice goes to the island that asked', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.tells('b', { what: 'menu', id: 7, menu: 'folder', x: 5, y: 6 });
        expect(page.items()).toEqual(['project', 'terminal', 'folder', 'copy']);
        expect(page.given('b').chosen).toBeNull();
        yield* page.click('menu.item');
        expect(page.items()).toEqual([]);
        expect([page.given('a').chosen, page.given('b').chosen]).toEqual([null, { id: 7, pick: 'project' }]);
        yield* page.tells('b', { what: 'menu', id: 8, menu: 'address', x: 5, y: 6 });
        expect(page.items()).toEqual(['tab', 'sys']);
        yield* page.tells('a', { what: 'menu', id: 9, menu: 'folder', x: 5, y: 6 });
        expect(page.items()).toHaveLength(4);
        expect([page.given('a').chosen, page.given('b').chosen]).toEqual([null, { id: 8, pick: null }]);
      }),
    );
  });

  it('X10: the hints of a link are in the language of the page', async () => {
    const words = { 'term.linkHintUrl': '{key}+клік — відкрити адресу', 'term.linkHint': '{key}+клік — відкрити' };
    const first = { look: null, dict: { lang: 'uk', dict: words }, tabIcons: [], prefs: { imported: true } };
    await open({ 'settings:first': () => first, [LIST]: () => ({ sessions: [tab('a')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.given('a').hints.address).toMatch(/клік — відкрити адресу$/);
        expect(page.given('a').hints.path).toMatch(/клік — відкрити$/);
      }),
    );
  });

  it('X4: the start of the page asks nothing that has no answer in the stand: no read is asked again every 100 ms', async () => {
    await open({ [LIST]: () => ({ sessions: [tab('a'), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        // The reads of the start are all made and answered first: a read nobody answers is asked again every 100 ms (call.ts).
        for (const ch of ['project:info', 'layout:get', 'prefs:get', 'term:list'])
          expect(page.args(ch).length, ch).toBeGreaterThan(0);
        expect(page.fake.unanswered).toEqual([]);
        // The keys of the tabs are heard and done: the table of them is renderer-project-keys.test.mts (request 10).
        yield* page.tells('a', { what: 'tab', key: 'next', shift: false });
        expect(page.panes()).toEqual([
          ['a', false],
          ['b', true],
        ]);
        expect(page.fake.unanswered).toEqual([]);
      }),
    );
  });

  it('X6: the island is given the setting of the copy; it is on until the settings say no', async () => {
    const settings = { uiZoom: 100, termFont: 17, plugins: {}, agents: {} };
    for (const [more, copySelect] of [
      [{}, true],
      [{ copySelect: true }, true],
      [{ copySelect: false }, false],
    ] as const)
      await open(
        { 'settings:get': () => ({ ...settings, ...more }), [LIST]: () => ({ sessions: [tab('a')] }) },
        (page) =>
          Effect.gen(function* () {
            yield* page.measured();
            expect(page.given('a')).toMatchObject({ copySelect });
          }),
      );
  });

  /** Ctrl with a key on the window, with the focus in a terminal or not; says whether the page kept it. */
  const zoomKey = (code: string, terminal: boolean) => {
    Object.assign(stub.doc, { querySelector: () => null, activeElement: { closest: () => (terminal ? {} : null) } });
    const keys = { code, ctrlKey: true, metaKey: false, altKey: false };
    const ev = Object.assign(new Event('keydown', { cancelable: true }), keys);
    stub.win.dispatchEvent(ev);
    return ev.defaultPrevented && ev.cancelBubble;
  };

  it('S14: Ctrl with plus, minus and 0 change the font in a terminal, the zoom of the window elsewhere', async () => {
    const handlers = { [LIST]: () => ({ sessions: [tab('a')] }), 'settings:set': () => null };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        for (const [code, terminal] of [
          ['Equal', true],
          ['Digit0', true],
          ['Minus', false],
        ] as const) {
          expect(zoomKey(code, terminal)).toBe(true);
          yield* page.wait();
        }
        expect(zoomKey('KeyA', true)).toBe(false);
        expect(page.args('settings:set')).toEqual([[{ termFont: 21 }], [{ termFont: 17 }], [{ uiZoom: 110 }]]);
        expect(page.args('prefs:set')).toEqual([]);
        // The terminal has them at once.
        expect(page.given('a').font).toBeCloseTo(17 / 1.1);
      }),
    );
  });

  it('S14: before the settings are read the keys of the zoom are not the keys of the page', async () => {
    const never = new Promise(() => {});
    await open({ 'settings:get': () => never, [LIST]: () => ({ sessions: [] }) }, (page) =>
      Effect.sync(() => {
        expect(zoomKey('Equal', true)).toBe(false);
        expect(page.args('settings:set')).toEqual([]);
      }),
    );
  });

  it('D-047: the output of a tab is heard from before the first list, by one listener', async () => {
    await open({ [LIST]: () => ({ sessions: [] }) }, (page) =>
      Effect.sync(() => {
        expect(page.args(LIST)).toEqual([]);
        expect(page.fake.listeners('term:data')).toBe(1);
      }),
    );
  });

  /** The ids of the markup of the legacy page, in the order of the document (renderer/index.html, before its scripts). */
  const LEGACY_IDS = (() => {
    const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
    const from = html.indexOf('<body>');
    const body = html.slice(from, html.indexOf('<script', from));
    const ids = [...body.replace(/<!--[\s\S]*?-->/g, '').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    // And the items of the menu "+" that renderer/project-page.js makes as it starts, each where it puts it: after an
    // item, or at the end of #adds.
    const legacy = fs.readFileSync(path.join(ROOT, 'renderer', 'project-page.js'), 'utf8');
    const made = [
      ...legacy.matchAll(/el\.id = '(add\w+)';[^]*?(?:\$\('(\w+)'\)\.after\(el\)|menu\.appendChild\(el\))/g),
    ];
    if (made.map((m) => m[1]).join() !== 'addClaudeBypass,addCredits,addCompanion,addHistory')
      throw new Error('the items that renderer/project-page.js makes are not the four the test knows');
    for (const [, id, after] of made) ids.splice(ids.indexOf(after ?? 'addAgentsDlg') + 1, 0, id);
    // And the sections of the header that its `navItem` appends to #hdrNav (P8), in their order.
    const nav = [...legacy.matchAll(/navItem\('(hdr\w+)'/g)].map((m) => m[1] as string);
    if (nav.join() !== 'hdrProjects,hdrDash,hdrTasks,hdrAuto,hdrSet')
      throw new Error('the sections that renderer/project-page.js makes are not the five the test knows');
    ids.splice(ids.indexOf('hdrNav') + 1, 0, ...nav);
    // And "in background: N" after "Layout", its list at the end of the body (P23, `paintBg`).
    if (!legacy.includes("$('layoutBtn').after(bgBtn);") || !legacy.includes('document.body.append(bgList);'))
      throw new Error('renderer/project-page.js does not put #bgBtn and #bgList where the test knows');
    ids.splice(ids.indexOf('layoutBtn') + 1, 0, 'bgBtn');
    ids.push('bgList');
    // And the section "Projects" before "Settings" of the panel (P7, `box.id = 'sideProj'`), with the ids of its markup.
    const rail =
      /box\.id = 'sideProj';\n\s*box\.innerHTML = ([^;]+);\n\s*\$\('side'\)\.insertBefore\(box, \$\('sideSet'\)\);/.exec(
        legacy.replaceAll('\r\n', '\n'),
      );
    if (!rail) throw new Error('renderer/project-page.js does not put #sideProj where the test knows');
    ids.splice(ids.indexOf('sideSet'), 0, 'sideProj', ...[...rail[1]!.matchAll(/id="(\w+)"/g)].map((m) => m[1]!));
    return ids;
  })();
  const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));

  it('P25, P1, P2, P5, P11: the case "three tabs" draws every id of renderer/index.html, in its order', async () => {
    expect(LEGACY_IDS).toContain('sideFoot');
    expect(LEGACY_IDS.length).toBeGreaterThan(40);
    await Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(ProjectFrameCases.threeTabs);
        yield* sleep(30);
        yield* TestHost.settle;
        const ids = page.root.all(Locator.attr('id')).map((el) => el.attrs['id']);
        expect(ids).toEqual(LEGACY_IDS);
        // The terminals of the three tabs are in #panes.
        const panes = page.root.all(Locator.inside(Locator.attr('id', 'panes'), Locator.testId('project.pane')));
        expect(panes.map((p) => p.attrs['data-sid'])).toEqual(['s1', 's2', 's3']);
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
    );
  });

  it('P25: the case "empty" draws the same frame, with no terminal', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(ProjectFrameCases.empty);
        yield* sleep(30);
        yield* TestHost.settle;
        expect(page.root.all(Locator.attr('id')).map((el) => el.attrs['id'])).toEqual(LEGACY_IDS);
        expect(page.root.all(Locator.testId('project.pane'))).toHaveLength(0);
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
    );
  });

  it('P1: the "×" of the window sends `win:close`', async () => {
    await open({ [LIST]: () => ({ sessions: [] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.click('project.close');
        expect(page.args('win:close')).toEqual([[]]);
      }),
    );
  });

  it('P1: each button of the window its call; their titles are the words of the dictionary', async () => {
    await open({ [LIST]: () => ({ sessions: [] }) }, (page) =>
      Effect.gen(function* () {
        for (const id of ['min', 'max', 'close']) yield* page.press(id);
        expect(page.fake.calls.map((c) => c.ch).filter((ch) => ch.startsWith('win:'))).toEqual([
          'win:min',
          'win:max',
          'win:close',
        ]);
        expect(['min', 'max', 'close'].map((id) => page.byId(id)?.attrs['title'])).toEqual([
          'Minimize',
          'Maximize',
          'Close',
        ]);
      }),
    );
  });

  it('P2: the title and the head of the side panel have the colour, the icon, the name and the path of the project', async () => {
    await open({ [LIST]: () => ({ sessions: [] }) }, (page) =>
      Effect.sync(() => {
        expect([page.textOf('pName'), page.textOf('sideName'), page.textOf('sidePath')]).toEqual([
          'Shop',
          'Shop',
          'D:/work/shop',
        ]);
        expect(page.byId('sidePath')?.attrs['title']).toBe('D:/work/shop');
        for (const id of ['pColor', 'sideTint']) expect(page.byId(id)?.attrs['style'], id).toMatch(/#3366cc/i);
        // The icon of the project, drawn in its colour, in both places.
        for (const id of ['pIcon', 'sideIcon'])
          expect(
            page.byId(id)?.children.some((c) => (c as TestHost.TestElement).tag === 'svg'),
            id,
          ).toBe(true);
        expect(page.textOf('title')).toContain('— Kermach');
      }),
    );
  });

  it('P2: the window is drawn again when its project changes (project:changed)', async () => {
    let project = PROJECT;
    await open({ [LIST]: () => ({ sessions: [] }), 'project:info': () => project }, (page) =>
      Effect.gen(function* () {
        expect(page.textOf('pName')).toBe('Shop');
        project = { ...PROJECT, name: 'Bakery', color: '#e0883a' };
        page.fake.fire('project:changed');
        yield* page.wait(50);
        expect([page.textOf('pName'), page.textOf('sideName')]).toEqual(['Bakery', 'Bakery']);
        expect(page.byId('pColor')?.attrs['style']).toMatch(/#e0883a/i);
      }),
    );
  });

  it('P2: the icon of the window goes to main, and again when the project or the own icons change', async () => {
    // No canvas here: the tile is '' (icons.ts tilePNG without a 2d context), and the page sends what it drew.
    Object.assign(stub.doc, { createElement: () => ({ getContext: () => null }) });
    let project = PROJECT;
    await open({ [LIST]: () => ({ sessions: [] }), 'project:info': () => project }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        expect(page.args('win:icon')).toEqual([['']]);
        project = { ...PROJECT, color: '#e0883a' };
        page.fake.fire('project:changed');
        yield* page.wait(50);
        expect(page.args('win:icon')).toHaveLength(2);
        page.fake.fire('tabIcons:changed', [
          { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' },
        ]);
        yield* page.wait(50);
        expect(page.args('win:icon')).toHaveLength(3);
      }),
    );
  });

  it('P2: a window that main gives no project draws an empty title and sends no icon', async () => {
    Object.assign(stub.doc, { createElement: () => ({ getContext: () => null }) });
    await open({ [LIST]: () => ({ sessions: [] }), 'project:info': () => null }, (page) =>
      Effect.gen(function* () {
        yield* page.wait(50);
        expect([page.textOf('pName'), page.textOf('sideName')]).toEqual(['', '']);
        expect(page.args('win:icon')).toEqual([]);
      }),
    );
  });

  it('P5: "Settings" at the bottom of the left panel opens the dialog of the settings', async () => {
    const main = {
      ...mainOf(),
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => SETTINGS,
      'plugins:list': () => PLUGINS,
      [LIST]: () => ({ sessions: [] }),
    };
    await open(main, (page) =>
      Effect.gen(function* () {
        expect(page.questions()).toEqual([]);
        expect(page.textOf('sideSet')).toBe('Settings');
        yield* page.press('sideSet');
        expect(page.questions()).toHaveLength(1);
      }),
    );
  });

  it('P11: the line above the terminal: the colour, the name and the state of the open tab, and the layout', async () => {
    const sessions = [
      tab('a', { title: 'Claude', kind: 'claude', color: '#2091F6', state: 'working' }),
      tab('b', { title: 'Codex', kind: 'codex', color: '#ECA855', state: 'waiting' }),
      tab('c', { title: 'Old', alive: false, failed: true, notice: 'no such file' }),
    ];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        const dot = () => (page.byId('curTab')?.children[0] as TestHost.TestElement | undefined)?.attrs['style'];
        expect(page.textOf('curTab')).toBe('');
        yield* page.measured();
        expect(page.textOf('curTab')).toBe('Claude· working');
        expect(page.byId('curTab')?.children.map((c) => (c as TestHost.TestElement).tag)).toEqual(['i', 'b', 'span']);
        expect(dot()).toMatch(/#2091F6/i);
        // Codex with the colour of its kind is drawn in its own (project-page.js tabColor).
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect(page.textOf('curTab')).toBe('Codex· needs a reply');
        expect(dot()).toMatch(/#9B7BEA/i);
        page.fake.fire('term:show', 'c');
        yield* page.wait();
        expect(page.textOf('curTab')).toBe('Old· failed to start');
        expect(page.textOf('layoutBtn')).toBe('Layout: single ▾');
      }),
    );
  });

  it('P39: another language draws the words of the frame again', async () => {
    let first: Record<string, unknown> = { look: null, dict: null, tabIcons: [], prefs: { imported: true } };
    const words = {
      'common.close': 'Закрити',
      'dialogs.nastroyki': 'Налаштування',
      'layout.title': 'Розкладка',
      'layout.one': 'Одна',
      'states.rabotaet': 'працює',
    };
    await open(
      { 'settings:first': () => first, [LIST]: () => ({ sessions: [tab('a', { state: 'working' })] }) },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          expect([page.textOf('sideSet'), page.textOf('layoutBtn'), page.textOf('curTab')]).toEqual([
            'Settings',
            'Layout: single ▾',
            'a· working',
          ]);
          first = { ...first, dict: { lang: 'uk', dict: words } };
          page.fake.fire('settings:changed', { uiZoom: 100, termFont: 17, plugins: {}, agents: {} });
          yield* page.wait(50);
          expect([page.textOf('sideSet'), page.textOf('layoutBtn'), page.textOf('curTab')]).toEqual([
            'Налаштування',
            'Розкладка: одна ▾',
            'a· працює',
          ]);
          expect(page.byId('close')?.attrs['title']).toBe('Закрити');
        }),
    );
  });

  it('P39, t2117: an own icon that comes later is drawn on its tab, in the strip and in the list', async () => {
    const icon = { id: 'my-0bac85e62bad', name: 'dot', vb: '0 0 9 9', body: '<circle r="4"/>' };
    await open({ [LIST]: () => ({ sessions: [tab('a', { icon: icon.id }), tab('b')] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const own = (id: string) => {
          const inside = (el: TestHost.TestElement): number =>
            (el.attrs?.['data-own'] === icon.id ? 1 : 0) +
            ((el.children ?? []) as TestHost.TestElement[]).reduce((n, c) => n + inside(c), 0);
          const at = page.byId(id);
          return at ? inside(at) : -1;
        };
        expect([own('tabs'), own('list')]).toEqual([0, 0]);
        page.fake.fire('tabIcons:changed', [icon]);
        yield* page.wait();
        expect([own('tabs'), own('list')]).toEqual([1, 1]);
      }),
    );
  });

  it('P25: the panes stay where they are: a new tab or another shown one makes no island again', async () => {
    let sessions = [tab('a'), tab('b')];
    await open({ [LIST]: () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const [a, b] = [page.island('a'), page.island('b')];
        expect(a).toBeDefined();
        sessions = [tab('c'), tab('a'), tab('b')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        page.fake.fire('term:show', 'b');
        yield* page.wait();
        expect([page.island('a'), page.island('b')]).toEqual([a, b]);
        expect(page.island('a') === a && page.island('b') === b).toBe(true);
        // In the order they came, after #empty, all in #panes.
        expect(
          page
            .byId('panes')
            ?.children.map(
              (c) => (c as TestHost.TestElement).attrs['data-sid'] ?? (c as TestHost.TestElement).attrs['id'],
            ),
        ).toEqual(['empty', 'a', 'b', 'c']);
      }),
    );
  });
});

// The journal lines of the project window (docs/renderer-inventory.md P40; the lines of `NOT_YET` come with H1–H3 in S8).
// Every `t.log(...)` of renderer/project-page.js against every Russian text of the code of the new page
// (test/unit/journal-lines.mts). A text of the new page is the legacy text word for word, or it stands in one of the tables
// below with its reason; anything else is red. A legacy line that the new page has not got names the request that brings
// it. The tables are checked both ways: an entry that no longer matches the code is red too.
describe('renderer/next: the journal lines of the project window against the legacy texts (P40)', () => {
  const legacy = legacyLines(ROOT);
  const texts = russianTexts(
    ROOT,
    'renderer/next/src',
    // Made-up data of the tests and of the Cases; the terminal island's own lines go into the journal through the `log` of
    // its options, `t.log(m)` of project-page.js:441, and their texts are those of renderer/terminal.js (the X rows of S6).
    (f) =>
      f.endsWith('.cases.ts') || f.endsWith('/settings/fixtures.ts') || f.startsWith('renderer/next/src/terminal/'),
  );
  const said = new Set(legacy.map((l) => l.text).filter((t): t is string => t !== null));
  /** A text of the new page with words of the legacy line in a substitution -> the legacy lines it writes. */
  const BY_WORDS: Record<string, string[]> = {
    '{} вызван не из кода плагина при загрузке — пропущен': [
      'kermachPlugin вызван не из кода плагина при загрузке — пропущен',
      'kermachPluginCore вызван не из кода плагина при загрузке — пропущен',
    ],
    '{}: тег {} вставлен не окном — пропущен': [
      'kermachPlugin: тег {} вставлен не окном — пропущен',
      'kermachPluginCore: тег {} вставлен не окном — пропущен',
    ],
    'вкладка {} из «{}» не показана: {}': [
      'вкладка {} из «в фоне» не показана: {}',
      'вкладка {} из «В фоне» не показана: {}',
    ],
  };
  /** A journal line of the new page that the legacy page has not got -> its record: a D of the register, or an answer of the owners. */
  const OWN: Record<string, string> = {
    'страница {} не нарисована: {}': 'docs/answers-05-s7.md §4',
    'часть окна {} не нарисована: {}': 'docs/answers-05-s7.md §4',
  };
  /** A legacy line the new page writes in other words -> those words and their record. */
  const OTHER_WORDS: Record<string, [string, string]> = {
    // The dialog «Агенты» is a part of the page (shared/agents-dialog.ts, the part 'agents' of the frame): it has no
    // promise of `Dialogs.agents` to fail, and its failure is the line of a failed part.
    'окошко «Агенты» не открылось: {}': ['часть окна {} не нарисована: {}', 'docs/answers-05-s7.md §4'],
  };
  /** A text of the new page that stands in for a legacy line until a request brings that line -> the legacy line. */
  const FOR_NOW: Record<string, string> = {
    'плагин {}: свой — на новой странице пока не загружается (S8)': 'плагин {}: свой, выключен — код не загружен',
  };
  /** A Russian text of the new page that is no journal line -> what it is. */
  const NOT_A_LINE: Record<string, string> = {
    'это вкладка-страница, а не терминал: закрывает host.pages.removeTab':
      'the answer { error } to a plugin, as project-page.js:1127',
    '«{}» (скрыта): {} ещё работает — закрыть с остановкой: --force':
      'the answer { error, code: 4 } of `KermachTermClose` to main, project-page.js:1150',
    'нет вкладки {} в окне проекта — номера печатает kermach tab list':
      'the answer { error, code: 4 } of `KermachTermClose` to main, project-page.js:1157',
    'это вкладка-страница, а не терминал — её закрывает человек':
      'the answer { error, code: 4 } of `KermachTermClose` to main, project-page.js:1158',
    '«{}»: {} ещё работает — закрыть с остановкой: --force':
      'the answer { error, code: 4 } of `KermachTermClose` to main, project-page.js:1159',
    да: 'a word of the font line, the substitution of project-page.js:461',
    НЕТ: 'a word of the font line, as above',
    _дела: 'the folder of the inbox in the settings',
    Русский: 'the name of the language in the settings',
  };
  /** A legacy line the new page has not got yet -> the request that brings it. */
  const NOT_YET: Record<string, string> = {
    'плагин {}: не отправлено в Worker: {}': 'S8 (the user Worker, H1–H3)',
    'плагин {}: не включён — ошибка при запуске': 'S8 (the user Worker, H1–H3)',
    'плагин {}: kermachPlugin не вызван — не запущен': 'S8 (the user Worker, H1–H3)',
    'плагин {}: больше {} строк в окне — новые не показаны': 'S8 (the user Worker, H1–H3)',
    'плагин {}: свой, выключен — код не загружен': 'S8 (the user Worker, H1–H3)',
  };
  const escape = (p: string) => p.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const pattern = (text: string) => new RegExp(`^${text.split('{}').map(escape).join('.+')}$`);
  const recorded = (ref: string): boolean => {
    const d = /^D-(\d{3})$/.exec(ref);
    if (d) return fs.readFileSync(path.join(ROOT, 'docs/divergence-register.md'), 'utf8').includes(`| D-${d[1]} |`);
    const a = /^(docs\/[\w.-]+\.md) §(\d+)$/.exec(ref);
    if (!a || !fs.existsSync(path.join(ROOT, a[1]!))) return false;
    return new RegExp(`^## ${a[2]}\\.`, 'm').test(fs.readFileSync(path.join(ROOT, a[1]!), 'utf8'));
  };

  it("reads every call of the legacy page: one passes the terminal's own lines, the rest have their text", () => {
    expect(legacy.length).toBe(51);
    expect(legacy.filter((l) => l.text === null).map((l) => l.line)).toEqual([441]);
  });
  it('every journal line of the new page is a legacy text, or has its record', () => {
    const odd = texts
      .filter(({ text }) => !said.has(text) && !(text in BY_WORDS) && !(text in FOR_NOW) && !(text in NOT_A_LINE))
      .filter(({ text }) => !(text in OWN && recorded(OWN[text]!)))
      .map(({ file, line, text }) => `${file}:${line} «${text}»`);
    expect(odd).toEqual([]);
  });
  it('a text with words of the legacy line in a substitution writes exactly those legacy lines', () => {
    for (const [text, lines] of Object.entries(BY_WORDS))
      for (const l of lines) {
        expect(said.has(l), l).toBe(true);
        expect(l, text).toMatch(pattern(text));
      }
  });
  it('every legacy line is on the new page, or in other words with its record, or names the request that brings it', () => {
    const on = new Set([...texts.map((t) => t.text), ...Object.values(BY_WORDS).flat()]);
    const open = [...said].filter((t) => !on.has(t) && !(t in NOT_YET) && !(t in OTHER_WORDS));
    expect(open).toEqual([]);
    for (const [l, [words, ref]] of Object.entries(OTHER_WORDS)) {
      expect(said.has(l), l).toBe(true);
      expect(on.has(words), words).toBe(true);
      expect(recorded(ref), ref).toBe(true);
    }
  });
  it('what is left for S8 is these five lines of a user plugin and no other: S7 closed P40 with them', () => {
    const step = 'S8 (the user Worker, H1–H3)';
    expect(NOT_YET).toEqual({
      'плагин {}: не отправлено в Worker: {}': step,
      'плагин {}: не включён — ошибка при запуске': step,
      'плагин {}: kermachPlugin не вызван — не запущен': step,
      'плагин {}: больше {} строк в окне — новые не показаны': step,
      'плагин {}: свой, выключен — код не загружен': step,
    });
  });
  it('the tables hold no entry that the code has left behind', () => {
    const on = new Set(texts.map((t) => t.text));
    for (const t of [
      ...Object.keys(BY_WORDS),
      ...Object.keys(OWN),
      ...Object.keys(FOR_NOW),
      ...Object.keys(NOT_A_LINE),
    ])
      expect(on.has(t), `not in the new page any more: ${t}`).toBe(true);
    for (const t of [...Object.keys(NOT_YET), ...Object.keys(OTHER_WORDS)]) {
      expect(said.has(t), `not a legacy line: ${t}`).toBe(true);
      expect(on.has(t), `on the new page now, take it out of the list: ${t}`).toBe(false);
    }
    // A stand-in line goes when its legacy line comes.
    for (const l of Object.values(FOR_NOW)) expect(NOT_YET[l], l).toBeDefined();
    for (const t of Object.keys(OWN)) expect(said.has(t), `a legacy line, not one of the new page: ${t}`).toBe(false);
  });
});
