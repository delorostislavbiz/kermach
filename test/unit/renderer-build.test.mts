// The Build tests of Migration 05 (docs/plan-migration-05.md §3, docs/renderer-design.md §8.4). The renderer build is
// made by `pnpm run build:daemon` (or `build:renderer`) before the tests, as main's is; this file checks it and stages
// the app code into a temporary folder (build/app-files.mts), the layout the installer ships:
// - the staged app has renderer/dist/project.html and projects.html, and no renderer/next/;
// - every staged page carries its production CSP, and renderer/dist/ holds no devtools code, no dev address, no
//   /node_modules/, no fetch( and no eval (build/renderer-check.cjs, the same check the install smoke runs);
// - the stale check (build/stale-build.cjs staleRenderer) names a missing or old build.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { copyAppCode } from '../../build/app-files.mts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const { staleRenderer, RENDERER_PAGES } = require('../../build/stale-build.cjs') as {
  staleRenderer: (root?: string) => string;
  RENDERER_PAGES: string[];
};

const { CSP, rendererProblems, listFiles } = require('../../build/renderer-check.cjs') as {
  CSP: Record<string, string>;
  rendererProblems: (renderer: string) => string[];
  listFiles: (dir: string) => string[];
};

describe('renderer build (Migration 05 S4)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-renderer-build-'));
  afterAll(() => removeFolder(tmp));

  it('the tree has the build of renderer/next/, not older than its sources', () => {
    expect(staleRenderer(ROOT)).toBe('');
  });

  // It copies the whole app code: 0.4 s as a rule, 10.7 s on a runner with a slow disk (run 49909116218), over the
  // default 5 s. What is checked is the files, not the time.
  it('stages renderer/dist/ with both pages and without renderer/next/', { timeout: 60000 }, () => {
    const app = path.join(tmp, 'app');
    copyAppCode(ROOT, app);
    for (const page of RENDERER_PAGES) expect(fs.existsSync(path.join(app, page)), page).toBe(true);
    expect(fs.existsSync(path.join(app, 'renderer', 'next'))).toBe(false);
    // Beside the pages: what they and the plugins' own windows load as files. The legacy pages are gone (S10).
    expect(fs.readdirSync(path.join(app, 'renderer')).sort()).toEqual([
      'dist',
      'i18n.js',
      'icons.js',
      'plugin-worker.js',
      'theme.css',
      'theme.js',
      'ui-kermach-project.css',
      'ui-kermach-projects.css',
      'ui-kermach.css',
      'ui.css',
    ]);
    // No scheme and no font of a theme that is gone (D-090): the font of the terminal and its signs are the only ones.
    expect(fs.readdirSync(path.join(app, 'fonts')).sort()).toEqual([
      'JetBrainsMonoNLNerdFontPropo-ExtraLight.ttf',
      'KermachSigns-Light.woff2',
    ]);
    expect(fs.readdirSync(path.join(app, 'plugins')).sort()).toEqual([
      'automations',
      'browser',
      'credits',
      'dashboard',
      'files',
      'frame',
      'git',
      'history',
      'limits',
      'markdown',
      'prompts',
      'roadmap',
      'stream',
      'tasks',
      'translate',
    ]);
    // Nor a rule of them in the sheets, the pages and the plugins, which have styles in their code too.
    for (const dir of ['renderer', 'plugins'])
      for (const file of listFiles(path.join(app, dir)).filter((f) => /\.(css|html|js)$/.test(f)))
        expect(fs.readFileSync(path.join(app, dir, file), 'utf8'), `${dir}/${file}`).not.toMatch(
          /data-ui[~|^$*]?=\W{0,2}(studio|deck|glass)/,
        );
    expect(fs.readFileSync(path.join(ROOT, 'THIRD-PARTY-NOTICES.txt'), 'utf8')).not.toContain('plugins/themes');
  });

  it('the staged renderer/ passes the Build check: CSP, no sources, no devtools (build/renderer-check.cjs)', () => {
    expect(rendererProblems(path.join(tmp, 'app', 'renderer'))).toEqual([]);
  });

  it('the staged pages link the CSS of renderer/, unbundled (docs/renderer-design.md §8.2)', () => {
    const dist = path.join(tmp, 'app', 'renderer', 'dist');
    for (const page of Object.keys(CSP)) {
      expect(fs.readFileSync(path.join(dist, page), 'utf8'), page).toMatch(
        /<link rel="stylesheet" href="\.\.\/theme\.css"/,
      );
    }
    expect(listFiles(dist).filter((f) => f.endsWith('.css') && /theme/.test(f))).toEqual([]);
  });

  it('xterm is in the code of the project page at once, not in a lazy chunk, and not in the projects page', () => {
    const dist = path.join(tmp, 'app', 'renderer', 'dist');
    /** The code a page has before `dom-ready`: its scripts and what they import, not what they may import later. */
    const codeOf = (page: string): string => {
      const files = new Set<string>();
      const add = (file: string): void => {
        if (files.has(file)) return;
        files.add(file);
        const text = fs.readFileSync(file, 'utf8');
        for (const [, to] of text.matchAll(/(?:from|import)\s*["'](\.[^"']+\.js)["']/g))
          add(path.join(path.dirname(file), to as string));
      };
      const html = fs.readFileSync(path.join(dist, page), 'utf8');
      // The script of the first picture is no file: the scheme writes it (main/first-look.ts).
      for (const [, src] of html.matchAll(/<script type="module"[^>]* src="([^"]+)"/g))
        add(path.join(dist, src as string));
      expect(files.size, page).toBeGreaterThan(1);
      return [...files].map((f) => fs.readFileSync(f, 'utf8')).join('');
    };
    const XTERM = 'xterm-helper-textarea';
    expect(codeOf('project.html')).toContain(XTERM);
    expect(codeOf('projects.html')).not.toContain(XTERM);
  });

  it('the Build check names each problem', () => {
    const bad = path.join(tmp, 'bad', 'renderer');
    fs.mkdirSync(path.join(bad, 'next'), { recursive: true });
    fs.mkdirSync(path.join(bad, 'dist', 'assets'), { recursive: true });
    const meta = (csp: string) => `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
    const project = CSP['project.html'] ?? '';
    fs.writeFileSync(path.join(bad, 'dist', 'project.html'), meta(project) + meta('default-src *'));
    fs.writeFileSync(path.join(bad, 'dist', 'projects.html'), meta(project));
    fs.writeFileSync(path.join(bad, 'dist', 'assets', 'a.js'), 'import("@effect/ui-devtools"); fetch("x"); eval("1")');
    fs.writeFileSync(path.join(bad, 'dist', 'assets', 'a.js.map'), '{}');
    expect(rendererProblems(bad)).toEqual([
      'renderer/next/ is shipped',
      `project.html: CSP ${JSON.stringify([project, 'default-src *'])}`,
      `projects.html: CSP ${JSON.stringify([project])}`,
      'assets/a.js: ui-devtools',
      'assets/a.js: fetch(',
      'assets/a.js: eval or new Function',
      'assets/a.js.map: a source map',
    ]);
  });

  it('the kit may name the frame of the devtools in its list; the devtools themselves are found beside it', () => {
    const renderer = path.join(tmp, 'devtools', 'renderer');
    const script = path.join(renderer, 'dist', 'a.js');
    fs.mkdirSync(path.dirname(script), { recursive: true });
    const found = (text: string) => {
      fs.writeFileSync(script, text);
      return rendererProblems(renderer).includes('a.js: ui-devtools');
    };
    const from = (file: string) => fs.readFileSync(path.join(ROOT, 'node_modules', file), 'utf8');
    const quoted = String.raw`\"`;
    const kit = from('effect/dist/ui/kit/internal/modal.js').replaceAll(quoted, '"');
    expect(kit).toContain('ui-devtools');
    expect(found(kit)).toBe(false);
    expect(found(kit + from('@effect/ui-devtools/dist/internal/layer.js'))).toBe(true);
    expect(found(kit + 'e.setAttribute("data-effect-ui-devtools","")')).toBe(true);
  });

  it('a call of fetch is found under any object, the prefetch of a query is not one', () => {
    const renderer = path.join(tmp, 'calls', 'renderer');
    const script = path.join(renderer, 'dist', 'a.js');
    fs.mkdirSync(path.dirname(script), { recursive: true });
    const found = (text: string) => {
      fs.writeFileSync(script, text);
      return rendererProblems(renderer).includes('a.js: fetch(');
    };
    for (const call of ['fetch(u)', 'window.fetch(u)', 'a=fetch(u)', 'await fetch (u)'])
      expect(found(call), call).toBe(true);
    for (const other of ['static prefetch(n){}', 'r.prefetch(e)']) expect(found(other), other).toBe(false);
  });

  describe('the stale check', () => {
    /** A tree with renderer/next/ and, if asked, a build of both pages written at `builtAt`. */
    const tree = (name: string, builtAt?: number): string => {
      const root = path.join(tmp, name);
      fs.mkdirSync(path.join(root, 'renderer', 'next', 'src'), { recursive: true });
      fs.writeFileSync(path.join(root, 'renderer', 'next', 'src', 'project.ts'), '');
      if (builtAt !== undefined) {
        fs.mkdirSync(path.join(root, 'renderer', 'dist'), { recursive: true });
        for (const page of RENDERER_PAGES) {
          fs.writeFileSync(path.join(root, page), '');
          fs.utimesSync(path.join(root, page), builtAt / 1000, builtAt / 1000);
        }
      }
      return root;
    };

    it('a tree without renderer/next/ (the installed app) is never stale', () => {
      expect(staleRenderer(path.join(tmp, 'none'))).toBe('');
    });

    it('names a missing page', () => {
      expect(staleRenderer(tree('missing'))).toBe(
        'renderer/dist/project.html is missing: run "pnpm run build:renderer"',
      );
    });

    it('names a source newer than the build, in renderer/next/ or contract/', () => {
      const old = tree('old', Date.now() - 60_000);
      expect(staleRenderer(old)).toBe(
        'renderer/dist is older than renderer/next/src/project.ts: run "pnpm run build:renderer"',
      );
      const fresh = tree('contract', Date.now() + 60_000);
      expect(staleRenderer(fresh)).toBe('');
      fs.mkdirSync(path.join(fresh, 'contract'));
      fs.writeFileSync(path.join(fresh, 'contract', 'bridge.ts'), '');
      fs.utimesSync(path.join(fresh, 'contract', 'bridge.ts'), Date.now() / 1000 + 120, Date.now() / 1000 + 120);
      expect(staleRenderer(fresh)).toBe(
        'renderer/dist is older than contract/bridge.ts: run "pnpm run build:renderer"',
      );
    });
  });
});
