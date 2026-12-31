// Golden scenarios (plan 6.3): cache warm of a Claude tab at the daemon level. The agent is the fake Claude of the ported
// check t-warm-tab (its screen follows the snapshots of the real one): it sends hooks by the settings file of the daemon
// and writes to a log every line that went into the conversation and every key in a menu.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  connect,
  daemonLog,
  IMPL,
  ROOT,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const ID = '33333333-4444-4555-8666-777777777777';
const FAKE = path.join(ROOT, 'test', 'golden', 'ported', 't-warm-tab', 'fake-claude.js');
const LOGS = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-warm-'));
const FAKE_LOG = path.join(LOGS, 'claude.txt');

describe(`cache warm (${IMPL})`, { timeout: 120000 }, () => {
  let c: Client;
  let sid = '';
  const hooks: any[] = [];
  const states: any[] = [];

  const info = async (): Promise<any> => (await c.request('list', {})).sessions.find((s: any) => s.sid === sid);
  const fakeLog = (): string => {
    try {
      return fs.readFileSync(FAKE_LOG, 'utf8');
    } catch {
      return '';
    }
  };
  /** Warm lines that went into the conversation. */
  const warmed = (): number => (fakeLog().match(/^LINE \S+ \[Kermach/gm) || []).length;
  /** The daemon skipped a warm for this reason. */
  const skipped = (why: string): Promise<boolean> =>
    waitFor(
      async () => {
        const w = (await info()).warmLast;
        return w && w.how === 'skip' && w.why === why;
      },
      20000,
      200,
    );
  /** No new warm line during `ms`. */
  const quiet = async (ms: number): Promise<void> => {
    const n = warmed();
    await sleep(ms);
    expect(warmed()).toBe(n);
  };
  /**
   * A calm point before a key: no warm turn in flight and none for the next 3 s. A typed letter holds the warm back
   * (draft), the turn in flight ends and the fake redraws its field, Ctrl+C clears the letter — the pause starts again.
   */
  const calm = async (): Promise<void> => {
    await c.request('write', { sid, data: 'x' });
    await waitFor(() => daemonLog().split('прогрев кеша — ход закончен').length - 1 >= warmed(), 10000, 100);
    await sleep(700);
    await c.request('write', { sid, data: '\x03' });
    await sleep(200);
  };

  beforeAll(async () => {
    // Warm every 3 s, looked at every 2 s; sleep is off so that it does not get in the way.
    startDaemon({ env: { KERMACH_WARM_MIN: '0.05', KERMACH_SLEEP_MIN: '0' } });
    c = await connect();
    c.on('hook', (m: any) => hooks.push(m));
    c.on('state', (m: any) => states.push(m));
    const made = await c.request(
      'create',
      shellTab({
        file: process.execPath,
        args: [FAKE, '--session-id', ID, '--settings', String((c as any).hooksSettings)],
        env: { T_WARM_TAB_LOGS: LOGS },
        meta: { kind: 'claude', warm: '1' },
      }),
    );
    sid = made.session.sid;
    // The fake reports the end of its first turn by a Stop hook: the tab is "done" and knows its conversation.
    expect(await waitFor(async () => (await info())?.state === 'done', 15000)).toBe(true);
    expect((await info()).meta.claudeSessionId).toBe(ID);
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

  it('a "done" Claude tab with the empty input field gets the warm line; the turn is hidden from windows', async () => {
    const before = await info();
    const hooksBefore = hooks.length;
    const statesBefore = states.length;
    expect(await waitFor(() => warmed() >= 1, 20000, 200)).toBe(true);
    expect(await waitFor(() => daemonLog().includes('прогрев кеша — ход закончен'), 15000, 200)).toBe(true);
    await sleep(500);
    const after = await info();
    // The warm line went into the field as one line, with Enter.
    expect(fakeLog()).toMatch(
      /^GOT \S+ field "\[Kermach: прогрев кеша\. Ничего не делай, ответь одним словом: ок\]"$/m,
    );
    expect(after.warmLast.how).toBe('sent');
    // The fake sent UserPromptSubmit and Stop for the warm turn; the windows saw neither them nor a state change.
    expect(hooks.slice(hooksBefore)).toEqual([]);
    expect(states.slice(statesBefore)).toEqual([]);
    expect(after.state).toBe('done');
    expect(after.stateAt).toBe(before.stateAt);
    expect(after.hook).toEqual(before.hook);
    expect(after.prompt).toEqual(before.prompt);
    expect(after.reply).toEqual(before.reply);
    expect(after.unseen).toBe(before.unseen);
  });

  it('text typed without Enter: the warm is skipped, the reason is "draft"', async () => {
    await c.request('write', { sid, data: 'abc' });
    expect(await skipped('draft')).toBe(true);
    await quiet(6000);
    // Ctrl+C clears the field, the warm goes on.
    const n = warmed();
    await c.request('write', { sid, data: '\x03' });
    expect(await waitFor(() => warmed() > n, 20000, 200)).toBe(true);
  });

  it('the search by Ctrl+R is open: the warm is skipped, the reason is "search" (t2031)', async () => {
    await calm();
    await c.request('write', { sid, data: '\x12' });
    expect(await skipped('search')).toBe(true);
    await quiet(6000);
    expect(fakeLog()).not.toMatch(/^GOT \S+ search /m);
    await c.request('write', { sid, data: '\x1b' });
  });

  it('a choice without the field (/model) is open: the warm is skipped, the reason is "menu"; Enter does not go into the choice (t2039)', async () => {
    await calm();
    await c.request('write', { sid, data: '/model\r' });
    expect(await skipped('menu')).toBe(true);
    await quiet(6000);
    expect(fakeLog()).not.toMatch(/^GOT \S+ model /m);
    expect(fakeLog()).not.toMatch(/^KEY \S+ model enter/m);
    await c.request('write', { sid, data: '\x1b' });
    expect(await waitFor(() => /^KEY \S+ model esc/m.test(fakeLog()))).toBe(true);
  });

  it('the warm is switched off for the tab: the mark is removed and no more lines go', async () => {
    await c.request('update', { sid, meta: { warm: null } });
    expect(await waitFor(async () => (await info()).warmLast === undefined, 10000, 200)).toBe(true);
    await waitFor(() => daemonLog().split('прогрев кеша — ход закончен').length - 1 >= warmed(), 10000, 200);
    await quiet(8000);
    expect(daemonLog()).not.toMatch(/необработанная ошибка|упал:/);
  });
});
