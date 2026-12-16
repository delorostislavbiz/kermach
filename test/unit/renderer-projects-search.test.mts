// The search, the keys, the opening of a project and the zoom of the projects window (docs/renderer-inventory.md W4, W9, W19; the
// keys of §7.1 Ctrl+K, Esc in the search, the arrows, Enter, Ctrl with plus, minus and 0) on the new page: the page's own root
// component over the fake bridge.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { Locator } from 'effect/ui/testing';
import { EMPTY, FULL, OLD } from '../../renderer/next/src/projects/frame.cases.ts';
import { nextOf, type Box } from '../../renderer/next/src/projects/keyboard.ts';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

describe('renderer/next: search, keys, opening and zoom of the projects window', () => {
  let win: EventTarget;
  let doc: EventTarget;
  beforeEach(() => {
    ({ win, doc } = stubPage());
  });
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Parameters<typeof openPage>[0], use: (page: Page) => Effect.Effect<A>) =>
    openPage(handlers, use, { win, doc });
  const opened = (page: Page) => page.fake.calls.filter((c) => c.ch === 'projects:open').map((c) => c.args);

  it('W9: a click opens the project; the second click of a double click opens nothing (t2168)', async () => {
    const handlers = {
      'projects:list': () => listOf([project('a'), project('b')]),
      'projects:open': () => ({ ok: true }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.clickRow('a', 1);
        expect(opened(page)).toEqual([['a']]);
        // The first click opened it; the row under the pointer may have changed after a redraw, so the second opens nothing.
        yield* page.clickRow('a', 2);
        expect(opened(page)).toEqual([['a']]);
        // A third quick click is a click of the same series.
        yield* page.clickRow('b', 3);
        expect(opened(page)).toEqual([['a']]);
        // The next click that is a new one opens again.
        yield* page.clickRow('b', 1);
        expect(opened(page)).toEqual([['a'], ['b']]);
      }),
    );
  });

  it('W4: the search covers names and paths in any case, shows what it found in a collapsed group, counts "N of M"', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.gen(function* () {
        expect(page.text(Locator.testId('projects.total'))).toEqual(['6 projects']);
        // By name, in any case; p4 sits in the collapsed group "Archive" and is seen all the same.
        yield* page.type('  BLOG ');
        expect(page.ids()).toEqual(['p4']);
        expect(page.text(Locator.testId('projects.total'))).toEqual(['1 of 6 found']);
        expect(page.text(Locator.testId('projects.agents'))).toEqual(['']);
        expect(page.text(Locator.testId('projects.need'))).toEqual(['']);
        expect(page.text(Locator.className('gn'))).toEqual(['Archive']);
        // By path (made from the name); the empty groups are gone while searching.
        yield* page.type('d:/work/cl');
        expect(page.ids()).toEqual(['p3']);
        expect(page.text(Locator.className('gn'))).toEqual(['Clients']);
        expect(page.text(Locator.className('gempty'))).toEqual([]);
        // The text is kept as typed.
        expect((page.one('projects.search').props as any)?.value ?? page.one('projects.search').attrs['value']).toBe(
          'd:/work/cl',
        );
      }),
    );
  });

  it('W4: nothing found: the phrase and "Clear search"; Esc and the button clear; the old themes have the phrase only', async () => {
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.gen(function* () {
        yield* page.type('zzz');
        expect(page.ids()).toEqual([]);
        expect(page.text(Locator.testId('projects.nothing'))).toEqual(['Nothing found']);
        expect(page.text(Locator.className('emptyBox'))).toHaveLength(1);
        yield* page.click('projects.nothing-clear');
        expect(page.ids()).toHaveLength(5);
        expect(page.text(Locator.testId('projects.total'))).toEqual(['6 projects']);
        yield* page.type('clinic');
        expect(page.ids()).toEqual(['p3']);
        expect(yield* page.press({ key: 'Escape' })).toBe(false);
        expect(page.ids()).toHaveLength(5);
      }),
    );
  });

  it('W4: the first run with no project has no search results to show', async () => {
    await open({ 'projects:list': () => EMPTY }, (page) =>
      Effect.gen(function* () {
        yield* page.type('x');
        expect(page.all(Locator.testId('projects.empty'))).toHaveLength(1);
        expect(page.all(Locator.testId('projects.nothing'))).toHaveLength(0);
      }),
    );
  });

  it('W9: arrows and Enter: down from the field to the first found, up from the first back; typing and Esc clear the choice', async () => {
    const handlers = { 'projects:list': () => FULL, 'projects:open': () => ({ ok: true }) };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        expect(page.selected()).toEqual([]);
        // Left and right belong to the tiles: the table lets them go.
        expect(yield* page.press({ key: 'ArrowRight' })).toBe(false);
        expect(yield* page.press({ key: 'ArrowUp' })).toBe(true);
        expect(page.selected()).toEqual([]);
        yield* page.press({ key: 'ArrowDown' });
        expect(page.selected()).toEqual(['p1']);
        yield* page.press({ key: 'ArrowDown' });
        yield* page.press({ key: 'ArrowDown' });
        expect(page.selected()).toEqual(['p2']);
        yield* page.press({ key: 'ArrowUp' });
        expect(page.selected()).toEqual(['p3']);
        expect(yield* page.press({ key: 'Enter' })).toBe(true);
        expect(page.fake.calls.filter((c) => c.ch === 'projects:open').map((c) => c.args)).toEqual([['p3']]);
        // The last row stays chosen at the end of the list.
        for (let i = 0; i < 8; i++) yield* page.press({ key: 'ArrowDown' });
        expect(page.selected()).toEqual(['p5']);
        // The first one, up: no choice, back to the field.
        yield* page.type('a');
        expect(page.selected()).toEqual([]);
        yield* page.press({ key: 'ArrowDown' });
        const first = page.selected();
        expect(first).toHaveLength(1);
        yield* page.press({ key: 'ArrowUp' });
        expect(page.selected()).toEqual([]);
        // Enter with nothing chosen does nothing and is not taken.
        expect(yield* page.press({ key: 'Enter' })).toBe(false);
        yield* page.press({ key: 'ArrowDown' });
        yield* page.press({ key: 'Escape' });
        expect(page.selected()).toEqual([]);
        // Keys with Alt, Ctrl or Meta are not the list's.
        expect(yield* page.press({ key: 'ArrowDown', ctrl: true })).toBe(false);
        expect(yield* page.press({ key: 'ArrowDown', alt: true })).toBe(false);
      }),
    );
  });

  it('W9: the chosen one survives a new list of the same project', async () => {
    let n = 0;
    await open({ 'projects:list': () => listOf([project('a', { name: `A ${n++}` }), project('b')]) }, (page) =>
      Effect.gen(function* () {
        yield* page.press({ key: 'ArrowDown' });
        yield* page.press({ key: 'ArrowDown' });
        expect(page.selected()).toEqual(['b']);
        page.fake.fire('projects:changed');
        yield* page.wait(100);
        expect(page.selected()).toEqual(['b']);
      }),
    );
  });

  it('W9: the arrows in the tiles: left and right to the neighbour, up and down by where the tiles stand (the page is not here)', async () => {
    await open(
      { 'projects:list': () => listOf([project('a'), project('b'), project('c')], { mode: 'tiles' }) },
      (page) =>
        Effect.gen(function* () {
          expect(yield* page.press({ key: 'ArrowLeft' })).toBe(false);
          yield* page.press({ key: 'ArrowDown' });
          expect(page.selected()).toEqual(['a']);
          expect(yield* page.press({ key: 'ArrowRight' })).toBe(true);
          expect(page.selected()).toEqual(['b']);
          yield* page.press({ key: 'ArrowRight' });
          yield* page.press({ key: 'ArrowRight' });
          expect(page.selected()).toEqual(['c']);
          yield* page.press({ key: 'ArrowLeft' });
          expect(page.selected()).toEqual(['b']);
        }),
    );
  });

  it('W9: the nearest tile above and below: the nearest row of the page, in it the nearest by the middle', () => {
    // Three tiles in the first row, two in the second, one in the third.
    const at = (id: string, col: number, line: number, wide = 100): Box => ({
      id,
      left: col * 110,
      right: col * 110 + wide,
      top: line * 60,
      bottom: line * 60 + 50,
    });
    const boxes = [at('a', 0, 0), at('b', 1, 0), at('c', 2, 0), at('d', 0, 1), at('e', 1, 1), at('f', 1, 2)];
    const ids = boxes.map((b) => b.id);
    expect(nextOf(ids, 'c', 'ArrowDown', boxes)).toBe('e');
    expect(nextOf(ids, 'a', 'ArrowDown', boxes)).toBe('d');
    expect(nextOf(ids, 'e', 'ArrowDown', boxes)).toBe('f');
    expect(nextOf(ids, 'f', 'ArrowDown', boxes)).toBe('f');
    expect(nextOf(ids, 'f', 'ArrowUp', boxes)).toBe('e');
    expect(nextOf(ids, 'd', 'ArrowUp', boxes)).toBe('a');
    expect(nextOf(ids, 'b', 'ArrowUp', boxes)).toBeNull();
    expect(nextOf(ids, '', 'ArrowDown', boxes)).toBe('a');
    expect(nextOf(ids, '', 'ArrowUp', boxes)).toBeNull();
    expect(nextOf(ids, 'a', 'ArrowLeft', boxes)).toBe('a');
    expect(nextOf(ids, 'a', 'ArrowRight', boxes)).toBe('b');
    expect(nextOf([], 'a', 'ArrowDown')).toBeNull();
    // A column of rows: the neighbour next in the order.
    expect(nextOf(['x', 'y'], 'x', 'ArrowDown')).toBe('y');
    expect(nextOf(['x', 'y'], 'y', 'ArrowDown')).toBe('y');
    expect(nextOf(['x', 'y'], 'x', 'ArrowUp')).toBeNull();
  });

  it('§7.1: Ctrl K goes to the search field (Cmd K on macOS); with Shift, or in a dialog, it does not', async () => {
    const handlers = { 'projects:list': () => FULL };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        expect(yield* page.press({ key: 'k', code: 'KeyK', ctrl: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: 'л', code: 'KeyK', ctrl: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: 'k', code: 'KeyK', ctrl: true, shift: true }, 'document')).toBe(false);
        expect(yield* page.press({ key: 'k', code: 'KeyK', meta: true }, 'document')).toBe(false);
        expect(yield* page.press({ key: 'k', code: 'KeyK' }, 'document')).toBe(false);
        expect(page.text(Locator.testId('projects.search-kbd'))).toEqual(['Ctrl K']);
      }),
    );
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    await open(handlers, (page) =>
      Effect.gen(function* () {
        expect(yield* page.press({ key: 'k', code: 'KeyK', meta: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: 'k', code: 'KeyK', ctrl: true }, 'document')).toBe(false);
        expect(page.text(Locator.testId('projects.search-kbd'))).toEqual(['⌘K']);
      }),
    );
  });

  it('W19: Ctrl with plus, minus and 0 change the zoom in steps, by the physical key; other keys go on', async () => {
    const zoomed = (page: Page) =>
      page.fake.calls.filter((c) => c.ch === 'settings:set').map((c) => (c.args[0] as any).uiZoom);
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.gen(function* () {
        expect(yield* page.press({ key: '=', code: 'Equal', ctrl: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: '+', code: 'NumpadAdd', ctrl: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: '-', code: 'Minus', ctrl: true }, 'document')).toBe(true);
        expect(yield* page.press({ key: '0', code: 'Digit0', ctrl: true }, 'document')).toBe(true);
        // A step goes from what the window has now: the setting changes at once, before main answers.
        expect(zoomed(page)).toEqual([110, 125, 110, 100]);
        expect(yield* page.press({ key: '=', code: 'Equal' }, 'document')).toBe(false);
        expect(yield* page.press({ key: '=', code: 'Equal', ctrl: true, alt: true }, 'document')).toBe(false);
        expect(yield* page.press({ key: 'a', code: 'KeyA', ctrl: true }, 'document')).toBe(false);
        expect(zoomed(page)).toHaveLength(4);
      }),
    );
  });

  it('the placeholder of the search follows the look from the first paint (divergence: D-040)', async () => {
    const placeholder = (page: Page) => page.one('projects.search').attrs['placeholder'];
    await open({ 'projects:list': () => FULL }, (page) =>
      Effect.sync(() => expect(placeholder(page)).toBe('Find a project or path…')),
    );
    await open(
      { 'projects:list': () => FULL, 'settings:first': () => ({ look: OLD, dict: null, tabIcons: [] }) },
      (page) => Effect.sync(() => expect(placeholder(page)).toBe('Search by name or path')),
    );
  });
});
