// The four window preferences main keeps (Migration 05 S4, docs/renderer-design.md §3, main/window-prefs.ts, D-036):
// window-prefs.json read at the first call, written whole by .tmp and a rename, changed by prefs:set, imported once from
// a new page's localStorage. The built module (dist/main) is run in Node with the live file edge in a temporary folder.
// Run `vp pack -F main` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const req = createRequire(import.meta.url);
const prefs = req('../../dist/main/window-prefs.js') as typeof import('../../main/window-prefs.ts');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-window-prefs-'));
afterAll(() => removeFolder(tmp));
let n = 0;
const lines: string[] = [];
/** A new data folder, with this window-prefs.json text (or none). */
const folder = (text?: string): string => {
  const dir = path.join(tmp, `d${++n}`);
  fs.mkdirSync(dir);
  if (text !== undefined) fs.writeFileSync(path.join(dir, 'window-prefs.json'), text);
  prefs.init({ dataDir: dir, log: (m) => lines.push(m) });
  return dir;
};
const onDisk = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'window-prefs.json'), 'utf8'));
const DEFAULTS = { imported: false, sideOff: {}, grpOff: {} };
const RAIL = { show: 'pinned', height: 'px', px: 120, order: 'list', back: 'full' };

describe('main/window-prefs.ts: the file', () => {
  // divergence: D-036
  it('a missing file is the defaults, silently, and nothing is written by a read', () => {
    const from = lines.length;
    const dir = folder();
    expect(prefs.get()).toEqual(DEFAULTS);
    expect(fs.existsSync(path.join(dir, 'window-prefs.json'))).toBe(false);
    expect(lines.length).toBe(from);
  });

  // divergence: D-036
  it('a corrupt file is the defaults and one journal line', () => {
    const from = lines.length;
    folder('{ not json');
    expect(prefs.get()).toEqual(DEFAULTS);
    expect(prefs.get()).toEqual(DEFAULTS);
    expect(lines.slice(from)).toHaveLength(1);
    expect(lines.at(-1)).toMatch(/^настройки окна: window-prefs\.json не прочитан \(.+\), взяты умолчания$/);
  });

  // divergence: D-036
  it('a file is cleaned: wrong values are their defaults', () => {
    folder(
      JSON.stringify({
        v: 1,
        imported: true,
        rightWidth: -4,
        sideOff: { 'D:\\a': true, 'D:\\b': 'yes' },
        rail: { show: 'nope', height: 'px', px: 0 },
        grpOff: { g1: true, g2: 1 },
      }),
    );
    expect(prefs.get()).toEqual({
      imported: true,
      sideOff: { 'D:\\a': true },
      rail: { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' },
      grpOff: { g1: true },
    });
  });

  // divergence: D-036
  it('a write is the whole file, with v: 1, and no .tmp is left', () => {
    const dir = folder();
    prefs.set({ rightWidth: 420 });
    // Before the import the file also names the keys prefs:set wrote (#190).
    expect(onDisk(dir)).toEqual({ v: 1, ...DEFAULTS, rightWidth: 420, kept: ['rightWidth'] });
    expect(fs.readdirSync(dir)).toEqual(['window-prefs.json']);
  });

  // divergence: D-036
  it('a failed write is one journal line, and the value stays in memory', () => {
    const from = lines.length;
    const dir = folder();
    fs.mkdirSync(path.join(dir, 'window-prefs.json.tmp'));
    expect(prefs.set({ rightWidth: 300 }).rightWidth).toBe(300);
    expect(prefs.get().rightWidth).toBe(300);
    expect(lines.slice(from)).toHaveLength(1);
    expect(lines.at(-1)).toMatch(/^настройки окна: window-prefs\.json не записан: /);
  });
});

describe('main/window-prefs.ts: prefs:set', () => {
  // divergence: D-036
  it('rightWidth a number or null for the default; sideOff merged, false removes; rail and grpOff whole', () => {
    folder();
    prefs.set({ rightWidth: 400, sideOff: { 'D:\\a': true, 'D:\\b': true }, rail: RAIL, grpOff: { x: true } });
    const after = prefs.set({ rightWidth: null, sideOff: { 'D:\\a': false }, grpOff: { y: false } });
    expect(after).toEqual({ imported: false, sideOff: { 'D:\\b': true }, rail: RAIL, grpOff: { y: false } });
    // A value that is not one keeps the old: a width of 0, a rail that is not an object; unknown keys are not kept.
    expect(prefs.set({ rightWidth: 0, rail: 'full', other: 1 })).toEqual(after);
  });

  // divergence: D-036
  it('a patch that changes nothing answers the current values and writes nothing (the owners, report item 2 (a))', () => {
    const dir = folder();
    const file = path.join(dir, 'window-prefs.json');
    // Not an object, no known key, no valid value: nothing to change on a fresh folder, so no file appears.
    for (const bad of [
      7,
      undefined,
      null,
      'x',
      {},
      { other: 1 },
      { rightWidth: 'x' },
      { rightWidth: 0 },
      { rail: 'full' },
    ])
      expect(prefs.set(bad), JSON.stringify(bad)).toEqual(DEFAULTS);
    expect(fs.existsSync(file)).toBe(false);
    // The defaults given again: still nothing to write.
    expect(prefs.set({ rightWidth: null, sideOff: { 'D:\\a': false }, grpOff: {} })).toEqual(DEFAULTS);
    expect(fs.existsSync(file)).toBe(false);
    // A real change writes; the same values again (the keys of grpOff in another order) do not.
    prefs.set({ rightWidth: 420, sideOff: { 'D:\\a': true }, rail: RAIL, grpOff: { g: true, h: false } });
    expect(onDisk(dir)).toMatchObject({ rightWidth: 420 });
    fs.rmSync(file);
    const same = prefs.set({ rightWidth: 420, sideOff: { 'D:\\a': true }, rail: RAIL, grpOff: { h: false, g: true } });
    expect(same).toMatchObject({ rightWidth: 420, sideOff: { 'D:\\a': true }, rail: RAIL });
    expect(fs.existsSync(file)).toBe(false);
  });

  // divergence: D-036
  it('a rail is cleaned by the rules of the legacy page (renderer/project-page.js loadCfg)', () => {
    folder();
    expect(prefs.set({ rail: { show: 'open', height: 'px', px: 0, order: 'x', back: 'px' } }).rail).toEqual({
      show: 'open',
      height: 'half',
      px: 0,
      order: 'wait',
      back: 'half',
    });
  });
});

describe('main/window-prefs.ts: the import (prefs:import)', () => {
  // divergence: D-036
  it('the first import writes the values and the mark, with one journal line; the second changes nothing', () => {
    const dir = folder();
    const from = lines.length;
    const first = prefs.importFound({
      rightWidth: '410',
      sideOff: { 'D:\\a': '1', 'D:\\b': '0' },
      rail: JSON.stringify(RAIL),
      grpOff: JSON.stringify({ g: true, h: false }),
    });
    const want = {
      imported: true,
      rightWidth: 410,
      sideOff: { 'D:\\a': true },
      rail: RAIL,
      grpOff: { g: true, h: false },
    };
    expect(first).toEqual({ imported: true, prefs: want });
    expect(onDisk(dir)).toEqual({ v: 1, ...want });
    expect(lines.slice(from)).toEqual(['настройки окна: перенесены из localStorage (5 ключей)']);
    // A second window a moment later, or a later start: the mark is there.
    const second = prefs.importFound({ rightWidth: '999' });
    expect(second).toEqual({ imported: false, prefs: want });
    prefs.init({ dataDir: path.join(tmp, 'other'), log: () => {} });
    prefs.init({ dataDir: dir, log: (m) => lines.push(m) });
    expect(prefs.importFound({ rightWidth: '999' })).toEqual({ imported: false, prefs: want });
    expect(lines.slice(from)).toHaveLength(1);
  });

  // divergence: D-036
  it('a value that is not an object imports nothing and leaves the mark off: the one import is not spent', () => {
    const dir = folder();
    const from = lines.length;
    for (const bad of [7, undefined, null, 'x'.repeat(100), ['rightWidth', '410'], true])
      expect(prefs.importFound(bad), JSON.stringify(bad)).toEqual({ imported: false, prefs: DEFAULTS });
    expect(fs.existsSync(path.join(dir, 'window-prefs.json'))).toBe(false);
    expect(lines.slice(from)).toEqual([]);
    // The real import afterwards still happens.
    expect(prefs.importFound({ rightWidth: '410' })).toEqual({
      imported: true,
      prefs: { ...DEFAULTS, imported: true, rightWidth: 410 },
    });
  });

  // divergence: D-036
  it('the old kermach.railOff becomes a collapsed rail, as the legacy page reads it', () => {
    folder();
    expect(prefs.importFound({ railOff: '1' }).prefs.rail).toEqual({
      show: 'all',
      height: 'cap',
      px: 0,
      order: 'wait',
      back: 'half',
    });
    folder();
    expect(prefs.importFound({ rail: JSON.stringify({ show: 'open' }), railOff: '1' }).prefs.rail?.height).toBe('cap');
    folder();
    expect('rail' in prefs.importFound({ railOff: '0' }).prefs).toBe(false);
  });

  // divergence: D-036
  it('an empty localStorage still sets the mark: a later import changes nothing', () => {
    const dir = folder();
    expect(prefs.importFound({})).toEqual({ imported: true, prefs: { ...DEFAULTS, imported: true } });
    expect(onDisk(dir).imported).toBe(true);
    expect(prefs.importFound({ rightWidth: '500' }).imported).toBe(false);
  });

  // divergence: D-036
  it('#190: the import leaves alone the keys prefs:set wrote before it, and fills in the rest', () => {
    const dir = folder();
    prefs.set({ rightWidth: 420 });
    const r = prefs.importFound({ rightWidth: '380', grpOff: JSON.stringify({ g: true }) });
    expect(r).toEqual({ imported: true, prefs: { imported: true, rightWidth: 420, sideOff: {}, grpOff: { g: true } } });
    expect(onDisk(dir)).toEqual({ v: 1, imported: true, rightWidth: 420, sideOff: {}, grpOff: { g: true } });
    // Read again from the file: the list was written before the import, so a restart in between keeps it.
    const dir2 = folder();
    prefs.set({ grpOff: { h: true } });
    prefs.init({ dataDir: path.join(tmp, 'other'), log: () => {} });
    prefs.init({ dataDir: dir2, log: (m) => lines.push(m) });
    expect(prefs.importFound({ rightWidth: '380', grpOff: JSON.stringify({ g: true }) }).prefs).toEqual({
      imported: true,
      rightWidth: 380,
      sideOff: {},
      grpOff: { h: true },
    });
  });

  // divergence: D-036
  it('#190: a reset to the default before the import is kept too: the width stays the default', () => {
    folder();
    prefs.set({ rightWidth: 420 });
    prefs.set({ rightWidth: null });
    expect(prefs.importFound({ rightWidth: '500' }).prefs).toEqual({ imported: true, sideOff: {}, grpOff: {} });
  });

  // divergence: D-036
  it('#190: after the import the list is gone and a second window still gets imported: false', () => {
    const dir = folder();
    prefs.set({ sideOff: { 'D:\\a': true } });
    prefs.importFound({ sideOff: { 'D:\\b': '1' } });
    expect(onDisk(dir)).toEqual({ v: 1, imported: true, sideOff: { 'D:\\a': true }, grpOff: {} });
    expect(prefs.importFound({ rightWidth: '500' })).toEqual({
      imported: false,
      prefs: { imported: true, sideOff: { 'D:\\a': true }, grpOff: {} },
    });
    // After the import prefs:set writes no list: a later change is only a change.
    prefs.set({ rightWidth: 300 });
    expect(onDisk(dir)).toEqual({ v: 1, imported: true, rightWidth: 300, sideOff: { 'D:\\a': true }, grpOff: {} });
  });

  // divergence: D-036
  it('texts that are not values are left out: a width that is not a number, a rail or groups that are not JSON', () => {
    folder();
    expect(prefs.importFound({ rightWidth: 'wide', rail: '{', grpOff: 'x' }).prefs).toEqual({
      imported: true,
      sideOff: {},
      rail: { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' },
      grpOff: {},
    });
  });
});
