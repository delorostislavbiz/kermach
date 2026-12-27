// The menu of a project and the two ways to add one (docs/renderer-inventory.md W11, W12, W13; the menus of §7.2) on the new
// page: the page's own root component over the fake bridge. What needs a real page (the focus, the scroll, the keys while a
// dialog is open) is in test/smoke/pages-menu.cjs.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import * as cases from '../../renderer/next/src/projects/menu.cases.ts';
import { listOf, openPage, project, stubPage, type Page } from './projects-page.mts';

type Handlers = Parameters<typeof openPage>[0];
/** A look of the older list. */
const LOOK = { id: 'old', kind: 'light', ui: 'old', window: {}, terminal: {}, vars: {} };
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
/** The shapes of the icon 'check'. */
const TICK = 'M5 12l5 5 9-10|';
const choose = (page: Page, id: string) =>
  Effect.suspend(() => {
    Locator.fire(items(page).find((i) => i.attrs['data-id'] === id) as TestHost.TestElement, 'click', {});
    return page.wait();
  });
const input = (page: Page, id: string, value: string) =>
  Effect.suspend(() => {
    Locator.fire(page.one(id), 'input', { value, composing: false, inputType: 'insertText' });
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

  it('W11: deleting a copy with unsaved files asks again and names them; only "Delete anyway" deletes it (t1071)', async () => {
    const files = Array.from({ length: 23 }, (_, i) => `src/file-${i + 1}.txt`);
    const handlers: Handlers = {
      'projects:isCopy': () => true,
      'projects:removeCopy': (_id: string, force: boolean) =>
        force
          ? { ok: true, branch: 'kermach/a', branchDeleted: false, stopped: 0 }
          : { error: 'The copy has unsaved changes', dirty: files },
    };
    const removals = (page: Page) => asked(page).filter(([ch]) => ch === 'removeCopy');
    // The steps with their times: the case has 5000 ms, and a run that is stuck says where (#256) before the limit does.
    const t0 = Date.now();
    const steps: string[] = [];
    const note = (name: string): void => void steps.push(`${name} at ${Date.now() - t0} ms`);
    const mark = (name: string) => Effect.sync(() => note(name));
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const stuck = new Promise<never>((_, fail) => {
      watchdog = setTimeout(
        () => fail(new Error(`W11 is stuck after ${Date.now() - t0} ms; the steps so far: ${steps.join('; ')}`)),
        4800,
      );
    });
    const run = open(handlers, (page) =>
      Effect.gen(function* () {
        yield* mark('opened');
        const toSecond = Effect.gen(function* () {
          yield* mark('toSecond starts');
          yield* rightClick(page, 'a');
          yield* mark('right click done');
          expect(items(page).map((i) => i.attrs['data-id'])).toContain('removeCopy');
          yield* choose(page, 'removeCopy');
          yield* mark('removeCopy chosen');
          expect(question(page)).toEqual([
            'Delete copy',
            'Delete the copy «Name a» from disk?' +
              "Folder: D:\\work\\a\nThe copy's tabs will be stopped. An unmerged git branch stays in the main project.",
            'Delete',
          ]);
          yield* page.click('dialog.ok');
          yield* mark('first Delete clicked');
          expect(question(page)).toEqual([
            'Delete copy',
            `The copy has unsaved changes${files.slice(0, 20).join('\n')}\n… 3`,
            'Delete anyway',
          ]);
        });
        yield* toSecond;
        yield* mark('second question seen');
        yield* page.click('dialog.cancel');
        yield* mark('cancelled');
        expect(removals(page)).toEqual([['removeCopy', 'a', false]]);
        yield* toSecond;
        yield* page.click('dialog.ok');
        yield* mark('Delete anyway clicked');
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
    try {
      await Promise.race([run, stuck]);
    } finally {
      clearTimeout(watchdog);
    }
  });

  const old: Handlers = { 'settings:first': () => ({ look: LOOK, dict: null, tabIcons: [] }) };
  const GIT: Handlers = {
    'projects:canCopy': () => true,
    'projects:isCopy': () => true,
    'projects:canHistory': () => ({ git: false }),
  };
  /** The menu as it is drawn: the captions, the lines, the items. */
  const drawn = (page: Page) =>
    page
      .all(Locator.className('dlg-menu'))
      .flatMap((m) => m.children as readonly TestHost.TestElement[])
      .map((e) => e.attrs['data-id'] ?? `(${Locator.textOf(e)})`);

  it('W11: asks whether it can be copied, is a copy, can have a history, then opens; the old error goes at once', async () => {
    const free: Array<(v: boolean) => void> = [];
    const held = () => new Promise<boolean>((done) => free.push(done));
    const handlers: Handlers = {
      'projects:canCopy': held,
      'projects:isCopy': held,
      'projects:canHistory': held,
      'projects:pick': () => ({ error: 'old trouble' }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.click('projects.add');
        expect(page.text(Locator.testId('projects.error'))).toEqual(['old trouble']);
        yield* rightClick(page, 'a');
        expect(page.text(Locator.testId('projects.error'))).toEqual(['']);
        for (const ch of ['canCopy', 'isCopy', 'canHistory']) {
          expect(asked(page).at(-1)).toEqual([ch, 'a']);
          expect(items(page)).toEqual([]);
          free.shift()?.(false);
          yield* page.wait();
        }
        expect(items(page)).toHaveLength(6);
      }),
    );
  });

  it('W11: the items in their order: captions only in the new looks, Git and "Delete copy" only where main says so', async () => {
    const menu = (handlers: Handlers) =>
      open(handlers, (page) => Effect.map(rightClick(page, 'a'), () => drawn(page).join(' ')));
    expect(await menu({})).toBe('(Project) pin look bypass (Group) move newGroup () remove');
    expect(await menu(GIT)).toBe(
      '(Project) pin look bypass (Group) move newGroup (Git) copy history () removeCopy remove',
    );
    expect(await menu({ ...old, ...GIT })).toBe('pin look bypass move newGroup copy history () removeCopy remove');
  });

  it('a tile has the same menu, and an added project is marked as a tile too', async () => {
    const list = [project('a')];
    const handlers: Handlers = {
      'projects:list': () => listOf([...list], { mode: 'tiles' }),
      'projects:pick': () => 'D:\\work\\new',
      'projects:add': () => {
        list.push(project('n'));
        return { project: project('n'), added: false };
      },
      'projects:update': () => ({ project: project('a') }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* rightClick(page, 'a');
        yield* choose(page, 'pin');
        expect(asked(page).at(-1)).toEqual(['update', 'a', { pinned: true }]);
        yield* page.click('projects.add');
        page.fake.fire('projects:changed');
        yield* page.wait(300);
        const tiles = page.all(Locator.className('tile'));
        const marked = page.all(Locator.className('fresh'));
        expect([tiles, marked].map((all) => all.map((x) => x.attrs['data-id']))).toEqual([['a', 'n'], ['n']]);
      }),
    );
  });

  it('"Pin" and the mode without questions: turning the mode on asks first, turning it off does not (t851)', async () => {
    const handlers: Handlers = {
      'projects:list': () => listOf([project('a'), project('b', { pinned: true, bypass: true })]),
      'projects:update': () => ({ project: project('a') }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        const words = () => items(page).map(Locator.textOf);
        const updates = () => asked(page).filter(([ch]) => ch === 'update');
        yield* rightClick(page, 'b');
        expect(words()[0]).toBe('Unpin');
        yield* choose(page, 'pin');
        yield* rightClick(page, 'b');
        yield* choose(page, 'bypass');
        expect(updates()).toEqual([
          ['update', 'b', { pinned: false }],
          ['update', 'b', { bypass: false }],
        ]);
        yield* rightClick(page, 'a');
        expect(words()[0]).toBe('Pin');
        yield* choose(page, 'bypass');
        expect(question(page)).toEqual([
          'Claude without permission prompts',
          'New Claude tabs in “Name a” will run without permission prompts?' +
            'Claude edits files and runs commands without asking. Open tabs do not change.',
          'Turn on',
        ]);
        yield* page.click('dialog.cancel');
        expect(updates()).toHaveLength(2);
        yield* rightClick(page, 'a');
        yield* choose(page, 'bypass');
        yield* page.click('dialog.ok');
        expect(updates().at(-1)).toEqual(['update', 'a', { bypass: true }]);
      }),
    );
  });

  it('"Color and icon" sends the picture always, the name only when it changed (t1761)', async () => {
    await open({ 'projects:update': () => ({ project: project('a') }) }, (page) =>
      Effect.gen(function* () {
        const last = () =>
          asked(page)
            .filter(([ch]) => ch === 'update')
            .at(-1);
        yield* rightClick(page, 'a');
        yield* choose(page, 'look');
        yield* page.click('dialog.ok');
        expect(last()).toEqual(['update', 'a', { color: '#3366cc', icon: 'folder', image: '' }]);
        yield* rightClick(page, 'a');
        yield* choose(page, 'look');
        yield* input(page, 'dialog.field', 'Other');
        yield* page.click('dialog.ok');
        expect(last()).toEqual(['update', 'a', { color: '#3366cc', icon: 'folder', image: '', name: 'Other' }]);
      }),
    );
  });

  it('a new copy is the last of its block: its place is of the moment before it opens (t2168)', async () => {
    let projects = [project('a', { openedAt: '2026-01-02' }), project('b', { openedAt: '2026-01-01' })];
    const handlers: Handlers = {
      'projects:list': () => listOf(projects),
      ...GIT,
      'projects:copy': () => {
        projects = [...projects, project('copy')];
        return { ok: true, project: project('copy'), copied: 0 };
      },
      'projects:open': () => {
        projects = projects.map((p) => (p.id === 'copy' ? { ...p, openedAt: '2026-01-03' } : p));
      },
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* rightClick(page, 'a');
        yield* choose(page, 'copy');
        // Main says it before it answers: the list is asked, then the copy opens, and the next list has the time of that.
        for (const _ of ['made', 'opened']) {
          page.fake.fire('projects:changed');
          yield* page.wait(300);
        }
        expect(projects.find((p) => p.id === 'copy')).toMatchObject({ openedAt: '2026-01-03' });
        expect(page.ids()).toEqual(['a', 'b', 'copy']);
      }),
    );
  });

  it('a copy opens after the list that has it, as in 1.3.0, whichever of the two answers comes first', async () => {
    const made = project('a2');
    const go = (listFirst: boolean) => {
      let answerList: () => void = () => undefined;
      let answerCopy: (v: unknown) => void = () => undefined;
      let there = false;
      return open(
        {
          ...GIT,
          'projects:list': () =>
            there
              ? new Promise((r) => void (answerList = () => r(listOf([project('a'), project('b'), made]))))
              : listOf([project('a'), project('b')]),
          'projects:copy': () => new Promise((r) => void (answerCopy = r)),
          'projects:open': () => ({ ok: true }),
        },
        (page) =>
          Effect.gen(function* () {
            const opened = () => asked(page).filter(([what]) => what === 'open');
            yield* rightClick(page, 'a');
            yield* choose(page, 'copy');
            there = true;
            page.fake.fire('projects:changed');
            yield* page.wait(300);
            const steps = [() => answerList(), () => answerCopy({ ok: true, project: made, copied: 0 })];
            const [one, two] = listFirst ? steps : steps.toReversed();
            one?.();
            yield* page.wait();
            expect(opened(), `list first: ${listFirst}`).toEqual([]);
            two?.();
            yield* page.wait();
            expect(opened(), `list first: ${listFirst}`).toEqual([['open', 'a2']]);
            // Once: another list does not open it again.
            there = false;
            page.fake.fire('projects:changed');
            yield* page.wait(300);
            expect(opened()).toHaveLength(1);
          }),
      );
    };
    await go(false);
    await go(true);
  });

  it('a copy opens once, with the first list that has it, when the reading after it failed (divergence: D-046)', async () => {
    const made = project('a2');
    /** The reading after the copy is rejected `times` times; `after` is what opened then. A read is tried three times (call.ts). */
    const go = (times: number, after: unknown[]) => {
      let copied = false;
      let left = times;
      let reads = 0;
      const handlers: Handlers = {
        ...GIT,
        'projects:list': () => {
          reads += 1;
          if (!copied) return listOf([project('a')]);
          if (left > 0) {
            left -= 1;
            return Promise.reject(new Error('no list'));
          }
          return listOf([project('a'), made]);
        },
        'projects:copy': () => {
          copied = true;
          return { ok: true, project: made, copied: 0 };
        },
        'projects:open': () => ({ ok: true }),
      };
      return open(handlers, (page) =>
        Effect.gen(function* () {
          const opened = () => asked(page).filter(([what]) => what === 'open');
          yield* rightClick(page, 'a');
          yield* choose(page, 'copy');
          const before = reads;
          page.fake.fire('projects:changed');
          // The reading begins when the host settles; then its tries, 100 ms apart.
          yield* page.wait(300);
          yield* page.wait(400);
          expect(reads - before, `${times} failed: the readings`).toBe(Math.min(times + 1, 3));
          expect(opened(), `${times} failed`).toEqual(after);
          // Two more lists: the first one opens the copy if nothing has yet, and none opens it again.
          for (const _ of [1, 2]) {
            page.fake.fire('projects:changed');
            yield* page.wait(300);
            expect(opened(), `${times} failed, then a list`).toEqual([['open', 'a2']]);
          }
        }),
      );
    };
    await go(1, [['open', 'a2']]);
    await go(3, []);
  });

  it('a copy opens when main has made it, even if another menu was opened meanwhile (t916)', async () => {
    let done: (v: unknown) => void = () => undefined;
    const list = [project('a'), project('b')];
    const handlers: Handlers = {
      'projects:list': () => listOf([...list]),
      ...GIT,
      'projects:copy': () => new Promise((r) => void (done = r)),
      'projects:open': () => ({ ok: true }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* rightClick(page, 'a');
        yield* choose(page, 'copy');
        yield* rightClick(page, 'b');
        expect(items(page).length).toBeGreaterThan(0);
        list.push(project('a2'));
        page.fake.fire('projects:changed');
        done({ project: project('a2'), branch: 'kermach/a' });
        yield* page.wait(300);
        expect(asked(page).at(-1)).toEqual(['open', 'a2']);
      }),
    );
  });

  // divergence: D-091
  it('a new copy where git sees settings files: they are named first, and the copy opens on the word of the person', async () => {
    const made = project('a2');
    let there = false;
    const handlers: Handlers = {
      ...GIT,
      'projects:list': () => listOf(there ? [project('a'), made] : [project('a')]),
      'projects:copy': () => {
        there = true;
        return { ok: true, project: made, copied: 2, seen: '.env, config/.env' };
      },
      'projects:open': () => ({ ok: true }),
    };
    for (const yes of [true, false])
      await open(handlers, (page) =>
        Effect.gen(function* () {
          const opened = () => asked(page).filter(([what]) => what === 'open');
          yield* rightClick(page, 'a');
          yield* choose(page, 'copy');
          page.fake.fire('projects:changed');
          yield* page.wait(300);
          expect(question(page)).toEqual([
            'The copy is made',
            'git in the copy sees .env, config/.envDo not add them to git: put them into .gitignore and commit .gitignore, or the copy will not be merged.',
            'Open the copy',
          ]);
          expect(opened()).toEqual([]);
          yield* page.click(yes ? 'dialog.ok' : 'dialog.cancel');
          yield* page.wait(300);
          expect(opened()).toEqual(yes ? [['open', 'a2']] : []);
          expect([page.all(Locator.testId('dialog.root')), page.text(Locator.testId('projects.error'))]).toEqual([
            [],
            [''],
          ]);
        }),
      );
  });

  it('... the legacy page asks the same question, and opens the copy on the word of the person', async () => {
    // The branch «copy» of the menu in renderer/projects-page.js, cut out as text.
    const src = fs.readFileSync(path.join(import.meta.dirname, '../../renderer/projects-page.js'), 'utf8');
    const from = "} else if (pick === 'copy') {";
    const at = src.indexOf(from);
    const to = src.indexOf("} else if (pick === 'history') {", at);
    expect(at > 0 && to > at, 'the branch is not where it was').toBe(true);
    const body = `return (async () => {${src.slice(at + from.length, to)}})()`;
    const press = async (answer: object, yes = true) => {
      const said: unknown[][] = [];
      const t = {
        projects: {
          copy: async (id: string) => (said.push(['copy', id]), answer),
          open: (id: string) => void said.push(['open', id]),
        },
      };
      const D = { confirm: async (q: object) => (said.push(['ask', q]), yes) };
      const I18n = {
        t: (key: string, _text: string, o: { files?: string } = {}) => key + (o.files ? `: ${o.files}` : ''),
      };
      await vm.compileFunction(body, ['t', 'p', 'D', 'I18n', 'refresh', 'showError'])(
        t,
        { id: 'a' },
        D,
        I18n,
        async () => void said.push(['refresh']),
        (e: string) => void said.push(['error', e]),
      );
      return said;
    };
    const made = { ok: true, project: { id: 'a2' }, copied: 2 };
    const ask = {
      title: 'projects.copyMade',
      text: 'projects.copySeen: .env, config/.env',
      note: 'projects.copySeenNote',
      ok: 'projects.copyOpen',
    };
    const seen = { ...made, seen: '.env, config/.env' };
    expect(await press(seen)).toEqual([['copy', 'a'], ['refresh'], ['ask', ask], ['open', 'a2']]);
    expect(await press(seen, false)).toEqual([['copy', 'a'], ['refresh'], ['ask', ask]]);
    expect(await press(made)).toEqual([['copy', 'a'], ['refresh'], ['open', 'a2']]);
    expect(await press({ error: 'no' })).toEqual([
      ['copy', 'a'],
      ['error', 'no'],
    ]);
  });

  it('the history is asked about, and the question says what happens to the project’s own git (t1171)', async () => {
    const ask = async (git: boolean) => {
      let seen: readonly string[] = [];
      const handlers: Handlers = {
        'projects:canHistory': () => ({ git }),
        'projects:enableHistory': () => ({ error: 'no git here' }),
      };
      await open(handlers, (page) =>
        Effect.gen(function* () {
          yield* rightClick(page, 'a');
          yield* choose(page, 'history');
          seen = question(page);
          yield* page.click('dialog.ok');
          expect(asked(page).at(-1)).toEqual(['enableHistory', 'a']);
          expect(page.text(Locator.testId('projects.error'))).toEqual(['no git here']);
        }),
      );
      return seen;
    };
    const words = (note: string) => [
      'Turn on change history',
      `Keep change history in “Name a”? Restore points will appear after agents’ work.${note}`,
      'Turn on',
    ];
    expect(await ask(false)).toEqual(
      words(
        'A .git folder will be created. Videos, archives, node_modules and database dumps won’t go into history. The list is in the .gitignore file.',
      ),
    );
    expect(await ask(true)).toEqual(
      words(
        'The project has its own git. Restore points are stored separately: the branch, commits and .gitignore don’t change.',
      ),
    );
  });

  it('"Remove from list" says the folder stays and who goes on working, in the order of the marks', async () => {
    const list = () => listOf([project('a'), project('b')], { kinds: { a: { term: 2, codex: 1, claude: 3 } } });
    await open({ 'projects:list': list, 'projects:remove': () => ({ ok: true }) }, (page) =>
      Effect.gen(function* () {
        yield* rightClick(page, 'b');
        yield* choose(page, 'remove');
        expect(question(page)).toEqual([
          'Remove from list',
          'Remove “Name b” from the project list?The folder stays on disk: D:\\work\\b',
          'Remove',
        ]);
        yield* page.click('dialog.cancel');
        expect(asked(page).filter(([ch]) => ch === 'remove')).toEqual([]);
        yield* rightClick(page, 'a');
        yield* choose(page, 'remove');
        expect(question(page)[1]).toContain(
          'The folder stays on disk: D:\\work\\a\nWill keep running: 3 Claude · 1 Codex · 2 terminals.',
        );
        yield* page.click('dialog.ok');
        expect(asked(page).at(-1)).toEqual(['remove', 'a']);
      }),
    );
  });

  it('"Move to group": the second menu marks the group it is in; the same group does nothing (t774)', async () => {
    const groups = [
      { id: 'g1', name: 'Clients' },
      { id: 'g2', name: 'Ideas' },
    ];
    const handlers: Handlers = {
      'projects:list': () => listOf([project('a', { group: 'g1' })], { groups }),
      'projects:setGroup': () => ({ project: project('a') }),
      'projects:groupAdd': () => ({ error: 'there is such a group' }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        const move = Effect.gen(function* () {
          yield* rightClick(page, 'a');
          yield* choose(page, 'move');
        });
        const groupCalls = () => asked(page).filter(([ch]) => ch === 'setGroup' || ch === 'groupAdd');
        yield* move;
        expect(drawn(page)).toEqual(['g:g1', 'g:g2', 'g:', '()', 'new']);
        yield* choose(page, 'g:g1');
        expect([groupCalls(), items(page)]).toEqual([[], []]);
        yield* move;
        yield* choose(page, 'g:g2');
        yield* move;
        yield* choose(page, 'g:');
        yield* move;
        yield* choose(page, 'new');
        yield* input(page, 'dialog.field', 'New one');
        yield* page.click('dialog.ok');
        expect(groupCalls()).toEqual([
          ['setGroup', 'a', 'g2'],
          ['setGroup', 'a', null],
          ['groupAdd', 'New one', 'a'],
        ]);
        expect(page.text(Locator.testId('projects.error'))).toEqual(['there is such a group']);
      }),
    );
  });

  it('"Move to group": the tick is at the group of the project, and at "No group" when it is in none', async () => {
    const groups = [
      { id: 'g1', name: 'Clients' },
      { id: 'g2', name: 'Ideas' },
    ];
    /** The drawing of an item: what its shapes are, without their size and colour. */
    const shapes = (e: TestHost.TestElement): string =>
      (e.children as readonly TestHost.TestElement[])
        .filter((c) => 'attrs' in c)
        .map((c) => `${c.attrs.d ?? c.attrs.points ?? ''}${shapes(c)}`)
        .join('|');
    for (const [group, at] of [
      ['g1', 'g:g1'],
      ['g2', 'g:g2'],
      [undefined, 'g:'],
    ] as const)
      await open({ 'projects:list': () => listOf([project('a', group ? { group } : {})], { groups }) }, (page) =>
        Effect.gen(function* () {
          yield* rightClick(page, 'a');
          yield* choose(page, 'move');
          const places = items(page).filter((i) => i.attrs['data-id']?.startsWith('g:'));
          const ticks = places.filter((i) => shapes(i) === TICK).map((i) => i.attrs['data-id']);
          expect([places.length, ticks], at).toEqual([3, [at]]);
        }),
      );
  });

  it('the block the project was moved to is opened; not for a pinned project, which stays in its own (t774)', async () => {
    const groups = [{ id: 'g1', name: 'Clients' }];
    const handlers: Handlers = {
      'projects:list': () => listOf([project('a'), project('b', { pinned: true })], { groups, collapsed: ['g1'] }),
      'projects:setGroup': () => ({ project: project('a') }),
      'projects:collapse': () => ({ ok: true, collapsed: [] }),
    };
    await open(handlers, (page) =>
      Effect.gen(function* () {
        for (const id of ['b', 'a']) {
          yield* rightClick(page, id);
          yield* choose(page, 'move');
          yield* choose(page, 'g:g1');
        }
        expect(asked(page).filter(([ch]) => ch === 'setGroup' || ch === 'collapse')).toEqual([
          ['setGroup', 'b', 'g1'],
          ['setGroup', 'a', 'g1'],
          ['collapse', ['g1'], false],
        ]);
      }),
    );
  });
});

describe('the two ways to add a project (m05 S5, W12, W13)', () => {
  let globals: ReturnType<typeof stubPage>;
  beforeEach(() => void (globals = stubPage()));
  afterEach(() => void vi.unstubAllGlobals());
  const PRESETS = {
    base: 'D:\\work',
    fromFile: true,
    presets: [
      { name: 'Site', desc: 'A site', color: '#3366cc', icon: 'globe', git: true, files: 3 },
      { name: 'Research', desc: 'Texts', color: '#996633', icon: 'search', git: false, files: 2 },
    ],
  };
  /** Main with a list that grows, as the real one. */
  const world = (more: Handlers = {}) => {
    const list = [project('a')];
    const grow = (id: string) => {
      const made = project(id);
      list.push(made);
      return made;
    };
    const handlers: Handlers = {
      'projects:list': () => listOf([...list]),
      'projects:pick': () => 'D:\\work\\new',
      'projects:add': () => ({ project: grow('n'), added: true }),
      'projects:update': () => ({ project: project('n') }),
      'projects:presets': () => PRESETS,
      'projects:create': () => ({ project: grow('n'), warn: '' }),
      ...more,
    };
    return <A,>(use: (page: Page) => Effect.Effect<A>) => openPage(handlers, use, globals);
  };
  /** Main says the list changed, and the page asks for it again. */
  const changed = (page: Page) =>
    Effect.suspend(() => {
      page.fake.fire('projects:changed');
      return page.wait(400);
    });
  const fresh = (page: Page) => page.all(Locator.className('fresh')).map((r) => r.attrs['data-id']);
  const key = (page: Page, id: string, name: string) =>
    Effect.suspend(() => {
      const none = { ctrl: false, meta: false, alt: false, shift: false };
      Locator.fire(page.one(id), 'keydown', { key: name, code: name, ...none });
      return page.wait();
    });
  const value = (page: Page, id: string) => page.one(id).props['value'];
  const errors = (page: Page) => page.text(Locator.className('err'));
  const notice = (page: Page) => page.text(Locator.testId('projects.error'));
  const dialogs = (page: Page) => page.all(Locator.testId('dialog.root'));

  it('W12: "Add folder": the folder is added and marked, the search ends, then its colour, icon and name (d150)', async () => {
    await world()((page) =>
      Effect.gen(function* () {
        yield* page.type('zzz');
        yield* page.click('projects.add');
        expect(asked(page)).toEqual([['pick'], ['add', 'D:\\work\\new']]);
        expect(value(page, 'projects.search')).toBe('');
        yield* changed(page);
        expect(fresh(page)).toEqual(['n']);
        expect(page.text(Locator.className('t'))).toEqual(['Color, icon and name']);
        yield* page.click('dialog.ok');
        const look = { color: '#3366cc', icon: 'folder', image: '', name: 'Name n' };
        expect(asked(page).at(-1)).toEqual(['update', 'n', look]);
        // The mark stays until another project is added.
        expect([dialogs(page), fresh(page)]).toEqual([[], ['n']]);
      }),
    );
  });

  it('what is added is seen: "All projects", and the block of a folder is opened; "New project" opens none (t2155)', async () => {
    const groups = [{ id: 'g1', name: 'Clients' }];
    const list = () =>
      listOf([project('a', { group: 'g1' }), project('b')], { groups, collapsed: ['g1', '_none'], section: 'g:g1' });
    const add = async (more: Handlers, act: (page: Page) => Effect.Effect<unknown>) => {
      let calls: unknown[] = [];
      let seen: unknown[] = [];
      const collapse = (keys: string[]) => ({ ok: true, collapsed: ['g1', '_none'].filter((k) => !keys.includes(k)) });
      await world({
        'projects:list': list,
        'projects:section': (section: string) => ({ ok: true, section }),
        'projects:collapse': collapse,
        ...more,
      })((page) =>
        Effect.gen(function* () {
          yield* act(page);
          calls = asked(page).filter(([ch]) => ch === 'section' || ch === 'collapse');
          seen = [page.ids(), fresh(page)];
        }),
      );
      return [calls, seen];
    };
    const folder = (p: ReturnType<typeof project>, answer: Handlers = {}) =>
      add({ 'projects:add': () => ({ project: p, added: false }), ...answer }, (page) => page.click('projects.add'));
    const all = ['section', 'all'];
    expect(await folder(project('a', { group: 'g1' }))).toEqual([
      [all, ['collapse', ['g1'], false]],
      [['a'], ['a']],
    ]);
    // No group, or a group that is gone: the block "No group".
    expect(await folder(project('b', { group: 'gone' }))).toEqual([
      [all, ['collapse', ['_none'], false]],
      [['b'], ['b']],
    ]);
    // "Pinned" is never collapsed. A block that did not open leaves the project out of view, and says nothing.
    expect((await folder(project('a', { pinned: true })))[0]).toEqual([all]);
    expect((await folder(project('b'), { 'projects:collapse': () => ({ error: 'no' }) }))[1]).toEqual([[], []]);
    const made = { 'projects:create': () => ({ project: project('b'), warn: '' }) };
    const create = (page: Page) => Effect.andThen(page.click('projects.new-project'), () => page.click('dialog.ok'));
    expect(await add(made, create)).toEqual([[all], [[], []]]);
  });

  it('W12: a folder in the list already is only marked; no folder, or an error, adds nothing', async () => {
    await world({ 'projects:add': () => ({ project: project('a'), added: false }) })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.add');
        expect([fresh(page), dialogs(page)]).toEqual([['a'], []]);
      }),
    );
    await world({ 'projects:pick': () => '' })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.add');
        expect(asked(page)).toEqual([['pick']]);
      }),
    );
    await world({ 'projects:add': () => ({ error: 'no such folder: D:\\work\\new' }) })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.add');
        expect([notice(page), fresh(page)]).toEqual([['no such folder: D:\\work\\new'], []]);
      }),
    );
  });

  it('W13: "New project": the folder follows the name until it is changed by hand; the variant sets the history', async () => {
    await world({ 'projects:pick': (kind: unknown) => (kind === 'new' ? 'E:\\else' : '') })((page) =>
      Effect.gen(function* () {
        const git = () => page.one('projects.new-git').props['checked'];
        const on = () => page.all(Locator.className('tl')).map((t) => / on\b/.test(`${t.attrs['class']}`));
        yield* page.click('projects.new-project');
        expect([on(), git(), page.text(Locator.className('lead'))]).toEqual([
          [true, false],
          true,
          [
            'Kermach will create the folder and a template: CLAUDE.md, PLAN.md, SESSION.md and the folders of the type.',
          ],
        ]);
        yield* input(page, 'projects.new-name', ' Shop ');
        expect(value(page, 'projects.new-folder')).toBe('D:\\work\\Shop');
        Locator.fire(page.all(Locator.testId('projects.new-preset'))[1] as TestHost.TestElement, 'click', {});
        yield* page.wait();
        expect([on(), git()]).toEqual([[false, true], false]);
        yield* input(page, 'projects.new-folder', 'D:\\mine');
        yield* input(page, 'projects.new-name', 'Other');
        expect(value(page, 'projects.new-folder')).toBe('D:\\mine');
        yield* input(page, 'projects.new-folder', ' ');
        yield* input(page, 'projects.new-name', 'Third');
        expect(value(page, 'projects.new-folder')).toBe('D:\\work\\Third');
        yield* page.click('projects.new-pick');
        yield* input(page, 'projects.new-name', 'Fourth');
        expect(value(page, 'projects.new-folder')).toBe('E:\\else');
        yield* page.click('dialog.ok');
        const made = { name: 'Fourth', dir: 'E:\\else', preset: 'Research', git: false };
        expect(asked(page).at(-1)).toEqual(['create', made]);
        // The order of the keys too: the transcripts compare it.
        expect(Object.keys(asked(page).at(-1)?.[1] as object)).toEqual(['name', 'dir', 'preset', 'git']);
        yield* changed(page);
        expect([fresh(page), dialogs(page)]).toEqual([['n'], []]);
      }),
    );
  });

  it('W13: an error stands at its field and goes with the next letter; Enter in a field creates, once at a time', async () => {
    let answer: (v: unknown) => void = () => undefined;
    await world({ 'projects:create': () => new Promise((r) => void (answer = r)) })((page) =>
      Effect.gen(function* () {
        const creations = () => asked(page).filter(([ch]) => ch === 'create').length;
        const say = (what: unknown) =>
          Effect.suspend(() => {
            answer(what);
            return page.wait();
          });
        yield* page.click('projects.new-project');
        yield* key(page, 'projects.new-name', 'a');
        expect(creations()).toBe(0);
        yield* key(page, 'projects.new-name', 'Enter');
        yield* key(page, 'projects.new-folder', 'Enter');
        expect(creations()).toBe(1);
        yield* say({ error: 'give a name', field: 'name' });
        expect(errors(page)).toEqual(['give a name', '', '']);
        yield* input(page, 'projects.new-name', 'x');
        expect(errors(page)).toEqual(['', '', '']);
        yield* key(page, 'projects.new-folder', 'Enter');
        yield* say({ error: 'it is there', field: 'dir' });
        expect(errors(page)).toEqual(['', 'it is there', '']);
        yield* key(page, 'projects.new-git', 'Enter');
        yield* say({ error: 'the disk is full' });
        expect([creations(), errors(page)]).toEqual([3, ['', '', 'the disk is full']]);
      }),
    );
  });

  it('a dialog closed while main works: the project is made all the same, and what went wrong with it is told', async () => {
    let answer: (v: unknown) => void = () => undefined;
    await world({ 'projects:create': () => new Promise((r) => void (answer = r)) })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.new-project');
        yield* page.click('dialog.ok');
        yield* page.click('dialog.cancel');
        expect(dialogs(page)).toEqual([]);
        answer({ project: project('a'), warn: 'no history' });
        yield* page.wait();
        expect([fresh(page), notice(page)]).toEqual([['a'], ['no history']]);
      }),
    );
  });

  it('the plus of "New project" takes the colour of the new look at once (divergence: D-043)', async () => {
    const look = (accent: string) => ({ ...LOOK, window: { accent } });
    let now = look('#112233');
    await world({ 'settings:first': () => ({ look: now, dict: null, tabIcons: [] }) })((page) =>
      Effect.gen(function* () {
        const plus = () =>
          ['projects.new-project', 'projects.add'].map(
            (id) =>
              ((page.one(id).children[0] as TestHost.TestElement).children[0] as TestHost.TestElement).attrs['stroke'],
          );
        expect(plus()).toEqual(['#112233', '#112233']);
        now = look('#445566');
        page.fake.fire('settings:changed', { uiZoom: 100, plugins: {}, agents: {} });
        yield* page.wait(100);
        expect(plus()).toEqual(['#445566', '#445566']);
      }),
    );
  });

  it('every Case of the workbench shows its state', async () => {
    const { ProjectMenuCases: menus, AddProjectCases: adds, NewProjectCases: news } = cases;
    // How many items and captions the menu has, the title of the dialog, the error at the folder.
    const want = [
      [menus.plain, 6, 2, null, null],
      [menus.gitCopy, 9, 3, null, null],
      [menus.old, 9, 0, null, null],
      [adds.menu, 2, 0, null, null],
      [adds.create, 0, 0, 'New project', ''],
      [news.empty, 0, 0, 'New project', ''],
      [news.noTemplates, 0, 0, 'New project', ''],
      [news.refused, 0, 0, 'New project', 'The folder exists and has files in it.'],
    ] as const;
    expect(want).toHaveLength([menus, adds, news].flatMap(Object.keys).length);
    for (const [one, items, heads, title, error] of want)
      await Effect.runPromise(
        Effect.gen(function* () {
          const page = yield* HtmlPlay.fromCase(one);
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 40)));
          yield* TestHost.settle;
          yield* page.expect(Locator.testId('menu.item')).toHaveCount(items);
          yield* page.expect(Locator.className('ghead')).toHaveCount(heads);
          if (title !== null) yield* page.expect(Locator.className('t')).toHaveText(title);
          if (error !== null) yield* page.expect(Locator.className('e-dir')).toHaveText(error);
        }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
      );
  });

  it('without the file of templates it says so; a failure to ask for the variants is an error above the list', async () => {
    await world({ 'projects:presets': () => ({ ...PRESETS, base: '/home/me/', fromFile: false }) })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.new-project');
        yield* input(page, 'projects.new-name', 'x');
        expect([page.text(Locator.className('lead')), value(page, 'projects.new-folder')]).toEqual([
          ['There is no template file project-setup.md — Kermach will create only the folder.'],
          '/home/me/x',
        ]);
      }),
    );
    await world({ 'projects:presets': () => ({ error: 'no variants' }) })((page) =>
      Effect.gen(function* () {
        yield* page.click('projects.new-project');
        expect([notice(page), dialogs(page)]).toEqual([['no variants'], []]);
      }),
    );
  });
});
