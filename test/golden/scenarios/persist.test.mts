// Golden scenarios (plan 6.3): sessions.json — the descriptions by which the app offers to bring tabs back. What is in
// the file while a terminal lives, what a daemon that died leaves to the next one, and that a failed write loses nothing.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  alive,
  connect,
  DATA,
  daemonLog,
  IMPL,
  pipeGone,
  readJson,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
} from '../harness.ts';

const FILE = path.join(DATA, 'sessions.json');
const TMP = FILE + '.tmp';
const sids = (name = 'sessions.json'): string[] | null => {
  const j = readJson(name);
  return j ? j.sessions.map((s: any) => s.sid) : null;
};

describe(`sessions.json (${IMPL})`, { timeout: 90000 }, () => {
  let c: Client;
  const pids: number[] = [];

  afterAll(async () => {
    try {
      c.close();
    } catch {
      // already closed
    }
    // A terminal of a daemon that was killed is nobody's: by PID, as a tree.
    for (const pid of pids)
      if (alive(pid)) spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
    await teardown();
  });

  it('a new daemon has no file until something is to be saved; a created terminal is in the file with its description', async () => {
    startDaemon();
    c = await connect();
    expect(fs.existsSync(FILE)).toBe(false);
    const made = await c.request('create', shellTab({ title: 'kept', meta: { kind: 'shell', mark: 'm1' } }));
    pids.push(made.session.pid);
    expect(await waitFor(() => sids()?.includes(made.session.sid), 5000)).toBe(true);
    const j = readJson('sessions.json');
    expect(Number.isNaN(Date.parse(j.savedAt))).toBe(false);
    expect(j.v).toBe(1);
    expect(j.sessions[0]).toMatchObject({ sid: made.session.sid, title: 'kept', meta: { kind: 'shell', mark: 'm1' } });
    expect(j.sessions[0].cwd).toBe(made.session.cwd);
    // No half-written file is left beside it.
    expect(fs.existsSync(TMP)).toBe(false);
  });

  it('a change of meta reaches the file; several changes in a row end with the last one', async () => {
    const sid = sids()![0]!;
    for (const n of [1, 2, 3, 4, 5]) await c.request('update', { sid, meta: { n } });
    expect(await waitFor(() => readJson('sessions.json')?.sessions[0]?.meta?.n === 5, 5000)).toBe(true);
    expect(readJson('sessions.json').sessions[0].meta).toMatchObject({ kind: 'shell', mark: 'm1', n: 5 });
  });

  it('a failed write is a log line and loses nothing: the earlier file stays, the daemon works, the next write goes through', async () => {
    const sid = sids()![0]!;
    // A folder in the place of the temporary file: the write fails.
    fs.mkdirSync(TMP);
    await sleep(1200);
    await c.request('update', { sid, meta: { n: 6 } });
    expect(await waitFor(() => daemonLog().includes(`не записал ${FILE}`), 5000)).toBe(true);
    expect(readJson('sessions.json').sessions[0].meta.n).toBe(5);
    // The daemon is alive and remembers the change.
    expect((await c.request('list', {})).sessions[0].meta.n).toBe(6);
    fs.rmdirSync(TMP);
    await sleep(1200);
    await c.request('update', { sid, meta: { n: 7 } });
    expect(await waitFor(() => readJson('sessions.json')?.sessions[0]?.meta?.n === 7, 5000)).toBe(true);
    expect(daemonLog()).not.toMatch(/необработанная ошибка|упал:/);
  });

  // Only Windows refuses a rename over a file that is open. The frozen daemon writes the change with the next one (#354).
  it.skipIf(process.platform !== 'win32' || IMPL === 'legacy')(
    'the file is open in another program at the moment of the write: the change reaches it as soon as it is let go',
    async () => {
      const sid = sids()![0]!;
      await sleep(1200);
      const told = daemonLog().split(`не записал ${FILE}`).length;
      const fd = fs.openSync(FILE, 'r');
      try {
        await c.request('update', { sid, meta: { n: 8 } });
        // The write was tried: its temporary file waits.
        expect(await waitFor(() => fs.existsSync(TMP), 5000)).toBe(true);
        expect(readJson('sessions.json').sessions[0].meta.n).toBe(7);
      } finally {
        fs.closeSync(fd);
      }
      // No other change comes.
      expect(await waitFor(() => readJson('sessions.json')?.sessions[0]?.meta?.n === 8, 5000)).toBe(true);
      expect(daemonLog().split(`не записал ${FILE}`).length).toBe(told);
    },
  );

  it('a daemon that died leaves its list to the next one as sessions.previous.json; the next one starts clean', async () => {
    const before = readJson('sessions.json');
    const old = await c.request('list', {});
    const daemonPid = Number((daemonLog().match(/\[(\d+)\] слушаю/) || [])[1]);
    expect(daemonPid).toBeGreaterThan(0);
    c.close();
    // Only the daemon process, not its tree: a crash.
    spawnSync('taskkill', ['/F', '/PID', String(daemonPid)], { stdio: 'ignore', windowsHide: true });
    expect(await waitFor(() => !alive(daemonPid), 10000)).toBe(true);
    expect(await pipeGone()).toBe(true);
    // The file of the dead daemon is as it was.
    expect(readJson('sessions.json')).toEqual(before);

    startDaemon();
    c = await connect();
    expect((await c.request('list', {})).sessions).toEqual([]);
    expect(readJson('sessions.previous.json')).toEqual(before);
    expect(sids('sessions.previous.json')).toEqual(old.sessions.map((s: any) => s.sid));
    // The new daemon has saved nothing yet: the only list on the disk is the one of the dead daemon.
    expect(fs.existsSync(FILE)).toBe(false);
  });

  it('shutdown with a live terminal: the terminal is killed, the daemon exits, the file still names the terminal', async () => {
    const made = await c.request('create', shellTab({ title: 'at shutdown' }));
    pids.push(made.session.pid);
    expect(await waitFor(() => sids()?.includes(made.session.sid), 5000)).toBe(true);
    const daemonPid = Number((daemonLog().match(/\[(\d+)\] слушаю[^\n]*\n(?![\s\S]*слушаю)/) || [])[1]);
    expect(daemonPid).toBeGreaterThan(0);
    await c.request('shutdown', {}).catch(() => {});
    expect(await waitFor(() => !alive(daemonPid), 20000, 100)).toBe(true);
    expect(alive(made.session.pid)).toBe(false);
    expect(sids()).toEqual([made.session.sid]);
  });

  it('shutdown right after a change: the write that was still waiting is in the file', async () => {
    c.close();
    startDaemon();
    c = await connect();
    const made = await c.request('create', shellTab({ title: 'late change', meta: { mark: 'late' } }));
    pids.push(made.session.pid);
    const sid = made.session.sid;
    expect(await waitFor(() => sids()?.includes(sid), 5000)).toBe(true);
    const daemonPid = Number((daemonLog().match(/\[(\d+)\] слушаю[^\n]*\n(?![\s\S]*слушаю)/) || [])[1]);
    expect(daemonPid).toBeGreaterThan(0);
    // Several changes at once: the first is written, the rest wait for the delayed write. Shutdown must not lose them.
    for (const n of [1, 2, 3, 4, 5]) await c.request('update', { sid, meta: { n } });
    await c.request('shutdown', {}).catch(() => {});
    expect(await waitFor(() => !alive(daemonPid), 20000, 100)).toBe(true);
    const saved = readJson('sessions.json').sessions;
    expect(saved.map((s: any) => s.sid)).toEqual([sid]);
    expect(saved[0].meta).toMatchObject({ mark: 'late', n: 5 });
  });
});
