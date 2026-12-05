// The life of a tab through the whole daemon (plan 03 S7.7, docs/answers-03-s7-7.md §1c, §1d): the rare paths — a tab
// closed while it starts, falls asleep or wakes, a wait for the number of the process that fails, `list` while the
// number is awaited. A transition that is not in the table of core/life.ts fails the test (the harness looks for the
// defect line in the journal when the world is disposed).
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { Exit } from 'effect';
import { NO_EXIT_MS } from '../../daemon/next/Daemon.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CLAUDE = {
  file: 'claude.exe',
  args: [],
  meta: { kind: 'claude', claudeSessionId: CONVERSATION },
  wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
};

let w: World;
let c: TestClient;
/** false — the test pins its path by assertions only. */
let traced = true;
afterEach(async () => {
  const snap = traced;
  traced = true;
  if (w && snap) expect(await w.traced()).toMatchSnapshot();
  await w?.dispose();
});

const start = async (o: Parameters<typeof startDaemon>[0] = {}): Promise<void> => {
  w = await startDaemon(o);
  c = w.connect();
  await c.hello();
};
/** A request whose answer is not waited for. */
let asked = 1000;
const send = (msg: Record<string, unknown>): number => {
  const id = ++asked;
  c.send({ id, ...msg });
  return id;
};
const answer = (id: number): any => c.frames.find((f) => f.id === id);
const exits = (): any[] => c.frames.filter((f) => f.ev === 'exit');
const list = async (): Promise<any[]> => (await c.ask({ cmd: 'list' })).sessions;
/** A Claude tab that is "done"; the daemon looks at it every 15 s and puts it to sleep after a minute. */
const doneClaude = async (): Promise<string> => {
  const sid = (await c.ask(tab(CLAUDE))).session.sid;
  w.hook('claude', { hook_event_name: 'Stop' }, sid);
  await w.settle();
  return sid;
};
const minute = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) {
    await w.tick(15000);
    await w.settle();
  }
};

describe('the number of the process is awaited (starting)', () => {
  it('`list` does not show the tab; when the number comes, `created` and the reply go out and the tab is listed', async () => {
    await start();
    const release = w.holdNextPid();
    const id = send(tab());
    await w.settle(5);
    expect(w.ptys.length).toBe(1);
    expect(await list()).toEqual([]);
    expect(answer(id)).toBeUndefined();
    expect(c.frames.some((f) => f.ev === 'created')).toBe(false);
    release();
    await w.until('the reply to create', () => answer(id));
    expect(answer(id)).toMatchObject({ ok: true, session: { pid: w.ptys[0]!.pid } });
    expect((await list()).map((s) => s.sid)).toEqual([answer(id).session.sid]);
  });

  it('the daemon is stopped meanwhile: the tab is closed while starting — not opened, its tree killed, never in `list`', async () => {
    await start();
    const release = w.holdNextPid();
    const id = send(tab());
    await w.settle(5);
    const stop = send({ cmd: 'shutdown' });
    await w.until('the reply to shutdown', () => answer(stop));
    expect(w.kills).toEqual([]);
    // The stop waits for the number: without it only the console would be closed (t1013).
    release();
    await w.until('the tree is killed', () => w.kills.length === 1);
    // The refusal of the create is written into a connection the stop has already ended: the client does not see it.
    expect(answer(id)).toBeUndefined();
    await w.until('the refusal is in the journal', () =>
      w.logs.some((l) => l.includes('уже при остановке демона — не открываю')),
    );
    expect(c.frames.some((f) => f.ev === 'created')).toBe(false);
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
  });

  it('the wait for the number fails: the request is refused, the tab is not in `list`, its process is closed; the exit that comes later is told as the exit of a tab that was closed', async () => {
    // No snapshot of the trace (it was left out before D-003, plan 03 S7.8, in case the limit changed this end; it
    // did not).
    traced = false;
    await start();
    const fail = w.breakNextPid();
    const id = send(tab());
    await w.settle(5);
    fail('the query of the process tree broke');
    await w.until('the reply to create', () => answer(id));
    expect(answer(id).error).toContain('терминал не запустился: внутренняя ошибка демона');
    expect(
      w.logs.some((l) => l.includes('create не закончен') && l.includes('the query of the process tree broke')),
    ).toBe(true);
    expect(await list()).toEqual([]);
    await w.until('the tree is killed', () => w.kills.length === 1);
    await w.until('the process is gone', () => w.ptys[0]!.exited);
    await w.until('the exit', () => exits().length === 1);
    // As it was before S7.7 (the same trace on the code of 675986e): the clients get `exit` for a tab they never got `created` for.
    // The end of such a tab is the subject of D-003 (plan 03 S7.8).
    expect(exits()[0]).toMatchObject({ code: 0, state: 'exited' });
    expect(c.frames.some((f) => f.ev === 'created')).toBe(false);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
    // The exit came before the limit of D-003: the limit ended with the tab.
    await w.tick(NO_EXIT_MS + 1000);
    await w.settle();
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
    expect(exits().length).toBe(1);
  });

  // divergence: D-003
  it('the wait for the number fails and the process never exits: 9 s later the tab is closed, its lifetime ends, nothing is told to the windows; an exit that comes after that is dropped', async () => {
    // The kill of the tree hangs: nothing exits by itself.
    await start({ treeHangs: true });
    const fail = w.breakNextPid();
    const id = send(tab());
    await w.settle(5);
    fail('the query of the process tree broke');
    await w.until('the reply to create', () => answer(id));
    expect(w.kills.length).toBe(1);
    await w.tick(NO_EXIT_MS - 1);
    await w.settle();
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
    expect(w.lifetimes).toEqual({ open: 1, closed: 0 });
    await w.tick(1);
    await w.settle();
    expect(w.logs.filter((l) => l.includes('выхода нет'))).toEqual([
      expect.stringMatching(
        /^терминал \S+: выхода нет 9000 мс после сбоя ожидания номера — вкладка закрыта, её процесс и консоль отпущены$/,
      ),
    ]);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
    // The lifetime kills what can be killed once more.
    expect(w.kills.length).toBe(2);
    expect(exits()).toEqual([]);
    // The process exits at last, and prints something before that: nothing of it is applied.
    w.ptys[0]!.emit('late output');
    w.ptys[0]!.exit(1);
    await w.settle(5);
    await w.tick(1000);
    await w.settle();
    expect(exits()).toEqual([]);
    expect(w.logs.some((l) => l.includes('вышел'))).toBe(false);
    expect(w.logs.some((l) => l.includes('упал'))).toBe(false);
    expect(await list()).toEqual([]);
  });
});

describe('a tab is closed while it falls asleep', () => {
  it('the exit of the tree is the end of the tab, not sleep; a Claude that ends with a code is not an error', async () => {
    // The tree does not die by itself: the tab stays "falling asleep" until the test ends the process.
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    expect((await list())[0]).toMatchObject({ asleep: true, pid: w.ptys[0]!.pid });
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    expect(w.kills.length).toBe(2);
    w.ptys[0]!.exit(1);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 1, state: 'exited' });
    expect(w.logs.some((l) => l.includes('claude уснул'))).toBe(false);
    expect(await list()).toEqual([]);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
  });

  it('the tree does not exit in 15 s: the sleep is cancelled as for a tab that is not closed, and what was typed after the kill goes to the same process', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    await c.ask({ cmd: 'kill', sid });
    await c.ask({ cmd: 'write', sid, data: 'typed after the kill' });
    expect(w.ptys[0]!.writes).toEqual([]);
    await w.tick(15000);
    await w.settle();
    expect(w.logs.some((l) => l.includes('сон отменён'))).toBe(true);
    expect(w.ptys[0]!.writes.join('')).toContain('typed after the kill');
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
  });

  // divergence: D-004
  it('the process is gone and its exit event does not come: 15 s later the tab ends — `exit` to the windows, not in `list`, the lifetime closed; an exit event that comes after is not told again, input does not wake it', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    await c.ask({ cmd: 'kill', sid });
    w.ptys[0]!.vanish();
    await w.tick(14000);
    await w.settle();
    expect(exits()).toEqual([]);
    await w.tick(1000);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.logs.filter((l) => l.includes('закрыта при усыплении'))).toEqual([
      `терминал ${sid}: закрыта при усыплении, claude вышел, а события выхода нет 15000 мс — вкладка закрыта`,
    ]);
    expect(w.logs.some((l) => l.includes('считаю уснувшим') || l.includes('claude уснул'))).toBe(false);
    expect(w.logs.some((l) => l.includes(' вышел, код '))).toBe(false);
    expect(await list()).toEqual([]);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    // The exit event comes after all, and somebody types into the closed tab.
    w.ptys[0]!.exit(0);
    await w.settle(10);
    expect(exits().length).toBe(1);
    expect(await c.ask({ cmd: 'write', sid, data: '\r' })).toMatchObject({ ok: false, error: `нет терминала ${sid}` });
    expect(w.ptys.length).toBe(1);
  });

  it('not closed: the same exit makes the tab asleep', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    w.ptys[0]!.exit(1);
    await w.until('asleep', () => w.logs.some((l) => l.includes('claude уснул')));
    expect(exits()).toEqual([]);
    expect((await list())[0]).toMatchObject({ sid, asleep: true, pid: 0 });
  });
});

describe('a tab is closed while it wakes', () => {
  const asleep = async (): Promise<string> => {
    await start({ config: { sleepEnv: 1 } });
    const sid = await doneClaude();
    await minute();
    await w.until('asleep', () => w.logs.some((l) => l.includes('claude уснул')));
    return sid;
  };

  it('the new claude is started: its tree is killed, the tab ends with the exit; the held input is not given', async () => {
    const sid = await asleep();
    await c.ask({ cmd: 'write', sid, data: 'held text\r' });
    expect(w.ptys.length).toBe(2);
    expect(w.kills.length).toBe(1);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    await w.until('the exit', () => exits().length === 1);
    expect(w.kills.map((k) => k.pid)).toEqual([w.ptys[0]!.pid, w.ptys[1]!.pid]);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.ptys[1]!.writes).toEqual([]);
    expect(await list()).toEqual([]);
    // Nothing of the tab comes later: no piece of the held input, no look of the wake-up.
    await w.tick(60000);
    await w.settle();
    expect(w.ptys[1]!.writes).toEqual([]);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
  });

  it('the new claude did not start: the tab sleeps on and is closed as an asleep one, with code 0', async () => {
    const sid = await asleep();
    w.failNextSpawn('no such program');
    await c.ask({ cmd: 'write', sid, data: 'held text\r' });
    expect(w.ptys.length).toBe(1);
    expect(w.logs.some((l) => l.includes('claude не поднялся'))).toBe(true);
    expect((await list())[0]).toMatchObject({ sid, asleep: true, pid: 0 });
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.logs).toContain(`терминал ${sid} закрыт спящим, код 0`);
    expect(w.kills.length).toBe(1);
  });
});

describe('an asleep tab is closed', () => {
  it('there is no process and no exit to wait for: the tab ends at once, with code 0', async () => {
    await start({ config: { sleepEnv: 1 } });
    const sid = await doneClaude();
    await minute();
    await w.until('asleep', () => w.logs.some((l) => l.includes('claude уснул')));
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    expect(exits()).toEqual([expect.objectContaining({ sid, code: 0, state: 'exited' })]);
    expect(w.logs).toContain(`терминал ${sid} закрыт спящим, код 0`);
    expect(w.kills.length).toBe(1);
    expect(await list()).toEqual([]);
  });
});
