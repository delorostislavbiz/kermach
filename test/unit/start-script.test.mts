// `pnpm start` (scripts/start.cjs, docs/answers-04-s10.md §3 part B item 10): what a start builds and the environment
// it gives Electron. Nothing is built or started here: `plan` is pure.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { plan } = require('../../scripts/start.cjs');
const platform = require('../../daemon/platform.js');

const ROOT = path.join(import.meta.dirname, '..', '..');
const TREE = 'D:\\work\\kermach';
const base = { root: TREE, platform: 'win32', node: 'node.exe', electron: 'electron.exe' };
const ok = (o: object) => {
  const p = plan({ ...base, ...o });
  if ('error' in p) throw new Error(p.error);
  return p;
};

describe('pnpm start: the sandbox of channel next', () => {
  it('names the channel next, with its own data folder and pipe in the tree, when nothing is named', () => {
    const p = ok({ env: { PATH: 'x' } });
    expect(p.channel).toBe('next');
    expect(p.sandbox).toBe(path.join(TREE, '.sandbox'));
    expect(p.data).toBe(path.join(TREE, '.sandbox', 'data'));
    expect(p.pipe).toMatch(/^\\\\\.\\pipe\\kermach-dev-[0-9a-f]{12}$/);
    expect(p.electron.env).toEqual({ PATH: 'x', KERMACH_CHANNEL: 'next', KERMACH_DATA: p.data, KERMACH_PIPE: p.pipe });
    expect(p.electron.args).toEqual([TREE]);
  });

  it('gets past the working-tree rule (D-012) and is not the pipe of an installed app', () => {
    const p = ok({ env: {} });
    const tree = { installed: false, arg: '' };
    const channel = platform.channelOf(p.electron.env, () => ({}), tree);
    expect(channel).toBe('next');
    expect(platform.unnamedStable(p.electron.env, channel, tree)).toBe(false);
    // The same tree with nothing named refuses, as D-012 says.
    expect(
      platform.unnamedStable(
        {},
        platform.channelOf({}, () => ({}), tree),
        tree,
      ),
    ).toBe(true);
    expect(require('../guard.cjs').isRealPipe(p.pipe)).toBe(false);
  });

  it('keeps one pipe for one tree and another for another tree', () => {
    expect(ok({ env: {} }).pipe).toBe(ok({ env: {} }).pipe);
    expect(ok({ env: {}, root: 'D:\\WORK\\Kermach' }).pipe).toBe(ok({ env: {} }).pipe);
    expect(ok({ env: {}, root: 'D:\\other' }).pipe).not.toBe(ok({ env: {} }).pipe);
  });

  it('puts the socket in the data folder on other systems', () => {
    const p = ok({ env: {}, root: '/home/a/kermach', platform: 'darwin' });
    expect(p.pipe).toBe(path.join('/home/a/kermach', '.sandbox', 'data', 'daemon.sock'));
  });

  it('is the sandbox with KERMACH_CHANNEL=next too, and an empty value names nothing', () => {
    for (const v of ['next', '']) {
      const p = ok({ env: { KERMACH_CHANNEL: v } });
      expect(p.channel).toBe('next');
      expect(p.electron.env.KERMACH_DATA).toBe(path.join(TREE, '.sandbox', 'data'));
    }
  });

  it('drops what a tab of a running Kermach hands on, and its own data folder and pipe', () => {
    const p = ok({
      env: {
        KERMACH_DATA: 'C:\\Users\\a\\AppData\\Roaming\\Kermach',
        KERMACH_PIPE: '\\\\.\\pipe\\kermach-a',
        TERMINALUS_DATA: 'x',
        TERMINALUS_PIPE: 'y',
        KERMACH_HOOK_TOKEN: 't',
        KERMACH_HOOK_PORT: '1',
        KERMACH_TAB_KEY: 'k',
        KERMACH_CARD: 'c',
        TERMINALUS_CARD: 'c',
        KERMACH_DAEMON_ENTRY: 'e',
        KERMACH_AUTOSTART: '1',
        KERMACH_SOUND: '1',
        ELECTRON_RUN_AS_NODE: '1',
        KERMACH_CODEX_LIMITS: '0',
      },
    });
    expect(p.electron.env).toEqual({
      KERMACH_CODEX_LIMITS: '0',
      KERMACH_CHANNEL: 'next',
      KERMACH_DATA: path.join(TREE, '.sandbox', 'data'),
      KERMACH_PIPE: p.pipe,
    });
  });

  it('passes the arguments on and starts the hidden entry only for a test', () => {
    expect(ok({ env: {}, args: ['--project', 'D:\\p'] }).electron.args).toEqual([TREE, '--project', 'D:\\p']);
    const h = ok({ env: { KERMACH_START_HIDDEN: '1' } });
    expect(h.electron.args).toEqual([path.join(TREE, 'test', 'smoke', 'start-hidden.cjs')]);
    expect(h.channel).toBe('next');
  });
});

describe('pnpm start: stable only by hand', () => {
  it('passes KERMACH_CHANNEL=stable given by hand through, with no sandbox', () => {
    const p = ok({ env: { KERMACH_CHANNEL: 'stable', PATH: 'x' } });
    expect(p.channel).toBe('stable');
    expect([p.sandbox, p.data, p.pipe]).toEqual(['', '', '']);
    expect(p.electron.env).toEqual({ PATH: 'x', KERMACH_CHANNEL: 'stable' });
    expect(platform.unnamedStable(p.electron.env, '', { installed: false, arg: '' })).toBe(false);
  });

  it('keeps the data folder and the pipe given by hand with stable, and drops the rest of a tab', () => {
    const p = ok({
      env: { KERMACH_CHANNEL: 'stable', KERMACH_DATA: 'D:\\d', KERMACH_PIPE: '\\\\.\\pipe\\p', KERMACH_TAB_KEY: 'k' },
    });
    expect(p.electron.env).toEqual({
      KERMACH_CHANNEL: 'stable',
      KERMACH_DATA: 'D:\\d',
      KERMACH_PIPE: '\\\\.\\pipe\\p',
    });
  });

  it('refuses any other channel word', () => {
    for (const v of ['Stable', 'beta', 'NEXT'])
      expect(plan({ ...base, env: { KERMACH_CHANNEL: v } })).toHaveProperty('error');
  });
});

describe('pnpm start: the build', () => {
  it('is the development build of package.json, by the Node that runs the script', () => {
    const p = ok({ env: {} });
    const vp = path.join(TREE, 'node_modules', 'vite-plus', 'bin', 'vp');
    expect(p.build).toEqual([
      ['node.exe', [vp, 'pack']],
      ['node.exe', [vp, 'pack', '-F', 'main', '--sourcemap']],
      ['node.exe', [vp, 'build', '-c', 'renderer/next/vite.config.ts', '--sourcemap']],
    ]);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['build:dev']).toBe(
      p.build.map(([, a]: [string, string[]]) => ['vp', ...a.slice(1)].join(' ')).join(' && '),
    );
    expect(pkg.scripts.start).toBe('node scripts/start.cjs');
  });

  it('keeps the sandbox out of git', () => {
    const lines = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/);
    expect(lines).toContain('/.sandbox/');
  });
});
