// Golden scenarios (plan 6.3): exit codes, kill with grandchildren, tab environment, idle exit.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { execFileSync } from 'node:child_process';
import {
  alive,
  connect,
  IMPL,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
  type DaemonHandle,
} from '../harness.ts';

const IDLE_MS = 1500;
const stateOf = async (c: Client, sid: string): Promise<string | undefined> =>
  (await c.request('list', {})).sessions.find((s: any) => s.sid === sid)?.state;
/** Child processes of a pid: "pid name". */
const children = (pid: number): string[] =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`,
    ],
    { encoding: 'utf8', windowsHide: true },
  )
    .split(/\r?\n/)
    .filter(Boolean);

describe(`terminal lifecycle (${IMPL})`, { timeout: 60000 }, () => {
  let daemon: DaemonHandle;
  let c: Client;
  const exits: any[] = [];
  const gone = (sid: string): Promise<boolean> => waitFor(async () => (await stateOf(c, sid)) === undefined);

  beforeAll(async () => {
    // Inherited values a tab must never see: the daemon overrides them with its own (plan 2).
    daemon = startDaemon({
      env: {
        KERMACH_IDLE_MS: String(IDLE_MS),
        KERMACH_HOOK_TOKEN: 'inherited-token',
        KERMACH_TAB_KEY: 'inherited-key',
        KERMACH_HOOK_PORT: '1',
      },
    });
    c = await connect();
    c.on('exit', (m: any) => exits.push(m));
  });
  afterAll(async () => {
    await teardown();
  });

  // Plan 6.3, "non-zero → error": true for agent tabs only (claude, codex, credits) that nobody closed.
  it('an agent tab whose process exits with code 3 reports state "error", with code 0 — "exited"', async () => {
    for (const [code, state] of [
      [3, 'error'],
      [0, 'exited'],
    ] as const) {
      const made = await c.request('create', shellTab({ args: ['/c', `exit ${code}`], meta: { kind: 'claude' } }));
      const sid = made.session.sid;
      expect(await waitFor(() => exits.some((e) => e.sid === sid))).toBe(true);
      expect(exits.find((e) => e.sid === sid)).toMatchObject({ code, state });
    }
  });

  // Measured on the legacy daemon: a terminal whose process ended leaves the list; the code comes in the `exit` event,
  // and for a plain shell the state in that event is "exited" for any code.
  for (const code of [0, 3]) {
    it(`process exit with code ${code}: an exit event with the code, the terminal leaves the list`, async () => {
      const made = await c.request('create', shellTab({ args: ['/c', `exit ${code}`] }));
      const sid = made.session.sid;
      expect(await waitFor(() => exits.some((e) => e.sid === sid))).toBe(true);
      expect(exits.find((e) => e.sid === sid)).toMatchObject({ code, state: 'exited' });
      expect(await waitFor(async () => (await stateOf(c, sid)) === undefined)).toBe(true);
    });
  }

  it('the tab gets its own hook token, tab key and hook port, not the inherited ones', async () => {
    const made = await c.request('create', shellTab());
    const sid = made.session.sid;
    await c.request('write', { sid, data: 'set KERMACH_\r' });
    // `set` prints the variables one by one: wait for all three, not for the first of them (on a slow runner the
    // screen was read between two lines, 04.12).
    let text = '';
    expect(
      await waitFor(async () => {
        text = await screen(c, sid);
        return (
          /KERMACH_HOOK_PORT=\d+/.test(text) && /KERMACH_HOOK_TOKEN=\S/.test(text) && /KERMACH_TAB_KEY=\S/.test(text)
        );
      }),
    ).toBe(true);
    expect(text).not.toMatch(/inherited-token|inherited-key/);
    expect(text).toMatch(/KERMACH_HOOK_TOKEN=\S{8,}/);
    expect(text).toMatch(/KERMACH_TAB_KEY=\S{8,}/);
    expect(Number(/KERMACH_HOOK_PORT=(\d+)/.exec(text)?.[1])).toBeGreaterThan(1024);
    await c.request('kill', { sid });
    expect(await gone(sid)).toBe(true);
  });

  it('kill removes the terminal with its grandchildren', async () => {
    const made = await c.request('create', shellTab({ args: ['/c', 'ping -n 120 127.0.0.1'] }));
    const { sid, pid } = made.session;
    let kids: number[] = [];
    expect(
      await waitFor(
        () => {
          kids = children(pid)
            .filter((l) => /ping/i.test(l))
            .map((l) => Number(l.split(' ')[0]));
          return kids.length > 0;
        },
        15000,
        500,
      ),
    ).toBe(true);
    await c.request('kill', { sid });
    expect(await waitFor(() => !alive(pid) && kids.every((k) => !alive(k)), 15000, 200)).toBe(true);
    expect(await gone(sid)).toBe(true);
  });

  it('with a normal client connected and no terminals the daemon stays', async () => {
    expect((await c.request('list', {})).sessions).toEqual([]);
    await sleep(IDLE_MS * 2 + 500);
    expect(alive(daemon.pid)).toBe(true);
    expect((await c.request('list', {})).sessions).toEqual([]);
  });

  it('with only a tray client connected and no terminals the daemon exits', async () => {
    const tray = await connect({ role: 'tray', name: 'golden' });
    c.close();
    const code = await Promise.race([daemon.exited, sleep(IDLE_MS * 2 + 15000).then(() => 'still running')]);
    expect(code).not.toBe('still running');
    tray.close();
  });
});
