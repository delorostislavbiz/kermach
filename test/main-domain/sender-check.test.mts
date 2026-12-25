// The sender check of main (main/sender.ts, D-032, D-033): a call is answered only from the main frame of one of the two
// pages of the program, renderer/dist/project.html and projects.html, as kermach-app://app/renderer/dist/. Any other file
// of renderer/ (plugin-worker.js, theme.js, a stylesheet) is not a page and gets the refusal; so do foreign addresses, and
// the addresses the legacy pages had. The built module (dist/main) is run with fake events. Run `vp pack -F main` first.
import '../unit/test-names.ts';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const sender = req('../../dist/main/sender.js') as typeof import('../../main/sender.ts');
const renderer = (req('../../dist/main/paths.js') as typeof import('../../main/paths.ts')).TARGETS.renderer;

const lines: string[] = [];
sender.init((m) => lines.push(m));

/** A fake event: a window whose main frame is at `url` (or a subframe, or no frame). */
const event = (url: string | null, kind: 'main' | 'sub' = 'main') => {
  const mainFrame = { url };
  return {
    sender: { mainFrame, getType: () => 'window', id: 5 },
    senderFrame: url === null ? null : kind === 'main' ? mainFrame : { url },
  } as never;
};
const file = (name: string) => pathToFileURL(path.join(renderer, name)).href;
const scheme = (p: string) => `kermach-app://app/renderer/${p}`;
let n = 0;
/** A channel name unseen before: the journal line is said at most once a second per channel and address. */
const ask = (url: string | null, kind: 'main' | 'sub' = 'main') => sender.allowed(event(url, kind), `t:${++n}`);

describe('main/sender.ts allowed()', () => {
  // divergence: D-032
  it('refuses the main frame of any renderer/ file that is not a page (the plugin worker, a script, the styles)', () => {
    for (const p of ['plugin-worker.js', 'theme.js', 'theme.css', 'dist/sub/project.html']) {
      expect(ask(scheme(p)), `scheme ${p}`).toBe(false);
      expect(ask(file(p)), `file ${p}`).toBe(false);
    }
    expect(lines.some((l) => l.includes('не страница программы') && l.includes('plugin-worker.js'))).toBe(true);
  });

  it('refuses the addresses of the legacy pages, which are gone, from file: and from the scheme', () => {
    const from = lines.length;
    for (const url of [
      file('index.html'),
      file('projects.html'),
      scheme('index.html'),
      scheme('projects.html'),
      `${scheme('index.html')}?project=1#x`,
      `${file('projects.html')}#top`,
    ])
      expect(ask(url), url).toBe(false);
    const said = lines.slice(from);
    expect(said).toHaveLength(6);
    for (const l of said) expect(l).toContain('(не страница программы, window 5)');
  });

  it('refuses foreign addresses and a frame that is not the main one, as before', () => {
    expect(ask('data:text/html,<title>foreign</title>')).toBe(false);
    expect(ask('https://example.com/renderer/dist/project.html')).toBe(false);
    expect(ask('kermach-app://app/plugins/x/index.html')).toBe(false);
    expect(ask('kermach-app://app/renderer/../package.json')).toBe(false);
    expect(ask(file('../package.json'))).toBe(false);
    expect(ask(scheme('dist/projects.html'), 'sub')).toBe(false);
    expect(ask(null)).toBe(false);
  });
});

describe('main/sender.ts allowed(): the two pages', () => {
  // divergence: D-033
  it('answers dist/project.html and dist/projects.html from the scheme (with a query or hash)', () => {
    expect(ask(scheme('dist/project.html'))).toBe(true);
    expect(ask(scheme('dist/projects.html'))).toBe(true);
    expect(ask(`${scheme('dist/project.html')}?x=1#y`)).toBe(true);
  });

  // divergence: D-033
  it('refuses every other address of docs/migration-05-spikes.md §1.3, each with a journal line', () => {
    const from = lines.length;
    const refused = [
      // the new pages from file://: their module scripts do not run there
      file('dist/project.html'),
      file('dist/projects.html'),
      // another .html of dist/, a chunk, the sources in renderer/next/
      scheme('dist/workbench.html'),
      scheme('dist/other.html'),
      scheme('dist/assets/project-AbC123.js'),
      scheme('next/project.html'),
      scheme('next/src/project.ts'),
      file('next/projects.html'),
      // files of renderer/ that are not pages
      scheme('plugin-worker.js'),
      scheme('icons.js'),
      // an own plugin's file, another host of the scheme, https:
      'kermach-app://app/own/my-plugin/window.js',
      'kermach-app://other/renderer/dist/project.html',
      'https://example.com/renderer/dist/project.html',
    ];
    for (const url of refused) expect(ask(url), url).toBe(false);
    // a subframe of a new page
    expect(ask(scheme('dist/project.html'), 'sub')).toBe(false);
    expect(lines.length - from).toBe(refused.length + 1);
  });

  // divergence: D-036
  it('nextPage(): only the two new pages from the scheme, the windows prefs:changed goes to', () => {
    expect(sender.nextPage(scheme('dist/project.html'))).toBe(true);
    expect(sender.nextPage(`${scheme('dist/projects.html')}?x=1#y`)).toBe(true);
    for (const url of [
      // the addresses the legacy pages had, as the scheme and as file:
      scheme('index.html'),
      scheme('projects.html'),
      file('index.html'),
      file('projects.html'),
      // the new pages from file://, another .html of dist/, a plugin's own window, a foreign page
      file('dist/project.html'),
      scheme('dist/workbench.html'),
      'kermach-app://app/plugins/automations/window.html',
      'kermach-app://other/renderer/dist/project.html',
      'data:text/html,<p>x</p>',
      '',
    ])
      expect(sender.nextPage(url), url).toBe(false);
  });

  // divergence: D-036
  it('allowedNext(): the four channels of 05 answer only the two pages; the address of a legacy page gets the refusal and a line', () => {
    const from = lines.length;
    const next = (url: string | null, kind: 'main' | 'sub' = 'main') =>
      sender.allowedNext(event(url, kind), `t:${++n}`);
    expect(next(scheme('dist/project.html'))).toBe(true);
    expect(next(`${scheme('dist/projects.html')}?x=1#y`)).toBe(true);
    expect(lines.length - from).toBe(0);
    const refused = [scheme('index.html'), scheme('projects.html'), file('index.html'), file('projects.html')];
    for (const url of refused) expect(next(url), url).toBe(false);
    const said = lines.slice(from);
    expect(said.length).toBe(refused.length);
    for (const l of said) expect(l).toMatch(/^вызов t:\d+ отклонён \(не страница программы, window 5\): /);
    // a foreign page and a subframe keep the reasons of allowed()
    expect(next('https://example.com/renderer/dist/project.html')).toBe(false);
    expect(next(scheme('dist/project.html'), 'sub')).toBe(false);
    expect(lines.slice(-2).map((l) => /\((чужая страница|не главный кадр),/.exec(l)?.[1])).toEqual([
      'чужая страница',
      'не главный кадр',
    ]);
  });
});
