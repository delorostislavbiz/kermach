// The records of the answers of the legacy pages (legacy-record.mts, Migration 05 S10): each one is read by a test, none is made
// on the way, and nothing of the machine that made them is in them.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { digest, recorded, recordedCases, recordedRuns, RECORDING } from './legacy-record.mts';

const HERE = import.meta.dirname;
const DIR = path.join(HERE, '..', 'fixtures', 'legacy-pages');
const FILES = fs.readdirSync(DIR).sort();
const TESTS = fs
  .readdirSync(HERE, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.test.mts') && f !== 'legacy-record.test.mts')
  .map((f) => fs.readFileSync(path.join(HERE, f), 'utf8'))
  .join('\n');

describe('the records of the legacy pages', () => {
  it('each record is read by a test, and each one a test reads is there', () => {
    const read = [...TESTS.matchAll(/\brecorded(?:Cases|Runs)?\('([\w-]+)'\)/g)].map(([, name]) => `${name}.json`);
    expect([...new Set(read)].sort()).toEqual(FILES);
  });

  it('a record has no path of the machine that made it, and all of them are under 500 KB', () => {
    let size = 0;
    for (const f of FILES) {
      const text = fs.readFileSync(path.join(DIR, f), 'utf8');
      size += Buffer.byteLength(text);
      expect(text, f).not.toContain('\r');
      const root = path.resolve(HERE, '..', '..');
      for (const p of [root, root.replaceAll('\\', '/'), root.replaceAll('\\', '\\\\')])
        expect(text, f).not.toContain(p);
    }
    expect(size).toBeLessThan(500 * 1024);
  });

  // Not while a record is made: these readers would write theirs anew, with nothing in it.
  it.skipIf(RECORDING)('a record that is missing, a case it has not and another answer are red', () => {
    expect(() => recorded('no-such-record').get('a')).toThrow('there is no record no-such-record.json');
    expect(() => recorded('keys').get('no such case')).toThrow('has no answer for');
    expect(() => recorded('keys').sameAll({})).toThrow();
    expect(() => recordedCases('plus-menu').now('no such case', 1)).toThrow('has no answer for');
    expect(() => recordedRuns('tabs-runs').now('no such run', [{}, [], []], true)).toThrow('has no answer for');
  });

  it('a digest does not see the order of the keys, and sees that of a list', () => {
    expect(digest({ a: 1, b: 2 })).toBe(digest({ b: 2, a: 1 }));
    expect(digest([1, 2])).not.toBe(digest([2, 1]));
  });
});
