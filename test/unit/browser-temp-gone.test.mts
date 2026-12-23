// The temporary folder of a download (plugins/browser/temp-gone.js, #362). Chromium moves the file of a download into that
// folder on its own file thread and creates the folder first: a download cancelled before that move gets its folder back
// after the program has removed it.
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { removeTemp } = createRequire(import.meta.url)('../../plugins/browser/temp-gone.js');

const DIR = 'C:\\Temp\\kermach-dl-abc';

const disk = (fails?: string) => {
  const there = new Set([DIR]);
  const removed: string[] = [];
  const fs = {
    existsSync: (p: string) => there.has(p),
    rm: (p: string, _o: unknown, done: (e: unknown) => void) => {
      removed.push(p);
      if (!fails) there.delete(p);
      done(fails ? { code: fails } : null);
    },
  };
  return { there, removed, fs };
};

describe('the temporary folder of a download (divergence: D-059)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is removed again when a cancelled download brings it back', () => {
    const d = disk();
    const log = vi.fn();
    removeTemp(DIR, { cancelled: true, log, fs: d.fs });
    d.there.add(DIR);
    vi.advanceTimersByTime(10_000);
    expect(d.there.size).toBe(0);
    expect(d.removed).toEqual([DIR, DIR]);
    expect(log).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is removed once when it does not come back, with nothing in the log', () => {
    const d = disk();
    const log = vi.fn();
    removeTemp(DIR, { cancelled: true, log, fs: d.fs });
    vi.advanceTimersByTime(10_000);
    expect(d.removed).toEqual([DIR]);
    expect(log).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is not looked for again after a finished download', () => {
    const d = disk();
    removeTemp(DIR, { cancelled: false, log: vi.fn(), fs: d.fs });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is not removed again while the removal before has not answered', () => {
    const d = disk();
    const answers: ((e: unknown) => void)[] = [];
    d.fs.rm = (p, _o, done) => {
      d.removed.push(p);
      answers.push(done);
    };
    removeTemp(DIR, { cancelled: true, log: vi.fn(), fs: d.fs });
    vi.advanceTimersByTime(2000);
    expect(d.removed).toEqual([DIR]);
    answers[0](null);
    vi.advanceTimersByTime(500);
    expect(d.removed).toEqual([DIR, DIR]);
    vi.advanceTimersByTime(10_000);
    expect(d.removed).toEqual([DIR, DIR]);
  });

  it('that cannot be removed is named in the log once', () => {
    const d = disk('EBUSY');
    const log = vi.fn();
    removeTemp(DIR, { cancelled: true, log, fs: d.fs });
    vi.advanceTimersByTime(10_000);
    expect(log.mock.calls).toEqual([[`браузер: временная папка загрузки не удалена (EBUSY): ${DIR}`]]);
  });
});
