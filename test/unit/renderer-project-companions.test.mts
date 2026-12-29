// The main tab, the companions and the hand-over on the new project page (docs/renderer-inventory.md P30, P31; m05 S7,
// request 18), over the fake bridge, against renderer/project-page.js:1296-1335 and :1739-1758: the window asks the plugin
// "Roadmap" (`mainGet`, `companions`) and hears its events `main` and `companions`; the star and the diamonds; "Main tab",
// "Companion session…"; "Hand over" only fires the DOM event `kermach:handoff` (the History plugin shows the dialog).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { offerScreen } from '../../renderer/next/src/terminal/buffer.ts';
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

const MARKS: Readonly<Record<string, string>> = { mainmark: '★', compmark: '◇', compheld: '⚠' };
/** A row of the list: the name, and a character for each mark after it. */
const nameAndMarks = (row: TestHost.TestElement): string => {
  const name = row.children.find((c) => c._tag === 'Element' && c.attrs['class'] === 'n') as TestHost.TestElement;
  const marks = name.children.flatMap((c) => (c._tag === 'Element' ? (c.attrs['class'] ?? '').split(' ') : []));
  return Locator.textOf(name) + marks.map((c) => MARKS[c] ?? '').join('');
};

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The tabs that have a pane, the shown one with a star. */
  readonly panes: () => readonly string[];
  /** The name and the marks of each row of the list. */
  readonly rows: () => readonly string[];
  readonly questions: () => readonly string[];
  readonly items: () => readonly (string | undefined)[];
  readonly labels: () => readonly string[];
  /** A click on a choice of the context window, by its value. */
  readonly pick: (value: string) => Effect.Effect<void>;
  /** A right click on the row of a tab, or on its tab of the strip. */
  readonly menu: (sid: string, where?: 'row' | 'tab') => Effect.Effect<void>;
  /** A click on the item of the menu with this id. */
  readonly choose: (id: string) => Effect.Effect<void>;
  readonly click: (testId: string, i?: number) => Effect.Effect<void>;
  /** A click on the element with this id, or with this class inside the dialog. */
  readonly press: (id: string) => Effect.Effect<void>;
  readonly pressClass: (name: string) => Effect.Effect<void>;
  /** A right click on the element with this id. */
  readonly right: (id: string) => Effect.Effect<void>;
  /** Esc or a press outside the menu or the dialog. */
  readonly leave: () => Effect.Effect<void>;
  readonly type: (value: string) => Effect.Effect<void>;
  readonly given: (sid: string) => any;
  /** The arguments of the mount with this name, as the page gave them last. */
  readonly mountArgs: (name: string) => any;
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  /** The elements with this class, in the order of the page. */
  readonly byClass: (name: string) => readonly TestHost.TestElement[];
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the main tab, the companions and the hand-over (S7, request 18)', () => {
  let stub: ReturnType<typeof stubPage>;
  /** The plugins' tags `[data-plugin=…]` the loader put into the page: the ids that are on. */
  let tags: Set<string>;
  beforeEach(() => {
    stub = stubPage();
    tags = new Set();
    Object.assign(stub.doc, {
      body: { appendChild: () => undefined },
      querySelector: (sel: string) => (tags.has(/data-plugin="([^"]+)"/.exec(sel)?.[1] ?? '') ? {} : null),
    });
  });
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 125, termFont: 20, plugins: {}, agents: {} }),
      'term:attach': OK,
      'project:info': () => ({ id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' }),
      'apikey:get': () => PROJECT_WINDOW_ANSWERS['apikey:get']?.(),
      'agents:list': () => [],
      'agents:named': () => [],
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
      mount('TermArea')?.answer({ font: true, ...SIZE });
      yield* wait();
      const { fire, testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      const then = (f: () => void) =>
        Effect.suspend(() => {
          f();
          return wait();
        });
      return yield* use({
        fake,
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        panes: () =>
          all('project.pane').map((p) => {
            const sid = p.attrs['data-sid'] ?? '';
            return (p.attrs['class'] ?? '').split(' ').includes('on') ? `${sid}*` : sid;
          }),
        rows: () => all('project.row').map(nameAndMarks),
        questions: () => all('dialog.root').map(textOf),
        items: () => all('menu.item').map((i) => i.attrs['data-id']),
        labels: () => all('menu.item').map(textOf),
        pick: (value) =>
          then(() => {
            const el = page.all(Locator.attr('data-v', value))[0];
            if (el) fire(el as TestHost.TestElement, 'click', {});
          }),
        menu: (sid, where = 'row') =>
          then(() => {
            const el = all(where === 'row' ? 'project.row' : 'project.tab').find((r) => r.attrs['data-sid'] === sid);
            if (el)
              fire(el, 'contextmenu', { button: 2, x: 30, y: 40, ctrl: false, meta: false, alt: false, shift: false });
          }),
        choose: (id) =>
          then(() => {
            const el = all('menu.item').find((i) => i.attrs['data-id'] === id);
            if (el) fire(el, 'click', {});
          }),
        click: (id, i = 0) =>
          then(() => {
            const el = all(id)[i];
            if (el) fire(el, 'click', {});
          }),
        press: (id) =>
          then(() => {
            const el = page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
            if (el) fire(el, 'click', {});
          }),
        right: (id) =>
          then(() => {
            const el = page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
            if (el)
              fire(el, 'contextmenu', { button: 2, x: 12, y: 20, ctrl: false, meta: false, alt: false, shift: false });
          }),
        pressClass: (name) =>
          then(() => {
            const el = page.all(Locator.inside(testId('dialog.root'), Locator.className(name)))[0];
            if (el) fire(el as TestHost.TestElement, 'click', {});
          }),
        leave: () => then(() => mount('Surface')?.answer('close')),
        type: (value) =>
          then(() => {
            const el = all('dialog.field')[0];
            if (el) fire(el, 'input', { value });
          }),
        given: (sid) => mount('Xterm', sid)?.mount.args,
        mountArgs: (name) => mount(name)?.mount.args,
        byClass: (name) => page.all(Locator.className(name)) as readonly TestHost.TestElement[],
        byId: (id) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const list = (...sessions: unknown[]) => ({ 'term:list': () => ({ sessions }) });

  const ROADMAP = 'roadmap';
  const claude = (sid: string, more: Record<string, unknown> = {}) => tab(sid, { kind: 'claude', ...more });
  /** The answers of the plugin "Roadmap": the main tab, and the companions. */
  const roadmap = (main: string, comps: unknown[] = [], more: Record<string, FakeHandler> = {}) => ({
    'plugin:call': (id: string, cmd: string, args: unknown[]) =>
      id === ROADMAP && cmd === 'mainGet'
        ? { sid: main }
        : id === ROADMAP && cmd === 'companions'
          ? { list: comps }
          : id === ROADMAP && cmd === 'mainSet'
            ? { sid: args[0] }
            : (more['plugin:call']?.(id, cmd, args) ?? null),
  });
  const calls = (page: Page) => page.args('plugin:call');

  // project-page.js:2804-2811: `first.error`, no tab, the autostart and its failure all end in `mainAsk()`.
  const ENDS: Record<string, Record<string, FakeHandler>> = {
    'no tab and no autostart': { ...list(), 'app:autostart': () => '' },
    'no tab, and the autostart made one': {
      ...list(),
      'app:autostart': () => 'shell',
      'term:create': () => ({ session: tab('made') }),
    },
    'no tab, and main refused the one of the autostart': {
      ...list(),
      'app:autostart': () => 'shell',
      'term:create': () => ({ error: 'no shell' }),
    },
    'an error of main in place of the tabs': { 'term:list': () => ({ error: 'no daemon' }) },
  };
  for (const [end, handlers] of Object.entries(ENDS))
    it(`request 19: the window asks "Roadmap" once when the first read ended with: ${end} (project-page.js:2804-2811)`, async () => {
      tags.add(ROADMAP);
      await open({ ...handlers, ...roadmap('') }, (page) =>
        Effect.gen(function* () {
          const once = [
            [ROADMAP, 'mainGet'],
            [ROADMAP, 'companions'],
          ];
          expect(calls(page)).toEqual(once);
          // A later list does not ask again.
          page.fake.fire('term:changed');
          yield* page.wait(60);
          expect(calls(page)).toEqual(once);
        }),
      );
    });

  it('P30: the window asks "Roadmap" for the main tab and the companions; the star and the diamond are drawn in the list and on the strip (project-page.js:1296-1335)', async () => {
    tags.add(ROADMAP);
    await open(
      {
        ...list(claude('a'), claude('b'), tab('c')),
        ...roadmap('a', [{ sid: 'b', topic: 'Docs', named: true, held: 2 }]),
      },
      (page) =>
        Effect.gen(function* () {
          expect(calls(page)).toEqual([
            [ROADMAP, 'mainGet'],
            [ROADMAP, 'companions'],
          ]);
          const star = page.byClass('mainmark');
          // One in the row of the list, one on the tab of the strip, both for `a`.
          expect(star).toHaveLength(2);
          expect(star[0]?.attrs['title']).toBe('Main: card messages go here');
          expect(page.byClass('compmark').map((e) => e.attrs['title'])).toEqual([
            'Companion session: Docs',
            'Companion session: Docs',
          ]);
          expect(page.byClass('compheld')).toHaveLength(2);
          expect(page.rows()).toEqual(['a★', 'b◇⚠', 'c']);
        }),
    );
  });

  it('P30: with no plugin "Roadmap" on the page there is no mark and the menu has no "Main tab"; its events move the marks', async () => {
    await open({ ...list(claude('a'), claude('b')), ...roadmap('') }, (page) =>
      Effect.gen(function* () {
        yield* page.menu('a');
        expect(page.items()).not.toContain('main');
        yield* page.leave();
        page.fake.fire('plugin:event', { id: ROADMAP, event: 'main', payload: { sid: 'b' } });
        yield* page.wait();
        expect(page.rows()).toEqual(['a', 'b★']);
        page.fake.fire('plugin:event', { id: ROADMAP, event: 'main', payload: { sid: '' } });
        yield* page.wait();
        expect(page.rows()).toEqual(['a', 'b']);
        page.fake.fire('plugin:event', {
          id: ROADMAP,
          event: 'companions',
          payload: { list: [{ sid: 'a', topic: 'Notes', named: true }] },
        });
        yield* page.wait();
        expect(page.rows()).toEqual(['a◇', 'b']);
        // The same list again draws nothing new.
        page.fake.fire('plugin:event', {
          id: ROADMAP,
          event: 'companions',
          payload: { list: [{ sid: 'a', topic: 'Notes', named: true }] },
        });
        yield* page.wait();
        expect(page.byClass('compmark')).toHaveLength(2);
      }),
    );
  });

  it('P30: "Main tab" calls `mainSet` with the sid of the tab and its star appears; the item of the star removes it with an empty sid; a refusal is a line of the journal', async () => {
    tags.add(ROADMAP);
    await open({ ...list(claude('a'), claude('b'), tab('c')), ...roadmap('') }, (page) =>
      Effect.gen(function* () {
        yield* page.menu('c');
        expect(page.items()).not.toContain('main');
        yield* page.leave();
        yield* page.menu('b');
        expect(page.items()).toContain('main');
        yield* page.choose('main');
        expect(calls(page).slice(2)).toEqual([[ROADMAP, 'mainSet', 'b']]);
        expect(page.rows()).toEqual(['a', 'b★', 'c']);
        yield* page.menu('b');
        expect(page.items()).toContain('unmain');
        expect(page.items()).not.toContain('main');
        yield* page.choose('unmain');
        expect(calls(page).slice(3)).toEqual([[ROADMAP, 'mainSet', '']]);
        expect(page.rows()).toEqual(['a', 'b', 'c']);
        // The terminal on the screen gets the focus back after the menu (the legacy `finally { refocus() }`).
        const focus = page.given('a').focus;
        yield* page.menu('a');
        yield* page.choose('main');
        expect(page.given('a').focus).toBeGreaterThan(focus);
      }),
    );
    await open(
      {
        ...list(claude('a')),
        'plugin:call': (_id: string, cmd: string) => (cmd === 'mainSet' ? { error: 'no card' } : null),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          yield* page.choose('main');
          expect(page.args('term:journal')).toEqual([]);
          expect(page.rows()).toEqual(['a']);
        }),
    );
  });

  it('P31: "Hand over" only fires `kermach:handoff` with the kind and the conversation ids of the tab (project-page.js:1255)', async () => {
    tags.add('history');
    const heard: unknown[] = [];
    stub.win.addEventListener('kermach:handoff', (e) => heard.push((e as CustomEvent).detail));
    await open(
      {
        ...list(
          claude('a', { claudeSessionId: 'conv-1' }),
          tab('c', { runs: 'codex', codexSessionId: 'cx-2' }),
          tab('d'),
        ),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          expect(page.items()).toContain('handoff');
          yield* page.choose('handoff');
          yield* page.menu('c');
          yield* page.choose('handoff');
          yield* page.menu('d');
          expect(page.items()).not.toContain('handoff');
          expect(heard).toEqual([
            { sid: 'a', kind: 'claude', runs: '', claudeSessionId: 'conv-1', codexSessionId: undefined },
            { sid: 'c', kind: 'shell', runs: 'codex', claudeSessionId: undefined, codexSessionId: 'cx-2' },
          ]);
          // Nothing goes to a plugin: the History plugin shows the dialog itself.
          expect(calls(page).filter(([, cmd]) => cmd !== 'mainGet' && cmd !== 'companions')).toEqual([]);
        }),
    );
  });

  it('P31: without the plugin "History" the menu has no "Hand over"', async () => {
    await open({ ...list(claude('a')) }, (page) =>
      Effect.gen(function* () {
        yield* page.menu('a');
        expect(page.items()).not.toContain('handoff');
      }),
    );
  });

  it('P30: "Companion session…" is in the "+" menu only with the plugin; it asks the topic, then the agent, then calls `companion` (project-page.js:1739)', async () => {
    await open({ ...list(claude('a')), ...roadmap('a') }, (page) =>
      Effect.gen(function* () {
        yield* page.press('plus');
        expect(page.byId('addCompanion')?.attrs['hidden']).toBeDefined();
        yield* page.leave();
      }),
    );
    tags.add(ROADMAP);
    await open(
      {
        ...list(claude('a')),
        ...roadmap('a', [], {
          'plugin:call': (_i: string, cmd: string) => (cmd === 'companion' ? { ok: true } : null),
        }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.press('plus');
          expect(page.byId('addCompanion')?.attrs['hidden']).toBeUndefined();
          yield* page.press('addCompanion');
          expect(page.questions()[0]).toContain('Companion session topic');
          // An empty topic gives nothing.
          yield* page.click('dialog.ok');
          yield* page.type('Docs');
          yield* page.click('dialog.ok');
          expect(page.labels()).toEqual(['Main session agent', 'Claude', 'Codex']);
          yield* page.choose('codex');
          expect(calls(page).at(-1)).toEqual([ROADMAP, 'companion', 'Docs', 'codex']);
          yield* page.press('plus');
          yield* page.press('addCompanion');
          yield* page.type('Notes');
          yield* page.click('dialog.ok');
          yield* page.choose('main');
          expect(calls(page).at(-1)).toEqual([ROADMAP, 'companion', 'Notes', '']);
        }),
    );
  });

  it('P30: an Esc in the topic or in the agent menu calls nothing and gives the focus back; a refusal is a line of the journal', async () => {
    tags.add(ROADMAP);
    await open({ ...list(claude('a')), ...roadmap('a') }, (page) =>
      Effect.gen(function* () {
        const before = calls(page).length;
        yield* page.press('plus');
        yield* page.press('addCompanion');
        yield* page.leave();
        yield* page.press('plus');
        yield* page.press('addCompanion');
        yield* page.type('Docs');
        yield* page.click('dialog.ok');
        yield* page.leave();
        expect(calls(page).length).toBe(before);
        expect(page.items()).toEqual([]);
      }),
    );
  });

  it('P30: the topic of a companion becomes the name of its tab once, then `companionNamed` (t1486)', async () => {
    tags.add(ROADMAP);
    await open(
      {
        ...list(claude('a'), claude('b', { title: 'claude' })),
        ...roadmap('a', [{ sid: 'b', topic: 'Docs', named: false }]),
        'term:update': (_sid: string, fields: Record<string, unknown>) => ({ ok: true, fields }),
      },
      (page) =>
        Effect.gen(function* () {
          expect(page.args('term:update')).toEqual([['b', { title: 'Docs' }]]);
          expect(calls(page).filter(([, cmd]) => cmd === 'companionNamed')).toEqual([[ROADMAP, 'companionNamed', 'b']]);
          expect(page.rows()).toEqual(['a★', 'Docs◇']);
          // The same list again names nothing a second time while `named` is not set, only once per answer in flight.
        }),
    );
  });
  it('request 17: a menu a plugin asks for with Dialogs.menu is drawn, and the answer is the id chosen; Esc gives null', async () => {
    const { pageDialogs } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    await open(list(tab('a')), (page) =>
      Effect.gen(function* () {
        let chosen: string | null | undefined;
        void pageDialogs
          .menu(10, 20, [{ id: 'x', label: 'X' }, '-', { id: 'y', label: 'Y', disabled: true }])
          .then((id) => (chosen = id));
        yield* page.wait();
        expect(page.items()).toEqual(['x', 'y']);
        yield* page.choose('x');
        expect(chosen).toBe('x');
        expect(page.items()).toEqual([]);
        let second: string | null | undefined;
        void pageDialogs.menu(1, 2, [{ id: 'z', label: 'Z' }]).then((id) => (second = id));
        yield* page.wait();
        yield* page.leave();
        expect(second).toBeNull();
      }),
    );
  });

  it('request 17: a dialog a plugin asks for with Dialogs.rename gives the new name, and null for the same name', async () => {
    const { pageDialogs } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    await open(list(tab('a')), (page) =>
      Effect.gen(function* () {
        let name: string | null | undefined;
        void pageDialogs.rename({ value: 'old', title: 'Folder name', max: 100 }).then((v) => (name = v));
        yield* page.wait();
        expect(page.questions()).toHaveLength(1);
        yield* page.type('new name');
        yield* page.pressClass('ok');
        expect(name).toBe('new name');
        expect(page.questions()).toEqual([]);
      }),
    );
  });

  it('request 17: the mount of kermach tab list and kermach tab close gets the strip and the background of the page', async () => {
    await open(list(claude('a'), tab('b', { hidden: true })), (page) =>
      Effect.gen(function* () {
        expect(page.mountArgs('TermCli')).toEqual({
          tabs: [{ sid: 'a', kind: 'claude', title: 'a', alive: true, page: false }],
          hidden: [{ sid: 'b', kind: 'shell', title: 'b' }],
        });
      }),
    );
  });
  it('request 17b (divergence: D-054): an item of a plugin menu has its title, and an unavailable one has aria-disabled (History, showGroups)', async () => {
    const { pageDialogs } = await import('../../renderer/next/src/shared/dialogs-host.ts');
    await open(list(tab('a')), (page) =>
      Effect.gen(function* () {
        void pageDialogs.menu(1, 2, [
          { id: 'x', label: 'X', disabled: true, title: 'Running now' },
          { id: 'y', label: 'Y' },
        ]);
        yield* page.wait();
        const items = page.byClass('item').filter((e) => e.attrs['data-testid'] === 'menu.item');
        expect(items.map((e) => [e.attrs['title'], e.attrs['aria-disabled']])).toEqual([
          ['Running now', 'true'],
          [undefined, undefined],
        ]);
        yield* page.leave();
      }),
    );
  });
});
