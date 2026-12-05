// Cache warm of a Claude tab (plan 03 S5; the cases of t1826, t2029, t2031, t2039, t2046) on the TestClock: the whole
// daemon runs on test services, minutes pass in a step. The ported check t-warm-tab covers this with a real window and
// is skipped on GitHub runners; these tests run everywhere.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { WARM_TEXT } from '../../daemon/next/core/state-rules.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const MIN = 60000;
const WARM_MIN = 50;
const LOOK = 30000;
const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const RULE = '─'.repeat(40);
/** The bottom of a Claude screen with the empty input field. */
const FIELD = `\r\n answer\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  ? for shortcuts\r\n`;
/** The same frame with the history search open (Ctrl+R, t2031). */
const SEARCH = `\r\n answer\r\n${RULE}\r\n❯ \r\n${RULE}\r\n  search prompts: \r\n`;
/** A menu: the mark stands at an item, with no rules around (t2039). */
const MENU = `\r\n Select model\r\n ❯ 1. Default\r\n   2. Other\r\n`;
const CLEAR = '\x1b[2J\x1b[H';

let w: World;
let c: TestClient;
// The trace of every test is pinned (plan 03 S7): a step that only moves decisions must not change it.
afterEach(async () => {
  if (w) expect(await w.traced()).toMatchSnapshot();
  await w?.dispose();
});

/** Minutes pass, the daemon looks every LOOK. */
const pass = async (ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= LOOK) {
    await w.tick(Math.min(LOOK, left));
    await w.settle(2);
  }
};
const draw = async (text: string): Promise<void> => {
  w.ptys.at(-1)!.emit(text);
  // The output is a signal: the daemon gives it to the screen a turn later, and the screen may post a signal of its
  // own. Two rounds, so that what follows sees the text on the screen.
  for (let i = 0; i < 2; i++) {
    await w.settle();
    await w.screensSettled();
  }
};
const hook = async (sid: string, name: string): Promise<void> => {
  w.hook('claude', { hook_event_name: name }, sid);
  await w.settle(2);
};
/** A Claude tab with the warm switched on, "done", with the empty input field on the screen. */
const claude = async (o: { meta?: object; config?: object; screen?: string } = {}): Promise<string> => {
  w = await startDaemon({ config: { sleepEnv: 0, ...o.config } });
  c = w.connect();
  await c.hello();
  const made = await c.ask(
    tab({
      file: 'claude.exe',
      args: [],
      meta: { kind: 'claude', claudeSessionId: CONVERSATION, warm: '1', ...o.meta },
    }),
  );
  const sid = made.session.sid;
  await draw(o.screen ?? FIELD);
  await hook(sid, 'Stop');
  return sid;
};
const writes = (): string[] => w.ptys.at(-1)!.writes;
const marks = (): unknown[] => c.frames.filter((f) => f.ev === 'updated').map((f) => f.session.warmLast ?? null);
const lastMark = async (): Promise<any> => (await c.ask({ cmd: 'list' })).sessions[0].warmLast ?? null;
const logged = (part: string): string[] => w.logs.filter((l) => l.includes(part));

describe('cache warm: when it is sent', () => {
  it('"done" with the empty field for WARM_MIN: the line, 0.3 s later Enter apart from it — not a look earlier', async () => {
    await claude();
    await pass(WARM_MIN * MIN - LOOK);
    expect(writes()).toEqual([]);
    await pass(LOOK);
    expect(writes()).toEqual([WARM_TEXT]);
    expect(await lastMark()).toMatchObject({ how: 'sent', why: '', at: WARM_MIN * MIN });
    await w.tick(299);
    await w.settle(2);
    expect(writes()).toEqual([WARM_TEXT]);
    await w.tick(1);
    await w.settle(2);
    expect(writes()).toEqual([WARM_TEXT, '\r']);
    expect(logged('прогрев кеша').length).toBe(1);
  });

  it('the turn of the warm is hidden: its hooks change no state for the windows; the next warm is WARM_MIN after it', async () => {
    const sid = await claude();
    await pass(WARM_MIN * MIN);
    const states = c.frames.filter((f) => f.ev === 'state').length;
    const hooks = c.frames.filter((f) => f.ev === 'hook').length;
    await hook(sid, 'UserPromptSubmit');
    await hook(sid, 'Stop');
    expect(c.frames.filter((f) => f.ev === 'state').length).toBe(states);
    // Neither is the talk of the warm shown as a hook of the conversation.
    expect(c.frames.filter((f) => f.ev === 'hook').length).toBe(hooks);
    expect((await c.ask({ cmd: 'list' })).sessions[0].state).toBe('done');
    await pass(WARM_MIN * MIN - LOOK);
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(1);
    await pass(LOOK);
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(2);
  });

  it('the turn of the warm that does not end in 3 minutes is no longer hidden', async () => {
    await claude();
    await pass(WARM_MIN * MIN);
    await pass(3 * MIN);
    expect(logged('ход прогрева идёт дольше 180 с').length).toBe(1);
  });

  it('input of the person moves the time: the warm comes WARM_MIN after the last key', async () => {
    const sid = await claude();
    await pass(20 * MIN);
    await c.ask({ cmd: 'write', sid, data: '\r' });
    await pass(WARM_MIN * MIN - LOOK);
    expect(writes().filter((x) => x === WARM_TEXT)).toEqual([]);
    await pass(LOOK);
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(1);
  });

  it('the warm is off for the tab: nothing in a day, no mark', async () => {
    await claude({ meta: { warm: '' } });
    await pass(4 * 60 * MIN);
    expect(writes()).toEqual([]);
    expect(await lastMark()).toBe(null);
  });

  it('a Claude tab without a conversation id is not warmed', async () => {
    await claude({ meta: { claudeSessionId: '' } });
    await pass(2 * WARM_MIN * MIN);
    expect(writes()).toEqual([]);
  });
});

describe('cache warm: when it is skipped, and what the mark says', () => {
  it('text typed without Enter: skipped as `draft`, logged once, nothing is written', async () => {
    const sid = await claude();
    await pass(10 * MIN);
    await c.ask({ cmd: 'write', sid, data: 'half a thought' });
    const typed = writes().length;
    await pass(WARM_MIN * MIN + 5 * MIN);
    expect(writes().length).toBe(typed);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'draft' });
    expect(logged('прогрев пропущен — в поле набран текст без Enter').length).toBe(1);
  });

  it('the history search is open: skipped as `search` — Enter would send a found prompt (t2031)', async () => {
    await claude({ screen: SEARCH });
    await pass(WARM_MIN * MIN + LOOK);
    expect(writes()).toEqual([]);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'search' });
  });

  it('a menu is open: skipped as `menu` (t2039)', async () => {
    await claude({ screen: MENU });
    await pass(WARM_MIN * MIN + LOOK);
    expect(writes()).toEqual([]);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'menu' });
  });

  it('no field on the screen: skipped as `none`; the third miss in a row is logged, once', async () => {
    await claude({ screen: '\r\n C:\\work>\r\n' });
    await pass(WARM_MIN * MIN);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'none' });
    expect(logged('поле ввода Claude не найдено').length).toBe(0);
    await pass(LOOK);
    expect(logged('поле ввода Claude не найдено').length).toBe(0);
    await pass(LOOK);
    expect(logged('поле ввода Claude не найдено 3 раза подряд').length).toBe(1);
    await pass(10 * LOOK);
    expect(logged('поле ввода Claude не найдено').length).toBe(1);
    expect(writes()).toEqual([]);
    // The same skip again and again is one mark, not an event per look.
    expect(marks().filter((m: any) => m?.why === 'none').length).toBe(1);
  });

  it('the logged miss names the version of Claude: from the transcript of the tab, not from the header on the screen (t2046)', async () => {
    const transcript = 'C:\\talks\\conversation.jsonl';
    const sid = await claude({ screen: '\r\n Claude Code v1.2.3\r\n C:\\work>\r\n' });
    w.tabFiles.versions.set(transcript, '4.5.6');
    w.hook('claude', { hook_event_name: 'Stop', transcript_path: transcript }, sid);
    await w.settle(2);
    await pass(WARM_MIN * MIN + 2 * LOOK);
    expect(logged('поле ввода Claude не найдено 3 раза подряд')).toEqual([expect.stringContaining('; Claude 4.5.6')]);
  });

  it('the logged miss names the version of Claude from the header on the screen, when the transcript gives none (t2046)', async () => {
    await claude({ screen: '\r\n Claude Code v1.2.3\r\n C:\\work>\r\n' });
    await pass(WARM_MIN * MIN + 2 * LOOK);
    expect(logged('поле ввода Claude не найдено 3 раза подряд')).toEqual([expect.stringContaining('; Claude 1.2.3')]);
  });

  it('two headers on the screen (claude was started again): the version is the one of the last header', async () => {
    await claude({ screen: '\r\n Claude Code v0.9.9\r\n C:\\work>\r\n Claude Code v1.2.3\r\n C:\\work>\r\n' });
    await pass(WARM_MIN * MIN + 2 * LOOK);
    expect(logged('поле ввода Claude не найдено 3 раза подряд')).toEqual([expect.stringContaining('; Claude 1.2.3')]);
  });

  it('the field comes back: the skipped warm is sent on the next look', async () => {
    await claude({ screen: MENU });
    await pass(WARM_MIN * MIN + LOOK);
    expect(writes()).toEqual([]);
    await draw(CLEAR + FIELD);
    await pass(LOOK);
    expect(writes()).toEqual([WARM_TEXT]);
    expect(await lastMark()).toMatchObject({ how: 'sent' });
  });

  it('Claude answers when the time comes: only the mark `answer`; a question — `ask` (t2046)', async () => {
    const sid = await claude();
    await pass(WARM_MIN * MIN - 5 * MIN);
    await hook(sid, 'UserPromptSubmit');
    expect((await c.ask({ cmd: 'list' })).sessions[0].state).toBe('working');
    await pass(WARM_MIN * MIN + LOOK);
    expect(writes()).toEqual([]);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'answer' });
  });

  it('the limit: WARM_MAX after the last real turn nothing is sent any more, said once', async () => {
    const sid = await claude({ config: { warmMaxMs: 2 * WARM_MIN * MIN + 10 * MIN } });
    await pass(WARM_MIN * MIN);
    await hook(sid, 'Stop');
    await pass(WARM_MIN * MIN);
    await hook(sid, 'Stop');
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(2);
    await pass(WARM_MIN * MIN + 20 * MIN);
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(2);
    expect(await lastMark()).toMatchObject({ how: 'skip', why: 'over' });
    expect(logged('прогрев — вышел предел').length).toBe(1);
  });
});

describe('cache warm: claude started by hand in a shell tab (t2029)', () => {
  const BUSY = '\x1b]0;◐ Claude Code\x07';
  const DONE = '\x1b]0;✳ Claude Code\x07';
  /** A shell tab; the window told the daemon that claude runs in it; the state comes from the title. */
  const byHand = async (): Promise<string> => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const sid = (await c.ask(tab({ meta: { kind: 'shell', warm: '1' } }))).session.sid;
    expect((await c.ask({ cmd: 'runs', sid, runs: 'claude' })).runs).toBe('claude');
    await draw(BUSY);
    await w.until('working by the title', () => c.frames.some((f) => f.ev === 'state' && f.state === 'working'));
    await draw(DONE + FIELD);
    // The title comes as a signal of its own, after the screen has parsed the text.
    await w.until('done by the title', () => c.frames.some((f) => f.ev === 'state' && f.state === 'done'));
    expect((await c.ask({ cmd: 'list' })).sessions[0].state).toBe('done');
    return sid;
  };

  it('is warmed without hooks and without a conversation id; the turn of the warm ends by the title and is hidden', async () => {
    await byHand();
    await pass(WARM_MIN * MIN - LOOK);
    expect(writes()).toEqual([]);
    await pass(LOOK);
    expect(writes()).toEqual([WARM_TEXT]);
    expect(logged('claude запущен руками в терминале').length).toBe(1);
    const states = c.frames.filter((f) => f.ev === 'state').length;
    await draw(BUSY);
    await w.settle(10);
    await draw(DONE);
    // The title comes as a signal of its own, after the screen has parsed the text.
    await w.until('the end of the warm turn', () => logged('прогрев кеша — ход закончен (заголовок)').length === 1);
    expect(c.frames.filter((f) => f.ev === 'state').length).toBe(states);
    expect(logged('прогрев кеша — ход закончен (заголовок)').length).toBe(1);
    // The turn is over: the next warm comes WARM_MIN after this one, not never.
    await pass(WARM_MIN * MIN);
    expect(writes().filter((x) => x === WARM_TEXT).length).toBe(2);
  });

  it('claude was closed: the shell is not warmed', async () => {
    const sid = await byHand();
    await c.ask({ cmd: 'runs', sid, runs: '' });
    await pass(2 * WARM_MIN * MIN);
    expect(writes()).toEqual([]);
  });
});
