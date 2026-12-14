// The timers of main's plain facades on Effect's clock (main/main-clock.ts, Migration 04 S7): on the TestClock a timer
// fires at its time and not after cancel(), a sleep ends at its time; in a bare node the live clock keeps no process
// alive (as the unref'd timers of 1.1.1).
import '../unit/test-names.ts';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vite-plus/test';
import { sleepMs, timer, watchdog } from '../../main/main-clock.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

describe('main-clock', () => {
  it('a timer fires at its time, once', async () => {
    const rt = ManagedRuntime.make(TestClock.layer());
    let fired = 0;
    timer(rt, 300, () => fired++);
    await rt.runPromise(TestClock.adjust(299));
    await turn();
    expect(fired).toBe(0);
    await rt.runPromise(TestClock.adjust(1));
    await turn();
    expect(fired).toBe(1);
    await rt.runPromise(TestClock.adjust(1000));
    await turn();
    expect(fired).toBe(1);
    await rt.dispose();
  });

  it('a cancelled timer never fires; cancel after it fired does nothing', async () => {
    const rt = ManagedRuntime.make(TestClock.layer());
    let fired = 0;
    const t = timer(rt, 300, () => fired++);
    await rt.runPromise(TestClock.adjust(100));
    t.cancel();
    await rt.runPromise(TestClock.adjust(1000));
    await turn();
    expect(fired).toBe(0);
    const u = timer(rt, 10, () => fired++);
    await rt.runPromise(TestClock.adjust(10));
    await turn();
    u.cancel();
    expect(fired).toBe(1);
    await rt.dispose();
  });

  it('a sleep ends at its time', async () => {
    const rt = ManagedRuntime.make(TestClock.layer());
    let done = false;
    const s = sleepMs(rt, 300).then(() => (done = true));
    await rt.runPromise(TestClock.adjust(299));
    await turn();
    expect(done).toBe(false);
    await rt.runPromise(TestClock.adjust(1));
    await s;
    expect(done).toBe(true);
    await rt.dispose();
  });

  it('a watchdog fires ms after the last wake(), and not after clear()', async () => {
    const rt = ManagedRuntime.make(TestClock.layer());
    let late = 0;
    const w = watchdog(rt, 60000, () => late++);
    w.wake();
    for (let i = 0; i < 5; i++) {
      await rt.runPromise(TestClock.adjust(59999));
      await turn();
      w.wake();
    }
    expect(late).toBe(0);
    await rt.runPromise(TestClock.adjust(60000));
    await turn();
    expect(late).toBe(1);
    w.wake();
    await rt.runPromise(TestClock.adjust(30000));
    w.clear();
    await rt.runPromise(TestClock.adjust(60000));
    await turn();
    expect(late).toBe(1);
    await rt.dispose();
  });

  it('in a bare node the live clock fires and keeps no process alive', () => {
    const script = `
      const t0 = Date.now();
      const c = require(${JSON.stringify(path.join(ROOT, 'dist', 'main', 'main-clock.js'))});
      const r = c.liveRunner();
      c.timer(r, 50, () => console.log('fired'));
      c.timer(r, 60000, () => console.log('late'));
      process.on('exit', () => console.log('exit ' + (Date.now() - t0)));
      setTimeout(() => {}, 300);`;
    const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30000, windowsHide: true });
    const out = r.stdout.trim().split(/\r?\n/);
    expect(out[0]).toBe('fired');
    expect(Number(out[1]!.replace('exit ', ''))).toBeLessThan(10000);
    expect(r.status).toBe(0);
  });

  it('in a bare node the held clock keeps the process alive until its timer fires', () => {
    const script = `
      const t0 = Date.now();
      const c = require(${JSON.stringify(path.join(ROOT, 'dist', 'main', 'main-clock.js'))});
      c.sleepMs(c.heldRunner(), 700).then(() => console.log('slept'));
      process.on('exit', () => console.log('exit ' + (Date.now() - t0)));`;
    const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30000, windowsHide: true });
    const out = r.stdout.trim().split(/\r?\n/);
    expect(out[0]).toBe('slept');
    expect(Number(out[1]!.replace('exit ', ''))).toBeGreaterThanOrEqual(690);
    expect(r.status).toBe(0);
  });
});
