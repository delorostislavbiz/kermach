// The list of the tabs on the left and the strip of the new project page (docs/renderer-inventory.md P13, P15, P16, P22, P34,
// P38; m05 S7, request 6). The headers of the terminals and an empty part of a layout are held to the drawings of the legacy
// page (test/fixtures/legacy-pages/tabs-drawings.json). What a row of the list shows: renderer-project-tab-rows.test.mts.
// The tab menu: renderer-project-tab-act.test.mts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { EVERY_STATE } from '../../renderer/next/src/project/frame.cases.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { drawingLines, recordedCases } from './legacy-record.mts';
import { stubPage } from './projects-page.mts';

/** A tab as main lists it. */
const session = (sid: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title: `Tab ${sid}`,
  ownTitle: '',
  color: '#8D91A5',
  icon: 'terminal',
  state: '',
  alive: true,
  pics: false,
  ...more,
});
/** A tab in each state and with each sign of P14: the tabs of the case `everyState`. */
const EVERY = EVERY_STATE;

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
    out.push({
      tag: n.tag,
      attrs: Object.fromEntries(Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b))),
      kids: plain(n.kids),
    });
  }
  return out.filter((n) => typeof n !== 'string' || n.trim() !== '');
}

// Each drawing as the legacy page made it.
const record = recordedCases('tabs-drawings');
/** What the page drew is the recorded drawing. */
const same = (key: string, now: unknown): void => {
  // The trees of the drawings are lines to be read, the rest is as it is.
  const lines = (v: any): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.some((n) => n?.tag) ? drawingLines(v) : v.map(lines);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lines(x)]));
  };
  record.now(key, lines(now));
};

type Page = {
  readonly fake: Fake;
  /** #list and #tabs as the new page draws them. */
  readonly drawn: () => { readonly list: unknown[]; readonly tabs: unknown[] };
  readonly all: (id: string) => readonly TestHost.TestElement[];
  /** What the empty parts of a layout show. */
  readonly slots: () => readonly unknown[][];
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  readonly click: (el: TestHost.TestElement | undefined) => Effect.Effect<void>;
  /** The tab whose pane is shown. */
  readonly shown: () => string | undefined;
  readonly mount: (name: string, sid?: string) => { readonly mount: { readonly args: any } } | undefined;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the list of the tabs and the strip', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'project:info': () => ({ id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' }),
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
      mount('TermArea')?.answer({ font: true, cols: 120, rows: 40 });
      yield* wait();
      const byId = (id: string) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
      const kids = (id: string) => plain((byId(id)?.children ?? []).map(hostTree));
      return yield* use({
        fake,
        drawn: () => ({ list: kids('list'), tabs: kids('tabs') }),
        all: (id) => page.all(Locator.testId(id)) as readonly TestHost.TestElement[],
        slots: () =>
          (page.all(Locator.className('lslot')) as readonly TestHost.TestElement[]).map((el) =>
            plain(el.children.map(hostTree)),
          ),
        byId,
        click: (el) =>
          Effect.suspend(() => {
            if (el) Locator.fire(el, 'click', {});
            return wait();
          }),
        shown: () =>
          (page.all(Locator.testId('project.pane')) as readonly TestHost.TestElement[])
            .filter((p) => (p.attrs['class'] ?? '').split(' ').includes('on'))
            .map((p) => p.attrs['data-sid'])[0],
        mount,
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const listOf = (sessions: readonly unknown[]) => ({ 'term:list': () => ({ sessions }) });

  /** The header, the frame and the tab of each terminal of the page. */
  const headsOf = (page: Page) =>
    page.all('project.pane').map((pane) => ({
      sid: pane.attrs['data-sid'],
      tint: /--tab-c:\s*([^;]+)/.exec(pane.attrs['style'] ?? '')?.[1] ?? '',
      heads: pane.children.flatMap((c) =>
        c._tag === 'Element' ? [[c.attrs['class'], plain(c.children.map(hostTree))]] : [],
      ),
    }));

  it('P34, D-9: each terminal has its header, the colour dot, the name and the state, as the legacy page writes it', async () => {
    await open(listOf(EVERY), (page) =>
      Effect.gen(function* () {
        same('the headers', headsOf(page));
        page.fake.fire('term:lost');
        yield* page.wait();
        same('the headers, no connection', headsOf(page));
      }),
    );
  });

  it('P34: a part with no tab shows each tab with its icon in its own colour, as the legacy page', async () => {
    const saved = {
      v: 1,
      kind: 'cols2',
      fr: [0.5],
      parts: [{ sid: EVERY[0]!.sid, kind: EVERY[0]!.kind, n: 0 }, null],
      focus: 0,
    };
    await open({ ...listOf(EVERY), 'layout:get': () => saved }, (page) =>
      Effect.sync(() => {
        same('an empty part', page.slots());
      }),
    );
  });

  it('P13, P22: the head of the list counts the live ones (t1708); a tab without a link stays in its row and is counted as alive', async () => {
    const some = [
      session('a', { state: 'working' }),
      session('b', { state: 'waiting' }),
      session('d', { alive: false }),
    ];
    await open(listOf(some), (page) =>
      Effect.gen(function* () {
        const rows = () =>
          page.all('project.row').map((el) => [el.attrs['data-sid'], el.attrs['data-g'], Locator.textOf(el)]);
        expect(Locator.textOf(page.byId('termCount')!)).toBe('2');
        expect(rows()).toEqual([
          ['b', 'you', 'Tab bWaits for your answer'],
          ['a', 'work', 'Tab aWorking'],
          ['d', 'quiet', 'Tab dFinished'],
        ]);
        page.fake.fire('term:lost');
        yield* page.wait();
        expect(rows()).toEqual([
          ['b', 'you', 'Tab bNo connection'],
          ['a', 'work', 'Tab aNo connection'],
          ['d', 'quiet', 'Tab dFinished'],
        ]);
        expect(page.all('project.tab')[0]?.attrs['title']).toBe('no connection');
        // The page counts a tab without a link as alive: it is attached again when the link is back.
        expect(Locator.textOf(page.byId('termCount')!)).toBe('2');
      }),
    );
  });

  it('P38: every row and every tab of the strip has the data-sid of its tab', async () => {
    await open(listOf(EVERY), (page) =>
      Effect.sync(() => {
        const sids = EVERY.map((s) => s.sid);
        // The rows stand by their groups (renderer-project-tab-rows.test.mts), the strip in the order of the tabs.
        expect(
          page
            .all('project.row')
            .map((el) => el.attrs['data-sid'])
            .sort(),
        ).toEqual([...sids].sort());
        expect(page.all('project.tab').map((el) => el.attrs['data-sid'])).toEqual(sids);
      }),
    );
  });

  it('P16: a click on a tab or a row shows it, on the shown one gives it the focus again; a click on its cross does not', async () => {
    const three = [session('a'), session('b'), session('c')];
    await open({ ...listOf(three), 'term:close': () => ({ ok: true }) }, (page) =>
      Effect.gen(function* () {
        expect(page.shown()).toBe('a');
        yield* page.click(page.all('project.tab')[2]);
        expect(page.shown()).toBe('c');
        expect(page.all('project.tab').map((el) => el.attrs['class'])).toEqual(['tab', 'tab', 'tab on']);
        // A click on the tab on the screen gives its terminal the focus back: another `focus`.
        const focus = page.mount('Xterm', 'c')?.mount.args.focus;
        yield* page.click(page.all('project.tab')[2]);
        expect(page.mount('Xterm', 'c')?.mount.args.focus).toBe(focus + 1);
        expect(page.shown()).toBe('c');
        yield* page.click(page.all('project.row')[1]);
        expect(page.shown()).toBe('b');
        expect(page.all('project.row').map((el) => el.attrs['class'])).toEqual(['term', 'term on', 'term']);
        // The cross is the innermost element with a handler: the tab under it does not get the click, it is closed (P18):
        // the cross of the row of a, then the one of the tab of c in the strip.
        yield* page.click(page.all('project.tab-close')[0]);
        yield* page.click(page.all('project.tab-close')[3]);
        expect(page.shown()).toBe('b');
        expect(page.fake.calls.filter((c) => c.ch === 'term:close').map((c) => c.args)).toEqual([['a'], ['c']]);
        expect(page.all('project.row').map((el) => el.attrs['data-sid'])).toEqual(['b']);
        // The page shows it by itself: main is not asked.
        expect(page.fake.calls.filter((c) => c.ch === 'term:show')).toEqual([]);
      }),
    );
  });

  it('P15: the strip has the tabs in the order of the list, and brings the chosen one into view when it changes', async () => {
    let sessions = [session('a'), session('b')];
    await open({ 'term:list': () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        expect(page.mount('StripScroll')?.mount.args).toEqual({ key: 'a|2' });
        expect(page.mount('ListRows')?.mount.args).toMatchObject({ key: 'a|2', open: 'a' });
        sessions = [session('b'), session('c'), session('a')];
        page.fake.fire('term:changed');
        yield* page.wait(300);
        expect(page.all('project.tab').map((el) => el.attrs['data-sid'])).toEqual(['b', 'c', 'a']);
        expect(page.mount('StripScroll')?.mount.args).toEqual({ key: 'a|3' });
        yield* page.click(page.all('project.tab')[1]);
        expect(page.mount('StripScroll')?.mount.args).toEqual({ key: 'c|3' });
      }),
    );
  });

  it('P14: a pane of a colour its kind does not give has a frame of it (t1053)', async () => {
    const some = [session('a', { color: '#123456' }), session('b', { color: '#2091f6' }), session('c', { color: 'x' })];
    await open(listOf(some), (page) =>
      Effect.sync(() => {
        const panes = page.all('project.pane');
        expect(panes.map((p) => [p.attrs['class'], p.attrs['style']])).toEqual([
          ['pane on tinted', '--tab-c:#123456'],
          ['pane', undefined],
          ['pane', undefined],
        ]);
      }),
    );
  });
});
