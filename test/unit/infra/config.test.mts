// Unit tests of the daemon settings read from the environment (plan 7.2).
import { describe, expect, it } from 'vite-plus/test';
import { readConfig } from '../../../daemon/next/infra/Config.ts';

const cfg = (env: Record<string, string> = {}) => readConfig((k) => env[k]);

describe('DaemonConfig', () => {
  it('defaults: 10 s idle, sleep not set, warm every 50 min for 4 h, a look every 30 s', () => {
    expect(cfg()).toEqual({ idleMs: 10000, sleepEnv: null, warmMs: 3000000, warmMaxMs: 14400000, warmLookMs: 30000 });
  });

  it('idle: a number is taken; zero, garbage and the empty string give the default', () => {
    expect(cfg({ IDLE_MS: '2500' }).idleMs).toBe(2500);
    for (const v of ['0', 'abc', '']) expect(cfg({ IDLE_MS: v }).idleMs).toBe(10000);
  });

  it('sleep: minutes, a fraction and zero are taken; the empty string, garbage and a negative number mean "not set"', () => {
    expect(cfg({ SLEEP_MIN: '60' }).sleepEnv).toBe(60);
    expect(cfg({ SLEEP_MIN: '0.05' }).sleepEnv).toBe(0.05);
    expect(cfg({ SLEEP_MIN: '0' }).sleepEnv).toBe(0);
    for (const v of ['', 'abc', '-1', 'Infinity']) expect(cfg({ SLEEP_MIN: v }).sleepEnv).toBeNull();
  });

  it('warm pause: a fraction of a minute is taken; zero, garbage and a negative number give 50 min', () => {
    expect(cfg({ WARM_MIN: '0.05' }).warmMs).toBe(3000);
    expect(cfg({ WARM_MIN: '10' }).warmMs).toBe(600000);
    for (const v of ['0', 'abc', '-3', '']) expect(cfg({ WARM_MIN: v }).warmMs).toBe(3000000);
  });

  it('warm limit: hours; zero is taken as zero; garbage gives 4 h', () => {
    expect(cfg({ WARM_MAX_H: '1.5' }).warmMaxMs).toBe(5400000);
    expect(cfg({ WARM_MAX_H: '0' }).warmMaxMs).toBe(0);
    for (const v of ['abc', '-1', '']) expect(cfg({ WARM_MAX_H: v }).warmMaxMs).toBe(14400000);
  });

  it('the look is a tenth of the warm pause, between 2 s and 30 s', () => {
    expect(cfg({ WARM_MIN: '0.05' }).warmLookMs).toBe(2000);
    expect(cfg({ WARM_MIN: '1' }).warmLookMs).toBe(6000);
    expect(cfg({ WARM_MIN: '50' }).warmLookMs).toBe(30000);
  });
});
