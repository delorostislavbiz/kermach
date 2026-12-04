// Cross-version (plan 7.6): the two daemons replace each other on one data folder. What one of them wrote to
// sessions.json the other keeps as sessions.previous.json, and both write the same description of a terminal.
// "Legacy client with the next daemon" needs no test of its own: every scenario of this folder talks to the daemon
// through the legacy client daemon/client.js. Runs only with GOLDEN_IMPL=next: it needs the bundle of the next daemon.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { spawnSync } from 'node:child_process';
import {
  alive,
  connect,
  IMPL,
  pipeGone,
  readJson,
  shellTab,
  startDaemon,
  teardown,
  waitFor,
  type Impl,
} from '../harness.ts';

import { quarantine } from '../../quarantine.ts';

const FIRST = 'cross-version.test.mts > the next daemon keeps the list of a dead legacy daemon and starts clean';
const pids: number[] = [];
const killOne = (pid: number): void => {
  spawnSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
};
const killTree = (pid: number): void => {
  spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
};

/** A daemon of `impl` creates one terminal and dies without a word; returns what it left in sessions.json. */
async function liveThenDie(impl: Impl, mark: string): Promise<any> {
  const d = startDaemon({ impl });
  const c = await connect();
  const made = await c.request('create', shellTab({ title: `by ${impl}`, meta: { kind: 'shell', mark } }));
  pids.push(made.session.pid);
  expect(await waitFor(() => readJson('sessions.json')?.sessions[0]?.sid === made.session.sid, 5000)).toBe(true);
  const file = readJson('sessions.json');
  c.close();
  killOne(d.pid);
  expect(await waitFor(() => !alive(d.pid), 10000)).toBe(true);
  expect(await pipeGone()).toBe(true);
  // Its terminal is nobody's now.
  killTree(made.session.pid);
  return file;
}
/** A daemon of `impl` starts on the same data folder; returns what it sees. */
async function nextOwner(impl: Impl): Promise<{ list: any[]; previous: any }> {
  const d = startDaemon({ impl });
  const c = await connect();
  const list = (await c.request('list', {})).sessions;
  const previous = readJson('sessions.previous.json');
  await c.request('shutdown', {}).catch(() => {});
  c.close();
  await d.exited;
  return { list, previous };
}

describe.skipIf(IMPL !== 'next')('cross-version: legacy and next on one data folder', { timeout: 120000 }, () => {
  let byLegacy: any;
  let byNext: any;

  afterAll(async () => {
    for (const pid of pids) if (alive(pid)) killTree(pid);
    await teardown();
  });

  it('the next daemon keeps the list of a dead legacy daemon and starts clean', quarantine(FIRST), async () => {
    byLegacy = await liveThenDie('legacy', 'L');
    const seen = await nextOwner('next');
    expect(seen.list).toEqual([]);
    expect(seen.previous).toEqual(byLegacy);
  });

  it('the legacy daemon keeps the list of a dead next daemon and starts clean', async () => {
    byNext = await liveThenDie('next', 'N');
    const seen = await nextOwner('legacy');
    expect(seen.list).toEqual([]);
    expect(seen.previous).toEqual(byNext);
  });

  it('both write the same description of a terminal: the same fields, the same values but the identity', () => {
    const a = byLegacy.sessions[0];
    const b = byNext.sessions[0];
    expect(Object.keys(byNext).sort()).toEqual(Object.keys(byLegacy).sort());
    expect(Object.keys(b).sort()).toEqual(Object.keys(a).sort());
    const own = new Set(['sid', 'title', 'meta', 'createdAt', 'startedAt', 'pid']);
    for (const k of Object.keys(a)) {
      expect(typeof b[k], k).toBe(typeof a[k]);
      if (!own.has(k)) expect(b[k], k).toEqual(a[k]);
    }
    expect(a.title).toBe('by legacy');
    expect(b.title).toBe('by next');
    expect(b.meta).toEqual({ ...a.meta, mark: 'N' });
  });
});
