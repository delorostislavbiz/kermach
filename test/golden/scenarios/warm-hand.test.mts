// Golden scenarios (plan 6.3, the cases t2029 and t2046 of cache warm):
// - a claude started by hand in a plain terminal is warmed too: no hooks, the state and the end of the warm turn come
//   from the title only (t2029);
// - the term of the warm has passed while Claude answers or asks: no warm line, a mark with the reason (t2046);
// - the input field is not found three looks in a row: one log line with the version of Claude (t2046).
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  connect,
  daemonLog,
  IMPL,
  ROOT,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const ID_HAND = '44444444-5555-4666-8777-888888888888';
const ID_TAB = '55555555-6666-4777-8888-999999999999';
const FAKE = path.join(ROOT, 'test', 'golden', 'ported', 't-warm-tab', 'fake-claude.js');
const LOGS = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-warm2-'));
const HAND_LOGS = path.join(LOGS, 'hand');
const TAB_LOGS = path.join(LOGS, 'tab');
// A program that only draws titles like Claude and has no input field: a spinner frame, then the idle sign.
const TITLES = path.join(LOGS, 'titles.cjs');

describe(`cache warm: claude started by hand, the skip mark (${IMPL})`, { timeout: 120000 }, () => {
  let c: Client;
  const states: any[] = [];

  const info = async (sid: string): Promise<any> =>
    (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  const read = (dir: string): string => {
    try {
      return fs.readFileSync(path.join(dir, 'claude.txt'), 'utf8');
    } catch {
      return '';
    }
  };
  const warmed = (dir: string): number => (read(dir).match(/^LINE \S+ \[Kermach/gm) || []).length;
  const skipped = (sid: string, why: string): Promise<boolean> =>
    waitFor(
      async () => {
        const w = (await info(sid)).warmLast;
        return w && w.how === 'skip' && w.why === why;
      },
      20000,
      200,
    );

  beforeAll(async () => {
    fs.mkdirSync(HAND_LOGS);
    fs.mkdirSync(TAB_LOGS);
    fs.writeFileSync(
      TITLES,
      [
        "const t = (c) => process.stdout.write('\\x1b]0;' + c + ' Claude Code\\x07');",
        "process.stdin.on('data', () => { t('\\u25d0'); setTimeout(() => t('\\u2733'), 300); });",
        "process.stdout.write('titles ready\\r\\n');",
        'setInterval(() => {}, 1 << 30);',
        '',
      ].join('\n'),
    );
    // Warm every 3 s, looked at every 2 s; sleep is off so that it does not get in the way.
    startDaemon({ env: { KERMACH_WARM_MIN: '0.05', KERMACH_SLEEP_MIN: '0' } });
    c = await connect();
    c.on('state', (m: any) => states.push(m));
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
    try {
      removeFolder(LOGS);
    } catch {
      // a folder in TEMP
    }
  });

  it('a claude started by hand in a plain terminal gets the warm line; the turn is hidden (t2029)', async () => {
    const made = await c.request(
      'create',
      shellTab({
        file: process.execPath,
        args: [FAKE, '--session-id', ID_HAND],
        env: { T_WARM_TAB_LOGS: HAND_LOGS },
        meta: { kind: 'shell', warm: '1' },
      }),
    );
    const sid = made.session.sid;
    expect(await waitFor(async () => /fake claude/.test(await screen(c, sid)), 15000)).toBe(true);
    // The window tells the daemon what runs in the terminal (t1858).
    expect((await c.request('runs', { sid, runs: 'claude' })).runs).toBe('claude');
    // A real turn: the state comes from the title, there are no hooks.
    await c.request('write', { sid, data: 'hello\r' });
    expect(await waitFor(async () => (await info(sid)).state === 'done', 15000)).toBe(true);
    const before = await info(sid);
    expect(before.hook).toBe(null);
    expect(before.meta.claudeSessionId).toBe(undefined);
    const statesBefore = states.length;

    expect(await waitFor(() => warmed(HAND_LOGS) >= 1, 20000, 200)).toBe(true);
    expect(await waitFor(() => daemonLog().includes('прогрев кеша — ход закончен'), 15000, 200)).toBe(true);
    await sleep(500);
    const after = await info(sid);
    expect(after.warmLast.how).toBe('sent');
    expect(after.state).toBe('done');
    expect(after.stateAt).toBe(before.stateAt);
    expect(states.slice(statesBefore).filter((m) => m.sid === sid)).toEqual([]);
    // Without the mark of the window nothing is warmed any more: no warm is decided after the daemon has answered.
    // A warm decided just before is in flight — its Enter goes 300 ms after its text — and its line is waited for
    // before the count is read. On a starved machine the next warm (4 s after the first) came into exactly that
    // gap, and the count read too early made this test red once (docs/answers-03-r28.md §4, report §29).
    const decided = (): number =>
      daemonLog().split(`терминал ${sid}: прогрев кеша, claude запущен руками в терминале`).length - 1;
    expect((await c.request('runs', { sid, runs: '' })).runs).toBe('');
    const d = decided();
    expect(await waitFor(() => warmed(HAND_LOGS) >= d, 15000, 100)).toBe(true);
    const n = warmed(HAND_LOGS);
    await sleep(6000);
    expect(decided()).toBe(d);
    expect(warmed(HAND_LOGS)).toBe(n);
    await c.request('kill', { sid });
  });

  it('Claude answers or asks when the term has passed: no warm line, the mark says why (t2046)', async () => {
    const made = await c.request(
      'create',
      shellTab({
        file: process.execPath,
        args: [FAKE, '--session-id', ID_TAB, '--settings', String((c as any).hooksSettings)],
        env: { T_WARM_TAB_LOGS: TAB_LOGS },
        meta: { kind: 'claude', warm: '1' },
      }),
    );
    const sid = made.session.sid;
    expect(await waitFor(async () => (await info(sid))?.state === 'done', 15000)).toBe(true);
    // The receiver and its token, as a tab sees them.
    const probe = (await c.request('create', shellTab({ title: 'probe' }))).session.sid;
    await c.request('write', { sid: probe, data: 'set KERMACH_HOOK\r' });
    // `set` prints the token before the port: both are waited for, and something after the port, so that it is whole.
    let env = '';
    const printed = await waitFor(async () => {
      env = await screen(c, probe);
      return /KERMACH_HOOK_TOKEN=\S+/.test(env) && /KERMACH_HOOK_PORT=\d+\s+\S/.test(env);
    });
    if (!printed) {
      // The names only: the screen holds the token.
      const names = env.match(/KERMACH_\w+(?==)/g)?.join(', ') || 'none';
      throw new Error(`the tab did not print its hook variables, names: ${names}`);
    }
    const port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(env)?.[1]);
    const token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(env)?.[1] ?? '';
    await c.request('kill', { sid: probe });
    const post = (body: Record<string, unknown>): Promise<number> =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path: '/hook/claude',
            method: 'POST',
            headers: { 'x-kermach-token': token, 'x-kermach-tab': sid, 'content-type': 'application/json' },
          },
          (r) => {
            r.resume();
            r.on('end', () => resolve(r.statusCode ?? 0));
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({ session_id: ID_TAB, ...body }));
      });

    expect(await post({ hook_event_name: 'UserPromptSubmit', prompt: 'a long question' })).toBe(200);
    expect(await waitFor(async () => (await info(sid)).state === 'working')).toBe(true);
    // As in the case above: a warm decided just before the turn began is in flight, and its line is waited for
    // before the count is read; what the case says is that no warm is decided while Claude answers or asks.
    const decided = (): number => daemonLog().split(`терминал ${sid}: прогрев кеша, `).length - 1;
    const d = decided();
    expect(await waitFor(() => warmed(TAB_LOGS) >= d, 15000, 100)).toBe(true);
    const n = warmed(TAB_LOGS);
    expect(await skipped(sid, 'answer')).toBe(true);
    expect(
      await post({ hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'allow?' }),
    ).toBe(200);
    expect(await waitFor(async () => (await info(sid)).state === 'waiting')).toBe(true);
    expect(await skipped(sid, 'ask')).toBe(true);
    expect(decided()).toBe(d);
    expect(warmed(TAB_LOGS)).toBe(n);

    // The turn ends: the warm goes again and the mark says so.
    expect(await post({ hook_event_name: 'Stop', last_assistant_message: 'done' })).toBe(200);
    expect(await waitFor(() => warmed(TAB_LOGS) > n, 20000, 200)).toBe(true);
    expect(await waitFor(async () => (await info(sid)).warmLast?.how === 'sent', 10000, 200)).toBe(true);
    await c.request('kill', { sid });
  });

  it('no input field three looks in a row: one log line with the version of Claude (t2046)', async () => {
    const made = await c.request(
      'create',
      shellTab({ file: process.execPath, args: [TITLES], meta: { kind: 'shell', warm: '1' } }),
    );
    const sid = made.session.sid;
    expect(await waitFor(async () => /titles ready/.test(await screen(c, sid)), 15000)).toBe(true);
    expect((await c.request('runs', { sid, runs: 'claude' })).runs).toBe('claude');
    // The program reads whole lines: Enter makes it draw the spinner and then the idle sign in the title.
    await c.request('write', { sid, data: 'x\r' });
    expect(await waitFor(async () => (await info(sid)).state === 'done', 15000)).toBe(true);
    const line = `терминал ${sid}: прогрев — поле ввода Claude не найдено 3 раза подряд; Claude (версия неизвестна)`;
    expect(await waitFor(() => daemonLog().includes(line), 30000, 200)).toBe(true);
    expect(await skipped(sid, 'none')).toBe(true);
    // One line, not one per look.
    await sleep(5000);
    expect(daemonLog().split(line).length - 1).toBe(1);
    await c.request('kill', { sid });
  });
});
