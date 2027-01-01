// The question "Do you trust this folder?" in the Projects window (docs/divergence-register.md D-106): it follows "Add
// folder" at once, and the menu of a project gives the trust and takes it back. Main is the fake bridge here; what main answers and
// writes is test/main-domain/trust-ask.test.mts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { Locator, TestHost } from 'effect/ui/testing';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

type Handlers = Parameters<typeof openPage>[0];
type Trust = { st: string; project: string; top: string; why?: string; ask?: string };
const DIR = 'D:/work/n';
const trust = (st: string, ask = '', more: Partial<Trust> = {}): Trust => ({
  st,
  project: DIR,
  top: '',
  ...(ask && { ask }),
  ...more,
});

describe('the question about a folder in the Projects window', () => {
  let globals: ReturnType<typeof stubPage>;
  beforeEach(() => void (globals = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());

  /** Main with the project `n`: its state, and the answers it has been given. */
  const open = (
    first: Trust,
    use: (page: Page, m: { now: Trust; said: unknown[][] }) => Effect.Effect<void>,
    more: Handlers = {},
  ) => {
    const m = { now: first, said: [] as unknown[][] };
    const list = [project('a')];
    const handlers: Handlers = {
      'projects:list': () => listOf([...list]),
      'projects:pick': () => DIR,
      'projects:add': () => {
        const made = project('n', { path: DIR });
        list.push(made);
        return { project: made, added: true };
      },
      'projects:canCopy': () => false,
      'projects:isCopy': () => false,
      'projects:canHistory': () => false,
      'trust:look': () => m.now,
      'trust:answer': (...args: unknown[]) => {
        m.said.push(args);
        return (m.now = trust(args[1] ? 'yes' : 'no', 'next'));
      },
      ...more,
    };
    return openPage(handlers, (page) => use(page, m), globals);
  };
  const titles = (page: Page) => page.text(Locator.className('t'));
  const args = (page: Page, ch: string) => page.fake.calls.filter((c) => c.ch === ch).map((c) => c.args);
  const yes = (page: Page) =>
    Effect.suspend(() => {
      page
        .mounts()
        .findLast((m) => m.mount.name === 'Trusted')
        ?.answer(null);
      return page.wait(40);
    });
  const add = (page: Page) =>
    Effect.gen(function* () {
      yield* page.click('projects.add');
      yield* page.wait(40);
    });
  const LOOK = 'Color, icon and name';
  const ASK = 'Do you trust this folder?';

  it('"Add folder": the question about it at once, by the id of the project; then its colour, icon and name', async () => {
    await open(trust('ask', 'q1'), (page, m) =>
      Effect.gen(function* () {
        yield* add(page);
        expect(args(page, 'trust:look')).toEqual([['n']]);
        expect(titles(page)).toEqual([ASK]);
        expect(page.text(Locator.className('fpath'))).toEqual([DIR]);
        yield* yes(page);
        expect(m.said).toEqual([['q1', true]]);
        expect(titles(page)).toEqual([LOOK]);
      }),
    );
  });

  it('"Not now": the folder stays in the list, and its colour, icon and name are asked all the same', async () => {
    await open(trust('ask', 'q1'), (page, m) =>
      Effect.gen(function* () {
        yield* add(page);
        yield* page.click('dialog.cancel');
        yield* page.wait(40);
        expect(m.said).toEqual([['q1', false]]);
        expect(titles(page)).toEqual([LOOK]);
      }),
    );
  });

  for (const [what, state] of [
    ['a folder that is trusted already', trust('yes', 'q1')],
    ['a server that is silent: an answer changes nothing', trust('broken', '', { why: 'offline' })],
  ] as const)
    it(`"Add folder", ${what}: no question`, async () => {
      await open(state, (page) =>
        Effect.gen(function* () {
          yield* add(page);
          expect(titles(page)).toEqual([LOOK]);
        }),
      );
    });

  it('"Add folder" of a folder that is in the list already: no question, as before', async () => {
    await open(
      trust('no', 'q1'),
      (page) =>
        Effect.gen(function* () {
          yield* add(page);
          expect(titles(page)).toEqual([]);
        }),
      { 'projects:add': () => ({ project: project('a'), added: false }) },
    );
  });

  const items = (page: Page) => page.all(Locator.testId('menu.item'));
  const menu = (page: Page) =>
    Effect.suspend(() => {
      const row = page.all(Locator.testId('projects.row'))[0] as TestHost.TestElement;
      Locator.fire(row, 'contextmenu', { x: 30, y: 40, button: 2 });
      return page.wait(40);
    });
  const item = (page: Page) => items(page).find((i) => i.attrs['data-id'] === 'trust');
  const choose = (page: Page) =>
    Effect.gen(function* () {
      yield* menu(page);
      Locator.fire(item(page) as TestHost.TestElement, 'click', {});
      yield* page.wait(40);
    });

  it('the menu of a trusted project: the trust is taken back after a question that says what stops', async () => {
    await open(trust('yes', 'q1'), (page, m) =>
      Effect.gen(function* () {
        yield* choose(page);
        expect(titles(page)).toEqual(['Stop trusting this folder?']);
        expect(page.text(Locator.className('msg'))[0]).toContain('The agents and terminals in its tabs stop now');
        expect(page.text(Locator.className('msg'))[0]).toContain(DIR);
        yield* page.click('dialog.cancel');
        expect(m.said).toEqual([]);
        yield* choose(page);
        yield* page.click('dialog.ok');
        yield* page.wait(40);
        expect(m.said).toEqual([['q1', false]]);
        expect(titles(page)).toEqual([]);
        yield* menu(page);
        expect(Locator.textOf(item(page) as TestHost.TestElement)).toBe('Trust the folder…');
      }),
    );
  });

  it('the menu of a project that is not trusted: the same question as everywhere', async () => {
    await open(trust('no', 'q1'), (page, m) =>
      Effect.gen(function* () {
        yield* choose(page);
        expect(titles(page)).toEqual([ASK]);
        yield* yes(page);
        expect(m.said).toEqual([['q1', true]]);
        expect(titles(page)).toEqual([]);
        yield* menu(page);
        expect(Locator.textOf(item(page) as TestHost.TestElement)).toBe('Stop trusting the folder…');
      }),
    );
  });

  it('the menu where an answer changes nothing: the item is not there, the others are', async () => {
    await open(trust('broken', '', { why: 'offline' }), (page) =>
      Effect.gen(function* () {
        yield* menu(page);
        expect(item(page)).toBeUndefined();
        expect(items(page).length).toBeGreaterThan(4);
      }),
    );
  });

  it('the trust could not be taken back: the reason is above the list', async () => {
    await open(
      trust('yes', 'q1'),
      (page) =>
        Effect.gen(function* () {
          yield* choose(page);
          yield* page.click('dialog.ok');
          yield* page.wait(40);
          expect(page.text(Locator.testId('projects.error'))).toEqual(['the answer was not written: EACCES']);
        }),
      { 'trust:answer': () => ({ error: 'the answer was not written: EACCES' }) },
    );
  });

  it('the tabs could not be stopped: the trust is taken back, and it is said above the list', async () => {
    await open(
      trust('yes', 'q1'),
      (page) =>
        Effect.gen(function* () {
          yield* choose(page);
          yield* page.click('dialog.ok');
          yield* page.wait(40);
          expect(titles(page)).toEqual([]);
          expect(page.text(Locator.testId('projects.error'))[0]).toMatch(/not trusted any more.*could not be stopped/);
        }),
      { 'trust:answer': () => ({ ...trust('no', 'q2'), left: true }) },
    );
  });

  it('the folder is another by now: the trust stays, and the question is shown again', async () => {
    let n = 0;
    await open(
      trust('yes', 'q1'),
      (page) =>
        Effect.gen(function* () {
          yield* choose(page);
          yield* page.click('dialog.ok');
          yield* page.wait(40);
          expect(titles(page)).toEqual(['Stop trusting this folder?']);
          expect(page.text(Locator.className('msg'))[0]).toContain('nothing was written');
          yield* page.click('dialog.ok');
          yield* page.wait(40);
          expect(args(page, 'trust:answer').map(([ask]) => ask)).toEqual(['q1', 'q2']);
          expect(titles(page)).toEqual([]);
        }),
      { 'trust:answer': () => (n++ ? trust('no', 'q3') : trust('yes', 'q2')) },
    );
  });
});
