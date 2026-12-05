// What the daemon does with a hook event, through the whole daemon (plan 03 S7, before step 5.3). The rules of
// domain/hooks.ts were covered only by the scenarios of real agents and by two events (Stop, UserPromptSubmit) in the
// other domain tests; before they move into a pure function every branch is pinned here: which tab an event belongs to,
// the number of the conversation, the status line, foreign events of nested agents, what is told to the windows and in
// which order. The trace of every test is pinned with a snapshot.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';
import { liveTabFiles } from '../../daemon/next/infra/TabFiles.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const C = 'cccccccc-3333-4333-8333-cccccccccccc';
const NO_TAB = 'dddddddd-4444-4444-8444-dddddddddddd';
let w: World;
let c: TestClient;
afterEach(async () => {
  if (w) expect(await w.traced()).toMatchSnapshot();
  await w?.dispose();
});

const start = async (): Promise<void> => {
  w = await startDaemon({ config: { sleepEnv: 0 } });
  c = w.connect();
  await c.hello();
};
const make = async (o: Record<string, unknown> = {}): Promise<string> => (await c.ask(tab(o))).session.sid;
const claude = (meta: Record<string, unknown> = {}): Promise<string> =>
  make({ file: 'claude.exe', args: [], meta: { kind: 'claude', ...meta } });
const codex = (meta: Record<string, unknown> = {}): Promise<string> =>
  make({ file: 'codex.exe', args: [], meta: { kind: 'codex', ...meta } });
const hook = async (source: string, e: Record<string, unknown>, key: string): Promise<void> => {
  w.hook(source, e, key);
  await w.settle();
};
/** Frames of events that came after the mark, without the answers to commands. */
const since = (from: number): any[] => c.frames.slice(from).filter((f) => f.ev);
const kinds = (from: number): string[] => since(from).map((f) => f.ev);
const info = async (sid: string): Promise<any> =>
  (await c.ask({ cmd: 'list' })).sessions.find((s: any) => s.sid === sid);

describe('which tab a hook event belongs to', () => {
  it('the key of a tab that does not exist: the event is dropped, even when the conversation is known', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, NO_TAB);
    expect(since(from)).toEqual([]);
    expect((await info(sid)).state).toBe('');
    expect(w.logs.some((l) => l.includes('которой нет, — отброшено'))).toBe(true);
  });

  it('no key (the variable was not substituted): the tab is found by the number of the conversation', async () => {
    await start();
    await claude();
    const second = await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, '$KERMACH_TAB_KEY');
    expect(since(from).map((f) => [f.ev, f.sid])).toEqual([
      ['hook', second],
      ['state', second],
    ]);
  });

  it('no key and an unknown conversation: nothing but a log line', async () => {
    await start();
    await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: B }, '');
    expect(since(from)).toEqual([]);
    expect(w.logs.some((l) => l.includes('Stop без вкладки'))).toBe(true);
  });

  it('the key says one tab and the conversation another: the key is believed', async () => {
    await start();
    const first = await claude();
    const second = await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, first);
    expect(w.logs.some((l) => l.includes('верю ключу'))).toBe(true);
    // The conversation moves to the tab of the key; the other tab is not touched.
    expect(since(from).map((f) => [f.ev, f.sid ?? f.session.sid])).toEqual([
      ['updated', first],
      ['hook', first],
      ['state', first],
    ]);
    expect((await info(second)).state).toBe('');
  });
});

describe('the number of the Claude conversation', () => {
  it('a new number is told first, with the tab as it was before the event; then the hook, then the state', async () => {
    await start();
    const sid = await claude();
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'привет' }, sid);
    const [updated, hooked, state] = since(from);
    expect(kinds(from)).toEqual(['updated', 'hook', 'state']);
    // The snapshot of the tab in `updated` is taken in the middle of the event: the number is new, the hook and the
    // state are still the old ones.
    expect(updated.session.meta.claudeSessionId).toBe(A);
    expect(updated.session.hook).toBeNull();
    expect(updated.session.prompt).toBeNull();
    expect(updated.session.state).toBe('');
    expect(hooked.hook).toMatchObject({ event: 'UserPromptSubmit', sessionId: A, source: 'claude' });
    expect(hooked.prompt).toEqual({ text: 'привет', at: hooked.hook.at });
    expect(state).toMatchObject({ state: 'working', by: 'hook' });
    // The new number is saved (the save is held back for a moment, as every save of the tabs).
    await w.tick(5000);
    await w.settle();
    expect(JSON.parse(w.disk.files.get('mem:/sessions.json')!).sessions[0].meta.claudeSessionId).toBe(A);
  });

  it('the same number again tells nothing about the tab', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, sid);
    expect(kinds(from)).toEqual(['hook', 'state']);
  });

  it('another number while the tab works, or with agent_id, is a nested agent: dropped', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, sid);
    let from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: B }, sid);
    expect(since(from)).toEqual([]);
    expect((await info(sid)).state).toBe('working');
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, sid);
    from = c.frames.length;
    await hook('claude', { hook_event_name: 'PermissionRequest', session_id: B, agent_id: 'sub-1' }, sid);
    expect(since(from)).toEqual([]);
    expect((await info(sid)).meta.claudeSessionId).toBe(A);
    expect(w.logs.filter((l) => l.includes('чужой номер разговора'))).toHaveLength(2);
    // Without agent_id and not during a turn another number is a new conversation of the same tab (/clear, resume).
    from = c.frames.length;
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: B }, sid);
    expect(kinds(from)).toEqual(['updated', 'hook', 'state']);
    expect((await info(sid)).meta.claudeSessionId).toBe(B);
  });

  it('a number that is not a UUID is not taken', async () => {
    await start();
    const sid = await claude();
    const from = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: 'not-a-number' }, sid);
    expect(kinds(from)).toEqual(['hook', 'state']);
    expect((await info(sid)).meta.claudeSessionId).toBeUndefined();
  });
});

describe('the status line of Claude', () => {
  const line = (id: string, startedAt: number): Record<string, unknown> => ({
    hook_event_name: 'StatusLine',
    session_id: id,
    startedAt,
  });

  it('gives the first number without touching the state; it is not an event for the windows', async () => {
    await start();
    const sid = await claude();
    const from = c.frames.length;
    await hook('claude', line(A, 0), sid);
    expect(kinds(from)).toEqual(['updated']);
    const t = await info(sid);
    expect(t.meta.claudeSessionId).toBe(A);
    expect(t.hook).toBeNull();
    expect(t.state).toBe('');
    // The same number again: nothing at all.
    const again = c.frames.length;
    await hook('claude', line(A, Date.now() + 60000), sid);
    expect(since(again)).toEqual([]);
  });

  it('a changed number (/clear) makes the tab "done"; a line started before the last change is late and ignored', async () => {
    await start();
    const sid = await claude();
    await hook('claude', line(A, 0), sid);
    const from = c.frames.length;
    // Started long before the number A was taken (the system clock): a line of the former conversation.
    await hook('claude', line(B, 1), sid);
    expect(since(from)).toEqual([]);
    expect((await info(sid)).meta.claudeSessionId).toBe(A);
    await hook('claude', line(B, Date.now() + 60000), sid);
    expect(kinds(from)).toEqual(['updated', 'state']);
    expect(since(from)[1]).toMatchObject({ state: 'done', by: 'clear' });
    expect((await info(sid)).meta.claudeSessionId).toBe(B);
  });

  it('another number while the tab works is the status line of a nested claude: ignored', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, sid);
    const from = c.frames.length;
    await hook('claude', line(B, Date.now() + 60000), sid);
    expect(since(from)).toEqual([]);
    expect((await info(sid)).meta.claudeSessionId).toBe(A);
  });

  it('is ignored from Codex, in a tab that is not Claude, and with a number that is not a UUID', async () => {
    await start();
    const plain = await make();
    const sid = await claude();
    const from = c.frames.length;
    await hook('codex', line(A, Date.now() + 60000), sid);
    await hook('claude', line(A, Date.now() + 60000), plain);
    await hook('claude', line('not-a-number', Date.now() + 60000), sid);
    expect(since(from)).toEqual([]);
  });
});

describe('what a hook event says to the windows', () => {
  it('a permission request: the tool and the command, the state "waiting"; the notification after it keeps them', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    const from = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'PermissionRequest', session_id: A, tool_name: 'Bash', tool_input: { command: 'npm test' } },
      sid,
    );
    const asked = since(from)[0];
    expect(asked.hook).toMatchObject({ event: 'PermissionRequest', tool: 'Bash', what: 'npm test' });
    expect(since(from)[1]).toMatchObject({ ev: 'state', state: 'waiting', by: 'hook' });
    await w.tick(6000);
    const later = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'Notification', session_id: A, notification_type: 'permission_prompt' },
      sid,
    );
    // The same hook is told again, with the time of the request: what is asked is not lost.
    expect(since(later)[0].hook).toEqual(asked.hook);
    expect(since(later)[1]).toMatchObject({ ev: 'state', state: 'waiting', by: 'hook' });
    expect((await info(sid)).hook).toEqual(asked.hook);
  });

  it('a notification that asks for an answer makes the tab "waiting"; any other notification is only told', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    let from = c.frames.length;
    await hook('claude', { hook_event_name: 'Notification', session_id: A, notification_type: 'idle_prompt' }, sid);
    expect(kinds(from)).toEqual(['hook']);
    expect(since(from)[0].hook).toMatchObject({ event: 'Notification' });
    from = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'Notification', session_id: A, notification_type: 'elicitation_dialog' },
      sid,
    );
    expect(kinds(from)).toEqual(['hook', 'state']);
    expect(since(from)[1]).toMatchObject({ state: 'waiting' });
  });

  it('the end of a turn: the reply and the question in it; a failed turn is "error"; an unknown event is only told', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'сделай' }, sid);
    let from = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: 'Готово.\n\nПродолжать?' },
      sid,
    );
    const stop = since(from)[0];
    expect(stop.reply).toMatchObject({ text: 'Готово. Продолжать?', at: stop.hook.at });
    expect(since(from)[1]).toMatchObject({ state: 'done', by: 'hook', unseen: true });
    // The prompt of the turn stays with the tab next to the reply.
    const t = await info(sid);
    expect(t.prompt.text).toBe('сделай');
    expect(t.reply.text).toBe('Готово. Продолжать?');
    from = c.frames.length;
    await hook('claude', { hook_event_name: 'StopFailure', session_id: A }, sid);
    expect(since(from)[1]).toMatchObject({ state: 'error', by: 'hook' });
    from = c.frames.length;
    await hook('claude', { hook_event_name: 'PreCompact', session_id: A }, sid);
    expect(kinds(from)).toEqual(['hook']);
  });

  it('a secret named in a command of the tab is hidden in the later requests and replies of that tab', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    const secret = 'zq81-not-a-real-token-77';
    await hook(
      'claude',
      { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: `запусти deploy --token ${secret}` },
      sid,
    );
    let from = c.frames.length;
    await hook(
      'claude',
      {
        hook_event_name: 'PermissionRequest',
        session_id: A,
        tool_name: 'Bash',
        tool_input: { command: `echo ${secret}` },
      },
      sid,
    );
    expect(String(since(from)[0].hook.what)).not.toContain(secret);
    from = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: `ключ ${secret} принят` },
      sid,
    );
    expect(String(since(from)[0].reply.text)).not.toContain(secret);
    expect(JSON.stringify(c.frames)).not.toContain(secret);
  });
});

describe('hook events of Codex', () => {
  it('SessionStart gives only the number of the conversation; the end of a turn is told like for Claude', async () => {
    await start();
    const sid = await codex();
    let from = c.frames.length;
    await hook('codex', { hook_event_name: 'SessionStart', session_id: A, source: 'startup' }, sid);
    expect(kinds(from)).toEqual(['updated']);
    expect(since(from)[0].session.meta.codexSessionId).toBe(A);
    expect(since(from)[0].session.hook).toBeNull();
    // The same number again: nothing.
    from = c.frames.length;
    await hook('codex', { hook_event_name: 'SessionStart', session_id: A, source: 'resume' }, sid);
    expect(since(from)).toEqual([]);
    from = c.frames.length;
    await hook('codex', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'go' }, sid);
    expect(kinds(from)).toEqual(['hook', 'state']);
    // Another number during the turn is a nested codex with the key of the tab.
    from = c.frames.length;
    await hook('codex', { hook_event_name: 'Stop', session_id: B }, sid);
    expect(since(from)).toEqual([]);
    expect(w.logs.some((l) => l.includes('codex Stop — чужой номер разговора'))).toBe(true);
    await hook('codex', { hook_event_name: 'Stop', session_id: A }, sid);
    expect(since(from).map((f) => f.ev)).toEqual(['hook', 'state']);
    expect((await info(sid)).state).toBe('done');
  });

  it('a Codex event in a tab that is not Codex is ignored; a Claude event never changes the number of a Codex tab', async () => {
    await start();
    const cl = await claude({ claudeSessionId: A });
    const cx = await codex({ codexSessionId: B });
    const from = c.frames.length;
    await hook('codex', { hook_event_name: 'Stop', session_id: C }, cl);
    expect(since(from)).toEqual([]);
    await hook('claude', { hook_event_name: 'Stop', session_id: C }, cx);
    expect(kinds(from)).toEqual(['hook', 'state']);
    const t = await info(cx);
    expect(t.meta.codexSessionId).toBe(B);
    expect(t.meta.claudeSessionId).toBeUndefined();
  });
});

describe('the kind of a tab is changed while a state stands', () => {
  it('the state of the former agent goes to "none": the state is told first, then the tab', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, sid);
    const from = c.frames.length;
    await c.ask({ cmd: 'update', sid, meta: { kind: 'codex' } });
    expect(since(from).map((f) => f.ev)).toEqual(['state', 'updated']);
    expect(since(from)[0]).toMatchObject({ sid, state: '', by: 'kind' });
    expect(since(from)[1].session).toMatchObject({ state: '', meta: { kind: 'codex' } });
    expect(w.logs.some((l) => l.includes('вид claude → codex, состояние done → нет (kind)'))).toBe(true);
  });

  it('a change that keeps the kind keeps the state', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, sid);
    const from = c.frames.length;
    await c.ask({ cmd: 'update', sid, meta: { note: 'x' } });
    expect(since(from).map((f) => f.ev)).toEqual(['updated']);
    expect(since(from)[0].session.state).toBe('done');
  });
});

describe('the pause after the end of a turn', () => {
  const title = async (text: string): Promise<void> => {
    w.ptys.at(-1)!.emit(`\x1b]0;${text}\x07`);
    for (let i = 0; i < 2; i++) {
      await w.settle();
      await w.screensSettled();
    }
  };

  it('a late frame of the spinner right after Stop does not bring "working" back; after the pause the title counts again', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, sid);
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, sid);
    const from = c.frames.length;
    await title('◐ late frame');
    expect(since(from).filter((f) => f.ev === 'state')).toEqual([]);
    expect((await info(sid)).state).toBe('done');
    await w.tick(1500);
    await title('◑ a new turn');
    expect(since(from).filter((f) => f.ev === 'state')).toMatchObject([{ state: 'working', by: 'title' }]);
  });

  it('the start of a turn by the hook ends the pause at once', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    await hook('claude', { hook_event_name: 'Stop', session_id: A }, sid);
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, sid);
    await hook(
      'claude',
      { hook_event_name: 'Notification', session_id: A, notification_type: 'permission_prompt' },
      sid,
    );
    await w.tick(1500);
    const from = c.frames.length;
    await title('◐ goes on');
    expect(since(from).filter((f) => f.ev === 'state')).toMatchObject([{ state: 'working', by: 'title' }]);
  });
});

describe('the reply of a turn without the text in the event', () => {
  it('the transcript is read only for a Stop that carries no text', async () => {
    await start();
    const sid = await claude({ claudeSessionId: A });
    const file = 'C:\\talks\\talk.jsonl';
    w.tabFiles.tails.set(
      file,
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'из журнала' }] } }),
    );
    await hook(
      'claude',
      { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'вопрос', transcript_path: file },
      sid,
    );
    const from = c.frames.length;
    await hook(
      'claude',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: 'из события', transcript_path: file },
      sid,
    );
    expect(w.tabFiles.tailLooks).toEqual([]);
    expect(since(from)[0].reply).toMatchObject({ text: 'из события' });
    await hook(
      'claude',
      { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'ещё', transcript_path: file },
      sid,
    );
    const then = c.frames.length;
    await hook('claude', { hook_event_name: 'Stop', session_id: A, transcript_path: file }, sid);
    expect(w.tabFiles.tailLooks).toEqual([file]);
    expect(since(then)[0].reply).toMatchObject({ text: 'из журнала' });
  });

  it('is read from the tail of the transcript the event names', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-hooks-'));
    const file = path.join(dir, 'talk.jsonl');
    fs.writeFileSync(
      file,
      [
        { type: 'user', message: { content: 'вопрос' } },
        { type: 'assistant', message: { content: [{ type: 'text', text: 'ответ из журнала' }] } },
      ]
        .map((r) => JSON.stringify(r))
        .join('\n'),
    );
    try {
      await start();
      const sid = await claude({ claudeSessionId: A });
      const from = c.frames.length;
      // The daemon reads the transcript through the service of the files of a tab: the test gives it the real one
      // for this file.
      w.tabFiles.tails.set(file, liveTabFiles().transcriptTail(file));
      await hook('claude', { hook_event_name: 'Stop', session_id: A, transcript_path: file }, sid);
      expect(since(from)[0].reply).toMatchObject({ text: 'ответ из журнала' });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
