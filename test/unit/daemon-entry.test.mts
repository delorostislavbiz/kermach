// Which daemon file the client starts (ADR 0005): the bundle, in every channel; KERMACH_DAEMON_ENTRY is for tests of
// another daemon build, never for an installed app; without the bundle there is an error with a clear line.
import { afterAll, describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
// D-012, the working-tree rule: daemon/client.js loads daemon/protocol.js, and a process of a working tree that names
// neither its channel nor both a pipe and a data folder refuses. This file connects to nothing; it gives test names.
process.env.KERMACH_PIPE = require('../guard.cjs').mintPipe('test');
process.env.KERMACH_DATA = path.join(os.tmpdir(), `kermach-test-unit-${process.pid}`);
const { daemonEntry, ensureDaemon } = require('../../daemon/client.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HERE = fileURLToPath(import.meta.url);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-entry-'));
afterAll(() => removeFolder(tmp));
/** An app folder with or without the bundle; returns its daemon/ folder and the path of the bundle. */
function app(name: string, installed: boolean, bundle: boolean): { dir: string; entry: string } {
  const root = installed ? path.join(tmp, name, 'resources', 'app') : path.join(tmp, name);
  const dir = path.join(root, 'daemon');
  const entry = path.join(root, 'dist', 'daemon-next.cjs');
  fs.mkdirSync(dir, { recursive: true });
  // A file an older version left behind is never started.
  fs.writeFileSync(path.join(dir, 'daemon.js'), '');
  if (bundle) {
    fs.mkdirSync(path.dirname(entry), { recursive: true });
    fs.writeFileSync(entry, '');
  }
  return { dir, entry };
}
const DEV = app('dev', false, true);
const INSTALLED = app('installed', true, true);

describe('daemonEntry', () => {
  it.each([
    ['nothing set', {}],
    ['channel next', { KERMACH_CHANNEL: 'next' }],
    ['channel stable', { KERMACH_CHANNEL: 'stable' }],
    // The switch of plan 03 S1 is gone: the variable, under both names, changes nothing.
    ['KERMACH_DAEMON_IMPL=legacy', { KERMACH_DAEMON_IMPL: 'legacy' }],
    ['TERMINALUS_DAEMON_IMPL=legacy', { TERMINALUS_DAEMON_IMPL: 'legacy' }],
  ])('is the bundle, in a working tree and in an installed app: %s', (_name, env) => {
    expect(daemonEntry({ env, dir: DEV.dir })).toBe(DEV.entry);
    expect(daemonEntry({ env, dir: INSTALLED.dir })).toBe(INSTALLED.entry);
  });
  it('takes an existing absolute file from KERMACH_DAEMON_ENTRY', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE }, dir: DEV.dir })).toBe(HERE);
  });
  it('ignores a relative path and a missing file', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: 'daemon-next.cjs' }, dir: DEV.dir })).toBe(DEV.entry);
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE + '.absent' }, dir: DEV.dir })).toBe(DEV.entry);
  });
  it('ignores KERMACH_DAEMON_ENTRY in an installed app', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE }, dir: INSTALLED.dir })).toBe(INSTALLED.entry);
  });
  it('without the bundle: an error that names the file and what to do, and never the file of an older version', () => {
    const dev = app('dev-bare', false, false);
    const installed = app('installed-bare', true, false);
    expect(() => daemonEntry({ env: {}, dir: dev.dir })).toThrow(
      `нет файла демона ${dev.entry} — соберите его: pnpm run build:daemon`,
    );
    expect(() => daemonEntry({ env: {}, dir: installed.dir })).toThrow(
      `нет файла демона ${installed.entry} — установите программу заново`,
    );
  });
  it('the error reaches the one who asked for a daemon, at once and not after the 10 s of the wait', async () => {
    // A copy of the client in a tree without the bundle; what it requires comes from the real daemon/.
    const bare = app('bare-client', false, false);
    for (const f of fs.readdirSync(path.join(ROOT, 'daemon')))
      if (f.endsWith('.js')) fs.copyFileSync(path.join(ROOT, 'daemon', f), path.join(bare.dir, f));
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(bare.dir, '..', 'package.json'));
    const entry = process.env.KERMACH_DAEMON_ENTRY;
    delete process.env.KERMACH_DAEMON_ENTRY;
    const at = Date.now();
    try {
      const client = require(path.join(bare.dir, 'client.js')) as { ensureDaemon: typeof ensureDaemon };
      await expect(client.ensureDaemon({})).rejects.toMatchObject({ code: 'nodaemon' });
    } finally {
      if (entry !== undefined) process.env.KERMACH_DAEMON_ENTRY = entry;
    }
    expect(Date.now() - at).toBeLessThan(3000);
  });
});
