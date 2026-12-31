// The setting `pages` and the switch `--pages` (D-034) do nothing any more (Migration 05 S10, D-069): both windows open
// their new pages, one line of the journal says so to a person who asked for a legacy page, and the key stays in the
// person's settings.json as it is written there. The built modules (dist/main) are run in Node.
// Run `vp pack -F main` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const req = createRequire(import.meta.url);
const settings = req('../../dist/main/settings.js') as typeof import('../../main/settings.ts');
// No Electron: the settings' host (main/adapters/electron/settings.ts) is a stand-in with no pages and no windows, so a
// write of settings.json broadcasts to nobody.
{
  const id = req.resolve('../../dist/main/adapters/electron/settings.js');
  const host = { allPages: () => [], windows: () => [], systemDark: () => false, themeSource: () => 'system' };
  req.cache[id] = { id, filename: id, loaded: true, exports: { host } } as never;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-pages-'));
afterAll(() => removeFolder(tmp));
let n = 0;
/** A data folder with this settings.json (or none), loaded. */
const loaded = (json?: unknown): string => {
  const dir = path.join(tmp, `d${++n}`);
  fs.mkdirSync(dir);
  if (json !== undefined) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(json));
  settings.load(dir);
  return dir;
};
const onDisk = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));

const LEGACY = { projects: 'legacy', project: 'legacy' };
/** What a start of the program with this command line writes when both windows open, the projects window twice. */
const started = (...argv: string[]) => {
  const file = req.resolve('../../dist/main/pages.js');
  delete req.cache[file];
  const pages = req(file) as typeof import('../../main/pages.ts');
  const lines: string[] = [];
  const was = process.argv;
  try {
    process.argv = ['electron', '.', ...argv];
    for (const _window of ['projects', 'project', 'projects']) pages.tellWayBack((m) => lines.push(m));
    return lines;
  } finally {
    process.argv = was;
  }
};

describe('main/pages.ts: the way back to the legacy pages is gone', () => {
  // divergence: D-069
  it('neither window reads a choice: one page each, and nothing of the start is asked for it', () => {
    const src = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'main', f), 'utf8');
    for (const [file, page] of [
      ['project-window.ts', 'pages.NEXT_PAGE.project}'],
      ['projects-window.ts', 'pages.NEXT_PAGE.projects)'],
    ] as const) {
      expect(src(file).split(page), file).toHaveLength(2);
      expect(src(file), file).not.toMatch(/\.loadFile\(/);
      expect(src(file), file).not.toMatch(/pagesKey|index\.html/);
      expect(
        src(file)
          .match(/\bpages\.(?!ts\b)\w+/g)
          ?.filter((m) => m !== 'pages.tellWayBack'),
        file,
      ).toEqual(['pages.NEXT_PAGE']);
    }
  });

  // divergence: D-069
  it('the key pages of settings.json and the switch --pages that asked for a legacy page: one line says they do nothing', () => {
    for (const setting of [undefined, LEGACY, { projects: 'legacy' }, { project: 'legacy' }])
      for (const argv of [
        [],
        ['--pages=legacy'],
        ['--pages=projects:next,project:legacy'],
        ['--pages=project:legacy'],
      ]) {
        loaded(setting && { pages: setting });
        const lines = started(...argv);
        const what = JSON.stringify({ setting, argv });
        const asked = !!setting || argv.length > 0;
        expect(lines, what).toHaveLength(asked ? 1 : 0);
        if (asked) {
          expect(lines[0], what).toContain('страницы окон: старых страниц больше нет');
          expect(lines[0]?.includes('settings.json'), what).toBe(!!setting);
          expect(lines[0]?.includes('--pages'), what).toBe(argv.length > 0);
        }
      }
  });

  // divergence: D-069
  it('a value that asked for no legacy page is silent', () => {
    for (const setting of [
      { projects: 'next', project: 'next' },
      'legacy',
      ['legacy'],
      { dashboard: 'legacy' },
      null,
      1,
    ]) {
      loaded({ pages: setting });
      for (const argv of ['--pages=next', '--pages=new', '--pages=', '--pages=dash:legacy', '--page=legacy'])
        expect(started(argv), JSON.stringify({ setting, argv })).toEqual([]);
    }
  });
});

describe('main/settings.ts: the key pages', () => {
  // divergence: D-069
  it('is no setting of the program: the answers do not have it, whatever the file says', () => {
    for (const json of [undefined, { uiZoom: 110 }, { pages: LEGACY }, { pages: { project: 'next' } }, { pages: 1 }]) {
      loaded(json);
      expect('pages' in settings.get(), JSON.stringify(json)).toBe(false);
    }
  });

  // divergence: D-069
  it('stays in the file as the person wrote it when the program writes its settings', () => {
    for (const value of [
      LEGACY,
      { project: 'legacy' },
      { projects: 'next', project: 'new', dashboard: 1 },
      'next',
      null,
    ]) {
      const dir = loaded({ pages: value });
      expect(settings.set({ termFont: 15 }).termFont).toBe(15);
      expect(onDisk(dir), JSON.stringify(value)).toMatchObject({ termFont: 15 });
      expect(onDisk(dir).pages, JSON.stringify(value)).toEqual(value);
      // The next start reads it again, and writes it again.
      settings.load(dir);
      settings.set({ termFont: 16 });
      expect(onDisk(dir).pages, JSON.stringify(value)).toEqual(value);
    }
  });

  // divergence: D-069
  it('does not pass from one data folder to the next, and does not appear in a file that has none', () => {
    loaded({ pages: LEGACY });
    for (const json of [undefined, { uiZoom: 110 }]) {
      const dir = loaded(json);
      settings.set({ termFont: 15 });
      expect('pages' in onDisk(dir)).toBe(false);
    }
  });

  // divergence: D-034
  it('is dropped from a settings:set patch: a page does not write it, and the file keeps its value', () => {
    const dir = loaded({ pages: { project: 'next' } });
    const after = settings.set({ pages: LEGACY, termFont: 15 });
    expect(after.termFont).toBe(15);
    expect('pages' in after).toBe(false);
    expect(onDisk(dir).pages).toEqual({ project: 'next' });
    const fresh = loaded();
    settings.set({ pages: { projects: 'next' }, termFont: 16 });
    expect('pages' in settings.get()).toBe(false);
    expect('pages' in onDisk(fresh)).toBe(false);
  });
});

// The release notes of 1.3.0 asked a person to edit settings.json by hand, and an editor may save it as «UTF-8 with BOM».
describe('main/settings.ts: settings.json with a byte order mark', () => {
  const BOM = '\uFEFF';
  const own = { v: 1, lang: 'uk', uiZoom: 125, termFont: 22, pages: { projects: 'legacy', project: 'legacy' } };
  /** A data folder with this text as settings.json, loaded. */
  const text = (body: string) => {
    const dir = loaded();
    fs.writeFileSync(path.join(dir, 'settings.json'), body);
    settings.load(dir);
    return dir;
  };

  // divergence: D-067
  it('is read as the same file without the mark: every setting is kept', () => {
    text(JSON.stringify(own));
    const plain = structuredClone(settings.get());
    text(BOM + JSON.stringify(own));
    expect(settings.get()).toEqual(plain);
    expect(settings.get()).toMatchObject({ lang: 'uk', uiZoom: 125, termFont: 22 });
  });

  // divergence: D-067
  it('the next write keeps the settings and leaves the mark out', () => {
    const dir = text(BOM + JSON.stringify(own));
    settings.set({ termFont: 15 });
    expect(onDisk(dir)).toMatchObject({ lang: 'uk', uiZoom: 125, termFont: 15, pages: own.pages });
  });

  // divergence: D-067
  it('the automations of main read the same language from it', () => {
    const { langOf } = req('../../plugins/automations/lang.js') as { langOf: (dir: string) => string };
    expect(langOf(text(BOM + JSON.stringify(own)))).toBe('uk');
  });

  it('one mark only, at the start: a spoiled file is still the defaults', () => {
    for (const bad of [`${BOM}${BOM}{ "uiZoom": 125 }`, `${BOM}{ "uiZoom": 125`, BOM]) {
      text(bad);
      expect(settings.get().uiZoom, JSON.stringify(bad)).toBe(100);
    }
  });
});
