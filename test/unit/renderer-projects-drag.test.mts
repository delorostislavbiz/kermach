// Dragging in the projects window (docs/renderer-inventory.md W8, t774, t2155) on the new page: a project into a group, a
// group to another place in the column, and what the page does meanwhile. The page's own root component over the fake
// bridge; the mouse is the one of projects-page.mts. The same gestures with real presses: test/smoke/pages-list.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { Locator, type TestHost } from 'effect/ui/testing';
import { listOf, openPage, project, stubPage, type Page, type Spot } from './projects-page.mts';

const groups = [
  { id: 'g1', name: 'Clients' },
  { id: 'g2', name: 'Archive' },
  { id: 'g3', name: 'Ideas' },
];
const projects = [project('a'), project('b', { group: 'g1' }), project('c', { group: 'g2' })];

describe('renderer/next: dragging in the projects window', () => {
  let win: EventTarget;
  let doc: EventTarget;
  /** What main answers to `projects:list` now. */
  let list: ReturnType<typeof listOf>;
  beforeEach(() => {
    ({ win, doc } = stubPage());
    list = listOf(projects, { groups });
  });
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(use: (page: Page) => Effect.Effect<A>, handlers: Parameters<typeof openPage>[0] = {}) =>
    openPage(
      {
        'projects:list': () => list,
        'projects:open': () => ({ ok: true }),
        'projects:setGroup': () => ({ ok: true }),
        'projects:groupPlace': () => ({ ok: true }),
        'projects:collapse': () => ({ ok: true, collapsed: [] }),
        ...handlers,
      },
      use,
      { win, doc },
    );
  const args = (page: Page, ch: string) => page.fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
  const row = (page: Page, id: string) =>
    page.all(Locator.testId('projects.row')).find((r) => r.attrs['data-id'] === id) as TestHost.TestElement;
  const head = (page: Page, key: string) =>
    page.all(Locator.testId('projects.group')).find((r) => r.attrs['data-key'] === key) as TestHost.TestElement;
  const at = (on: TestHost.TestElement | null, x: number, y: number): Spot => ({ on, x, y });
  const classOf = (el: TestHost.TestElement | undefined) => (el?.attrs['class'] ?? '').split(' ');
  /** The names of the blocks of the list that are lit as the place of the drop. */
  const lit = (page: Page) =>
    page
      .all(Locator.className('gn'))
      .filter((name) => classOf(name.parent?.parent).includes('drop'))
      .map(Locator.textOf);
  const ghosts = (page: Page) => page.text(Locator.className('dghost'));
  const value = (page: Page) => page.one('projects.search').props['value'] ?? '';
  /** Takes a project and carries it over a heading, 40 px down. */
  const carry = (page: Page, id: string, key: string) =>
    Effect.gen(function* () {
      yield* page.mouse.down(at(row(page, id), 10, 10));
      yield* page.mouse.move(at(head(page, key), 10, 50));
    });

  it('W8: during a drag a new list is not drawn; it is drawn when the drag ends', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* carry(page, 'a', 'g2');
        const before = page.ids();
        list = listOf([...projects, project('new')], { groups });
        page.fake.fire('projects:changed');
        yield* page.wait(60);
        expect(args(page, 'projects:list')).toHaveLength(2);
        expect(page.ids()).toEqual(before);
        expect(page.text(Locator.testId('projects.total'))).toEqual(['3 projects']);
        yield* page.mouse.up(at(null, 10, 400));
        expect(page.ids()).toContain('new');
        expect(page.text(Locator.testId('projects.total'))).toEqual(['4 projects']);
        // Released over no group: the project stays where it is.
        expect(args(page, 'projects:setGroup')).toEqual([]);
      }),
    );
  });

  it('W8: Esc during a drag cancels it: the project and the search stay, and the release opens nothing', async () => {
    await open((page) =>
      Effect.gen(function* () {
        yield* page.type('name');
        yield* carry(page, 'a', 'g2');
        expect(ghosts(page)).toEqual(['Name a']);
        expect(lit(page)).toEqual(['Archive']);
        expect(yield* page.press({ key: 'Escape' })).toBe(true);
        expect(ghosts(page)).toEqual([]);
        expect(lit(page)).toEqual([]);
        expect(value(page)).toBe('name');
        yield* page.mouse.up(at(head(page, 'g2'), 10, 50));
        expect(yield* page.mouse.click(row(page, 'a'))).toBe(false);
        expect(args(page, 'projects:setGroup')).toEqual([]);
        expect(args(page, 'projects:open')).toEqual([]);
        // The next press is an ordinary one, and Esc is the search's again.
        yield* page.mouse.down(at(row(page, 'a'), 10, 10));
        yield* page.mouse.up(at(row(page, 'a'), 10, 10));
        expect(yield* page.mouse.click(row(page, 'a'))).toBe(true);
        expect(args(page, 'projects:open')).toEqual([['a']]);
        yield* page.press({ key: 'Escape' });
        expect(value(page)).toBe('');
      }),
    );
  });
});
