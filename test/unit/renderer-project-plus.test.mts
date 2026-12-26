// The "+" menu, the empty window and a new tab of the new project page (docs/renderer-inventory.md P6, P26, P27, P28,
// P29 and §7.2 N2, N3; m05 S7, request 9), over the fake bridge. The items of the menu are read from the legacy markup
// (renderer/index.html #adds) and from the items renderer/project-page.js makes and where it puts them, not typed here.
// Not here: the items of the plugins (`host.pages.addButton`, request 16); "Companion session…" is shown only while the
// "Roadmap" plugin is on the page (`roadmapOn`), so it stays hidden while the plugin is off (what it opens: renderer-project-companions.test.mts).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Effect, Layer } from 'effect';
import { TestGlobalEvents, TestHtmlHost } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { ProjectFrame } from '../../renderer/next/src/frame.ts';
import { pageLayer } from '../../renderer/next/src/mount.ts';
import { startShell } from '../../renderer/next/src/shared/shell.ts';
import { ROOT } from './legacy-page.mts';
import { LEGACY_SIDE, recorded } from './legacy-record.mts';
import { stubPage } from './projects-page.mts';

const LEGACY = fs.readFileSync(path.join(ROOT, 'renderer', 'project-page.js'), 'utf8');
const MARKUP = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', 'en.json'), 'utf8')) as Record<
  string,
  string
>;

type Item = { readonly id: string; readonly icon: string; readonly color: string; readonly label: string };
type Entry = Item & { readonly hidden: boolean };

/** The children of #adds in renderer/index.html: their id, icon, colour, words and `hidden`. */
const markupItems = (): Entry[] => {
  const adds = /<div id="adds">([\s\S]*?)<\/div>\n/.exec(MARKUP)?.[1] ?? '';
  return [...adds.matchAll(/<div ([^>]*)>([^<]*)/g)].map(([, attrs = '', words = '']) => {
    const attr = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1] ?? '';
    const key = attr('data-i18n');
    return {
      id: attr('id'),
      icon: attr('data-icon'),
      color: attr('data-color'),
      label: key ? (EN[key] ?? words) : words,
      hidden: / hidden(?=[ >]|$)/.test(` ${attrs}`),
    };
  });
};

/** The items the legacy page makes in code, in the order of the code, and where each is put. */
const madeItems = () =>
  [
    ...LEGACY.matchAll(
      /el\.id = '(\w+)';\s*el\.dataset\.icon = '(\w+)';\s*el\.dataset\.color = '(#\w+)';\s*el\.dataset\.i18n = '([\w.]+)';[^]*?(?:\$\('(\w+)'\)\.after\(el\)|(menu)\.appendChild\(el\))/g,
    ),
  ].map(([block = '', id = '', icon = '', color = '', key = '', after = '']) => ({
    item: { id, icon, color, label: EN[key] ?? '', hidden: /el\.hidden = true;/.test(block) },
    after,
  }));

/** The menu as the legacy page has it after it is built: the markup, then each made item at its place. */
const legacyMenu = (): Entry[] => {
  const list = markupItems();
  for (const { item, after } of madeItems()) {
    const at = after ? list.findIndex((e) => e.id === after) + 1 : list.length;
    list.splice(at, 0, item);
  }
  return list;
};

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
  /** The children of an element with this id: their id (or `data-for`), `hidden`, icon and colour, and words. */
  readonly kids: (id: string) => readonly Entry[];
  readonly press: (id: string) => Effect.Effect<void>;
  /** The menu "+" tells the page that a press outside, a blur or Esc closes it. */
  readonly leaves: (how: 'close' | 'esc') => Effect.Effect<void>;
  readonly panes: () => readonly (readonly [string | undefined, boolean])[];
  readonly given: (sid: string) => any;
  /** What the mount of the plugins was last given. */
  readonly plugins: () => any;
  readonly questions: () => readonly string[];
  /** The tooltips of the state "failed". */
  readonly tips: () => readonly (string | undefined)[];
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
        kids: (id) =>
          (byId(id)?.children ?? []).flatMap((c) =>
            c._tag === 'Element'
              ? [
                  {
                    id: c.attrs['id'] ?? c.attrs['data-for'] ?? '',
                    icon: c.attrs['data-icon'] ?? '',
                    color: c.attrs['data-color'] ?? '',
                    label: words(c),
                    hidden: 'hidden' in c.attrs,
                  },
                ]
              : [],
          ),
        press: (id) =>
          Effect.suspend(() => {
            const el = byId(id) ?? (page.all(Locator.attr('data-for', id))[0] as TestHost.TestElement | undefined);
            if (!el) throw new Error(`no element ${id}`);
            Locator.fire(el, 'click', {});
            return wait();
          }),
        leaves: (how) =>
          Effect.suspend(() => {
            mount('PlusPlace')?.answer(how);
            return wait();
          }),
        panes: () =>
          all('project.pane').map((p) => [p.attrs['data-sid'], (p.attrs['class'] ?? '').split(' ').includes('on')]),
        given: (sid) => mount('Xterm', sid)?.mount.args,
        plugins: () => mount('Plugins')?.mount.args,
        questions: () => all('dialog.root').map(Locator.textOf),
        tips: () =>
          page.all(Locator.attr('data-state', 'failed')).map((e) => (e as TestHost.TestElement).attrs['title']),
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

  /** What the menu shows: every child, as in `legacyMenu`, with the dynamic ones left out. */
  const shownOf = (list: readonly Entry[]) => list.map(({ id, hidden }) => [id, hidden] as const);

  it('P28, N2: the items of the "+" menu, their icons, colours and words, in the order of the legacy menu', async () => {
    const legacy = legacyMenu();
    // The table read from the legacy code is the one the request was written against.
    expect(legacy.map((e) => e.id)).toEqual([
      'addClaude',
      'addClaudeBypass',
      'addCredits',
      'addCodex',
      'addShell',
      'addCompanion',
      'addsSep',
      'addAgents',
      'addsAgents',
      'addsDlgSep',
      'addAgentsDlg',
      'addHistory',
    ]);
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const now = page.kids('adds');
        expect(now.map(({ id, icon, color, label }) => ({ id, icon, color, label }))).toEqual(
          legacy.map(({ id, icon, color, label }) => ({ id, icon, color, label })),
        );
        // With no key, no agents and no history to turn on: the made items that start hidden stay so; the divider shows
        // once the agents are read, since "Claude without permission prompts" is always there.
        expect(shownOf(now)).toEqual(
          shownOf(legacy).map(([id, hidden]) => [id, id === 'addsSep' ? false : hidden] as const),
        );
      }),
    );
  });

  const plusRecord = recorded('plus-menu');
  it(`${LEGACY_SIDE}: the recorded "+" menu is the one of its markup and code`, () => {
    plusRecord.legacy(Object.fromEntries(legacyMenu().map(({ id, ...item }) => [id, item])));
  });
  it('P28, N2: the recorded items of the "+" menu: order, icons, colours, words, and which start hidden', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const now = page.kids('adds').map(({ id, icon, color, label, hidden }) => {
          // Shown at once: "Claude without permission prompts" is always below the divider.
          if (id === 'addsSep') expect(hidden).toBe(false);
          return [id, { icon, color, label, hidden: id === 'addsSep' || hidden }] as const;
        });
        plusRecord.sameAll(Object.fromEntries(now));
      }),
    );
  });

  it('P28: "Claude Agent · credits" only with a key, "Turn on change history" only while main says it can be turned on', async () => {
    await open(
      {
        'apikey:get': () => ({ has: true, masked: 'sk-…', cmd: '', budget: 0, model: '' }),
        'projects:canHistory': () => ({ git: false }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          const hiddenOf = (id: string) => page.kids('adds').find((e) => e.id === id)?.hidden;
          expect(hiddenOf('addCredits')).toBe(false);
          // History is asked when the menu opens, not before.
          expect(hiddenOf('addHistory')).toBe(true);
          yield* page.press('plus');
          expect(page.args('projects:canHistory')).toEqual([['p1']]);
          expect(hiddenOf('addHistory')).toBe(false);
          expect(page.kids('adds').at(-1)?.id).toBe('addHistory');
        }),
    );
  });

  it('P28: the agents of the system after the divider, found and turned on and not built in; "Agents >" after them', async () => {
    await open({ 'agents:list': () => SYSTEM, 'agents:named': () => NAMED }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const ids = page.kids('adds').map((e) => e.id);
        // The legacy page puts them before #addsDlgSep and then moves "Agents >" after the last of them.
        expect(ids.slice(ids.indexOf('addsSep'), ids.indexOf('addsDlgSep') + 1)).toEqual([
          'addsSep',
          'addsAgents',
          'addAgent-grok',
          'addAgents',
          'addsDlgSep',
        ]);
        expect(page.kids('adds').find((e) => e.id === 'addAgent-grok')).toMatchObject({
          icon: 'bot',
          color: '#20A98C',
          label: 'Grok',
          hidden: false,
        });
        yield* page.press('addAgent-grok');
        expect(page.args('term:create')).toEqual([['agent:grok', 120, 40, { human: true }]]);
      }),
    );
  });

  it('N3: an item with no colour of its own is drawn in the grey of the theme (project-page.js:1673)', async () => {
    const drawn = (page: Page) =>
      JSON.stringify(page.byId('addAgentsDlg')?.children[0], (k, v) => (k === 'parent' ? undefined : v));
    const look = { id: 'x', kind: 'dark', ui: 'kermach', window: { muted: '#123456' }, terminal: null };
    const first = () => ({ look, dict: null, tabIcons: [], prefs: { imported: true } });
    await open({ 'agents:named': () => NAMED, 'settings:first': first }, (page) =>
      Effect.sync(() => expect(drawn(page)).toContain('#123456')),
    );
  });

  it('N3: "Agents >": the agents of the project, a divider, the others; each opens Claude with --agent, by a person', async () => {
    await open({ 'agents:named': () => NAMED }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.kids('adds').find((e) => e.id === 'addAgents')?.hidden).toBe(false);
        yield* page.press('plus');
        yield* page.press('addAgents');
        expect(page.byId('addsAgents')?.attrs['hidden']).toBeUndefined();
        expect(page.kids('addsAgents').map((e) => e.id)).toEqual([
          'addClaudeAgent-reviewer',
          'addsAgentsSep',
          'addClaudeAgent-writer',
          'addClaudeAgent-tools:helper',
        ]);
        const first = page.byId('addClaudeAgent-reviewer');
        expect(first?.attrs).toMatchObject({
          'data-claude-agent': 'reviewer',
          'data-source': 'project',
          'data-icon': 'bot',
          'data-color': '#2091F6',
          title: 'Claude, agent reviewer (project) — reads the diff',
        });
        expect(page.byId('addClaudeAgent-tools:helper')?.attrs).toMatchObject({ 'data-plugin': 'tools' });
        yield* page.press('addClaudeAgent-writer');
        expect(page.args('term:create')).toEqual([['claude', 120, 40, { agent: 'writer', human: true }]]);
        expect(page.byId('adds')?.attrs['class'] ?? '').not.toContain('open');
      }),
    );
  });

  it('N3: without named agents there is no "Agents >"', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        expect(page.kids('adds').find((e) => e.id === 'addAgents')?.hidden).toBe(true);
      }),
    );
  });

  it('P28: the agents are read at the start, when the menu opens and when the settings change, one read after another', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const reads = ['apikey:get', 'agents:list', 'agents:named', 'projects:canHistory'];
        expect(page.calls(...reads)).toEqual(['apikey:get', 'agents:list', 'agents:named']);
        yield* page.press('plus');
        expect(page.calls(...reads).slice(3)).toEqual([
          'projects:canHistory',
          'apikey:get',
          'agents:list',
          'agents:named',
        ]);
        page.fake.fire('settings:changed', { uiZoom: 100, termFont: 17, plugins: {}, agents: {} });
        yield* page.wait();
        expect(page.calls(...reads).slice(7)).toEqual(['apikey:get', 'agents:list', 'agents:named']);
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
          const shown = page
            .kids('adds')
            .filter((e) => !e.hidden)
            .map((e) => e.id);
          expect(shown).toContain('addAgent-grok');
          expect(shown).toContain('addCredits');
          expect(page.args('term:log')).toContainEqual([expect.stringMatching(/^агенты из системы: .*no link/)]);
          expect(page.calls('agents:named')).toHaveLength(1);
        }),
    );
  });

  it('N2: "+" and "+ New tab" open the menu, a second press closes it, the other one takes it; Esc, a press outside or a blur close it', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        const cls = (id: string) => (page.byId(id)?.attrs['class'] ?? '').split(' ').filter(Boolean);
        const tested = () => page.byId('adds')?.attrs['data-testid'];
        expect(cls('adds')).toEqual([]);
        expect(tested()).toBeUndefined();
        yield* page.press('plus');
        expect(cls('adds')).toEqual(['open']);
        expect(tested()).toBe('project.plus');
        expect(cls('plus')).toContain('open');
        yield* page.press('plus');
        expect(cls('adds')).toEqual([]);
        expect(cls('plus')).not.toContain('open');
        yield* page.press('newTab');
        expect(cls('adds')).toEqual(['open']);
        expect(cls('newTab')).toContain('open');
        yield* page.press('plus');
        expect(cls('adds')).toEqual(['open']);
        expect(cls('newTab')).not.toContain('open');
        expect(cls('plus')).toContain('open');
        const shown = page.given('a').focus;
        yield* page.leaves('esc');
        expect(cls('adds')).toEqual([]);
        // Esc gives the focus back to the terminal on the screen; a press outside and a blur do not.
        expect(page.given('a').focus).not.toBe(shown);
        yield* page.press('newTab');
        const again = page.given('a').focus;
        yield* page.leaves('close');
        expect(cls('adds')).toEqual([]);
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
          yield* page.press('plus');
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
        yield* page.press('plus');
        yield* page.press('addCodex');
        expect(page.panes()).toEqual([
          ['a', false],
          ['new-codex', true],
        ]);
        expect(page.args('term:list')).toHaveLength(lists);
        expect(page.byId('adds')?.attrs['class'] ?? '').not.toContain('open');
      }),
    );
  });

  it('P26: a new tab that main refuses gets its own "Error" tab, shown, with the words in red; the journal says so', async () => {
    await open({ 'term:create': () => ({ error: 'claude.exe not found' }) }, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('plus');
        yield* page.press('addClaude');
        const panes = page.panes();
        expect(panes).toHaveLength(2);
        const [sid, on] = panes[1] ?? [];
        expect(sid).toMatch(/^-\d+$/);
        expect(on).toBe(true);
        expect(page.given(sid ?? '')).toMatchObject({ failure: 'claude.exe not found', notice: '' });
        expect(page.byId('curTab')?.children.map(words).join('')).toContain('Error');
        // P14: the reason stands in the tooltip of the state, in the strip and in the list (project-page.js:866-868).
        expect(page.tips()).toEqual(['failed to start: claude.exe not found', 'failed to start: claude.exe not found']);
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
        expect(page.tips()).toEqual([
          'failed to start: the daemon did not start',
          'failed to start: the daemon did not start',
        ]);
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
        const buttons = page.kids('emptyBtns');
        const items = page.kids('adds');
        expect(buttons.map((b) => b.id)).toEqual(['addClaude', 'addCodex', 'addShell', 'more']);
        for (const b of buttons.slice(0, 3)) expect(b.label).toBe(items.find((i) => i.id === b.id)?.label);
        expect(buttons[3]?.label).toBe('More ›');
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
        expect((page.byId('adds')?.attrs['class'] ?? '').split(' ').sort()).toEqual(['open', 'rest']);
        yield* page.press('more');
        expect(page.byId('adds')?.attrs['class'] ?? '').toBe('');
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

  it('P28: "Turn on change history" asks as the Projects window does, then turns it on', async () => {
    await open(
      {
        'projects:canHistory': () => ({ git: true }),
        'projects:enableHistory': () => ({ ok: true, files: 3, n: 1, own: true }),
      },
      (page) =>
        Effect.gen(function* () {
          yield* page.measured();
          yield* page.press('plus');
          yield* page.press('addHistory');
          const [words] = page.questions();
          expect(words).toContain('Keep change history in “Shop”?');
          expect(words).toContain('The project has its own git.');
          yield* page.answer(true);
          expect(page.args('projects:enableHistory')).toEqual([['p1']]);
          expect(page.args('term:log')).toContainEqual(['история изменений включена из окна проекта']);
        }),
    );
  });

  it('P28: "Agents…" opens the window of the agents', async () => {
    await open({}, (page) =>
      Effect.gen(function* () {
        yield* page.measured();
        yield* page.press('plus');
        yield* page.press('addAgentsDlg');
        expect(page.questions()).toHaveLength(1);
        expect(page.byId('adds')?.attrs['class'] ?? '').toBe('');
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
        yield* page.press('plus');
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
