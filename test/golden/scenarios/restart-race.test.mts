// Golden scenario, divergence: D-002 (docs/divergence-register.md). A window starts the daemon in the moment when the
// pipe of a daemon that was just killed is not released yet: the started daemon finds the pipe taken and leaves with
// code 0. The frozen `main` started the daemon once and answered that the daemon did not respond within 10 s. This branch starts it
// again within the same 10 s (D-002), and after its third start waits on up to 30 s for a start the system holds (D-014).
//
// The moment of Windows is replaced, not reproduced (the real race is a matter of milliseconds): the daemon entry of
// the test leaves with code 0 on its first start, as a daemon that found the pipe taken does, and is the real daemon
// from the second start on. What is real: the client of the app, its start through rundll32 with the Electron binary,
// the daemon.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { DATA, IMPL, LEGACY_DAEMON, ROOT, alive, connect, leftovers, pipeGone, teardown, waitFor } from '../harness.ts';
import { quarantine } from '../../quarantine.ts';

const FIRST = 'restart-race.test.mts > the first start is enough: the daemon is started once';

const require = createRequire(import.meta.url);
const ELECTRON = String(require('electron'));
const REAL = IMPL === 'next' ? path.join(ROOT, 'dist', 'daemon-next.cjs') : LEGACY_DAEMON;
// In the data folder of the test: the cleanup finds the daemon by its command line.
const ENTRY = path.join(DATA, 'entry-leaves-first.cjs');
// The harness makes the folder before the first test; this file needs it when it is imported.
fs.mkdirSync(DATA, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'test', 'golden', 'entry-leaves-first.cjs'), ENTRY);
const starts = (): number => {
  try {
    return fs.readFileSync(path.join(DATA, 'entry-starts.txt'), 'utf8').split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
};

interface Answer {
  ok: boolean;
  pid?: number;
  via?: string;
  ms: number;
  tabs?: number;
  error?: string;
}
/** A window: `ensureDaemon()` in the Electron binary as Node. `leave` — how many first starts of the daemon leave. */
const window = (leave: number, holdMs = 0): Promise<Answer> =>
  new Promise((resolve) => {
    const child = spawn(ELECTRON, [path.join(ROOT, 'test', 'golden', 'ensure-daemon-child.cjs'), ROOT], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        KERMACH_DAEMON_ENTRY: ENTRY,
        GOLDEN_REAL_ENTRY: REAL,
        GOLDEN_LEAVE_FIRST: String(leave),
        GOLDEN_HOLD_MS: String(holdMs),
        KERMACH_IDLE_MS: '120000',
      },
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    let text = '';
    child.stdout.on('data', (d) => (text += String(d)));
    child.on('exit', () => {
      try {
        resolve(JSON.parse(text.trim().split('\n').pop() || ''));
      } catch {
        resolve({ ok: false, ms: 0, error: `no answer of the window: ${text.slice(-300)}` });
      }
    });
  });
/** End the daemon the window started: it is not a child of the test. */
const end = async (pid: number): Promise<void> => {
  const c = await connect({}, 5000).catch(() => null);
  if (c) {
    await c.request('shutdown').catch(() => {});
    c.close();
  }
  if (!(await waitFor(() => !alive(pid), 5000, 50)))
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
  await pipeGone();
  fs.rmSync(path.join(DATA, 'entry-starts.txt'), { force: true });
};
/**
 * Each test starts clean, its retry too: a test that failed before `end` left its daemon and its count of starts, and
 * the next test then counted those starts and reached that daemon (run 49008248603, attempt 1: one slow first start
 * turned all four red). The processes of this file are found by the data folder on their command line.
 */
const fresh = async (): Promise<void> => {
  for (const l of leftovers())
    spawnSync('taskkill', ['/T', '/F', '/PID', l.split(' ')[0]], { stdio: 'ignore', windowsHide: true });
  await pipeGone();
  fs.rmSync(path.join(DATA, 'entry-starts.txt'), { force: true });
};

describe.skipIf(process.platform !== 'win32')(`the daemon is started again (${IMPL})`, { timeout: 90000 }, () => {
  afterAll(async () => {
    expect(await teardown()).toEqual([]);
  });

  it('the first start is enough: the daemon is started once', quarantine(FIRST), async () => {
    await fresh();
    const a = await window(0);
    expect(a).toMatchObject({ ok: true, via: 'rundll32', tabs: 0 });
    // Not started a second time while the first start is alive and well.
    expect(starts()).toBe(1);
    await end(a.pid!);
  });

  it('divergence: D-002 — the started daemon left because the pipe was taken: the window still gets a working daemon', async () => {
    await fresh();
    const a = await window(1);
    expect(a.error).toBeUndefined();
    expect(a).toMatchObject({ ok: true, via: 'rundll32', tabs: 0 });
    expect(starts()).toBe(2);
    expect(a.ms).toBeLessThan(10000);
    await end(a.pid!);
  });

  it('divergence: D-002 — the second start left too: the third one serves, still within the 10 s', async () => {
    await fresh();
    const a = await window(2);
    expect(a.error).toBeUndefined();
    expect(a).toMatchObject({ ok: true, via: 'rundll32', tabs: 0 });
    expect(starts()).toBe(3);
    expect(a.ms).toBeLessThan(10000);
    await end(a.pid!);
  });

  it('divergence: D-014 — every start is held for 12 s: the window waits on without a new start and gets the daemon; one daemon is left', async () => {
    await fresh();
    const a = await window(0, 12000);
    expect(a.error).toBeUndefined();
    expect(a).toMatchObject({ ok: true, via: 'rundll32', tabs: 0 });
    expect(a.ms).toBeGreaterThan(11000);
    expect(starts()).toBe(3);
    // The two held starts that came second find the pipe taken and leave: one daemon stays.
    expect(await waitFor(() => leftovers().length === 1, 10000, 200)).toBe(true);
    if (IMPL === 'next') {
      // The first line names how long the process lived: the hold before the daemon's code is in it.
      const lines = fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n');
      // The journal is shared by the tests of this file: the last «слушаю» line is the one of this daemon.
      const lived = lines
        .map((l) => /слушаю .*процесс жил (\d+) мс$/.exec(l))
        .filter(Boolean)
        .at(-1);
      expect(lived).toBeTruthy();
      // The started process that served was held at least until 12 s after the first start; the latest one starts at 6 s.
      expect(Number(lived![1])).toBeGreaterThan(5000);
    }
    await end(a.pid!);
  });

  it('divergence: D-002, D-014 — no start serves: three starts and no more, then the answer after 30 s', async () => {
    await fresh();
    const a = await window(99);
    expect(a).toMatchObject({ ok: false, error: 'демон не ответил за 30 с' });
    expect(a.ms).toBeGreaterThan(29000);
    expect(starts()).toBe(3);
    fs.rmSync(path.join(DATA, 'entry-starts.txt'), { force: true });
  });
});
