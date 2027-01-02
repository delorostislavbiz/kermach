// What the person has set, and what the Roadmap keeps of its cards, is not lost (main/settings.ts, the build as the app
// loads it): a write that fails, a value that cannot be kept, a state that has grown too big, a folder of an older version.
// Electron is stood in, the files are real.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vite-plus/test';
// Stands Electron in before main is loaded.
import './projects-window-harness.ts';

const settings = createRequire(import.meta.url)(
  '../../dist/main/settings.js',
) as typeof import('../../main/settings.ts');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-settings-kept-')));
let count = 0;
let dir = '';
beforeEach(() => {
  dir = path.join(work, `d${++count}`);
  fs.mkdirSync(dir);
});
afterAll(() => {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const inDir = (...names: string[]) => path.join(dir, ...names);
const write = (file: string, what: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(what));
};
const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const bag = (id: string) => settings.pluginSettingsOf(id) as any;
const setBag = (id: string, value: unknown) => {
  settings.set({ pluginSettings: { [id]: value } });
  return settings.refusalOf(id);
};

describe('the settings', () => {
  it('a write that fails leaves the file as it was, and the next one goes', () => {
    settings.load(dir);
    settings.set({ termFont: 20 });
    // The disk does not take the new file.
    fs.mkdirSync(inDir('settings.json.tmp'));
    settings.set({ termFont: 21 });
    expect(read(inDir('settings.json')).termFont).toBe(20);
    fs.rmdirSync(inDir('settings.json.tmp'));
    settings.set({ sound: false });
    expect(read(inDir('settings.json'))).toMatchObject({ termFont: 21, sound: false });
  });

  const loop: Record<string, unknown> = {};
  loop.self = loop;
  it.each([
    ['an object that holds itself', loop],
    ['a list', [1]],
    ['a number', 5],
    ['a text', 'a'],
    ['a number JSON has no word for', { n: 1n }],
  ])('of a plugin stay when it sends %s, and it is told', (_what, value) => {
    settings.load(dir);
    expect(setBag('demo', { step: 1 })).toBe('');
    expect(setBag('demo', value)).not.toBe('');
    expect(bag('demo')).toEqual({ step: 1 });
    expect(read(inDir('settings.json')).pluginSettings.demo).toEqual({ step: 1 });
    expect(setBag('demo', null)).toBe('');
    expect(bag('demo')).toBeUndefined();
  });

  it('of a version without the folders are read whole, and the folders are taken from the projects', () => {
    const runs = { shop: { t1: { sid: 's1', started: 1 }, t2: { sid: 's2', started: 2 } } };
    const state = inDir('plugins-data', 'roadmap', 'run-state.json');
    const [inbox, shop] = [inDir('work', '_дела'), inDir('work', 'shop')];
    write(state, { v: 1, runs });
    write(inDir('projects.json'), { projects: [{ path: inbox }, { path: shop }] });
    write(inDir('settings.json'), { v: 1, termFont: 18, sound: false, pluginSettings: { roadmap: { pick: 'x' } } });
    expect(settings.load(dir)).toMatchObject({ termFont: 18, sound: false });
    expect(bag('roadmap')).toEqual({ pick: 'x', runs });
    expect(read(state).runs).toEqual(runs);
    expect(read(inDir('settings.json'))).toMatchObject({
      termFont: 18,
      sound: false,
      inboxDir: inbox,
      projectsBase: inDir('work'),
      pluginSettings: { roadmap: { pick: 'x' } },
    });
  });
});

describe('the state of the cards that has grown too big', () => {
  /** A launch record of 100 000 characters; the limit is 2 MB. */
  const rec = (n: number) => ({ sid: `s${n}`, started: n, pad: 'x'.repeat(100_000) });
  const cards = () => Object.keys(bag('roadmap').runs.shop);
  const keep = (ids: string[], more: object = {}) => {
    const { shop } = bag('roadmap').runs;
    const left = Object.fromEntries(ids.filter((id) => shop[id]).map((id) => [id, shop[id]]));
    return setBag('roadmap', { ...bag('roadmap'), runs: { shop: { ...left, ...more } } });
  };

  it('can be made smaller card by card, the rest stays, and then a new card is kept again', () => {
    const all = Array.from({ length: 23 }, (_, i) => `t${i + 1}`);
    write(inDir('plugins-data', 'roadmap', 'run-state.json'), {
      v: 1,
      runs: { shop: Object.fromEntries(all.map((id, i) => [id, rec(i)])) },
    });
    settings.load(dir);
    expect(keep(all, { t99: rec(99) })).not.toBe('');
    expect(cards()).toEqual(all);
    for (const from of [1, 2, 3, 4, 5]) {
      expect(keep(all.slice(from))).toBe('');
      expect(cards()).toEqual(all.slice(from));
    }
    expect(keep(all.slice(5), { t99: rec(99) })).toBe('');
    // What the person has chosen has a limit of its own, also when the state gets smaller.
    const { runs } = bag('roadmap');
    expect(setBag('roadmap', { runs: { shop: { t99: runs.shop.t99 } }, note: 'y'.repeat(70_000) })).not.toBe('');
    expect(bag('roadmap')).toEqual({ runs });
    // The next start of the program.
    settings.load(dir);
    expect(cards()).toEqual([...all.slice(5), 't99']);
  });
});
