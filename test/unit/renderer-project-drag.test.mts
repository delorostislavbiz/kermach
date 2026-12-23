// Dragging tabs on the new project page (docs/renderer-inventory.md P20; m05 S7, request 8), over the fake bridge, against
// renderer/project-page.js `dropAt`, `moveTab`, `endDrag`, `dropInPart` (:1459-1612). The mouse is the one of the window:
// each event goes to the window first, with the element under the pointer, as the browser sends it; the rows and the
// tabs have places on the screen, as the legacy page measures them. The same gestures with real events: term-next.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { indexOf, placeAt, type Row } from '../../renderer/next/src/project/drag.ts';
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
const key = (sid: string, kind: string, n: number) => ({ sid, kind, n });

/** The screen: the list on the left, rows of 40 px; the strip at the top, tabs of 100 px; the parts under it. */
const BOX: Record<string, { left: number; top: number; width: number; height: number }> = {
  list: { left: 0, top: 50, width: 200, height: 800 },
  tabs: { left: 200, top: 0, width: 1000, height: 38 },
  panes: { left: 200, top: 40, width: 1000, height: 800 },
};
const W = { innerWidth: 1400, innerHeight: 900 };

/** Whether an element answers to a selector of ids, classes and attributes, with spaces and commas. */
const answers = (el: TestHost.TestElement, selector: string): boolean =>
  selector.split(',').some((one) => {
    const alone = (at: TestHost.TestElement, part: string): boolean =>
      [...part.matchAll(/#([\w-]+)|\.([\w-]+)|\[([\w-]+)\]/g)].every(([, id, name, attr]) =>
        id !== undefined
          ? at.attrs['id'] === id
          : name !== undefined
            ? (at.attrs['class'] ?? '').split(' ').includes(name)
            : at.attrs[attr as string] !== undefined,
      );
    const parts = one.trim().split(/\s+/);
    if (!alone(el, parts.pop() as string)) return false;
    for (let up = el.parent; up && parts.length; up = up.parent) if (alone(up, parts.at(-1) as string)) parts.pop();
    return !parts.length;
  });
const elements = (el: TestHost.TestElement) =>
  el.children.filter((c): c is TestHost.TestElement => c._tag === 'Element');

/** The elements as the page's own listeners see them, one for each element, so a box keeps its scroll. */
const nodes = new Map<TestHost.TestElement, any>();
const nodeOf = (el: TestHost.TestElement): any => {
  const had = nodes.get(el);
  if (had) return had;
  const rect = () => {
    const id = el.attrs['id'] ?? '';
    const box = BOX[id];
    const up = el.parent;
    const at = up ? elements(up).indexOf(el) : 0;
    const r =
      box ??
      (up?.attrs['id'] === 'tabs'
        ? { left: 200 + at * 100, top: 0, width: 100, height: 38 }
        : up?.attrs['id'] === 'list'
          ? { left: 0, top: 50 + at * 40, width: 200, height: 40 }
          : { left: 0, top: 0, width: 0, height: 0 });
    return { ...r, right: r.left + r.width, bottom: r.top + r.height };
  };
  const node = {
    id: el.attrs['id'] ?? '',
    dataset: Object.fromEntries(
      Object.entries(el.attrs)
        .filter(([k]) => k.startsWith('data-'))
        .map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), v]),
    ),
    offsetParent: {},
    scrollLeft: 0,
    scrollTop: 0,
    getBoundingClientRect: rect,
    closest: (selector: string) => {
      for (let at: TestHost.TestElement | undefined = el; at; at = at.parent)
        if (answers(at, selector)) return nodeOf(at);
      return null;
    },
    querySelectorAll: (selector: string) => {
      const sel = selector.replace(/^:scope >\s*/, '');
      return elements(el)
        .filter((c) => answers(c, sel))
        .map(nodeOf);
    },
  };
  nodes.set(el, node);
  return node;
};

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The tabs of the strip, in its order. */
  readonly strip: () => readonly string[];
  /** The tabs that have a pane, the shown one with a star. */
  readonly panes: () => readonly string[];
  /** The tab (`tab`) or the row (`row`) of a tab. */
  readonly el: (sid: string, where?: 'tab' | 'row') => TestHost.TestElement;
  /** The tabs and the rows with a class. */
  readonly marked: (name: string) => readonly string[];
  readonly drop: () => string | undefined;
  /** What the page gives the mount of the plugins now; each change of it tells their watchers (plugins/places.ts). */
  readonly plugins: () => any;
  /** Main refused the agent of a plugin: the "Error" tab. */
  readonly refuse: (kind: string, text: string) => void;
  readonly mouse: {
    readonly down: (on: TestHost.TestElement | null, x: number, y: number, button?: number) => Effect.Effect<void>;
    readonly move: (x: number, y: number, buttons?: number) => Effect.Effect<void>;
    readonly up: (x: number, y: number) => Effect.Effect<void>;
    /** A click on an element; says whether the page let it through to the element. */
    readonly click: (on: TestHost.TestElement) => Effect.Effect<boolean>;
  };
  readonly key: (key: string) => Effect.Effect<void>;
  readonly blur: () => Effect.Effect<void>;
  readonly box: (id: string) => any;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: dragging tabs (S7, request 8)', () => {
  let stub: ReturnType<typeof stubPage>;
  beforeEach(() => {
    stub = stubPage();
    nodes.clear();
    Object.assign(stub.win, W, { setInterval, clearInterval });
    const classes = new Set<string>();
    Object.assign(stub.doc, {
      // The keys of the window (project/keys.ts) ask it for an open switcher of tabs on Esc.
      querySelector: () => null,
      body: {
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
          contains: (c: string) => classes.has(c),
        },
      },
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {}, layoutPresets: [] }),
      'term:attach': OK,
      'project:info': () => ({ id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' }),
      'layout:get': () => null,
      'term:reorder': () => ({ ok: true, changed: true }),
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const page = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 20) =>
        Effect.gen(function* () {
          // Under fake timers (the click after a drag) the time moves only here, so a slow machine does not move it.
          yield* Effect.promise(() =>
            vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(ms) : new Promise((r) => setTimeout(r, ms)),
          );
          yield* TestHost.settle;
        }).pipe(Effect.orDie, Effect.provideContext(context));
      yield* wait();
      host
        .mounts()
        .filter((m) => m.mount.name === 'TermArea')
        .at(-1)
        ?.answer({ font: true, ...SIZE });
      yield* wait();
      const byId = (id: string) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
      Object.assign(stub.doc, {
        getElementById: (id: string) => (byId(id) ? nodeOf(byId(id) as TestHost.TestElement) : null),
      });
      const all = (id: string) => page.all(Locator.testId(id)) as readonly TestHost.TestElement[];
      const classOf = (el: TestHost.TestElement) => (el.attrs['class'] ?? '').split(' ');
      /** An event the window hears first; says whether it goes on to the page. */
      const hear = (name: string, fields: Record<string, unknown>, on?: TestHost.TestElement | null) => {
        const event = Object.assign(new Event(name, { cancelable: true }), fields);
        if (on !== undefined) Object.defineProperty(event, 'target', { value: on ? nodeOf(on) : null });
        stub.win.dispatchEvent(event);
        return !event.cancelBubble;
      };
      let under: TestHost.TestElement | null = null;
      const mouse = (name: string, x: number, y: number, button: number, buttons: number) =>
        Effect.suspend(() => {
          hear(name, { button, buttons, clientX: x, clientY: y }, under);
          return wait();
        });
      return yield* use({
        fake,
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        strip: () => all('project.tab').map((t) => t.attrs['data-sid'] ?? ''),
        panes: () =>
          all('project.pane').map((p) => {
            const sid = p.attrs['data-sid'] ?? '';
            return classOf(p).includes('on') ? `${sid}*` : sid;
          }),
        el: (sid, where = 'tab') =>
          all(where === 'tab' ? 'project.tab' : 'project.row').find(
            (t) => t.attrs['data-sid'] === sid,
          ) as TestHost.TestElement,
        marked: (name) =>
          [...all('project.tab'), ...all('project.row')]
            .filter((t) => classOf(t).includes(name))
            .map((t) => `${t.attrs['data-testid'] === 'project.tab' ? 'tab' : 'row'} ${t.attrs['data-sid']}`),
        plugins: () =>
          host
            .mounts()
            .filter((m) => m.mount.name === 'Plugins')
            .at(-1)?.mount.args,
        refuse: (kind, text) =>
          host
            .mounts()
            .filter((m) => m.mount.name === 'Plugins')
            .at(-1)
            ?.answer({ what: 'failed', kind, text }),
        drop: () => (page.all(Locator.className('ldrop'))[0] as TestHost.TestElement | undefined)?.attrs['data-part'],
        mouse: {
          down: (on, x, y, button = 0) => {
            under = on;
            return mouse('mousedown', x, y, button, 1);
          },
          move: (x, y, buttons = 1) => mouse('mousemove', x, y, 0, buttons),
          up: (x, y) => mouse('mouseup', x, y, 0, 0),
          click: (on) =>
            Effect.gen(function* () {
              const through = hear('click', { detail: 1 }, on);
              if (through) Locator.fire(on, 'click', {});
              yield* wait();
              return through;
            }),
        },
        key: (k) =>
          Effect.suspend(() => {
            hear('keydown', { key: k });
            return wait();
          }),
        blur: () =>
          Effect.suspend(() => {
            stub.win.dispatchEvent(new Event('blur'));
            return wait();
          }),
        box: (id) => nodeOf(byId(id) as TestHost.TestElement),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const list = (...sessions: unknown[]) => ({ 'term:list': () => ({ sessions }) });
  const ABC = list(tab('a'), tab('b'), tab('c'));

  it('P20: the third tab carried before the first sends one term:reorder in the order of the strip; the line is in the strip and the list', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        expect(page.strip()).toEqual(['a', 'b', 'c']);
        yield* page.mouse.down(page.el('c'), 450, 20);
        yield* page.mouse.move(210, 20);
        expect(page.marked('drag-src')).toEqual(['tab c', 'row c']);
        expect(page.marked('ins-before')).toEqual(['tab a', 'row a']);
        // From the release on the time is fake: the click comes 20 ms after it however loaded the machine is.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        yield* page.mouse.up(210, 20);
        expect(page.args('term:reorder')).toEqual([[['c', 'a', 'b']]]);
        expect(page.strip()).toEqual(['c', 'a', 'b']);
        expect(page.marked('drag-src')).toEqual([]);
        expect(page.marked('ins-before')).toEqual([]);
        // The click the browser makes of the release neither shows nor closes the tab.
        expect(yield* page.mouse.click(page.el('c'))).toBe(false);
        expect(page.panes()).toEqual(['a*', 'b', 'c']);
        yield* page.wait(100);
        expect(yield* page.mouse.click(page.el('c'))).toBe(true);
        expect(page.panes()).toEqual(['a', 'b', 'c*']);
      }),
    );
  });

  it('request 19, P20: the plugins have the terminals in the order of the strip, so a carried tab tells their watchers; a carry cancelled with Esc does not (project-page.js:1505-1509, :2655)', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        const before = page.plugins();
        const sids = () => page.plugins().terminals.map((t: { sid: string }) => t.sid);
        expect(sids()).toEqual(['a', 'b', 'c']);
        yield* page.mouse.down(page.el('c'), 450, 20);
        yield* page.mouse.move(210, 20);
        yield* page.key('Escape');
        expect(page.plugins()).toEqual(before);
        yield* page.mouse.down(page.el('c'), 450, 20);
        yield* page.mouse.move(210, 20);
        yield* page.mouse.up(210, 20);
        expect(page.strip()).toEqual(['c', 'a', 'b']);
        expect(sids()).toEqual(['c', 'a', 'b']);
      }),
    );
  });

  it('P26, P20: a carried "Error" tab tells the watchers once, though they do not see it; main keeps its order (project-page.js:1509)', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        page.refuse('claude', 'нет связи');
        yield* page.wait();
        const error = page.strip()[3] as string;
        expect(error).toMatch(/^-/);
        const was = page.plugins();
        yield* page.mouse.down(page.el(error), 550, 20);
        yield* page.mouse.move(210, 20);
        expect(page.plugins()).toEqual(was);
        yield* page.mouse.up(210, 20);
        expect(page.strip()).toEqual([error, 'a', 'b', 'c']);
        expect.soft(page.plugins(), 'told').not.toEqual(was);
        expect(page.plugins()).toEqual({ ...was, draws: was.draws + 1 });
      }),
    );
  });

  it('P20: a row carried below the last one in the list goes to the end; the line is after the last tab', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        // The list: the head of the group, then a, b, c, 40 px each from 50.
        yield* page.mouse.down(page.el('a', 'row'), 100, 110);
        yield* page.mouse.move(100, 400);
        expect(page.marked('ins-after')).toEqual(['tab c', 'row c']);
        yield* page.mouse.up(100, 400);
        expect(page.args('term:reorder')).toEqual([[['b', 'c', 'a']]]);
      }),
    );
  });

  it('P20: a move under 6 px is a click; Esc in the middle of a drag sends nothing, and the release after it moves nothing', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        yield* page.mouse.down(page.el('c'), 450, 20);
        yield* page.mouse.move(446, 20);
        expect(page.marked('drag-src')).toEqual([]);
        yield* page.mouse.up(446, 20);
        expect(yield* page.mouse.click(page.el('c'))).toBe(true);
        expect(page.panes()).toEqual(['a', 'b', 'c*']);
        yield* page.mouse.down(page.el('c'), 450, 20);
        yield* page.mouse.move(210, 20);
        yield* page.key('Escape');
        expect(page.marked('drag-src')).toEqual([]);
        expect(page.marked('ins-before')).toEqual([]);
        yield* page.mouse.up(210, 20);
        expect(page.args('term:reorder')).toEqual([]);
        expect(page.strip()).toEqual(['a', 'b', 'c']);
      }),
    );
  });

  it('P20: a lost focus, a press of another button, a move without the button and a release outside the window cancel it', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        const carry = () =>
          Effect.gen(function* () {
            yield* page.mouse.down(page.el('c'), 450, 20);
            yield* page.mouse.move(210, 20);
            expect(page.marked('drag-src')).toEqual(['tab c', 'row c']);
          });
        yield* carry();
        yield* page.blur();
        expect(page.marked('drag-src')).toEqual([]);
        yield* carry();
        yield* page.mouse.down(page.el('a'), 210, 20, 2);
        expect(page.marked('drag-src')).toEqual([]);
        yield* carry();
        yield* page.mouse.move(220, 20, 0);
        expect(page.marked('drag-src')).toEqual([]);
        yield* carry();
        yield* page.mouse.up(210, 950);
        expect(page.marked('drag-src')).toEqual([]);
        expect(page.args('term:reorder')).toEqual([]);
      }),
    );
  });

  it('P20: the same place sends nothing; a refusal of main is written in the journal', async () => {
    await open({ ...ABC, 'term:reorder': () => ({ error: 'no file' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.mouse.down(page.el('a'), 250, 20);
        yield* page.mouse.move(340, 20);
        yield* page.mouse.up(340, 20);
        expect(page.args('term:reorder')).toEqual([]);
        yield* page.mouse.down(page.el('a'), 250, 20);
        yield* page.mouse.move(440, 20);
        yield* page.mouse.up(440, 20);
        expect(page.args('term:reorder')).toEqual([[['b', 'a', 'c']]]);
        expect(page.args('term:log')).toContainEqual(['порядок вкладок не сохранён: no file']);
      }),
    );
  });

  it('P20: near the edge of the strip it scrolls', async () => {
    await open(ABC, (page) =>
      Effect.gen(function* () {
        yield* page.mouse.down(page.el('a'), 250, 20);
        yield* page.mouse.move(1190, 20);
        expect(page.box('tabs').scrollLeft).toBeGreaterThan(0);
        yield* page.key('Escape');
      }),
    );
  });

  describe('in a layout', () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('b', 'shell', 1)], focus: 0 };
    const LAID = { ...ABC, 'layout:get': () => saved };

    it('P20: a tab dropped on a part goes there; the part is lit meanwhile; the order does not change', async () => {
      await open(LAID, (page) =>
        Effect.gen(function* () {
          expect(page.panes()).toEqual(['a*', 'b*', 'c']);
          yield* page.mouse.down(page.el('c'), 450, 20);
          yield* page.mouse.move(950, 400);
          expect(page.drop()).toBe('1');
          expect(page.marked('ins-before')).toEqual([]);
          yield* page.mouse.up(950, 400);
          expect(page.drop()).toBeUndefined();
          expect(page.panes()).toEqual(['a*', 'b', 'c*']);
          expect(page.args('term:reorder')).toEqual([]);
          expect(page.args('term:log')).toContainEqual(['раскладка: вкладка c перенесена в часть 2']);
          yield* page.wait(450);
          expect(page.args('layout:set').at(-1)).toEqual([
            { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 0), key('c', 'shell', 2)], focus: 1 },
          ]);
        }),
      );
    });

    it('P20: a tab dropped on the part of another one takes it, and that one goes to its old part', async () => {
      await open(LAID, (page) =>
        Effect.gen(function* () {
          yield* page.mouse.down(page.el('a'), 250, 20);
          yield* page.mouse.move(950, 400);
          yield* page.mouse.up(950, 400);
          expect(page.args('term:log')).toContainEqual(['раскладка: вкладка a перенесена в часть 2, b — в часть 1']);
          yield* page.wait(450);
          expect(page.args('layout:set').at(-1)).toEqual([
            { v: 1, kind: 'cols2', fr: [0.5], parts: [key('b', 'shell', 1), key('a', 'shell', 0)], focus: 1 },
          ]);
        }),
      );
    });

    it('P35: a tab moved in the strip is written to the file, which knows a terminal by its place among its kind (project-page.js:855)', async () => {
      await open(LAID, (page) =>
        Effect.gen(function* () {
          yield* page.mouse.down(page.el('a'), 250, 20);
          yield* page.mouse.move(490, 20);
          yield* page.mouse.up(490, 20);
          expect(page.args('term:reorder')).toEqual([[['b', 'c', 'a']]]);
          expect(page.panes()).toEqual(['a*', 'b*', 'c']);
          yield* page.wait(450);
          expect(page.args('layout:set').at(-1)).toEqual([
            { v: 1, kind: 'cols2', fr: [0.5], parts: [key('a', 'shell', 2), key('b', 'shell', 0)], focus: 0 },
          ]);
        }),
      );
    });

    it('P35: a part that waits for the first shell takes the one that a move makes the first, at once (project-page.js:759)', async () => {
      const waits = { ...saved, parts: [key('a', 'shell', 0), key('gone', 'shell', 0)] };
      await open({ ...ABC, 'layout:get': () => waits }, (page) =>
        Effect.gen(function* () {
          expect(page.panes()).toEqual(['a*', 'b', 'c']);
          yield* page.mouse.down(page.el('a'), 250, 20);
          yield* page.mouse.move(490, 20);
          yield* page.mouse.up(490, 20);
          expect(page.strip()).toEqual(['b', 'c', 'a']);
          expect(page.panes()).toEqual(['a*', 'b*', 'c']);
        }),
      );
    });

    it('P20: gone over the parts and let go outside the strip, the tab moves nowhere; back in the strip it moves again', async () => {
      await open(LAID, (page) =>
        Effect.gen(function* () {
          yield* page.mouse.down(page.el('c'), 450, 20);
          yield* page.mouse.move(950, 400);
          yield* page.mouse.move(100, 870);
          expect(page.drop()).toBeUndefined();
          expect(page.marked('ins-before')).toEqual([]);
          yield* page.mouse.up(100, 870);
          expect(page.args('term:reorder')).toEqual([]);
          expect(page.panes()).toEqual(['a*', 'b*', 'c']);
          yield* page.mouse.down(page.el('c'), 450, 20);
          yield* page.mouse.move(950, 400);
          yield* page.mouse.move(210, 20);
          expect(page.marked('ins-before')).toEqual(['tab a', 'row a']);
          yield* page.mouse.up(210, 20);
          expect(page.args('term:reorder')).toEqual([[['c', 'a', 'b']]]);
        }),
      );
    });
  });
});

describe('the place of a dropped tab (`dropAt`)', () => {
  const row = (sid: string, g: string, i: number): Row => ({ sid, g, left: 0, top: i * 40, width: 200, height: 40 });
  const rows = [row('a', 'agents', 0), row('b', 'agents', 1), row('p', 'pages', 2)];
  const keys = ['p', 'a', 'b'];

  it('P20: before the first row whose middle is past the point; after the last one below all of them; the end with none', () => {
    expect(placeAt(rows, 10, 5, false)).toEqual({ before: 'a', after: null });
    expect(placeAt(rows, 10, 45, false)).toEqual({ before: 'b', after: null });
    expect(placeAt(rows, 10, 200, false)).toEqual({ before: null, after: 'p' });
    expect(placeAt([], 10, 5, false)).toEqual({ before: null, after: null });
    expect(indexOf(keys, { before: null, after: null })).toBe(3);
  });

  it('P20: at the junction of two groups the place is right after the row above, in the order of the strip', () => {
    // Under the middle of b, above the middle of p: after b, not before p, which stands first in the order.
    expect(placeAt(rows, 10, 85, false)).toEqual({ before: null, after: 'b' });
    expect(indexOf(keys, { before: null, after: 'b' })).toBe(3);
    expect(indexOf(keys, { before: 'p', after: null })).toBe(0);
  });
});
