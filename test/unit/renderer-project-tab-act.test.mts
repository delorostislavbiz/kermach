// The menu of a tab and what it does on the new project page (docs/renderer-inventory.md P17, P18, P21, P32; m05 S7,
// request 7), over the fake bridge, against renderer/project-page.js `tabMenu`, `closeTab`, `renameTab`, `update` and
// `ctxAsk`. The items of the menu themselves are compared with the legacy ones in renderer-project-tab-menu.test.mts.
// The whole of it with a live daemon is test/smoke/term-next.cjs.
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

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The tabs that have a pane, the shown one with a star. */
  readonly panes: () => readonly string[];
  /** The text of each row of the list. */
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
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the menu of a tab (S7, request 7)', () => {
  let stub: ReturnType<typeof stubPage>;
  beforeEach(() => void (stub = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());
  stub;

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
        rows: () => all('project.row').map((r) => textOf(r)),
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
        byId: (id) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined,
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };
  const list = (...sessions: unknown[]) => ({ 'term:list': () => ({ sessions }) });

  it('P17, N1, P11: a right click on a row or a tab, and "…" over the terminal, open the menu of that tab; Esc gives the focus back', async () => {
    await open(list(tab('a'), tab('b', { kind: 'claude' })), (page) =>
      Effect.gen(function* () {
        yield* page.menu('a');
        expect(page.items()).toEqual(['look', 'rename', 'hide', 'close']);
        const focus = page.given('a').focus;
        yield* page.leave();
        expect(page.items()).toEqual([]);
        expect(page.given('a').focus).toBe(focus + 1);
        yield* page.menu('b', 'tab');
        expect(page.items()).toEqual(['look', 'rename', 'hide', 'warm', 'ctx', 'close']);
        yield* page.leave();
        // "…" is the menu of the tab on the screen, and stays pressed while it is open (project-page.js:2165).
        yield* page.press('tabMore');
        expect(page.items()).toEqual(['look', 'rename', 'hide', 'close']);
        expect(page.byId('tabMore')?.attrs['class']).toBe('open');
        yield* page.leave();
        expect(page.byId('tabMore')?.attrs['class'] ?? '').toBe('');
        expect(page.panes()).toEqual(['a*', 'b']);
      }),
    );
  });

  it('P18: a shell closes without a question, from the menu and by its cross; the cross does not show it', async () => {
    await open({ ...list(tab('a'), tab('b'), tab('c')), 'term:close': OK }, (page) =>
      Effect.gen(function* () {
        yield* page.menu('a');
        yield* page.choose('close');
        expect(page.questions()).toEqual([]);
        expect(page.args('term:close')).toEqual([['a']]);
        expect(page.panes()).toEqual(['b*', 'c']);
        // The cross of the row of c: it goes, and b stays on the screen; main is not asked to show anything, and the
        // terminal does not get the focus back, as after the cross on the legacy page.
        const focus = page.given('b').focus;
        yield* page.click('project.tab-close', 1);
        expect(page.given('b').focus).toBe(focus);
        expect(page.args('term:close')).toEqual([['a'], ['c']]);
        expect(page.panes()).toEqual(['b*']);
        expect(page.args('term:show')).toEqual([]);
      }),
    );
  });

  it('P18: a live Claude asks before it is closed; "Cancel" keeps it (project-page.js:1101)', async () => {
    await open({ ...list(tab('a', { kind: 'claude', title: 'Fix' }), tab('b')), 'term:close': OK }, (page) =>
      Effect.gen(function* () {
        yield* page.click('project.tab-close', 0);
        const [words] = page.questions();
        expect(words).toContain('Close terminal');
        expect(words).toContain('Close “Fix”? Claude is still running and will stop.');
        expect(words).toContain('The conversation stays in Claude Code history (claude --resume).');
        yield* page.click('dialog.cancel');
        expect(page.args('term:close')).toEqual([]);
        expect(page.panes()).toEqual(['a*', 'b']);
        yield* page.click('project.tab-close', 0);
        yield* page.click('dialog.ok');
        expect(page.args('term:close')).toEqual([['a']]);
        expect(page.panes()).toEqual(['b*']);
      }),
    );
  });

  it('P18: until main answers the close, a list and the end of its program do not bring the tab back; a refusal keeps it, with the words', async () => {
    let answer: (value: unknown) => void = () => {};
    let sessions = [tab('a'), tab('b')];
    await open(
      {
        'term:list': () => ({ sessions }),
        'term:close': () => new Promise((r) => (answer = r)),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('b');
          yield* page.choose('close');
          expect(page.args('term:close')).toEqual([['b']]);
          sessions = [tab('a'), tab('b', { title: 'new' })];
          page.fake.fire('term:changed');
          page.fake.fire('term:exit', 'b', 0, '');
          yield* page.wait(300);
          expect(page.rows()).toEqual(['a', 'b']);
          expect(page.given('b').notice).toBe('');
          answer({ error: 'no link to the daemon' });
          yield* page.wait();
          expect(page.panes()).toEqual(['a*', 'b']);
          expect(page.given('b').notice).toBe('no link to the daemon');
          page.fake.fire('term:changed');
          yield* page.wait(300);
          expect(page.rows()).toEqual(['a', 'new']);
        }),
    );
  });

  it('P21: "Rename" sends nothing for the same name; a new one goes to main, and its answer is on the tab at once', async () => {
    await open(
      {
        ...list(tab('a')),
        'term:update': (_sid: string, fields: Record<string, unknown>) => ({
          ok: true,
          fields: { ...fields, title: 'Shop' },
        }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          yield* page.choose('rename');
          expect(page.questions()[0]).toContain('Rename');
          yield* page.click('dialog.ok');
          expect(page.args('term:update')).toEqual([]);
          yield* page.menu('a');
          yield* page.choose('rename');
          yield* page.type('shop ');
          yield* page.click('dialog.ok');
          expect(page.args('term:update')).toEqual([['a', { title: 'shop' }]]);
          expect(page.rows()).toEqual(['Shop']);
        }),
    );
  });

  it('P17: "Colour and icon" sends the colour and the icon; a refusal is written in the tab (project-page.js:1089)', async () => {
    await open(
      { ...list(tab('a', { color: '#2091F6', icon: 'terminal' })), 'term:update': () => ({ error: 'gone' }) },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          yield* page.choose('look');
          expect(page.questions()).toHaveLength(1);
          yield* page.click('dialog.ok');
          expect(page.args('term:update')).toEqual([['a', { color: '#2091F6', icon: 'terminal' }]]);
          expect(page.given('a').notice).toBe('gone');
        }),
    );
  });

  it('P17: the warm-up is switched and drawn at once; "Hide to background" asks main; a refusal goes to the journal', async () => {
    await open(
      {
        ...list(tab('a', { kind: 'claude' })),
        'term:warm': OK,
        'term:hide': () => ({ error: 'busy' }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          yield* page.choose('warm');
          expect(page.args('term:warm')).toEqual([['a', true]]);
          // Drawn at once, before the next list: the item says "turn off" now (project-page.js:1252).
          yield* page.menu('a');
          expect(page.labels()).toContain('Cache warm-up: turn off');
          yield* page.leave();
          yield* page.menu('a');
          yield* page.choose('hide');
          expect(page.args('term:hide')).toEqual([['a']]);
          expect(page.args('term:log').at(-1)).toEqual(['вкладка не спрятана: busy']);
          expect(page.panes()).toEqual(['a*']);
        }),
    );
  });

  it('P32: "Context window…" saves the window of the tab, and with "Save and restart" restarts it at the size of the area', async () => {
    await open(
      {
        ...list(tab('a', { kind: 'claude', title: 'Fix', ctxWin: '', ctxRun: '' })),
        'term:ctxDefault': () => ({ value: 200000 }),
        'term:ctxWin': (_sid: string, value: string) => ({ ok: true, ctxWin: value, ctxRun: '' }),
        'term:restart': OK,
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.menu('a');
          yield* page.choose('ctx');
          expect(page.args('term:ctxDefault')).toEqual([[]]);
          const [words] = page.questions();
          expect(words).toContain('Context window — Fix');
          expect(words).toContain('Same as others (200K)');
          yield* page.pressClass('ok');
          // The same window as before: nothing is sent.
          expect(page.args('term:ctxWin')).toEqual([]);
          yield* page.menu('a');
          yield* page.choose('ctx');
          yield* page.pick('400000');
          expect(page.questions()[0]).toContain('Becomes 400K after the tab restarts.');
          yield* page.pressClass('restart');
          expect(page.args('term:ctxWin')).toEqual([['a', '400000']]);
          // The tab has no terminal open on the page here: the size of a terminal in the area of the panes.
          expect(page.args('term:restart')).toEqual([['a', 120, 40]]);
          expect(page.args('term:log').at(-1)).toEqual(['вкладка a перезапущена с окном контекста 400000']);
          expect(page.questions()).toEqual([]);
          yield* page.menu('a');
          expect(page.labels()).toContain('Context window: 400K…');
          yield* page.leave();
        }),
    );
  });

  it('P32: "Save and restart" restarts the tab at the size of its own terminal (project-page.js:1291)', async () => {
    const off = offerScreen('a', async () => ({
      cols: 101,
      rows: 33,
      type: 'normal',
      baseY: 0,
      viewportY: 0,
      length: 0,
      cursor: [0, 0],
      lines: [],
    }));
    try {
      await open(
        {
          ...list(tab('a', { kind: 'claude', title: 'Fix', ctxWin: '', ctxRun: '' })),
          'term:ctxDefault': () => ({ value: 200000 }),
          'term:ctxWin': (_sid: string, value: string) => ({ ok: true, ctxWin: value, ctxRun: '' }),
          'term:restart': OK,
        },
        (page) =>
          Effect.gen(function* () {
            yield* page.menu('a');
            yield* page.choose('ctx');
            yield* page.pick('400000');
            yield* page.pressClass('restart');
            yield* page.wait();
            expect(page.args('term:restart')).toEqual([['a', 101, 33]]);
          }),
      );
    } finally {
      off();
    }
  });

  it('P4, N8: a right click on the head of the left panel has "Turn on change history" while it can be turned on (project-page.js:1359)', async () => {
    let can: unknown = false;
    await open({ ...list(tab('a')), 'projects:canHistory': () => can }, (page) =>
      Effect.gen(function* () {
        const focus = page.given('a').focus;
        yield* page.right('sideHead');
        expect(page.args('projects:canHistory')).toEqual([['p1']]);
        expect(page.items()).toEqual([]);
        expect(page.given('a').focus).toBe(focus + 1);
        can = { git: true };
        yield* page.right('sideHead');
        expect(page.items()).toEqual(['history']);
        expect(page.labels()).toEqual(['Turn on change history']);
        yield* page.choose('history');
        expect(page.items()).toEqual([]);
        expect(page.questions()[0]).toContain('Turn on change history');
        yield* page.click('dialog.cancel');
        expect(page.questions()).toEqual([]);
        yield* page.right('sideHead');
        yield* page.leave();
        expect(page.items()).toEqual([]);
        expect(page.given('a').focus).toBe(focus + 3);
      }),
    );
  });

  it('P33: the question from the head of the panel is the one of the Projects window, and turns the history on', async () => {
    await open(
      {
        ...list(tab('a')),
        'projects:canHistory': () => ({ git: false }),
        'projects:enableHistory': () => ({ ok: true, files: 3, n: 1, own: false }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.right('sideHead');
          yield* page.choose('history');
          const [words] = page.questions();
          expect(words).toContain('Keep change history in “Shop”?');
          yield* page.click('dialog.ok');
          expect(page.args('projects:enableHistory')).toEqual([['p1']]);
          expect(page.args('term:log')).toContainEqual(['история изменений включена из окна проекта']);
        }),
    );
  });
  it('P33: from the head of the panel main is asked once; the question takes the answer of the menu (project-page.js:1361)', async () => {
    const answers: unknown[] = [{ git: true }, { git: false }];
    await open({ ...list(tab('a')), 'projects:canHistory': () => answers.shift() ?? false }, (page) =>
      Effect.gen(function* () {
        yield* page.right('sideHead');
        yield* page.choose('history');
        expect(page.args('projects:canHistory')).toEqual([['p1']]);
        const [words] = page.questions();
        expect(words).toContain('The project has its own git.');
      }),
    );
  });
});
