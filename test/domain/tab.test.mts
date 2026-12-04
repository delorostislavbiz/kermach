// What a tab does with the output of its process, through the whole daemon (plan 03 S7, step 2). These cases were
// tested only on the class Session (test/unit/domain/session.test.mts); the class goes away in S7, the behaviour must
// not. The trace of every test is pinned with a snapshot, like in the other domain tests.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
let w: World;
let c: TestClient;
afterEach(async () => {
  if (w) expect(w.trace()).toMatchSnapshot();
  await w?.dispose();
});

const open = async (o: Record<string, unknown> = {}, config: object = {}): Promise<string> => {
  w = await startDaemon({ config: { sleepEnv: 0, ...config } });
  c = w.connect();
  await c.hello();
  return (await c.ask(tab(o))).session.sid;
};
const emit = async (text: string, n = -1): Promise<void> => {
  w.ptys.at(n)!.emit(text);
  await w.screensSettled();
  await w.settle(3);
};
const states = (): [string, string][] => c.frames.filter((f) => f.ev === 'state').map((f) => [f.state, f.by]);
const data = (): string =>
  c.frames
    .filter((f) => f.ev === 'data')
    .map((f) => f.data)
    .join('');
const screen = async (sid: string): Promise<string> => String((await c.ask({ cmd: 'read', sid })).text || '');

describe('the terminal question "who are you" (DA1)', () => {
  it('is answered by the daemon once, even cut between two pieces of output, and is not sent to the window', async () => {
    const sid = await open();
    await c.ask({ cmd: 'attach', sid });
    const p = w.ptys[0]!;
    await emit('before\x1b[');
    expect(p.writes).toEqual([]);
    await emit('cafter');
    expect(p.writes).toEqual(['\x1b[?1;2c']);
    // A later question is not the daemon's any more: it goes to the window as it is.
    await emit('\x1b[c');
    expect(p.writes).toEqual(['\x1b[?1;2c']);
    expect(await screen(sid)).toContain('beforeafter');
    expect(data()).toBe('beforeafter\x1b[c');
  });
});

describe('OSC 9', () => {
  it('of Codex: a question makes the tab waiting, the end of a turn done; a progress report is not ours', async () => {
    await open({ file: 'codex.exe', args: [], meta: { kind: 'codex', codexSessionId: CONVERSATION } });
    await emit('\x1b]9;4;1;50\x07');
    expect(states()).toEqual([]);
    await emit('\x1b]9;Approval requested: run a command\x07');
    // OSC 9 comes as a signal of its own, after the screen has parsed the text.
    await w.until('waiting', () => states().length === 1);
    expect(states()).toEqual([['waiting', 'osc9']]);
    await emit('\x1b]9;Agent turn complete\x07');
    await w.until('done', () => states().length === 2);
    expect(states()).toEqual([
      ['waiting', 'osc9'],
      ['done', 'osc9'],
    ]);
  });

  it('in a tab that is not Codex changes nothing', async () => {
    await open();
    await emit('\x1b]9;Approval requested: run a command\x07');
    expect(states()).toEqual([]);
  });
});

describe('a Claude tab that woke up: the process before the sleep is nobody', () => {
  it('late output and a late exit of the replaced process change nothing; the exit of the new one ends the tab', async () => {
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
    for (let i = 0; i < 4; i++) {
      await w.tick(15000);
      await w.settle();
    }
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    await c.ask({ cmd: 'write', sid, data: 'x' });
    expect(w.ptys.length).toBe(2);
    await emit('new screen\r\n', 1);
    await emit('OUTPUT OF THE DEAD PROCESS\r\n', 0);
    w.ptys[0]!.exit(9);
    await w.settle();
    const shown = await screen(sid);
    expect(shown).toContain('new screen');
    expect(shown).not.toContain('OUTPUT OF THE DEAD PROCESS');
    expect(c.frames.some((f) => f.ev === 'exit')).toBe(false);
    expect((await c.ask({ cmd: 'list' })).sessions[0].asleep).toBe(undefined);
    w.ptys[1]!.exit(1);
    await w.until('the exit', () => c.frames.some((f) => f.ev === 'exit'));
    expect(c.frames.find((f) => f.ev === 'exit')).toMatchObject({ sid, code: 1, state: 'error' });
  });
});

describe('the log file of a tab', () => {
  it('the screen is written into it when the tab is over', async () => {
    // A fixed name: the path is in the trace of the test.
    const dir = path.join(os.tmpdir(), 'kermach-tab-domain-log');
    fs.rmSync(dir, { recursive: true, force: true });
    try {
      const logPath = path.join(dir, 'deep', 'tab.log');
      await open({ meta: { logPath } });
      await emit('first line\r\nsecond line\r\n');
      w.ptys[0]!.exit(0);
      await w.until('the screen is written', () => w.logs.some((l) => l.includes('экран записан')));
      expect(fs.readFileSync(logPath, 'utf8')).toBe('first line\nsecond line\n');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a path that is not absolute: nothing is written', async () => {
    await open({ meta: { logPath: 'relative.log' } });
    await emit('text\r\n');
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.some((f) => f.ev === 'exit'));
    await w.settle();
    expect(w.logs.some((l) => l.includes('экран'))).toBe(false);
    expect(fs.existsSync('relative.log')).toBe(false);
  });
});
