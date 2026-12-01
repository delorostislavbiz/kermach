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
  it('is stable when package.json cannot be read', () => {
    expect(
      platform.channelOf({}, () => {
        throw new Error('no file');
      }),
    ).toBe('');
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
