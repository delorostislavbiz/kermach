// The lifetime of a tab and its named timers (plan 03 S4, design note §5 and §7a [D]) on the TestClock: a timer is
// a fiber on the Effect clock, a due timer is only posted, and nothing of a closed tab can fire.
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { makeTabRuntime, type TabRuntime } from '../../daemon/next/domain/TabRuntime.ts';

let rt: ManagedRuntime.ManagedRuntime<TestClock.TestClock, never>;
let tab: TabRuntime;
/** The inbox of the daemon: what the timers posted and nobody has applied yet. */
let inbox: { what: string; run: () => void }[];
let ran: string[];

const tick = (ms: number): Promise<void> => rt.runPromise(TestClock.adjust(ms));
/** The dispatcher applies everything that waits. */
const apply = (): string[] => {
  const names = inbox.map((x) => x.what);
  for (const x of inbox.splice(0)) x.run();
  return names;
};
const start = (name: string, ms: number, every = false): void =>
  tab.timers.start(name, ms, () => void ran.push(name), every);

beforeEach(async () => {
  rt = ManagedRuntime.make(TestClock.layer());
  inbox = [];
  ran = [];
  tab = await rt.runPromise(makeTabRuntime((what, run) => void inbox.push({ what, run })));
});
afterEach(async () => {
  await rt.runPromise(tab.close);
  await rt.dispose();
});

describe('named timers of a tab', () => {
  it('a timer is due exactly at its time, is posted and runs when the dispatcher applies it', async () => {
    start('jolt', 300);
    expect(tab.timers.names()).toEqual(['jolt']);
    await tick(299);
    expect(inbox).toEqual([]);
    await tick(1);
    expect(inbox.map((x) => x.what)).toEqual(['jolt']);
    // Posted, not applied: nothing has run and the timer is still in the list.
    expect(ran).toEqual([]);
    expect(tab.timers.has('jolt')).toBe(true);
    apply();
    expect(ran).toEqual(['jolt']);
    expect(tab.timers.names()).toEqual([]);
    await tick(10000);
    expect(apply()).toEqual([]);
  });

  it('a repeating timer comes every period until it is cancelled', async () => {
    start('wake-look', 250, true);
    await tick(250);
    await tick(250);
    await tick(250);
    expect(apply()).toEqual(['wake-look', 'wake-look', 'wake-look']);
    expect(ran.length).toBe(3);
    expect(tab.timers.names()).toEqual(['wake-look']);
    tab.timers.cancel('wake-look');
    expect(tab.timers.names()).toEqual([]);
    await tick(5000);
    expect(apply()).toEqual([]);
  });

  it('a cancelled timer does not run, even when it was already posted', async () => {
    start('sleep-stuck', 1000);
    await tick(1000);
    expect(inbox.length).toBe(1);
    tab.timers.cancel('sleep-stuck');
    apply();
    expect(ran).toEqual([]);
    expect(tab.timers.names()).toEqual([]);
  });

  it('starting a name again replaces the timer: the first one never runs, not even from the inbox', async () => {
    tab.timers.start('busy-timer', 500, () => void ran.push('first'));
    await tick(500);
    tab.timers.start('busy-timer', 200, () => void ran.push('second'));
    apply();
    expect(ran).toEqual([]);
    await tick(200);
    apply();
    expect(ran).toEqual(['second']);
    // Replaced before it was due: only the last start counts.
    tab.timers.start('jolt', 300, () => void ran.push('a'));
    await tick(100);
    tab.timers.start('jolt', 300, () => void ran.push('b'));
    await tick(250);
    expect(apply()).toEqual([]);
    await tick(50);
    apply();
    expect(ran).toEqual(['second', 'b']);
  });

  it('timers with different names do not touch each other', async () => {
    start('warm-enter', 300);
    start('jolt-back', 100);
    tab.timers.cancel('jolt-back');
    await tick(300);
    apply();
    expect(ran).toEqual(['warm-enter']);
  });

  it('the tab is closed: no timer comes, the list is empty, a late start is ignored', async () => {
    start('sleep-stuck', 1000);
    start('wake-look', 250, true);
    start('warm-enter', 300);
    await tick(250);
    expect(inbox.map((x) => x.what)).toEqual(['wake-look']);
    await rt.runPromise(tab.close);
    expect(tab.timers.names()).toEqual([]);
    // What was already posted does nothing.
    apply();
    expect(ran).toEqual([]);
    await tick(600000);
    expect(inbox).toEqual([]);
    start('jolt', 10);
    expect(tab.timers.names()).toEqual([]);
    await tick(1000);
    expect(inbox).toEqual([]);
  });
});
