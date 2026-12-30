// D-012, decision 19 (docs/main-design.md §11): the built CLI at dist/bin/ is an entry of the tree, as daemon/, bin/
// and plugins/ are. With no channel named it leaves with the one line and code 1, not with a thrown error and a stack.
// The check is in daemon/protocol.js and looks at the main file's place under the app root (the parent of daemon/). So
// the test copies daemon/protocol.js with what it loads (platform.js, channel-arg.js, package.json) into a temporary
// tree and puts a stand-in entry in it: nothing is written into bin/ or dist/ of this tree, which other tests list.
import { describe, it, expect, afterAll } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { removeFolder } from '../remove-folder.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TREE = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-test-unit-entry-'));
fs.mkdirSync(path.join(TREE, 'daemon'));
for (const f of ['protocol.js', 'platform.js', 'channel-arg.js'])
  fs.copyFileSync(path.join(ROOT, 'daemon', f), path.join(TREE, 'daemon', f));
fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(TREE, 'package.json'));
afterAll(() => removeFolder(TREE));

/** Writes an entry file at `rel` of the temporary tree that loads its daemon/protocol.js, runs it with no channel named. */
function runEntry(rel: string) {
  const file = path.join(TREE, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `require(${JSON.stringify(path.join(TREE, 'daemon', 'protocol.js'))});console.log('loaded');\n`,
  );
  const env = { ...process.env };
  for (const k of ['KERMACH_CHANNEL', 'KERMACH_DATA', 'KERMACH_PIPE', 'TERMINALUS_DATA', 'TERMINALUS_PIPE'])
    delete env[k];
  env.APPDATA = path.join(os.tmpdir(), `kermach-test-unit-appdata-${process.pid}`);
  return spawnSync(process.execPath, [file], { cwd: TREE, env, encoding: 'utf8' });
}

describe('the channel check knows the built CLI', () => {
  it('dist/bin/: one line and code 1, no stack', () => {
    const r = runEntry(path.join('dist', 'bin', 'kermach.cjs'));
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/^из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable[^\n]*\n$/);
  });
  it('bin/ (the old place) is still an entry', () => {
    const r = runEntry(path.join('bin', 'lib', 'kermach.js'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^из рабочего дерева канал не задан[^\n]*\n$/);
  });
  it('another folder of dist/ is not an entry: the error itself, with its stack', () => {
    const r = runEntry(path.join('dist', 'main', 'x.cjs'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/из рабочего дерева канал не задан/);
    expect(r.stderr).toMatch(/\n\s+at /);
  });
});
