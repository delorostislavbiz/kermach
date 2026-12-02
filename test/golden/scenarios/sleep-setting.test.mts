// Golden scenarios (plan 6.3): the sleep threshold set by the window (the `sleep` command, no KERMACH_SLEEP_MIN),
// typed text that keeps a tab awake, and the status line as the "ready" signal after a wake.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import http from 'node:http';
import {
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

const SESSION_ID = '22222222-3333-4444-8555-666666666666';
const SHELL = process.env.ComSpec || 'cmd.exe';

describe(`sleep threshold from the window (${IMPL})`, { timeout: 120000 }, () => {
  let c: Client;
  let sid = '';
  let port = 0;
  let token = '';
  const exits: any[] = [];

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
  const asleep = (): Promise<boolean> =>
    waitFor(async () => (await info())?.asleep === true && (await info())?.pid === 0, 30000, 200);

  beforeAll(async () => {
    // An empty value is "no variable": the threshold is the default 60 min until the window sends its setting.
    startDaemon({ env: { KERMACH_SLEEP_MIN: '' } });
    c = await connect();
    c.on('exit', (m: any) => exits.push(m));
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it('the window sets the threshold: the answer names it, the log has the change', async () => {
    expect(await c.request('sleep', { min: 30 })).toMatchObject({ min: 30, env: false });
    expect(daemonLog()).toContain('порог сна вкладок Claude: 30 мин (было 60 мин)');
    await expect(c.request('sleep', { min: 1441 })).rejects.toThrow(/порог сна/);
    expect(await c.request('sleep', { min: 0 })).toMatchObject({ min: 0, env: false });
    expect(daemonLog()).toContain('порог сна вкладок Claude: не усыплять (было 30 мин)');
    expect(await c.request('sleep', { min: 0.05 })).toMatchObject({ min: 0.05, env: false });
  });

  it('text typed without Enter keeps a "done" tab awake', async () => {
    const made = await c.request(
      'create',
      shellTab({
        meta: { kind: 'claude' },
        wake: { file: SHELL, args: ['/k', 'echo', 'WOKE', '--resume', 'placeholder'], note: 'спит — golden' },
      }),
    );
    sid = made.session.sid;
    await c.request('write', { sid, data: 'set KERMACH_\r' });
    await waitFor(async () => /KERMACH_HOOK_PORT=\d+/.test(await screen(c, sid)));
    const text = await screen(c, sid);
    port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(text)?.[1]);
    token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(text)?.[1] ?? '';
    expect(await hook('Stop', { last_assistant_message: 'done' })).toBe(200);
    expect(await waitFor(async () => (await info()).state === 'done')).toBe(true);
    await c.request('write', { sid, data: 'echo typed' });
    expect(await waitFor(() => daemonLog().includes('но не усыпляю — в поле набран текст без Enter'), 20000, 200)).toBe(
      true,
    );
    const s = await info();
    expect(s.asleep).toBeUndefined();
    expect(s.pid).toBeGreaterThan(0);
  });

  it('after Enter the tab falls asleep by the threshold the window has set', async () => {
    await c.request('write', { sid, data: '\r' });
    expect(await asleep()).toBe(true);
    expect(exits).toEqual([]);
  });

  it('after a wake the status line of Claude is the "ready" signal: the held input goes in without the 3 s of silence', async () => {
    await c.request('write', { sid, data: 'echo after-status\r' });
    expect(await waitFor(async () => (await info()).pid > 0, 15000)).toBe(true);
    expect(await hook('StatusLine', { startedAt: Date.now() })).toBe(200);
    expect(
      await waitFor(() => /claude готов к вводу через \d+ мс \(строка состояния\)/.test(daemonLog()), 10000, 100),
    ).toBe(true);
    expect(await waitFor(async () => /^after-status$/m.test(await screen(c, sid)), 10000, 200)).toBe(true);
    // The status line is not a hook event of the conversation: the state stays.
    await sleep(300);
    expect((await info()).state).toBe('done');
    expect(daemonLog()).not.toMatch(/необработанная ошибка|упал:/);
  });
});
