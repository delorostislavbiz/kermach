// The window checks T4 (test/smoke/app-smoke.cjs) and T5 (test/smoke/listeners.cjs) look for each window's page by the
// value of --pages and the channel (test/smoke/pages-of-run.cjs). Held equal to what main itself does (main/pages.ts), so a
// check never waits for the other page: `next` alone names both windows, and a flipped default reaches the checks.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';
import { parseSwitch, pick } from '../../main/pages.ts';

const require = createRequire(import.meta.url);
const { nextPages, checkPages } = require('../smoke/pages-of-run.cjs') as {
  nextPages: (value: string, channel: string | undefined) => { projects: boolean; project: boolean };
  checkPages: (value: string) => void;
};

const BOTH = ['legacy', 'next'].flatMap((a) =>
  ['legacy', 'next'].flatMap((b) => [`projects:${a},project:${b}`, `project:${b},projects:${a}`]),
);

describe('the pages of a smoke run', () => {
  it('are the pages main opens, for every value of the switch and both channels', () => {
    for (const value of ['', 'legacy', 'next', ...BOTH, 'projects:next', 'project:next', 'nonsense'])
      for (const channel of ['next', 'stable'] as const) {
        const from = {
          switch: value ? parseSwitch([`--pages=${value}`]).pages : null,
          setting: undefined,
          channel,
        };
        expect(nextPages(value, channel), `${value} in ${channel}`).toEqual({
          projects: pick('projects', from) === 'next',
          project: pick('project', from) === 'next',
        });
      }
    // Without KERMACH_CHANNEL the app of a smoke is in channel stable (test/smoke/run.cjs).
    expect(nextPages('', undefined)).toEqual(nextPages('', 'stable'));
  });
  it('a runner takes `legacy`, `next` or both windows named, and nothing else', () => {
    for (const value of ['legacy', 'next', ...BOTH]) expect(() => checkPages(value), value).not.toThrow();
    for (const value of [
      '',
      'nonsense',
      'projects:next',
      'project:next',
      'projects:next,projects:next',
      'projects:next,project:new',
      'projects:next,project:next,',
      'projects:next:x,project:next',
    ])
      expect(() => checkPages(value), value).toThrow(`--pages=${value}`);
  });
});
