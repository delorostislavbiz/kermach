// Golden scenarios (plan 6.3): the hook receiver — refusals, tab state by hook events, prompt and reply, unseen, UTF-8 in chunks.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import http from 'node:http';
import { connect, IMPL, screen, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';

describe(`hook receiver (${IMPL})`, { timeout: 60000 }, () => {
  let c: Client;
  let sid = '';
  let port = 0;
  let token = '';
  const hooks: any[] = [];

  /** POST to the receiver. `chunks` sends the body in pieces (a multi-byte character may be split). */
  const post = (
    o: { path?: string; method?: string; token?: string | null; tab?: string; chunks?: Buffer[] },
    body: unknown = {},
  ): Promise<number> =>
    new Promise((resolve, reject) => {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (o.token !== null) headers['x-kermach-token'] = o.token ?? token;
      if (o.tab !== '') headers['x-kermach-tab'] = o.tab ?? sid;
      const req = http.request(
        { host: '127.0.0.1', port, path: o.path ?? '/hook/claude', method: o.method ?? 'POST', headers },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode ?? 0));
        },
      );
      req.on('error', reject);
      if (o.chunks) for (const ch of o.chunks) req.write(ch);
      else if ((o.method ?? 'POST') === 'POST') req.write(JSON.stringify(body));
      req.end();
    });
  const info = async (): Promise<any> => (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  const event = (name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    hook_event_name: name,
    session_id: SESSION_ID,
    ...extra,
  });

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    c.on('hook', (m: any) => hooks.push(m));
    const made = await c.request('create', shellTab({ meta: { kind: 'claude' } }));
    sid = made.session.sid;
    await c.request('write', { sid, data: 'set KERMACH_\r' });
    await waitFor(async () => /KERMACH_HOOK_PORT=\d+/.test(await screen(c, sid)));
    const text = await screen(c, sid);
    port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(text)?.[1]);
    token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(text)?.[1] ?? '';
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it('hello gives the hooks settings file for claude --settings and the hook flags of Codex', async () => {
    const file = String((c as any).hooksSettings);
    expect(file).toMatch(/hooks-settings\.json$/);
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(Object.keys(json.hooks).sort()).toEqual(
      ['Notification', 'PermissionRequest', 'Stop', 'StopFailure', 'UserPromptSubmit'].sort(),
    );
    const hook = json.hooks.Stop[0].hooks[0];
    // The receiver in the file is the one the tab sees; the token is not written to the file, only the variable name.
    expect(hook.url).toBe(`http://127.0.0.1:${port}/hook/claude`);
    expect(hook.headers).toEqual({ 'X-Kermach-Token': '$KERMACH_HOOK_TOKEN', 'X-Kermach-Tab': '$KERMACH_TAB_KEY' });
    expect(fs.readFileSync(file, 'utf8')).not.toContain(token);
    expect(json.hooks.Notification[0].matcher).toBe('elicitation_dialog|permission_prompt');
    expect(json.statusLine.command).toMatch(/claude-statusline\.js/);
    // The helper scripts named in the commands exist on disk.
    const script = /"?([^"\s]*claude-statusline\.js)"?/.exec(json.statusLine.command)?.[1] ?? '';
    expect(fs.existsSync(script)).toBe(true);
    const args: string[] = (c as any).codexHookArgs;
    expect(args.filter((a) => a === '-c').length).toBe(5);
    expect(args.join(' ')).toMatch(/hooks\.SessionStart=.*codex-hook\.js/);
    expect(args.at(-1)).toMatch(/^hooks\.state=\{.*trusted_hash="sha256:[0-9a-f]{64}"/);
    const hookScript = /([A-Za-z]:[^"\s\\]*codex-hook\.js)/.exec(args.join(' '))?.[1] ?? '';
    expect(fs.existsSync(hookScript)).toBe(true);
  });

  it('refuses a request without the token and with a wrong one: 403, nothing changes', async () => {
    expect(port).toBeGreaterThan(0);
    expect(token.length).toBeGreaterThan(8);
    const before = (await info()).state;
    expect(await post({ token: null }, event('UserPromptSubmit', { prompt: 'x' }))).toBe(403);
    expect(await post({ token: 'x'.repeat(token.length) }, event('UserPromptSubmit', { prompt: 'x' }))).toBe(403);
    expect(hooks).toEqual([]);
    expect((await info()).state).toBe(before);
  });

  it('answers 404 to another method and another path', async () => {
    expect(await post({ method: 'GET' })).toBe(404);
    expect(await post({ path: '/other' })).toBe(404);
  });

  it('UserPromptSubmit: state "working", the prompt is kept, the tab learns its conversation id', async () => {
    expect(await post({}, event('UserPromptSubmit', { prompt: 'golden question' }))).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'working')).toBe(true);
    const s = await info();
    expect(s.prompt.text).toBe('golden question');
    expect(s.hook).toMatchObject({ event: 'UserPromptSubmit', source: 'claude', sessionId: SESSION_ID });
    expect(s.meta.claudeSessionId).toBe(SESSION_ID);
    expect(s.unseen).toBe(false);
    expect(hooks.at(-1)).toMatchObject({
      sid,
      hook: { event: 'UserPromptSubmit' },
      prompt: { text: 'golden question' },
    });
  });

  it('Notification permission_prompt: state "waiting"', async () => {
    expect(await post({}, event('Notification', { notification_type: 'permission_prompt', message: 'allow?' }))).toBe(
      200,
    );
    expect(await waitFor(async () => (await info()).state === 'waiting')).toBe(true);
  });

  it('a Notification of another type does not change the state', async () => {
    expect(await post({}, event('Notification', { notification_type: 'idle_prompt' }))).toBe(200);
    expect(await waitFor(() => hooks.at(-1)?.hook?.event === 'Notification' && hooks.length >= 3)).toBe(true);
    expect((await info()).state).toBe('waiting');
  });

  it('Stop: state "done", the reply is kept, the tab is unseen until the window reports "seen"', async () => {
    expect(await post({}, event('Stop', { last_assistant_message: 'golden answer' }))).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'done')).toBe(true);
    const s = await info();
    expect(s.reply.text).toBe('golden answer');
    expect(s.unseen).toBe(true);
    await c.request('seen', { sid });
    expect((await info()).unseen).toBe(false);
  });

  it('Cyrillic in a body split in the middle of a character arrives whole', async () => {
    const body = Buffer.from(JSON.stringify(event('UserPromptSubmit', { prompt: 'Привіт, їжак — ёж' })), 'utf8');
    // Cut inside the first letter of the prompt, a two-byte Cyrillic letter: the first byte goes in one chunk, the second in the next.
    const cut = body.indexOf(Buffer.from('П', 'utf8')) + 1;
    expect(await post({ chunks: [body.subarray(0, cut), body.subarray(cut, cut + 7), body.subarray(cut + 7)] })).toBe(
      200,
    );
    expect(await waitFor(async () => (await info()).prompt?.text === 'Привіт, їжак — ёж')).toBe(true);
  });

  it('a hook for a tab that does not exist is dropped', async () => {
    const n = hooks.length;
    expect(
      await post({ tab: '99999999-9999-4999-8999-999999999999' }, event('Stop', { last_assistant_message: 'lost' })),
    ).toBe(200);
    expect(await post({}, event('StopFailure'))).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'error')).toBe(true);
    expect(hooks.slice(n).map((h) => h.hook.event)).toEqual(['StopFailure']);
    expect((await info()).reply.text).toBe('golden answer');
  });
});
