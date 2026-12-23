// Transcript (plan 6.4): one scripted conversation — handshake, a terminal, input and screen, hook events, changes,
// kill, shutdown — recorded frame by frame and compared by meaning with the baseline recorded from the legacy daemon
// (test/golden/transcripts/session.jsonl). GOLDEN_RECORD=1 on the legacy daemon writes the baseline anew.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import os from 'node:os';
import { connect, DATA, IMPL, screen, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';
import {
  daemonKey,
  meaning,
  normalize,
  readBaseline,
  record,
  writeBaseline,
  type Frame,
  type Recorder,
} from '../transcript.ts';

const MARK = 'transcript-marker';
const SESSION_ID = '11111111-2222-4333-8444-555555555555';

describe(`transcript of one conversation (${IMPL})`, { timeout: 90000 }, () => {
  let helper: Client;
  let rec: Recorder;
  let frames: Frame[] = [];

  beforeAll(async () => {
    const daemon = startDaemon();
    // The helper is not recorded: it waits for the screen and learns the port and the token of the hook receiver.
    helper = await connect();
    const version = (await import('../../../daemon/protocol.js')).default.PROTOCOL_VERSION;
    rec = await record();
    const key = daemonKey();

    await rec.request('hello', { v: version, role: 'window', name: 'transcript', key });
    const made = await rec.request(
      'create',
      shellTab({ title: 'transcript', meta: { kind: 'claude', mark: 't' }, project: 'golden' }),
    );
    const sid = String(made.session.sid);

    await helper.request('write', { sid, data: 'set KERMACH_HOOK\r' });
    // `set` prints the token before the port: both are waited for, and something after the port, so that it is whole.
    let env = '';
    const printed = await waitFor(async () => {
      env = await screen(helper, sid);
      return /KERMACH_HOOK_TOKEN=\S+/.test(env) && /KERMACH_HOOK_PORT=\d+\s+\S/.test(env);
    });
    if (!printed) {
      // The names only: the screen holds the token.
      const names = env.match(/KERMACH_\w+(?==)/g)?.join(', ') || 'none';
      throw new Error(`the tab did not print its hook variables, names: ${names}`);
    }
    const port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(env)?.[1]);
    const token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(env)?.[1] ?? '';
    await helper.request('write', { sid, data: 'cls\r' });
    await waitFor(async () => !/KERMACH_HOOK_TOKEN/.test(await screen(helper, sid)));

    await rec.request('write', { sid, data: `echo ${MARK}\r` });
    await waitFor(async () => ((await screen(helper, sid)).match(new RegExp(MARK, 'g')) || []).length >= 2);
    await rec.request('read', { sid });

    const tab = { port, token, tab: sid };
    const state = async (): Promise<string> =>
      (await helper.request('list', {})).sessions.find((s: any) => s.sid === sid)?.state;
    await rec.hook(tab, { hook_event_name: 'UserPromptSubmit', session_id: SESSION_ID, prompt: 'golden question' });
    await waitFor(async () => (await state()) === 'working');
    await rec.hook(tab, {
      hook_event_name: 'Notification',
      session_id: SESSION_ID,
      notification_type: 'permission_prompt',
      message: 'allow?',
    });
    await waitFor(async () => (await state()) === 'waiting');
    await rec.hook(tab, { hook_event_name: 'Stop', session_id: SESSION_ID, last_assistant_message: 'golden answer' });
    await waitFor(async () => (await state()) === 'done');

    await rec.request('seen', { sid });
    await rec.request('update', { sid, title: 'renamed', meta: { n: 1 } });
    await rec.request('resize', { sid, cols: 120, rows: 40 });
    await rec.request('list', {});
    await rec.request('nonsense', {});
    await rec.request('kill', { sid });
    await waitFor(() => rec.frames.some((f) => f.dir === 'd2c' && f.msg.ev === 'exit'), 15000);
    await rec.request('list', {});
    await rec.request('shutdown', {});
    await Promise.race([daemon.exited, new Promise((r) => setTimeout(r, 20000))]);

    frames = normalize(rec.frames, {
      key,
      token,
      port: String(port),
      conversation: SESSION_ID,
    });
    if (process.env.GOLDEN_RECORD === '1' && IMPL === 'legacy') writeBaseline('session', frames);
  });
  afterAll(async () => {
    for (const c of [helper, rec]) {
      try {
        (c as any).close?.();
        (c as any).end?.();
      } catch {
        // already closed
      }
    }
    await teardown();
  });

  it('the recording holds the three kinds of frames and no secret', () => {
    const text = JSON.stringify(frames);
    for (const dir of ['c2d', 'd2c', 'hook']) expect(frames.some((f) => f.dir === dir)).toBe(true);
    expect(text).toContain('<key>');
    expect(text).not.toContain(DATA);
    expect(text).not.toContain(os.userInfo().username);
    expect(text).not.toMatch(/"sid":"(?!<sid\d+>)/);
  });

  const base = (): ReturnType<typeof meaning> => meaning(readBaseline('session'), MARK);

  it('each request has the reply of the baseline', () => {
    const now = meaning(frames, MARK);
    expect(now.calls.map((c) => c.cmd)).toEqual(base().calls.map((c) => c.cmd));
    for (const [i, call] of now.calls.entries()) expect(call, `${i}: ${call.cmd}`).toEqual(base().calls[i]);
  });

  it('the screen holds the command and its output', () => {
    const read = meaning(frames, MARK).calls.find((c) => c.cmd === 'read');
    expect(read?.reply.text).toEqual([`<prompt>echo ${MARK}`, MARK]);
  });

  it('the events of the terminal come in the order of the baseline, with the same fields', () => {
    const now = meaning(frames, MARK);
    expect(Object.keys(now.events)).toEqual(['<sid1>']);
    expect(now.events['<sid1>'].map((e) => e.ev)).toEqual(base().events['<sid1>'].map((e) => e.ev));
    expect(now.events).toEqual(base().events);
    expect(now.other).toEqual(base().other);
  });

  it('the hook posts get the answers of the baseline', () => {
    expect(meaning(frames, MARK).hooks).toEqual(base().hooks);
  });
});
