// The named timers of a tab for the unit tests of Session (plan 03 S4, S7): the same contract as
// domain/TabRuntime.ts — a due timer is posted as a signal with the token of its start, a replaced or cancelled one
// does nothing even when its signal is already posted — on plain setTimeout/setInterval, so that the fake timers of
// vitest move them. `stopAll` is what closing the Scope of the tab does in the daemon.
import type { TabTimers } from '../../../daemon/next/domain/TabRuntime.ts';

export function plainTimers(post: (name: string, token: number) => void): TabTimers & { stopAll: () => void } {
  const live = new Map<string, { token: number; every: boolean; stop: () => void }>();
  let starts = 0;
  const cancel = (name: string): void => {
    const t = live.get(name);
    if (!t) return;
    live.delete(name);
    t.stop();
  };
  return {
    start: (name, ms, every = false) => {
      cancel(name);
      const token = ++starts;
      const fire = (): void => post(name, token);
      const handle = every ? setInterval(fire, ms) : setTimeout(fire, ms);
      live.set(name, { token, every, stop: () => (every ? clearInterval(handle) : clearTimeout(handle)) });
      return token;
    },
    take: (name, token) => {
      const t = live.get(name);
      if (!t || t.token !== token) return false;
      if (!t.every) live.delete(name);
      return true;
    },
    cancel,
    has: (name) => live.has(name),
    names: () => [...live.keys()],
    stopAll: () => {
      for (const name of [...live.keys()]) cancel(name);
    },
  };
}
