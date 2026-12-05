// Late signals of a tab that is over (docs/answers-03-s6b.md §4). The handle of such a tab keeps its last record, and
// a signal that was on its way is still applied to it. What that may not do: no frame to a window, no write to a
// process, no write of sessions.json. Only lines of the journal that legacy writes too.
import { afterEach, describe, expect, it } from 'vite-plus/test';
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
  it('output, a title, OSC 9 and the terminal question of its process: nothing but the output itself to a window that is still subscribed, as in legacy', async () => {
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
    // Legacy gives the output of a process to its subscribers whatever the tab is (daemon.js: the handler of data
    // looks only at "is this still the process of the tab"), and so does this daemon. Nothing else comes out: no
    // state, no title, no `updated`, no answer to the terminal question, no save.
    expect(seen().slice(0, before.length)).toEqual(before);
    expect(c.frames.slice(-late.length)).toEqual(late.map((data) => ({ ev: 'data', sid, data })));
    expect(seen().length).toBe(before.length + late.length);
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
