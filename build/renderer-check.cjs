// @ts-check
// The Build check of Migration 05 (docs/plan-migration-05.md §3 «Build», docs/renderer-design.md §8.4), in one place:
// test/unit/renderer-build.test.mts runs it on the staged layout, build/smoke-install.cjs on the installed app.
// Plain CommonJS, like build/stale-build.cjs: the install smoke requires it without a build.
'use strict';
const fs = require('fs');
const path = require('path');

/** The production CSP of each page of renderer/dist/ (renderer/next/*.html; spikes §1.1, answers-05-spikes §3). */
const CSP = {
  'project.html':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'none'",
  'projects.html':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'none'; connect-src 'none'",
};
/** Text that is never in a built page or chunk: the devtools (plan §2.10), the dev addresses. */
const FORBIDDEN = ['ui-devtools', '@effect-ui', '4774', '5174', '/node_modules/'];
/**
 * What the menu of the kit leaves readable beside itself (effect/ui/kit, internal/modal.ts). It names the frame of the devtools
 * and has nothing else of them: this one list is allowed, whole.
 */
const KIT_LIST = '[aria-live],[role="alert"],[role="status"],[role="log"],output,[data-effect-ui-devtools]';
/** A network call: `fetch(` by its whole name, also of window. `prefetch(` is a method of every effect/ui query. */
const FETCH = /(?<![\w$])fetch\s*\(/;
/** eval( and new Function: none is allowed. A file that needs one is named here with its reason. */
const EVAL_ALLOWED = /** @type {string[]} */ ([]);

/**
 * Files under a folder, relative, with forward slashes, sorted.
 * @param {string} dir
 * @returns {string[]}
 */
const listFiles = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The CSPs of a page: the content of each http-equiv meta.
 * @param {string} html
 * @returns {string[]}
 */
const cspOf = (html) =>
  [...html.matchAll(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/gi)].map((m) => m[1] ?? '');

/**
 * What is wrong with an app's renderer folder (`<app>/renderer`): one line per problem, [] when it is right.
 * - renderer/dist/ has exactly the pages of CSP, each with its CSP once, and no source map;
 * - renderer/next/ (the sources) is not there;
 * - no file of renderer/dist/ holds a FORBIDDEN text, a fetch(, eval( or new Function.
 * @param {string} renderer
 * @returns {string[]}
 */
function rendererProblems(renderer) {
  const out = [];
  const dist = path.join(renderer, 'dist');
  if (fs.existsSync(path.join(renderer, 'next'))) out.push('renderer/next/ is shipped');
  if (!fs.existsSync(dist)) return [...out, 'renderer/dist/ is missing'];
  const files = listFiles(dist);
  const pages = files.filter((f) => f.endsWith('.html'));
  const want = Object.keys(CSP).sort();
  if (pages.join() !== want.join()) out.push(`pages ${pages.join(', ')}, expected ${want.join(', ')}`);
  for (const page of pages) {
    const csp = cspOf(fs.readFileSync(path.join(dist, page), 'utf8'));
    const expected = CSP[/** @type {keyof typeof CSP} */ (page)];
    if (csp.length !== 1 || csp[0] !== expected) out.push(`${page}: CSP ${JSON.stringify(csp)}`);
  }
  if (!files.some((f) => f.endsWith('.js'))) out.push('renderer/dist/ has no script');
  for (const f of files) {
    if (f.endsWith('.map')) out.push(`${f}: a source map`);
    const text = fs.readFileSync(path.join(dist, f), 'utf8');
    const own = text.replaceAll(KIT_LIST, '');
    for (const bad of FORBIDDEN) if (own.includes(bad)) out.push(`${f}: ${bad}`);
    if (FETCH.test(text)) out.push(`${f}: fetch(`);
    if (!EVAL_ALLOWED.includes(f) && /\beval\(|new Function\b/.test(text)) out.push(`${f}: eval or new Function`);
  }
  return out;
}

module.exports = { CSP, FORBIDDEN, EVAL_ALLOWED, rendererProblems, listFiles };
