// The look of the workbench (docs/renderer-design.md §8.2, §8.3): the sheets of the built pages, in their order, and the
// files they reference. Development only: vite.dev.config.ts imports it, the build (vite.config.ts) does not.
// - workbench.html and workbench-project.html link the sheets of projects.html and project.html as those do.
// - A Case at /__workbench/<Component>/<key> gets the sheets of its page, taken from that page's head when it is served.
// - The legacy sheets stay in renderer/ and the fonts in fonts/, outside the root of the dev server (renderer/next/). The
//   app serves them by the scheme; here a middleware serves exactly the files the pages reference, at the addresses the
//   browser asks for.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NEXT = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const RENDERER = path.dirname(NEXT);
const FONTS = path.join(path.dirname(RENDERER), 'fonts');
/** Where the built pages are in the app (`outDir` of vite.config.ts): the addresses of their own rules resolve there. */
const BUILT = path.join(RENDERER, 'dist');

type Page = 'project' | 'projects';
const PAGE_FILE: Record<Page, string> = { project: 'project.html', projects: 'projects.html' };
/**
 * The components of the projects window, and the Cases of a shared one that only it opens: the icon of a project, which may
 * be a picture. Any other Case (the project window, the shared dialogs) is drawn as on the project page.
 */
const PROJECTS_WINDOW = new Set([
  'Projects',
  'ProjectMenu',
  'AddProject',
  'NewProject',
  'ColorIcon/project',
  'ColorIcon/added',
]);
const CASES = /^\/__workbench\/([^/?#]+)(?:\/([^/?#]+))?/;
/** The frames of the two pages: the only Cases that a page lays out as the root of its #app. */
const FRAMES = new Set(['Project', 'Projects']);

/**
 * The elements of "Settings" around a section and around its footer (src/shared/settings/dialog.ts, src/shared/modal.ts), and
 * those beside it that hold its place: the title, the list of the sections, the sections over the footer. They are empty.
 */
const inSettings = (name: string, root: string): string => {
  const body =
    name === 'SettingsFooter'
      ? `<div class="set-wrap"></div>${root}`
      : `<div class="set-wrap"><div class="set-nav"></div><div class="set-main">${root}</div></div>`;
  return `<div class="dlg-back"><div class="dlg set" style="--w:780px"><div class="dlg-title"></div><div class="dlg-body">${body}</div></div></div>`;
};

/** The page without its comments: a comment may name a tag (projects.html names a `<style>`). */
const uncommented = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, '');
/** The sheets of a page in their order: the `<link rel="stylesheet">`s and the `@import`s of its `<style>`s. */
const sheetsOf = (html: string): string[] =>
  [...uncommented(html).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)].flatMap(
    (m) =>
      m[0].startsWith('<link')
        ? [/\bhref="([^"]*)"/.exec(m[0])?.[1] ?? '']
        : [...(m[1] ?? '').matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?/g)].map((i) => i[1] ?? ''),
  );
const pageSheets = (page: Page): string[] =>
  sheetsOf(fs.readFileSync(path.join(NEXT, PAGE_FILE[page]), 'utf8')).filter(Boolean);
/** A relative address of a page at the root, from the root; a bare name (a package) stays for Vite to resolve. */
const fromRoot = (spec: string): string => (/^\.{1,2}\//.test(spec) ? new URL(spec, 'http://h/x.html').pathname : spec);
const linked = (spec: string): boolean => spec.endsWith('.css') && spec.startsWith('../');

/**
 * The page of a Case with the sheets of its page added at the end of the head, as that page has them: a legacy sheet as a
 * `<link>`, a sheet of the build as an `@import` of a `<style>`; then the page's own rules and its `<body>`. A section of
 * "Settings" gets the dialog around it too: most of its rules ask for one, and alone it has the controls of the browser.
 * `?page=project|projects` picks the page. Any other page comes back as it is.
 */
export const casesPage = (html: string, url: string): string => {
  const at = new URL(url, 'http://h');
  const [, component, key = ''] = CASES.exec(at.pathname) ?? [];
  if (component === undefined) return html;
  const name = decodeURIComponent(component);
  const asked = at.searchParams.get('page');
  const page: Page =
    asked === 'project' || asked === 'projects'
      ? asked
      : PROJECTS_WINDOW.has(name) || PROJECTS_WINDOW.has(`${name}/${decodeURIComponent(key)}`)
        ? 'projects'
        : 'project';
  const tags = pageSheets(page)
    .map((spec) =>
      linked(spec)
        ? `<link rel="stylesheet" href="${fromRoot(spec)}" />`
        : `<style>\n@import '${fromRoot(spec)}';\n</style>`,
    )
    .join('\n');
  const source = uncommented(fs.readFileSync(path.join(NEXT, PAGE_FILE[page]), 'utf8'));
  // The page's own rules after its sheets, as there. A Case is mounted into #root, not #app; its page is never marked
  // ready, so the rule that hides a page until then is left out. The root of a frame has no box, as there; the root of any
  // other Case keeps its own: a dialog stands in the middle of the window, the cards of a section have their distance.
  const rules = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => (m[1] ?? '').trim())
    .filter((s) => !/^(@import[^;]*;\s*)+$/.test(s))
    .map((s) =>
      s
        .replace(/html:not\(\[data-ready\]\) body \{\s*visibility: hidden;\s*\}\s*/, '')
        .replace(/#app,\s*#app > \*/, FRAMES.has(name) ? '$&' : '#app')
        .replace(/#app\b/g, '#root'),
    )
    .filter(Boolean)
    .map((s) => `<style>\n${s}\n</style>`)
    .join('\n');
  // Its <body> as the page's: the sheets ask for its class (projwin on the projects page). It is the one after the head: a
  // comment of the page's rules names the tag too, so the rules go in after it is in its place.
  const body = /<\/head>\s*(<body\b[^>]*>)/i.exec(source)?.[1] ?? '<body>';
  const placed = html.replace(/<div id="root"><\/div>/, (root) =>
    name.startsWith('Settings') && name !== 'SettingsWindow' ? inSettings(name, root) : root,
  );
  return placed.replace(/<body\b[^>]*>/i, body).replace(/<\/head>/i, `${tags}\n${rules}\n</head>`);
};

/** The addresses a sheet asks for: `@import`s and `url()`s, not data, not another host, not a fragment. */
const refsOf = (css: string): string[] =>
  [...css.matchAll(/@import\s+(?:url\()?\s*['"]([^'"]+)['"]/g), ...css.matchAll(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/g)]
    .map((m) => (m[1] ?? '').trim())
    .filter((r) => r && !/^(data:|[a-z]+:\/\/|#)/i.test(r));
/** Only what the app serves from outside the build: renderer/ without renderer/next/, and fonts/. */
const servable = (file: string): boolean =>
  (file.startsWith(RENDERER + path.sep) && !file.startsWith(NEXT + path.sep)) || file.startsWith(FONTS + path.sep);

/**
 * The files the dev server serves from outside its root, by address: the legacy sheets the two pages link, the sheets
 * those import and the fonts and pictures they reference, and those referenced by the pages' own rules (src/*.css).
 * Each address is resolved as the browser resolves it on the dev server, each file as the scheme resolves it in the app.
 */
export const legacyFiles = (): Map<string, string> => {
  const files = new Map<string, string>();
  const walk = (file: string, at: string, css: string): void => {
    for (const ref of refsOf(css)) {
      const target = path.resolve(path.dirname(file), ref.split(/[?#]/)[0] ?? ref);
      const url = new URL(ref, `http://h${at}`).pathname;
      if (files.has(url) || !servable(target) || !fs.existsSync(target)) continue;
      files.set(url, target);
      if (target.endsWith('.css')) walk(target, url, fs.readFileSync(target, 'utf8'));
    }
  };
  for (const page of Object.keys(PAGE_FILE) as Page[]) {
    const pageFile = path.join(BUILT, PAGE_FILE[page]);
    for (const spec of pageSheets(page)) {
      if (linked(spec)) walk(pageFile, '/x.html', `@import '${spec}';`);
      // A sheet of the build is put into the built page: its addresses resolve against the page.
      else if (spec.startsWith('./')) walk(pageFile, '/x.html', fs.readFileSync(path.join(NEXT, spec), 'utf8'));
    }
  }
  return files;
};

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

/** Serves the files of `legacyFiles` read at each request (an edit shows on reload); any other request goes on. */
export const serveLegacy =
  (files: ReadonlyMap<string, string>) =>
  (req: Pick<IncomingMessage, 'method' | 'url'>, res: ServerResponse, next: () => void): void => {
    const file =
      req.method === 'GET' || req.method === 'HEAD'
        ? files.get(decodeURIComponent(new URL(req.url ?? '/', 'http://h').pathname))
        : undefined;
    if (file === undefined) return next();
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
  };

/** The plugin of the dev config: the middleware, and the sheets of the Cases' pages. */
export const legacySheets = () => ({
  name: 'kermach:workbench-sheets',
  apply: 'serve' as const,
  configureServer(server: { middlewares: { use(f: ReturnType<typeof serveLegacy>): unknown } }) {
    server.middlewares.use(serveLegacy(legacyFiles()));
  },
  transformIndexHtml: {
    order: 'pre' as const,
    handler: (html: string, ctx: { path: string; originalUrl?: string | undefined }) =>
      casesPage(html, ctx.originalUrl ?? ctx.path),
  },
});
