// Golden scenario (plan 03 S8, before the Schema of the hook edge): what the daemon does with hook bodies that are
// wrong — a missing field, a field of another type or null, fields nobody knows, a body that is not an object, a body
// that is not JSON. The legacy daemon is soft here (`String(x || '')`, `typeof x === 'string'`); what it tells the
// windows, what it keeps of the tab and what it writes to the journal is recorded from it into
// transcripts/crooked-hooks.json (GOLDEN_RECORD=1), and every daemon must do the same.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  connect,
  daemonLog,
  IMPL,
  ROOT,
  screen,
  shellTab,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';

const FILE = path.join(ROOT, 'test', 'golden', 'transcripts', 'crooked-hooks.json');
const RECORD = process.env.GOLDEN_RECORD === '1';
const A = '11111111-2222-4333-8444-555555555555';
const B = '99999999-2222-4333-8444-555555555555';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// [name, where from, the body (an object, or a raw text when `raw`), with the key of the tab?]
type Case = { name: string; source: 'claude' | 'codex'; body: unknown; raw?: boolean; key?: boolean };
const cl = (name: string, body: unknown, more: Partial<Case> = {}): Case => ({ name, source: 'claude', body, ...more });
const cx = (name: string, body: unknown, more: Partial<Case> = {}): Case => ({ name, source: 'codex', body, ...more });

const CASES: Case[] = [
  // A good event first: the tab knows its conversation.
  cl('good: the prompt', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'hello' }),

  // The body is not an object.
  cl('body: null', null),
  cl('body: null, no key', null, { key: false }),
  cl('body: a number', 42),
  cl('body: a number, no key', 42, { key: false }),
  cl('body: a string', 'Stop'),
  cl('body: true', true),
  cl('body: an array', [{ hook_event_name: 'Stop' }]),
  cl('body: an empty array, no key', [], { key: false }),
  cl('body: not JSON', '{"hook_event_name":', { raw: true }),
  cl('body: empty', '', { raw: true }),
  cl('body: an empty object', {}),
  cl('body: an empty object, no key', {}, { key: false }),

  // hook_event_name.
  cl('event: missing', { session_id: A }),
  cl('event: null', { hook_event_name: null, session_id: A }),
  cl('event: a number', { hook_event_name: 7, session_id: A }),
  cl('event: an object', { hook_event_name: { a: 1 }, session_id: A }),
  cl('event: an array', { hook_event_name: ['Stop'], session_id: A }),
  cl('event: unknown', { hook_event_name: 'Whatever', session_id: A, prompt: [], tool_input: 1, message: {} }),

  // session_id.
  cl('session: missing', { hook_event_name: 'UserPromptSubmit', prompt: 'p1' }),
  cl('session: null', { hook_event_name: 'UserPromptSubmit', session_id: null, prompt: 'p2' }),
  cl('session: a number', { hook_event_name: 'UserPromptSubmit', session_id: 123, prompt: 'p3' }),
  cl('session: an array', { hook_event_name: 'UserPromptSubmit', session_id: [A], prompt: 'p4' }),
  cl('session: an object', { hook_event_name: 'Stop', session_id: { id: A }, last_assistant_message: 'r0' }),
  cl('session: missing, no key', { hook_event_name: 'UserPromptSubmit', prompt: 'p5' }, { key: false }),
  cl('session: known, no key', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'p6' }, { key: false }),

  // transcript_path.
  cl('transcript: missing, Stop without a reply', { hook_event_name: 'Stop', session_id: A }),
  cl('transcript: null', { hook_event_name: 'Stop', session_id: A, transcript_path: null }),
  cl('transcript: a number', { hook_event_name: 'Stop', session_id: A, transcript_path: 5 }),
  cl('transcript: an object', { hook_event_name: 'Stop', session_id: A, transcript_path: {} }),
  cl('transcript: an array', { hook_event_name: 'UserPromptSubmit', session_id: A, transcript_path: ['x'] }),
  cl('transcript: a file that is not there', {
    hook_event_name: 'Stop',
    session_id: A,
    transcript_path: 'Z:\\no-such-folder\\t.jsonl',
  }),

  // last_assistant_message.
  cl('reply: a text', { hook_event_name: 'Stop', session_id: A, last_assistant_message: 'done' }),
  cl('reply: null', { hook_event_name: 'Stop', session_id: A, last_assistant_message: null }),
  cl('reply: a number', { hook_event_name: 'Stop', session_id: A, last_assistant_message: 5 }),
  cl('reply: zero', { hook_event_name: 'Stop', session_id: A, last_assistant_message: 0 }),
  cl('reply: an object', { hook_event_name: 'Stop', session_id: A, last_assistant_message: { text: 'done' } }),
  cl('reply: an array', { hook_event_name: 'Stop', session_id: A, last_assistant_message: ['done'] }),
  cl('reply: an empty text', { hook_event_name: 'Stop', session_id: A, last_assistant_message: '' }),

  // The other fields the daemon reads.
  cl('prompt: missing', { hook_event_name: 'UserPromptSubmit', session_id: A }),
  cl('prompt: null', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: null }),
  cl('prompt: a number', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 5 }),
  cl('prompt: an object', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: { text: 'hi' } }),
  cl('permission: no tool', { hook_event_name: 'PermissionRequest', session_id: A }),
  cl('permission: the input is a text', {
    hook_event_name: 'PermissionRequest',
    session_id: A,
    tool_name: 'Bash',
    tool_input: 'ls',
  }),
  cl('permission: the input is null, the tool is a number', {
    hook_event_name: 'PermissionRequest',
    session_id: A,
    tool_name: 9,
    tool_input: null,
  }),
  cl('permission: the command is a number', {
    hook_event_name: 'PermissionRequest',
    session_id: A,
    tool_name: 'Bash',
    tool_input: { command: 5 },
  }),
  cl('permission: the input is an array', {
    hook_event_name: 'PermissionRequest',
    session_id: A,
    tool_name: ['Bash'],
    tool_input: ['ls'],
  }),
  cl('permission: questions that are not questions', {
    hook_event_name: 'PermissionRequest',
    session_id: A,
    tool_name: 'AskUserQuestion',
    tool_input: { questions: [{ question: 5 }], command: { a: 1 } },
  }),
  cl('notification: no kind', { hook_event_name: 'Notification', session_id: A }),
  cl('notification: the kind is a number', { hook_event_name: 'Notification', session_id: A, notification_type: 5 }),
  cl('notification: the kind is an array', {
    hook_event_name: 'Notification',
    session_id: A,
    notification_type: ['permission_prompt'],
  }),
  cl('agent_id: an object, another conversation', {
    hook_event_name: 'UserPromptSubmit',
    session_id: B,
    agent_id: { a: 1 },
  }),
  cl('agent_id: zero, another conversation', { hook_event_name: 'Stop', session_id: B, agent_id: 0 }),
  cl('fields nobody knows', {
    hook_event_name: 'UserPromptSubmit',
    session_id: A,
    prompt: 'p7',
    extra: { deep: [1, 2] },
    cwd: 5,
    hook: null,
    sid: 'x',
  }),

  // The status line of Claude.
  cl('status line: startedAt is a text of digits', {
    hook_event_name: 'StatusLine',
    session_id: A,
    startedAt: '1700000000000',
  }),
  cl('status line: startedAt is an object', { hook_event_name: 'StatusLine', session_id: A, startedAt: {} }),
  cl('status line: no startedAt', { hook_event_name: 'StatusLine', session_id: A }),
  cl('status line: the conversation is a number', { hook_event_name: 'StatusLine', session_id: 5, startedAt: 1 }),
  cl('status line: no conversation', { hook_event_name: 'StatusLine' }),

  // Codex.
  cx('codex: start, the source is a number', { hook_event_name: 'SessionStart', session_id: A, source: 5 }),
  cx('codex: start, the source is an object', { hook_event_name: 'SessionStart', session_id: B, source: { a: 1 } }),
  cx('codex: start, the conversation is a number', {
    hook_event_name: 'SessionStart',
    session_id: 5,
    source: 'startup',
  }),
  cx('codex: start, nothing else', { hook_event_name: 'SessionStart' }),
  cx('codex: the prompt is a number', { hook_event_name: 'UserPromptSubmit', session_id: B, prompt: 5 }),
  cx('codex: the reply is an object', { hook_event_name: 'Stop', session_id: B, last_assistant_message: { a: 1 } }),
  cx('codex: body null', null),
  cx('codex: body a number', 7),
  cx('codex: an event from Claude on the tab of Codex', { hook_event_name: 'Stop', session_id: B }, {}),

  // The daemon goes on.
  cl('good again: the prompt', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'bye' }),
  cl('good again: the reply', { hook_event_name: 'Stop', session_id: A, last_assistant_message: 'ok' }),
];

// divergence: D-008 — a body `null`: legacy crashes into the journal, the new core refuses it with a line of its own.
// Nothing else of the case differs.
const D008: Record<string, string[]> = {
  'body: null': ['приёмник: claude — тело хука не объект (null), отброшено'],
  'body: null, no key': ['приёмник: claude — тело хука не объект (null), отброшено'],
  'codex: body null': ['приёмник: codex — тело хука не объект (null), отброшено'],
};

describe(`wrong hook bodies (${IMPL})`, { timeout: 120000 }, () => {
  let c: Client;
  let sid = '';
  let sid2 = '';
  let port = 0;
  let token = '';
  const events: any[] = [];

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    for (const ev of ['hook', 'state', 'updated']) c.on(ev, (m: any) => events.push({ ev, ...m }));
    sid = (await c.request('create', shellTab({ title: 'claude', meta: { kind: 'claude' } }))).session.sid;
    sid2 = (await c.request('create', shellTab({ title: 'codex', meta: { kind: 'codex' } }))).session.sid;
    // `set` prints the variables one by one, the token before the port: wait for the line after them (`^` keeps the typed
    // command from matching it). The port read too early was 80 (ECONNREFUSED 127.0.0.1:80).
    await c.request('write', { sid, data: 'set KERMACH_&echo env-^end\r' });
    let text = '';
    const printed = await waitFor(async () => {
      text = await screen(c, sid);
      return /env-end/.test(text);
    });
    port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(text)?.[1]);
    token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(text)?.[1] ?? '';
    if (!printed || !port || !token) {
      // The names only: the screen holds the token, and a long value wraps to a second line.
      const names = text.match(/KERMACH_\w+(?==)/g)?.join(', ') || 'none';
      throw new Error(
        `the tab did not print its hook variables: env-end ${printed ? 'came' : 'did not come'}, names: ${names}`,
      );
    }
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  const post = (k: Case): Promise<number> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string> = { 'content-type': 'application/json', 'x-kermach-token': token };
      if (k.key !== false) headers['x-kermach-tab'] = k.source === 'codex' ? sid2 : sid;
      const req = http.request(
        { host: '127.0.0.1', port, path: `/hook/${k.source}`, method: 'POST', headers },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode ?? 0));
        },
      );
      req.on('error', reject);
      req.end(k.raw ? String(k.body) : JSON.stringify(k.body));
    });

  /** What does not depend on the run: ids of terminals, times, folders, numbers of processes. */
  const plain = (v: unknown): unknown => {
    if (typeof v === 'string') return v.split(sid).join('<sid>').split(sid2).join('<sid2>');
    if (Array.isArray(v)) return v.map(plain);
    if (v && typeof v === 'object') {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v))
        o[k] = ['at', 'stateAt', 'createdAt', 'cwd', 'file', 'pid'].includes(k) && x ? `<${k}>` : plain(x);
      return o;
    }
    return v;
  };
  /** What a hook can change in what the windows are told about a tab. */
  const told = (i: any): unknown =>
    plain({
      state: i.state,
      stateAt: i.stateAt,
      meta: i.meta,
      hook: i.hook,
      prompt: i.prompt,
      reply: i.reply,
      unseen: i.unseen,
    });
  /** The lines of the receiver and of unhandled errors in the journal: the first line of each, without time and pid. */
  const journal = (): string[] =>
    daemonLog()
      .split('\n')
      .map((l) => /^\S+ \[\d+\] (.*)$/.exec(l)?.[1] ?? '')
      .filter((l) => /^(приёмник|необработанная ошибка)/.test(l))
      .map((l) => plain(l) as string);
  /** Wait until nothing new came for a while: neither an event nor a line of the journal. */
  const quiet = async (): Promise<void> => {
    let [e, j, still] = [events.length, journal().length, 0];
    for (let i = 0; i < 100 && still < 4; i++) {
      await sleep(50);
      const [e2, j2] = [events.length, journal().length];
      still = e2 === e && j2 === j ? still + 1 : 0;
      [e, j] = [e2, j2];
    }
  };

  it('every wrong body: the recorded events, the recorded tab, the recorded lines of the journal', async () => {
    const got: Record<string, unknown> = {};
    for (const k of CASES) {
      await quiet();
      const [e, j] = [events.length, journal().length];
      const status = await post(k);
      await quiet();
      const list = (await c.request('list', {})).sessions;
      got[k.name] = {
        status,
        events: events.slice(e).map(plain),
        journal: journal().slice(j),
        tab: told(list.find((s: any) => s.sid === (k.source === 'codex' ? sid2 : sid))),
      };
    }
    // The daemon is alive and both terminals are still there.
    expect((await c.request('list', {})).sessions.map((s: any) => s.sid).sort()).toEqual([sid, sid2].sort());
    if (RECORD) {
      fs.writeFileSync(FILE, JSON.stringify(got, null, 2) + '\n');
      return;
    }
    const want = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    for (const k of CASES) {
      const w = want[k.name];
      const own = IMPL === 'next' ? D008[k.name] : undefined;
      if (own) expect(w.journal[0], `${k.name}: the record is the crash of legacy`).toMatch(/^необработанная ошибка/);
      expect(got[k.name], k.name).toEqual(own ? { ...w, journal: own } : w);
    }
    expect(Object.keys(got)).toEqual(Object.keys(want));
  });
});
