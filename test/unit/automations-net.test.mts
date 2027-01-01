// A project on a network path: the server can stop answering at any moment, and one synchronous read of its folder then holds
// all windows for about 20 seconds. The watching of automations asks the server first, with a limit of time, and reads after.
// The server is a stand-in: its paths lead to a local folder, or, when it is "off", an answer never comes.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import '../kermach-code.ts';

const require = createRequire(import.meta.url);
const store = require('../../plugins/automations/store.js');
const events = require('../../plugins/automations/events.js');
const alive = require('../../dist/main/dir-alive.js');
const app = require('../../plugins/automations/app.js');

const SHARE = '\\\\server.invalid\\share';
const LISTENER = 'a-00000001';
const REMOTE = 'a-00000002';
const FNS = [
  'existsSync',
  'statSync',
  'lstatSync',
  'readdirSync',
  'readFileSync',
  'openSync',
  'realpathSync',
  'mkdirSync',
];

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-auto-net-')));
let on = true;
/** The synchronous calls that came to the server while it was off. */
let held: string[] = [];
let share = '';

const onShare = (p: unknown): p is string =>
  typeof p === 'string' && p.replaceAll('/', '\\').toLowerCase().startsWith(SHARE.toLowerCase());
const local = (p: string) => path.join(share, p.slice(SHARE.length));

const wasElectron = process.versions.electron;
const real: Record<string, any> = {};
const stand = () => {
  Object.defineProperty(process.versions, 'electron', { value: '0.0.0', configurable: true });
  for (const name of FNS) {
    const was = (real[name] = (fs as any)[name]);
    const fake = (p: unknown, ...rest: unknown[]) => {
      if (!onShare(p)) return was(p, ...rest);
      if (on) return name === 'realpathSync' ? p : was(local(p), ...rest);
      held.push(`${name} ${p}`);
      if (name === 'existsSync') return false;
      throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
    };
    (fs as any)[name] = Object.assign(fake, was);
  }
  const stat = (real.stat = fs.promises.stat);
  (fs.promises as any).stat = (p: any, ...rest: any[]) => {
    if (!onShare(p)) return stat(p, ...rest);
    return on ? stat(local(p), ...rest) : new Promise(() => {});
  };
};
const back = () => {
  for (const name of FNS) (fs as any)[name] = real[name];
  (fs.promises as any).stat = real.stat;
  if (wasElectron === undefined) delete (process.versions as any).electron;
  else Object.defineProperty(process.versions, 'electron', { value: wasElectron, configurable: true });
  store.mainProcess(null);
};
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const CFG = { model: 'sonnet', budget: 1 };
const describeOne = (dir: string, cfg: object) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'automation.json'), JSON.stringify(cfg));
  fs.writeFileSync(path.join(dir, 'задание.md'), 'x');
};

let n = 0;
/** The time of the program: moved forward by hand. */
let clock = 0;
const given = () => {
  const root = path.join(work, String(++n));
  // Its own folder on the server for each test: the answer about a folder is remembered for the whole process.
  const project = `${SHARE}\\project-${n}`;
  share = path.join(root, 'server');
  const data = path.join(root, 'data');
  const place = path.join(share, `project-${n}`);
  fs.mkdirSync(path.join(place, '.git', 'logs'), { recursive: true });
  fs.writeFileSync(path.join(place, '.git', 'logs', 'HEAD'), '');
  describeOne(path.join(data, 'automations', LISTENER), { ...CFG, events: { after: [REMOTE] } });
  describeOne(path.join(place, '.kermach', 'automations', 'automations', REMOTE), CFG);
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify({ projects: [{ path: project }] }));
  fs.writeFileSync(
    path.join(data, 'automations.json'),
    JSON.stringify({
      [LISTENER]: { dir: path.join(data, 'automations', LISTENER), project: '', on: true },
      [REMOTE]: { dir: `${project}\\.kermach\\automations\\automations\\${REMOTE}`, project, on: true },
    }),
  );
  const run = (stamp: string) => {
    const dir = path.join(place, '.kermach', 'automations', 'automation-runs', REMOTE, stamp);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'итог.json'), JSON.stringify({ status: 'done' }));
  };
  const started: string[] = [];
  const lines: string[] = [];
  const hub = events.createHub({
    dataDir: data,
    log: (s: string) => lines.push(s),
    launch: (id: string) => started.push(id),
    pluginOn: () => true,
    bag: () => ({}),
  });
  return { hub, run, started, lines, data, project };
};

// The paths of a Windows server: on the other systems path.join makes a local path of them.
describe.runIf(process.platform === 'win32')('automations of a project on a server', () => {
  beforeEach(() => {
    on = true;
    held = [];
    clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    stand();
    store.mainProcess(() => {});
    return () => {
      back();
      vi.restoreAllMocks();
    };
  });

  it('nothing waits for a server that is off from the start', async () => {
    const t = given();
    on = false;
    await t.hub.tick();
    clock += 2000;
    await t.hub.tick();
    expect(store.find(t.data, REMOTE)).toBe(null);
    expect(store.trashList(t.data, null)).toEqual([]);
    expect(() => store.create(t.data, { project: t.project, cfg: CFG, task: 'x' })).toThrow();
    expect(held).toEqual([]);
  });

  it('nothing waits for a server that stops answering later', async () => {
    const t = given();
    await t.hub.tick();
    expect(store.find(t.data, REMOTE)?.id).toBe(REMOTE);
    on = false;
    clock += 2000;
    await t.hub.tick();
    expect(held).toEqual([]);
  });

  it('a run made before the server came back is not a new one, and the next run is', async () => {
    const t = given();
    t.run('2026-12-29_100000');
    on = false;
    await t.hub.tick();
    on = true;
    // The first round asks in the background, the next one reads.
    clock += 61000;
    await t.hub.tick();
    await vi.waitFor(() => expect(alive.ok(t.project)).toBe(true));
    clock += 2000;
    await t.hub.tick();
    expect(t.started).toEqual([]);
    clock += 2000;
    t.run('2026-12-29_110000');
    await t.hub.tick();
    expect(t.started).toEqual([LISTENER]);
  });

  it('a silence of the server does not make old runs new', async () => {
    const t = given();
    t.run('2026-12-29_100000');
    await t.hub.tick();
    on = false;
    clock += 2000;
    await t.hub.tick();
    on = true;
    clock += 61000;
    await t.hub.tick();
    await vi.waitFor(() => expect(alive.ok(t.project)).toBe(true));
    clock += 2000;
    await t.hub.tick();
    expect(t.started).toEqual([]);
  });

  it('the watching of the folder does not read it while the server is silent, and takes no silence for a change', async () => {
    const soon = setTimeout;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const t = given();
    const read: string[] = [];
    const was = fs.promises.readdir;
    (fs.promises as any).readdir = async (p: any, ...rest: any[]) => {
      if (!onShare(p)) return (was as any)(p, ...rest);
      read.push(p);
      if (!on) throw Object.assign(new Error(`ENOENT ${p}`), { code: 'ENOENT' });
      return (was as any)(local(p), ...rest);
    };
    let changes = 0;
    const lap = async (ms: number) => {
      clock += ms;
      await vi.advanceTimersByTimeAsync(ms);
      // The round reads the local disk behind the server: it is over when nothing new is asked for.
      for (let was = -1; was !== read.length;) {
        was = read.length;
        await new Promise((ok) => soon(ok, 100));
      }
    };
    const w = app.pollDir(`${t.project}\\.kermach\\automations`, () => changes++);
    try {
      await lap(0);
      expect(read.length).toBeGreaterThan(0);
      on = false;
      read.length = 0;
      // A round waits for the answer no longer than its limit, 3 seconds.
      for (let i = 0; i < 5; i++) await lap(3000);
      expect([read, changes]).toEqual([[], 0]);
      on = true;
      // A silent server is asked again after a minute.
      clock += 61000;
      for (let i = 0; i < 3; i++) await lap(2000);
      expect(read.length).toBeGreaterThan(0);
      expect(changes).toBe(0);
    } finally {
      w.close();
      (fs.promises as any).readdir = was;
      vi.useRealTimers();
    }
  });
});
