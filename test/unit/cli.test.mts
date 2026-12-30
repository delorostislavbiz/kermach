// The kermach command after Migration 04 S9 (docs/main-design.md §11, decisions 16 and 19 of docs/answers-04-s2.md):
// bin/src/kermach.ts is bundled into dist/bin/kermach.cjs, and the wrappers bin/kermach.cmd and bin/kermach run it.
// The build is made before the tests (`pnpm run build:daemon`), as for main: this file does not build.
// - the outputs of build/pack-scripts.mjs are the ones build/stale-build.cjs checks for age, and they are not older than their sources;
// - the CLI runs from this tree and from the staged layout of the installer (build/app-files.mts), through the wrappers too;
// - a working tree that named no channel gets the one line of D-012 and code 1, not «сбой команды» and a stack (decision 19);
// - a helper that imports another one requires its built file, so the app process holds one copy of channel-arg.
// Every child gets the guard (test/guard.cjs): its own pipe and data folder, and the refusal of the real pipes.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { copyAppCode } from '../../build/app-files.mts';
import { CLI_OUT, DAEMON_OUT } from '../../build/pack-scripts.mjs';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const VERSION: string = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const UNNAMED: string = require('../../daemon/platform.js').UNNAMED;
const WIN = process.platform === 'win32';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-cli-'));
afterAll(() => removeFolder(work));

/** An environment with a test pipe and data folder named, outside any Kermach terminal. */
const named = (): NodeJS.ProcessEnv => {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return guard.childOptions({
    ...env,
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: path.join(work, 'data'),
    APPDATA: path.join(work, 'appdata'),
  });
};
const run = (file: string, args: string[], env: NodeJS.ProcessEnv): SpawnSyncReturns<string> =>
  spawnSync(file, args, { cwd: work, env, encoding: 'utf8', windowsHide: true, timeout: 30000 });

describe('the build of bin/src and daemon/src', () => {
  it('writes the files build/stale-build.cjs checks for age', () => {
    const listed = require('../../build/stale-build.cjs').SCRIPT_BUILDS.map((b: [string, string[]]) => b[0]);
    const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    expect([...listed].sort(byName)).toEqual([CLI_OUT, ...DAEMON_OUT].sort(byName));
  });
  it('is there and not older than its sources', () => {
    for (const f of [CLI_OUT, ...DAEMON_OUT]) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
    expect(require('../../build/stale-build.cjs').staleBuild(ROOT)).toBe('');
  });
  it('keeps one channel-arg: the built platform.js requires the built channel-arg.js', () => {
    const text = fs.readFileSync(path.join(ROOT, 'daemon', 'platform.js'), 'utf8');
    expect(text).toMatch(/require\("\.\/channel-arg\.js"\)/);
    expect(text).not.toMatch(/let taken/);
  });
  it('leaves plugins, dist/main, protocol and client outside the CLI bundle', () => {
    const text = fs.readFileSync(CLI, 'utf8');
    // Inlined modules carry a `// <path>` line; only the CLI itself and the two helpers may be there.
    const inlined = [...text.matchAll(/^\/\/ ((?:bin|daemon|plugins|main|dist)\/[^\s]+)$/gm)]
      .map((m) => m[1])
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(inlined).toEqual(['bin/src/kermach.ts', 'daemon/src/platform.ts', 'daemon/src/secrets.ts']);
    // The literal plugin requires are written from dist/bin/, which is as deep as bin/src/.
    expect(text).toContain('require("../../plugins/roadmap/board.js")');
  });
});

describe('dist/bin/kermach.cjs', { timeout: 120000 }, () => {
  it('prints the version of package.json', () => {
    const r = run(process.execPath, [CLI, '--version'], named());
    expect([r.status, r.stdout, r.stderr]).toEqual([0, `${VERSION}\n`, '']);
  });
  it('prints the general help and says "no access" outside a Kermach terminal', () => {
    const help = run(process.execPath, [CLI, '--help'], named());
    expect(help.status).toBe(0);
    expect(help.stdout).toMatch(/^Автоматизацию просят создать из чата/);
    const tabs = run(process.execPath, [CLI, 'browser', 'tabs'], named());
    expect(tabs.status).toBe(2);
    expect(tabs.stderr).toMatch(/^kermach: нет доступа: команда работает только в терминале Kermach/);
  });
  it('the line about an unknown command names every command', () => {
    const r = run(process.execPath, [CLI, 'nothing'], named());
    expect([r.status, r.stdout]).toEqual([1, '']);
    const names = 'browser roadmap tasks tab agent sessions copy companion main code credits batch auto docs diag';
    for (const name of names.split(' ')) {
      expect(r.stderr, name).toContain(`kermach ${name}`);
      expect(r.stderr, name).toContain(`kermach ${name} --help`);
    }
    expect(r.stderr).toContain('Есть пятнадцать:');
  });
  it('a working tree that named no channel: the one line of D-012 and code 1 (decision 19)', () => {
    const r = run(process.execPath, [CLI, 'sessions'], guard.unnamedChild(process.env, path.join(work, 'unnamed')));
    expect([r.status, r.stdout, r.stderr]).toEqual([1, '', `${UNNAMED}\n`]);
  });
  it('the same refusal where plugin code would swallow it: roadmap accept and check on a board with a phase', () => {
    // plugins/roadmap/accept.js loads protocol.js inside a try; the CLI passes the data folder itself (roadmapDataDir).
    const project = path.join(work, 'board-project');
    const board = path.join(project, '.kermach', 'roadmap');
    fs.mkdirSync(board, { recursive: true });
    const samples = path.join(ROOT, 'plugins', 'roadmap', 'samples');
    for (const n of fs.readdirSync(samples)) fs.copyFileSync(path.join(samples, n), path.join(board, n));
    const env = guard.unnamedChild(process.env, path.join(work, 'unnamed-board'));
    for (const args of [
      ['roadmap', 'accept', 'f1'],
      ['roadmap', 'check'],
    ]) {
      const r = spawnSync(process.execPath, [CLI, ...args], {
        cwd: project,
        env,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
      });
      expect([args.join(' '), r.status, r.stdout, r.stderr]).toEqual([args.join(' '), 1, '', `${UNNAMED}\n`]);
    }
    // No such phase: the board's error comes first, as in bin/lib/kermach.js before S9.
    const none = spawnSync(process.execPath, [CLI, 'roadmap', 'accept', 'f99'], {
      cwd: project,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
    });
    expect(none.status).toBe(4);
  });
  it.runIf(WIN)('runs through bin/kermach.cmd with KERMACH_NODE (Node mode) and with node from PATH', () => {
    const cmd = path.join(ROOT, 'bin', 'kermach.cmd');
    const withNode = run('cmd.exe', ['/d', '/c', cmd, '--version'], { ...named(), KERMACH_NODE: process.execPath });
    expect([withNode.status, withNode.stdout.trim()]).toEqual([0, VERSION]);
    const env = named();
    env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${env.PATH || ''}`;
    const fromPath = run('cmd.exe', ['/d', '/c', cmd, '--version'], env);
    expect([fromPath.status, fromPath.stdout.trim()]).toEqual([0, VERSION]);
    // The old name calls the new wrapper.
    const old = run('cmd.exe', ['/d', '/c', path.join(ROOT, 'bin', 'terminalus.cmd'), '--version'], {
      ...named(),
      KERMACH_NODE: process.execPath,
    });
    expect([old.status, old.stdout.trim()]).toEqual([0, VERSION]);
    // The program binary itself in Node mode, as in a Kermach terminal (the wrapper sets ELECTRON_RUN_AS_NODE).
    const electron = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
    if (fs.existsSync(electron)) {
      const viaExe = run('cmd.exe', ['/d', '/c', cmd, '--version'], { ...named(), KERMACH_NODE: electron });
      expect([viaExe.status, viaExe.stdout.trim()]).toEqual([0, VERSION]);
    }
  });
  it('runs through the sh wrapper bin/kermach', (ctx) => {
    const sh = spawnSync('sh', ['-c', 'echo ok'], { encoding: 'utf8', windowsHide: true });
    if (sh.status !== 0) ctx.skip();
    const r = run('sh', [path.join(ROOT, 'bin', 'kermach').replace(/\\/g, '/'), '--version'], {
      ...named(),
      KERMACH_NODE: process.execPath,
    });
    expect([r.status, r.stdout.trim()]).toEqual([0, VERSION]);
  });
  it('runs from the staged layout of the installer, without the sources', () => {
    const app = path.join(work, 'staged');
    copyAppCode(ROOT, app);
    // Another version in the staged copy: the CLI reads the package.json of the app it lies in, not the repository's.
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ ...pkg, version: '9.8.7-staged' }));
    for (const d of ['bin/src', 'daemon/src', 'daemon/next', 'bin/lib'])
      expect(fs.existsSync(path.join(app, d)), d).toBe(false);
    for (const f of [CLI_OUT, ...DAEMON_OUT, 'bin/kermach.cmd', 'bin/kermach'])
      expect(fs.existsSync(path.join(app, f)), f).toBe(true);
    const r = run(process.execPath, [path.join(app, CLI_OUT), '--version'], named());
    expect([r.status, r.stdout, r.stderr]).toEqual([0, '9.8.7-staged\n', '']);
    // A command that loads plugin code from the staged app.
    const help = run(process.execPath, [path.join(app, CLI_OUT), 'tasks', '--help'], named());
    expect(help.status).toBe(0);
    expect(help.stdout.length).toBeGreaterThan(100);
  });
});
