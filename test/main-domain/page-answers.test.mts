// The answers that 05's pages read, from main's real handlers, decoded with the contract (docs/answers-05-s2.md §2,
// the owners' answers to «What the type does not check»). The handlers' types say what they answer; a value that comes
// from a file (themes.json, settings.json) is not checked by a type, so these answers are decoded here:
// - projects:create, the error member with `field` (the name, the folder);
// - each part of settings:first (the version, the dictionary, the schemes, the look, the icons) and settings:set, with
//   Termius Dark and a Themes scheme of the built-in plugin, and with a theme of the program;
// - project:info and a rail row of projects:rail with and without `image`.
// The stand is test/main-domain/projects-window-harness.ts: a temporary data folder, no window.
import '../unit/test-names.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { fromProjectsWindow, misfit, serveProjectsWindow } from './projects-window-harness.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-page-answers-'));
// A scheme of the built-in Themes plugin (plugins/themes/themes.json), other than termius-dark (main/settings.ts).
const SCHEME = 'github-dark-default';

let stand: Awaited<ReturnType<typeof serveProjectsWindow>>;
const e = () => fromProjectsWindow();
/** One part of the first read, as the page gets it; the whole answer is decoded with the contract. */
const part = async (name: string): Promise<any> => {
  const a = (await stand.call('settings:first', e(), { parts: [name] })) as Record<string, unknown>;
  expect(misfit('settings:first', a)).toBe('');
  expect(Object.keys(a)).toEqual([name]);
  return a[name];
};

beforeAll(async () => {
  stand = await serveProjectsWindow({ dataDir: path.join(root, 'data'), projects: [] });
});

afterAll(() => {
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('projects:create: the error member with the field', () => {
  it('an empty name answers { field: "name", error }', async () => {
    const a = await stand.call('projects:create', e(), {
      dir: path.join(root, 'new'),
      name: '',
      git: false,
      preset: '',
    });
    expect(a).toMatchObject({ field: 'name' });
    expect(misfit('projects:create', a)).toBe('');
  });
  it('a folder that has files answers { field: "dir", error }', async () => {
    const busy = path.join(root, 'busy');
    fs.mkdirSync(busy, { recursive: true });
    fs.writeFileSync(path.join(busy, 'a.txt'), 'a\n');
    const a = await stand.call('projects:create', e(), { dir: busy, name: 'alpha', git: false, preset: '' });
    expect(a).toMatchObject({ field: 'dir' });
    expect(misfit('projects:create', a)).toBe('');
  });
});

describe('the parts of settings:first', () => {
  it('version is the version of package.json', async () => {
    expect(await part('version')).toBe(
      JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')).version,
    );
  });
  it('tabIcons is an empty list in a new data folder', async () => {
    expect(await part('tabIcons')).toEqual([]);
  });
  // divergence: D-037
  it('dict is the dictionary of the language, ru.json under Russian', async () => {
    const of = (lang: string) =>
      JSON.parse(
        fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'plugins', 'translate', `${lang}.json`), 'utf8'),
      );
    for (const lang of ['', 'uk', '']) {
      await stand.call('settings:set', e(), { lang });
      expect(await part('dict')).toEqual({ lang: lang || 'ru', dict: of(lang || 'ru') });
    }
  });
  it('schemes lists the schemes of the built-in Themes plugin', async () => {
    const a = (await part('schemes')) as Array<{ id: string }>;
    expect(a.map((s) => s.id)).toContain(SCHEME);
  });
});

describe('settings:set and the look of settings:first', () => {
  it('Termius Dark with a Themes scheme: the look has `ui` and `vars` and no `list`, and fits the contract', async () => {
    const s = await stand.call('settings:set', e(), { ui: 'termius', theme: SCHEME, plugins: { themes: true } });
    expect(misfit('settings:set', s)).toBe('');
    const look = (await part('look')) as Record<string, unknown> | null;
    expect(look).toMatchObject({ id: SCHEME, ui: 'termius' });
    expect(look && 'list' in look).toBe(false);
  });
  it('a theme of the program: the full look, and it fits the contract', async () => {
    const s = await stand.call('settings:set', e(), { ui: 'kermach', appearance: 'dark' });
    expect(misfit('settings:set', s)).toBe('');
    const look = await part('look');
    expect(look).toMatchObject({ ui: 'kermach', kind: 'dark', list: [] });
  });
  it('Termius Dark without a scheme: null', async () => {
    await stand.call('settings:set', e(), { ui: 'termius', theme: '' });
    const look = await part('look');
    expect(look).toBeNull();
  });
  it('the Telegram state of a telegramOp fits the contract', async () => {
    const a = await stand.call('settings:set', e(), { telegramOp: { op: 'get' } });
    expect(a).toMatchObject({ has: false });
    expect(misfit('settings:set', a)).toBe('');
  });
});

describe('image in project:info and in a rail row', () => {
  // main/project-window.ts and main/app.ts give `image: p.image`: the key is there, with undefined when the project has
  // no picture (Electron's structured clone keeps it).
  const info = { id: 'p', name: 'p', path: 'C:\\p', color: '#888888', icon: '' };
  const row = {
    id: 'p',
    name: 'p',
    color: '#888888',
    icon: '',
    open: true,
    openedAt: '',
    pinned: false,
    place: 0,
    tabs: 0,
    waiting: 0,
    working: 0,
  };
  it('project:info decodes with a picture, with undefined and without the key', () => {
    for (const image of ['data:image/png;base64,AA==', undefined])
      expect(misfit('project:info', { ...info, image })).toBe('');
    expect(misfit('project:info', info)).toBe('');
    expect(misfit('project:info', { ...info, image: 7 })).not.toBe('');
  });
  it('a rail row decodes with a picture, with undefined and without the key', () => {
    for (const image of ['data:image/png;base64,AA==', undefined])
      expect(misfit('projects:rail', { current: 'p', projects: [{ ...row, image }] })).toBe('');
    expect(misfit('projects:rail', { current: 'p', projects: [row] })).toBe('');
  });
});
