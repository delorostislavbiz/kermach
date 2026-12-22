// The shared guard of the tests and scripts (docs/answers-03-r30.md §2): what it refuses and what it lets through.
// Nothing is started and nothing is connected here: every refusal is thrown before the pipe is touched.
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');

const USER = os.userInfo().username;
const pipe = (name: string): string => `\\\\.\\pipe\\${name}`;
const TEMP_DATA = path.join(os.tmpdir(), 'kermach-golden-unit');
const APPDATA = process.env.APPDATA ?? '';
const win = process.platform === 'win32';

describe.runIf(win)('the guard: what a daemon or a client may be aimed at', () => {
  it('lets a test pipe with a data folder in the temporary folder through', () => {
    expect(guard.reason({ pipe: pipe('kermach-golden-123-abc'), data: TEMP_DATA })).toBe('');
    for (const kind of guard.KINDS) expect(guard.reason({ pipe: pipe(`kermach-${kind}-1`), data: TEMP_DATA })).toBe('');
  });

  it('refuses an unset pipe', () => {
    expect(() => guard.assertIsolated({ pipe: '', data: TEMP_DATA })).toThrow(/not isolated.*no pipe/);
    expect(() => guard.assertIsolated({ data: TEMP_DATA })).toThrow(/not isolated/);
  });

  it('refuses the pipe of the stable app, of Kermach-Next and the name before the rename', () => {
    for (const name of [
      `kermach-${USER}`,
      `kermach-next-${USER}`,
      `terminalus-${USER}`,
      `KERMACH-${USER.toUpperCase()}`,
    ])
      expect(() => guard.assertIsolated({ pipe: pipe(name), data: TEMP_DATA })).toThrow(/not isolated.*real pipe/);
  });

  it('refuses a pipe that is not named as a test pipe', () => {
    for (const name of ['kermach-someone', 'kermach-next-someone', 'my-pipe', 'kermach-golden-', 'kermach-golden-a\\b'])
      expect(() => guard.assertIsolated({ pipe: pipe(name), data: TEMP_DATA })).toThrow(/not isolated/);
    expect(() => guard.assertIsolated({ pipe: 'kermach-golden-1', data: TEMP_DATA })).toThrow(/not isolated/);
  });

  it('refuses the real data folders', () => {
    const p = pipe('kermach-golden-1');
    for (const data of [path.join(APPDATA, 'Kermach'), path.join(APPDATA, 'Kermach-Next'), APPDATA])
      expect(() => guard.assertIsolated({ pipe: p, data })).toThrow(/not isolated.*real APPDATA/);
    expect(() => guard.assertIsolated({ pipe: p, data: 'D:\\somewhere\\else' })).toThrow(/not in the temporary folder/);
  });

  it('leaves the data folder to the daemon only under an APPDATA of the test in the temporary folder', () => {
    const p = pipe('kermach-golden-1');
    expect(guard.reason({ pipe: p, data: '', appdata: path.join(os.tmpdir(), 'kermach-golden-x', 'appdata') })).toBe(
      '',
    );
    expect(() => guard.assertIsolated({ pipe: p, data: '', appdata: APPDATA })).toThrow(/real APPDATA/);
    expect(() => guard.assertIsolated({ pipe: p, data: '' })).toThrow(/not isolated/);
    expect(() => guard.assertIsolated({ pipe: p, data: '', appdata: 'D:\\appdata' })).toThrow(/not in the temporary/);
  });
});

describe.runIf(win)('the guard: a test stops only what it started', () => {
  it('a minted pipe is a test pipe and is own', () => {
    const p = guard.mintPipe('golden');
    expect(p).toMatch(/\\kermach-golden-\d+-[a-z0-9]+/);
    expect(guard.reason({ pipe: p, data: TEMP_DATA })).toBe('');
    expect(() => guard.assertOwn(p)).not.toThrow();
    expect(guard.mintPipe('golden')).not.toBe(p);
    expect(() => guard.mintPipe('real')).toThrow(/unknown kind/);
  });

  it('a pipe of somebody else is not own, however it is named', () => {
    for (const p of [pipe(`kermach-${USER}`), pipe(`kermach-next-${USER}`), pipe('kermach-golden-other'), ''])
      expect(() => guard.assertOwn(p)).toThrow(/did not create/);
  });

  it('only a test pipe can be adopted', () => {
    expect(() => guard.adopt(pipe(`kermach-${USER}`))).toThrow(/cannot adopt/);
    expect(() => guard.adopt('')).toThrow(/cannot adopt/);
    const p = pipe('kermach-smoke-777');
    expect(guard.adopt(p)).toBe(p);
    expect(() => guard.assertOwn(p)).not.toThrow();
  });

  it('a guarded client refuses shutdown and kill on a pipe that is not own, and sends the rest', async () => {
    const sent: string[] = [];
    const make = () => ({ request: (cmd: string) => (sent.push(cmd), Promise.resolve({ ok: true })) });
    const foreign = guard.guardClient(make(), pipe(`kermach-${USER}`));
    await expect(foreign.request('shutdown', {})).rejects.toThrow(/did not create/);
    await expect(foreign.request('kill', { sid: 'x' })).rejects.toThrow(/did not create/);
    await expect(foreign.request('list', {})).resolves.toEqual({ ok: true });
    expect(sent).toEqual(['list']);
    const mine = guard.guardClient(make(), guard.mintPipe('golden'));
    await expect(mine.request('shutdown', {})).resolves.toEqual({ ok: true });
    expect(sent).toEqual(['list', 'shutdown']);
  });

  it('scrub takes the variables that aim at a daemon out of an environment', () => {
    const e = guard.scrub({
      KERMACH_PIPE: 'a',
      KERMACH_DATA: 'b',
      KERMACH_CHANNEL: 'next',
      TERMINALUS_PIPE: 'c',
      PATH: 'p',
    });
    expect(e).toEqual({ PATH: 'p' });
  });

  it('scrub takes out what aims the command `kermach` at a running app: its channel, its signature, its program', () => {
    const e = guard.scrub({
      KERMACH_BROWSER_PIPE: 'a',
      KERMACH_BROWSER_AUTH: 'made-up',
      KERMACH_NODE: 'b',
      TERMINALUS_BROWSER_PIPE: 'c',
      TERMINALUS_BROWSER_AUTH: 'made-up',
      TERMINALUS_NODE: 'd',
      KERMACH_NODE_OTHER: 'stays',
      NODE_OPTIONS: 'stays',
    });
    expect(e).toEqual({ KERMACH_NODE_OTHER: 'stays', NODE_OPTIONS: 'stays' });
  });

  it('aims tells one variable by its name, for a runner that cleans its own environment', () => {
    for (const k of [
      'KERMACH_PIPE',
      'TERMINALUS_DATA',
      'KERMACH_DAEMON_ENTRY',
      'KERMACH_BROWSER_PIPE',
      'TERMINALUS_NODE',
    ])
      expect(guard.aims(k), k).toBe(true);
    for (const k of ['PATH', 'NODE_OPTIONS', 'KERMACH_GUARD_NET', 'KERMACH_IDLE_MS'])
      expect(guard.aims(k), k).toBe(false);
  });
});

describe.runIf(win)('the guard: the real pipes are closed to a test process', () => {
  it('knows a real pipe from a test pipe', () => {
    expect(guard.isRealPipe(pipe(`kermach-${USER}`))).toBe(true);
    expect(guard.isRealPipe({ path: pipe(`kermach-next-${USER}`) })).toBe(true);
    expect(guard.isRealPipe(pipe('kermach-golden-1'))).toBe(false);
    expect(guard.isRealPipe(pipe(`kermach-${USER}-other`))).toBe(false);
    expect(guard.isRealPipe(8080)).toBe(false);
    expect(guard.isRealPipe({ port: 80, host: 'localhost' })).toBe(false);
  });

  it('knows the channel of the command `kermach` next to each real pipe, and leaves the one of a test open', () => {
    for (const app of ['kermach', 'kermach-next', 'terminalus']) {
      const p = pipe(`${app}-${USER}-browser`);
      expect(guard.isRealPipe(p), app).toBe(true);
      expect(guard.reason({ pipe: p, data: TEMP_DATA }), app).toMatch(/the real pipe/);
    }
    const own = `${guard.mintPipe('smoke')}-browser`;
    expect(guard.isRealPipe(own)).toBe(false);
    expect(guard.reason({ pipe: own, data: TEMP_DATA })).toBe('');
  });

  it('net.connect, net.createConnection and server.listen throw on a real pipe before they touch it', () => {
    guard.installNetGuard();
    for (const name of [`kermach-${USER}`, `kermach-next-${USER}`, `kermach-${USER}-browser`]) {
      // First of all: a guard that does not know the name would let the lines below reach the running app.
      expect(guard.isRealPipe(pipe(name)), name).toBe(true);
      expect(() => net.connect(pipe(name))).toThrow(/may not connect to the real pipe/);
      expect(() => net.createConnection({ path: pipe(name) })).toThrow(/may not connect to the real pipe/);
      expect(() => new net.Socket().connect(pipe(name))).toThrow(/may not connect to the real pipe/);
      expect(() => net.createServer().listen(pipe(name))).toThrow(/may not listen on the real pipe/);
    }
  });

  it('childOptions carries the refusal and the real user to every Node child', () => {
    const e = guard.childOptions({ PATH: 'p' });
    expect(e.NODE_OPTIONS).toMatch(/--require ".*test\/guard\.cjs"/);
    expect(e.KERMACH_GUARD_NET).toBe('1');
    expect(e.KERMACH_GUARD_USER).toBe(USER);
  });

  // The one exception of `assertIsolated` (docs/answers-03-r30-2.md §2): a child with no pipe named at all.
  it('unnamedChild: nothing that aims at a daemon, an APPDATA of the test, the refusal in the child', () => {
    const appdata = path.join(os.tmpdir(), 'kermach-golden-unit', 'appdata');
    const e = guard.unnamedChild(
      {
        PATH: 'p',
        APPDATA,
        KERMACH_PIPE: pipe(`kermach-${USER}`),
        KERMACH_DATA: 'd',
        TERMINALUS_PIPE: 'x',
        KERMACH_CHANNEL: 'next',
      },
      appdata,
    );
    for (const k of ['KERMACH_PIPE', 'KERMACH_DATA', 'TERMINALUS_PIPE', 'KERMACH_CHANNEL'])
      expect(e[k]).toBeUndefined();
    expect(e.APPDATA).toBe(appdata);
    expect(e.KERMACH_GUARD_NET).toBe('1');
    expect(e.NODE_OPTIONS).toMatch(/--require ".*test\/guard\.cjs"/);
    expect(guard.unnamedChild({}, appdata, { KERMACH_CHANNEL: 'stable' }).KERMACH_CHANNEL).toBe('stable');
  });
  it('unnamedChild refuses the real APPDATA, a folder outside the temporary one, and any other variable', () => {
    expect(() => guard.unnamedChild({}, APPDATA)).toThrow(/not isolated, refusing to start/);
    expect(() => guard.unnamedChild({}, path.join(APPDATA, 'Kermach'))).toThrow(/not isolated/);
    expect(() => guard.unnamedChild({}, 'D:\\somewhere\\appdata')).toThrow(/not isolated/);
    expect(() => guard.unnamedChild({}, os.tmpdir())).toThrow(/not isolated/);
    const appdata = path.join(os.tmpdir(), 'kermach-golden-unit', 'appdata');
    expect(() => guard.unnamedChild({}, appdata, { KERMACH_PIPE: pipe(`kermach-${USER}`) })).toThrow(
      /may name only KERMACH_CHANNEL/,
    );
  });
});
