// The other time-based rules of a tab on the TestClock, through the whole daemon (plan 03 S5): the wake of an asleep
// Claude tab, the turn line of Codex, the redraw of a scrolled alternate screen. The same rules are unit-tested on
// Session with plain timers (test/unit/domain/tab.test.mts); here the timers are fibers on the Effect clock and the
// signals go through the inbox of the daemon.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
let w: World;
let c: TestClient;
// The trace of every test is pinned (plan 03 S7): a step that only moves decisions must not change it.
afterEach(async () => {
  if (w) expect(await w.traced()).toMatchSnapshot();
  await w?.dispose();
});

/** Time passes in small steps; after each the screens parse and the dispatcher applies what came. */
const pass = async (ms: number, step = 50): Promise<void> => {
  for (let left = ms; left > 0; left -= step) {
    await w.tick(Math.min(step, left));
    await w.screensSettled();
    await w.settle(2);
  }
};
const open = async (o: Record<string, unknown>, config: object = {}): Promise<string> => {
  w = await startDaemon({ config: { sleepEnv: 0, ...config } });
  c = w.connect();
  await c.hello();
  return (await c.ask(tab(o))).session.sid;
};
const emit = async (text: string, n = -1): Promise<void> => {
  w.ptys.at(n)!.emit(text);
  // The output is a signal: the daemon gives it to the screen a turn later, and the screen may post a signal of its
  // own. Two rounds, so that what follows sees the text on the screen.
  for (let i = 0; i < 2; i++) {
    await w.settle();
    await w.screensSettled();
  }
};
const states = (): [string, string][] => c.frames.filter((f) => f.ev === 'state').map((f) => [f.state, f.by]);

describe('wake of an asleep Claude tab', () => {
  const asleep = async (): Promise<string> => {
    const sid = await open(
      {
        file: 'claude.exe',
        args: [],
        meta: { kind: 'claude', claudeSessionId: CONVERSATION },
        wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
      },
      { sleepEnv: 1 },
    );
    w.hook('claude', { hook_event_name: 'Stop' }, sid);
    await w.settle();
    await pass(60000, 15000);
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    return sid;
  };

  it('claude does not start on the wake-up: the tab sleeps again, the reason is on its screen, the next input tries again', async () => {
    const sid = await asleep();
    w.failNextSpawn('no such program');
    await c.ask({ cmd: 'write', sid, data: 'lost' });
    await w.settle();
    expect(w.ptys.length).toBe(1);
    expect(w.logs.some((l) => l.includes('claude не поднялся'))).toBe(true);
    expect((await c.ask({ cmd: 'list' })).sessions[0].asleep).toBe(true);
    expect(String((await c.ask({ cmd: 'read', sid })).text)).toContain('no such program');
    // The input that tried to wake the tab is dropped: the next one starts claude, and only the new input is held.
    await c.ask({ cmd: 'write', sid, data: 'again' });
    expect(w.ptys.length).toBe(2);
    await pass(10);
    await emit('claude is back');
    await pass(8000);
    expect(w.ptys[1]!.writes).toEqual(['again']);
  });

  it('claude does not start on the wake-up because the files of the program were replaced (no conpty.dll): the text for a person, in the journal and on the screen', async () => {
    const sid = await asleep();
    w.failNextSpawn('Cannot find conpty.dll at C:/app');
    await c.ask({ cmd: 'write', sid, data: 'lost' });
    await w.settle();
    const line = w.logs.find((l) => l.includes('claude не поднялся')) ?? '';
    expect(line).toContain('Файлы программы заменены, пока она работала');
    expect(line).toContain('(Cannot find conpty.dll at C:/app)');
    const text = String((await c.ask({ cmd: 'read', sid })).text);
    expect(text).toContain('Файлы программы заменены, пока она работала');
    expect((await c.ask({ cmd: 'list' })).sessions[0].asleep).toBe(true);
  });

  it('input starts claude again with --resume; the input is held until the new claude is quiet, Enter apart', async () => {
    const sid = await asleep();
    expect(w.ptys.length).toBe(1);
    await c.ask({ cmd: 'write', sid, data: 'hi\r' });
    expect(w.ptys.length).toBe(2);
    const second = w.ptys[1]!;
    expect([second.opts.args].flat().join(' ')).toContain(`--resume ${CONVERSATION}`);
    expect(second.writes).toEqual([]);
    await pass(10);
    await emit('claude is back\r\n');
    await c.ask({ cmd: 'write', sid, data: 'more' });
    expect(second.writes).toEqual([]);
    await pass(8000);
    expect(second.writes).toEqual(['hi', '\r', 'more']);
    expect(w.ptys[0]!.writes).toEqual([]);
    const listed = (await c.ask({ cmd: 'list' })).sessions[0];
    expect(listed.pid).toBe(second.pid);
    expect(listed.asleep).toBe(undefined);
    expect(c.frames.some((f) => f.ev === 'exit')).toBe(false);
  });

  it('nothing is written while the new claude keeps drawing', async () => {
    const sid = await asleep();
    await c.ask({ cmd: 'write', sid, data: 'hi\r' });
    const second = w.ptys[1]!;
    for (let i = 0; i < 20; i++) {
      await emit(`frame ${i}\r\n`);
      await pass(100);
    }
    expect(second.writes).toEqual([]);
  });
});

describe('a Codex tab: the state follows the turn line on the screen', () => {
  const TURN = 'Working \x1b[2m(3s • \x1b[0m\x1b[1mesc\x1b[0m\x1b[2m to interrupt)\x1b[0m';
  const codex = (): Promise<string> => open({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });

  it('the line stays for a second: working; the "interrupted" note in its place: done', async () => {
    await codex();
    await emit(`\x1b[5;1H${TURN}`);
    await pass(600);
    expect(states()).toEqual([]);
    await pass(1500);
    expect(states()).toEqual([['working', 'screen']]);
    await emit('\x1b[5;1H\x1b[2K■ Conversation interrupted - tell the model what to do differently');
    await pass(1000);
    expect(states()).toEqual([
      ['working', 'screen'],
      ['done', 'screen'],
    ]);
  });

  it('the line goes away with no note: done only after the output is quiet', async () => {
    await codex();
    await emit(`\x1b[5;1H${TURN}`);
    await pass(2000);
    await emit('\x1b[5;1H\x1b[2Kanswer text');
    await pass(4000);
    expect(states()).toEqual([['working', 'screen']]);
    await pass(3000);
    expect(states()).toEqual([
      ['working', 'screen'],
      ['done', 'screen'],
    ]);
  });

  it('the same words as plain text are not a turn, however long they stay', async () => {
    await codex();
    await emit('\x1b[5;1HWorking (3s • esc to interrupt)');
    await pass(10000, 250);
    expect(states()).toEqual([]);
  });
});

describe('the alternate screen of an agent was scrolled not by the program', () => {
  it('an agent tab: the pty is made one column narrower and back; the size of the tab does not change', async () => {
    await open({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
    const p = w.ptys[0]!;
    await emit('\x1b[?1049h\x1b[24;1Hlast row\n');
    await pass(100, 10);
    expect(p.resizes).toEqual([]);
    await pass(100, 10);
    expect(p.resizes).toEqual([[79, 24]]);
    await pass(300, 10);
    expect(p.resizes).toEqual([
      [79, 24],
      [80, 24],
    ]);
    expect(w.logs.filter((l) => l.includes('перерисовка')).length).toBe(1);
    expect((await c.ask({ cmd: 'list' })).sessions[0]).toMatchObject({ cols: 80, rows: 24 });
    // Calm after it: more of the same scroll within the calm time does not resize again.
    await pass(5000, 100);
    expect(p.resizes.length).toBe(2);
  });

  it('a plain terminal is left alone', async () => {
    await open({});
    await emit('\x1b[?1049h\x1b[24;1Hlast row\n');
    await pass(2000);
    expect(w.ptys[0]!.resizes).toEqual([]);
  });

  it('the process has exited before the quiet time passed: nothing is resized', async () => {
    await open({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
    const p = w.ptys[0]!;
    await emit('\x1b[?1049h\x1b[24;1Hlast row\n');
    await pass(100, 10);
    p.exit(0);
    await pass(2000);
    expect(p.resizes).toEqual([]);
  });
});
