// The "+" menu, the empty window and a new tab of the new project page (docs/renderer-inventory.md P6, P26, P27, P28,
// P29 and §7.2 N2, N3; m05 S7, request 9), over the fake bridge. The keys of the menu and its place are those of every menu:
// renderer-dialogs.test.mts and test/smoke/dialogs-next.cjs. What "Companion session…" opens: renderer-project-companions.test.mts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { plusEntries } from '../../renderer/next/src/project/plus.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { stubPage } from './projects-page.mts';

type Entry = { readonly id: string; readonly label: string };

/** A tab as main lists it. */
const tab = (sid: string, more: Record<string, unknown> = {}) => ({
  sid,
  kind: 'shell',
  title: sid,
  color: '',
  alive: true,
  ...more,
});
const SIZE = { cols: 120, rows: 40 };
const NAMED = [
  { name: 'reviewer', source: 'project', description: 'reads the diff' },
  { name: 'writer', source: 'user', description: '' },
  { name: 'tools:helper', source: 'user', description: 'from a plugin', plugin: 'tools' },
];
const SYSTEM = [
  { id: 'grok', title: 'Grok', file: 'grok', builtin: false, enabled: true, found: true, pics: false },
  { id: 'claude', title: 'Claude', file: 'claude', builtin: true, enabled: true, found: true, pics: false },
  { id: 'aider', title: 'Aider', file: 'aider', builtin: false, enabled: false, found: true, pics: false },
];
/** What main answers when nothing else is said: no key, no agents, history can be turned on, no autostart. */
const BASE: Record<string, FakeHandler> = {
  'settings:first': () => ({ look: null, dict: null, tabIcons: [], prefs: { imported: true } }),
  'settings:get': () => ({ uiZoom: 100, termFont: 17, plugins: {}, agents: {} }),
  'term:attach': () => ({ ok: true }),
  'project:info': () => ({ id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder' }),
  'term:list': () => ({ sessions: [tab('a')] }),
  'apikey:get': () => ({ has: false, masked: '', cmd: '', budget: 0, model: '' }),
  'agents:list': () => [],
  'agents:named': () => [],
  'projects:canHistory': () => false,
  'app:autostart': () => '',
  'layout:get': () => null,
  'term:create': (kind: string) => ({ session: tab(`new-${kind}`, { kind }) }),
};

type Page = {
  readonly fake: Fake;
  readonly calls: (...chs: string[]) => readonly string[];
  readonly args: (ch: string) => readonly (readonly unknown[])[];
  readonly measured: () => Effect.Effect<void>;
  readonly byId: (id: string) => TestHost.TestElement | undefined;
  /** The buttons of the empty window: their `data-for` and words. */
  readonly buttons: () => readonly Entry[];
  /** The ids of the open menu's items, those of the menus beside it too, in their order; null while it is closed. */
  readonly menu: () => readonly string[] | null;
  /** An item of the menu. */
  readonly item: (id: string) => TestHost.TestElement | undefined;
  readonly press: (id: string) => Effect.Effect<void>;
  /** A key on a button. */
  readonly key: (id: string, name: string) => Effect.Effect<void>;
  /** The menu tells the page that a press outside or Esc closes it. */
  readonly leaves: (how: 'close' | 'esc') => Effect.Effect<void>;
  readonly panes: () => readonly (readonly [string | undefined, boolean])[];
  readonly given: (sid: string) => any;
  /** What the mount of the plugins was last given. */
  readonly plugins: () => any;
  readonly questions: () => readonly string[];
  /** What the rows of the list say of a tab that did not start. */
  readonly tips: () => readonly string[];
  readonly answer: (yes: boolean) => Effect.Effect<void>;
  readonly wait: (ms?: number) => Effect.Effect<void>;
};

/** A part of a layout is measured in a box of its own (`.lmeasure`): its size here is the box's, in percent. */
vi.mock('../../renderer/next/src/terminal/fit.ts', async (actual) => ({
  ...(await actual<object>()),
  measureTerminal: (host: { className: string; style: Record<string, string> }) => {
    const pct = (css: string) => Number(/([\d.]+)%/.exec(css)?.[1]);
    return host.className === 'lmeasure'
      ? { cols: pct(host.style['width']!), rows: pct(host.style['height']!) }
      : { cols: 99, rows: 33 };
  },
}));

const words = (el: TestHost.TestNode): string =>
  el._tag === 'Text' ? el.text : el.tag === 'svg' ? '' : el.children.map(words).join('');

describe('renderer/next: the "+" menu, the empty window and a new tab of the project window', () => {
  beforeEach(() => void stubPage());
  afterEach(() => void vi.unstubAllGlobals());

  const open = <A,>(handlers: Record<string, FakeHandler>, use: (page: Page) => Effect.Effect<A>) => {
    const fake = makeFake({ ...BASE, ...handlers });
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
      const byId = (id: string) => page.all(Locator.attr('id', id))[0] as TestHost.TestElement | undefined;
      const itemOf = (id: string) => page.all(Locator.attr('data-id', id))[0] as TestHost.TestElement | undefined;
      const all = (id: string) => page.all(Locator.testId(id)) as readonly TestHost.TestElement[];
      return yield* use({
        fake,
        calls: (...chs) => fake.calls.filter((c) => chs.includes(c.ch)).map((c) => c.ch),
        args: (ch) => fake.calls.filter((c) => c.ch === ch).map((c) => c.args),
        measured: () =>
          Effect.suspend(() => {
            mount('TermArea')?.answer({ font: true, ...SIZE });
            return wait();
          }),
        byId,
        buttons: () =>
          (page.all(Locator.tag('button')) as readonly TestHost.TestElement[])
            .filter((b) => b.attrs['data-for'])
            .map((b) => ({ id: b.attrs['data-for'] ?? '', label: words(b) })),
        menu: () => {
          const [menu] = all('project.plus');
          return menu ? Locator.elements(menu).flatMap((e) => e.attrs['data-id'] ?? []) : null;
        },
        item: itemOf,
        press: (id) =>
          Effect.suspend(() => {
            const el =
              byId(id) ?? itemOf(id) ?? (page.all(Locator.attr('data-for', id))[0] as TestHost.TestElement | undefined);
            if (!el) throw new Error(`no element ${id}`);
            // As a key presses it: a mouse opens the menu beside an item by resting on it.
            Locator.fire(el, 'click', { pointerType: '', clickCount: 0 });
            return wait();
          }),
        key: (id, name) =>
          Effect.suspend(() => {
            const el = byId(id);
            if (!el) throw new Error(`no element ${id}`);
            Locator.fire(el, 'keydown', { key: name });
            return wait();
          }),
        leaves: (how) =>
          Effect.suspend(() => {
            mount('Surface')?.answer(how);
            return wait();
          }),
        panes: () =>
          all('project.pane').map((p) => [p.attrs['data-sid'], (p.attrs['class'] ?? '').split(' ').includes('on')]),
        given: (sid) => mount('Xterm', sid)?.mount.args,
        plugins: () => mount('Plugins')?.mount.args,
        questions: () => all('dialog.root').map(Locator.textOf),
        tips: () =>
          (page.all(Locator.attr('data-state', 'failed')) as readonly TestHost.TestElement[])
            .filter((el) => el.parent?._tag !== 'Element' || el.parent.attrs['id'] !== 'curTab')
            .map(Locator.textOf),
        answer: (yes) =>
          Effect.suspend(() => {
            const [button] = all(yes ? 'dialog.ok' : 'dialog.cancel');
            if (!button) throw new Error('no question');
            Locator.fire(button, 'click', {});
            return wait();
          }),
        wait,
      });
    });
    const layer = Layer.mergeAll(pageLayer(fake.layer), TestHost.layer(), TestGlobalEvents.layer, TestHtmlHost.layer());
    return Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(layer)));
  };

  /** The ids of the entries, a head as its words, the items beside one in a list after it. */
  const outline = (entries: ReturnType<typeof plusEntries>): readonly unknown[] =>
    entries.flatMap((it): readonly unknown[] =>
      it === '-' ? [it] : 'head' in it ? [it.head] : it.items ? [it.id, outline(it.items)] : [it.id],
    );
  const en = (_: string, text: string, v: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, k: string) => String(v[k]));
  const button = (id: string) => ({ id, label: id, icon: 'plus', color: '#8D91A5' });
  const NONE = {
    at: 'newTab',
    roadmap: false,
    buttons: [],
    credits: false,
    bypass: false,
    system: [],
    named: [],
  } as const;

  it('P28, N2, N3: every item, each in its group, and when it is there (D-103)', () => {
    // Always there.
    expect(outline(plusEntries(en, NONE))).toEqual([
      'Agents',
      'addClaude',
      'addCodex',
      '-',
      'Without an agent',
      'addShell',
      '-',
      'Special',
      'addClaudeBypass',
      '-',
      'addAgentsDlg',
    ]);
    // With a key, "Roadmap", an agent of the system, named ones, and the plugins, of which one is not ours.
    const PLUGINS = ['addGitMultiShow', 'addOwn', 'addPrompts', 'addMarkdownOpen', 'addBrowser', 'addGitMulti'];
    const all = {
      at: 'newTab',
      roadmap: true,
      credits: true,
      bypass: false,
      system: [
        {
          id: 'grok',
          title: 'Grok',
        },
      ],
      named: NAMED.map(
        (a) =>
          ({
            ...a,
            plugin: '',
            source: a.source === 'project' ? 'project' : 'user',
          }) as const,
      ),
      buttons: [...PLUGINS, 'addMarkdownNew'].map(button),
    } as const;
    const named = [
      'addAgents',
      [
        'From this project',
        'addClaudeAgent-reviewer',
        '-',
        'Yours',
        'addClaudeAgent-writer',
        'addClaudeAgent-tools:helper',
      ],
    ];
    const pages = [
      'addPages',
      ['addMarkdownNew', 'addMarkdownOpen', 'addPrompts', 'addGitMulti', 'addGitMultiShow', 'addOwn'],
    ];
    const special = ['-', 'Special', 'addCompanion', 'addCredits', 'addClaudeBypass', '-', 'addAgentsDlg'];
    expect(outline(plusEntries(en, all))).toEqual([
      'Agents',
      'addClaude',
      'addCodex',
      'addAgent-grok',
      ...named,
      '-',
      'Without an agent',
      'addShell',
      'addBrowser',
      ...pages,
      ...special,
    ]);
    // From "More ›" of the empty window: Claude, Codex and Terminal are buttons beside it.
    expect(outline(plusEntries(en, { ...all, at: 'more' }))).toEqual([
      'Agents',
      'addAgent-grok',
      ...named,
      '-',
      'Without an agent',
      'addBrowser',
      ...pages,
      ...special,
    ]);
    expect(outline(plusEntries(en, { ...NONE, at: 'more' }))).toEqual([
      'Special',
      'addClaudeBypass',
      '-',
      'addAgentsDlg',
    ]);
  });

  it('every item says in a line what it does, and a project without permission prompts says so at Claude', () => {
    const noted = (has: Partial<Parameters<typeof plusEntries>[1]>) =>
      new Map(
        plusEntries(en, { ...NONE, ...has }).flatMap((it) =>
          it === '-' || 'head' in it ? [] : [[it.id, [it.note, it.warn === true]] as const],
        ),
      );
    const usual = noted({ buttons: ['addPrompts', 'addGitMulti', 'addGitMultiShow', 'addOwn'].map(button) });
    expect(usual.get('addClaude')).toEqual(['Asks before it changes or runs something', false]);
    expect(usual.get('addClaudeBypass')).toEqual(['Runs commands without asking you', true]);
    expect(usual.get('addPages')).toEqual(['Prompts, several agents, addOwn', false]);
    expect([...usual].filter(([, [note]]) => !note).map(([id]) => id)).toEqual(['addAgentsDlg']);
    const free = noted({ bypass: true });
    expect(free.get('addClaude')).toEqual(['Runs commands without asking you', true]);
    expect(free.get('addCodex')).toEqual(['Asks before it changes or runs something', false]);
  });

  it('P28: what main says is in the menu: the key, the agents found, turned on and not built in, the setting of the project', async () => {
    const project = { id: 'p1', name: 'Shop', path: 'D:/work/shop', color: '#3366cc', icon: 'folder', bypass: true };
    await open(
      {
        'apikey:get': () => ({ has: true, masked: 'sk-…', cmd: '', budget: 0, model: '' }),
        'agents:list': () => SYSTEM,
        'project:info': () => project,
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          expect(page.menu()).toBeNull();
          yield* page.press('newTab');
          expect(page.menu()).toEqual([
            'addClaude',
            'addCodex',
            'addAgent-grok',
            'addShell',
            'addCredits',
            'addClaudeBypass',
            'addAgentsDlg',
          ]);
          expect(words(page.item('addClaude')!)).toBe('ClaudeRuns commands without asking you');
          yield* page.press('addAgent-grok');
          expect(page.args('term:create')).toEqual([['agent:grok', 120, 40, { human: true }]]);
        }),
    );
  });

  it('N3: a named agent opens Claude with --agent, by a person; its hint has its whole description', async () => {
    await open({ 'agents:named': () => NAMED }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('newTab');
        expect(page.item('addClaudeAgent-reviewer')?.attrs).toMatchObject({
          title: 'Claude, agent reviewer (project) — reads the diff',
        });
        yield* page.press('addAgents');
        yield* page.press('addClaudeAgent-writer');
        expect(page.args('term:create')).toEqual([['claude', 120, 40, { agent: 'writer', human: true }]]);
        expect(page.menu()).toBeNull();
      }),
    );
  });

  it('P28: the agents are read at the start, when the menu opens and when the settings change, one read after another', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const reads = ['apikey:get', 'agents:list', 'agents:named'];
        expect(page.calls(...reads)).toEqual(['apikey:get', 'agents:list', 'agents:named']);
        yield* page.press('newTab');
        expect(page.calls(...reads).slice(3)).toEqual(['apikey:get', 'agents:list', 'agents:named']);
        page.fake.fire('settings:changed', { uiZoom: 100, termFont: 17, plugins: {}, agents: {} });
        yield* page.wait();
        expect(page.calls(...reads).slice(6)).toEqual(['apikey:get', 'agents:list', 'agents:named']);
      }),
    );
  });

  it('P28: a read whose call fails keeps the items it has not read again, and the journal says so', async () => {
    let reads = 0;
    await open(
      {
        'apikey:get': () => ({ has: true, masked: 'k', cmd: '', budget: 0, model: '' }),
        'agents:list': () => {
          if (++reads > 1) throw new Error('no link');
          return SYSTEM;
        },
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          page.fake.fire('settings:changed', { uiZoom: 100, termFont: 17, plugins: {}, agents: {} });
          // A read whose call fails is tried twice more, 100 ms apart (adapter/call.ts).
          yield* page.wait(400);
          expect(reads).toBe(4);
          expect(page.args('term:log')).toContainEqual([expect.stringMatching(/^агенты из системы: .*no link/)]);
          expect(page.calls('agents:named')).toHaveLength(1);
          yield* page.press('newTab');
          expect(page.menu()).toContain('addAgent-grok');
          expect(page.menu()).toContain('addCredits');
        }),
    );
  });

  it('N2: "New tab" opens the menu and says that it is open; Esc and a press outside close it', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const said = () => page.byId('newTab')?.attrs['aria-expanded'];
        expect([page.menu(), said()]).toEqual([null, 'false']);
        yield* page.press('newTab');
        expect(page.menu()).toContain('addClaude');
        expect(said()).toBe('true');
        const shown = page.given('a').focus;
        yield* page.leaves('esc');
        expect([page.menu(), said()]).toEqual([null, 'false']);
        // Esc gives the focus to the terminal on the screen, wherever the button was pressed from.
        expect(page.given('a').focus).not.toBe(shown);
        yield* page.press('newTab');
        const again = page.given('a').focus;
        yield* page.leaves('close');
        expect(page.menu()).toBeNull();
        expect(page.given('a').focus).toBe(again);
        expect(page.args('term:create')).toEqual([]);
      }),
    );
  });

  it('P29: each item opens its kind with `human: true`; only "Claude without permission prompts" adds `bypass` (t851)', async () => {
    await open({ 'apikey:get': () => ({ has: true, masked: 'k', cmd: '', budget: 0, model: '' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        for (const id of ['addClaude', 'addClaudeBypass', 'addCredits', 'addCodex', 'addShell']) {
          yield* page.press('newTab');
          yield* page.press(id);
        }
        expect(page.args('term:create')).toEqual([
          ['claude', 120, 40, { human: true }],
          ['claude', 120, 40, { human: true, bypass: true }],
          ['credits', 120, 40, { human: true }],
          ['codex', 120, 40, { human: true }],
          ['shell', 120, 40, { human: true }],
        ]);
      }),
    );
  });

  it('P29: a new tab is shown at once, before a new list; an item closes the menu', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const lists = page.args('term:list').length;
        yield* page.press('newTab');
        yield* page.press('addCodex');
        expect(page.panes()).toEqual([
          ['a', false],
          ['new-codex', true],
        ]);
        expect(page.args('term:list')).toHaveLength(lists);
        expect(page.menu()).toBeNull();
      }),
    );
  });

  it('P26: a new tab that main refuses gets its own "Error" tab, shown, with the words in red; the journal says so', async () => {
    await open({ 'term:create': () => ({ error: 'claude.exe not found' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('newTab');
        yield* page.press('addClaude');
        const panes = page.panes();
        expect(panes).toHaveLength(2);
        const [sid, on] = panes[1] ?? [];
        expect(sid).toMatch(/^-\d+$/);
        expect(on).toBe(true);
        expect(page.given(sid ?? '')).toMatchObject({ failure: 'claude.exe not found', notice: '' });
        expect(page.byId('curTab')?.children.map(words).join('')).toContain('Error');
        // P14: the reason stands in the words of the row.
        expect(page.tips()).toEqual(['Did not start: claude.exe not found']);
        expect(page.args('term:log')).toContainEqual(['не открыл claude: claude.exe not found']);
        expect(page.args('term:attach').map(([s]) => s)).not.toContain(sid);
      }),
    );
  });

  it('P26: a first list that main refuses: the window shows an "Error" tab with its words, and no empty window', async () => {
    await open({ 'term:list': () => ({ error: 'the daemon did not start' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const panes = page.panes();
        expect(panes).toHaveLength(1);
        expect(panes[0]?.[1]).toBe(true);
        expect(page.given(panes[0]?.[0] ?? '')).toMatchObject({ failure: 'the daemon did not start' });
        expect(page.tips()).toEqual(['Did not start: the daemon did not start']);
        expect(page.byId('empty')?.attrs['hidden']).toBe('');
        expect(page.args('app:autostart')).toEqual([]);
      }),
    );
  });

  it('P26, P34: in a layout the "Error" tab of a refused first list stands in the focused part at once (project-page.js:467, :2804)', async () => {
    const saved = {
      v: 1,
      kind: 'cols2',
      fr: [0.5],
      parts: [
        { sid: 'a', kind: 'shell', n: 0 },
        { sid: 'b', kind: 'shell', n: 1 },
      ],
      focus: 1,
    };
    await open({ 'term:list': () => ({ error: 'the daemon did not start' }), 'layout:get': () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const panes = page.panes();
        expect(panes).toHaveLength(1);
        expect(panes[0]?.[1]).toBe(true);
        // The legacy `place` writes the file 300 ms after it: the part has the "Error" tab, the other keeps its key.
        yield* page.wait(400);
        expect(page.args('layout:set').at(-1)).toEqual([
          { ...saved, parts: [saved.parts[0], { sid: panes[0]?.[0], kind: 'shell', n: -1 }] },
        ]);
      }),
    );
  });

  it('P26: a first list whose call fails gets no "Error" tab: the journal says so, as before (project-page.js:2804 has no try)', async () => {
    await open(
      {
        'term:list': () => {
          throw new Error('no link');
        },
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          expect(page.panes()).toEqual([]);
          expect(page.args('term:log')).toContainEqual([
            expect.stringMatching(/^список терминалов не получен: .*no link/),
          ]);
          expect(page.byId('empty')?.attrs['hidden']).toBe('');
        }),
    );
  });

  it('P27: a window with tabs never shows the empty window, not even before their list has come (project-page.js:2810)', async () => {
    let second: (value: unknown) => void = () => {};
    let lists = 0;
    await open(
      {
        'term:list': () =>
          ++lists === 1 ? { sessions: [tab('a')] } : new Promise((r) => (second = () => r({ sessions: [tab('a')] }))),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          expect(lists).toBe(2);
          expect(page.panes()).toEqual([]);
          expect(page.byId('empty')?.attrs['hidden']).toBe('');
          second(undefined);
          yield* page.wait();
          expect(page.panes()).toEqual([['a', true]]);
          expect(page.byId('empty')?.attrs['hidden']).toBe('');
        }),
    );
  });

  it('P27: the empty window comes after the first list, with Claude, Codex, Terminal and "More ›"; its buttons are the items', async () => {
    let answer: (value: unknown) => void = () => {};
    const slow = new Promise((r) => (answer = r));
    await open({ 'term:list': () => slow }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.byId('empty')?.attrs['hidden']).toBe('');
        answer({ sessions: [] });
        yield* page.wait();
        expect(page.byId('empty')?.attrs['hidden']).toBeUndefined();
        expect(page.args('app:autostart')).toEqual([[]]);
        expect(page.buttons()).toEqual([
          { id: 'addClaude', label: 'Claude' },
          { id: 'addCodex', label: 'Codex' },
          { id: 'addShell', label: 'Terminal' },
          { id: 'more', label: 'More ›' },
        ]);
        yield* page.press('addShell');
        expect(page.args('term:create')).toEqual([['shell', 120, 40, { human: true }]]);
        expect(page.byId('empty')?.attrs['hidden']).toBe('');
      }),
    );
  });

  it('P27: "More ›" opens the menu without Claude, Codex and Terminal under it', async () => {
    await open({ 'term:list': () => ({ sessions: [] }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('more');
        expect(page.menu()).toEqual(['addClaudeBypass', 'addAgentsDlg']);
        expect(page.byId('emptyMore')?.attrs['aria-expanded']).toBe('true');
      }),
    );
  });

  it('P27, P28: the down key opens the menu from "New tab" and from "More ›", another key does not', async () => {
    for (const id of ['newTab', 'emptyMore'])
      await open({ 'term:list': () => ({ sessions: [] }) }, (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.key(id, 'ArrowRight');
          expect([id, page.menu()]).toEqual([id, null]);
          yield* page.key(id, 'ArrowDown');
          expect([id, page.menu()?.includes('addAgentsDlg')]).toEqual([id, true]);
          expect(page.byId(id)?.attrs['aria-expanded']).toBe('true');
        }),
      );
  });

  it('P27: with KERMACH_AUTOSTART an empty window opens that kind itself, and shows no buttons', async () => {
    await open({ 'term:list': () => ({ sessions: [] }), 'app:autostart': () => 'codex' }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.args('term:create')).toEqual([['codex', 120, 40, { human: true }]]);
        expect(page.panes()).toEqual([['new-codex', true]]);
        expect(page.byId('empty')?.attrs['hidden']).toBe('');
      }),
    );
  });

  it('P28: "Add an agent…" opens the window of the agents', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('newTab');
        yield* page.press('addAgentsDlg');
        expect(page.questions()).toHaveLength(1);
        expect(page.menu()).toBeNull();
      }),
    );
  });

  it('P29, P34: a new tab in a layout starts with the size of the focused part: the first list, "+" and a plugin', async () => {
    // Two columns, 30% and 70%, the right one focused.
    const saved = { v: 1, kind: 'cols2', fr: [0.3], parts: [null, null], focus: 1 };
    const doc = document as unknown as Record<string, unknown>;
    doc['getElementById'] = (id: string) => (id === 'panes' ? { append: () => {} } : null);
    doc['createElement'] = () => ({ className: '', style: {}, remove: () => {} });
    await open({ 'layout:get': () => saved }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.args('term:list')[0]).toEqual([{ open: true, cols: 70, rows: 100 }]);
        yield* page.press('newTab');
        yield* page.press('addShell');
        expect(page.args('term:create')).toEqual([['shell', 70, 100, { human: true }]]);
        // `host.openTab` measures in the mount of the plugins, with the part the page gives it.
        expect(page.plugins()?.part).toEqual({ x: 0.3, y: 0, w: 0.7, h: 1 });
      }),
    );
  });

  it('P29: a tab a plugin opens in a layout is started with the size of the focused part (`host.openTab`)', async () => {
    const { openTabOf } = await import('../../renderer/next/src/plugins/places.ts');
    const doc = document as unknown as Record<string, unknown>;
    doc['getElementById'] = (id: string) => (id === 'panes' ? { append: () => {} } : null);
    doc['createElement'] = () => ({ className: '', style: {}, remove: () => {} });
    const made: unknown[][] = [];
    const raw = {
      log: () => undefined,
      term: { create: (...a: unknown[]) => (made.push(a), Promise.resolve({ session: { sid: 'b' } })) },
    };
    const now = { font: 13, theme: {}, part: { x: 0.3, y: 0, w: 0.7, h: 1 }, cols: 120, rows: 40 };
    await openTabOf(
      raw as never,
      () => undefined,
      () => now,
    )('shell', {}, false);
    expect(made.map((a) => a.slice(0, 3))).toEqual([['shell', 70, 100]]);
  });
});
