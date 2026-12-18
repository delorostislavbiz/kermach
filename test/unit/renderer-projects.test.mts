// The queries and the commands of the projects window (Migration 05 S5; docs/renderer-design.md §1.3, §3.2), on the fake
// bridge: renderer/next/src/adapter/projects.ts and summaries.ts. The queries run through the real cache, under a
// component on Effect's TestHost, which fails on any problem the cache reports.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Exit, Layer, Schema } from 'effect';
import { AsyncResult, Reactivity } from 'effect/reactivity';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { TestHost } from 'effect/ui/testing';
import { BRIDGE } from '../../contract/bridge.ts';
import { ClientsLayer } from '../../renderer/next/src/adapter/clients.ts';
import { Denied, IpcError } from '../../renderer/next/src/adapter/errors.ts';
import { EventHub } from '../../renderer/next/src/adapter/events.ts';
import { makeFake, type Fake, type FakeHandler } from '../../renderer/next/src/adapter/fake.ts';
import { REFUSED } from '../../renderer/next/src/adapter/lift.ts';
import * as P from '../../renderer/next/src/adapter/projects.ts';
import * as S from '../../renderer/next/src/adapter/summaries.ts';

const project = { id: 'p1', name: 'One', path: 'D:/one', color: '#fff', icon: 'folder', group: null };
const list = {
  groups: [],
  projects: [project],
  counts: { p1: 3 },
  agents: { p1: 1 },
  kinds: { p1: { claude: 1, term: 2 } },
  states: { p1: { working: 1 } },
  bg: {},
  collapsed: [],
  mode: 'list',
  section: 'all',
};
const failure = (exit: Exit.Exit<unknown, unknown>): unknown => {
  if (Exit.isSuccess(exit)) return undefined;
  const f = exit.cause.reasons.find((r) => r._tag === 'Fail');
  return f && 'error' in f ? f.error : exit.cause;
};
const clients = (fake: Fake) => ClientsLayer.pipe(Layer.provide(fake.layer));

/** Every command of projects.ts: its payload, and the arguments main's channel has to get. */
const COMMANDS: ReadonlyArray<readonly [ch: string, command: any, args: unknown, sent: readonly unknown[]]> = [
  ['projects:collapse', P.ProjectsCollapse, { payload: [['g1'], true] }, [['g1'], true]],
  ['projects:mode', P.ProjectsMode, { payload: ['tiles'] }, ['tiles']],
  ['projects:section', P.ProjectsSection, { payload: ['all'] }, ['all']],
  ['projects:open', P.ProjectOpen, { payload: 'p1' }, ['p1']],
  ['projects:pick', P.ProjectPick, { payload: ['new'] }, ['new']],
  ['projects:add', P.ProjectAdd, { payload: ['D:/one'] }, ['D:/one']],
  ['projects:presets', P.ProjectPresets, undefined, []],
  [
    'projects:create',
    P.ProjectCreate,
    { dir: 'D:/', name: 'n', git: true, preset: '' },
    [{ dir: 'D:/', name: 'n', git: true, preset: '' }],
  ],
  ['projects:update', P.ProjectUpdate, { id: 'p1', look: { pinned: true } }, ['p1', { pinned: true }]],
  ['projects:remove', P.ProjectRemove, { payload: ['p1'] }, ['p1']],
  ['projects:setGroup', P.ProjectSetGroup, { payload: ['p1', null] }, ['p1', null]],
  ['projects:orcaHas', P.OrcaHas, undefined, []],
  ['projects:orcaImport', P.OrcaImport, undefined, []],
  ['projects:canCopy', P.ProjectCanCopy, { payload: ['p1'] }, ['p1']],
  ['projects:copy', P.ProjectCopy, { payload: ['p1'] }, ['p1']],
  ['projects:isCopy', P.ProjectIsCopy, { payload: ['p1'] }, ['p1']],
  ['projects:removeCopy', P.ProjectRemoveCopy, { payload: ['p1', true] }, ['p1', true]],
  ['projects:canHistory', P.ProjectCanHistory, { payload: ['p1'] }, ['p1']],
  ['projects:enableHistory', P.ProjectEnableHistory, { payload: ['p1'] }, ['p1']],
  ['projects:groupAdd', P.GroupAdd, { payload: ['Work', 'p1'] }, ['Work', 'p1']],
  ['projects:groupRename', P.GroupRename, { payload: ['g1', 'Home'] }, ['g1', 'Home']],
  ['projects:groupMove', P.GroupMove, { payload: ['g1', -1] }, ['g1', -1]],
  ['projects:groupPlace', P.GroupPlace, { payload: ['g1', 2] }, ['g1', 2]],
  ['projects:groupRemove', P.GroupRemove, { payload: ['g1'] }, ['g1']],
];
/** The work of a command over a fake bridge, with its failure typed. */
const work = (fake: Fake, command: any, args?: unknown): Promise<Exit.Exit<unknown, unknown>> => {
  const effect: Effect.Effect<unknown, unknown, P.ProjectOpen> = command.make(args).effect;
  const layer: Layer.Layer<P.ProjectOpen, never, Layer.Success<typeof ClientsLayer>> = command.layer;
  return Effect.runPromiseExit(effect.pipe(Effect.provide(layer.pipe(Layer.provide(clients(fake))))));
};

describe('the commands of the projects (m05 S5)', () => {
  it('every channel of BRIDGE.projects has a query or a command, but the one that opens the window', () => {
    const channels = Object.values(BRIDGE.projects as Record<string, { kind: string; ch?: string }>)
      .filter((e) => e.ch)
      .map((e) => e.ch as string);
    const mine = [...COMMANDS.map(([ch]) => ch), 'projects:list', 'projects:window'];
    expect(mine.toSorted()).toEqual(channels.toSorted());
    const exported = Object.values(P).filter((v) => typeof v === 'function' && 'layer' in v);
    // The commands, the list, and the two queries of the project window (S7: renderer-project-adapter.test.mts).
    expect(exported).toHaveLength(COMMANDS.length + 3);
    expect(exported).toEqual(expect.arrayContaining([P.ProjectsList, P.ProjectInfo, P.ProjectsRail]));
  });

  it('each command calls its channel once, with the arguments of 1.3.0', async () => {
    for (const [ch, command, args, sent] of COMMANDS) {
      const fake = makeFake({ [ch]: () => ({ ok: true }) });
      await work(fake, command, args);
      expect(fake.calls, ch).toEqual([{ ch, args: sent }]);
    }
  });

  it('a rejected command is not tried again; the error of an unsaved copy keeps its files', async () => {
    const off = makeFake();
    expect(failure(await work(off, P.ProjectsMode, { payload: ['tiles'] }))).toMatchObject({ reason: 'rejected' });
    expect(off.calls).toHaveLength(1);
    const dirty = makeFake({ 'projects:removeCopy': () => ({ error: 'unsaved', dirty: ['a.txt'] }) });
    expect(failure(await work(dirty, P.ProjectRemoveCopy, { payload: ['p1', false] }))).toMatchObject({
      _tag: 'IpcError',
      message: 'unsaved',
      detail: { dirty: ['a.txt'] },
    });
  });
});

describe('the plugins of the projects window (m05 S5)', () => {
  const plugin = (answer: unknown) => makeFake({ 'plugin:call': (() => answer) as FakeHandler });

  it('the three windows open with the arguments of 1.3.0, and an error is a failure', async () => {
    const table = [
      [S.TasksOpen, ['tasks', 'tasks:open']],
      [S.AutomationsOpen, ['automations', 'auto:open', {}]],
      [S.DashboardOpen, ['dashboard', 'dashboard:open']],
    ] as const;
    for (const [command, args] of table) {
      const fake = plugin({ ok: true, again: false });
      expect(await work(fake, command)).toEqual(Exit.succeed({ ok: true }));
      expect(fake.calls).toEqual([{ ch: 'plugin:call', args }]);
    }
    expect(failure(await work(plugin({ error: 'no' }), S.TasksOpen))).toMatchObject({
      _tag: 'IpcError',
      channel: 'tasks:open',
      message: 'no',
    });
    expect(failure(await work(plugin({ error: REFUSED }), S.TasksOpen))).toBeInstanceOf(Denied);
  });

  const waits = (answer: unknown, fresh = true) => {
    const fake = plugin(answer);
    const asked = Effect.runPromiseExit(S.historyWaits(fresh).pipe(Effect.provide(clients(fake))));
    return asked.then((exit) => ({ exit, calls: fake.calls }));
  };
  it('"waiting for you" is one call, which says whether the plugin has to look again', async () => {
    for (const fresh of [false, true])
      expect(await waits({ counts: { p1: 5 } }, fresh)).toEqual({
        exit: Exit.succeed({ counts: { p1: 5 } }),
        calls: [{ ch: 'plugin:call', args: ['history', 'history:waits', fresh] }],
      });
  });

  it('a plugin that is off is a value, also when main adds an error to it; another shape is a failure', async () => {
    const off = Exit.succeed({ off: true });
    expect((await waits({ off: true })).exit).toEqual(off);
    expect((await waits({ error: 'the plugin is off', off: true })).exit).toEqual(off);
    for (const answer of [null, {}, { counts: { p1: '1' } }])
      expect(failure((await waits(answer)).exit)).toBeInstanceOf(IpcError);
  });
});

const Msg = UiSchema.TaggedEnum({ Again: {} });
/** A page that shows the list and the two counters. */
const Page = Html.component({
  name: 'Page',
  model: Schema.Null,
  message: Msg,
  queries: {
    list: { query: P.ProjectsList, args: () => ({}) },
    tasks: { query: S.TasksCount, args: () => ({}) },
    autos: { query: S.AutomationsCount, args: () => ({}) },
  },
}).make({
  init: () => null,
  update: ($, message) =>
    Msg.match(message, { Again: () => $.run(S.SummariesAgain.make({ tasks: true, automations: false })) }),
  view: (h) => {
    const of = (r: AsyncResult.AsyncResult<unknown, unknown>) => (AsyncResult.isSuccess(r) ? r.value : r._tag);
    const { list: projects, tasks, autos } = h.queries;
    return h.p(JSON.stringify({ list: of(projects), tasks: of(tasks), autos: of(autos) }));
  },
});

describe('the queries of the projects window (m05 S5)', () => {
  const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
  type Shown = Record<'list' | 'tasks' | 'autos', any>;
  const layerOf = (fake: Fake) =>
    Layer.mergeAll(P.ProjectsList.layer, S.SummariesLayer).pipe(
      Layer.provide(ClientsLayer),
      Layer.merge(EventHub.layer),
      Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer)),
      Layer.provideMerge(TestHost.layer()),
    );
  const mounted = Effect.gen(function* () {
    const root = yield* TestHost.mount(Page, {});
    yield* sleep(30);
    yield* TestHost.settle;
    return { root, shown: () => JSON.parse(root.text()) as Shown };
  });
  type Mounted = Effect.Success<typeof mounted>;
  const show = <A, E>(fake: Fake, use: (page: Mounted) => Effect.Effect<A, E, TestHost.TestHost>) =>
    Effect.runPromise(Effect.scoped(mounted.pipe(Effect.flatMap(use), Effect.provide(layerOf(fake)))));
  const answers: Record<string, () => unknown> = {
    'tasks:summary': () => ({ n: 2 }),
    'auto:summary': () => ({ n: 4, unseen: true, foreign: false }),
  };
  const bridge = (projects: () => unknown, plugins = answers) =>
    makeFake({
      'projects:list': projects,
      'plugin:call': ((_id: string, cmd: string) => plugins[cmd]?.()) as FakeHandler,
    });
  const calls = (fake: Fake, ch: string) => fake.calls.filter((c) => c.ch === ch);

  it('the page gets main’s answers as they are, each asked once', async () => {
    const fake = bridge(() => list);
    const shown = await show(fake, (page) => Effect.sync(page.shown));
    expect(shown).toEqual({
      list,
      tasks: { n: 2 },
      autos: { n: 4, unseen: true, foreign: false },
    });
    expect(calls(fake, 'projects:list')).toHaveLength(1);
    expect(calls(fake, 'plugin:call').map((c) => c.args)).toEqual(
      expect.arrayContaining([
        ['tasks', 'tasks:summary'],
        ['automations', 'auto:summary', ''],
      ]),
    );
    expect(calls(fake, 'plugin:call')).toHaveLength(2);
  });

  it('projects:changed reads the list again, and asks no plugin', async () => {
    let name = 'One';
    const fake = bridge(() => ({ ...list, projects: [{ ...project, name }] }));
    const shown = await show(fake, (page) =>
      Effect.gen(function* () {
        name = 'Two';
        fake.fire('projects:changed');
        yield* sleep(30);
        yield* TestHost.settle;
        return page.shown();
      }),
    );
    expect(shown.list.projects[0].name).toBe('Two');
    expect(calls(fake, 'projects:list')).toHaveLength(2);
    expect(calls(fake, 'plugin:call')).toHaveLength(2);
  });

  it('a project with fields the contract does not name, or with an empty picture, does not lose the list', async () => {
    const projects = [
      { ...project, later: 1 },
      { ...project, id: 'p2', image: null },
    ];
    const shown = await show(
      bridge(() => ({ ...list, projects })),
      (page) => Effect.sync(page.shown),
    );
    expect(shown.list.projects?.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2']);
  });

  it('a counter asked again keeps its answer until the new one is there; the other one is not asked', async () => {
    let n = 2;
    const fake = bridge(() => list, { ...answers, 'tasks:summary': () => ({ n }) });
    const shown = await show(fake, (page) =>
      Effect.gen(function* () {
        n = 7;
        page.root.send(Msg.Again());
        yield* TestHost.settle;
        yield* sleep(30);
        yield* TestHost.settle;
        return page.shown();
      }),
    );
    expect(shown.tasks).toEqual({ n: 7 });
    expect(calls(fake, 'plugin:call').map((c) => c.args[1])).toEqual([
      'tasks:summary',
      'auto:summary',
      'tasks:summary',
    ]);
  });
});
