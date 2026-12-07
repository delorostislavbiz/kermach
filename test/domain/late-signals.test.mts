// Late signals of a tab that is over (docs/answers-03-s6b.md §4). The handle of such a tab keeps its last record, and
// a signal that was on its way is still applied to it. What that may not do: no frame to a window, no write to a
// process, no write of sessions.json. Only lines of the journal that legacy writes too.
import '../unit/test-names.ts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { CLOSED_MS, NO_EXIT_MS } from '../../daemon/next/Daemon.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
let w: World;
let c: TestClient;
afterEach(async () => {
  await w?.dispose();
});

/** What the outside can see of the daemon, but the journal: frames, writes to processes, kills, the disk. */
const seen = (): string[] => w.trace().filter((l) => !l.startsWith('log '));
const quiet = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await w.settle(10);
    await w.screensSettled();
  }
  // Nothing that was put off is due later either: a save, a look, a timer of the tab.
  await w.tick(120000);
  await w.settle(10);
};

describe('a tab that is over', () => {
  it('output, a title, OSC 9 and the terminal question of its process: no state, no title, no answer to the question, no save, no line in the journal', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const other = w.connect();
    await other.hello();
    const sid = (await c.ask(tab({ meta: { kind: 'codex' } }))).session.sid;
    await c.ask({ cmd: 'attach', sid });
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.some((x) => x.ev === 'exit'));
    await quiet();
    const before = seen();
    const logs = w.logs.length;
    const late = ['late output', ESC + ']0;a late title' + BEL, ESC + ']9;a late question' + BEL, ESC + '[c'];
    for (const d of late) w.ptys[0]!.emit(d);
    await quiet();
    // What the window that is still subscribed gets of the output itself is not pinned here: docs/answers-03-r23.md
    // §1 (D-007).
    expect(seen().slice(0, before.length)).toEqual(before);
    expect(other.frames.filter((x) => x.ev === 'data')).toEqual([]);
    expect(w.logs.slice(logs)).toEqual([]);
    expect(w.ptys[0]!.writes).toEqual([]);
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ sessions: [] });
  });

  it('the number of its process comes after its exit: the request is refused, one line in the journal as in legacy, nothing else', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const release = w.holdNextPid();
    c.send({ id: 9101, ...tab() });
    await w.settle(5);
    w.ptys[0]!.exit(0);
    await quiet();
    const before = seen();
    const logs = w.logs.length;
    release();
    await w.until('the reply to create', () => c.frames.some((f) => f.id === 9101));
    await quiet();
    expect(c.frames.find((f) => f.id === 9101)).toMatchObject({
      ok: false,
      error: 'терминал вышел сразу после запуска',
    });
    // The reply is the only thing the outside sees.
    expect(seen().slice(before.length)).toEqual([expect.stringContaining('"id":9101')]);
    expect(seen().slice(0, before.length)).toEqual(before);
    expect(w.logs.slice(logs)).toEqual([
      expect.stringMatching(/^терминал \S+ вышел раньше, чем ушёл ответ на create: /),
    ]);
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ sessions: [] });
  });
});

// divergence: D-007
describe('D-007: after the `exit` of a tab nothing of it reaches a window', () => {
  const late = ['late output', ESC + ']0;a late title' + BEL, ESC + ']9;a late question' + BEL, ESC + '[c'];

  it('the tab ended by its exit: late output reaches no window, the subscribed one too; a second exit event changes nothing', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const sid = (await c.ask(tab({ meta: { kind: 'codex' } }))).session.sid;
    await c.ask({ cmd: 'attach', sid });
    w.ptys[0]!.emit('the last words');
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.some((x) => x.ev === 'exit'));
    await quiet();
    // Every `data` of the tab is before its `exit`.
    const mine = c.frames.filter((x) => x.sid === sid && (x.ev === 'data' || x.ev === 'exit'));
    expect(mine.at(-1)).toEqual({ ev: 'exit', sid, code: 0, state: 'exited' });
    expect(mine.slice(0, -1).map((x) => x.data)).toContain('the last words');
    const before = seen();
    const logs = w.logs.length;
    for (const d of late) w.ptys[0]!.emit(d);
    // A code that would make a Codex tab an error, had it been the first.
    w.ptys[0]!.exit(3);
    await quiet();
    expect(seen()).toEqual(before);
    expect(w.logs.slice(logs)).toEqual([]);
    expect(w.ptys[0]!.writes).toEqual([]);
    expect(w.sizes().subscribers).toBe(0);
  });

  it('the tab ended at the limit of D-006 while its process runs: what the process prints and its exit event reach no window', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 }, treeHangs: true });
    c = w.connect();
    await c.hello();
    const sid = (await c.ask(tab({ meta: { kind: 'codex' } }))).session.sid;
    await c.ask({ cmd: 'attach', sid });
    await c.ask({ cmd: 'kill', sid });
    // The tree does not die: the closed tab still prints, and until its end the window gets it.
    w.ptys[0]!.emit('still printing');
    await w.settle(10);
    await w.screensSettled();
    expect(c.frames.at(-1)).toEqual({ ev: 'data', sid, data: 'still printing' });
    expect(c.frames.some((x) => x.ev === 'exit')).toBe(false);
    await w.tick(CLOSED_MS);
    await w.until('the exit', () => c.frames.some((x) => x.ev === 'exit'));
    await quiet();
    expect(c.frames.filter((x) => x.sid === sid && (x.ev === 'data' || x.ev === 'exit')).at(-1)).toMatchObject({
      ev: 'exit',
    });
    const before = seen();
    const logs = w.logs.length;
    for (const d of late) w.ptys[0]!.emit(d);
    w.ptys[0]!.exit(3);
    await quiet();
    expect(seen()).toEqual(before);
    expect(w.logs.slice(logs)).toEqual([]);
    expect(w.ptys[0]!.writes).toEqual([]);
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ sessions: [] });
  });

  it('the tab ended at the limit of D-003 (the wait for the number failed): its exit event that comes later changes nothing', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const fail = w.breakNextPid();
    c.send({ id: 9201, ...tab() });
    await w.settle(5);
    fail('the query of the process tree broke');
    await w.until('the reply to create', () => c.frames.some((x) => x.id === 9201));
    await w.tick(NO_EXIT_MS);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    await quiet();
    const before = seen();
    const logs = w.logs.length;
    w.ptys[0]!.emit('late output');
    w.ptys[0]!.exit(1);
    await quiet();
    expect(seen()).toEqual(before);
    expect(w.logs.slice(logs)).toEqual([]);
  });

  it('a window that asked to follow the tab and has no snapshot yet when the tab ends: the request is refused, no `data` after', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const sid = (await c.ask(tab())).session.sid;
    c.send({ id: 9301, cmd: 'attach', sid });
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.some((x) => x.ev === 'exit'));
    await quiet();
    const at = c.frames.findIndex((x) => x.ev === 'exit');
    expect(c.frames.slice(at + 1).filter((x) => x.ev === 'data')).toEqual([]);
    expect(c.frames.filter((x) => x.id === 9301)).toHaveLength(1);
    w.ptys[0]!.emit('late output');
    await quiet();
    expect(c.frames.filter((x) => x.ev === 'data')).toEqual([]);
  });
});
