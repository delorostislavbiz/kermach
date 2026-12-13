// One mechanical change of Migration 04 S4 (decision 1 of docs/answers-04-s2.md): every require of a source file of
// main/ from plugins/, bin/ and daemon/ (not daemon/next) points at its build in dist/main/ instead. The literal
// relative requires are rewritten by resolving them; bin's path.join(__dirname, '..', '..', 'main', …) gets 'dist'.
// Run once: node scripts/move-main-requires.cjs [--check]   (--check only counts what it would change)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MAIN = path.join(ROOT, 'main');
const OUT = path.join(ROOT, 'dist', 'main');
const DIRS = ['plugins', 'bin', 'daemon'];
const SKIP = new Set(['node_modules', 'next', 'vendor']);
const check = process.argv.includes('--check');

let sites = 0;
let files = 0;
const walk = (d) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(p);
    } else if (/\.(c?js|mjs)$/.test(e.name)) one(p);
  }
};
const one = (f) => {
  const src = fs.readFileSync(f, 'utf8');
  let n = 0;
  let out = src.replace(/require\((\s*)(['"])(\.[^'"]+)\2(\s*)\)/g, (all, s1, q, id, s2) => {
    const abs = path.resolve(path.dirname(f), id);
    if (!abs.startsWith(MAIN + path.sep)) return all;
    let rel = path
      .relative(path.dirname(f), path.join(OUT, path.relative(MAIN, abs)))
      .split(path.sep)
      .join('/');
    if (!rel.startsWith('.')) rel = `./${rel}`;
    n++;
    return `require(${s1}${q}${rel}${q}${s2})`;
  });
  out = out.replace(/path\.join\(__dirname, '\.\.', '\.\.', 'main', /g, () => {
    n++;
    return "path.join(__dirname, '..', '..', 'dist', 'main', ";
  });
  if (!n) return;
  sites += n;
  files++;
  if (!check) fs.writeFileSync(f, out);
};
for (const d of DIRS) walk(path.join(ROOT, d));
console.log(`${check ? 'would change' : 'changed'} ${sites} requires in ${files} files`);
