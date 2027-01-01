// The workbench of the new pages (Migration 05 S4, docs/plan-migration-05.md §2.10, docs/renderer-design.md §8.3): its
// config and its page, read as files. The workbench itself is run by a probe (the report names it); this test holds
// what must not drift: loopback only, the ports, dispatch off, the dev CSP, never in the build.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Effect } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { lookAtom } from '../../renderer/next/src/shared/look.ts';
import { SettingsWindowCases } from '../../renderer/next/src/shared/settings/settings.cases.ts';
import { casePage, lookOf, themeOf } from '../../renderer/next/src/workbench-theme.ts';
import { portOf, workbenchCsp } from '../../renderer/next/vite.dev.ports.mts';
import { LOOKS } from './legacy-page.mts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const NEXT = path.join(ROOT, 'renderer', 'next');
const read = (f: string) => fs.readFileSync(path.join(NEXT, f), 'utf8');
const { CSP } = createRequire(import.meta.url)('../../build/renderer-check.cjs') as { CSP: Record<string, string> };
const cspOf = (html: string) =>
  [...html.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/gi)].map((m) => m[1]);
const DEV_CONNECT = "connect-src 'self' ws://127.0.0.1:5174 http://127.0.0.1:4774 ws://127.0.0.1:4774";

describe('the workbench (plan §2.10)', () => {
  it("its page has the project page's production CSP with only the loopback sockets in connect-src", () => {
    const want = (CSP['project.html'] as string).replace("connect-src 'none'", DEV_CONNECT);
    expect(cspOf(read('workbench.html'))).toEqual([want]);
  });

  it('serves on 127.0.0.1 with a strict port, dispatch off, the Cases of src/**/*.cases.ts', () => {
    const cfg = read('vite.dev.config.ts');
    expect(cfg).toMatch(/host: '127\.0\.0\.1', port, strictPort: true/);
    expect(cfg).toMatch(/dispatch: false/);
    // The setup is the theme and its switch: without it a Case has no `data-ui`.
    expect(cfg).toContain("workbench: { setup: '/src/workbench-setup.ts', cases: '/src/**/*.cases.ts' }");
  });

  it('is never built: the build has only the two pages and no devtools', () => {
    const build = read('vite.config.ts');
    expect(build).not.toMatch(/from '[^']*ui-devtools[^']*'|here\('workbench\.html'\)/);
    expect(build).toMatch(/input: \{ project: here\('project\.html'\), projects: here\('projects\.html'\) \}/);
  });

  it('runs over the fake bridge, and the pages never import the workbench or the fake', () => {
    expect(read('src/workbench.ts')).toContain(
      "start('Projects', (root, fallback) => BrowserHost.mountEffect(ProjectsFrame, {}, root, { fallback }), fake.layer);",
    );
    for (const f of ['src/project.ts', 'src/projects.ts', 'src/mount.ts', 'src/frame.ts', 'src/first-read.ts'])
      expect(read(f), f).not.toMatch(/from '[^']*(workbench|fake|ui-devtools)[^']*'/);
  });
});

describe('the ports of the development tools', () => {
  const TOOLS = [
    ['workbench', 'KERMACH_WORKBENCH_PORT', 5174],
    ['workbenchDevtools', 'KERMACH_WORKBENCH_DEVTOOLS_PORT', 4774],
    ['devDevtools', 'KERMACH_DEV_DEVTOOLS_PORT', 4775],
  ] as const;

  it('are the usual ones when nothing is set, and each is set by its own variable', () => {
    const others = Object.fromEntries(TOOLS.map(([, name], i) => [name, String(6001 + i)]));
    for (const [i, [tool, name, usual]] of TOOLS.entries()) {
      expect(portOf(tool, {}), tool).toBe(usual);
      expect(portOf(tool, { [name]: '' }), tool).toBe(usual);
      expect(portOf(tool, others), tool).toBe(6001 + i);
      expect(portOf(tool, { ...others, [name]: undefined }), tool).toBe(usual);
    }
  });

  it('refuse what is not a port, with the name of the variable', () => {
    for (const bad of ['0', '65536', '-1', '80.5', '0x50', ' 80', 'abc', "1; script-src 'unsafe-eval'"])
      expect(() => portOf('workbench', { KERMACH_WORKBENCH_PORT: bad }), bad).toThrow(/^KERMACH_WORKBENCH_PORT=/);
    expect(portOf('workbench', { KERMACH_WORKBENCH_PORT: '65535' })).toBe(65535);
  });

  it('are in the CSP of both workbench pages as they are set, and nothing else of a page changes', () => {
    const other = "connect-src 'self' ws://127.0.0.1:6001 http://127.0.0.1:6002 ws://127.0.0.1:6002";
    for (const f of ['workbench.html', 'workbench-project.html']) {
      const html = read(f);
      expect(workbenchCsp(5174, 4774).transformIndexHtml.handler(html), f).toBe(html);
      const served = workbenchCsp(6001, 6002).transformIndexHtml.handler(html);
      const want = (CSP['project.html'] as string).replace("connect-src 'none'", other);
      expect(cspOf(served), f).toEqual([want]);
      expect(served.replace(other, DEV_CONNECT), f).toBe(html);
    }
    expect(workbenchCsp(6001, 6002).transformIndexHtml.handler(BARE)).toBe(BARE);
  });

  it('are what the tools are started with', () => {
    const cfg = read('vite.dev.config.ts');
    expect(cfg).toContain("const port = portOf('workbench', process.env);");
    expect(cfg).toContain("const devtools = portOf('workbenchDevtools', process.env);");
    expect(cfg).toContain('workbenchCsp(port, devtools),');
    expect(cfg).toMatch(/DevToolsVite\.plugin\(\{\s*port: devtools,/);
    expect(fs.readFileSync(path.join(ROOT, 'scripts', 'dev.mjs'), 'utf8')).toContain(
      "devtools: { port: portOf('devDevtools', process.env) },",
    );
    expect(read('vite.config.ts')).not.toContain('vite.dev.ports');
  });
});

describe('the theme of the workbench', () => {
  it('is the one the address names, with the look main gives; Termius Dark without a name or with an unknown one', () => {
    const of = (search: string) => lookOf(themeOf(search));
    const main = Object.fromEntries(LOOKS);
    expect(of('?theme=light')).toEqual(main['kermach light']);
    expect(of('?bare&theme=dark')).toEqual(main['kermach dark']);
    for (const search of ['', '?theme=termius', '?theme=studio', '?theme=toString'])
      expect(of(search), search).toBeNull();
  });

  it('is in the registry of a Case too: what a component paints by value has the colours of the same theme', async () => {
    const light = lookOf('light');
    const read = Effect.map(AtomRegistry.AtomRegistry, (registry) => registry.get(lookAtom));
    expect(await Effect.runPromise(read.pipe(Effect.provide(casePage(makeFake().layer, light))))).toEqual(light);
  });
});

// The look of the workbench: the sheets of the built pages, in their order, and the files they reference. The order is
// read from the built pages' own heads here, not from the dev config, so that the two cannot drift together.
/** The page without its comments: a comment may name a tag (projects.html names a `<style>`). */
const uncommented = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
/** The sheets of a page in their order: the `<link rel="stylesheet">`s and the `@import`s of its `<style>`s. */
const sheetsOf = (html: string): string[] =>
  [...uncommented(html).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)].flatMap(
    (m) =>
      m[0].startsWith('<link')
        ? [/\bhref="([^"]*)"/.exec(m[0])?.[1] ?? '?']
        : [...(m[1] ?? '').matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?/g)].map((i) => i[1] as string),
  );
/** A sheet as the address the browser asks for from a page at `at`; a bare name (a package) stays as it is. */
const addressOf = (spec: string, at: string) =>
  /^(\.{1,2}\/|\/)/.test(spec) ? new URL(spec, `http://h${at}`).pathname : spec;
const BUILT = { projects: 'projects.html', project: 'project.html' } as const;
/** The page whose look the cases of a folder of src/ take: a shared component is drawn as on the project page. */
const PAGE_OF_FOLDER: Record<string, keyof typeof BUILT> = {
  projects: 'projects',
  project: 'project',
  shared: 'project',
};
const casesFiles = (dir = path.join(NEXT, 'src')): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? casesFiles(path.join(dir, e.name))
        : e.name.endsWith('.cases.ts')
          ? [path.join(dir, e.name)]
          : [],
    );
const DEV_SHEETS = '../../renderer/next/vite.dev.sheets.ts';
/** The `<style>`s with rules, not only `@import`s, and the `<body>` tag after the head: a comment of a rule names the tag too. */
const own = (html: string) => [
  ...[...uncommented(html).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => (m[1] ?? '').trim())
    .filter((s) => !/^(@import[^;]*;\s*)+$/.test(s)),
  /<\/head>\s*(<body\b[^>]*>)/.exec(html)?.[1],
];
/**
 * The own rules and `<body>` of a page as a Case needs them: a Case is mounted into #root, not #app, and its page is never
 * marked ready, so the rule that hides the page until then is left out. Only the frame of a page is laid out as the page is:
 * the root of any other Case is an element the sheets lay out themselves (a dialog, a section of "Settings").
 */
const ownOfCase = (html: string, frame: boolean) =>
  own(html).map((s) =>
    s?.startsWith('<body')
      ? s
      : s
          ?.replace(/html:not\(\[data-ready\]\) body \{\s*visibility: hidden;\s*\}\s*/, '')
          .replace(/#app,\s*#app > \*/, frame ? '$&' : '#app')
          .replace(/#app\b/g, '#root'),
  );
/** The page the plugin of @effect/ui-devtools serves for a Case: no sheet of its own. */
const BARE =
  '<!doctype html>\n<html>\n<head><meta charset="utf-8"><title>Workbench</title></head>\n<body><div id="root"></div><script type="module" src="/@effect-ui/workbench"></script></body>\n</html>\n';
type Dev = { casesPage(html: string, url: string): string };
/** The elements around #root in the page of a Case, from the outside: the class and the style of each. */
const aroundRoot = (html: string): string[][] => {
  const before = /<body\b[^>]*>([\s\S]*?)<div id="root">/.exec(html)?.[1] ?? '';
  const open: string[][] = [];
  for (const [tag] of before.matchAll(/<\/?div\b[^>]*>/g))
    if (tag.startsWith('</')) open.pop();
    else open.push([/class="([^"]*)"/.exec(tag)?.[1] ?? '', /style="([^"]*)"/.exec(tag)?.[1] ?? '']);
  return open;
};

describe('the look of the workbench: the sheets of the built pages', () => {
  it('workbench.html has the sheets of projects.html, in the same order', () => {
    expect(sheetsOf(read('projects.html'))).toEqual(['../theme.css', './src/projects/page.css', '../ui.css']);
    expect(sheetsOf(read('workbench.html'))).toEqual(sheetsOf(read('projects.html')));
  });

  it('workbench-project.html, the project page over the fake bridge, has the sheets of project.html and the dev CSP', () => {
    expect(sheetsOf(read('project.html'))).toEqual([
      '@xterm/xterm/css/xterm.css',
      '../theme.css',
      './src/project/page.css',
      '../ui.css',
    ]);
    expect(fs.existsSync(path.join(NEXT, 'workbench-project.html'))).toBe(true);
    expect(sheetsOf(read('workbench-project.html'))).toEqual(sheetsOf(read('project.html')));
    const want = (CSP['project.html'] as string).replace("connect-src 'none'", DEV_CONNECT);
    expect(cspOf(read('workbench-project.html'))).toEqual([want]);
    expect(read('workbench-project.html')).toContain(
      '<script type="module" src="./src/workbench-project.ts"></script>',
    );
  });

  it("each workbench page has its page's own rules and <body> as they are: the sheets lay out the children of <body>", () => {
    expect(own(read('projects.html'))[0]).toMatch(/#app > \*/);
    expect(own(read('projects.html')).at(-1)).toBe('<body class="projwin">');
    expect(own(read('workbench.html'))).toEqual(own(read('projects.html')));
    expect(fs.existsSync(path.join(NEXT, 'workbench-project.html'))).toBe(true);
    expect(own(read('workbench-project.html'))).toEqual(own(read('project.html')));
  });

  // It loads every module of Cases: under the load of the whole suite that takes more than the 5 s of a test.
  it(
    "every Case at /__workbench/<Component>/<key> has the sheets of its page in the same order, and the page's own rules and <body>",
    { timeout: 60000 },
    async () => {
      const { Case } = await import('effect/ui/testing');
      const dev = (await import(DEV_SHEETS)) as Dev;
      const bare = BARE;
      let count = 0;
      const noLayer = new Set<string>();
      for (const file of casesFiles()) {
        const folder = path.relative(path.join(NEXT, 'src'), file).split(path.sep)[0] as string;
        const ofFolder = PAGE_OF_FOLDER[folder] as keyof typeof BUILT;
        expect(ofFolder, file).toBeDefined();
        const names = new Map<string, keyof typeof BUILT>();
        const collect = (v: unknown, depth: number): void => {
          if (Case.isCase(v)) {
            const c = v as { name: string; layer?: unknown; props?: object };
            // Only a project has a picture for its icon: that dialog is opened in the projects window.
            names.set(c.name, c.props && 'image' in c.props ? 'projects' : ofFolder);
            if (c.layer === undefined) noLayer.add(c.name.split('/')[0] as string);
          } else if (depth > 0 && v && typeof v === 'object')
            for (const inner of Object.values(v)) collect(inner, depth - 1);
        };
        collect(await import(file), 2);
        expect(names.size, file).toBeGreaterThan(0);
        for (const [name, page] of names) {
          const want = sheetsOf(read(BUILT[page])).map((s) => addressOf(s, '/x.html'));
          const url = `/__workbench/${name.split('/').map(encodeURIComponent).join('/')}`;
          expect(
            sheetsOf(dev.casesPage(bare, url)).map((s) => addressOf(s, url)),
            name,
          ).toEqual(want);
          expect(own(dev.casesPage(bare, url)), name).toEqual(ownOfCase(read(BUILT[page]), /^Projects?\//.test(name)));
          count++;
        }
      }
      expect(count).toBeGreaterThan(10);
      // A Case without the services of a page is empty.
      expect([...noLayer]).toEqual([]);
      // `?page=` draws a shared component as on the other page.
      const projects = sheetsOf(read('projects.html')).map((s) => addressOf(s, '/x.html'));
      const url = '/__workbench/Menu/all';
      expect(sheetsOf(dev.casesPage(bare, `${url}?page=projects`)).map((s) => addressOf(s, url))).toEqual(projects);
      // Any other page is left as it is.
      expect(dev.casesPage(bare, '/workbench.html')).toBe(bare);
    },
  );

  // Most rules of a section ask for the dialog around it (`.dlg .seg button`): alone it has the controls of the browser.
  it('a section of "Settings" stands in the elements it has in the window, any other Case in none', async () => {
    const { casesPage } = (await import(DEV_SHEETS)) as Dev;
    const drawn = await Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SettingsWindowCases.opened);
      yield* Effect.promise(() => new Promise((r) => setTimeout(r, 30)));
      yield* play.expect(Locator.className('stopr')).toExist();
      const { trees } = yield* TestHost.TestHost;
      const found = new Map<string, string[][]>();
      const walk = (node: TestHost.TestNode, around: string[][]): void => {
        if (node._tag !== 'Element') return;
        const cls = node.attrs['class'] ?? '';
        if (cls === 'set-pane') found.set(node.attrs['data-p'] ?? '', around);
        // The footer has a root without a box: what it stands in is the body of the dialog.
        if (cls === 'stopr') found.set('footer', around.slice(0, -1));
        // The kit's layer around the dialog has no class, and its variable in the style is read by nobody.
        const style = (node.attrs['style'] ?? '').replace(/;--nested-dialogs:0$/, '');
        const inner = 'data-dialog-portal' in node.attrs ? around : [...around, [cls, style]];
        for (const child of node.children) walk(child, inner);
      };
      for (const tree of trees()) for (const child of tree.container?.children ?? []) walk(child, []);
      return found;
    }).pipe(Effect.scoped, Effect.orDie, Effect.provide(TestHost.layer()), Effect.runPromise);
    const SECTIONS = {
      SettingsLook: 'look',
      SettingsGeneral: 'gen',
      SettingsPlugins: 'plg',
      SettingsBrowser: 'brw',
      SettingsAgents: 'agt',
      SettingsCredits: 'api',
      SettingsTelegram: 'tg',
      SettingsFooter: 'footer',
    };
    expect([...drawn.keys()].sort()).toEqual(Object.values(SECTIONS).sort());
    for (const [name, id] of Object.entries(SECTIONS))
      expect(aroundRoot(casesPage(BARE, `/__workbench/${name}/any?theme=light`)), name).toEqual(drawn.get(id));
    for (const name of ['SettingsWindow', 'AgentsDialog', 'ColorIcon', 'Project', 'Projects'])
      expect(aroundRoot(casesPage(BARE, `/__workbench/${name}/any`)), name).toEqual([]);
  });

  it('the dev server serves the legacy sheets from renderer/ and the fonts they reference from fonts/', async () => {
    const dev = (await import(DEV_SHEETS)) as {
      legacyFiles(): Map<string, string>;
      serveLegacy(files: Map<string, string>): (req: unknown, res: unknown, next: () => void) => void;
    };
    const files = dev.legacyFiles();
    const R = path.join(ROOT, 'renderer');
    const imports = [...fs.readFileSync(path.join(R, 'ui.css'), 'utf8').matchAll(/@import\s+url\('([^']+)'\)/g)];
    expect(imports.length).toBeGreaterThan(2);
    const fonts = [
      ...fs.readFileSync(path.join(R, 'ui.css'), 'utf8').matchAll(/url\('\.\.\/fonts\/([^']+)'\)/g),
      ...read('src/project/page.css').matchAll(/url\('\.\.\/\.\.\/fonts\/([^']+)'\)/g),
    ].map((m) => m[1] as string);
    expect(fonts).toHaveLength(2);
    const want: Record<string, string> = {
      '/theme.css': path.join(R, 'theme.css'),
      '/ui.css': path.join(R, 'ui.css'),
      ...Object.fromEntries(imports.map((m) => [`/${m[1]}`, path.join(R, m[1] as string)])),
      ...Object.fromEntries(fonts.map((f) => [`/fonts/${f}`, path.join(ROOT, 'fonts', f)])),
    };
    for (const [url, file] of Object.entries(want)) {
      expect(files.get(url), url).toBe(file);
      expect(fs.existsSync(file), file).toBe(true);
    }
    // Nothing of renderer/next/ and nothing outside renderer/ and fonts/.
    for (const file of files.values())
      expect(
        file.startsWith(path.join(R, 'next')) || !(file.startsWith(R) || file.startsWith(path.join(ROOT, 'fonts'))),
        file,
      ).toBe(false);

    const serve = dev.serveLegacy(files);
    const ask = (url: string) =>
      new Promise<{ status: number; type: string; body: string; passed: boolean }>((resolve) => {
        const got = { status: 200, type: '', body: '', passed: false };
        const res = {
          setHeader: (k: string, v: string) => {
            if (k.toLowerCase() === 'content-type') got.type = v;
          },
          set statusCode(s: number) {
            got.status = s;
          },
          end: (b?: Uint8Array) => resolve({ ...got, body: new TextDecoder().decode(b) }),
        };
        serve({ method: 'GET', url }, res, () => resolve({ ...got, passed: true }));
      });
    const theme = await ask('/theme.css?t=1');
    expect([theme.status, theme.type, theme.passed]).toEqual([200, 'text/css; charset=utf-8', false]);
    expect(theme.body).toBe(fs.readFileSync(path.join(R, 'theme.css'), 'utf8'));
    expect((await ask(`/fonts/${fonts[0]}`)).type).toBe('font/ttf');
    expect((await ask(`/fonts/${fonts[1]}`)).type).toBe('font/woff2');
    // Not a file of the sheets: the dev server goes on as before.
    expect((await ask('/workbench.html')).passed).toBe(true);
    expect((await ask('/src/projects/page.css')).passed).toBe(true);
    expect((await ask('/package.json')).passed).toBe(true);
  });

  it('is in the dev config only: the workbench plugin takes the sheets, vite.config.ts has no word of them', () => {
    const cfg = read('vite.dev.config.ts');
    expect(cfg).toMatch(/from '\.\/vite\.dev\.sheets\.ts'/);
    expect(cfg).toMatch(/legacySheets\(\)/);
    expect(read('vite.config.ts')).not.toMatch(/vite\.dev\.sheets|legacySheets/);
  });
});
