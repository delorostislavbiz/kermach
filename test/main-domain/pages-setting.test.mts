// The setting `pages` and the switch `--pages` (Migration 05 S4, docs/renderer-design.md §4, D-034): which page each
// window loads. The order is the switch, then settings.json, then the channel's default; the setting is absent by
// default, kept from the file, and dropped from a settings:set patch. The built modules (dist/main) are run in Node.
// Run `vp pack -F main` first.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const pages = req('../../dist/main/pages.js') as typeof import('../../main/pages.ts');
const settings = req('../../dist/main/settings.js') as typeof import('../../main/settings.ts');
// No Electron: the settings' host (main/adapters/electron/settings.ts) is a stand-in with no pages and no windows, so a
// write of settings.json broadcasts to nobody.
{
  const id = req.resolve('../../dist/main/adapters/electron/settings.js');
  const host = { allPages: () => [], windows: () => [], systemDark: () => false, themeSource: () => 'system' };
  req.cache[id] = { id, filename: id, loaded: true, exports: { host } } as never;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-pages-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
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

describe('main/pages.ts: the switch --pages', () => {
  // divergence: D-034
  it('takes both windows, or each window, and nothing else', () => {
    expect(pages.parseSwitch(['electron', '.', '--pages=next']).pages).toEqual({ projects: 'next', project: 'next' });
    expect(pages.parseSwitch(['--pages=legacy']).pages).toEqual({ projects: 'legacy', project: 'legacy' });
    expect(pages.parseSwitch(['--pages=projects:next,project:legacy']).pages).toEqual({
      projects: 'next',
      project: 'legacy',
    });
    expect(pages.parseSwitch(['--pages=project:next']).pages).toEqual({ project: 'next' });
    expect(pages.parseSwitch(['--project', 'x']).pages).toBeNull();
    for (const bad of [
      '--pages=',
      '--pages=new',
      '--pages=projects:new',
      '--pages=dash:next',
      '--pages=project:next:x',
    ])
      expect(pages.parseSwitch([bad]), bad).toEqual({ pages: null, bad });
    // The first --pages= counts; `--pages next` (two words) is not the switch.
    expect(pages.parseSwitch(['--pages=next', '--pages=legacy']).pages).toEqual({ projects: 'next', project: 'next' });
    expect(pages.parseSwitch(['--pages', 'next']).pages).toBeNull();
  });

  // divergence: D-034
  it('is one word that does not start with --project, so the app keeps it over its own restart', () => {
    // main/app.ts, the `quit` handler: app.relaunch keeps every argument but `--project <p>` and `--project=<p>`.
    const keep = (argv: string[]) =>
      argv.filter((a, i) => a !== '--project' && argv[i - 1] !== '--project' && !a.startsWith('--project='));
    const argv = ['--pages=projects:next,project:legacy', '--project', 'D:\\p', '--project=D:\\q'];
    expect(keep(argv)).toEqual(['--pages=projects:next,project:legacy']);
    expect(pages.parseSwitch(keep(argv))).toEqual(pages.parseSwitch(argv));
  });
});

describe('main/pages.ts: the choice', () => {
  // divergence: D-034
  it('the channel default: in both channels both windows open the new page (S5, S8, S9)', () => {
    // docs/answers-05-pages-ab.md §3.1 and docs/answers-05-s9.md §3.1: the projects window flipped in channel next at the end
    // of S5, the project window after the close of S8. Stable flips in S9, both windows in one release (the owners, 23.12).
    const none = { switch: null, setting: undefined };
    for (const win of ['projects', 'project'] as const) {
      expect(pages.pick(win, { ...none, channel: 'next' }), win).toBe('next');
      expect(pages.pick(win, { ...none, channel: 'stable' }), win).toBe('next');
    }
    expect(pages.DEFAULTS).toEqual({
      next: { projects: 'next', project: 'next' },
      stable: { projects: 'next', project: 'next' },
    });
  });

  // divergence: D-034
  it.each(['next', 'stable'] as const)(
    'the way back in channel %s: the switch or the setting of legacy keeps the legacy page, for each window',
    (channel) => {
      for (const win of ['projects', 'project'] as const) {
        const other = win === 'project' ? 'projects' : 'project';
        const back = { [win]: 'legacy' as const };
        for (const from of [
          { switch: back, setting: undefined },
          { switch: null, setting: back },
          { switch: back, setting: { [win]: 'next' as const } },
          { switch: pages.parseSwitch(['--pages=legacy']).pages, setting: undefined },
        ])
          expect(pages.pick(win, { ...from, channel }), `${win}: ${JSON.stringify(from)}`).toBe('legacy');
        // Only the window that is named goes back.
        expect(pages.pick(other, { switch: null, setting: back, channel }), other).toBe('next');
      }
    },
  );

  // divergence: D-034
  it('goes switch, then settings.json, then the channel default (the defaults are the test above)', () => {
    const setting = { projects: 'legacy' as const };
    expect(pages.pick('projects', { switch: null, setting, channel: 'stable' })).toBe('legacy');
    expect(pages.pick('project', { switch: null, setting, channel: 'stable' })).toBe('next');
    expect(pages.pick('projects', { switch: { projects: 'next' }, setting, channel: 'next' })).toBe('next');
    expect(
      pages.pick('project', { switch: { projects: 'next' }, setting: { project: 'legacy' }, channel: 'next' }),
    ).toBe('legacy');
  });

  // divergence: D-034
  it('reads the switch of the launch once: a later argv (a second launch) does not change it', () => {
    loaded({ pages: { project: 'legacy' } });
    const before = pages.chosen();
    const argv = process.argv;
    try {
      process.argv = [...argv, '--pages=next'];
      expect(pages.chosen()).toEqual(before);
    } finally {
      process.argv = argv;
    }
    // The test's own argv has no --pages: the file decides the project window, the default the projects window.
    expect(before).toEqual({ projects: 'next', project: 'legacy' });
  });
});

describe('main/settings.ts: the key pages', () => {
  // divergence: D-034
  it('is absent by default: a fresh data folder and settings.json without it stay as they were', () => {
    loaded();
    expect('pages' in settings.get()).toBe(false);
    const dir = loaded({ uiZoom: 110 });
    expect('pages' in settings.get()).toBe(false);
    settings.set({ termFont: 15 });
    expect('pages' in onDisk(dir)).toBe(false);
  });

  // divergence: D-034
  it('keeps a valid value from settings.json, cleaned, and drops one that is not', () => {
    loaded({ pages: { projects: 'next', project: 'legacy' } });
    expect(settings.get().pages).toEqual({ projects: 'next', project: 'legacy' });
    loaded({ pages: { projects: 'next', project: 'new', dashboard: 'next' } });
    expect(settings.get().pages).toEqual({ projects: 'next' });
    for (const bad of ['next', ['next'], { project: 1 }, null]) {
      loaded({ pages: bad });
      expect('pages' in settings.get(), JSON.stringify(bad)).toBe(false);
    }
  });

  // divergence: D-034
  it('is dropped from a settings:set patch: a page cannot flip itself, and the file keeps its value', () => {
    const dir = loaded({ pages: { project: 'next' } });
    const after = settings.set({ pages: { projects: 'next', project: 'legacy' }, termFont: 15 });
    expect(after.termFont).toBe(15);
    expect(after.pages).toEqual({ project: 'next' });
    expect(onDisk(dir).pages).toEqual({ project: 'next' });
    const fresh = loaded();
    settings.set({ pages: { projects: 'next' }, termFont: 16 });
    expect('pages' in settings.get()).toBe(false);
    expect('pages' in onDisk(fresh)).toBe(false);
  });
});

// The way back of the release notes asks a person to edit settings.json by hand, and an editor may save it as «UTF-8 with BOM».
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
  it('is read as the same file without the mark: every setting is kept and the way back works', () => {
    text(JSON.stringify(own));
    const plain = structuredClone(settings.get());
    text(BOM + JSON.stringify(own));
    expect(settings.get()).toEqual(plain);
    expect(settings.get()).toMatchObject({ lang: 'uk', uiZoom: 125, termFont: 22, pages: own.pages });
    for (const win of ['projects', 'project'] as const)
      expect(pages.pick(win, { switch: null, setting: settings.get().pages, channel: 'next' }), win).toBe('legacy');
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
