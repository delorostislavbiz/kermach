// What this machine needs to work on the branch, and what is missing: `pnpm run check:env`.
// A missing tool used to show up in the middle of a build (07.12.2026: `pnpm dist:win` stopped at 7z twice).
// Exit code 1 when something the push gates need is missing; a tool only the installer needs is a warning.
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const wantNode = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim();
const wantPnpm = String(pkg.packageManager || '').replace(/^pnpm@/, '');

/** First line a command prints, or '' when it cannot be started. */
function ask(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32', windowsHide: true });
  return r.status === 0 ? String(r.stdout).trim().split(/\r?\n/)[0] : '';
}

const rows = [];
/** @param {'ok' | 'warn' | 'fail'} state */
const row = (state, what, found, fix) => rows.push({ state, what, found, fix });

const node = process.versions.node;
if (node.split('.')[0] === wantNode.split('.')[0]) row('ok', `Node ${wantNode}.x`, node, '');
else row('fail', `Node ${wantNode}.x (CI runs ${wantNode})`, node, `nvm install ${wantNode} && nvm use ${wantNode}`);

const pnpm = ask('pnpm', ['-v']);
// An old global pnpm may fail to start the version package.json names (10.12 could not start 12.26): then it answers nothing.
if (!pnpm) row('fail', `pnpm ${wantPnpm}`, 'not found or cannot start', `npm install -g pnpm@${wantPnpm}`);
else if (pnpm === wantPnpm) row('ok', `pnpm ${wantPnpm}`, pnpm, '');
else
  row(
    'warn',
    `pnpm ${wantPnpm}`,
    pnpm,
    'pnpm switches to the version of package.json by itself; run it once in this folder',
  );

row(
  fs.existsSync(path.join(ROOT, 'node_modules', '.modules.yaml')) ? 'ok' : 'fail',
  'dependencies installed',
  '',
  'pnpm install',
);

const git = ask('git', ['--version']);
row(git ? 'ok' : 'fail', 'git', git || 'not found', 'winget install --id Git.Git -e');

if (process.platform === 'win32') {
  const seven = process.env.SEVEN_ZIP || '';
  const sevenOk = seven ? fs.existsSync(seven) : ask('7z', ['i']) !== '';
  row(
    sevenOk ? 'ok' : 'warn',
    '7-Zip (only `pnpm dist:win` needs it)',
    seven || (sevenOk ? 'on PATH' : 'not found'),
    'winget install --id 7zip.7zip -e; setx SEVEN_ZIP "C:\\Program Files\\7-Zip\\7z.exe"; open a new terminal',
  );
}

const mark = { ok: 'ok  ', warn: 'warn', fail: 'FAIL' };
for (const r of rows) {
  process.stdout.write(`${mark[r.state]}  ${r.what}${r.found ? `: ${r.found}` : ''}\n`);
  if (r.state !== 'ok') process.stdout.write(`      fix: ${r.fix}\n`);
}
const failed = rows.filter((r) => r.state === 'fail').length;
process.stdout.write(failed ? `\n${failed} missing\n` : '\nready\n');
process.exit(failed ? 1 : 0);
