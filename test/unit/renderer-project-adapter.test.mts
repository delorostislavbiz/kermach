// The commands and the queries of the project window in the adapter (Migration 05 S7, request 2; the base of the rows
// P17–P35 of docs/renderer-inventory.md), on the fake bridge. Each command calls the member of contract/bridge.ts that
// main's channel has, with the member's arguments in the order of the contract; main's `{ error }` is a failure with
// main's text, its refusal is `Denied`; adapter/fake.ts has an answer for each. The two queries run through the real
// cache, under a component on Effect's TestHost, and are asked again on their events.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Exit, Fiber, Layer, Schema, Stream } from 'effect';
import { AsyncResult, Reactivity } from 'effect/reactivity';
import { Html } from 'effect/ui/html';
import { UiSchema } from 'effect/ui';
import { TestHost } from 'effect/ui/testing';
import { BRIDGE } from '../../contract/bridge.ts';
import * as A from '../../renderer/next/src/adapter/app.ts';
import { ClientsLayer } from '../../renderer/next/src/adapter/clients.ts';
import { Denied, IpcError } from '../../renderer/next/src/adapter/errors.ts';
import { EventHub } from '../../renderer/next/src/adapter/events.ts';
import { makeFake, PROJECT_WINDOW_ANSWERS, type Fake } from '../../renderer/next/src/adapter/fake.ts';
import * as L from '../../renderer/next/src/adapter/layout.ts';
import { REFUSED } from '../../renderer/next/src/adapter/lift.ts';
import * as PL from '../../renderer/next/src/adapter/plugins.ts';
import * as P from '../../renderer/next/src/adapter/projects.ts';
import * as T from '../../renderer/next/src/adapter/terminals.ts';
import * as W from '../../renderer/next/src/adapter/windows.ts';

const failure = (exit: Exit.Exit<unknown, unknown>): unknown => {
  if (Exit.isSuccess(exit)) return undefined;
  const f = exit.cause.reasons.find((r) => r._tag === 'Fail');
  return f && 'error' in f ? f.error : exit.cause;
};
const clients = (fake: Fake) => ClientsLayer.pipe(Layer.provide(fake.layer));
/** The work of a command over a fake bridge, with its failure typed. */
const work = (fake: Fake, command: any, args?: unknown): Promise<Exit.Exit<unknown, unknown>> => {
  const effect: Effect.Effect<unknown, unknown, T.TermClose> = command.make(args).effect;
  const layer: Layer.Layer<T.TermClose, never, Layer.Success<typeof ClientsLayer>> = command.layer;
  return Effect.runPromiseExit(effect.pipe(Effect.provide(layer.pipe(Layer.provide(clients(fake))))));
};

/** Every command of the project window: its channel, its arguments, and the member's arguments main has to get. */
const COMMANDS: ReadonlyArray<readonly [ch: string, command: any, args: unknown, sent: readonly unknown[]]> = [
  [
    'term:create',
    T.TermCreate,
    { kind: 'claude', cols: 100, rows: 30, opts: { title: 'T' } },
    ['claude', 100, 30, { title: 'T' }],
  ],
  ['term:close', T.TermClose, { sid: 's1' }, ['s1']],
  ['term:reorder', T.TermReorder, { sids: ['s2', 's1'] }, [['s2', 's1']]],
  ['term:hide', T.TermHide, { sid: 's1' }, ['s1']],
  ['term:unhide', T.TermUnhide, { sid: 's1' }, ['s1']],
  ['term:update', T.TermUpdate, { sid: 's1', fields: { title: 'New' } }, ['s1', { title: 'New' }]],
  ['term:seen', T.TermSeen, { sid: 's1' }, ['s1']],
  ['term:warm', T.TermWarm, { sid: 's1', on: true }, ['s1', true]],
  ['term:ctxWin', T.TermCtxWin, { sid: 's1', value: '200000' }, ['s1', '200000']],
  ['term:ctxDefault', T.TermCtxDefault, undefined, []],
  ['term:restart', T.TermRestart, { sid: 's1', cols: 120, rows: 40 }, ['s1', 120, 40]],
  ['agents:named', T.AgentsNamed, undefined, []],
  ['layout:get', L.LayoutGet, undefined, []],
  ['layout:set', L.LayoutSet, { payload: [{ split: 'h' }] }, [{ split: 'h' }]],
  ['projects:window', W.ProjectsWindow, undefined, []],
  ['projects:canHistory', P.ProjectCanHistory, { payload: ['p1'] }, ['p1']],
  ['projects:enableHistory', P.ProjectEnableHistory, { payload: ['p1'] }, ['p1']],
  ['app:autostart', A.AppAutostart, undefined, []],
  ['plugins:list', PL.PluginsList, undefined, []],
  ['plugin:call', PL.PluginCall, { id: 'git', cmd: 'git:status', args: ['a', 2] }, ['git', 'git:status', 'a', 2]],
];
/** The two queries: their channel and the event that asks them again. */
const QUERIES = [
  ['project:info', 'project:changed'],
  ['projects:rail', 'projects:railChanged'],
] as const;

/** The member of BRIDGE that calls a channel, and its fields. */
const memberOf = (ch: string): { path: string; fields?: readonly string[] } | undefined => {
  const walk = (
    o: Record<string, unknown>,
    path: string[],
  ): { path: string; fields?: readonly string[] } | undefined => {
    for (const [k, v] of Object.entries(o)) {
      const e = v as { kind?: unknown; ch?: unknown; fields?: readonly string[] };
      if (e.ch === ch && e.kind !== 'sync') return { path: [...path, k].join('.'), fields: e.fields };
      if (e.kind === undefined && v && typeof v === 'object') {
        const found = walk(v as Record<string, unknown>, [...path, k]);
        if (found) return found;
      }
    }
    return undefined;
  };
  return walk(BRIDGE as unknown as Record<string, unknown>, []);
};

describe('the commands of the project window in the adapter (m05 S7, the base of P17–P35)', () => {
  it('each command calls its channel once, with the member’s arguments in the order of the contract', async () => {
    for (const [ch, command, args, sent] of COMMANDS) {
      expect(memberOf(ch), ch).toBeDefined();
      const fake = makeFake({ [ch]: () => PROJECT_WINDOW_ANSWERS[ch]?.() });
      expect(Exit.isSuccess(await work(fake, command, args)), ch).toBe(true);
      expect(fake.calls, ch).toEqual([{ ch, args: sent }]);
    }
  });

  it('the member’s fields are the payload’s, in the contract’s order', () => {
    for (const [ch, , args, sent] of COMMANDS) {
      const fields = memberOf(ch)?.fields;
      if (!fields) continue;
      expect(
        fields.map((f) => (args as Record<string, unknown>)[f]),
        ch,
      ).toEqual(sent);
    }
  });

  it('main’s `{ error }` is a failure with main’s text, its refusal is Denied; never an exception', async () => {
    for (const [ch, command, args] of COMMANDS) {
      if (ch === 'term:seen') continue; // a send: main does not answer
      const said = await work(makeFake({ [ch]: () => ({ error: `main says no to ${ch}` }) }), command, args);
      expect(failure(said), ch).toMatchObject({ _tag: 'IpcError', reason: 'answer', message: `main says no to ${ch}` });
      const refused = await work(makeFake({ [ch]: () => ({ error: REFUSED }) }), command, args);
      expect(failure(refused), ch).toBeInstanceOf(Denied);
    }
  });

  it('a plugin’s `{ error, mainOff }` keeps its other fields; its answer is passed as it is', async () => {
    const run = (answer: unknown) =>
      work(makeFake({ 'plugin:call': () => answer }), PL.PluginCall, { id: 'git', cmd: 'git:status', args: [] });
    expect(failure(await run({ error: 'the plugin is off', mainOff: true }))).toEqual(
      new IpcError({
        channel: 'git:status',
        reason: 'answer',
        message: 'the plugin is off',
        detail: { mainOff: true },
      }),
    );
    expect(await run({ branch: 'main', error: 1 })).toEqual(Exit.succeed({ branch: 'main', error: 1 }));
    expect(await run(null)).toEqual(Exit.succeed(null));
  });

  it('a plugin’s events reach the stream of that plugin and that event only; the listener goes when the stream ends', async () => {
    const fake = makeFake();
    const got = await Effect.runPromise(
      Effect.gen(function* () {
        const stream = yield* PL.pluginEvents('git', 'status');
        const fiber = yield* stream.pipe(Stream.take(2), Stream.runCollect, Effect.forkChild);
        yield* Effect.sleep(10);
        expect(fake.listeners('plugin:event')).toBe(1);
        fake.fire('plugin:event', { id: 'other', event: 'status', payload: 'no' });
        fake.fire('plugin:event', { id: 'git', event: 'other', payload: 'no' });
        fake.fire('plugin:event', { id: 'git', event: 'status', payload: 1 });
        fake.fire('plugin:event', { id: 'git', event: 'status', payload: { branch: 'main' } });
        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(EventHub.layer.pipe(Layer.provide(Layer.mergeAll(fake.layer, Reactivity.layer))))),
    );
    expect(Array.from(got)).toEqual([1, { branch: 'main' }]);
    expect(fake.listeners('plugin:event')).toBe(0);
  });

  it('a rejected command is not tried again', async () => {
    const off = makeFake();
    expect(failure(await work(off, T.TermClose, { sid: 's1' }))).toMatchObject({ reason: 'rejected' });
    expect(off.calls).toHaveLength(1);
  });

  it('adapter/fake.ts answers every channel of the project window, and each answer fits the command', async () => {
    for (const [ch, command, args] of COMMANDS) {
      if (ch === 'term:seen') continue;
      expect(PROJECT_WINDOW_ANSWERS[ch], ch).toBeTypeOf('function');
      expect(Exit.isSuccess(await work(makeFake(PROJECT_WINDOW_ANSWERS), command, args)), ch).toBe(true);
    }
    for (const [ch] of QUERIES) expect(PROJECT_WINDOW_ANSWERS[ch], ch).toBeTypeOf('function');
  });
});

const Msg = UiSchema.TaggedEnum({ Again: {} });
/** A page that shows the project and the rail. */
const Page = Html.component({
  name: 'Page',
  model: Schema.Null,
  message: Msg,
  queries: {
    info: { query: P.ProjectInfo, args: () => ({}) },
    rail: { query: P.ProjectsRail, args: () => ({}) },
  },
}).make({
  init: () => null,
  update: ($, message) => Msg.match(message, { Again: () => $.evolve(null) }),
  view: (h) => {
    const of = (r: AsyncResult.AsyncResult<unknown, unknown>) =>
      AsyncResult.isSuccess(r) ? r.value : AsyncResult.isFailure(r) ? 'failed' : r._tag;
    return h.p(JSON.stringify({ info: of(h.queries.info), rail: of(h.queries.rail) }));
  },
});

describe('the queries of the project window (m05 S7)', () => {
  const sleep = (ms: number) => Effect.promise(() => new Promise((r) => setTimeout(r, ms)));
  const layerOf = (fake: Fake) =>
    Layer.mergeAll(P.ProjectInfo.layer, P.ProjectsRail.layer).pipe(
      Layer.provide(ClientsLayer),
      Layer.merge(EventHub.layer),
      Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer)),
      Layer.provideMerge(TestHost.layer()),
    );
  const show = (fake: Fake, fire?: string) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const root = yield* TestHost.mount(Page, {});
          yield* sleep(30);
          yield* TestHost.settle;
          if (fire) {
            fake.fire(fire as never);
            yield* sleep(30);
            yield* TestHost.settle;
          }
          return JSON.parse(root.text()) as { info: unknown; rail: unknown };
        }).pipe(Effect.provide(layerOf(fake))),
      ),
    );
  const calls = (fake: Fake, ch: string) => fake.calls.filter((c) => c.ch === ch);

  it('the project and the rail are asked once, with no arguments, and shown as main answers', async () => {
    const fake = makeFake(PROJECT_WINDOW_ANSWERS);
    expect(await show(fake)).toEqual({
      info: PROJECT_WINDOW_ANSWERS['project:info']?.(),
      rail: PROJECT_WINDOW_ANSWERS['projects:rail']?.(),
    });
    for (const [ch] of QUERIES) expect(calls(fake, ch)).toEqual([{ ch, args: [] }]);
  });

  it('each is asked again on its own event, and only it', async () => {
    for (const [ch, ev] of QUERIES) {
      const fake = makeFake(PROJECT_WINDOW_ANSWERS);
      await show(fake, ev);
      for (const [other] of QUERIES) expect(calls(fake, other), `${ev}: ${other}`).toHaveLength(other === ch ? 2 : 1);
    }
  });

  it('main’s `{ error }` of a query is a failure, not a value', async () => {
    const fake = makeFake({ ...PROJECT_WINDOW_ANSWERS, 'project:info': () => ({ error: 'no project' }) });
    expect((await show(fake)).info).toBe('failed');
  });
});
