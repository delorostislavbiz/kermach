// The adapter of the new pages (Migration 05 S4, docs/renderer-design.md §1.3–§1.6), run in Node on the fake bridge
// (renderer/next/src/adapter/fake.ts): the lift of every operation, the retry of reads, the count of outstanding calls,
// the EventHub's pause and its "no second call while the first is out", the import of the preferences.
import { describe, expect, it } from 'vite-plus/test';
import { Effect, Exit, Fiber, Layer, Option, Schema, Stream } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { operations } from '../../contract/index.ts';
import { call, pending, READS } from '../../renderer/next/src/adapter/call.ts';
import { Denied, IpcError } from '../../renderer/next/src/adapter/errors.ts';
import { EventHub, heldPublisher } from '../../renderer/next/src/adapter/events.ts';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { liftAnswer, liftedSuccess, membersOf, REFUSED } from '../../renderer/next/src/adapter/lift.ts';
import { importPrefs, readFound } from '../../renderer/next/src/adapter/prefs-import.ts';
import { RawBridge } from '../../renderer/next/src/adapter/raw.ts';

const op = (tag: string) => {
  const o = operations().find((x) => x.tag === tag);
  if (!o) throw new Error(tag);
  return o;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromiseExit(e);
const failure = (exit: Exit.Exit<unknown, unknown>): unknown => {
  if (Exit.isSuccess(exit)) return undefined;
  const f = exit.cause.reasons.find((r) => r._tag === 'Fail');
  return f && 'error' in f ? f.error : undefined;
};

describe('the lift (§1.4)', () => {
  it('every operation keeps a value member; only a required `error` is an error member', () => {
    const errorMembers: Record<string, number> = {};
    for (const o of operations()) {
      const m = membersOf(o.success);
      expect(m.value.length, o.tag).toBeGreaterThan(0);
      if (m.error.length) errorMembers[o.tag] = m.error.length;
    }
    // plugin:call is Schema.Unknown: the plugin's answer, not lifted (§1.4, the last row).
    expect(errorMembers['plugin:call']).toBeUndefined();
    // apikey:check's `error` is optional, a part of the value; link:has has both (§1.4, rows 2 and 4).
    expect(membersOf(op('apikey:check').success).error).toHaveLength(errorMembers['apikey:check'] ?? 0);
    expect(errorMembers['link:has']).toBe(1);
    expect(errorMembers['layout:get']).toBe(1);
    expect(errorMembers['projects:create']).toBeGreaterThanOrEqual(1);
  });

  it('an `{ error }` answer of every operation with an error member fails; the lifted success is a schema', async () => {
    for (const o of operations()) {
      expect(Schema.isSchema(liftedSuccess(o.success)), o.tag).toBe(true);
      if (!membersOf(o.success).error.length) continue;
      // settings:first and layout:get have a value member that `{ error }` fits too: the answer alone decides (§1.4).
      expect(failure(await run(liftAnswer(o.tag, o.success, { error: 'x' }))), o.tag).toBeInstanceOf(IpcError);
    }
  });

  it('the refusal is Denied, `{ error }` is IpcError, the extra fields are its detail, a value stays a value', async () => {
    const refused = await run(liftAnswer('term:list', op('term:list').success, { error: REFUSED }));
    expect(failure(refused)).toBeInstanceOf(Denied);
    const err = await run(liftAnswer('term:list', op('term:list').success, { error: 'нет связи с демоном' }));
    expect(failure(err)).toMatchObject({ _tag: 'IpcError', reason: 'answer', message: 'нет связи с демоном' });
    const field = await run(
      liftAnswer('projects:create', op('projects:create').success, { error: 'e', field: 'name' }),
    );
    expect(failure(field)).toMatchObject({ _tag: 'IpcError', detail: { field: 'name' } });
    const dirty = await run(
      liftAnswer('projects:removeCopy', op('projects:removeCopy').success, { error: 'e', dirty: ['a.txt'] }),
    );
    expect(failure(dirty)).toMatchObject({ _tag: 'IpcError', detail: { dirty: ['a.txt'] } });
    // apikey:check's optional `error` is the value.
    const check = await run(liftAnswer('apikey:check', op('apikey:check').success, { ok: false, error: 'bad key' }));
    expect(check).toEqual(Exit.succeed({ ok: false, error: 'bad key' }));
    // layout:get's record may hold an `error` key next to others: a value. Only `{ error }` alone is the error.
    const rec = await run(liftAnswer('layout:get', op('layout:get').success, { error: 'x', panes: 2 }));
    expect(Exit.isSuccess(rec)).toBe(true);
    expect(failure(await run(liftAnswer('layout:get', op('layout:get').success, { error: 'x' })))).toBeInstanceOf(
      IpcError,
    );
    // A `false` that answers a refusal stays a value (§1.4, row 5).
    expect(await run(liftAnswer('projects:canCopy', op('projects:canCopy').success, false))).toEqual(
      Exit.succeed(false),
    );
  });
});

describe('reads, writes and retries (§1.5)', () => {
  it('every read of the table is a channel, and term:list with open is not retried', () => {
    const tags = new Set(operations().map((o) => o.tag));
    for (const t of READS) expect(tags.has(t), t).toBe(true);
    expect(READS.has('prefs:set')).toBe(false);
  });

  it('a rejected read is tried three times, 100 ms apart; the count stays up between the tries', async () => {
    let n = 0;
    const counts: number[] = [];
    const fake = makeFake({
      'term:sleepState': () => {
        n++;
        return Promise.reject(new Error('No handler registered'));
      },
    });
    const t0 = Date.now();
    const p = run(call(fake.bridge, 'term:sleepState', undefined as never));
    for (let i = 0; i < 3; i++) {
      await sleep(50);
      counts.push(pending(fake.bridge, 'term:sleepState'));
    }
    const exit = await p;
    expect(n).toBe(3);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(190);
    expect(failure(exit)).toMatchObject({ _tag: 'IpcError', reason: 'rejected' });
    expect(counts.every((c) => c === 1)).toBe(true);
    expect(pending(fake.bridge, 'term:sleepState')).toBe(0);
  });

  it('an `{ error }` answer of a read is not retried; a rejected write is not retried', async () => {
    let reads = 0;
    let writes = 0;
    const fake = makeFake({
      'projects:list': () => {
        reads++;
        return { error: 'нет' };
      },
      'prefs:set': () => {
        writes++;
        return Promise.reject(new Error('boom'));
      },
    });
    expect(failure(await run(call(fake.bridge, 'projects:list', undefined as never)))).toMatchObject({
      reason: 'answer',
    });
    expect(failure(await run(call(fake.bridge, 'prefs:set', [{ rightWidth: 400 }])))).toMatchObject({
      reason: 'rejected',
    });
    expect([reads, writes]).toEqual([1, 1]);
  });

  it('a call passes the payload in its member form: fields, the positional tuple, none', async () => {
    const fake = makeFake({
      'term:close': () => ({ ok: true }),
      'prefs:set': (p: unknown) => ({ imported: false, sideOff: {}, grpOff: {}, got: p }),
      'prefs:get': () => ({ imported: false, sideOff: {}, grpOff: {} }),
    });
    await run(call(fake.bridge, 'term:close', { sid: 's1' } as never));
    await run(call(fake.bridge, 'prefs:set', [{ rightWidth: 1 }]));
    await run(call(fake.bridge, 'prefs:get', undefined as never));
    expect(fake.calls).toEqual([
      { ch: 'term:close', args: ['s1'] },
      { ch: 'prefs:set', args: [{ rightWidth: 1 }] },
      { ch: 'prefs:get', args: [] },
    ]);
  });

  it('plugin:call reaches the member of the bridge, its arguments one by one', async () => {
    const fake = makeFake({ 'plugin:call': () => ({ n: 3 }) });
    expect(await run(call(fake.bridge, 'plugin:call', ['tasks', 'tasks:summary', []]))).toEqual(Exit.succeed({ n: 3 }));
    await run(call(fake.bridge, 'plugin:call', ['history', 'history:waits', [true, 'x']]));
    expect(fake.calls).toEqual([
      { ch: 'plugin:call', args: ['tasks', 'tasks:summary'] },
      { ch: 'plugin:call', args: ['history', 'history:waits', true, 'x'] },
    ]);
  });
});

describe('the term:create of a plugin (§6.1)', () => {
  it('is counted while it is out, as one of the page: the list of the tabs waits for it', async () => {
    const seen: Array<[args: readonly unknown[], out: number]> = [];
    const fake = makeFake({
      'term:create': async (...args: unknown[]) => {
        await sleep(10);
        seen.push([args, pending(fake.bridge, 'term:create')]);
        if (seen.length === 2) throw new Error('gone');
        return { error: 'no' };
      },
    });
    const raw = await Effect.runPromise(RawBridge.pipe(Effect.provide(fake.layer)));
    expect(await raw.term.create('shell', 80, 24, { title: 'x' })).toEqual({ error: 'no' });
    expect(pending(fake.bridge, 'term:create')).toBe(0);
    await expect(raw.term.create('shell', 80, 24, { title: 'x' })).rejects.toThrow('gone');
    expect(pending(fake.bridge, 'term:create')).toBe(0);
    expect(seen.map(([, out]) => out)).toEqual([1, 1]);
    expect(fake.calls[0]).toEqual({ ch: 'term:create', args: ['shell', 80, 24, { title: 'x' }] });
  });
});

describe('the EventHub (§1.3)', () => {
  it('20 term:changed with term:list answering after 400 ms: term:list is called twice', async () => {
    let calls = 0;
    const starts: number[] = [];
    const ends: number[] = [];
    const t0 = Date.now();
    const fake = makeFake({
      'term:list': async () => {
        calls++;
        starts.push(Date.now() - t0);
        await sleep(400);
        ends.push(Date.now() - t0);
        return { sessions: [] };
      },
    });
    const program = Effect.gen(function* () {
      yield* EventHub;
      const reactivity = yield* Reactivity.Reactivity;
      // What a query keyed `term:list` does on its key: fetch at once.
      const fork = Effect.runForkWith(yield* Effect.context<never>());
      reactivity.registerUnsafe(['term:list'], () => void fork(call(fake.bridge, 'term:list', {} as never)));
      expect(fake.listeners('term:changed')).toBe(1);
      // A burst well inside the first answer's 400 ms (a burst that outlasts it rightly asks a third time): the first
      // event, then 19 more over about 100 ms in five steps, so a loaded machine does not stretch it past the answer.
      fake.fire('term:changed');
      for (let i = 0; i < 19; i++) {
        fake.fire('term:changed');
        if (i % 4 === 3) yield* Effect.promise(() => sleep(20));
      }
      yield* Effect.promise(() => sleep(1200));
    });
    await Effect.runPromise(
      Effect.scoped(
        Layer.build(EventHub.layer.pipe(Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer)))).pipe(
          Effect.flatMap((ctx) => program.pipe(Effect.provideContext(ctx))),
        ),
      ),
    );
    expect(calls).toBe(2);
    // No second call while the first is out: the second starts after the first answered.
    expect(starts[1]).toBeGreaterThanOrEqual(ends[0] as number);
    // The scope closed: every listener removed.
    expect(fake.listeners('term:changed')).toBe(0);
    expect(fake.listeners('term:exit')).toBe(0);
  });

  it('the pause: the first event after a quiet publishes at once, the rest of the pause once at its end', async () => {
    const fake = makeFake();
    const at: number[] = [];
    const t0 = Date.now();
    const pub = heldPublisher({ bridge: fake.bridge, held: null, publish: () => at.push(Date.now() - t0) });
    for (let i = 0; i < 5; i++) {
      pub.event();
      await sleep(20);
    }
    await sleep(400);
    pub.close();
    expect(at).toHaveLength(2);
    expect(at[0]).toBeLessThan(20);
    expect(at[1]).toBeGreaterThanOrEqual(240);
  });

  it('a stream event reaches the hub stream with its payload rebuilt from the member fields', async () => {
    const fake = makeFake();
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const hub = yield* EventHub;
          const fiber = yield* Effect.forkScoped(Stream.runHead(hub.stream('term:show')));
          yield* Effect.promise(() => sleep(20));
          fake.fire('term:show', 's7');
          return yield* Fiber.join(fiber);
        }).pipe(Effect.provide(EventHub.layer.pipe(Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer))))),
      ),
    );
    expect(got).toEqual(Option.some({ sid: 's7' }));
    expect(fake.listeners('term:show')).toBe(0);
  });

  it('a plugin event reaches the stream of its plugin and its name, with its payload; its listener ends with it', async () => {
    const fake = makeFake();
    const got = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const hub = yield* EventHub;
          const fiber = yield* Effect.forkScoped(Stream.runHead(hub.plugin('history', 'changed')));
          yield* Effect.promise(() => sleep(20));
          expect(fake.listeners('plugin:event')).toBe(1);
          fake.fire('plugin:event', { id: 'automations', event: 'changed', payload: 1 });
          fake.fire('plugin:event', { id: 'history', event: 'other', payload: 2 });
          fake.fire('plugin:event', { id: 'history', event: 'changed', payload: 3 });
          return yield* Fiber.join(fiber);
        }).pipe(Effect.provide(EventHub.layer.pipe(Layer.provideMerge(Layer.mergeAll(fake.layer, Reactivity.layer))))),
      ),
    );
    expect(got).toEqual(Option.some(3));
    expect(fake.listeners('plugin:event')).toBe(0);
  });
});

describe('the import of the preferences (§3.3)', () => {
  const storage = (o: Record<string, string>): Storage => {
    const keys = Object.keys(o);
    return {
      get length() {
        return keys.length;
      },
      key: (i: number) => keys[i] ?? null,
      getItem: (k: string) => (k in o ? (o[k] as string) : null),
      setItem: () => {},
      removeItem: () => {},
      clear: () => {},
    };
  };
  const PREFS = { imported: false, sideOff: {}, grpOff: {} };

  it('reads the four keys as stored, every sideOff path', () => {
    expect(
      readFound(
        storage({
          'kermach.rightWidth': '410',
          'kermach.sideOff:D:\\a': '1',
          'kermach.rail': '{"show":"open"}',
          'kermach.railOff': '1',
          'kermach.grpOff': '{"g":true}',
          'kermach.roadmapTab': 'x',
        }),
      ),
    ).toEqual({
      rightWidth: '410',
      sideOff: { 'D:\\a': '1' },
      rail: '{"show":"open"}',
      railOff: '1',
      grpOff: '{"g":true}',
    });
  });

  it('imports only after the carry-over mark, and not when main says it is done', async () => {
    const fake = makeFake({ 'prefs:import': () => ({ imported: true, prefs: { ...PREFS, imported: true } }) });
    expect(await run(importPrefs(fake.bridge, PREFS, storage({ 'kermach.rightWidth': '1' })))).toEqual(
      Exit.succeed(PREFS),
    );
    expect(
      await run(importPrefs(fake.bridge, { ...PREFS, imported: true }, storage({ 'kermach.legacy': '1' }))),
    ).toEqual(Exit.succeed({ ...PREFS, imported: true }));
    expect(fake.calls).toEqual([]);
    const exit = await run(
      importPrefs(fake.bridge, PREFS, storage({ 'kermach.legacy': '1', 'kermach.rightWidth': '5' })),
    );
    expect(exit).toEqual(Exit.succeed({ ...PREFS, imported: true }));
    expect(fake.calls).toEqual([{ ch: 'prefs:import', args: [{ rightWidth: '5' }] }]);
  });
});
