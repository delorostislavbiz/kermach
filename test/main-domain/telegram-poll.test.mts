// The poll loop of Telegram (main/telegram-poll.ts, Migration 04 S7) on the TestClock: the behaviour of kick() in
// main/telegram.js of 1.1.1 — a pass every pollMs only while something waits, one timer however many kicks, the next
// timer only after the pass has ended, and no timer when nothing waits.
import '../unit/test-names.ts';
import { ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vite-plus/test';
import { makePollLoop } from '../../main/telegram-poll.ts';

const turn = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

function setup(o: { passTakes?: number } = {}) {
  const rt = ManagedRuntime.make(TestClock.layer());
  const s = { can: true, passes: 0, asked: 0, ms: 5000 };
  let endPass: (() => void) | null = null;
  const loop = makePollLoop({
    can: () => {
      s.asked++;
      return s.can;
    },
    poll: () => {
      s.passes++;
      if (o.passTakes === undefined) return Promise.resolve();
      return new Promise<void>((r) => (endPass = r));
    },
    pollMs: () => s.ms,
    runner: rt,
  });
  const adjust = async (ms: number) => {
    await rt.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { rt, s, loop, adjust, endPass: () => endPass?.() };
}

describe('the Telegram poll loop (main/telegram-poll.ts)', () => {
  it('nothing waits: kick() sets no timer', async () => {
    const t = setup();
    t.s.can = false;
    t.loop.kick();
    await t.adjust(60000);
    expect(t.s.passes).toBe(0);
    await t.rt.dispose();
  });

  it('a pass every pollMs while something waits; it stops when nothing waits', async () => {
    const t = setup();
    t.loop.kick();
    await t.adjust(4999);
    expect(t.s.passes).toBe(0);
    await t.adjust(1);
    expect(t.s.passes).toBe(1);
    await t.adjust(5000);
    expect(t.s.passes).toBe(2);
    t.s.can = false;
    await t.adjust(5000);
    expect(t.s.passes).toBe(3);
    await t.adjust(50000);
    expect(t.s.passes).toBe(3);
    await t.rt.dispose();
  });

  it('many kicks make one timer', async () => {
    const t = setup();
    t.loop.kick();
    t.loop.kick();
    await t.adjust(2000);
    t.loop.kick();
    await t.adjust(3000);
    expect(t.s.passes).toBe(1);
    await t.rt.dispose();
  });

  it('the next timer starts only after the pass has ended, and pollMs is read at each timer', async () => {
    const t = setup({ passTakes: 1 });
    t.loop.kick();
    await t.adjust(5000);
    expect(t.s.passes).toBe(1);
    t.s.ms = 1000;
    await t.adjust(20000);
    expect(t.s.passes).toBe(1);
    t.endPass();
    await turn();
    await t.adjust(999);
    expect(t.s.passes).toBe(1);
    await t.adjust(1);
    expect(t.s.passes).toBe(2);
    await t.rt.dispose();
  });
});
