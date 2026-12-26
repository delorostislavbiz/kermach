// The section "Projects" of the left panel of the new project page (docs/renderer-inventory.md P7, the menu §7.2
// "Projects section "..."", m05 S7, request 14) against the legacy page. The part of renderer/project-page.js that reads
// the settings (`loadCfg`), draws the section (`applyCfg`, `pick`, `paintRail`) and its fixed markup is cut out as text and
// run on the same projects, with renderer/icons.js, states.js and i18n.js; its markup is read into a tree and compared with
// the one the new page draws over the fake bridge: the same elements, classes, attributes and words, in the same order.
// The case of five projects is `rail` of frame.cases.ts. The settings are main's (`prefs:get`, `prefs:set { rail }`,
// `prefs:changed`, D-036), not the window's localStorage; the legacy part reads them from a localStorage made up here.
// Not here: the picture of a project (ProjectArt, renderer-icons.test.mts), the drag of the handle with a live mouse
// (test/smoke/project-next.cjs).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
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
    if (attrs['style'] === '') delete attrs['style'];
    out.push({
      tag: n.tag,
      attrs: Object.fromEntries(Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b))),
      kids: plain(n.kids),
    });
  }
  return out.filter((n) => typeof n !== 'string' || n.trim() !== '');
}

/** The legacy section: #sideProj as the legacy page draws it for these projects and this `kermach.rail`, and its menu. */
function legacyRail(
  projects: readonly unknown[],
  current: string,
  rail: unknown = null,
  more: Record<string, string> = {},
) {
  const old = legacyPage();
  old.set({ dict: langOf('en') });
  const store: Record<string, string> = { ...more, ...(rail === null ? {} : { 'kermach.rail': JSON.stringify(rail) }) };
  const el = () => ({ textContent: '', title: '', innerHTML: '' });
  const classes = new Set<string>();
  const context = vm.createContext({
    I18n: old.I18n,
    w: { States: old.States, Keys: { mac: false } },
    projectArt: old.Icons.projectArt,
    DEFAULT_COLOR: old.Icons.DEFAULT_COLOR,
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
    },
    box: {
      innerHTML: '',
      style: { height: '' },
      classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) },
    },
    cap: el(),
    waitCap: el(),
    more: el(),
    grip: el(),
    list: el(),
    given: { projects, current },
  });
  const body = [
    cut('  const colorOf = ', '\n'),
    cut('  const esc = ', '\n') + ';',
    "    const RAIL_KEY = 'kermach.rail';",
    "    const OLD_KEY = 'kermach.railOff';",
    cut("    let cfg = { show: 'all'", '    const box = '),
    cut('    box.innerHTML = \'<div class="grip"', "    $('side').insertBefore"),
    cut('    const applyCfg = () => {', '    const setHeight = '),
    cut('    /** @type {{ id: string, name: string, color: string', '    loadCfg();\n    applyCfg();'),
    'loadCfg(); applyCfg();',
    'all = given.projects; me = given.current;',
    'paintRail();',
    '({ cfg, html: box.innerHTML, height: box.style.height });',
  ].join('\n');
  const got = vm.runInContext(body, context, { filename: 'project-page.js (rail)' }) as {
    html: string;
    height: string;
  };
  const c = context as unknown as Record<string, { textContent: string; title: string; innerHTML: string }>;
  const html = got.html
    .replace('<span class="tx"></span>', `<span class="tx">${c['cap']!.textContent}</span>`)
    .replace('<span class="w"></span>', `<span class="w">${c['waitCap']!.textContent}</span>`)
    .replace('id="sideProjMore"', `id="sideProjMore" title="${c['more']!.title}"`)
    .replace('id="sideProjGrip"', `id="sideProjGrip" title="${c['grip']!.title}"`)
    .replace('<div id="sideProjList"></div>', `<div id="sideProjList">${c['list']!.innerHTML}</div>`);
  const style = got.height ? ` style="height: ${got.height}"` : '';
  return plain(treeOf(`<div id="sideProj" class="${[...classes].join(' ')}"${style}>${html}</div>`));
}

/** The legacy "..." menu for these settings (project-page.js `more.onclick`): its items as the new Menu has them. */
function legacyMenu(rail: Record<string, string>) {
  const items: unknown[] = [];
  const text = cut('      const v = await SD.menu(r.left, r.bottom, [', '      ]);')
    .replace('      const v = await SD.menu(r.left, r.bottom, [', 'items.push(')
    .concat(');');
  const old = legacyPage();
  old.set({ dict: langOf('en') });
  const context = vm.createContext({
    items,
    I18n: old.I18n,
    cfg: rail,
    it: (id: string, label: string, on: boolean) => (on ? { id, label, icon: 'check' } : { id, label }),
    head: (id: string, label: string) => ({ id, label, disabled: true }),
  });
  vm.runInContext(text, context, { filename: 'project-page.js (rail menu)' });
  return JSON.parse(JSON.stringify(items));
}

// Each drawing and the menu as the legacy page made them. The lines with `legacy` go with the legacy pages (S10).
const record = recordedCases('rail-drawings');
/** The new section is the recorded one; and, until S10, the legacy page draws the same. */
const same = (key: string, now: readonly unknown[], old: readonly unknown[]): void => {
  record.legacy(key, drawingLines(old));
  record.now(key, drawingLines(now));
  expect(now).toEqual(old);
};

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
        same('five projects', box ? plain([hostTree(box)]) : [], legacyRail(FIVE, 'p1'));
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
        same('pinned only, as in the list, 180 px', page.drawn(), legacyRail(FIVE, 'p1', rail));
        // The pinned ones, the window's own project and the one that waits, in the order of the list of projects.
        expect(rows(page)).toEqual(['p2', 'p5', 'p1']);
      }),
    );
  });

  it('P7, N6: "..." is the legacy menu; "Pinned only" sends one prefs:set with the whole rail', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.click(page.byId('sideProjMore'));
        record.legacy('the menu', legacyMenu(DEFAULT_RAIL));
        record.now('the menu', page.menu());
        expect(page.menu()).toEqual(legacyMenu(DEFAULT_RAIL));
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
        same('folded by a click', page.drawn(), legacyRail(FIVE, 'p1', { ...rail, height: 'cap', back: 'full' }));
        yield* page.click(page.byId('sideProjCap'));
        expect(page.args('prefs:set')).toEqual([
          [{ rail: { ...rail, height: 'cap', back: 'full' } }],
          [{ rail: { ...rail, height: 'full', back: 'full' } }],
        ]);
        same('opened again by a click', page.drawn(), legacyRail(FIVE, 'p1', { ...rail, back: 'full' }));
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
        same('two projects', page.drawn(), legacyRail(answer, 'p1'));
        answer = FIVE;
        page.fake.fire('win:focus');
        yield* page.wait();
        expect(page.args('projects:rail').length).toBe(asked + 2);
        same('five projects again', page.drawn(), legacyRail(FIVE, 'p1'));
      }),
    );
  });

  it('L5: the old kermach.railOff comes by the import (main cleanRail): the section is folded as on the legacy page', async () => {
    const rail = cleanRail(null, true);
    await open({ 'prefs:get': () => ({ imported: true, sideOff: {}, grpOff: {}, rail }) }, (page) =>
      Effect.sync(() => {
        expect(rail.height).toBe('cap');
        same(
          'folded by the import of kermach.railOff',
          page.drawn(),
          legacyRail(FIVE, 'p1', null, { 'kermach.railOff': '1' }),
        );
      }),
    );
  });

  it('P7, L4, D-036: the settings another window wrote come by prefs:changed', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        const rail = { ...DEFAULT_RAIL, order: 'list', height: 'cap' };
        page.fake.fire('prefs:changed', { imported: true, sideOff: {}, grpOff: {}, rail });
        yield* page.wait();
        same('folded, as in the list, by prefs:changed', page.drawn(), legacyRail(FIVE, 'p1', rail));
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
        same('a height of its own, 164 px', page.drawn(), legacyRail(FIVE, 'p1', rail));
      }),
    );
  });
});
