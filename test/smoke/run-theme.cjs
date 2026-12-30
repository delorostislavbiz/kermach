// Runner for test/smoke/theme-moved.cjs (divergence D-001): starts Electron hidden with a clean environment.
// Usage: node test/smoke/run-theme.cjs
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
// Everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();

const electron = String(require('electron'));
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k) || k === 'ELECTRON_RUN_AS_NODE') delete env[k];
const r = spawnSync(electron, [path.join(__dirname, 'theme-moved.cjs')], {
  cwd: path.join(__dirname, '..', '..'),
  env,
  encoding: 'utf8',
  timeout: 120000,
  windowsHide: true,
});
const text = `${r.stdout || ''}${r.stderr || ''}`
  .split(/\r?\n/)
  .filter((l) => l.startsWith('theme-moved:'))
  .join('\n');
console.log(text || `theme-moved: no result (exit ${r.status}, signal ${r.signal})`);
process.exit(r.status === 0 ? 0 : 1);
