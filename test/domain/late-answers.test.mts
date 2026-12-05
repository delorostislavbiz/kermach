// The answers of the long commands (docs/answers-03-s6b.md §2): `read`, the snapshot of `attach` and the check of the
// Codex hook answer where their result comes, not in a turn of the dispatcher. The conditions: a throw there is the
// line of an unhandled error in the journal and the daemon goes on; they write to sockets only — the probe of the
// harness reports a write into a collection of the daemon outside a turn as a defect, and `dispose` fails on it.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

let w: World;
let c: TestClient;
afterEach(async () => {
  await w?.dispose();
});

const start = async (): Promise<string> => {
  w = await startDaemon({ config: { sleepEnv: 0 } });
  c = w.connect();
  await c.hello();
  return (await c.ask(tab())).session.sid;
};
const unhandled = (): string[] => w.logs.filter((l) => l.startsWith('необработанная ошибка: '));
/** The daemon still serves: another window gets the list. */
const serves = async (sid: string): Promise<void> => {
  const other = w.connect();
  await other.hello();
  expect((await other.ask({ cmd: 'list' })).sessions.map((s: any) => s.sid)).toEqual([sid]);
};

describe('an answer of a long command that cannot be written', () => {
  it('read: the failure is one line of an unhandled error, the daemon goes on', async () => {
    const sid = await start();
    c.breakWrites('the socket broke');
    c.send({ id: 7001, cmd: 'read', sid });
    await w.until('the line in the journal', () => unhandled().length > 0);
    await w.settle(5);
    expect(unhandled().length).toBe(1);
    expect(unhandled()[0]).toContain('Error: the socket broke');
    await serves(sid);
  });

  it('the snapshot of attach: the guard is the one of the screen (t633) — its own line, the subscription is dropped, the daemon goes on', async () => {
    const sid = await start();
    c.breakWrites('the socket broke');
    c.send({ id: 7002, cmd: 'attach', sid });
    const lines = (): string[] => w.logs.filter((l) => l.includes('снимок для подписки не отправлен'));
    await w.until('the line in the journal', () => lines().length > 0);
    await w.settle(5);
    expect(lines().length).toBe(1);
    expect(lines()[0]).toContain('Error: the socket broke');
    expect(unhandled()).toEqual([]);
    c.breakWrites(null);
    // Not subscribed: output of the tab does not come to this client.
    w.ptys[0]!.emit('after');
    await w.settle(5);
    await w.screensSettled();
    expect(c.frames.filter((x) => x.ev === 'data')).toEqual([]);
    await serves(sid);
  });

  it('the check of the Codex hook: the same', async () => {
    const sid = await start();
    c.breakWrites('the socket broke');
    c.send({ id: 7003, cmd: 'codexHook', file: 'codex.exe' });
    await w.until('the line in the journal', () => unhandled().length > 0);
    await w.settle(5);
    expect(unhandled().length).toBe(1);
    expect(unhandled()[0]).toContain('Error: the socket broke');
    await serves(sid);
  });
});
