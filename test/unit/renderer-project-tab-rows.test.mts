// The rows of the list of tabs (plan 1.5.0 §4.3): the groups, and in each row the sign, the name with its marks, the state in
// words, the name of the agent. The tabs are those of the picture docs/design/pictures/list-of-tabs.png, by the same `Case` that
// the workbench shows, so a word that is not the one of the picture is seen here. Which words and which group a state gives:
// renderer-project-tab-words.test.mts. That no row jumps: renderer-project-tab-places.test.mts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect } from 'effect';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { ProjectFrameCases } from '../../renderer/next/src/project/frame.cases.ts';
import { PictureCases } from '../../renderer/next/src/project/pictures.cases.ts';
import { NO_TABS, taken } from '../../renderer/next/src/project/tabs.ts';
import { inGroups, NO_PLACES } from '../../renderer/next/src/project/tab-places.ts';
import { stubPage } from './projects-page.mts';

type El = TestHost.TestElement;
const classes = (el: El) => (el.attrs['class'] ?? '').split(' ').filter(Boolean);
const elements = (el: El) => el.children.filter((c): c is El => c._tag === 'Element');
/** The first element inside with this class. */
const part = (el: El, cls: string): El | undefined => {
  for (const c of elements(el)) {
    const found = classes(c).includes(cls) ? c : part(c, cls);
    if (found) return found;
  }
  return undefined;
};
const text = (el: El | undefined) => (el ? Locator.textOf(el) : '');

/** A row as a person reads it: [name, marks, words, agent], and what makes it stand out. */
const read = (row: El) => {
  const marks = elements(part(row, 'n')!)
    .filter((m) => classes(m).includes('mk'))
    .map((m) => `${elements(m)[0]?.attrs['data-lucide']}${text(m)}${classes(m).includes('warns') ? ' amber' : ''}`);
  const out = [text(part(row, 'name')), marks.join(', '), text(part(row, 'st')), text(part(row, 'who'))].join(' | ');
  const more = [
    classes(row).includes('on') && 'open',
    classes(row).includes('bold') && 'bold',
    part(row, 'own') && 'own look',
    classes(row).includes('busy') && 'at work',
  ].filter(Boolean);
  return more.length ? `${out} (${more.join(', ')})` : out;
};
/** The list as lines: the head of a group, then its rows. */
const lines = (list: El): readonly string[] =>
  elements(list).map((el) => (classes(el).includes('grp') ? `# ${text(el)}` : read(el)));

/** The `Case` counts its times back from the clock of the computer. */
const time = (): number => Date.now();

describe('the rows of the list of tabs', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  type Case = typeof PictureCases.listOfTabs;
  /** The list of a `Case`, after its mount has told the time. */
  const listOf = <A,>(one: Case, look: (list: () => El) => A): Promise<A> =>
    Effect.runPromise(
      Effect.gen(function* () {
        const page = yield* HtmlPlay.fromCase(one);
        const { host } = yield* TestHost.TestHost;
        const settled = Effect.gen(function* () {
          yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
          yield* TestHost.settle;
        });
        yield* settled;
        const rows = host.mounts().filter((m) => m.mount.name === 'ListRows');
        rows.at(-1)?.answer({ groups: {}, now: time() });
        yield* settled;
        return look(() => page.root.all(Locator.attr('id', 'list'))[0] as El);
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.orDie),
    );

  it('the tabs of the picture give the groups, the names, the marks and the words of the picture', async () => {
    expect(await listOf(PictureCases.listOfTabs, (list) => lines(list()))).toEqual([
      '# Waiting for you, 5',
      'Invoice export |  | Asks to run a command | Codex (open, bold)',
      'Phone layout |  | Ended with a question | Claude (bold)',
      'Release notes | diamond | Asks a question, in background | Claude (bold)',
      'Database upgrade |  | Stopped with an error | Claude (bold)',
      'Screenshots |  | Did not start: Gemini not found, no gemini.exe in PATH | Gemini (bold)',
      '# Working, 3',
      'Checkout tests | flame, star | Working, 3 min | Claude',
      'Old prices | shield-off amber | Working, 40 min | Claude',
      'Search index | diamond | Waits for the main session | Codex',
      '# Quiet, 6',
      'Fix the cart total |  | Ready, 1 min ago | Claude (bold)',
      'Payments | flame! | Ready, 50 min ago | Claude (own look)',
      'Stock check | diamond, triangle-alert amber | Ready, 5 min ago | Codex',
      'Old orders |  | Finished, 3 h ago | Claude',
      'PowerShell |  | Connecting… | ',
      'PowerShell |  |  | ',
      '# Pages, 3',
      'Shop |  | localhost:5173/cart | agent (at work)',
      'README.md |  | docs/README.md | ',
      'Prompts |  |  | ',
      '# In background, 2',
      'Nightly import |  | Working, 2 h | Claude',
      'Translations |  | Ready, 20 min ago | Codex',
    ]);
  });

  it('every row says its state by a drawing and by words; the hints say why a warm-up was skipped and what a mark means', async () => {
    const drawn = await listOf(ProjectFrameCases.everyState, (list) =>
      elements(list())
        .filter((el) => classes(el).includes('term'))
        .map((el) => ({
          row: read(el),
          sign: elements(part(el, 'sign')!).map((s) => s.tag),
          hints: elements(part(el, 'n')!)
            .filter((m) => classes(m).includes('mk'))
            .map((m) => m.attrs['title']),
        })),
    );
    expect(drawn.map(({ row }) => row)).toEqual([
      'Codex |  | Waits for your answer | Codex (bold)',
      'An error |  | Stopped with an error |  (bold)',
      'Did not start |  | Did not start: claude.exe is not found | Claude (bold)',
      'Did not start, said why |  | Failed to start: the folder is gone |  (bold)',
      'Claude <a & "b"> |  | Working | Claude (open)',
      'Claude, no questions | shield-off amber | Ready | Claude',
      'Exited |  | Finished | ',
      'Connecting |  | Connecting… | ',
      'Own colour |  |  | Codex',
      'Warmed up | flame |  | Claude',
      'Warm-up skipped | flame! |  | Claude',
      'Skipped, new reason | flame! |  | Claude',
      'Bad values |  |  | ',
    ]);
    expect(drawn.every(({ sign }) => sign.length === 1 && sign[0] === 'svg')).toBe(true);
    const hints = Object.fromEntries(
      drawn.flatMap(({ row, hints: h }) => (h.length ? [[row.split(' | ')[0], h[0]]] : [])),
    );
    expect(hints).toMatchObject({
      'Claude, no questions': 'Claude without permission prompts',
      'Warm-up skipped':
        'Cache warm-up skipped, the conversation cache may go cold. Reason: there is typed text in the input field',
      'Skipped, new reason': 'Cache warm-up skipped, the conversation cache may go cold. Reason: some new reason',
    });
    expect(hints['Warmed up']).toMatch(/^Cache warm-up is on: .*\. Last warm-up sent at \d\d:\d\d$/);
  });

  it('main finds each tab with a pane by data-sid; a tab in the background, which has no pane, has data-bgsid', async () => {
    const got = await listOf(PictureCases.listOfTabs, (list) =>
      elements(list())
        .filter((el) => classes(el).includes('term'))
        .map((el) => [el.attrs['data-sid'], el.attrs['data-bgsid']]),
    );
    expect(got.filter(([sid]) => sid)).toHaveLength(16);
    expect(got.flatMap(([, back]) => (back ? [back] : []))).toEqual(['notes', 'import', 'translations']);
    expect(got.every(([sid, back]) => !sid !== !back)).toBe(true);
  });
});

describe('the order of the rows', () => {
  const one = (sid: string, state: string, hidden = false) =>
    ({ sid, kind: 'claude', title: sid, color: '', icon: '', state, alive: true, pics: true, hidden }) as never;
  const order = (...list: never[]) => {
    const tabs = taken(NO_TABS, list);
    const panes = tabs.order.flatMap((sid) => tabs.panes.filter((p) => p.sid === sid));
    return inGroups(panes, tabs.background, NO_PLACES).map(
      ({ g, rows }) => `${g}: ${rows.map((r) => ('pane' in r ? r.pane.sid : `(${r.back.sid})`)).join(' ')}`,
    );
  };

  it('inside a group the rows have the order of the tabs, a hidden one in "Waiting for you" too; an empty group is not there', () => {
    const wait = 'waiting';
    expect(
      order(one('a', wait, true), one('b', wait), one('c', 'working'), one('d', wait, true), one('e', wait)),
    ).toEqual(['you: (a) b (d) e', 'work: c']);
    expect(order(one('a', 'done', true), one('b', 'done'), one('c', 'working', true))).toEqual([
      'quiet: b',
      'bg: (a) (c)',
    ]);
    expect(order()).toEqual([]);
  });
});
