// The list of the tabs on the left and the strip of the new project page (docs/renderer-inventory.md P13, P14, P15, P16,
// P22, P38; m05 S7, request 6) against the legacy page. The part of `render` that writes #list and #tabs is cut out of
// renderer/project-page.js as text and run on the same tabs, with renderer/icons.js, states.js and i18n.js; its markup is
// read into a tree and compared with the one the new page draws over the fake bridge: the same elements, classes,
// attributes and words, in the same order.
// The group "In background" (request 12) is compared here too; its button and list: renderer-project-background.test.mts.
// Not here: the groups that fold (request 13), the pages and site tabs (16), the star of the main
// tab and the diamond of a companion (18), dragging (8), the layout (11). The tab menu: renderer-project-tab-act.test.mts.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { HtmlPlay, TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { EVERY_STATE, ProjectFrameCases } from '../../renderer/next/src/project/frame.cases.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { langOf, legacyPage, ROOT } from './legacy-page.mts';
import { drawingLines, recordedCases } from './legacy-record.mts';
import { stubPage } from './projects-page.mts';

const SRC = fs.readFileSync(path.join(ROOT, 'renderer', 'project-page.js'), 'utf8').replaceAll('\r\n', '\n');
/** The text of renderer/project-page.js from `from` up to (not with) `to`, the first one after it. */
function cut(from: string, to: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`${from} ... ${to} is not where it was in renderer/project-page.js`);
  return SRC.slice(a, b);
}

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

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#\d+|[a-z]+);/g, (all, e: string) =>
    e.startsWith('#') ? String.fromCharCode(Number(e.slice(1))) : (ENTITIES[e] ?? all),
  );
/** The markup the legacy page writes, as a tree: it is written by the page itself, so it is well formed. */
function treeOf(html: string): Node[] {
  const top: { tag: string; attrs: Record<string, string>; kids: Node[] } = { tag: '', attrs: {}, kids: [] };
  const stack = [top];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) {
    const parent = stack.at(-1)!;
    if (m[5] !== undefined) {
      parent.kids.push(decode(m[5]));
      continue;
    }
    if (m[1]) {
      if (stack.length === 1 || parent.tag !== m[2]) throw new Error(`</${m[2]}> closes <${parent.tag}>`);
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? '').matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) attrs[a[1]!] = decode(a[2] ?? '');
    const el = { tag: m[2]!, attrs, kids: [] as Node[] };
    parent.kids.push(el);
    if (!m[4]) stack.push(el);
  }
  if (stack.length !== 1) throw new Error(`<${stack.at(-1)!.tag}> is not closed`);
  return top.kids;
}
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

/** The legacy tab of a listed one (project-page.js `addTab`, `sync`). */
const legacyTab = (s: Record<string, any>, lost: boolean) => ({
  sid: s.sid,
  kind: s.kind,
  runs: String(s['runs'] || ''),
  title: s.title,
  color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#737373',
  icon: s.icon,
  alive: s.alive,
  state: s.state,
  bypass: !!s['bypass'],
  warm: !!s['warm'],
  warmLast: s['warmLast'],
  connecting: !!s['connecting'],
  ...(s['failed'] && { failed: s['notice'] }),
  ...(lost && s.alive && { lost: true }),
});

/** #list and #tabs as the legacy `render` writes them for these tabs. */
function legacyRender(list: readonly Record<string, any>[], active: string, lost = false, bg: readonly unknown[] = []) {
  const old = legacyPage();
  old.set({ dict: langOf('en') });
  const context = vm.createContext({
    Icons: old.Icons,
    States: old.States,
    I18n: old.I18n,
    Theme: old.Theme,
    window: { Theme: old.Theme },
    tabsOf: list.map((s) => legacyTab(s, lost)),
    bgOf: bg,
    active,
  });
  const body = [
    'const { svg, DEFAULT_COLOR } = Icons;',
    'const { STATES } = States;',
    cut('  const esc = ', '\n') + ';',
    cut('  const tabColor = ', '\n'),
    cut('  const stateOf = ', '\n  // The reason a warm-up'),
    cut('  const WARM_WHY = {', '\n  // How much longer'),
    'const out = {};',
    "const $ = (id) => (out[id] ??= { innerHTML: '', classList: { toggle() {} } });",
    'const ordered = () => tabsOf;',
    "const lay = null, mainSid = '', comps = new Map(), compHeld = new Set(), bgRows = bgOf, grpOff = {};",
    cut('    const list = ordered();\n    // The label', '    // The terminal card header (D-9)'),
    '({ list: out.list.innerHTML, tabs: out.tabs.innerHTML });',
  ].join('\n');
  const { list: l, tabs } = vm.runInContext(body, context, { filename: 'project-page.js (render)' }) as Record<
    string,
    string
  >;
  return { list: plain(treeOf(l!)), tabs: plain(treeOf(tabs!)) };
}

/** The headers and the frames of the terminals as the legacy `render` makes them: the tree and the style of each pane. */
function legacyHeads(list: readonly Record<string, any>[], lost = false) {
  const old = legacyPage();
  old.set({ dict: langOf('en') });
  const panes = list.map((s) => {
    const heads: { className: string; innerHTML: string }[] = [];
    const pane = {
      tinted: false,
      tint: '',
      heads,
      classList: { toggle: (_name: string, on: boolean) => void (pane.tinted = on) },
      style: {
        setProperty: (_name: string, value: string) => void (pane.tint = value),
        removeProperty: () => void (pane.tint = ''),
      },
      querySelector: () => null,
      prepend: (el: (typeof heads)[number]) => void heads.push(el),
    };
    return { ...legacyTab(s, lost), pane };
  });
  const context = vm.createContext({
    States: old.States,
    list: panes,
    document: { createElement: () => ({ className: '', innerHTML: '' }) },
    DEFAULT_COLOR: old.Icons.DEFAULT_COLOR,
  });
  const body = [
    'const { STATES } = States;',
    cut('  const STD_COLORS = ', '\n') + ';',
    cut('  const esc = ', '\n') + ';',
    cut('  const tabColor = ', '\n'),
    cut('  const stateOf = ', '\n  const glyph'),
    cut('    for (const x of list) {\n      if (x.page || !x.pane) continue;', '    revealActive(list.length);'),
  ].join('\n');
  vm.runInContext(body, context, { filename: 'project-page.js (headers)' });
  return panes.map(({ sid, pane }) => ({
    sid,
    tint: pane.tinted ? pane.tint : '',
    heads: pane.heads.map((el) => [el.className, plain(treeOf(el.innerHTML))]),
  }));
}
/** What the legacy `slots` writes into an empty part of a layout, the tab `inPart` being in another one. */
function legacySlot(list: readonly Record<string, any>[], inPart: string) {
  const old = legacyPage();
  old.set({ dict: langOf('en') });
  const context = vm.createContext({
    Icons: old.Icons,
    I18n: old.I18n,
    lay: { parts: [inPart, ''] },
    ordered: () => list.map((s) => legacyTab(s, false)),
  });
  const body = [
    'const { svg } = Icons;',
    cut('  const esc = ', '\n') + ';',
    cut('      const free = ordered()', '      if (el.dataset.html'),
    'html;',
  ].join('\n');
  return plain(treeOf(vm.runInContext(body, context, { filename: 'project-page.js (slots)' }) as string));
}

// Each drawing as the legacy page made it. The lines with `legacy` go with the legacy pages (S10).
const record = recordedCases('tabs-drawings');
/** What the new page drew is the recorded; and, until S10, the legacy page draws the same. */
const same = (key: string, now: unknown, old: unknown): void => {
  // The trees of the drawings are lines to be read, the rest is as it is.
  const lines = (v: any): unknown => {
    if (!v || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.some((n) => n?.tag) ? drawingLines(v) : v.map(lines);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lines(x)]));
  };
  record.legacy(key, lines(old));
  record.now(key, lines(now));
  expect(now).toEqual(old);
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

  it('P14, P13: a row and a tab of the strip for each state and sign are those of the legacy page', async () => {
    await open(listOf(EVERY), (page) =>
      Effect.sync(() => {
        const old = legacyRender(EVERY, 'w');
        const now = page.drawn();
        same('every state', now, old);
        expect(old.list).toHaveLength(EVERY.length + 1);
        expect(old.tabs).toHaveLength(EVERY.length);
        expect(now.list).toHaveLength(EVERY.length + 1);
        for (let i = 0; i < old.list.length; i++) expect(now.list[i], `row ${i}`).toEqual(old.list[i]);
        expect(now.tabs).toHaveLength(EVERY.length);
        for (let i = 0; i < old.tabs.length; i++) expect(now.tabs[i], `tab ${i}`).toEqual(old.tabs[i]);
      }),
    );
  });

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
        same('the headers', headsOf(page), legacyHeads(EVERY));
        page.fake.fire('term:lost');
        yield* page.wait();
        same('the headers, no connection', headsOf(page), legacyHeads(EVERY, true));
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
        same('an empty part', page.slots(), [legacySlot(EVERY, EVERY[0]!.sid)]);
      }),
    );
  });

  it('P13: the head of "Agents" counts the tabs and those that wait for a reply; the head of the list, the live ones (t1708)', async () => {
    const two = [
      session('a', { state: 'waiting' }),
      session('b', { state: 'waiting' }),
      session('c'),
      session('d', { alive: false }),
    ];
    await open(listOf(two), (page) =>
      Effect.sync(() => {
        same('the head of "Agents"', [page.drawn().list[0]], [legacyRender(two, 'a').list[0]]);
        expect(Locator.textOf(page.byId('list')!.children[0] as TestHost.TestElement)).toBe('Agents4 · 2 waiting');
        expect(Locator.textOf(page.byId('termCount')!)).toBe('3');
      }),
    );
  });

  it('P22: a lost link is drawn as the legacy page draws it, in the list and in the strip', async () => {
    const some = [session('a', { state: 'working' }), session('b', { alive: false })];
    await open(listOf(some), (page) =>
      Effect.gen(function* () {
        page.fake.fire('term:lost');
        yield* page.wait();
        const old = legacyRender(some, 'a', true);
        same('no connection', page.drawn(), old);
        expect(page.all('project.tab')[0]?.attrs['title']).toBe('no connection');
        // The legacy page counts a tab without a link as alive: it is attached again when the link is back.
        expect(Locator.textOf(page.byId('termCount')!)).toBe('1');
      }),
    );
  });

  it('P23: the group "In background" is that of the legacy page, for each state a row of it draws', async () => {
    const shown = [session('a')];
    const hidden = ['waiting', 'error', 'working', 'done', 'idle', ''].map((state, i) =>
      session(`h${i}`, { hidden: true, state, kind: i % 2 ? 'claude' : 'shell' }),
    );
    await open(listOf([...shown, ...hidden]), (page) =>
      Effect.sync(() => {
        // project-page.js:2215: the rows of the list of main in the background, with the title and the state.
        const bg = hidden.map((s) => ({ sid: s.sid, title: s.title, state: s.state, kind: s.kind }));
        const old = legacyRender(shown, 'a', false, bg);
        expect(old.list).toHaveLength(2 + 1 + hidden.length);
        same('in background', page.drawn().list, old.list);
        expect(Locator.textOf(page.byId('list')!.children[2] as TestHost.TestElement)).toBe(
          'In background6 · 1 waiting',
        );
      }),
    );
  });

  it('P38: every row and every tab of the strip has the data-sid of its tab', async () => {
    await open(listOf(EVERY), (page) =>
      Effect.sync(() => {
        const sids = EVERY.map((s) => s.sid);
        expect(page.all('project.row').map((el) => el.attrs['data-sid'])).toEqual(sids);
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
        // A click on the tab on the screen gives its terminal the focus back (the legacy `show`): another `focus`.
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
        expect(page.mount('ListReveal')?.mount.args).toEqual({ key: 'a|2' });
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

  it('P14: the case "every state" draws a row and a strip tab for each tab, as the legacy page', async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(ProjectFrameCases.everyState);
        yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
        yield* TestHost.settle;
        const kids = (id: string) =>
          plain(((page.root.all(Locator.attr('id', id))[0] as TestHost.TestElement).children ?? []).map(hostTree));
        same('the case "every state"', { list: kids('list'), tabs: kids('tabs') }, legacyRender(EVERY_STATE, 'w'));
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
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
