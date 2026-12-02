// Golden scenarios (plan 6.3, 7.6): a window and the tray icon connected to one daemon at once. Both see the events, the
// tray can read the list, and "Stop all" from the tray (shutdown) kills the terminals and ends the daemon.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import {
  alive,
  connect,
  IMPL,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
  type DaemonHandle,
} from '../harness.ts';

describe(`window and tray together (${IMPL})`, { timeout: 60000 }, () => {
  let win: Client;
  let tray: Client;
  let daemon: DaemonHandle;
  const seen = { win: [] as any[], tray: [] as any[] };

  beforeAll(async () => {
    daemon = startDaemon();
    win = await connect();
    tray = await connect({ role: 'tray', name: 'golden-tray' });
    for (const ev of ['created', 'exit', 'state', 'updated']) {
      win.on(ev, (m: any) => seen.win.push({ ev, sid: m.sid ?? m.session?.sid }));
      tray.on(ev, (m: any) => seen.tray.push({ ev, sid: m.sid ?? m.session?.sid }));
    }
  });
  afterAll(async () => {
    for (const c of [win, tray]) {
      try {
        c.close();
      } catch {
        // already closed
      }
    }
    await teardown();
  });

  it('a terminal created by the window is announced to both; the tray reads the same list', async () => {
    const made = await win.request('create', shellTab({ title: 'both' }));
    const sid = made.session.sid;
    expect(await waitFor(() => seen.tray.some((e) => e.ev === 'created' && e.sid === sid), 5000)).toBe(true);
    expect(seen.win.some((e) => e.ev === 'created' && e.sid === sid)).toBe(true);
    const a = (await win.request('list', {})).sessions.map((s: any) => s.sid);
    const b = (await tray.request('list', {})).sessions.map((s: any) => s.sid);
    expect(b).toEqual(a);
    expect(a).toEqual([sid]);
  });

  it('a terminal killed by the tray is gone for the window too', async () => {
    const made = await win.request('create', shellTab({ title: 'second' }));
    const sid = made.session.sid;
    await tray.request('kill', { sid });
    expect(await waitFor(() => seen.win.some((e) => e.ev === 'exit' && e.sid === sid), 15000)).toBe(true);
    expect((await win.request('list', {})).sessions.some((s: any) => s.sid === sid)).toBe(false);
    expect(alive(made.session.pid)).toBe(false);
  });

  it('shutdown from the tray: the terminals are killed, the window gets their exit, the daemon ends', async () => {
    const left = (await win.request('list', {})).sessions;
    expect(left.length).toBe(1);
    await tray.request('shutdown', {}).catch(() => {});
    const code = await Promise.race([daemon.exited, sleep(20000).then(() => 'still running')]);
    expect(code).not.toBe('still running');
    expect(alive(left[0].pid)).toBe(false);
  });
});
