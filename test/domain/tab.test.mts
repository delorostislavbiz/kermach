// What a tab does with the output of its process, through the whole daemon (plan 03 S7, step 2). These cases were
// tested only on the class Session (test/unit/domain/session.test.mts); the class goes away in S7, the behaviour must
// not. The trace of every test is pinned with a snapshot, like in the other domain tests.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOOK_TOKEN, startDaemon, tab, type TestClient, type World } from './harness.ts';

const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
let w: World;
let c: TestClient;
afterEach(async () => {
  if (w) expect(await w.traced()).toMatchSnapshot();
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
  // The output is a signal: the daemon gives it to the screen, the screen parses it and may post a signal of its own
  // (a title, OSC 9). Two rounds, so that a test that expects nothing checks after all of that has been applied.
  for (let i = 0; i < 2; i++) {
    await w.settle();
    await w.screensSettled();
  }
};
/** A Claude tab that is "done" longer than the threshold of one minute: asleep, its process gone. */
const asleepClaude = async (): Promise<string> => {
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
  return sid;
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

  // A Claude tab, not a plain terminal: a plain terminal has no state at all, so a notification taken by mistake
  // would not be seen from outside.
  it('in a tab that is not Codex changes nothing', async () => {
    await open({ file: 'claude.exe', args: [], meta: { kind: 'claude', claudeSessionId: CONVERSATION } });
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
    // The screen is written from a callback of the screen, a moment after the exit: real time, not the test clock.
    await new Promise((r) => setTimeout(r, 50));
    await w.settle();
    expect(w.logs.some((l) => l.includes('экран'))).toBe(false);
    expect(fs.existsSync('relative.log')).toBe(false);
  });
});

describe('what a tab starts and what a window can ask of it', () => {
  it('the process gets the size, the folder and the variables of the tab', async () => {
    const sid = await open({ env: { EXTRA: '1' } });
    const o = w.ptys[0]!.opts;
    expect(o.file).toBe('shell.exe');
    expect([o.cols, o.rows, o.cwd, o.sid]).toEqual([80, 24, os.tmpdir(), sid]);
    expect([o.args].flat().join(' ')).toContain('-x');
    expect(o.env.EXTRA).toBe('1');
    expect(o.env.KERMACH_TAB_KEY).toBe(sid);
    expect(o.env.KERMACH_HOOK_TOKEN).toBe(HOOK_TOKEN);
    expect(o.env.KERMACH_HOOK_PORT).toBe('4321');
    expect((await c.ask({ cmd: 'list' })).sessions[0]).toMatchObject({ sid, pid: w.ptys[0]!.pid, cols: 80, rows: 24 });
  });

  it('resize reaches the process and the screen, and the list shows the new size', async () => {
    const sid = await open();
    await c.ask({ cmd: 'resize', sid, cols: 100, rows: 30 });
    expect(w.ptys[0]!.resizes).toEqual([[100, 30]]);
    expect((await c.ask({ cmd: 'list' })).sessions[0]).toMatchObject({ cols: 100, rows: 30 });
    // The screen is as wide: a line of 100 characters is one row.
    await emit('x'.repeat(100) + '\r\nnext');
    expect(await screen(sid)).toBe('x'.repeat(100) + '\nnext');
  });

  it('read: plain text by default, with colours when asked for ansi', async () => {
    const sid = await open();
    await emit('\x1b[31mred\x1b[0m plain\r\n');
    expect(await screen(sid)).toBe('red plain');
    expect(String((await c.ask({ cmd: 'read', sid, format: 'ansi' })).text)).toContain('\x1b[31mred');
  });
});

describe('signals of a tab are applied in the order they came', () => {
  it('the last output of a process is on the screen and at the window before its exit', async () => {
    const sid = await open();
    await c.ask({ cmd: 'attach', sid });
    // The same turn: the output and the exit wait in the inbox together.
    w.ptys[0]!.emit('last words\r\n');
    w.ptys[0]!.exit(5);
    await w.until('the exit', () => c.frames.some((f) => f.ev === 'exit'));
    const order = c.frames.filter((f) => f.ev === 'data' || f.ev === 'exit').map((f) => f.ev);
    expect(order).toEqual(['data', 'exit']);
    expect(data()).toBe('last words\r\n');
    expect(c.frames.find((f) => f.ev === 'exit')).toMatchObject({ sid, code: 5 });
  });

  it('output of the old process that waits behind the input that woke the tab is dropped', async () => {
    const sid = await asleepClaude();
    // The same turn, in this order: the input that wakes the tab, then late output and the exit of the old process.
    c.send({ cmd: 'write', sid, data: 'x' });
    w.ptys[0]!.emit('LATE OUTPUT OF THE OLD PROCESS\r\n');
    w.ptys[0]!.exit(7);
    await w.until('the new process', () => w.ptys.length === 2);
    for (let i = 0; i < 2; i++) {
      await w.settle();
      await w.screensSettled();
    }
    expect(await screen(sid)).not.toContain('LATE OUTPUT OF THE OLD PROCESS');
    expect(c.frames.some((f) => f.ev === 'exit')).toBe(false);
  });

  it('the look that found the new claude ready is the last one: the held input goes in once', async () => {
    const sid = await asleepClaude();
    await c.ask({ cmd: 'write', sid, data: 'hi\r' });
    const second = w.ptys[1]!;
    await w.tick(10);
    await emit('claude is back\r\n');
    // Five seconds at once: twenty looks are due together.
    await w.tick(5000);
    await w.settle(20);
    await w.tick(2000);
    await w.settle(20);
    expect(w.logs.filter((l) => l.includes('claude готов к вводу')).length).toBe(1);
    expect(second.writes).toEqual(['hi', '\r']);
  });
});

describe('the menu of Codex before a conversation', () => {
  it('makes the tab waiting; Enter on it is not the start of a turn; the state goes when the menu leaves the screen', async () => {
    const sid = await open({ file: 'codex.exe', args: [], meta: { kind: 'codex' } });
    await emit('Choose\r\n› 1. Yes\r\n  2. No\r\n\r\nPress enter to continue\r\n');
    for (let i = 0; i < 5; i++) {
      await w.tick(300);
      await w.settle();
      await w.screensSettled();
    }
    await w.until('the menu is seen', () => states().length === 1);
    expect(states()).toEqual([['waiting', 'menu']]);
    await c.ask({ cmd: 'write', sid, data: '\r' });
    await w.settle();
    expect(w.ptys[0]!.writes).toEqual(['\r']);
    expect(states()).toEqual([['waiting', 'menu']]);
    await emit('\x1b[2J\x1b[Hready\r\n');
    for (let i = 0; i < 5; i++) {
      await w.tick(300);
      await w.settle();
      await w.screensSettled();
    }
    await w.until('the menu has left', () => states().length === 2);
    expect(states()).toEqual([
      ['waiting', 'menu'],
      ['', 'menu'],
    ]);
  });
});

describe('the turn line of Codex after the kind of the tab was changed', () => {
  it('a look that was due is forgotten with the kind: back as Codex, the line is looked at again', async () => {
    const TURN = '\x1b[5;1HWorking \x1b[2m(3s • \x1b[0m\x1b[1mesc\x1b[0m\x1b[2m to interrupt)\x1b[0m';
    const sid = await open({ file: 'codex.exe', args: [], meta: { kind: 'codex', codexSessionId: CONVERSATION } });
    // The output asks for a look in 300 ms; the kind is changed before it comes.
    await emit(TURN);
    await c.ask({ cmd: 'update', sid, meta: { kind: 'claude' } });
    await c.ask({ cmd: 'update', sid, meta: { kind: 'codex' } });
    for (let i = 0; i < 8; i++) {
      await emit(TURN);
      await w.tick(300);
      await w.settle();
      await w.screensSettled();
    }
    await w.until('working by the turn line', () => states().some(([state]) => state === 'working'));
    expect(states().at(-1)).toEqual(['working', 'screen']);
  });
});

describe('the end of a tab', () => {
  it('nothing of the tab fires after it: no frame, no log line, no write in two minutes', async () => {
    await open({ file: 'codex.exe', args: [], meta: { kind: 'codex', codexSessionId: CONVERSATION } });
    await emit('• Working (3s • esc to interrupt)\r\n');
    await w.tick(300);
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.some((f) => f.ev === 'exit'));
    await w.settle();
    // The list of tabs is saved at 1.0 s of the test clock. Let that happen at its own time: the save reads the
    // clock when its fiber runs, and on a busy machine that may be after a large step (it then says 10.3 s).
    await w.tick(700);
    await w.settle();
    const [frames, logs, writes] = [c.frames.length, w.logs.length, w.ptys[0]!.writes.length];
    for (let i = 0; i < 12; i++) {
      await w.tick(10000);
      await w.settle();
    }
    expect([c.frames.length, w.logs.length, w.ptys[0]!.writes.length]).toEqual([frames, logs, writes]);
  });
});

describe('the normal screen of an agent', () => {
  it('scrolls as usual: nothing is resized', async () => {
    await open({ file: 'claude.exe', args: [], meta: { kind: 'claude' } });
    await emit('\x1b[24;1Hlast row\n\n\n');
    for (let i = 0; i < 20; i++) {
      await w.tick(100);
      await w.settle();
    }
    expect(w.ptys[0]!.resizes).toEqual([]);
  });
});
