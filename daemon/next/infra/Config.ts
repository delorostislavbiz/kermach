// Infrastructure (plan 7.2): settings of the daemon from the environment. Ported from the top of daemon/daemon.js; a pure
// function of the environment, so every rule (a default, a fraction, garbage, a negative number) has a unit test
// (test/unit/infra/config.test.mts). Read once at the start.
import { Context } from 'effect';

export interface DaemonConfigData {
  /** Сколько демон живёт без терминалов и окон, мс. */
  readonly idleMs: number;
  /**
   * Порог сна вкладок Claude (t1751) из KERMACH_SLEEP_MIN, минуты (дробь — для проб): 0 — не усыплять, null — переменной
   * нет. Пункт «Настроек» окно присылает запросом sleep; переменная главнее: ею пользуются пробы.
   */
  readonly sleepEnv: number | null;
  /** Прогрев кеша (t1826): раз в WARM_MIN минут, предел WARM_MAX_H часов от последнего настоящего хода или ввода. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  /** Как часто демон смотрит, пора ли греть. */
  readonly warmLookMs: number;
}

export class DaemonConfig extends Context.Service<DaemonConfig, DaemonConfigData>()('kermach/DaemonConfig') {}

/** `get` — значение переменной KERMACH_<имя> (platform.envOf). */
export function readConfig(get: (name: string) => string | undefined): DaemonConfigData {
  /** Число не меньше нуля, иначе `dflt`. */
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
