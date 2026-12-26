// The records of the windows for the smoke checks (test/smoke/legacy-record.cjs, Migration 05 S10), of the legacy pages and of the
// windows that are drawn anew: each one is read by a check, nothing of the machine that made them is in them, and what is
// missing or differs is red.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  apart,
  DIR,
  drawingOf,
  eitherOrder,
  fileOf,
  find,
  recordOf,
  statesOf,
  WINDOW_DIR,
  without,
} from '../smoke/legacy-record.cjs';

const SMOKE = path.join(import.meta.dirname, '..', 'smoke');
/** The folder of each record. One that stands in both folders is in the list of names twice. */
const FOLDERS = [DIR, WINDOW_DIR].flatMap((dir) => fs.readdirSync(dir).map((f) => [f, dir] as const));
const FILES = FOLDERS.map(([f]): string => f).sort();
const folderOf = new Map(FOLDERS);
const CHECKS = fs
  .readdirSync(SMOKE)
  .filter((f) => f.endsWith('.cjs') && f !== 'legacy-record.cjs')
  .map((f) => fs.readFileSync(path.join(SMOKE, f), 'utf8'))
  .join('\n');
const read = (f: string) => fs.readFileSync(path.join(folderOf.get(f)!, f), 'utf8');

/** An element as painted.cjs tells it, black on nothing. */
const element = (name: string, more: Record<string, unknown> = {}) => ({
  name,
  text: '',
  display: 'block',
  visibility: 'visible',
  opacity: '1',
  color: 'rgb(0, 0, 0)',
  fill: 'rgb(0, 0, 0)',
  stroke: 'none',
  'background-color': 'rgba(0, 0, 0, 0)',
  'background-image': 'none',
  'box-shadow': 'none',
  ...more,
});
const PAINTED = [
  element('/div#bar[0]'),
  element('/div#bar[0]/button#dash[0]', {
    text: 'Dashboard',
    title: 'All projects',
    'background-color': 'rgba(10, 122, 255, 0.5)',
  }),
  element('/div#bar[0]/button#dash[0]/svg[0]', { attrs: 'width=16' }),
  element('/div#bar[0]/button#dash[0]/svg[0]/path[0]', { attrs: 'd=M0 0' }),
  element('/div#list[1]', { text: 'one' }),
];

describe('the records of the legacy pages for the smoke checks', () => {
  it('each record is read by a check, and each one a check reads is there, in one folder', () => {
    const names = [...CHECKS.matchAll(/\brecordOf\('([\w-]+)'/g)].map(([, name]) => `${name}.json`);
    expect([...new Set(names)].sort()).toEqual(FILES);
  });

  it('a record has no path of the machine that made it, and all of them are under 500 KB', () => {
    let size = 0;
    for (const f of FILES) {
      const text = read(f);
      size += Buffer.byteLength(text);
      expect(text, f).not.toContain('\r');
      expect(text, f).not.toMatch(/kermach-smoke|[/\\]Users[/\\]|AppData|RUNNER~/i);
      for (const p of [path.resolve(SMOKE, '..', '..'), os.tmpdir(), os.homedir()])
        for (const way of [p, p.replaceAll('\\', '/'), p.replaceAll('\\', '\\\\')]) expect(text, f).not.toContain(way);
    }
    expect(size).toBeLessThan(500 * 1024);
  });

  it('a record read and written again is the same text', () => {
    for (const f of FILES) expect(fileOf(statesOf(read(f))) === read(f), f).toBe(true);
  });

  it('a drawing keeps the elements, words and colours', () => {
    const draw = drawingOf(PAINTED);
    expect(draw.map((n) => n.s)).toEqual(['div#bar[0]', 'div#list[1] "one"']);
    const dash = find(draw, (line) => line.startsWith('button#dash'));
    expect(dash?.s).toContain('{All projects} "Dashboard"');
    expect(dash?.c).toBe('#000000; on #0a7aff/.5');
    expect(dash?.kids).toHaveLength(1);
    const button = (line: string) => line.startsWith('button');
    expect(find(without(draw, button), button)).toBeUndefined();
  });

  it('another word, colour, focus, icon, order and a missing element are seen, another size is not', () => {
    const had = drawingOf(PAINTED);
    const now = (at: number, more: Record<string, unknown>) =>
      apart(had, drawingOf(PAINTED.map((i, n) => (n === at ? { ...i, ...more } : i))));
    expect(now(0, { height: '40px', 'font-size': '15px' })).toBe('');
    expect(now(1, { text: 'Board' })).toContain('"Board"');
    expect(now(1, { color: 'rgb(255, 0, 0)' })).toContain('#ff0000');
    expect(now(1, { focus: true })).toContain('focus');
    expect(now(3, { attrs: 'd=M1 1' })).not.toBe('');
    expect(apart(had, drawingOf(PAINTED.slice(0, 4)))).toContain('nothing');
    expect(apart(had, [...had].reverse())).not.toBe('');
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

  it('a record that is missing, a state and a screen it has not, and other facts are red', () => {
    expect(() => recordOf('no-such-record').states()).toThrow('there is no record no-such-record.json');
    expect(recordOf('no-such-record').differs('a', {})).toContain('there is no record');
    expect(() => recordOf('header').get('no such state')).toThrow('has no answer for');
    expect(recordOf('header').differs('no such state', {})).toContain('has no answer for');
    expect(() => recordOf('list', '1 px').states()).toThrow('has no states for 1 px');
    const [name, it] = Object.entries(recordOf('header').states())[0] ?? [];
    expect(recordOf('header').differs(String(name), it ?? {})).toBe('');
    expect(recordOf('header').differs(String(name), { ...it, facts: 'other' })).toContain('is "other"');
  });
});
