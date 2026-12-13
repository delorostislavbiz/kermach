// DaemonLink on TestClock (Migration 04 S7, docs/main-design.md §6.6): the waits of the start (D-014), the t1220 hello
// retry, a window's own ensure, the poll after a break, connectSettled and the stop. Test 8 of §6.6, the order of
// attach, is a unit test of the wire client: test/unit/main-daemon-wire.test.mts.
// Each test drives the plain facade of main/daemon-link.ts, the one main.js uses, so the texts and codes are the ones
// the callers and main.log get.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { world, type Outcome, type World } from './harness.ts';

let w: World | null = null;
const make = (script: Parameters<typeof world>[0], o?: Parameters<typeof world>[1]): World => {
  w = world(script, o);
  return w;
};
afterEach(async () => {
  await w?.dispose();
  w = null;
});

/** A promise's result, read without awaiting it. */
function track<T>(p: Promise<T>): { readonly state: () => 'pending' | 'ok' | 'failed'; value?: T; error?: any } {
  const t: { state: () => 'pending' | 'ok' | 'failed'; value?: T; error?: any } = { state: () => s };
  let s: 'pending' | 'ok' | 'failed' = 'pending';
  p.then(
    (v) => {
      s = 'ok';
      t.value = v;
    },
    (e) => {
      s = 'failed';
      t.error = e;
    },
  );
  return t;
}

const hello = (after = 0): Outcome => ({ kind: 'hello', after });
const none: Outcome = { kind: 'none' };
const silent: Outcome = { kind: 'silent' };

describe('DaemonLink: the start (D-014)', () => {
  it('1. a held start: starts at 0, 3 and 6 s, connected at 12 s, no error and no fourth start', async () => {
    const x = make(({ at }) => (at < 12000 ? none : hello()));
    const ready = track(x.link.ready);
    const start = track(x.link.start());
    await x.tick(11900);
    expect(ready.state()).toBe('pending');
    await x.tick(200);
    expect(ready.state()).toBe('ok');
    expect(start.state()).toBe('ok');
    expect(x.spawns).toEqual([0, 3000, 6000]);
    expect(x.lines()).toEqual([
      '12000 подключился к демону, pid 4121; запустил его сам (rundll32); хуки Claude: mem:/hooks.json',
      '12000 демон ответил через 12 с',
    ]);
    await x.tick(60000);
    expect(x.spawns).toHaveLength(3);
  });

  it('2. no start ever serves: «демон не ответил за 30 с» at 30 s, three starts', async () => {
    const x = make(() => none);
    const ready = track(x.link.ready);
    track(x.link.start());
    await x.tick(29900);
    expect(ready.state()).toBe('pending');
    await x.tick(100);
    expect(ready.state()).toBe('failed');
    expect(String(ready.error)).toBe('Error: демон не ответил за 30 с');
    expect(ready.error.code).toBeUndefined();
    expect(x.spawns).toEqual([0, 3000, 6000]);
    const last = x.logs.at(-1);
    expect(last?.at).toBe(30000);
    expect(last?.line).toMatch(/^демон не запустился: Error: демон не ответил за 30 с\n\s+at /);
  });

  it('a missing daemon file: its own text and code, no wait', async () => {
    const text = 'нет файла демона D:\\x\\dist\\daemon-next.cjs — соберите его: pnpm run build:daemon';
    const x = make(() => none, { noDaemonFile: text });
    const ready = track(x.link.ready);
    await x.tick(0);
    expect(ready.state()).toBe('failed');
    expect(ready.error.message).toBe(text);
    expect(ready.error.code).toBe('nodaemon');
    expect(x.spawns).toEqual([0]);
  });
});

describe('DaemonLink: t1220, the hello retry of the start', () => {
  it('3. a daemon that takes the connection and never answers hello: retried at 15 and 30 s, given up at 45 s', async () => {
    const x = make(() => silent);
    const start = track(x.link.start());
    await x.tick(14999);
    expect(x.lines()).toEqual([]);
    await x.tick(1);
    expect(x.lines()).toEqual(['15000 демон не ответил на приветствие, жду']);
    await x.tick(15000);
    expect(x.lines()).toHaveLength(1);
    expect(start.state()).toBe('pending');
    await x.tick(15000);
    expect(start.state()).toBe('ok');
    expect(x.lines()).toHaveLength(2);
    const last = x.logs[1]!;
    expect(last.at).toBe(45000);
    expect(last.line).toMatch(/^демон не запустился: Error: демон не ответил за 15 с\n\s+at /);
    // Three connections, at 0, 15 and 30 s; each torn down on its timeout (a soft end does not reach a hung daemon).
    expect(x.conns.map((c) => [c.at, c.ended, c.destroyed])).toEqual([
      [0, true, true],
      [15000, true, true],
      [30000, true, true],
    ]);
    // No daemon was started: one took the connection.
    expect(x.spawns).toEqual([]);
  });

  it('3b. the second hello answered at 20 s: connected, «демон ответил через 20 с», no failure line', async () => {
    const x = make(({ n }) => (n === 1 ? silent : hello(5000)));
    const start = track(x.link.start());
    await x.tick(20000);
    expect(start.state()).toBe('ok');
    expect(x.lines()).toEqual([
      '15000 демон не ответил на приветствие, жду',
      '20000 подключился к демону, pid 4002; хуки Claude: mem:/hooks.json',
      '20000 демон ответил через 20 с',
    ]);
    expect(x.link.current()).toBe(x.conns[1]!.client);
  });

  it('4. a window’s ensure during the start shares the attempt and gets its first error, with no retry of its own', async () => {
    const x = make(() => silent);
    const ready = track(x.link.ready);
    const start = track(x.link.start());
    const again = track(x.link.start());
    const win = track(x.link.ensure());
    await x.tick(15000);
    for (const t of [ready, win]) {
      expect(t.state()).toBe('failed');
      expect(t.error.message).toBe('демон не ответил за 15 с');
      expect(t.error.code).toBe('timeout');
      expect(t.error.cmd).toBe('hello');
    }
    await x.tick(30000);
    expect(start.state()).toBe('ok');
    expect(again.state()).toBe('ok');
    // One attempt for all four callers at a time: three connections in all, one «жду».
    expect(x.conns).toHaveLength(3);
    expect(x.lines().filter((l) => l.includes('жду'))).toHaveLength(1);
    expect(x.lines().filter((l) => l.includes('не запустился'))).toHaveLength(1);
  });
});

describe('DaemonLink: after a break', () => {
  it('5. polls every 1 s for 30 s, then every 5 s, never starts a daemon', async () => {
    const x = make(({ n, at }) => (n === 1 ? hello() : at >= 45000 ? hello() : none));
    const got: number[] = [];
    x.link.onClient((c: any) => got.push(c.n));
    await x.tick(1000);
    expect(got).toEqual([1]);
    x.conns[0]!.client.lose();
    await x.tick(50000);
    const after = x.opens.slice(1).map((o) => o.at);
    expect(after).toEqual([...Array.from({ length: 30 }, (_, i) => 2000 + i * 1000), 36000, 41000, 46000]);
    expect(x.spawns).toEqual([]);
    // The 34th try in all: the first connection, then 33 polls.
    expect(got).toEqual([1, 34]);
    expect(x.lines()).toEqual([
      '0 подключился к демону, pid 4001; хуки Claude: mem:/hooks.json',
      '1000 связь с демоном потеряна',
      '46000 подключился к демону, pid 4034; хуки Claude: mem:/hooks.json',
    ]);
  });

  it('5c. a poll detached during its connect ends after it: one poll at a time after the next break', async () => {
    // 1: the first client; 2: the poll's try, closed after 0.5 s; 3: a window's ensure; then nobody listens.
    const x = make(({ n }) =>
      n === 1 ? hello() : n === 2 ? { kind: 'closed', after: 500 } : n === 3 ? hello() : none,
    );
    await x.tick(0);
    x.conns[0]!.client.lose();
    await x.tick(1200);
    // The poll connects since 1 s; a window gets the daemon at 1.2 s, before that try ends.
    const win = track(x.link.ensure());
    await x.tick(100);
    expect(win.state()).toBe('ok');
    x.conns[2]!.client.lose();
    await x.tick(4000);
    expect(x.opens.map((o) => o.at)).toEqual([0, 1000, 1200, 2300, 3300, 4300, 5300]);
    expect(x.lines()).toEqual([
      '0 подключился к демону, pid 4001; хуки Claude: mem:/hooks.json',
      '0 связь с демоном потеряна',
      '1200 подключился к демону, pid 4003; хуки Claude: mem:/hooks.json',
      '1300 связь с демоном потеряна',
      '1500 опрос демона: Error: канал к демону закрыт',
    ]);
  });

  it('5b. a version error is said once; other errors at most once a minute', async () => {
    const version: Outcome = { kind: 'refuse', reply: { error: 'version', v: 2 } };
    const x = make(({ n, at }) => (n === 1 ? hello() : at < 40000 ? version : { kind: 'closed' }));
    await x.tick(0);
    x.conns[0]!.client.lose();
    await x.tick(200000);
    expect(x.lines()).toEqual([
      '0 подключился к демону, pid 4001; хуки Claude: mem:/hooks.json',
      '0 связь с демоном потеряна',
      '1000 демон не подходит: Error: у демона версия договора 2, у клиента 1',
      '40000 опрос демона: Error: канал к демону закрыт',
      '100000 опрос демона: Error: канал к демону закрыт',
      '160000 опрос демона: Error: канал к демону закрыт',
    ]);
    expect(x.spawns).toEqual([]);
  });
});

describe('DaemonLink: connectSettled', () => {
  it('6. a close during hello (a daemon leaving) is tried again every 100 ms', async () => {
    const x = make(({ n }) => (n <= 3 ? { kind: 'closed' } : hello()));
    const ready = track(x.link.ready);
    await x.tick(300);
    expect(ready.state()).toBe('ok');
    expect(x.opens.map((o) => o.at)).toEqual([0, 100, 200, 300]);
    expect(x.spawns).toEqual([]);
  });

  it('6b. a key refusal that persists fails after 50 tries, with code key', async () => {
    const x = make(() => ({ kind: 'refuse', reply: { error: 'key' } }));
    const ready = track(x.link.ready);
    await x.tick(4999);
    expect(ready.state()).toBe('pending');
    await x.tick(1);
    expect(ready.state()).toBe('failed');
    expect(ready.error.message).toBe('демон не принял ключ канала');
    expect(ready.error.code).toBe('key');
    expect(x.opens).toHaveLength(50);
    expect(x.spawns).toEqual([]);
  });

  it('the legacy pipe is tried only when nobody listens on the pipe', async () => {
    const x = make(({ pipe }) => (pipe === 'legacy' ? hello() : none), { pipes: ['mem:/pipe', 'legacy'] });
    const ready = track(x.link.ready);
    await x.tick(0);
    expect(ready.state()).toBe('ok');
    expect(x.opens.map((o) => o.pipe)).toEqual(['mem:/pipe', 'legacy']);
  });
});

describe('DaemonLink: stop', () => {
  it('7. no «lost» line, no poll; a connection that arrives late is closed and not handed out', async () => {
    const x = make(() => hello());
    const got: unknown[] = [];
    x.link.onClient((c) => got.push(c));
    await x.tick(0);
    expect(got).toHaveLength(1);
    x.link.stop();
    expect(x.conns[0]!.client.closed).toBe(true);
    x.conns[0]!.client.lose();
    await x.tick(60000);
    expect(x.lines()).toEqual(['0 подключился к демону, pid 4001; хуки Claude: mem:/hooks.json']);
    expect(x.opens).toHaveLength(1);
    const refused = track(x.link.ensure());
    await x.tick(0);
    expect(refused.error?.message).toBe('программа выходит, демон не поднимается');
  });

  it('7c. the app quits while the start waits: start() settles without a rejection, no journal line', async () => {
    const x = make(() => silent);
    const start = track(x.link.start());
    const ready = track(x.link.ready);
    await x.tick(5000);
    x.link.stop();
    x.mr.dispose();
    await x.settle();
    await x.settle();
    expect(start.state()).toBe('ok');
    expect(ready.state()).toBe('failed');
    expect(ready.error.message).toBe('программа выходит, демон не поднимается');
    expect(x.lines()).toEqual([]);
  });

  it('7b. stop during the start: the client of the late hello is closed, the start refused', async () => {
    const x = make(() => hello(5000));
    const got: unknown[] = [];
    x.link.onClient((c) => got.push(c));
    const ready = track(x.link.ready);
    await x.tick(1000);
    x.link.stop();
    await x.tick(5000);
    expect(ready.state()).toBe('failed');
    expect(ready.error.message).toBe('программа выходит, демон не поднимается');
    expect(x.conns[0]!.client.closed).toBe(true);
    expect(got).toEqual([]);
    expect(x.link.current()).toBeNull();
    expect(x.lines()).toEqual([]);
  });
});
