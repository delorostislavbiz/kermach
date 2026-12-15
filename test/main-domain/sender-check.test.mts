// The sender check of main (main/sender.ts, D-032): a call is answered only from the main frame of a legacy page of
// the program, renderer/index.html or renderer/projects.html, as a file: or as kermach-app://app/renderer/. Any other file
// of renderer/ (plugin-worker.js, project-page.js, a stylesheet) is not a page and gets the refusal; so do foreign
// addresses. The built module (dist/main) is run with fake events. Run `vp pack -F main` first.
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
  it('refuses the main frame of any renderer/ file that is not a legacy page (the plugin worker, the page code, the styles)', () => {
    for (const p of [
      'plugin-worker.js',
      'project-page.js',
      'projects-page.js',
      'theme.css',
      'terminal.js',
      'sub/index.html',
    ]) {
      expect(ask(scheme(p)), `scheme ${p}`).toBe(false);
      expect(ask(file(p)), `file ${p}`).toBe(false);
    }
    expect(lines.some((l) => l.includes('не страница программы') && l.includes('plugin-worker.js'))).toBe(true);
  });

  // divergence: D-032
  it('still answers the legacy pages, index.html and projects.html, from file: and from the scheme (with a query or hash)', () => {
    expect(ask(file('index.html'))).toBe(true);
    expect(ask(file('projects.html'))).toBe(true);
    expect(ask(scheme('index.html'))).toBe(true);
    expect(ask(scheme('projects.html'))).toBe(true);
    expect(ask(`${scheme('index.html')}?project=1#x`)).toBe(true);
    expect(ask(`${file('projects.html')}#top`)).toBe(true);
  });

  it('refuses foreign addresses and a frame that is not the main one, as before', () => {
    expect(ask('data:text/html,<title>foreign</title>')).toBe(false);
    expect(ask('https://example.com/renderer/index.html')).toBe(false);
    expect(ask('kermach-app://app/plugins/x/index.html')).toBe(false);
    expect(ask('kermach-app://app/renderer/../package.json')).toBe(false);
    expect(ask(file('../package.json'))).toBe(false);
    expect(ask(file('index.html'), 'sub')).toBe(false);
    expect(ask(null)).toBe(false);
  });
});
