// The life of a tab through the whole daemon (plan 03 S7.7, docs/answers-03-s7-7.md §1c, §1d): the rare paths — a tab
// closed while it starts, falls asleep or wakes, a wait for the number of the process that fails, `list` while the
// number is awaited. A transition that is not in the table of core/life.ts fails the test (the harness looks for the
// defect line in the journal when the world is disposed).
import '../unit/test-names.ts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { Exit } from 'effect';
import { CLOSED_MS, NO_EXIT_MS } from '../../daemon/next/Daemon.ts';
import { SESSIONS_FILE, startDaemon, tab, type TestClient, type World } from './harness.ts';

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

  it('input typed while the tab falls asleep is held; the tab is closed, more input is held too; the exit ends the tab and the held input goes nowhere', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    // falling + Hold, falling+q + Hold
    expect(await c.ask({ cmd: 'write', sid, data: 'one' })).toMatchObject({ ok: true });
    expect(await c.ask({ cmd: 'write', sid, data: 'two' })).toMatchObject({ ok: true });
    // falling+q + Kill
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    // closing(falling)+q + Hold
    expect(await c.ask({ cmd: 'write', sid, data: 'three' })).toMatchObject({ ok: true });
    // closing(falling)+q + Kill
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    expect(w.ptys[0]!.writes).toEqual([]);
    // closing(falling)+q + End
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.ptys.length).toBe(1);
    expect(w.ptys[0]!.writes).toEqual([]);
    expect(w.logs.some((l) => l.includes('бужу claude') || l.includes('claude уснул'))).toBe(false);
    expect(await list()).toEqual([]);
  });

  it('closed twice while it falls asleep: each kill is answered and kills the tree, the exit ends the tab once', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    // closing(falling) + Kill
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    expect(w.kills.length).toBe(3);
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    await w.settle(10);
    expect(exits().length).toBe(1);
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
    const release = w.holdNextPid();
    await c.ask({ cmd: 'write', sid, data: 'held text\r' });
    expect(w.ptys.length).toBe(2);
    expect(w.kills.length).toBe(1);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    release();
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

// divergence: D-006
describe('a closed tab whose exit does not come ends at a limit (D-006)', () => {
  /** What the end at the limit looks like from outside. */
  const ended = async (sid: string, pid: number): Promise<void> => {
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.logs.filter((l) => l.includes('выхода нет'))).toEqual([
      `терминал ${sid}: закрыт, а выхода нет ${CLOSED_MS} мс — вкладка закрыта, её процесс мог остаться: pid ${pid}`,
    ]);
    expect(w.logs.some((l) => l.includes(' вышел, код '))).toBe(false);
    expect(await list()).toEqual([]);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    await w.tick(1000);
    await w.settle();
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions).toEqual([]);
  };
  /** The process prints and exits after all: nothing of it is told, and the tab cannot be written to. */
  const late = async (sid: string, n: number): Promise<void> => {
    const frames = c.frames.length;
    w.ptys[n]!.emit('late output');
    w.ptys[n]!.exit(1);
    await w.settle(10);
    await w.screensSettled();
    expect(c.frames.length).toBe(frames);
    expect(await c.ask({ cmd: 'write', sid, data: 'x' })).toMatchObject({ ok: false, error: `нет терминала ${sid}` });
  };

  it('closed while it runs: listed until the limit, then `exit` to the windows, out of `list` and of sessions.json, the tree killed once more, the pid in the journal; a late exit is not told', async () => {
    await start({ treeHangs: true });
    const sid = (await c.ask(tab())).session.sid;
    const pid = w.ptys[0]!.pid;
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    expect(w.kills.length).toBe(1);
    // A second kill does not move the limit.
    await w.tick(5000);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    await w.tick(CLOSED_MS - 5001);
    await w.settle();
    expect(exits()).toEqual([]);
    expect((await list()).map((s) => s.sid)).toEqual([sid]);
    expect(w.lifetimes).toEqual({ open: 1, closed: 0 });
    await w.tick(1);
    await ended(sid, pid);
    // The kill of the command, the second kill, and the one of the lifetime that is closed.
    expect(w.kills.length).toBe(3);
    await late(sid, 0);
  });

  it('closed while it wakes: the new claude does not die — the tab ends at the limit, the held input goes nowhere', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    w.ptys[0]!.exit(0);
    await w.until('asleep', () => w.logs.some((l) => l.includes('claude уснул')));
    const release = w.holdNextPid();
    c.send({ cmd: 'write', sid, data: 'typed' });
    await w.until('claude is started again', () => w.ptys.length === 2);
    const pid = w.ptys[1]!.pid;
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    release();
    await w.tick(CLOSED_MS - 1);
    await w.settle();
    expect(exits()).toEqual([]);
    await w.tick(1);
    await ended(sid, pid);
    expect(w.ptys[1]!.writes).toEqual([]);
    await late(sid, 1);
  });

  it('closed while it falls asleep: at the 15 s of the sleep it is cancelled and what was typed goes to the process, as before; at the limit of the kill the tab ends', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    const pid = w.ptys[0]!.pid;
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    await w.tick(1000);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    await c.ask({ cmd: 'write', sid, data: 'typed after the kill' });
    expect(w.ptys[0]!.writes).toEqual([]);
    await w.tick(14000);
    await w.settle();
    expect(w.logs.filter((l) => l.includes('сон отменён')).length).toBe(1);
    expect(w.ptys[0]!.writes.join('')).toContain('typed after the kill');
    expect(exits()).toEqual([]);
    await w.tick(999);
    await w.settle();
    expect(exits()).toEqual([]);
    await w.tick(1);
    await ended(sid, pid);
    await late(sid, 0);
  });

  it('the exit comes before the limit: the tab ends as before, and nothing happens at the limit', async () => {
    await start({ treeHangs: true });
    const sid = (await c.ask(tab())).session.sid;
    await c.ask({ cmd: 'kill', sid });
    await w.tick(3000);
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => exits().length === 1);
    expect(w.logs).toContain(`терминал ${sid} вышел, код 0`);
    const frames = c.frames.length;
    await w.tick(CLOSED_MS);
    await w.settle();
    expect(c.frames.length).toBe(frames);
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
  });

  it('the daemon stops before the limit: the tab is not ended by it — its description stays for the next start', async () => {
    await start({ treeHangs: true });
    const sid = (await c.ask(tab())).session.sid;
    await c.ask({ cmd: 'kill', sid });
    await w.tick(5000);
    send({ cmd: 'shutdown' });
    await w.settle(20);
    // The limit of the tab (10 s from now) is due before the cap of the stop (15 s from now).
    await w.tick(CLOSED_MS - 5000);
    await w.settle();
    expect(w.ended()).toBe(null);
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
    for (let i = 0; i < 60 && w.ended() === null; i++) {
      await w.tick(1000);
      await w.settle();
    }
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
    expect(exits()).toEqual([]);
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((x: any) => x.sid)).toEqual([sid]);
  });
});

describe('input and a kill come to an asleep tab in one batch', () => {
  it('the first piece starts claude in the same step, the second is held by the waking tab, the kill closes it: the held input goes nowhere', async () => {
    await start({ config: { sleepEnv: 1 } });
    const sid = await doneClaude();
    await minute();
    await w.until('asleep', () => w.logs.some((l) => l.includes('claude уснул')));
    // The wake-up is a continuation of the step that held the first piece (core/update.ts): an asleep tab with held
    // input never sees another message. So: asleep + Hold, asleep+q + Wake, waking+q + Hold, waking+q + Kill.
    const a = send({ cmd: 'write', sid, data: 'one' });
    const b = send({ cmd: 'write', sid, data: 'two' });
    const k = send({ cmd: 'kill', sid });
    // closing(waking)+q + Hold, closing(waking)+q + Kill
    send({ cmd: 'write', sid, data: 'three' });
    send({ cmd: 'kill', sid });
    await w.until('the exit', () => exits().length === 1);
    await w.settle(10);
    expect([answer(a), answer(b), answer(k)]).toMatchObject([{ ok: true }, { ok: true }, { ok: true }]);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.ptys.length).toBe(2);
    expect(w.logs.filter((l) => l.includes('бужу claude')).length).toBe(1);
    expect(w.ptys[1]!.writes).toEqual([]);
    expect(await list()).toEqual([]);
  });
});

describe('the daemon stops while a tab sleeps', () => {
  it('the asleep tab is closed with the others (asleep + Kill), its description stays for the next start, the daemon ends', async () => {
    await start({ config: { sleepEnv: 1 } });
    const sid = await doneClaude();
    await minute();
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    const kills = w.kills.length;
    send({ cmd: 'shutdown' });
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
    // The stop asks to kill the tree of every tab, of an asleep one too; its process has exited, so the real
    // ProcessTree only closes the console (infra/ProcessTree.ts). Nothing says the tab exited.
    expect(w.kills.length).toBe(kills + 1);
    expect(exits()).toEqual([]);
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((x: any) => x.sid)).toEqual([sid]);
  });
});

describe('a tab closed while it falls asleep, nothing typed', () => {
  it('the sleep is cancelled at its 15 s as for a tab that is not closed; the exit that comes before the limit of the kill ends the tab', async () => {
    await start({ config: { sleepEnv: 1 }, treeHangs: true });
    const sid = await doneClaude();
    await minute();
    await w.until('the tree is being killed for the sleep', () => w.kills.length === 1);
    await w.tick(1000);
    expect(await c.ask({ cmd: 'kill', sid })).toMatchObject({ ok: true });
    // closing(falling) + SleepCancelled
    await w.tick(14000);
    await w.settle();
    expect(w.logs.filter((l) => l.includes('сон отменён')).length).toBe(1);
    expect(exits()).toEqual([]);
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => exits().length === 1);
    expect(exits()[0]).toMatchObject({ sid, code: 0, state: 'exited' });
    expect(w.logs.some((l) => l.includes('выхода нет'))).toBe(false);
  });
});
