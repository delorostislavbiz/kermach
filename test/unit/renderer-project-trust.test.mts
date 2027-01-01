// The question "Do you trust this folder?" of the project window (docs/divergence-register.md D-106): when it comes by
// itself, what its two buttons do, the line that stays above the terminals, and the tab the person has asked for. Main is
// the fake bridge here; what main answers and writes is test/main-domain/trust-ask.test.mts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { trustAsks, withTrust } from '../../renderer/next/src/shared/trust-host.ts';
import { stubPage } from './projects-page.mts';

type Trust = { st: string; project: string; top: string; why?: string; ask?: string; auto?: true };
const ABOVE = 'C:\\Projects';
const DIR = 'C:\\Projects\\demo';
const OTHER = 'D:\\Other';
const trust = (st: string, ask = '', more: Partial<Trust> = {}): Trust => ({
  st,
  project: DIR,
  top: '',
  ...(ask && { ask }),
  ...more,
});
const refusal = (t: Trust) => ({ error: 'nothing was started', code: 'UNTRUSTED', trust: t });
const tab = (sid: string) => ({ sid, kind: 'shell', title: sid, alive: true, pid: 7 });

type Page = {
  readonly fake: Fake;
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  /** The words of the dialogs on the page. */
  readonly questions: () => readonly string[];
  readonly bar: () => string | undefined;
  /** The folders of the question: each is one text without a tooltip. */
  readonly folders: () => readonly string[];
  readonly panes: () => readonly (string | undefined)[];
  readonly press: (testId: string) => Effect.Effect<void>;
  /** The mount of the button "Trust" that is on the page: each has its own first second. */
  readonly button: () => unknown;
  /** The person presses "Trust". */
  readonly trust: () => Effect.Effect<void>;
  readonly esc: () => Effect.Effect<void>;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

describe('renderer/next: the question about the folder of the project', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({
      ...PROJECT_WINDOW_ANSWERS,
      'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
      'settings:get': () => ({ uiZoom: 100, termFont: 14, plugins: {}, agents: {} }),
      'term:attach': () => ({ ok: true }),
      'term:list': () => ({ sessions: [tab('a')] }),
      'project:info': () => ({ id: 'p1', name: 'Demo', path: DIR, color: '#3366cc', icon: 'folder' }),
      'agents:list': () => [],
      'agents:named': () => [],
      ...handlers,
    });
    const program = Effect.gen(function* () {
      yield* startShell('Project');
      const page = yield* TestHost.mount(ProjectFrame, {});
      const { host } = yield* TestHost.TestHost;
      const context = yield* Effect.context<TestHost.TestHost>();
      const wait = (ms = 30) =>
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
      const { fire, testId, textOf } = Locator;
      const all = (id: string) => page.all(testId(id)) as readonly TestHost.TestElement[];
      mount('TermArea')?.answer({ font: true, cols: 120, rows: 40 });
      yield* wait();
      yield* wait();
      return yield* use({
        fake,
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        questions: () => all('dialog.root').map(textOf),
        folders: () =>
          (page.all(Locator.className('fpath')) as readonly TestHost.TestElement[]).map((el) =>
            el.attrs['title'] ? 'a tooltip' : textOf(el),
          ),
        bar: () => all('project.trust').map(textOf)[0],
        panes: () => all('project.pane').map((p) => p.attrs['data-sid']),
        trust: () =>
          Effect.suspend(() => {
            mount('Trusted')?.answer(null);
            return wait();
          }),
        button: () => mount('Trusted'),
        press: (id) =>
          Effect.suspend(() => {
            for (const el of all(id).slice(0, 1)) fire(el, 'click', {});
            return wait();
          }),
        esc: () =>
          Effect.suspend(() => {
            mount('Surface')?.answer('esc');
            return wait();
          }),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  /** Main with one folder: its state, and the answers it has been given. */
  const main = (first: Trust) => {
    const m = { now: first, said: [] as unknown[][] };
    const handlers: Record<string, FakeHandler> = {
      'trust:look': () => m.now,
      'trust:answer': (...args: unknown[]) => {
        const [ask, yes] = args;
        m.said.push([ask, yes]);
        return (m.now = trust(yes ? 'yes' : 'no', `after ${String(ask)}`));
      },
    };
    return { m, handlers };
  };

  it('a trusted folder: no question and no line, and the state is read once, without a path', async () => {
    await open({ 'trust:look': () => trust('yes', 'q1') }, (page) =>
      Effect.sync(() => {
        expect(page.args('trust:look')).toEqual([[]]);
        expect(page.questions()).toEqual([]);
        expect(page.bar()).toBeUndefined();
      }),
    );
  });

  it('a folder without an answer: the question comes by itself, with the folder and that it is of Kermach itself', async () => {
    const { m, handlers } = main(trust('ask', 'q1'));
    await open(handlers, (page) =>
      Effect.sync(() => {
        const [words = ''] = page.questions();
        expect(words).toContain('Do you trust this folder?');
        expect(words).toContain(DIR);
        expect(words).toContain("This is Kermach's own question. The agent may still ask its own.");
        expect(words).not.toContain('Git takes its settings from the folder above');
        expect(m.said).toEqual([]);
        // The rest of the window is there.
        expect(page.panes()).toEqual(['a']);
      }),
    );
  });

  it('the folder above is named when git takes its settings from it', async () => {
    const { handlers } = main(trust('ask', 'q1', { top: ABOVE }));
    await open(handlers, (page) =>
      Effect.sync(() => expect(page.questions()[0]).toContain(`Git takes its settings from the folder above:${ABOVE}`)),
    );
  });

  it('that "Not now" stops an automation too is said only where main tells of one', async () => {
    const line = 'An automation may be working in this folder. After “Not now” it will not start here either.';
    for (const more of [{}, { auto: true as const }])
      await open(main(trust('ask', 'q1', more)).handlers, (page) =>
        Effect.sync(() => expect(page.questions()[0]?.includes(line)).toBe('auto' in more)),
      );
  });

  it('"Trust": the number of the question goes to main, the question and the line are gone', async () => {
    const { m, handlers } = main(trust('ask', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.trust();
        expect(m.said).toEqual([['q1', true]]);
        expect(page.questions()).toEqual([]);
        expect(page.bar()).toBeUndefined();
      }),
    );
  });

  for (const [how, leave] of [
    ['its button', (page: Page) => page.press('dialog.cancel')],
    ['Esc', (page: Page) => page.esc()],
  ] as const)
    it(`"Not now" by ${how}: "no" is written, the line stays and the question does not come again`, async () => {
      const { m, handlers } = main(trust('ask', 'q1'));
      await open(handlers, (page) =>
        Effect.gen(function* () {
          yield* leave(page);
          expect(m.said).toEqual([['q1', false]]);
          expect(page.questions()).toEqual([]);
          expect(page.bar()).toContain('This folder is not trusted');
          page.fake.fire('project:changed');
          yield* page.wait();
          expect(page.questions()).toEqual([]);
        }),
      );
    });

  it('a folder that was answered "Not now": the line alone; its button asks', async () => {
    const { m, handlers } = main(trust('no', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        expect(page.questions()).toEqual([]);
        expect(page.bar()).toContain('This folder is not trusted');
        yield* page.press('project.trust-ask');
        expect(m.said).toEqual([]);
        expect(page.questions()).toHaveLength(1);
        yield* page.trust();
        expect(m.said).toEqual([['q1', true]]);
        expect(page.bar()).toBeUndefined();
      }),
    );
  });

  it('a click that a script makes does not answer "Trust"', async () => {
    const { m, handlers } = main(trust('ask', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* page.press('dialog.ok');
        expect(m.said).toEqual([]);
        expect(page.questions()).toHaveLength(1);
      }),
    );
  });

  it('the folder is there whole, as main shows it, in one element', async () => {
    const long = `C:\\Projects\\${'very-long-name-'.repeat(12)}\\two  spaces\\\\u202Eend`;
    await open({ 'trust:look': () => trust('ask', 'q1', { project: long }) }, (page) =>
      Effect.sync(() => expect(page.folders()).toEqual([long])),
    );
  });

  it('an answer in another window: the question here closes, the line goes', async () => {
    const { m, handlers } = main(trust('ask', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        expect(page.questions()).toHaveLength(1);
        m.now = trust('yes', 'q2');
        page.fake.fire('project:changed');
        yield* page.wait();
        expect(page.questions()).toEqual([]);
        expect(page.bar()).toBeUndefined();
        expect(m.said).toEqual([]);
      }),
    );
  });

  it('the folder is another by now: the question is shown again and says that nothing was written', async () => {
    let n = 0;
    await open(
      {
        'trust:look': () => (n > 1 ? trust('yes', 'q3') : trust('ask', 'q1')),
        'trust:answer': () => (n++ ? trust('yes', 'q3') : trust('ask', 'q2', { top: ABOVE })),
      },
      (page) =>
        Effect.gen(function* () {
          const first = page.button();
          yield* page.wait();
          expect(page.button()).toBe(first);
          yield* page.trust();
          expect(page.questions()[0]).toContain('nothing was written');
          // The button is a new one, so its first second and the beginning of a press are counted anew.
          expect(page.button()).toBeDefined();
          expect(page.button()).not.toBe(first);
          expect(page.questions()[0]).toContain(`above:${ABOVE}`);
          yield* page.trust();
          expect(page.args('trust:answer').map(([ask]) => ask)).toEqual(['q1', 'q2']);
          expect(page.questions()).toEqual([]);
        }),
    );
  });

  it('an answer that main could not write: the question stays with the reason, and may be answered again', async () => {
    let n = 0;
    await open(
      {
        'trust:look': () => trust('ask', 'q1'),
        'trust:answer': () => (n++ ? trust('yes', 'q2') : { error: 'the answer was not written: EACCES' }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.trust();
          expect(page.questions()[0]).toContain('the answer was not written: EACCES');
          yield* page.trust();
          expect(page.questions()).toEqual([]);
        }),
    );
  });

  for (const [why, words] of [
    ['offline', 'The server of this folder does not answer'],
    ['list', 'Kermach cannot read or write the list of trusted folders'],
  ] as const)
    it(`${why}: no question, the line says why, and its button asks main once more`, async () => {
      const m = { now: trust('broken', '', { why }) };
      await open({ 'trust:look': () => m.now }, (page) =>
        Effect.gen(function* () {
          expect(page.questions()).toEqual([]);
          expect(page.bar()).toContain(words);
          m.now = trust('yes', 'q1');
          yield* page.press('project.trust-ask');
          expect(page.args('trust:look')).toHaveLength(2);
          expect(page.bar()).toBeUndefined();
        }),
      );
    });

  it('an earlier answer that cannot be read: the question comes and says so', async () => {
    const { handlers } = main(trust('broken', 'q1', { why: 'damaged' }));
    await open(handlers, (page) =>
      Effect.sync(() => expect(page.questions()[0]).toContain('The earlier answer about this folder cannot be read')),
    );
  });

  /** Main refuses new tabs while the folder is not trusted. */
  const withTabs = (first: Trust) => {
    const { m, handlers } = main(first);
    const made: unknown[][] = [];
    handlers['term:create'] = (...args: unknown[]) => {
      made.push(args);
      return m.now.st === 'yes' ? { session: tab('new') } : refusal(m.now);
    };
    return { m, handlers, made };
  };
  const plus = (page: Page) =>
    Effect.gen(function* () {
      yield* page.press('project.new-tab');
      yield* page.press('project.plus.shell');
    });

  it('a new tab by the person: the question, and after "Trust" that tab, with no tab "Error"', async () => {
    const { m, made, handlers } = withTabs(trust('no', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* plus(page);
        expect(page.questions()).toHaveLength(1);
        expect(page.panes()).toEqual(['a']);
        yield* page.trust();
        expect(m.said).toEqual([['q1', true]]);
        expect(made).toHaveLength(2);
        expect(made[1]).toEqual(made[0]);
        expect(page.panes()).toEqual(['a', 'new']);
        page.fake.fire('project:changed');
        yield* page.wait();
        expect(made).toHaveLength(2);
      }),
    );
  });

  it('"Not now" to a new tab: no tab; the next press asks again', async () => {
    const { made, handlers } = withTabs(trust('no', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* plus(page);
        yield* page.press('dialog.cancel');
        expect(page.questions()).toEqual([]);
        expect(page.panes()).toEqual(['a']);
        expect(made).toHaveLength(1);
        yield* plus(page);
        expect(page.questions()).toHaveLength(1);
      }),
    );
  });

  it('a new tab, and "Trust" in another window meanwhile: the tab opens here, once', async () => {
    const { m, made, handlers } = withTabs(trust('no', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        yield* plus(page);
        m.now = trust('yes', 'q2');
        page.fake.fire('project:changed');
        yield* page.wait(60);
        expect(page.questions()).toEqual([]);
        expect(made).toHaveLength(2);
        expect(page.panes()).toEqual(['a', 'new']);
      }),
    );
  });

  it('a list that comes while the question about a new tab is open still adds the tabs of others', async () => {
    const sessions = [tab('a')];
    const { handlers } = withTabs(trust('no', 'q1'));
    await open({ ...handlers, 'term:list': () => ({ sessions }) }, (page) =>
      Effect.gen(function* () {
        yield* plus(page);
        sessions.push(tab('other'));
        page.fake.fire('term:changed');
        yield* page.wait(400);
        expect(page.panes()).toEqual(['a', 'other']);
      }),
    );
  });

  it('a new tab where an answer changes nothing (the server is silent): the tab "Error", no question', async () => {
    const off = trust('broken', '', { why: 'offline' });
    await open({ 'trust:look': () => off, 'term:create': () => refusal(off) }, (page) =>
      Effect.gen(function* () {
        yield* plus(page);
        expect(page.questions()).toEqual([]);
        expect(page.panes()).toHaveLength(2);
      }),
    );
  });

  it('"Open in terminal": the question is about the folder of the link; after "Trust" main is asked again', async () => {
    const { m, handlers } = main(trust('yes', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        let runs = 0;
        const done = withTrust(() =>
          Promise.resolve(++runs === 1 ? refusal(trust('ask', 'q9', { project: OTHER })) : {}),
        );
        yield* page.wait();
        expect(page.questions()[0]).toContain(OTHER);
        // The project of the window is trusted: a new state of it does not close the question about another folder.
        page.fake.fire('project:changed');
        yield* page.wait();
        expect(page.questions()).toHaveLength(1);
        yield* page.trust();
        expect(m.said).toEqual([['q9', true]]);
        expect(yield* Effect.promise(() => done)).toEqual({});
        expect(runs).toBe(2);
        expect(trustAsks.now()).toBeNull();
      }),
    );
  });

  it('"Open in terminal" and "Not now": main is not asked again, and there is no error to show', async () => {
    const { handlers } = main(trust('yes', 'q1'));
    await open(handlers, (page) =>
      Effect.gen(function* () {
        let runs = 0;
        const done = withTrust(() => {
          runs++;
          return Promise.resolve(refusal(trust('ask', 'q9', { project: OTHER })));
        });
        yield* page.wait();
        yield* page.press('dialog.cancel');
        expect(yield* Effect.promise(() => done)).toEqual({});
        expect(runs).toBe(1);
        // The line above the terminals is about the project alone.
        expect(page.bar()).toBeUndefined();
      }),
    );
  });
});
