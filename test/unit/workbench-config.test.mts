// The workbench of the new pages (Migration 05 S4, docs/plan-migration-05.md §2.10, docs/renderer-design.md §8.3): its
// config and its page, read as files. The workbench itself is run by a probe (the report names it); this test holds
// what must not drift: loopback only, the fixed port, dispatch off, the dev CSP, never in the build.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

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

  it('serves on 127.0.0.1:5174 with a strict port, dispatch off, the Cases of src/**/*.cases.ts', () => {
    const cfg = read('vite.dev.config.ts');
    expect(cfg).toMatch(/host: '127\.0\.0\.1', port: 5174, strictPort: true/);
    expect(cfg).toMatch(/dispatch: false/);
    expect(cfg).toMatch(/workbench: \{ cases: '\/src\/\*\*\/\*\.cases\.ts' \}/);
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
