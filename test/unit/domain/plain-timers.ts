// The named timers of a tab for the unit tests of Session (plan 03 S4): the same contract as domain/TabRuntime.ts —
// a due timer is posted as a signal, a replaced or cancelled one does nothing even when its signal is already posted —
// on plain setTimeout/setInterval, so that the fake timers of vitest move them. `stopAll` is what closing the Scope of
// the tab does in the daemon.
import type { TabTimers } from '../../../daemon/next/domain/TabRuntime.ts';

export function plainTimers(post: (what: string, run: () => void) => void): TabTimers & { stopAll: () => void } {
  const live = new Map<string, { token: object; stop: () => void }>();
  const cancel = (name: string): void => {
    const t = live.get(name);
    if (!t) return;
    live.delete(name);
    t.stop();
  };
  return {
    start: (name, ms, run, every = false) => {
      cancel(name);
      const token = {};
      const fire = (): void =>
        post(name, () => {
          if (live.get(name)?.token !== token) return;
          if (!every) live.delete(name);
          run();
        });
      const handle = every ? setInterval(fire, ms) : setTimeout(fire, ms);
      live.set(name, { token, stop: () => (every ? clearInterval(handle) : clearTimeout(handle)) });
    },
    cancel,
    has: (name) => live.has(name),
    names: () => [...live.keys()],
    stopAll: () => {
      for (const name of [...live.keys()]) cancel(name);
    },
  };
}
