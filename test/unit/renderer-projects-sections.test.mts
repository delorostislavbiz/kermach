// The sections and the groups of the projects window (docs/renderer-inventory.md W6, W7 and §7.2, t774, t2155, t2171) on the new
// page: the column, the list of one section, the keys of the column, the column over the list in a narrow window, collapsing,
// the menu of a group and its dialogs. The page's own root component over the fake bridge (projects-page.mts). How it looks, and the
// same on the page of 1.3.0: test/smoke/pages-list.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { Locator, type TestHost } from 'effect/ui/testing';
import { inSection, sectionNow } from '../../renderer/next/src/projects/feed.ts';
import { FULL, OLD } from '../../renderer/next/src/projects/frame.cases.ts';
import { sectionAt, sectionsOf } from '../../renderer/next/src/projects/sections.ts';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

describe('what is in a section (W6)', () => {
  const ids = (section: string, list = FULL) => inSection(list, section).map((p) => p.id);

  it('W6: a pinned project is only in "Pinned"; a project of a group that is gone has no group', () => {
    const list = { ...FULL, projects: [...FULL.projects, project('lost', { group: 'gone' })] };
    expect(ids('wait', list)).toEqual(['p1', 'p4']);
    expect(ids('pin', list)).toEqual(['p1']);
    expect(ids('g:g1', list)).toEqual(['p2', 'p3']);
    expect(ids('g:_none', list)).toEqual(['p5', 'p6', 'lost']);
    expect(ids('all', list)).toHaveLength(7);
  });

  it('W6: "Working" is a working agent, and one that has no state yet', () => {
    const list = { ...FULL, states: { p1: { done: 1 }, p2: { working: 2 } }, agents: { p1: 1, p2: 2, p3: 1 } };
    expect(ids('run', list)).toEqual(['p2', 'p3']);
  });

  it('W6: an empty "Pinned" and "No group" are in the column only when they are chosen; a group always is', () => {
    const list = listOf([project('b', { group: 'g1' })], { groups: FULL.groups });
    expect(sectionsOf(list, 'all')).toEqual(['wait', 'run', 'all', 'g:g1', 'g:g2', 'g:g3']);
    expect(sectionsOf(list, 'pin')).toEqual(['wait', 'run', 'all', 'pin', 'g:g1', 'g:g2', 'g:g3']);
    expect(sectionsOf(list, 'g:_none').at(-1)).toBe('g:_none');
  });

  it('W6: the saved section of a group that is gone, or a word nobody knows, is "All projects"', () => {
    for (const ok of ['wait', 'run', 'all', 'pin', 'g:g1', 'g:_none']) expect(sectionNow(FULL, ok)).toBe(ok);
    for (const bad of ['g:gone', 'g:', 'other', '']) expect(sectionNow(FULL, bad)).toBe('all');
  });

  it('W6: the arrows stop at the ends, Home and End go there', () => {
    const all = ['wait', 'run', 'all'];
    expect([
      sectionAt(all, 'wait', 'ArrowDown'),
      sectionAt(all, 'wait', 'ArrowUp'),
      sectionAt(all, 'all', 'ArrowDown'),
      sectionAt(all, 'all', 'Home'),
      sectionAt(all, 'wait', 'End'),
      sectionAt(all, 'wait', 'a'),
    ]).toEqual(['run', undefined, undefined, 'wait', 'all', undefined]);
  });
});

describe('renderer/next: the sections and the groups of the projects window', () => {
  let win: EventTarget;
  let doc: EventTarget;
  let wide: boolean;
  let list: ReturnType<typeof listOf>;
  beforeEach(() => {
    ({ win, doc } = stubPage());
    wide = true;
    const query = {
      get matches() {
        return wide;
      },
    };
    Object.assign(win, {
      matchMedia: () => Object.defineProperties(new EventTarget(), Object.getOwnPropertyDescriptors(query)),
    });
    list = FULL;
  });
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(use: (page: Page) => Effect.Effect<A>, handlers: Parameters<typeof openPage>[0] = {}) =>
    openPage(
      {
        'projects:list': () => list,
        'projects:section': (section: string) => ({ ok: true, section }),
        'projects:collapse': (keys: readonly string[], shut: boolean) => ({ ok: true, collapsed: shut ? keys : [] }),
        'projects:groupAdd': (name: string) => ({ group: { id: 'new', name } }),
        'projects:groupRename': (id: string, name: string) => ({ group: { id, name } }),
        'projects:groupMove': () => ({ ok: true }),
        'projects:groupRemove': () => ({ moved: 2 }),
        ...handlers,
      },
      use,
      { win, doc },
    );
  const args = (page: Page, ch: string) => page.fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
  const items = (page: Page) => page.all(Locator.testId('projects.side-item'));
  const item = (page: Page, sec: string) =>
    items(page).find((r) => r.attrs['data-sec'] === sec) as TestHost.TestElement;
  const chosen = (page: Page) =>
    items(page).flatMap((r) => (r.attrs['aria-selected'] === 'true' ? r.attrs['data-sec'] : []));
  const stop = (page: Page) => items(page).flatMap((r) => (r.attrs['tabindex'] === '0' ? r.attrs['data-sec'] : []));
  const key = (page: Page, sec: string, name: string, more: Record<string, boolean> = {}) =>
    Effect.suspend(() => {
      Locator.fire(item(page, sec), 'keydown', {
        key: name,
        code: name,
        ctrl: false,
        meta: false,
        alt: false,
        shift: false,
        repeat: false,
        composing: false,
        defaultPrevented: false,
        ...more,
      });
      return page.wait();
    });
  const press = (page: Page, testid: string) => page.mouse.click(page.one(testid));
  const total = (page: Page) => page.text(Locator.testId('projects.total'))[0];
  const expanded = (page: Page) => page.one('projects.side-open').attrs['aria-expanded'];
  const head = (page: Page, k: string) =>
    page.all(Locator.testId('projects.group')).find((r) => r.attrs['data-key'] === k) as TestHost.TestElement;
  const heads = (page: Page) => page.all(Locator.testId('projects.group')).length;
  const classOf = (el: TestHost.TestElement) => (el.attrs['class'] ?? '').split(' ');
  const right = (page: Page, on: TestHost.TestElement) =>
    Effect.suspend(() => {
      Locator.fire(on, 'contextmenu', { button: 2, x: 30, y: 40, ctrl: false, meta: false, alt: false, shift: false });
      return page.wait();
    });
  /** The items of the open menu, and a click on one of them. */
  const menu = (page: Page) => page.text(Locator.className('item'));
  const pick = (page: Page, label: string) =>
    page.mouse.click(
      page.all(Locator.className('item')).find((i) => Locator.textOf(i).includes(label)) as TestHost.TestElement,
    );
  const dialog = (page: Page) => page.all(Locator.className('dlg'));

  it('W6: the column has every section with how many projects it has; what waits in a group has a dot', async () => {
    await open((page) =>
      Effect.gen(function* () {
        expect(
          items(page).map((r) => [r.attrs['data-sec'], ...r.children.map(Locator.textOf)].join(' ').trim()),
        ).toEqual([
          'wait  Waiting for reply 2',
          'run  Working 1',
          'all  All projects 6',
          'pin  Pinned 1',
          'g:g1  Clients 2 ⋯',
          'g:g2  Archive  1 ⋯',
          'g:g3  Ideas 0 ⋯',
          'g:_none  No group 2',
        ]);
        expect(item(page, 'g:g1').attrs['title']).toBe('Clients · 1 agent');
        expect(item(page, 'wait').attrs['title']).toBe('Waiting for reply');
        expect(chosen(page)).toEqual(['all']);
        yield* page.wait();
      }),
    );
  });

  it('W6: a section shows its projects without headings, is told to main, and stays when the list comes again', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* page.mouse.click(item(page, 'g:g1'));
        expect(args(page, 'projects:section')).toEqual([['g:g1']]);
        expect(page.ids()).toEqual(['p3', 'p2']);
        expect(heads(page)).toBe(0);
        expect(total(page)).toBe('2 projects');
        expect(page.one('projects.fold').attrs['hidden']).toBe('');
        // The same one again says nothing.
        yield* page.mouse.click(item(page, 'g:g1'));
        expect(args(page, 'projects:section')).toHaveLength(1);
        // Main's answer still has the section of the start: the window's own choice counts.
        page.fake.fire('projects:changed');
        yield* page.wait(60);
        expect(chosen(page)).toEqual(['g:g1']);
      }),
    );
  });

  it('W6: the saved section opens with the window, and the older themes have no column', async () => {
    list = { ...FULL, section: 'pin' };
    await open((page) =>
      Effect.sync(() => {
        expect(chosen(page)).toEqual(['pin']);
        expect(page.ids()).toEqual(['p1']);
      }),
    );
    const first = { look: OLD, dict: null, tabIcons: [] };
    await open(
      (page) =>
        Effect.sync(() => {
          expect(items(page)).toHaveLength(0);
          expect(page.ids()).toHaveLength(5);
          expect(page.one('projects.new-group').parent?.attrs['id']).toBe('count');
        }),
      { 'settings:first': () => first },
    );
  });

  it('W6: the column is emptied when an older look takes it away (divergence: D-044)', async () => {
    let look: typeof OLD | null = null;
    await open(
      (page) =>
        Effect.gen(function* () {
          expect(items(page).length).toBeGreaterThan(3);
          look = OLD;
          page.fake.fire('settings:changed', { uiZoom: 100, plugins: {}, agents: {} });
          yield* page.wait(100);
          expect(page.one('projects.new-group').parent?.attrs['id']).toBe('count');
          expect(items(page)).toHaveLength(0);
          expect(page.text(Locator.testId('projects.side')).join('')).toBe('');
        }),
      { 'settings:first': () => ({ look, dict: null, tabIcons: [] }) },
    );
  });

  it('W6: a search is over all the projects and keeps the section; a section chosen then ends the search', async () => {
    list = { ...FULL, section: 'g:g1' };
    await open((page) =>
      Effect.gen(function* () {
        yield* page.type('p');
        expect(chosen(page)).toEqual([]);
        expect(stop(page)).toEqual(['all']);
        expect(page.ids()).toContain('p6');
        expect(Locator.textOf(item(page, 'all'))).toContain('6');
        yield* page.mouse.click(item(page, 'g:g1'));
        expect(page.one('projects.search').props['value']).toBe('');
        expect(page.ids()).toEqual(['p3', 'p2']);
      }),
    );
  });

  it('W6: an empty section says what comes there, and its button goes to "All projects"', async () => {
    list = { ...FULL, section: 'g:g3' };
    await open((page) =>
      Effect.gen(function* () {
        expect(page.text(Locator.testId('projects.side-empty')).join()).toContain('This group has no projects');
        yield* press(page, 'projects.side-all');
        expect(args(page, 'projects:section')).toEqual([['all']]);
        expect(page.ids()).toHaveLength(5);
      }),
    );
  });

  it('W6: the keys of the column: the arrows move what Tab goes to, Enter and Space choose, Ctrl is not its own', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* key(page, 'all', 'ArrowDown');
        expect(stop(page)).toEqual(['pin']);
        expect(chosen(page)).toEqual(['all']);
        yield* key(page, 'pin', 'End', { ctrl: true });
        expect(stop(page)).toEqual(['pin']);
        yield* key(page, 'pin', 'End');
        expect(stop(page)).toEqual(['g:_none']);
        yield* key(page, 'g:_none', 'ArrowDown');
        expect(stop(page)).toEqual(['g:_none']);
        // A new drawing takes Tab back to the chosen section.
        page.fake.fire('projects:changed');
        yield* page.wait(60);
        expect(stop(page)).toEqual(['all']);
        yield* key(page, 'pin', 'Enter');
        yield* key(page, 'wait', ' ');
        expect(args(page, 'projects:section')).toEqual([['pin'], ['wait']]);
      }),
    );
  });

  it('W6: in a narrow window the column opens over the list; a choice, Esc, a press outside and a wide window close it', async () => {
    wide = false;
    await open((page) =>
      Effect.gen(function* () {
        expect(expanded(page)).toBeUndefined();
        yield* press(page, 'projects.side-open');
        expect(expanded(page)).toBe('true');
        yield* page.mouse.click(item(page, 'pin'));
        expect(expanded(page)).toBe('false');
        yield* page.type('p');
        yield* press(page, 'projects.side-open');
        expect(yield* page.press({ key: 'Escape' })).toBe(true);
        expect(expanded(page)).toBe('false');
        expect(page.one('projects.search').props['value']).toBe('p');
        yield* press(page, 'projects.side-open');
        yield* page.mouse.down({ on: item(page, 'pin'), x: 5, y: 5 });
        yield* page.mouse.up({ on: item(page, 'pin'), x: 5, y: 5 });
        expect(expanded(page)).toBe('true');
        yield* page.mouse.down({ on: page.one('projects.list'), x: 5, y: 5 });
        yield* page.mouse.up({ on: page.one('projects.list'), x: 5, y: 5 });
        expect(expanded(page)).toBe('false');
        yield* press(page, 'projects.side-open');
        wide = true;
        win.dispatchEvent(new Event('resize'));
        yield* page.wait();
        expect(expanded(page)).toBe('false');
        // Beside the list there is nothing to open.
        yield* press(page, 'projects.side-open');
        expect(expanded(page)).toBe('false');
      }),
    );
  });

  it('W7: a click on a heading collapses and turns its arrow once; it is not asked for the list again', async () => {
    await open((page) =>
      Effect.gen(function* () {
        expect(head(page, 'g1').attrs['title']).toBe('Minimize');
        expect(head(page, 'g2').attrs['title']).toBe('Maximize');
        yield* page.mouse.click(head(page, 'g1'));
        expect(args(page, 'projects:collapse')).toEqual([[['g1'], true]]);
        expect(classOf(head(page, 'g1'))).toEqual(expect.arrayContaining(['shut', 'turn']));
        expect(args(page, 'projects:list')).toHaveLength(1);
        page.fake.fire('projects:changed');
        yield* page.wait(60);
        expect(classOf(head(page, 'g1'))).toContain('shut');
        expect(classOf(head(page, 'g1'))).not.toContain('turn');
      }),
    );
  });

  it('W7: "Collapse unpinned" takes every group and "No group", then says "Expand all"; a search holds it', async () => {
    await open((page) =>
      Effect.gen(function* () {
        const fold = () => page.one('projects.fold');
        expect(Locator.textOf(fold())).toContain('Collapse unpinned');
        expect(fold().attrs['data-all-shut']).toBe('');
        yield* press(page, 'projects.fold');
        expect(page.ids()).toEqual(['p1']);
        expect(Locator.textOf(fold())).toContain('Expand all');
        expect(fold().attrs['data-all-shut']).toBe('1');
        yield* press(page, 'projects.fold');
        const all = ['g1', 'g2', 'g3', '_none'];
        expect(args(page, 'projects:collapse')).toEqual([
          [all, true],
          [all, false],
        ]);
        yield* page.type('clinic');
        expect(fold().attrs['title']).toContain('while searching');
        // A heading does not collapse then (the click itself: pages-list.cjs), and does not say that it would.
        expect(head(page, 'g1').attrs['title']).toBeUndefined();
      }),
    );
  });

  it('W7: "New group" asks for the name; an empty answer makes nothing', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* press(page, 'projects.new-group');
        expect(dialog(page)).toHaveLength(1);
        const field = () =>
          page.all(Locator.className('dlg')).flatMap((d) => {
            const found: TestHost.TestElement[] = [];
            const walk = (el: TestHost.TestElement): void => {
              if (el.tag === 'input') found.push(el);
              for (const c of el.children) if (c._tag === 'Element') walk(c);
            };
            walk(d);
            return found;
          })[0] as TestHost.TestElement;
        Locator.fire(field(), 'input', { value: 'Drafts' });
        yield* page.wait();
        yield* page.mouse.click(page.one('dialog.ok'));
        expect(args(page, 'projects:groupAdd')).toEqual([['Drafts']]);
        expect(dialog(page)).toHaveLength(0);
        yield* press(page, 'projects.new-group');
        yield* page.mouse.click(page.one('dialog.cancel'));
        expect(args(page, 'projects:groupAdd')).toHaveLength(1);
      }),
    );
  });

  it('§7.2: the menu of a group: up and down only where there is a place; "No group" and "Pinned" have none', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* right(page, head(page, 'g1'));
        expect(menu(page)).toEqual(['Rename', 'Move down', 'Delete group']);
        yield* pick(page, 'Move down');
        expect(args(page, 'projects:groupMove')).toEqual([['g1', 1]]);
        yield* right(page, item(page, 'g:g2'));
        expect(menu(page)).toEqual(['Rename', 'Move up', 'Move down', 'Delete group']);
        yield* pick(page, 'Move up');
        expect(args(page, 'projects:groupMove').at(-1)).toEqual(['g2', -1]);
        yield* page.mouse.click(page.all(Locator.testId('projects.side-more'))[2] as TestHost.TestElement);
        expect(menu(page)).toEqual(['Rename', 'Move up', 'Delete group']);
        // The button is in the row, and the row was not chosen by it.
        expect(args(page, 'projects:section')).toEqual([]);
        yield* pick(page, 'Rename');
        expect(dialog(page)).toHaveLength(1);
        yield* page.mouse.click(page.one('dialog.cancel'));
        yield* right(page, head(page, '_none'));
        yield* right(page, item(page, 'g:_none'));
        yield* right(page, item(page, 'pin'));
        yield* key(page, 'g:_none', 'F10', { shift: true });
        expect(menu(page)).toEqual([]);
        yield* key(page, 'g:g1', 'F10', { shift: true });
        expect(menu(page)).toHaveLength(3);
      }),
    );
  });

  it('§7.2: deleting a group asks first and says how many projects stay; a refusal of main is said', async () => {
    let answer: unknown = { error: 'no such group' };
    await open(
      (page) =>
        Effect.gen(function* () {
          yield* right(page, head(page, 'g1'));
          yield* pick(page, 'Delete group');
          expect(dialog(page).map(Locator.textOf).join()).toContain('Projects stay in the list, under “No group”: 2.');
          yield* page.mouse.click(page.one('dialog.cancel'));
          expect(args(page, 'projects:groupRemove')).toEqual([]);
          yield* right(page, head(page, 'g1'));
          yield* pick(page, 'Delete group');
          yield* page.mouse.click(page.one('dialog.ok'));
          expect(args(page, 'projects:groupRemove')).toEqual([['g1']]);
          expect(page.text(Locator.testId('projects.error')).join()).toContain('no such group');
          // The next menu takes the error away.
          answer = { moved: 0 };
          yield* right(page, head(page, 'g3'));
          expect(page.text(Locator.testId('projects.error')).join()).toBe('');
          yield* pick(page, 'Delete group');
          expect(dialog(page).map(Locator.textOf).join()).toContain('The group has no projects.');
        }),
      { 'projects:groupRemove': () => answer },
    );
  });
});
