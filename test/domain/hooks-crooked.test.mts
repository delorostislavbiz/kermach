// Crooked hook bodies (plan 03 S8, before the runtime Schema of the hook edge). A hook body is whatever a program on
// this machine posts: any JSON value, any fields, any types. What the daemon does with each is pinned here on the code
// as it is, with the trace of every test in a snapshot — the Schema may not move one of them.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
let w: World;
let c: TestClient;
let sid: string;
let traced = true;
afterEach(async () => {
  if (w && traced) expect(await w.traced()).toMatchSnapshot();
  traced = true;
  await w?.dispose();
});

const start = async (kind = 'claude'): Promise<void> => {
  w = await startDaemon({ config: { sleepEnv: 0 } });
  c = w.connect();
  await c.hello();
  sid = (
    await c.ask(
      tab({ file: `${kind}.exe`, args: [], meta: { kind, ...(kind === 'claude' ? { claudeSessionId: A } : {}) } }),
    )
  ).session.sid;
};
const hook = async (source: string, e: unknown, key: string = sid): Promise<void> => {
  w.hook(source, e, key);
  await w.settle();
};
const info = async (): Promise<any> => (await c.ask({ cmd: 'list' })).sessions.find((s: any) => s.sid === sid);
/** What a hook can change in what the windows are told about a tab. */
const told = (i: any): unknown => ({
  state: i.state,
  stateAt: i.stateAt,
  meta: i.meta,
  hook: i.hook,
  prompt: i.prompt,
  reply: i.reply,
  unseen: i.unseen,
});
/** The frames of events after the mark and the lines of the journal after the mark. */
const after = (frames: number, logs: number): { frames: any[]; logs: string[] } => ({
  // The number of the tab is random.
  frames: JSON.parse(
    JSON.stringify(
      c.frames
        .slice(frames)
        .filter((f) => f.ev)
        // Of a whole tab — only what a hook can change (the rest has the date and the folder of this run).
        .map((f) => (f.session ? { ...f, session: told(f.session) } : f)),
    )
      .split(sid)
      .join('<sid>'),
  ),
  // The first line only: a stack names the files of this machine.
  logs: w.logs.slice(logs).map((x) => x.split(String.fromCharCode(10))[0]!.split(sid).join('<sid>')),
});

describe('a hook body that is not an object', () => {
  it.each([
    ['a number', 42],
    ['a string', 'Stop'],
    ['true', true],
    ['an array', [{ hook_event_name: 'Stop' }]],
  ] as [string, unknown][])('%s, with the key of a tab', async (_name, body) => {
    await start();
    const [f, l] = [c.frames.length, w.logs.length];
    await hook('claude', body);
    expect(after(f, l)).toMatchSnapshot('what came out');
    expect((await info()).state).toMatchSnapshot('the state of the tab');
    // The daemon goes on: the next event is taken.
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A });
    expect((await info()).state).toBe('working');
  });

  it.each([
    ['a number', 42],
    ['an array', []],
  ] as [string, unknown][])('%s, without a key', async (_name, body) => {
    await start();
    const [f, l] = [c.frames.length, w.logs.length];
    await hook('claude', body, '');
    expect(after(f, l)).toMatchSnapshot('what came out');
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, '');
    expect((await info()).state).toBe('working');
  });
});

// divergence: D-008
describe('a hook body that is null', () => {
  // Legacy crashed into the journal here (the unhandled-error line "TypeError: Cannot read properties of null…" with a
  // stack); the Schema of the hook edge refuses the body with a line of its own.
  it.each([
    ['with the key of a tab', undefined],
    ['without a key', ''],
  ] as [string, string | undefined][])(
    '%s: one line in the journal, nothing is told to the windows, the tab is as it was, the daemon goes on',
    async (_name, key) => {
      traced = false;
      await start();
      const before = told(await info());
      const [f, l] = [c.frames.length, w.logs.length];
      await hook('claude', null, key);
      expect(w.logs.slice(l)).toEqual(['приёмник: claude — тело хука не объект (null), отброшено']);
      expect(c.frames.slice(f).filter((x) => x.ev)).toEqual([]);
      expect(told(await info())).toEqual(before);
      await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, key);
      expect((await info()).state).toBe('working');
    },
  );
});

describe('a hook body with fields of other types', () => {
  it.each([
    ['no fields at all', {}],
    ['the name of the event is a number', { hook_event_name: 7, session_id: A }],
    ['the name of the event is an object', { hook_event_name: { a: 1 }, session_id: A }],
    ['the name of the event is null', { hook_event_name: null, session_id: A }],
    ['the number of the conversation is a number', { hook_event_name: 'UserPromptSubmit', session_id: 123 }],
    ['the number of the conversation is an array', { hook_event_name: 'UserPromptSubmit', session_id: [A] }],
    ['the prompt is an object', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: { text: 'hi' } }],
    ['the prompt is a number', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 5 }],
    [
      'the path of the transcript is a number',
      { hook_event_name: 'UserPromptSubmit', session_id: A, transcript_path: 5 },
    ],
    ['the reply is a number', { hook_event_name: 'Stop', session_id: A, last_assistant_message: 5 }],
    ['the reply is an object', { hook_event_name: 'Stop', session_id: A, last_assistant_message: { text: 'done' } }],
    [
      'the reply is an empty string, the path of the transcript is an object',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: '', transcript_path: {} },
    ],
    [
      'the input of the tool is a string',
      { hook_event_name: 'PermissionRequest', session_id: A, tool_name: 'Bash', tool_input: 'ls' },
    ],
    [
      'the input of the tool is null, the name of the tool is a number',
      { hook_event_name: 'PermissionRequest', session_id: A, tool_name: 9, tool_input: null },
    ],
    [
      'the command of the tool is a number',
      { hook_event_name: 'PermissionRequest', session_id: A, tool_name: 'Bash', tool_input: { command: 5 } },
    ],
    [
      'the kind of the notification is a number',
      { hook_event_name: 'Notification', session_id: A, notification_type: 5, message: 7 },
    ],
    [
      'the kind of the notification is an array',
      { hook_event_name: 'Notification', session_id: A, notification_type: ['permission_prompt'] },
    ],
    ['agent_id is an object', { hook_event_name: 'UserPromptSubmit', session_id: A, agent_id: { a: 1 } }],
    ['fields nobody knows', { hook_event_name: 'UserPromptSubmit', session_id: A, extra: { deep: [1, 2] }, cwd: 5 }],
    [
      'an event nobody knows, with every field crooked',
      {
        hook_event_name: 'Whatever',
        session_id: A,
        prompt: [],
        tool_input: 1,
        message: {},
        last_assistant_message: [],
      },
    ],
  ] as [string, unknown][])('%s', async (_name, body) => {
    await start();
    const [f, l] = [c.frames.length, w.logs.length];
    await hook('claude', body);
    expect(after(f, l)).toMatchSnapshot('what came out');
    expect(told(await info())).toMatchSnapshot('the tab');
  });

  it.each([
    [
      'the start of a Codex conversation: the source is a number',
      { hook_event_name: 'SessionStart', session_id: A, source: 5 },
    ],
    [
      'the start of a Codex conversation: the number is a number',
      { hook_event_name: 'SessionStart', session_id: 5, source: 'startup' },
    ],
    [
      'the end of a Codex turn: the reply is an object',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: { a: 1 } },
    ],
  ] as [string, unknown][])('Codex — %s', async (_name, body) => {
    await start('codex');
    const [f, l] = [c.frames.length, w.logs.length];
    await hook('codex', body);
    expect(after(f, l)).toMatchSnapshot('what came out');
    expect(told(await info())).toMatchSnapshot('the tab');
  });

  it.each([
    ['startedAt is a string of digits', { hook_event_name: 'StatusLine', session_id: A, startedAt: '1700000000000' }],
    ['startedAt is an object', { hook_event_name: 'StatusLine', session_id: A, startedAt: {} }],
    ['the number of the conversation is a number', { hook_event_name: 'StatusLine', session_id: 5, startedAt: 1 }],
  ] as [string, unknown][])('the status line of Claude — %s', async (_name, body) => {
    await start();
    const [f, l] = [c.frames.length, w.logs.length];
    await hook('claude', body);
    expect(after(f, l)).toMatchSnapshot('what came out');
    expect(told(await info())).toMatchSnapshot('the tab');
  });
});
