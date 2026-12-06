// Domain tests of the interpreter of a client's line (plan 03 S6b): what the daemon does with the commands that
// `core/line.ts` returns, on the paths the other domain tests do not pass — a read and a check that fail, a detach,
// the stop in progress, the sleep threshold of the environment, the looks planned again. No trace snapshot here: the
// journal lines of the failures carry a stack.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { SESSIONS_FILE, startDaemon, tab, type World } from './harness.ts';

let w: World;
afterEach(async () => {
  await w?.dispose();
});

const claudeTab = (): Record<string, unknown> =>
  tab({
    file: 'claude.exe',
    args: [],
    meta: { kind: 'claude', claudeSessionId: '66666666-7777-4888-8999-aaaaaaaaaaaa' },
    wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
  });
const pass = async (ms: number, step: number): Promise<void> => {
  for (let left = ms; left > 0; left -= step) {
    await w.tick(Math.min(step, left));
    await w.settle(2);
  }
};

describe('the long commands that fail', () => {
  it('read of a screen that cannot be read: the client is refused, the journal says why', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    w.breakScreens('the buffer is gone');
    expect(await c.ask({ cmd: 'read', sid: session.sid })).toMatchObject({ ok: false, error: 'вывод не прочитан' });
    expect(w.logs.some((l) => l.includes('вывод не прочитан: Error: the buffer is gone'))).toBe(true);
    // The daemon goes on.
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ ok: true });
  });

  it('the check of the Codex hook that fails: the client gets the reason', async () => {
    w = await startDaemon({ codexHookFails: 'codex did not start' });
    const c = w.connect();
    await c.hello();
    expect(await c.ask({ cmd: 'codexHook', file: 'codex.exe' })).toMatchObject({
      ok: false,
      error: 'Error: codex did not start',
    });
  });
});

describe('detach', () => {
  it('a detached window gets no more output of the tab', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    await c.ask({ cmd: 'attach', sid: session.sid });
    w.ptys[0]!.emit('seen\r\n');
    await w.until('the output reaches the window', () =>
      c.frames.some((f) => f.ev === 'data' && f.data === 'seen\r\n'),
    );
    expect(await c.ask({ cmd: 'detach', sid: session.sid })).toMatchObject({ ok: true });
    w.ptys[0]!.emit('not seen\r\n');
    await w.screensSettled();
    await w.settle(5);
    expect(c.frames.filter((f) => f.ev === 'data').map((f) => f.data)).toEqual(['seen\r\n']);
  });
});

describe('the daemon is stopping', () => {
  it('a command that was already on its way when the stop began is not done', async () => {
    w = await startDaemon({ treeHangs: true });
    const c = w.connect();
    const other = w.connect();
    await c.hello();
    await other.hello();
    const { session } = await c.ask(tab());
    // The stop ends every connection at once, so the refusal itself reaches nobody. What can be seen: a line that
    // waits in the inbox right behind `shutdown` does nothing — the input does not reach the process, which is still
    // there (its tree does not die).
    c.send({ id: 'stop', cmd: 'shutdown' });
    other.send({ id: 'late', cmd: 'write', sid: session.sid, data: 'late input' });
    await w.until('the tree is asked to die', () => w.kills.length === 1);
    await w.settle(5);
    expect(w.ptys[0]!.writes.join('')).not.toContain('late input');
  });
});

describe('the sleep threshold', () => {
  it('the one of the environment wins: the command changes nothing and the answer says whose number it is', async () => {
    w = await startDaemon({ config: { sleepEnv: 5 } });
    const c = w.connect();
    await c.hello();
    expect(await c.ask({ cmd: 'sleep', min: 2 })).toMatchObject({ ok: true, min: 5, env: true });
    expect(w.logs.filter((l) => l.startsWith('порог сна вкладок Claude'))).toEqual([]);
  });

  it('a new threshold plans the looks again, from the moment it is set', async () => {
    w = await startDaemon({ config: { sleepEnv: null } });
    const c = w.connect();
    await c.hello();
    // One minute: the daemon looks every 15 s from now on. With the looks of the old threshold (every 30 s) the tab
    // below would fall asleep at 1:30, not at 1:15.
    expect(await c.ask({ cmd: 'sleep', min: 1 })).toMatchObject({ min: 1, env: false });
    await pass(10000, 5000);
    const made = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, made.session.sid);
    await w.settle();
    await pass(60000, 5000);
    expect(w.kills).toEqual([]);
    await pass(10000, 5000);
    await w.until('the tab is being put to sleep', () => w.kills.length === 1);
  });
});

describe('the number of a process is awaited on Effect (plan 03 S6b)', () => {
  it('the stop while the wait for the number of a tab fails: the tree of that tab is killed all the same', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const fail = w.breakNextPid();
    c.send({ id: 'new', ...tab() });
    await w.settle(5);
    c.send({ id: 'stop', cmd: 'shutdown' });
    await w.settle(5);
    // The stop waits for the number: without it only the console would be closed.
    expect(w.kills).toEqual([]);
    fail('the query of the process tree broke');
    await w.until('the tree is killed', () => w.kills.length === 1);
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
  });

  it('the stop with a tree whose kill fails: the journal says so, the other tab is closed, the daemon ends', async () => {
    w = await startDaemon({ treeFails: 'taskkill is not there' });
    const c = w.connect();
    await c.hello();
    const first = await c.ask(tab());
    await c.ask(tab());
    c.send({ id: 'stop', cmd: 'shutdown' });
    await w.until('both trees are asked to die', () => w.kills.length === 2);
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    const lines = w.logs.filter((l) => l.includes('остановка дерева упала'));
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain(`терминал ${first.session.sid}: остановка дерева упала — Error: taskkill is not there`);
  });

  // docs/answers-03-r28.md §5: the guard around `close()` of a tab at the stop. Its effect is not the journal line:
  // without it the throw of one tab would end the stop before the other tabs are closed and their trees killed.
  it('the stop with a tab whose close throws: the journal says so, the other tab is closed, both trees are killed, the daemon ends', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const first = await c.ask(tab());
    const second = await c.ask(tab());
    // The step «the tab is closed» of the first tab throws: nothing in the daemon does today, so a bug is injected.
    w.breakTabRecord(first.session.sid, 'the step of the tab broke');
    c.send({ id: 'stop', cmd: 'shutdown' });
    await w.until('both trees are asked to die', () => w.kills.length === 2);
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    const lines = w.logs.filter((l) => l.includes('остановка дерева упала'));
    expect(lines.length).toBe(1);
    expect(lines[0]).toContain(
      `терминал ${first.session.sid}: остановка дерева упала — Error: the step of the tab broke`,
    );
    expect(w.kills.map((k) => k.sid)).toEqual([first.session.sid, second.session.sid]);
    // The console of the other tab is closed, and the descriptions were written before the tabs were touched.
    expect(w.trace().filter((l) => /^pty \d+ kill/.test(l)).length).toBe(2);
    expect(w.disk.files.get(SESSIONS_FILE)).toContain(second.session.sid);
  });

  it('a tab wakes up and the wait for the number of its new process fails: one line of an unhandled error, the daemon goes on', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 } });
    const c = w.connect();
    await c.hello();
    const made = await c.ask(claudeTab());
    const sid = made.session.sid;
    w.hook('claude', { hook_event_name: 'Stop' }, sid);
    await w.settle();
    await pass(60000, 5000);
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    const fail = w.breakNextPid();
    expect(await c.ask({ cmd: 'write', sid, data: '\r' })).toMatchObject({ ok: true });
    await w.until('the second process is started', () => w.ptys.length === 2);
    fail('the query of the process tree broke');
    await w.until('the line of the unhandled error', () => w.logs.some((l) => l.startsWith('необработанная ошибка: ')));
    expect(w.logs.filter((l) => l.startsWith('необработанная ошибка: '))).toEqual([
      expect.stringContaining('необработанная ошибка: Error: the query of the process tree broke'),
    ]);
    expect(w.logs.some((l) => l.includes('claude поднялся'))).toBe(false);
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ ok: true });
  });
});
