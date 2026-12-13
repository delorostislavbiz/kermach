// Plugins, bin/ and the daemon's files load main's modules from its build, dist/main/ (Migration 04 S4, decision 1 of
// docs/answers-04-s2.md). Main itself runs from dist/main/; a module required from main/ as well would exist twice in
// the process, and the second copy's state (terminals' ctx, the maps) would be empty: «терминалы ещё не готовы».
// Not a single require of a source file of main/ is allowed there, literal or made with path.join; dist/main/ is.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.join(import.meta.dirname, '..', '..');
const MAIN = path.join(ROOT, 'main');
const DIRS = ['plugins', 'bin', 'daemon'];
// daemon/next is TypeScript of the daemon and never loads main; vendor/ is third-party code.
const SKIP = new Set(['node_modules', 'next', 'vendor']);

/** @returns every place in a file (its text, read when not given) that loads a source file of main/ */
function sourceRequires(file: string, text = fs.readFileSync(file, 'utf8')): string[] {
  const found: string[] = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      const abs = path.resolve(path.dirname(file), m[1]);
      if (abs.startsWith(MAIN + path.sep)) found.push(`${i + 1}: ${m[1]}`);
    }
    // path.join(__dirname, …, 'main', …) without 'dist' before 'main' (bin/lib/kermach.js builds its paths so).
    if (/path\.(join|resolve)\([^)]*['"]main['"]/.test(line) && !/['"]dist['"],\s*['"]main['"]/.test(line)) {
      if (/require\(|import\(|__dirname/.test(line)) found.push(`${i + 1}: ${line.trim()}`);
    }
  });
  return found;
}

const files: string[] = [];
// .js, .cjs, .mjs, and .ts: bin/src and daemon/src are TypeScript since Migration 04 S9.
const walk = (d: string): void => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(p);
    } else if (/\.(c?js|mjs|ts)$/.test(e.name)) files.push(p);
  }
};
for (const d of DIRS) walk(path.join(ROOT, d));

describe('plugins/, bin/ and daemon/ load main from dist/main/', () => {
  it('finds the files it checks', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('has no require of a source file of main/', () => {
    const bad = files.flatMap((f) => sourceRequires(f).map((s) => `${path.relative(ROOT, f)}:${s}`));
    expect(bad).toEqual([]);
  });

  it('catches the forms it forbids', () => {
    // A file that is not on disk: only its place matters, for resolving the relative paths.
    const probe = path.join(ROOT, 'plugins', 'x', 'main.js');
    const lines = [
      "const t = require('../../main/terminals');",
      "const w = require(path.join(__dirname, '..', '..', 'main', 'worktree.js'));",
      "const ok = require('../../dist/main/terminals');",
      "const ok2 = require(path.join(__dirname, '..', '..', 'dist', 'main', 'worktree.js'));",
    ];
    expect(sourceRequires(probe, lines.join('\n')).map((s) => s.split(':')[0])).toEqual(['1', '2']);
  });
});
