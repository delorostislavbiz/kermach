// The records of the windows for the smoke checks (test/smoke/window-record.cjs, Migration 05 S10): each one is read by a check,
// nothing of the machine that made them and nothing of the look is in them, and what is missing or differs is red.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { apart, DIR, eitherOrder, fileOf, linesOf, recordOf, statesOf } from '../smoke/window-record.cjs';

const SMOKE = path.join(import.meta.dirname, '..', 'smoke');
const FILES = fs.readdirSync(DIR).sort();
const CHECKS = fs
  .readdirSync(SMOKE)
  .filter((f) => f.endsWith('.cjs') && f !== 'window-record.cjs')
  .map((f) => fs.readFileSync(path.join(SMOKE, f), 'utf8'))
  .join('\n');
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');

describe('the records of the windows for the smoke checks', () => {
  it('each record is read by a check, and each one a check reads is there', () => {
    const names = [...CHECKS.matchAll(/\brecordOf\(([^)]*)\)/g)]
      .flatMap(([, asked]) => [...asked!.matchAll(/'([\w-]+)'/g)])
      .map(([, name]) => `${name}.json`);
    expect([...new Set(names)].sort()).toEqual(FILES);
  });

  it('a record has no path of the machine that made it, and no colour, size or drawing', () => {
    for (const f of FILES) {
      const text = read(f);
      expect(text, f).not.toContain('\r');
      expect(text, f).not.toMatch(/kermach-smoke|[/\\]Users[/\\]|AppData|RUNNER~/i);
      for (const p of [path.resolve(SMOKE, '..', '..'), os.tmpdir(), os.homedir()])
        for (const way of [p, p.replaceAll('\\', '/'), p.replaceAll('\\', '\\\\')]) expect(text, f).not.toContain(way);
      expect(text, f).not.toMatch(/\dpx|rgba?\(|<svg|<path|class=/);
    }
  });

  it('a record read and written again is the same text', () => {
    for (const f of FILES) expect(fileOf(statesOf(read(f))) === read(f), f).toBe(true);
  });

  it('another word, order, state and a missing line are seen, and told by the lines that differ', () => {
    const had = ['#bar', '"Dashboard"', 'chosen "All"', '(Find) = ab'];
    const other = (at: number, line: string) => had.map((l, i) => (i === at ? line : l));
    expect(apart(had, [...had])).toBe('');
    expect(apart(had, other(1, '"Board"'))).toContain('"Board"');
    expect(apart(had, other(1, '"Board"'))).not.toContain('"All"');
    expect(apart(had, other(2, '"All"'))).toContain('chosen "All"');
    expect(apart(had, had.slice(0, 3))).toContain('nothing');
    expect(apart(had, [...had, 'one more'])).toContain('one more');
    expect(apart(had, [...had].reverse())).not.toBe('');
  });

  it('the code for the page asks only whether a thing is on the screen, nothing of its look', () => {
    const code = linesOf(['#bar'], { focus: true });
    const asked = [...code.matchAll(/getComputedStyle\(\w+\)\.(\w+)/g)].map(([, name]) => name);
    expect([...new Set(asked)].sort()).toEqual(['display', 'visibility']);
    expect(code.split('getComputedStyle')).toHaveLength(asked.length + 1);
    expect(code).not.toMatch(/getBoundingClientRect|getClientRects|offset[A-Z]|client[A-Z]/);
  });

  it('two calls that do not wait for each other may come in either order; a missing, second or other call is still seen', () => {
    const pair: [string, string] = ['close []', 'list []'];
    const recorded = ['close []', 'list []', 'link []'];
    expect(eitherOrder(recorded, pair)).toEqual(recorded);
    expect(eitherOrder(['list []', 'close []', 'link []'], pair)).toEqual(recorded);
    for (const calls of [
      ['list []', 'link []'],
      ['close []', 'link []'],
      ['list []', 'close []', 'list []', 'link []'],
      ['link []', 'list []', 'close []'],
      ['list []', 'link []', 'close []'],
      ['list [1]', 'close []', 'link []'],
    ])
      expect(eitherOrder(calls, pair), calls.join()).not.toEqual(recorded);
  });

  it('a record that is missing, a state it has not, other facts and a state that nobody asked for are red', () => {
    expect(() => recordOf('no-such-record').states()).toThrow('there is no record no-such-record.json');
    expect(recordOf('no-such-record').differs('a', {})).toContain('there is no record');
    const header = recordOf('header');
    expect(() => header.get('no such state')).toThrow('has no answer for');
    expect(header.differs('no such state', {})).toContain('has no answer for');
    const all = Object.entries(header.states());
    const [name, state] = all[0]!;
    expect(header.left()).toHaveLength(all.length);
    expect(header.differs(name, state)).toBe('');
    expect(header.differs(name, { ...state, facts: 'other' })).toContain('is "other"');
    expect(header.left()).toHaveLength(all.length - 1);
  });
});
