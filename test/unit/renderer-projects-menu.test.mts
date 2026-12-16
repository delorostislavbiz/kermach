// The menu of a project and the two ways to add one (docs/renderer-inventory.md W11, W12, W13; the menus of §7.2) on the new
// page: the page's own root component over the fake bridge. What needs a real page (the focus, the scroll, the keys while a
// dialog is open) is in test/smoke/pages-menu.cjs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { Locator, type TestHost } from 'effect/ui/testing';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

type Handlers = Parameters<typeof openPage>[0];
/** What main answers to a menu that nothing is special about: no git, not a copy, history is on. */
const PLAIN: Handlers = {
  'projects:canCopy': () => false,
  'projects:isCopy': () => false,
  'projects:canHistory': () => false,
};
/** The calls of the projects, but for the reads of the list. */
const asked = (page: Page) =>
  page.fake.calls
    .filter((c) => c.ch.startsWith('projects:') && !['projects:list', 'projects:orcaHas'].includes(c.ch))
    .map((c) => [c.ch.slice('projects:'.length), ...c.args]);
const rightClick = (page: Page, id: string, at = { x: 30, y: 40 }) =>
  Effect.suspend(() => {
    const row = page.all(Locator.testId('projects.row')).find((r) => r.attrs['data-id'] === id);
    Locator.fire(row as TestHost.TestElement, 'contextmenu', { ...at, button: 2 });
    return page.wait();
  });
const items = (page: Page) => page.all(Locator.testId('menu.item'));
const choose = (page: Page, id: string) =>
  Effect.suspend(() => {
    Locator.fire(items(page).find((i) => i.attrs['data-id'] === id) as TestHost.TestElement, 'click', {});
    return page.wait();
  });
/** The question that is open: its title, its text with the grey lines, the word of the button. */
const question = (page: Page) => [
  ...page.text(Locator.className('t')),
  ...page.text(Locator.className('msg')),
  ...page.text(Locator.testId('dialog.ok')),
];

describe('the menu of a project (m05 S5, W11)', () => {
  let globals: ReturnType<typeof stubPage>;
  beforeEach(() => void (globals = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());
  const open = <A,>(handlers: Handlers, use: (page: Page) => Effect.Effect<A>) =>
    openPage({ 'projects:list': () => listOf([project('a'), project('b')]), ...PLAIN, ...handlers }, use, globals);

  it('deleting a copy with unsaved files asks again and names them; only "Delete anyway" deletes it (t1071)', async () => {
    const files = Array.from({ length: 23 }, (_, i) => `src/file-${i + 1}.txt`);
    const handlers: Handlers = {
      'projects:isCopy': () => true,
      'projects:removeCopy': (_id: string, force: boolean) =>
        force
          ? { ok: true, branch: 'kermach/a', branchDeleted: false, stopped: 0 }
          : { error: 'The copy has unsaved changes', dirty: files },
    };
    const removals = (page: Page) => asked(page).filter(([ch]) => ch === 'removeCopy');
    await open(handlers, (page) =>
      Effect.gen(function* () {
        const toSecond = Effect.gen(function* () {
          yield* rightClick(page, 'a');
          expect(items(page).map((i) => i.attrs['data-id'])).toContain('removeCopy');
          yield* choose(page, 'removeCopy');
          expect(question(page)).toEqual([
            'Delete copy',
            'Delete the copy «Name a» from disk?' +
              "Folder: D:\\work\\a\nThe copy's tabs will be stopped. An unmerged git branch stays in the main project.",
            'Delete',
          ]);
          yield* page.click('dialog.ok');
          expect(question(page)).toEqual([
            'Delete copy',
            `The copy has unsaved changes${files.slice(0, 20).join('\n')}\n… 3`,
            'Delete anyway',
          ]);
        });
        yield* toSecond;
        yield* page.click('dialog.cancel');
        expect(removals(page)).toEqual([['removeCopy', 'a', false]]);
        yield* toSecond;
        yield* page.click('dialog.ok');
        expect(removals(page).slice(1)).toEqual([
          ['removeCopy', 'a', false],
          ['removeCopy', 'a', true],
        ]);
        // The refusal that was asked about is not an error.
        expect([page.all(Locator.testId('dialog.root')), page.text(Locator.testId('projects.error'))]).toEqual([
          [],
          [''],
        ]);
      }),
    );
  });
});
