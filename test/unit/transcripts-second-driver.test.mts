// The second driver of the transcripts (docs/renderer-design.md §7): the same sessions on the new pages. Here is the
// device, without Electron: the names of the new windows, the divergences of one kind of page, the fold of the first
// read, the twins, the switch, the testid helpers.
import { describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const { pageName } = req('../transcripts/page-name.cjs');
const { adjusted } = req('../transcripts/replay.cjs');

const launch = (index: number) => ({ k: 'launch', index, code: 0 });
const step = (name: string) => ({ k: 'step', name });
const ipc = (win: string, ch: string, args: unknown[], answer: unknown, kind = 'invoke') => ({
  k: 'ipc',
  win,
  ch,
  kind,
  args,
  answer,
});

describe('second driver: the names of the windows', () => {
  const name = (url: string, title = 'alpha — Kermach', type = 'window') =>
    pageName({ type, url, title, projectOf: (t: string) => (t === 'alpha — Kermach' ? 'p1' : '') });
  it('a new page has the name of the legacy page it replaces', () => {
    expect(name('kermach-app://app/renderer/dist/projects.html')).toBe('projects');
    expect(name('kermach-app://app/renderer/dist/project.html')).toBe('project:p1');
    expect(name('kermach-app://app/renderer/dist/project.html', 'no such project')).toBe('blank');
  });
  it('the legacy names stay', () => {
    expect(name('file:///C:/app/renderer/projects.html?a=1')).toBe('projects');
    expect(name('kermach-app://app/renderer/index.html#x')).toBe('project:p1');
    expect(name('')).toBe('project:p1');
    expect(name('', 'Kermach')).toBe('blank');
    expect(name('data:text/html,x')).toBe('foreign');
    expect(name('https://example.invalid/', '', 'webview')).toBe('guest');
    expect(name('file:///C:/app/main/legacy-storage.html')).toBe('legacy-storage');
    expect(name('file:///C:/app/plugins/tasks/page.html')).toBe('plugin:tasks');
    expect(name('file:///C:/app/renderer/other.html')).toBe('page:other.html');
  });
});

describe('second driver: a divergence of one kind of page', () => {
  const base = [launch(0), step('open'), ipc('projects', 'settings:get', [], { a: 1 })];
  const added = ipc('projects', 'settings:first', [], {});
  const on = (entry: object, pages?: string) =>
    adjusted('s', base, [], [{ id: 'D-036', session: 's', launch: 0, step: 'open', ...entry }], pages);
  it('"pages": "next" is not applied to a run on the legacy pages', () => {
    expect(on({ add: added, pages: 'next' })).toEqual(base);
    expect(on({ add: added, pages: 'next' }, 'legacy')).toEqual(base);
    // Nor is it refused there as an entry that does nothing.
    expect(on({ win: 'projects', drop: 'no:such', pages: 'next' })).toEqual(base);
    expect(on({ relog: { from: 'x', to: 'y' }, pages: 'next' })).toEqual(base);
    expect(on({ ch: 'settings:get', answer: { a: 2 }, pages: 'next' })).toEqual(base);
  });
  it('it is applied to a run on the new pages, and "pages": "legacy" is not', () => {
    expect(on({ add: added, pages: 'next' }, 'next')).toEqual([...base, added]);
    expect(on({ add: added, pages: 'legacy' }, 'next')).toEqual(base);
    expect(on({ add: added, pages: 'legacy' })).toEqual([...base, added]);
    expect(() => on({ win: 'projects', drop: 'no:such', pages: 'next' }, 'next')).toThrow(/takes away nothing/);
  });
  it('an entry without "pages" is applied to both', () => {
    expect(on({ add: added })).toEqual([...base, added]);
    expect(on({ add: added }, 'next')).toEqual([...base, added]);
  });
  it('another value of "pages" is refused, in any session', () => {
    expect(() => on({ session: 'other', add: added, pages: 'new' })).toThrow(/pages/);
  });
});
