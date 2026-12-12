// Infrastructure (plan 7.2): settings of the daemon from the environment. Ported from the top of daemon/daemon.js; a pure
// function of the environment, so every rule (a default, a fraction, garbage, a negative number) has a unit test
// (test/unit/infra/config.test.mts). Read once at the start.
import { Context } from 'effect';

export interface DaemonConfigData {
  /** How long the daemon lives without terminals and windows, ms. */
  readonly idleMs: number;
  /**
   * The sleep threshold of Claude tabs (t1751) from KERMACH_SLEEP_MIN, minutes (a fraction is allowed, for probes): 0 — do not put to sleep, null — the variable
   * is not set. The window sends the item of the settings with the sleep request; the variable wins: probes use it.
   */
  readonly sleepEnv: number | null;
  /** Cache warm-up (t1826): once per WARM_MIN minutes, with a limit of WARM_MAX_H hours from the last real turn or input. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  /** How often the daemon checks whether it is time to warm up. */
  readonly warmLookMs: number;
}

export class DaemonConfig extends Context.Service<DaemonConfig, DaemonConfigData>()('kermach/DaemonConfig') {}

/** `get` — the value of the variable KERMACH_<name> (platform.envOf). */
export function readConfig(get: (name: string) => string | undefined): DaemonConfigData {
  /** A number not less than zero, otherwise `dflt`. */
  const num = <T>(name: string, dflt: T): number | T => {
    const v = get(name);
    const n = Number(v);
    return v === undefined || v === '' || !Number.isFinite(n) || n < 0 ? dflt : n;
  };
  const warmMs = (num('WARM_MIN', 50) || 50) * 60000;
  return {
    idleMs: Number(get('IDLE_MS')) || 10000,
    sleepEnv: num('SLEEP_MIN', null),
    warmMs,
    warmMaxMs: num('WARM_MAX_H', 4) * 3600000,
    warmLookMs: Math.min(30000, Math.max(2000, warmMs / 10)),
  };
}
