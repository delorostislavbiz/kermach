// The poll loop of Telegram (Migration 04 S7, docs/main-design.md §5): kick() of main/telegram.js on Effect's clock
// (main/main-clock.ts), with the behaviour of 1.1.1:
// - a pass comes pollMs after a kick, and only while something waits (can(): the data folder is known, the bot is set
//   up, and a message waits for an answer of a project that listens);
// - one timer however many kicks; the timer is gone while its pass runs, so a kick during a pass may start the next one;
// - after a pass the loop kicks again, so it goes on while something waits and stops when nothing does;
// - pollMs is read at each timer (KERMACH_TG_POLL_MS of a probe).
// The pass itself (getUpdates, the answers, the bot's replies) and the API wait stay in main/telegram.js. Its timers
// keep no process alive, as the unref'd timer of 1.1.1 did (the `--automation` process uses Telegram too).
import { liveRunner, timer, type Runner } from './main-clock.ts';

export function makePollLoop(o: {
  readonly can: () => boolean;
  readonly poll: () => Promise<void>;
  readonly pollMs: () => number;
  readonly runner?: Runner;
}): { kick: () => void } {
  const runner = o.runner ?? liveRunner();
  let pending: { cancel: () => void } | null = null;
  const kick = (): void => {
    if (pending || !o.can()) return;
    pending = timer(runner, o.pollMs(), () => {
      pending = null;
      // As `await poll(); kick();` of 1.1.1: the next kick after the pass (poll() catches its own errors).
      void o.poll().then(kick);
    });
  };
  return { kick };
}
