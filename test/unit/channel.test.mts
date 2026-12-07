// Channel identity (plan 5.3): pure functions of daemon/platform.js and the Task Scheduler gate of the automations plugin.
import { describe, it, expect } from 'vite-plus/test';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const platform = require('../../daemon/platform.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Runs a snippet in a fresh Node process with a given KERMACH_CHANNEL and prints its JSON result. */
const inChannel = (channel: string | undefined, code: string) => {
  const env = { ...process.env };
  for (const k of ['KERMACH_DATA', 'KERMACH_PIPE', 'KERMACH_SCHTASKS', 'TERMINALUS_DATA', 'TERMINALUS_PIPE'])
    delete env[k];
  if (channel === undefined) delete env.KERMACH_CHANNEL;
  else env.KERMACH_CHANNEL = channel;
  const r = spawnSync(process.execPath, ['-e', code], { cwd: ROOT, env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
};

describe('channelOf', () => {
  it('is stable when nothing is set', () => {
    expect(platform.channelOf({}, () => ({}))).toBe('');
  });
  it('reads the package.json field', () => {
    expect(platform.channelOf({}, () => ({ channel: 'next' }))).toBe('next');
  });
  it('lets KERMACH_CHANNEL win over package.json, both ways', () => {
    expect(platform.channelOf({ KERMACH_CHANNEL: 'next' }, () => ({}))).toBe('next');
    expect(platform.channelOf({ KERMACH_CHANNEL: '' }, () => ({ channel: 'next' }))).toBe('');
  });
  it('treats unknown values as stable', () => {
    expect(platform.channelOf({ KERMACH_CHANNEL: 'beta' }, () => ({}))).toBe('');
    expect(platform.channelOf({}, () => ({ channel: 'beta' }))).toBe('');
  });
});

// divergence: D-012 (docs/answers-03-r30.md §3, §4)
describe('channelOf: an installed app, the command line of a daemon, a file that cannot be read', () => {
  const noFile = (): never => {
    throw new Error('ENOENT: no such file\n    at somewhere');
  };
  const SOURCE = { installed: false, arg: '' } as const;
  const INSTALLED = { installed: true, arg: '' } as const;

  it('throws when package.json cannot be read, and never answers stable', () => {
    for (const o of [SOURCE, INSTALLED]) {
      expect(() => platform.channelOf({}, noFile, o)).toThrow(/^cannot read package\.json: ENOENT: no such file$/);
      try {
        platform.channelOf({}, noFile, o);
      } catch (e) {
        expect((e as { code?: string }).code).toBe('channel');
      }
    }
  });
  it('a file without the field is still the stable app', () => {
    expect(platform.channelOf({}, () => ({}), INSTALLED)).toBe('');
    expect(platform.channelOf({}, () => ({ name: 'kermach' }), SOURCE)).toBe('');
  });
  it('an installed app ignores KERMACH_CHANNEL, both ways', () => {
    expect(platform.channelOf({ KERMACH_CHANNEL: '' }, () => ({ channel: 'next' }), INSTALLED)).toBe('next');
    expect(platform.channelOf({ KERMACH_CHANNEL: 'next' }, () => ({}), INSTALLED)).toBe('');
    expect(() => platform.channelOf({ KERMACH_CHANNEL: 'next' }, noFile, INSTALLED)).toThrow(/cannot read/);
  });
  it('a source tree keeps the rule: the variable wins, and the file is not read then', () => {
    expect(platform.channelOf({ KERMACH_CHANNEL: 'next' }, noFile, SOURCE)).toBe('next');
    expect(platform.channelOf({ KERMACH_CHANNEL: '' }, noFile, SOURCE)).toBe('');
  });
  it('the command line comes first', () => {
    expect(platform.channelOf({ KERMACH_CHANNEL: '' }, () => ({}), { installed: false, arg: 'next' })).toBe('next');
    expect(
      platform.channelOf({ KERMACH_CHANNEL: 'next' }, () => ({ channel: 'next' }), { installed: false, arg: 'stable' }),
    ).toBe('');
    expect(platform.channelOf({}, () => ({ channel: 'next' }), { installed: true, arg: 'next' })).toBe('next');
    expect(platform.channelOf({}, () => ({}), { installed: true, arg: 'stable' })).toBe('');
  });
  it('in an installed app the command line and package.json must agree', () => {
    // The prereleases -2 … -4: the window said next, the daemon read a package.json without the field.
    expect(() => platform.channelOf({}, () => ({}), { installed: true, arg: 'next' })).toThrow(
      /^the command line names the channel next, package\.json names stable$/,
    );
    expect(() => platform.channelOf({}, () => ({ channel: 'next' }), { installed: true, arg: 'stable' })).toThrow(
      /names the channel stable, package\.json names next/,
    );
    expect(() => platform.channelOf({}, noFile, { installed: true, arg: 'next' })).toThrow(/cannot read package\.json/);
  });
  it('knows an installed app by its folder', () => {
    expect(platform.isInstalled('C:\\Users\\u\\AppData\\Local\\Programs\\Kermach-Next\\resources\\app\\dist')).toBe(
      true,
    );
    expect(platform.isInstalled('C:\\Users\\u\\AppData\\Local\\Programs\\Kermach\\resources\\app\\daemon')).toBe(true);
    expect(platform.isInstalled('D:\\work\\kermach\\daemon')).toBe(false);
    expect(platform.isInstalled('D:\\work\\kermach\\dist')).toBe(false);
  });
});

describe('the command line of a daemon', () => {
  const channelArg = require('../../daemon/channel-arg.js');
  const { daemonArgs } = require('../../daemon/client.js');

  it('the starter names the channel by a word, never by an empty string', () => {
    expect(daemonArgs('C:\\app\\dist\\daemon-next.cjs', 'next')).toEqual([
      'C:\\app\\dist\\daemon-next.cjs',
      '--channel',
      'next',
    ]);
    expect(daemonArgs('C:\\app\\daemon\\daemon.js', '')).toEqual(['C:\\app\\daemon\\daemon.js', '--channel', 'stable']);
  });
  it('reads --channel next and --channel stable', () => {
    expect(channelArg.parse(['node', 'daemon-next.cjs', '--channel', 'next'])).toBe('next');
    expect(channelArg.parse(['node', 'daemon-next.cjs', '--channel', 'stable'])).toBe('stable');
    expect(channelArg.parse(['node', 'daemon-next.cjs'])).toBe('');
  });
  it('an unknown word is an error, not stable', () => {
    for (const argv of [['--channel', 'beta'], ['--channel', ''], ['--channel']])
      expect(() => channelArg.parse(['node', 'd.cjs', ...argv])).toThrow(/unknown channel/);
  });
  it('nobody took a command line in this process', () => {
    expect(channelArg.get()).toBe('');
  });
});

describe('names per channel', () => {
  it('stable keeps today names', () => {
    expect(platform.appName('')).toBe('Kermach');
    expect(platform.pipeName('')).toBe('kermach');
  });
  it('next has its own', () => {
    expect(platform.appName('next')).toBe('Kermach-Next');
    expect(platform.pipeName('next')).toBe('kermach-next');
  });
});

describe('pickDataDir', () => {
  const base = {
    platform: 'win32',
    env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' },
    home: 'C:\\Users\\u',
    execPath: 'C:\\app\\Kermach.exe',
  };
  it('stable: takes the old TERMINALUS folder when only it exists (unchanged behaviour)', () => {
    const r = platform.pickDataDir({ ...base, exists: (f: string) => f.endsWith('TERMINALUS') });
    expect(r.dir.endsWith('TERMINALUS')).toBe(true);
    expect(r.move).not.toBe(null);
  });
  it('next: own folder, never the old one', () => {
    const r = platform.pickDataDir({ ...base, exists: (f: string) => f.endsWith('TERMINALUS'), channel: 'next' });
    expect(r.dir).toBe('C:\\Users\\u\\AppData\\Roaming\\Kermach-Next');
    expect(r.move).toBe(null);
  });
});

describe('protocol.js in a real process', () => {
  const code =
    "const p=require('./daemon/protocol');console.log(JSON.stringify({ch:p.CHANNEL,pipe:p.PIPE,legacy:p.LEGACY_PIPE,data:p.DATA_DIR}))";
  it.runIf(process.platform === 'win32')('stable: kermach pipe with the legacy fallback', () => {
    const r = inChannel(undefined, code);
    expect(r.ch).toBe('');
    expect(r.pipe).toMatch(/\\pipe\\kermach-[^\\]+$/);
    expect(r.pipe).not.toMatch(/kermach-next-/);
    expect(r.legacy).toMatch(/\\pipe\\terminalus-/);
    expect(path.basename(r.data)).not.toBe('Kermach-Next');
  });
  it.runIf(process.platform === 'win32')('next: own pipe and folder, no legacy pipe', () => {
    const r = inChannel('next', code);
    expect(r.ch).toBe('next');
    expect(r.pipe).toMatch(/\\pipe\\kermach-next-[^\\]+$/);
    expect(r.legacy).toBe('');
    expect(path.basename(r.data)).toBe('Kermach-Next');
  });
});

describe('automations in channel next', () => {
  const code =
    "require('./plugins/automations/schedule').schtasks(['/Query','/TN','\\\\Kermach\\\\']).then((r)=>console.log(JSON.stringify(r)))";
  it.runIf(process.platform === 'win32')('never calls Task Scheduler, not even to read', () => {
    const r = inChannel('next', code);
    expect(r.code).toBe(-1);
    expect(r.out).toMatch(/Kermach-Next/);
  });
});

describe('notification activator CLSID per channel', () => {
  const code =
    "const n=require('./main/notify.js');console.log(JSON.stringify({id:n.TOAST_CLSID,s:n.clsidOf(''),x:n.clsidOf('next')}))";
  it('stable keeps its CLSID', () => {
    const r = inChannel(undefined, code);
    expect(r.id).toBe('{602C9370-B98D-4766-9DF6-39345CD61D2F}');
    expect(r.id).toBe(r.s);
  });
  it('next has a different, fixed one', () => {
    const r = inChannel('next', code);
    expect(r.id).toBe('{DD7D7231-F943-49EA-A79D-DC0E29B5A8B1}');
    expect(r.id).toBe(r.x);
    expect(r.x).not.toBe(r.s);
  });
});
