// Layout check (plan 1.1): the installer copies node_modules as is and relies on direct paths.
// Every listed file must be a real file with no symlink or junction anywhere in its path.
// Usage: node scripts/verify-layout.cjs [root]   (root defaults to the repo; dist:win passes out/stage/app)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const win = process.platform === 'win32';
const FILES = [
  'node_modules/@xterm/headless/package.json',
  win ? 'node_modules/node-pty/prebuilds/win32-x64/conpty.node' : 'node_modules/node-pty/package.json',
];
// Electron is a dev dependency: present in the repo, absent in the staged app (it ships separately there).
if (!process.argv[2])
  FILES.push(win ? 'node_modules/electron/dist/electron.exe' : 'node_modules/electron/package.json');

const errors = [];
for (const rel of FILES) {
  let cur = root;
  let bad = '';
  for (const part of rel.split('/')) {
    cur = path.join(cur, part);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      bad = `missing: ${path.relative(root, cur)}`;
      break;
    }
    if (st.isSymbolicLink()) {
      bad = `symlink or junction in path: ${path.relative(root, cur)}`;
      break;
    }
  }
  if (!bad && !fs.lstatSync(path.join(root, rel)).isFile()) bad = `not a file: ${rel}`;
  if (bad) errors.push(`${rel} — ${bad}`);
}
if (errors.length) {
  console.error(`verify-layout: FAILED in ${root}`);
  for (const e of errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log(`verify-layout: ok (${FILES.length} files, no links) in ${root}`);
