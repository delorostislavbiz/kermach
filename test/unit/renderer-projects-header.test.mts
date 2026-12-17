// The header of the projects window (docs/renderer-inventory.md W16, W17, W18) on the new page: the counters and when the
// plugins are asked, what goes into the menu "…", the buttons and their errors, "Stop all". The page runs over the fake
// bridge (projects-page.mts); the measuring itself needs a real page and is in test/smoke/pages-list.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer, Stream } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { TestClock } from 'effect/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { ClientsLayer } from '../../renderer/next/src/adapter/clients.ts';
import { EventHub } from '../../renderer/next/src/adapter/events.ts';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { REFUSED } from '../../renderer/next/src/adapter/lift.ts';
import { countersAgain, waiting, WAITS_MS, type Again, type Waiting } from '../../renderer/next/src/projects/asks.ts';
import { foldOf, measure, type Step } from '../../renderer/next/src/projects/fit.ts';
import { langOf, LOOKS } from './legacy-page.mts';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
const plugins = (answers: Record<string, unknown>) =>
  ((_id: string, cmd: string, arg: unknown) => {
    const a = answers[cmd];
    if (a === undefined) throw new Error(`no answer for ${cmd}`);
    return typeof a === 'function' ? a(arg) : a;
  }) as FakeHandler;
const ANSWERS = {
  'history:waits': { counts: {} },
  'tasks:summary': { n: 2 },
  'auto:summary': { n: 4, unseen: true, foreign: false },
};
/** The plugins' commands asked so far, by name, and what `history:waits` was asked with. */
const asked = (fake: Fake, cmd: string) => fake.calls.filter((c) => c.ch === 'plugin:call' && c.args[1] === cmd);

describe('the header of the projects window (m05 S5, W16–W18)', () => {
  let globals: ReturnType<typeof stubPage>;
  beforeEach(() => void (globals = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());
  const open = <A,>(
    answers: Record<string, unknown>,
    use: (page: Page) => Effect.Effect<A>,
    handlers: Record<string, FakeHandler> = {},
  ) =>
    openPage(
      {
        'projects:list': () => listOf([project('a'), project('b')]),
        'plugin:call': plugins({ ...ANSWERS, ...answers }),
        ...handlers,
      },
      use,
      globals,
    );
  const shown = (page: Page, id: string) => page.one(id).attrs['hidden'] === undefined;
  const text = (page: Page, id: string) => Locator.textOf(page.one(id));

  it('W17: the sections stand in their order; the counters are drawn when the plugins answer', async () => {
    const { fake } = await open({}, (page) =>
      Effect.sync(() => {
        expect(page.all(Locator.className('bbtn')).map((b) => b.attrs['id'])).toEqual([
          'addMenu',
          'newProj',
          'add',
          'navProjects',
          'dash',
          'navTasks',
          'autos',
          'settings',
          'navMore',
          'stopAll',
        ]);
        expect(text(page, 'projects.tasks')).toBe('Tasks · 2');
        expect(text(page, 'projects.automations')).toBe('Automations4');
        expect(page.all(Locator.className('tag')).map((t) => t.attrs['class'])).toEqual(['tag new']);
        expect([shown(page, 'projects.tasks'), shown(page, 'projects.automations')]).toEqual([true, true]);
        expect(shown(page, 'projects.more')).toBe(false);
        return page;
      }),
    );
    expect(asked(fake, 'tasks:summary').map((c) => c.args)).toEqual([['tasks', 'tasks:summary']]);
    expect(asked(fake, 'auto:summary').map((c) => c.args)).toEqual([['automations', 'auto:summary', '']]);
  });

  it('W17: a plugin that is off has no button; one that fails hides "Automations" and keeps "Tasks"', async () => {
    const seen = (answers: Record<string, unknown>) =>
      open(answers, (page) =>
        Effect.sync(() => [
          shown(page, 'projects.tasks') && text(page, 'projects.tasks'),
          shown(page, 'projects.automations') && text(page, 'projects.automations'),
        ]),
      );
    expect(await seen({ 'tasks:summary': { off: true }, 'auto:summary': { off: true } })).toEqual([false, false]);
    expect(await seen({ 'tasks:summary': { error: 'no' }, 'auto:summary': { error: 'no' } })).toEqual(['Tasks', false]);
    expect(await seen({ 'tasks:summary': { n: 0 }, 'auto:summary': { n: 0, unseen: false, foreign: false } })).toEqual([
      'Tasks',
      'Automations0',
    ]);
  });

  it('W17: the counters are asked again by their own events, and an answer that fails leaves the number of "Tasks"', async () => {
    let n = 2;
    await open({ 'tasks:summary': () => (n < 4 ? { n } : { error: 'no' }) }, (page) =>
      Effect.gen(function* () {
        const counts = () => [
          asked(page.fake, 'tasks:summary').length,
          asked(page.fake, 'auto:summary').length,
          text(page, 'projects.tasks'),
        ];
        expect(counts()).toEqual([1, 1, 'Tasks · 2']);
        page.fake.fire('plugin:event', { id: 'automations', event: 'changed' });
        yield* page.wait();
        expect(counts()).toEqual([1, 2, 'Tasks · 2']);
        n = 3;
        page.win.dispatchEvent(new Event('focus'));
        yield* page.wait();
        expect(counts()).toEqual([2, 2, 'Tasks · 3']);
        n = 4;
        page.fake.fire('settings:changed', { uiZoom: 100, plugins: {}, agents: {} });
        yield* page.wait();
        expect(counts()).toEqual([3, 3, 'Tasks · 3']);
      }),
    );
  });

  it('W17: "Tasks", "Automations" and "Dashboard" open their windows with the arguments of 1.3.0', async () => {
    const { fake } = await open(
      { 'tasks:open': { ok: true }, 'auto:open': { ok: true }, 'dashboard:open': { ok: true } },
      (page) =>
        Effect.gen(function* () {
          for (const id of ['projects.dashboard', 'projects.tasks', 'projects.automations']) yield* page.click(id);
          return page;
        }),
    );
    expect(fake.calls.filter((c) => String(c.args[1]).endsWith('open')).map((c) => c.args)).toEqual([
      ['dashboard', 'dashboard:open'],
      ['tasks', 'tasks:open'],
      ['automations', 'auto:open', {}],
    ]);
  });

  it('W17: an error of each of the three buttons is in the bar of errors, and the next press takes it away (divergence: D-041)', async () => {
    const bad = {
      'tasks:open': { error: 'tasks' },
      'auto:open': { error: 'automations' },
      'dashboard:open': { error: REFUSED },
    };
    let errors: Record<string, unknown> = bad;
    const errorOf = (page: Page) => text(page, 'projects.error');
    await open(
      {
        'tasks:open': () => errors['tasks:open'],
        'auto:open': () => errors['auto:open'],
        'dashboard:open': () => errors['dashboard:open'],
      },
      (page) =>
        Effect.gen(function* () {
          for (const [id, said] of [
            ['projects.tasks', 'tasks'],
            ['projects.automations', 'automations'],
            ['projects.dashboard', REFUSED],
          ] as const) {
            errors = bad;
            yield* page.click(id);
            expect(errorOf(page)).toBe(said);
            errors = { 'tasks:open': { ok: true }, 'auto:open': { ok: true }, 'dashboard:open': { ok: true } };
            yield* page.click(id);
            expect(errorOf(page)).toBe('');
          }
        }),
    );
  });

  it('W18: "Stop all": off while main stops the program, on again when the person said no or it failed', async () => {
    let answer = (_: unknown): void => undefined;
    const off = (page: Page) => page.one('projects.stop-all').attrs['disabled'] !== undefined;
    await open(
      {},
      (page) =>
        Effect.gen(function* () {
          for (const [said, after] of [
            [false, [false, '']],
            [{ error: 'busy' }, [false, 'busy']],
            [true, [true, '']],
          ] as const) {
            yield* page.click('projects.stop-all');
            expect([off(page), text(page, 'projects.error')]).toEqual([true, '']);
            answer(said);
            yield* page.wait();
            expect([off(page), text(page, 'projects.error')]).toEqual(after);
          }
          expect(page.fake.calls.filter((c) => c.ch === 'app:stop-all')).toHaveLength(3);
        }),
      { 'app:stop-all': () => new Promise((resolve) => (answer = resolve)) },
    );
  });

  it('W18: "Stop all" is on again when the call itself is rejected (divergence: D-041)', async () => {
    await open(
      {},
      (page) =>
        Effect.gen(function* () {
          yield* page.click('projects.stop-all');
          expect(page.fake.calls.filter((c) => c.ch === 'app:stop-all')).toHaveLength(1);
          expect(page.one('projects.stop-all').attrs['disabled']).toBeUndefined();
        }),
      { 'app:stop-all': () => Promise.reject(new Error('gone')) },
    );
  });

  it('W17: what does not fit is away and in the menu "…", with its number; an item is a press of its button', async () => {
    await open({ 'dashboard:open': { error: 'no' } }, (page) =>
      Effect.gen(function* () {
        const fit = page.mounts().find((m) => m.mount.name === 'Fit');
        const away = () => page.all(Locator.className('away')).map((b) => b.attrs['id']);
        const items = () => page.all(Locator.testId('menu.item'));
        fit?.answer({ away: ['brand', 'navProjects'], narrow: false });
        yield* page.wait();
        expect([away(), shown(page, 'projects.more')]).toEqual([['navProjects'], false]);
        fit?.answer({ away: ['brand', 'navProjects', 'autos', 'settings', 'navTasks', 'dash'], narrow: true });
        yield* page.wait();
        expect(away()).toEqual(['navProjects', 'dash', 'navTasks', 'autos', 'settings']);
        // One measuring says both: the search has no room for "Ctrl K" any more.
        expect(page.all(Locator.className('nokbd')).map((b) => b.attrs['id'])).toEqual(['bar']);
        expect([shown(page, 'projects.more'), page.one('projects.more').attrs['class']]).toEqual([true, 'bbtn new']);
        yield* page.click('projects.more');
        expect(items().map(Locator.textOf)).toEqual(['Dashboard', 'Tasks · 2', 'Automations · 4', 'Settings']);
        Locator.fire(items()[0] as TestHost.TestElement, 'click', {});
        yield* page.wait();
        expect([items().length, text(page, 'projects.error')]).toEqual([0, 'no']);
      }),
    );
  });

  it('W16: the number of waiting conversations stands at its project, in the rows and the tiles of both lists', async () => {
    const waits = { 'history:waits': { counts: { a: 120, b: 1 } } };
    const studio = LOOKS.find(([name]) => name === 'studio light')?.[1];
    expect(studio).toBeTruthy();
    for (const look of [null, studio])
      for (const mode of ['list', 'tiles'])
        await open(
          waits,
          (page) =>
            Effect.sync(() => {
              const badges = page.all(Locator.className('wn'));
              expect(badges.map(Locator.textOf)).toEqual(['99+', '1']);
              expect(badges.map((b) => b.attrs['title'])).toEqual([
                '120 conversations are waiting for your reply',
                '1 conversation is waiting for your reply',
              ]);
            }),
          {
            'projects:list': () => listOf([project('a'), project('b')], { mode }),
            'settings:first': () => ({ look, dict: null, tabIcons: [] }),
          },
        );
  });

  it('under Russian the words are those of the dictionary', async () => {
    const dict = langOf('ru');
    await open(
      { 'history:waits': { counts: { a: 2 } } },
      (page) =>
        Effect.sync(() => {
          expect(text(page, 'projects.tasks')).toBe(`${dict.dict['tasks.name']} · 2`);
          expect(page.one('projects.more').attrs['title']).toBe(dict.dict['projects.navMore']);
          expect(page.all(Locator.className('wn'))[0]?.attrs['title']).toBe('2 разговора ждут вашего ответа');
        }),
      { 'settings:first': () => ({ look: null, dict, tabIcons: [] }) },
    );
  });
});

describe('what fits into the header (fit.ts)', () => {
  const steps: Step[] = ['brand', 'navProjects', 'autos', 'dash'];
  it('is the shortest beginning of the steps; everything when nothing is enough', () => {
    const asks: number[] = [];
    const fits = (n: number) => (away: readonly Step[]) => {
      asks.push(away.length);
      return away.length >= n;
    };
    expect(foldOf(steps, fits(0))).toEqual([]);
    expect(foldOf(steps, fits(3))).toEqual(['brand', 'navProjects', 'autos']);
    expect(foldOf(steps, fits(9))).toEqual(steps);
    expect(foldOf([], fits(9))).toEqual([]);
    expect(asks).toEqual([0, 0, 1, 2, 3, 0, 1, 2, 3]);
  });

  /** A header of this width, never measured yet: what the sections, the button "…" and its dot take of it, the search has the rest. */
  const header = (width: number, unseen: boolean) => {
    const el = (wide: number) => {
      const classes = new Set<string>();
      return {
        wide,
        hidden: false,
        classes,
        classList: {
          contains: (c: string) => classes.has(c),
          remove: (c: string) => void classes.delete(c),
          toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)),
        },
      };
    };
    const sections = { navProjects: 100, autos: 200, settings: 100, navTasks: 100, dash: 100 };
    const els = new Map(Object.entries({ ...sections, navMore: 40, autosN: 0 }).map(([id, w]) => [`#${id}`, el(w)]));
    const more = els.get('#navMore')!;
    els.get('#autosN')!.classList.toggle('new', unseen);
    const body = el(0);
    const taken = () =>
      [...els.values()].reduce((n, e) => n + (e.hidden || e.classes.has('away') ? 0 : e.wide), 0) +
      (body.classes.has('nobrand') ? 0 : 100) +
      (!more.hidden && more.classes.has('new') ? 12 : 0);
    const search = {
      get clientWidth() {
        return Math.max(160, width - taken());
      },
    };
    const parentElement = {
      ...el(0),
      clientWidth: width,
      get scrollWidth() {
        return taken() + 160;
      },
      querySelector: () => search,
    };
    const tools = { parentElement, ownerDocument: { body }, querySelector: (at: string) => els.get(at) ?? null };
    return tools as unknown as HTMLElement;
  };

  it('the first measuring counts the dot that "Automations" takes to "…" (divergence: D-045)', () => {
    const away = ['brand', 'navProjects', 'autos'];
    // The sections fit in 505 px without the dot only, and at 590 px the dot takes the room of the hint of the search.
    expect(measure(header(505, false), true)).toEqual({ away, narrow: true });
    expect(measure(header(505, true), true).away).toEqual([...away, 'settings']);
    expect(measure(header(590, false), true)).toEqual({ away, narrow: false });
    expect(measure(header(590, true), true)).toEqual({ away, narrow: true });
    // The next one says the same.
    const same = header(505, true);
    expect(measure(same, true)).toEqual(measure(same, true));
  });
});

describe('when the plugins are asked (asks.ts)', () => {
  const layer = (fake: Fake) =>
    Layer.mergeAll(ClientsLayer, EventHub.layer).pipe(Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer)));
  /** Runs a stream over the fake bridge while `use` works; gives what came out. */
  const collect = <A,>(
    stream: Stream.Stream<A, never, Layer.Success<ReturnType<typeof layer>>>,
    fake: Fake,
    use: Effect.Effect<void>,
    clock: Layer.Layer<never> = Layer.empty,
  ) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const out: A[] = [];
          yield* stream.pipe(
            Stream.runForEach((a) => Effect.sync(() => void out.push(a))),
            Effect.forkScoped,
          );
          yield* sleep(20);
          yield* use;
          return out;
        }).pipe(Effect.provide(Layer.merge(layer(fake), clock))),
      ),
    );

  it('"waiting for you": at once, then one call per pause, with the first event’s `fresh`; only news come out', async () => {
    const answers: unknown[] = [
      { counts: {} },
      { counts: { a: 1 } },
      { counts: { a: 1 } },
      { error: 'no' },
      { off: true },
    ];
    const fake = makeFake({ 'plugin:call': () => answers.shift() });
    const fresh = () => fake.calls.map((c) => c.args[2]);
    const history = () => fake.fire('plugin:event', { id: 'history', event: 'changed' });
    /** The pause is of the test's clock, so a busy computer changes nothing here. */
    const pass = (ms: number) => Effect.andThen(TestClock.adjust(ms), sleep(5));
    const out = await collect<Waiting>(
      waiting(),
      fake,
      Effect.gen(function* () {
        expect(fresh()).toEqual([false]);
        // A burst: the pause does not begin anew, and the first event of it says how to ask.
        fake.fire('projects:changed');
        for (let i = 0; i < 3; i++) {
          yield* pass(WAITS_MS / 4);
          history();
        }
        yield* pass(WAITS_MS / 4 - 1);
        expect(fresh()).toEqual([false]);
        yield* pass(1);
        expect(fresh()).toEqual([false, true]);
        // The events of the pause asked for that one call only.
        yield* pass(WAITS_MS * 2);
        expect(fresh()).toEqual([false, true]);
        for (const event of [history, () => fake.fire('settings:changed', {}), history]) {
          event();
          yield* sleep(5);
          yield* pass(WAITS_MS);
        }
        expect(fresh()).toEqual([false, true, false, false, false]);
      }),
      TestClock.layer(),
    );
    expect(out).toEqual([{ a: 1 }, {}]);
  });

  it('"Tasks" is asked by the clock only in a window that is seen', async () => {
    const doc = { hidden: true };
    const page = () => ({ win: new EventTarget(), doc });
    const out = await collect<Again>(
      countersAgain(page, 20),
      makeFake(),
      Effect.gen(function* () {
        yield* sleep(60);
        doc.hidden = false;
        yield* sleep(60);
      }),
    );
    expect(out.length).toBeGreaterThan(0);
    expect(out.length).toBeLessThan(5);
    expect(out[0]).toEqual({ tasks: true, automations: false });
  });
});
