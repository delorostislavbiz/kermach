// D-012, decision 19 (docs/main-design.md §11): the built CLI at dist/bin/ is an entry of the tree, as daemon/, bin/
// and plugins/ are. With no channel named it leaves with the one line and code 1, not with a thrown error and a stack.
// The built CLI comes with S9; until then a stand-in entry at the same place loads daemon/protocol.js the same way.
import { describe, it, expect, afterAll } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made: string[] = [];
afterAll(() => {
  for (const f of made.reverse()) {
    fs.rmSync(f, { recursive: true, force: true });
  }
});

/** Writes an entry file at `rel` of the tree that loads daemon/protocol.js, runs it with no channel named. */
function runEntry(rel: string) {
  const file = path.join(ROOT, rel);
  // Only the folders this test made are removed after it (dist/ may hold the build).
  let dir = path.dirname(file);
  const fresh: string[] = [];
  while (!fs.existsSync(dir)) {
    fresh.push(dir);
    dir = path.dirname(dir);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `require(${JSON.stringify(path.join(ROOT, 'daemon', 'protocol.js'))});console.log('loaded');\n`,
  );
  made.push(...(fresh.length ? [fresh[fresh.length - 1]!] : [file]));
  const env = { ...process.env };
  for (const k of ['KERMACH_CHANNEL', 'KERMACH_DATA', 'KERMACH_PIPE', 'TERMINALUS_DATA', 'TERMINALUS_PIPE'])
    delete env[k];
  env.APPDATA = path.join(os.tmpdir(), `kermach-test-unit-appdata-${process.pid}`);
  return spawnSync(process.execPath, [file], { cwd: ROOT, env, encoding: 'utf8' });
}

describe('the channel check knows the built CLI', () => {
  it('dist/bin/: one line and code 1, no stack', () => {
    const r = runEntry(path.join('dist', 'bin', `zz-d012-${process.pid}.cjs`));
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/^из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable[^\n]*\n$/);
  });
  it('bin/ (the old place) is still an entry', () => {
    const r = runEntry(path.join('bin', `zz-d012-${process.pid}.cjs`));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^из рабочего дерева канал не задан[^\n]*\n$/);
  });
  it('another folder of dist/ is not an entry: the error itself, with its stack', () => {
    const r = runEntry(path.join('dist', `zz-d012-other-${process.pid}`, 'x.cjs'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/из рабочего дерева канал не задан/);
    expect(r.stderr).toMatch(/\n\s+at /);
  });
});
