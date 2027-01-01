// The question "Do you trust this folder?" (main/trust-ask.ts, main/ipc/trust.ts, the build as the app loads it): a window
// answers by the number of a question the program has asked it, never by a path. The answer is written only for the
// folder that was shown and only if it is still the same. The daemon is a stand-in, nothing is started.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
// Stands Electron in before main is loaded.
import { misfit } from './projects-window-harness.ts';

const require = createRequire(import.meta.url);
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-trust-ask-')));
const DATA = String(process.env.KERMACH_DATA);
/** As the program names a folder: in full, also when the temporary folder has a short name (RUNNER~1). */
const named = (dir: string) => fs.realpathSync.native(dir);
afterAll(() => {
  for (const d of [work, DATA]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});
const ask = require('../../dist/main/trust-ask.js') as typeof import('../../main/trust-ask.ts');
const wire = require('../../dist/main/ipc/trust.js') as typeof import('../../main/ipc/trust.ts');
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const service = require('../../dist/main/terminals/service.js');
const tabTrust =
  require('../../dist/main/terminals/tab-trust.js') as typeof import('../../main/terminals/tab-trust.ts');
const projects = require('../../dist/main/projects.js');
const handlers = require('../../dist/main/terminals/handlers.js') as typeof import('../../main/terminals/handlers.ts');
const shared = require('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');
const projectWindow = require('../../dist/main/project-window.js');
const programs = require('../../dist/main/find-program.js');
programs.findProgram = () => ({ file: process.execPath, pre: ['-e', '0'] });
require('../../dist/main/agents.js').pokeShells = () => {};

let count = 0;
const folder = (name = 'p') => {
  const dir = path.join(work, `${name}${++count}`);
  fs.mkdirSync(dir);
  return dir;
};
const stOf = (dir: string) => trust.trustOf(DATA, dir).st;
/** A window, and what it was sent. */
type Win = { id: number; sent: string[]; gone: () => void; wc: any };
const wins: Win[] = [];
function aWindow(url = 'kermach-app://app/renderer/dist/project.html'): Win {
  const sent: string[] = [];
  let gone = () => {};
  const wc = {
    id: ++count,
    mainFrame: { url },
    isDestroyed: () => false,
    getType: () => 'window',
    getURL: () => url,
    once: (_: string, fn: () => void) => void (gone = fn),
    send: (ch: string) => sent.push(ch),
  };
  const w = { id: wc.id, sent, gone: () => gone(), wc };
  wins.push(w);
  return w;
}
projectWindow.openWindows = () => wins.map((w) => w.wc);
const started = vi.fn(async () => {});
const reallyStart = service.startTrusted;
beforeEach(() => {
  wins.length = 0;
  started.mockClear();
  service.startTrusted = started;
});
/** The question a window got: its number is there. */
const asked = async (w: Win, dir: string) => {
  const q = await ask.look(w.wc, dir);
  expect(q.ask).toBeTypeOf('string');
  return q as typeof q & { ask: string };
};

describe('the answer of a window', () => {
  it('"Trust" is written for the folder that was shown, the tabs start and every project window hears of it', async () => {
    const [w, other, dir] = [aWindow(), aWindow(), folder()];
    const q = await asked(w, dir);
    expect(q).toMatchObject({ st: 'ask', project: dir, top: '' });
    expect(started).not.toHaveBeenCalled();
    expect(await ask.answer(w.wc, q.ask, true)).toMatchObject({ st: 'yes', project: dir });
    expect(stOf(dir)).toBe('yes');
    expect(started).toHaveBeenCalledTimes(1);
    for (const x of [w, other]) expect(x.sent).toEqual(['project:changed']);
  });

  it('the window gets the path as it is shown to a person; the answer is about the folder itself', async () => {
    const [w, above] = [aWindow(), folder()];
    const dir = path.join(above, `a\u202Eb${'\u00a0'.repeat(3)}c`);
    fs.mkdirSync(dir);
    const shown = path.join(above, 'a<U+202E>b<U+00A0><U+00A0><U+00A0>c');
    const q = await asked(w, dir);
    expect(q).toMatchObject({ st: 'ask', project: shown });
    expect((await tabTrust.notTrusted(dir))?.error).toContain(shown);
    expect(await ask.answer(w.wc, q.ask, true)).toMatchObject({ st: 'yes', project: shown });
    expect(stOf(dir)).toBe('yes');
  });

  it('"Not now" is kept, starts nothing, and there is a new question for a new press', async () => {
    const [w, dir] = [aWindow(), folder()];
    const no: any = await ask.answer(w.wc, (await asked(w, dir)).ask, false);
    expect(no).toMatchObject({ st: 'no', project: dir, ask: expect.any(String) });
    expect(started).not.toHaveBeenCalled();
    expect(w.sent).toEqual(['project:changed']);
    expect(await ask.answer(w.wc, no.ask, true)).toMatchObject({ st: 'yes' });
  });

  it('a number counts once, in the window it was given to, and only while that window is there', async () => {
    const [w, other, dir] = [aWindow(), aWindow(), folder()];
    const q = await asked(w, dir);
    expect(await ask.answer(other.wc, q.ask, true)).toHaveProperty('error');
    expect(await ask.answer(w.wc, dir, true)).toHaveProperty('error');
    expect(stOf(dir)).toBe('ask');
    expect(await ask.answer(w.wc, q.ask, false)).toMatchObject({ st: 'no' });
    expect(await ask.answer(w.wc, q.ask, true)).toHaveProperty('error');
    expect(stOf(dir)).toBe('no');
    const again = await asked(w, dir);
    w.gone();
    expect(await ask.answer(w.wc, again.ask, true)).toHaveProperty('error');
    expect(stOf(dir)).toBe('no');
  });

  it('the folder is another one by now: nothing is written, the new question comes back', async () => {
    const [w, above] = [aWindow(), folder()];
    const dir = path.join(above, 'inner');
    fs.mkdirSync(dir);
    const q = await asked(w, dir);
    expect(q.top).toBe('');
    // A repository has come above: git would take its settings.
    fs.mkdirSync(path.join(above, '.git', 'objects'), { recursive: true });
    fs.mkdirSync(path.join(above, '.git', 'refs'));
    fs.writeFileSync(path.join(above, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    const next: any = await ask.answer(w.wc, q.ask, true);
    expect(next).toMatchObject({ st: 'ask', project: dir, top: above, ask: expect.any(String) });
    expect(next.ask).not.toBe(q.ask);
    expect(stOf(dir)).toBe('ask');
    expect(started).not.toHaveBeenCalled();
    expect(await ask.answer(w.wc, next.ask, true)).toMatchObject({ st: 'yes', top: above });
  });

  it('another window has said yes in the meantime: "Not now" to the old question does not take it back', async () => {
    const [w, other, dir] = [aWindow(), aWindow(), folder()];
    const [q, o] = [await asked(w, dir), await asked(other, dir)];
    await ask.answer(other.wc, o.ask, true);
    expect(await ask.answer(w.wc, q.ask, false)).toMatchObject({ st: 'yes' });
    expect(stOf(dir)).toBe('yes');
  });

  it('the person takes the trust back: of this very folder, though it has the answer of the one above', async () => {
    const [w, above] = [aWindow(), folder()];
    const dir = path.join(above, 'inner');
    fs.mkdirSync(dir);
    trust.sayTrust(DATA, trust.lookAt(above), 'yes');
    const q = await asked(w, dir);
    expect(q).toMatchObject({ st: 'yes', project: dir });
    expect(await ask.answer(w.wc, q.ask, false)).toMatchObject({ st: 'no', project: dir });
    expect([stOf(dir), stOf(above)]).toEqual(['no', 'yes']);
  });

  it('the trust taken back stops the tabs of the folder and of what goes with it, and no other', async () => {
    const [w, dir, other] = [aWindow(), folder(), folder()];
    const inner = path.join(dir, 'inner');
    fs.mkdirSync(inner);
    for (const d of [dir, other]) trust.sayTrust(DATA, trust.lookAt(d), 'yes');
    const killed: string[] = [];
    const sessions = [dir, inner, other].map((cwd, i) => ({ sid: `s${i}`, cwd, project: dir, cols: 90, rows: 20 }));
    shared.state.client = {
      request: async (cmd: string, a: any) =>
        cmd === 'kill' ? killed.push(a.sid) : { sessions: sessions.filter((s) => !killed.includes(s.sid)) },
    } as any;
    expect(await ask.answer(w.wc, (await asked(w, dir)).ask, false)).toMatchObject({ st: 'no' });
    expect(killed).toEqual(['s0', 's1']);
    expect(w.sent).toEqual(['project:changed']);
    // They wait for a new "yes" as the tabs that did not start at the opening of the window, and say why.
    const waits = tabTrust.keptOf(projects.projectId(dir));
    expect(waits?.p.path).toBe(dir);
    expect([...(waits?.tabs ?? [])]).toEqual([
      ['s0', { dir, cols: 90, rows: 20 }],
      ['s1', { dir: inner, cols: 90, rows: 20 }],
    ]);
    expect(shared.notices.get('s0')).toContain('«Доверять»');
    expect(['s0', 's1', 's2'].map(tabTrust.waits)).toEqual([true, true, false]);
    expect(shared.notices.has('s2')).toBe(false);
    // "Not now" to a folder that was never trusted has nothing to stop.
    killed.length = 0;
    const fresh = folder();
    await ask.answer(w.wc, (await asked(w, fresh)).ask, false);
    expect(killed).toEqual([]);
    shared.state.client = null as any;
  });

  it('"Not now" to a repository in the folder of a run stops the tab of the automation there; an answer about another folder does not', async () => {
    const [w, dir] = [aWindow(), folder()];
    trust.sayTrust(DATA, trust.lookAt(dir), 'yes');
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    const inner = path.join(run, 'inner');
    fs.mkdirSync(path.join(run, '.git'), { recursive: true });
    fs.mkdirSync(inner);
    const killed: string[] = [];
    const extra = { auto: true };
    const sessions = [run, inner].map((cwd, i) => ({
      sid: `r${i}`,
      cwd,
      project: dir,
      meta: { extra: { ...extra, cwd } },
    }));
    shared.state.client = {
      request: async (cmd: string, a: any) =>
        cmd === 'kill' ? killed.push(a.sid) : { sessions: sessions.filter((s) => !killed.includes(s.sid)) },
    } as any;
    await ask.answer(w.wc, (await asked(w, dir)).ask, false);
    expect(killed).toEqual([]);
    const q = await asked(w, run);
    // The question says that an automation may be at work there; one about a folder of no automation, or after "no", does not.
    expect(q).toMatchObject({ st: 'ask', project: named(run), auto: true });
    expect(await asked(w, folder())).not.toHaveProperty('auto');
    // Nor one about a clone below the folder it works in: a "no" to that leaves the automation at work.
    const clone = path.join(run, 'work', 'clone');
    fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
    expect(await asked(w, clone)).not.toHaveProperty('auto');
    const no = await ask.answer(w.wc, q.ask, false);
    expect(no).toMatchObject({ st: 'no', project: named(run) });
    expect(no).not.toHaveProperty('auto');
    expect(killed).toEqual(['r0', 'r1']);
    shared.state.client = null as any;
  });

  it('a tab that appears while the others are being stopped is stopped too, one of another folder is not', async () => {
    const [w, dir, other] = [aWindow(), folder(), folder()];
    trust.sayTrust(DATA, trust.lookAt(dir), 'yes');
    const tab = (sid: string, cwd: string) => ({ sid, cwd, project: dir, cols: 90, rows: 20 });
    let sessions = [tab('early', dir)];
    const killed: string[] = [];
    shared.state.client = {
      request: async (cmd: string, a: any) => {
        if (cmd !== 'kill') return { sessions: [...sessions] };
        killed.push(a.sid);
        sessions = sessions.filter((s) => s.sid !== a.sid);
        if (a.sid === 'early') sessions.push(tab('late', dir), tab('apart', other));
        return {};
      },
    } as any;
    const now = await ask.answer(w.wc, (await asked(w, dir)).ask, false);
    shared.state.client = null as any;
    expect(now).toMatchObject({ st: 'no' });
    expect(now).not.toHaveProperty('left');
    expect(killed).toEqual(['early', 'late']);
    expect([...(tabTrust.keptOf(projects.projectId(dir))?.tabs.keys() ?? [])]).toEqual(['early', 'late']);
  });

  it('the answer about another folder cannot be read for a moment: its tab goes on', async () => {
    const [w, dir, other] = [aWindow(), folder(), folder()];
    for (const d of [dir, other]) trust.sayTrust(DATA, trust.lookAt(d), 'yes');
    const tab = (sid: string, cwd: string) => ({ sid, cwd, project: cwd, cols: 90, rows: 20 });
    let sessions = [tab('here', dir), tab('apart', other)];
    const killed: string[] = [];
    let back = () => {};
    shared.state.client = {
      request: async (cmd: string, a: any) => {
        if (cmd !== 'kill') return { sessions: [...sessions] };
        killed.push(a.sid);
        sessions = sessions.filter((s) => s.sid !== a.sid);
        let times = 3;
        back = trust.useFiles({
          read: (file, max) => {
            if (path.basename(path.dirname(file)) === 'folder-trust' && times-- > 0) throw new Error('EBUSY');
            return trust.nodeFiles.read(file, max);
          },
        });
        return {};
      },
    } as any;
    const now = await ask.answer(w.wc, (await asked(w, dir)).ask, false);
    back();
    shared.state.client = null as any;
    expect(now).toMatchObject({ st: 'no' });
    expect(killed).toEqual(['here']);
  });

  it('the answers go one after another: the last one stays', async () => {
    const [w, other, dir] = [aWindow(), aWindow(), folder()];
    trust.sayTrust(DATA, trust.lookAt(dir), 'yes');
    let go = (): void => {};
    const held = new Promise<void>((r) => (go = r));
    shared.state.client = { request: async () => (await held, { sessions: [] }) } as any;
    const [q, o] = [await asked(w, dir), await asked(other, dir)];
    const answers = [ask.answer(w.wc, q.ask, false), ask.answer(other.wc, o.ask, true)];
    await new Promise((r) => setTimeout(r, 50));
    go();
    expect(await Promise.all(answers)).toMatchObject([{ st: 'no' }, { st: 'yes' }]);
    shared.state.client = null as any;
    expect(stOf(dir)).toBe('yes');
  });

  describe('the tabs could not be stopped: the answer is written, and the window is told', () => {
    const live = (dir: string) => ({ sessions: [{ sid: 'x', cwd: dir, project: dir, cols: 80, rows: 24 }] });
    const lost = () => Promise.reject(new Error('the link is lost'));
    const never = () => new Promise(() => {});
    for (const [what, request] of [
      [
        'the daemon does not take the stop',
        (dir: string) => async (cmd: string) => (cmd === 'kill' ? lost() : live(dir)),
      ],
      ['they go on after it', (dir: string) => async (cmd: string) => (cmd === 'kill' ? {} : live(dir))],
      ['the link is lost', () => lost],
      ['the daemon is silent', () => never],
      ['there is no daemon', null],
    ] as const)
      it(what, async () => {
        const [w, dir] = [aWindow(), folder()];
        trust.sayTrust(DATA, trust.lookAt(dir), 'yes');
        const q = await asked(w, dir);
        shared.state.client = request && ({ request: request(dir) } as any);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
        try {
          const answer = ask.answer(w.wc, q.ask, false);
          for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(500);
          const now = await answer;
          expect(now).toMatchObject({ st: 'no', left: true, ask: expect.any(String) });
          expect(misfit('trust:answer', now)).toBe('');
        } finally {
          vi.useRealTimers();
          shared.state.client = null as any;
        }
        expect(stOf(dir)).toBe('no');
        expect(w.sent).toEqual(['project:changed']);
      });
  });

  it('a damaged answer is mended; a silent server and a path that is not full cannot be answered', async () => {
    const [w, dir] = [aWindow(), folder()];
    const store = path.join(DATA, 'folder-trust');
    const have = new Set(fs.existsSync(store) ? fs.readdirSync(store) : []);
    trust.sayTrust(DATA, trust.lookAt(dir), 'yes');
    const file = fs.readdirSync(store).find((f) => !have.has(f) && f !== 'list-carried.json')!;
    fs.writeFileSync(path.join(store, file), '{');
    const q = await asked(w, dir);
    expect(q).toMatchObject({ st: 'broken', why: 'damaged', project: dir });
    expect(await ask.answer(w.wc, q.ask, true)).toMatchObject({ st: 'yes' });

    if (process.platform === 'win32') {
      const share = '//kermach-test-off/share/work'.replaceAll('/', path.sep);
      trust.sayTrust(DATA, { project: share, top: '' }, 'yes');
      const back = trust.useFiles({ alive: () => false, reach: async () => {} });
      const far = await ask.look(w.wc, path.join(share, 'inner'));
      back();
      expect(far).toMatchObject({ st: 'broken', why: 'offline' });
      expect(far.ask).toBeUndefined();
    }
    expect((await ask.look(w.wc, 'not a full path')).ask).toBeUndefined();
  });

  it('an answer that cannot be written is an error in words, nothing starts, and the person can press again', async () => {
    const [w, dir] = [aWindow(), folder()];
    const q = await asked(w, dir);
    const back = trust.useFiles({
      replace: () => {
        throw new Error('no space');
      },
    });
    const r = await ask.answer(w.wc, q.ask, true);
    back();
    expect(r).toMatchObject({ error: expect.stringContaining('no space') });
    expect(stOf(dir)).toBe('ask');
    expect(started).not.toHaveBeenCalled();
    expect(await ask.answer(w.wc, q.ask, true)).toMatchObject({ st: 'yes' });
  });
});

describe('the channels', () => {
  const served = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  adapter._use({
    ipcMain: { handle: (ch: string, fn: any) => void served.set(ch, fn), on: () => {} },
    log: () => {},
    loadAfterMs: 0,
  } as any);
  /** The Projects window, and the folders of its list by their id; a project window has the one under its number. */
  let list: any = null;
  const dirs = new Map<string, string>();
  wire.register((wc: any, id: unknown) => dirs.get(wc === list ? String(id) : `wc${wc.id}`) ?? '');
  const call = (ch: string, w: Win, frame: unknown, ...a: unknown[]) =>
    served.get(ch)!({ sender: w.wc, senderFrame: frame }, ...a) as Promise<any>;

  it('a project window asks about its own project, the Projects window about one of its list; no path is taken', async () => {
    const [w, all, mine, other] = [aWindow(), aWindow(), folder(), folder()];
    list = all.wc;
    dirs.set(`wc${w.id}`, mine).set('other', other);
    expect(await call('trust:look', w, w.wc.mainFrame, 'other')).toMatchObject({ project: mine });
    const q = await call('trust:look', all, all.wc.mainFrame, 'other');
    expect(q).toMatchObject({ st: 'ask', project: other });
    expect(misfit('trust:look', q)).toBe('');
    expect(await call('trust:look', all, all.wc.mainFrame, other)).toHaveProperty('error');
    const r = await call('trust:answer', all, all.wc.mainFrame, q.ask, true);
    expect(misfit('trust:answer', r)).toBe('');
    expect([stOf(other), stOf(mine)]).toEqual(['yes', 'ask']);
  });

  it('a page that is not of the program gets the refusal: a site, a frame, a window of a plugin', async () => {
    const [w, dir] = [aWindow(), folder()];
    dirs.set(`wc${w.id}`, dir);
    const q = await call('trust:look', w, w.wc.mainFrame);
    const plugin = aWindow('kermach-app://app/plugins/automations/window.html');
    const refused = { error: 'вызов не из окна программы' };
    for (const [who, frame] of [
      [w, { url: 'https://example.com/' }],
      [w, { url: w.wc.mainFrame.url }],
      [plugin, plugin.wc.mainFrame],
    ] as const) {
      expect(await call('trust:look', who, frame)).toEqual(refused);
      expect(await call('trust:answer', who, frame, q.ask, true)).toEqual(refused);
    }
    for (const word of ['yes', 1, undefined])
      expect(await call('trust:answer', w, w.wc.mainFrame, q.ask, word)).toHaveProperty('error');
    expect(stOf(dir)).toBe('ask');
  });
});

describe('a tab the person opens', () => {
  const made: string[] = [];
  const daemon = {
    hooksSettings: '',
    codexHookArgs: [],
    on: () => {},
    off: () => {},
    attach: async () => ({}),
    request: async (cmd: string, a: any) => {
      if (cmd !== 'create') return { sessions: [] };
      made.push(a.cwd);
      return { session: { ...a, sid: `s${++count}`, pid: 1 } };
    },
  };
  const on = handlers.start({ dataDir: DATA, log: () => {}, daemon: Promise.resolve(daemon) } as any, {
    fromId: () => null,
    projectWindows: () => [],
    windowOf: () => null,
    onQuit: () => {},
    emit: (() => {}) as any,
  })!;

  it('is refused with the number of a question; one of a plugin without it', async () => {
    shared.state.client = daemon as any;
    service.startTrusted = reallyStart;
    const [w, dir] = [aWindow(), folder()];
    const p = { id: `p${count}`, path: dir } as any;
    const plugin: any = await on.create(w.wc, p, 'shell', 80, 24, undefined);
    expect(plugin).toMatchObject({ code: 'UNTRUSTED', trust: { st: 'ask' } });
    expect(plugin.trust.ask).toBeUndefined();
    const human: any = await on.create(w.wc, p, 'shell', 80, 24, { human: true });
    expect(human).toMatchObject({ code: 'UNTRUSTED', trust: { st: 'ask', project: dir, ask: expect.any(String) } });
    expect(misfit('term:create', human)).toBe('');
    expect(await ask.answer(w.wc, human.trust.ask, true)).toMatchObject({ st: 'yes' });
    expect(made).toEqual([]);
    expect((await on.create(w.wc, p, 'shell', 80, 24, { human: true })) as any).not.toHaveProperty('code');
    expect(made).toEqual([dir]);
  });
});
