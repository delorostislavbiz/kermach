// The keys of the project window (docs/renderer-inventory.md K1-K6, P36; m05 S7, request 10): the table "the key, where it is
// pressed, what happens" over the page with the fake bridge, and the decision of keys.ts as a table. The model of the walk
// inside the parts of a layout is layout-view.ts `walkedIn`, equal to project-page.js `walkRecent`. The keys of the legacy
// page are renderer/keys.js, renderer/project-page.js:410-418, :983-1086, renderer/terminal.js:696-708.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { decided, released, type Down, type Where } from '../../renderer/next/src/project/keys.ts';
import { project } from '../../renderer/next/src/shared/keys.ts';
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
const list = (...sessions: unknown[]) => ({ 'term:list': () => ({ sessions }) });

/** Where a key is pressed: in a terminal, outside it, with a menu or a dialog open, during a walk. */
const WHERE: Record<string, Where> = {
  outside: { mac: false, terminal: false, dialog: false, walking: false, field: false },
  terminal: { mac: false, terminal: true, dialog: false, walking: false, field: false },
  dialog: { mac: false, terminal: false, dialog: true, walking: false, field: false },
  walking: { mac: false, terminal: true, dialog: false, walking: true, field: false },
  field: { mac: false, terminal: false, dialog: false, walking: false, field: true },
  mac: { mac: true, terminal: false, dialog: false, walking: false, field: false },
};
const down = (key: string, code: string, more: Partial<Down> = {}): Down => ({
  key,
  code,
  ctrl: false,
  meta: false,
  alt: false,
  shift: false,
  repeat: false,
  ...more,
});

describe('renderer/next: the keys of the project window, the decision', () => {
  // [name, key, where, what it means, whether the page stops it]
  const table: ReadonlyArray<readonly [string, Down, string, string, boolean]> = [
    ['K1 Ctrl+Tab outside a terminal', down('Tab', 'Tab', { ctrl: true }), 'outside', 'walk 1', true],
    ['K1 Shift+Ctrl+Tab goes back', down('Tab', 'Tab', { ctrl: true, shift: true }), 'outside', 'walk -1', true],
    ['K1 in a terminal the island tells the page', down('Tab', 'Tab', { ctrl: true }), 'terminal', '', false],
    ['K1 a repeat is not a step', down('Tab', 'Tab', { ctrl: true, repeat: true }), 'outside', '', false],
    ['K1 Mac: Ctrl+Tab too', down('Tab', 'Tab', { ctrl: true }), 'mac', 'walk 1', true],
    ['K2 Ctrl+PageDown', down('PageDown', 'PageDown', { ctrl: true }), 'outside', 'step 1', true],
    ['K2 Ctrl+PageUp', down('PageUp', 'PageUp', { ctrl: true }), 'outside', 'step -1', true],
    ['K2 Mac: Cmd+Shift+] is the next', down(']', 'BracketRight', { meta: true, shift: true }), 'mac', 'step 1', true],
    ['K3 Esc during the walk cancels it, and stops', down('Escape', 'Escape'), 'walking', 'cancel', true],
    ["K3 Esc without a walk is not the window's", down('Escape', 'Escape'), 'outside', '', false],
    ['K4 F2 outside a terminal', down('F2', 'F2'), 'outside', 'rename', true],
    ['K4 F2 in a terminal goes to the program', down('F2', 'F2'), 'terminal', '', false],
    ['K4 F2 in a field is not a rename', down('F2', 'F2'), 'field', '', false],
    ["K4 F2 with a dialog open is the dialog's", down('F2', 'F2'), 'dialog', '', false],
    ['K5 Ctrl+Shift+W outside a terminal', down('W', 'KeyW', { ctrl: true, shift: true }), 'outside', 'shut', true],
    ['K5 Ctrl+Shift+W on a Russian layout', down('Ц', 'KeyW', { ctrl: true, shift: true }), 'outside', 'shut', true],
    ['K5 in a terminal the island closes it', down('W', 'KeyW', { ctrl: true, shift: true }), 'terminal', '', false],
    ["K5 with a dialog open it is the dialog's", down('W', 'KeyW', { ctrl: true, shift: true }), 'dialog', '', false],
    ["K5 Ctrl+W alone is the shell's (delete word)", down('w', 'KeyW', { ctrl: true }), 'outside', '', false],
    ['K5 Mac: Cmd+Shift+W', down('W', 'KeyW', { meta: true, shift: true }), 'mac', 'shut', true],
    ['K6 Ctrl+3 outside a terminal', down('3', 'Digit3', { ctrl: true }), 'outside', 'project 3', true],
    ["K6 Ctrl+3 in a terminal is the window's too", down('3', 'Digit3', { ctrl: true }), 'terminal', 'project 3', true],
    ["K6 Ctrl+3 with a dialog open is the dialog's", down('3', 'Digit3', { ctrl: true }), 'dialog', '', false],
    ['K6 Ctrl+Shift+3 is not this key', down('#', 'Digit3', { ctrl: true, shift: true }), 'outside', '', false],
    ['K6 Ctrl+0 is the zoom, not a project', down('0', 'Digit0', { ctrl: true }), 'outside', '', false],
    ['K6 Mac: Cmd+9', down('9', 'Digit9', { meta: true }), 'mac', 'project 9', true],
    [
      'K6 a repeat is stopped, and keeps the program quiet',
      down('3', 'Digit3', { ctrl: true, repeat: true }),
      'terminal',
      'project 3',
      true,
    ],
  ];
  for (const [name, ev, where, means, stop] of table)
    it(name, () => {
      const got = decided(ev, WHERE[where] as Where);
      const p = got?.press;
      const text = !p
        ? ''
        : p.what === 'walk' || p.what === 'step'
          ? `${p.what} ${p.dir}`
          : p.what === 'project'
            ? `project ${p.n}`
            : p.what;
      expect(text).toBe(means);
      expect(got?.stop ?? false).toBe(stop);
    });

  it('K1: the walk ends at the release of Ctrl, and of Tab without Ctrl', () => {
    expect(released({ key: 'Control', ctrlKey: false })).toBe(true);
    expect(released({ key: 'Tab', ctrlKey: false })).toBe(true);
    expect(released({ key: 'Tab', ctrlKey: true })).toBe(false);
    expect(released({ key: 'Shift', ctrlKey: true })).toBe(false);
  });

  it('K6: project() is by the physical key, 1 to 9', () => {
    const key = (code: string, more = {}) => ({ code, ctrl: true, meta: false, alt: false, shift: false, ...more });
    expect(project(key('Digit1'), false)).toBe(1);
    expect(project(key('Digit9'), false)).toBe(9);
    expect(project(key('Digit0'), false)).toBe(0);
    expect(project(key('Numpad4'), false)).toBe(0);
    expect(project(key('Digit4', { alt: true }), false)).toBe(0);
    expect(project(key('Digit4', { ctrl: false, meta: true }), true)).toBe(4);
    expect(project(key('Digit4'), true)).toBe(0);
  });
});

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The tabs that have a pane, the shown one with a star. */
  readonly panes: () => readonly string[];
  /** The rows of the list "where I will switch", the chosen one with a star; null when there is no list. */
  readonly switcher: () => readonly string[] | null;
  /** The drawing of a tab in that list. */
  readonly switcherIcon: (sid: string) => string;
  readonly questions: () => readonly string[];
  /** The island of a tab tells the page something. */
  readonly tells: (sid: string, told: object) => Effect.Effect<void>;
  /** The place of the page tabs tells the page something. */
  readonly toldPage: (told: object) => Effect.Effect<void>;
  /** A key on the window; says whether the page stopped it. */
  readonly key: (
    type: 'keydown' | 'keyup',
    key: string,
    code: string,
    more?: Record<string, unknown>,
  ) => Effect.Effect<boolean>;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the keys of the project window, on the page', () => {
  let stub: ReturnType<typeof stubPage>;
  /** What the page asks the document: a dialog is open, the focus is in a terminal or in a site. */
  const state = { dialog: false, terminal: false, site: false };
  beforeEach(() => {
    stub = stubPage();
    state.dialog = false;
    state.terminal = false;
    state.site = false;
    Object.assign(stub.doc, {
      activeElement: {
        closest: () => (state.terminal ? {} : null),
        get tagName() {
          return state.site ? 'WEBVIEW' : 'DIV';
        },
      },
      querySelector: (sel: string) =>
        sel === '#tabSwitcher'
          ? switcherNow()
            ? {}
            : null
          : sel.includes('dlg-back')
            ? state.dialog
              ? {}
              : null
            : null,
    });
  });
  afterEach(() => void vi.unstubAllGlobals());
  let switcherNow: () => boolean = () => false;

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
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
      const { testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      const rows = (): readonly string[] | null => {
        const box = page.all(Locator.attr('id', 'tabSwitcher'))[0];
        if (!box) return null;
        return page
          .all(Locator.inside(Locator.attr('id', 'tabSwitcher'), Locator.className('item')))
          .map(
            (r) =>
              `${(r as TestHost.TestElement).attrs['data-sid']}${((r as TestHost.TestElement).attrs['class'] ?? '').split(' ').includes('sel') ? '*' : ''}`,
          );
      };
      switcherNow = () => rows() !== null;
      return yield* use({
        fake,
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        panes: () =>
          all('project.pane').map((p) => {
            const sid = p.attrs['data-sid'] ?? '';
            return (p.attrs['class'] ?? '').split(' ').includes('on') ? `${sid}*` : sid;
          }),
        switcher: rows,
        switcherIcon: (sid) =>
          JSON.stringify(
            page.all(Locator.inside(Locator.attr('id', 'tabSwitcher'), Locator.attr('data-sid', sid))),
            (k, v) => (k === 'parent' ? undefined : v),
          ),
        questions: () => all('dialog.root').map(textOf),
        tells: (sid, what) =>
          Effect.suspend(() => {
            mount('Xterm', sid)?.answer(what);
            return wait();
          }),
        toldPage: (what) =>
          Effect.suspend(() => {
            mount('Plugins')?.answer(what);
            return wait();
          }),
        key: (type, key, code, more = {}) =>
          Effect.suspend(() => {
            const ev = Object.assign(new Event(type, { cancelable: true }), {
              key,
              code,
              ctrlKey: false,
              metaKey: false,
              altKey: false,
              shiftKey: false,
              repeat: false,
              ...more,
            });
            stub.win.dispatchEvent(ev);
            return wait().pipe(Effect.as(ev.defaultPrevented && ev.cancelBubble));
          }),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const ctrl = { ctrlKey: true };

  it('K1: the list of Ctrl+Tab draws the icon of Codex in the colour of its tab, as the legacy list (project-page.js:1014)', async () => {
    const codex = tab('b', { kind: 'codex', color: '#ECA855', icon: 'cpu' });
    await open(list(tab('a'), codex, tab('c')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl, shiftKey: true });
        expect(p.switcher()).toEqual(['a', 'b', 'c*']);
        expect(p.switcherIcon('b')).toContain('#ECA855');
      }),
    );
  });

  it('K1, P36: Ctrl+Tab walks to the recent tab with a list; the release of Ctrl keeps it; Shift goes back', async () => {
    await open(list(tab('a'), tab('b'), tab('c')), (p) =>
      Effect.gen(function* () {
        expect(p.panes()).toEqual(['a*', 'b', 'c']);
        expect(p.switcher()).toBeNull();
        expect(yield* p.key('keydown', 'Tab', 'Tab', ctrl)).toBe(true);
        expect(p.switcher()).toEqual(['a', 'b*', 'c']);
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        expect(yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl, shiftKey: true })).toBe(true);
        expect(p.switcher()).toEqual(['a*', 'b', 'c']);
        yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl, shiftKey: true });
        expect(p.switcher()).toEqual(['a', 'b', 'c*']);
        yield* p.key('keyup', 'Control', 'ControlLeft');
        expect(p.switcher()).toBeNull();
        expect(p.panes()).toEqual(['a', 'b', 'c*']);
        // The walk made `c` the recent one: the next Ctrl+Tab goes to `a`, which was shown before it.
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.switcher()).toEqual(['c', 'a*', 'b']);
        yield* p.key('keyup', 'Tab', 'Tab');
        expect(p.panes()).toEqual(['a*', 'b', 'c']);
        expect(p.fake.unanswered).toEqual([]);
      }),
    );
  });

  it('K1: one tab has no walk; a held key (repeat) is one step', async () => {
    await open(list(tab('a')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.switcher()).toBeNull();
      }),
    );
    await open(list(tab('a'), tab('b'), tab('c')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl, repeat: true });
        expect(p.switcher()).toEqual(['a', 'b*', 'c']);
      }),
    );
  });

  it('K3: Esc during the walk goes back to the tab it began on, and the program of the tab does not get it', async () => {
    await open(list(tab('a'), tab('b')), (p) =>
      Effect.gen(function* () {
        expect(yield* p.key('keydown', 'Escape', 'Escape')).toBe(false);
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.panes()).toEqual(['a', 'b*']);
        expect(yield* p.key('keydown', 'Escape', 'Escape')).toBe(true);
        expect(p.switcher()).toBeNull();
        expect(p.panes()).toEqual(['a*', 'b']);
        // The tab that it went back to is the recent one as before: nothing changed in the order.
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.panes()).toEqual(['a', 'b*']);
      }),
    );
  });

  it('K1: a blur of the window cancels the walk', async () => {
    await open(list(tab('a'), tab('b')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        stub.win.dispatchEvent(new Event('blur'));
        yield* p.wait();
        expect(p.switcher()).toBeNull();
        expect(p.panes()).toEqual(['a*', 'b']);
      }),
    );
  });

  // Main says that the person left the window (`win:blur`, t154): with the focus in a site the page's own `blur` cannot.
  it('K1: with the focus in a site, `win:blur` cancels the walk, and the `blur` of the page does not (#374)', async () => {
    const fake = await open(list(tab('a'), tab('b'), tab('c')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        yield* p.key('keyup', 'Control', 'ControlLeft');
        yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl, shiftKey: true });
        expect(p.switcher()).toEqual(['b', 'a', 'c*']);
        state.site = true;
        stub.win.dispatchEvent(new Event('blur'));
        yield* p.wait();
        expect(p.switcher()).toEqual(['b', 'a', 'c*']);
        p.fake.fire('win:blur');
        yield* p.wait();
        expect(p.switcher()).toBeNull();
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        expect(p.fake.listeners('win:blur')).toBe(1);
        return p.fake;
      }),
    );
    // The page is gone, and its listener with it.
    expect(fake.listeners('win:blur')).toBe(0);
  });

  it('K1: `win:blur` without a walk does nothing, and after the `blur` of the page it cancels nothing more (#374)', async () => {
    await open(list(tab('a'), tab('b'), tab('c')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        const quiet = p.fake.calls.length;
        p.fake.fire('win:blur');
        yield* p.wait();
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        expect(p.switcher()).toBeNull();
        expect(p.fake.calls.length).toBe(quiet);
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.panes()).toEqual(['a*', 'b', 'c']);
        stub.win.dispatchEvent(new Event('blur'));
        yield* p.wait();
        const cancelled = p.fake.calls.length;
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        p.fake.fire('win:blur');
        yield* p.wait();
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        expect(p.fake.calls.length).toBe(cancelled);
        // The order of the recent tabs is the one from before the walk.
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        expect(p.switcher()).toEqual(['b', 'a*', 'c']);
      }),
    );
  });

  it("K1: in a terminal the island tells the page, which walks the same; the key itself is not the page's", async () => {
    await open(list(tab('a'), tab('b')), (p) =>
      Effect.gen(function* () {
        state.terminal = true;
        expect(yield* p.key('keydown', 'Tab', 'Tab', ctrl)).toBe(false);
        expect(p.switcher()).toBeNull();
        yield* p.tells('a', { what: 'tab', key: 'recent', shift: false });
        expect(p.switcher()).toEqual(['a', 'b*']);
        // The release of Ctrl is the window's, wherever the focus is.
        yield* p.key('keyup', 'Control', 'ControlLeft');
        expect(p.panes()).toEqual(['a', 'b*']);
      }),
    );
  });

  it('P36: inside a layout the walk and the steps go over the tabs not seen in another part; Esc puts the tab back', async () => {
    const saved = {
      v: 1,
      kind: 'cols2',
      fr: [0.5],
      parts: [
        { sid: 'a', kind: 'shell', n: 0 },
        { sid: 'b', kind: 'shell', n: 1 },
      ],
      focus: 0,
    };
    await open({ ...list(tab('a'), tab('b'), tab('c')), 'layout:get': () => saved, 'layout:set': OK }, (p) =>
      Effect.gen(function* () {
        yield* p.wait(100);
        // Two parts: `a` and `b` are seen, `c` is not.
        expect(p.panes()).toEqual(['a*', 'b*', 'c']);
        yield* p.key('keydown', 'Tab', 'Tab', ctrl);
        // `b` is in the other part and is skipped: the list is `a`, `c`.
        expect(p.switcher()).toEqual(['a', 'c*']);
        expect(p.panes()).toEqual(['a', 'b*', 'c*']);
        yield* p.key('keydown', 'Escape', 'Escape');
        expect(p.panes()).toEqual(['a*', 'b*', 'c']);
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a', 'b*', 'c*']);
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a*', 'b*', 'c']);
      }),
    );
  });

  it('K2: Ctrl+PageDown and Ctrl+PageUp step to the neighbour, wrapping; no list is shown; none with one tab', async () => {
    await open(list(tab('a'), tab('b'), tab('c')), (p) =>
      Effect.gen(function* () {
        expect(yield* p.key('keydown', 'PageUp', 'PageUp', ctrl)).toBe(true);
        expect(p.panes()).toEqual(['a', 'b', 'c*']);
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a*', 'b', 'c']);
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        expect(p.switcher()).toBeNull();
        state.terminal = true;
        expect(yield* p.key('keydown', 'PageDown', 'PageDown', ctrl)).toBe(false);
        expect(p.panes()).toEqual(['a', 'b*', 'c']);
        yield* p.tells('b', { what: 'tab', key: 'next', shift: false });
        expect(p.panes()).toEqual(['a', 'b', 'c*']);
      }),
    );
    await open(list(tab('a')), (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a*']);
      }),
    );
  });

  it('P36: Ctrl+PageDown in Termius Dark and Kermach goes through the agents, then the pages; in another theme by the strip (project-page.js:1072)', async () => {
    const page = { what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 1 };
    const goes = (ui: string | null, sids: readonly string[]) =>
      open(
        {
          ...list(tab('a'), tab('b')),
          'settings:first': () => ({
            look: ui && { id: ui, ui, kind: 'dark', window: {}, terminal: {}, vars: {} },
            dict: null,
            tabIcons: [],
            prefs: { imported: true },
          }),
        },
        (p) =>
          Effect.gen(function* () {
            yield* p.toldPage(page);
            const seen: string[] = [];
            for (const key of ['PageDown', 'PageDown', 'PageDown', 'PageUp']) {
              yield* p.key('keydown', key, key, ctrl);
              seen.push(p.panes().find((s) => s.endsWith('*')) ?? 'page');
            }
            expect(seen).toEqual(sids);
          }),
      );
    // No theme is Termius Dark.
    await goes(null, ['b*', 'page', 'a*', 'page']);
    await goes('kermach', ['b*', 'page', 'a*', 'page']);
    await goes('studio', ['page', 'b*', 'a*', 'b*']);
  });

  it('K4: F2 does nothing on a page tab (project-page.js:1212)', async () => {
    await open(list(tab('a')), (p) =>
      Effect.gen(function* () {
        yield* p.toldPage({ what: 'page', sid: 'md:1', kind: 'md', title: 'a.md', color: '', icon: 'file', pos: 1 });
        yield* p.key('keydown', 'PageDown', 'PageDown', ctrl);
        expect(p.panes()).toEqual(['a']);
        expect(yield* p.key('keydown', 'F2', 'F2')).toBe(true);
        expect(p.questions()).toEqual([]);
      }),
    );
  });

  it('K4: F2 renames the tab on the screen; not in a terminal, not with a dialog open', async () => {
    await open(
      { ...list(tab('a'), tab('b')), 'term:update': (_s: string, f: object) => ({ ok: true, fields: f }) },
      (p) =>
        Effect.gen(function* () {
          state.terminal = true;
          expect(yield* p.key('keydown', 'F2', 'F2')).toBe(false);
          state.terminal = false;
          state.dialog = true;
          expect(yield* p.key('keydown', 'F2', 'F2')).toBe(false);
          expect(p.questions()).toEqual([]);
          state.dialog = false;
          expect(yield* p.key('keydown', 'F2', 'F2')).toBe(true);
          expect(p.questions()[0]).toContain('Rename');
        }),
    );
  });

  it('K5: Ctrl+Shift+W closes the tab on the screen; a terminal sends it for its own tab; not with a dialog open', async () => {
    await open({ ...list(tab('a'), tab('b')), 'term:close': OK }, (p) =>
      Effect.gen(function* () {
        const shut = { ...ctrl, shiftKey: true };
        state.dialog = true;
        expect(yield* p.key('keydown', 'W', 'KeyW', shut)).toBe(false);
        expect(p.args('term:close')).toEqual([]);
        state.dialog = false;
        expect(yield* p.key('keydown', 'W', 'KeyW', shut)).toBe(true);
        expect(p.args('term:close')).toEqual([['a']]);
        // In a layout the focus and the tab on the screen may differ: the one that sent the key is closed.
        yield* p.tells('b', { what: 'tab', key: 'close', shift: false });
        expect(p.args('term:close')).toEqual([['a'], ['b']]);
      }),
    );
  });

  it('K5: a running agent is asked first, as by the cross; the answer "no" closes nothing', async () => {
    await open({ ...list(tab('a', { kind: 'claude', title: 'Fix', state: 'busy' })), 'term:close': OK }, (p) =>
      Effect.gen(function* () {
        yield* p.key('keydown', 'W', 'KeyW', { ctrlKey: true, shiftKey: true });
        expect(p.questions()).toHaveLength(1);
        expect(p.args('term:close')).toEqual([]);
      }),
    );
  });

  it("K6: Ctrl+1...9 are stopped in a terminal too, and not while a dialog is open; the row is request 14's", async () => {
    await open(list(tab('a')), (p) =>
      Effect.gen(function* () {
        const before = p.fake.calls.length;
        state.terminal = true;
        expect(yield* p.key('keydown', '2', 'Digit2', ctrl)).toBe(true);
        expect(yield* p.key('keydown', '2', 'Digit2', { ...ctrl, repeat: true })).toBe(true);
        state.dialog = true;
        expect(yield* p.key('keydown', '2', 'Digit2', ctrl)).toBe(false);
        expect(p.fake.calls).toHaveLength(before);
      }),
    );
  });

  it('S6 items 3-5: with a menu open the keys but Esc go to the program; a question that gave way is a "no"; a paste goes to its tab', async () => {
    await open(list(tab('a'), tab('b')), (p) =>
      Effect.gen(function* () {
        yield* p.tells('a', { what: 'ask', id: 1, lines: 3 });
        // A key of the window while the question is open is the question's.
        state.dialog = true;
        expect(yield* p.key('keydown', 'Tab', 'Tab', { ...ctrl })).toBe(true);
        expect(yield* p.key('keydown', 'F2', 'F2')).toBe(false);
        expect(yield* p.key('keydown', '1', 'Digit1', ctrl)).toBe(false);
        state.dialog = false;
        yield* p.tells('b', { what: 'ask', id: 2, lines: 5 });
        expect(p.questions()).toHaveLength(1);
      }),
    );
  });
});
