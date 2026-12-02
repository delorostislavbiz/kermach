// Golden scenarios (plan 6.3): sleep and wake of a Claude tab. The "claude" here is a shell with the kind of a Claude
// tab: the daemon knows the agent by the tab kind, the hooks and the wake recipe, not by the program.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import http from 'node:http';
import {
  alive,
  connect,
  daemonLog,
  IMPL,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const SHELL = process.env.ComSpec || 'cmd.exe';
// 0.05 min = 3 s of "done"; the daemon looks every 5 s at least, so a tab falls asleep within about 10 s.
const SLEEP_MIN = '0.05';

describe(`sleep and wake (${IMPL})`, { timeout: 120000 }, () => {
  let c: Client;
  let sid = '';
  let port = 0;
  let token = '';
  let firstPid = 0;
  const exits: any[] = [];
  const updated: any[] = [];
  const states: any[] = [];

  const hook = (name: string, extra: Record<string, unknown> = {}): Promise<number> =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: '/hook/claude',
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-kermach-token': token, 'x-kermach-tab': sid },
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode ?? 0));
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ hook_event_name: name, session_id: SESSION_ID, ...extra }));
    });
  const info = async (): Promise<any> => (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  // "asleep" is set while the tree is being killed too; the tab sleeps when the process number is gone.
  const asleep = (): Promise<boolean> =>
    waitFor(async () => (await info())?.asleep === true && (await info())?.pid === 0, 30000, 200);

  beforeAll(async () => {
    startDaemon({ env: { KERMACH_SLEEP_MIN: SLEEP_MIN } });
    c = await connect();
    c.on('exit', (m: any) => exits.push(m));
    c.on('updated', (m: any) => updated.push(m));
    c.on('state', (m: any) => states.push(m));
    const made = await c.request(
      'create',
      shellTab({
        meta: { kind: 'claude' },
        // The recipe of the window: the same terminal gets this program with the conversation id after --resume.
        wake: { file: SHELL, args: ['/k', 'echo', 'WOKE', '--resume', 'placeholder'], note: 'спит — golden' },
      }),
    );
    sid = made.session.sid;
    firstPid = made.session.pid;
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

  it('the threshold from the environment wins over the setting of the window', async () => {
    expect(await c.request('sleep', { min: 30 })).toMatchObject({ min: Number(SLEEP_MIN), env: true });
    await expect(c.request('sleep', { min: -1 })).rejects.toThrow(/порог сна/);
    await expect(c.request('sleep', { min: 'x' })).rejects.toThrow(/порог сна/);
  });

  it('a tab that is not "done" does not fall asleep', async () => {
    expect(await hook('UserPromptSubmit', { prompt: 'go' })).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'working')).toBe(true);
    await sleep(9000);
    const s = await info();
    expect(s.asleep).toBeUndefined();
    expect(s.pid).toBe(firstPid);
  });

  it('a Claude tab that is "done" longer than the threshold falls asleep: the process tree is gone, the tab and its screen stay', async () => {
    expect(await hook('Stop', { last_assistant_message: 'done' })).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'done')).toBe(true);
    const before = updated.length;
    expect(await asleep()).toBe(true);
    const s = await info();
    expect(s).toMatchObject({ pid: 0, asleep: true, state: 'done' });
    expect(alive(firstPid)).toBe(false);
    expect(updated.slice(before).some((m) => m.session?.sid === sid && m.session.asleep === true)).toBe(true);
    // No exit event: the tab is not closed.
    expect(exits).toEqual([]);
    const text = await screen(c, sid);
    expect(text).toContain('KERMACH_HOOK_PORT=');
    expect(text).toContain('[спит — golden]');
  });

  it('a focus report and a mouse report do not wake the tab', async () => {
    await c.request('write', { sid, data: '\x1b[I' });
    await c.request('write', { sid, data: '\x1b[<35;10;10M' });
    await sleep(1500);
    expect((await info()).asleep).toBe(true);
  });

  it('input wakes the tab: the recipe runs in the same terminal with the conversation id, the held input arrives', async () => {
    await c.request('write', { sid, data: 'echo held-input\r' });
    expect(await waitFor(async () => (await info()).pid > 0, 15000)).toBe(true);
    const s = await info();
    expect(s.asleep).toBeUndefined();
    expect(s.pid).not.toBe(firstPid);
    expect(await waitFor(async () => (await screen(c, sid)).includes(`WOKE --resume ${SESSION_ID}`), 15000)).toBe(true);
    // The input goes in when the program is ready (its output is quiet for 3 s), the text and Enter separately.
    expect(await waitFor(async () => /^held-input$/m.test(await screen(c, sid)), 20000, 200)).toBe(true);
    expect((await info()).state).toBe('done');
    expect(exits).toEqual([]);
  });

  it('kill closes a sleeping tab at once: an exit event with code 0, the terminal leaves the list', async () => {
    expect(await asleep()).toBe(true);
    await c.request('kill', { sid });
    expect(await waitFor(() => exits.some((e) => e.sid === sid))).toBe(true);
    expect(exits.find((e) => e.sid === sid)).toMatchObject({ code: 0, state: 'exited' });
    expect(await waitFor(async () => (await info()) === undefined)).toBe(true);
  });

  it('the sleep did not change the state of the tab and left no errors in the log', async () => {
    // Since "done" by the Stop hook: no other state event for this tab.
    const i = states.findIndex((m) => m.sid === sid && m.state === 'done');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(states.slice(i + 1).filter((m) => m.sid === sid)).toEqual([]);
    expect(daemonLog()).not.toMatch(/необработанная ошибка|упал:/);
    expect(daemonLog()).toMatch(/усыпляю claude/);
    expect(daemonLog()).toMatch(/бужу claude --resume 11111111-2222-4333-8444-555555555555/);
  });
});
