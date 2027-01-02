// The settings of Credits are the choice of the person at this computer: they are kept in the data folder of the program, one
// file per project. What is written in the project folder is no setting; the panel says once what was on there.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
// The panel asks whether the folder is trusted; no answer is needed here, its jobs start no agent.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = fs.realpathSync.native(
  fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-settings-data-')),
);
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const { creditsSetup } = require('../../plugins/credits/window.js');
const CLI = path.join(import.meta.dirname, '..', '..', 'dist', 'bin', 'kermach.cjs');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-settings-')));
afterAll(() => {
  for (const d of [work, process.env.KERMACH_DATA!]) removeFolder(d);
});

const NOW = new Date(2026, 10, 20, 12).getTime();
const EVERYTHING_ON = { topup: true, days: 60, reserve: 0, batchAgents: true, batchThreshold: 1000 };
const DEFAULTS = { topup: false, days: 5, reserve: 5, notified: {}, batchThreshold: 5, batchAgents: false };

let made = 0;
/** A data folder with one grant that expires on this day. */
const newData = (expires = '2026-11-22') => {
  const data = path.join(work, `data-${++made}`);
  fs.mkdirSync(path.join(data, 'credits'), { recursive: true });
  const grant = { amount: 100, from: '2026-11-01', expires };
  fs.writeFileSync(path.join(data, 'credits', 'grants.json'), JSON.stringify([grant]));
  return data;
};
const settingsFile = (dir: string) => path.join(dir, '.kermach', 'credits', 'settings.json');
/** A project folder with a job in the queue and, if given, settings written in the folder. */
const newProject = (written?: object) => {
  const dir = path.join(work, `project-${++made}`);
  fs.mkdirSync(path.join(dir, '.kermach', 'credits'), { recursive: true });
  credits.add(dir, { title: 'A job of the queue', kind: 'запрос' });
  if (written) fs.writeFileSync(settingsFile(dir), JSON.stringify(written));
  return dir;
};
/**
 * The main part of the plugin for a window of this project; `started` is what it would have run. The person has queued the jobs of
 * the folder here, so only the settings can hold them back.
 */
const openWindow = (dir: string, data: string) => {
  for (const j of credits.read(dir)) origin.send(dir, data, j);
  const started: string[] = [];
  const part = credits({
    project: { path: dir },
    dataDir: path.join(data, 'plugins-data', 'credits'),
    runner: (_dir: string, cmd: string, id: string) => (started.push(`${cmd} ${id}`), 0),
    now: () => NOW,
    tickMs: 0,
    batchMs: -1,
  });
  return { started, call: part.handle };
};
/** A copy of the project as git keeps it: each of the two knows the other. */
const newCopy = (main: string, known = true) => {
  const dir = newProject();
  const own = path.join(main, '.git', 'worktrees', path.basename(dir));
  if (known) {
    fs.mkdirSync(own, { recursive: true });
    fs.writeFileSync(path.join(own, 'gitdir'), `${path.join(dir, '.git')}\n`);
  }
  fs.writeFileSync(path.join(dir, '.git'), `gitdir: ${own}\n`);
  return dir;
};

describe('what is written in the project folder', () => {
  it('starts no job of the queue', async () => {
    const { started, call } = openWindow(newProject(EVERYTHING_ON), newData());
    const step = await call('topupTick');
    expect(started).toEqual([]);
    expect(step.act).toBe('off');
  });

  it('is no setting: the window gets the defaults', async () => {
    const { call } = openWindow(newProject(EVERYTHING_ON), newData());
    expect((await call('list')).settings).toEqual(DEFAULTS);
  });

  it('does not raise the price above which a batch asks', async () => {
    const { call } = openWindow(newProject(EVERYTHING_ON), newData());
    const estimate = await call('batchEstimate', { instruction: 'Sum it up', model: 'haiku', lines: 'one line' });
    expect(estimate.threshold).toBe(5);
  });

  it('does not widen the days and the reserve of what the person switched on', async () => {
    const { started, call } = openWindow(newProject({ days: 60, reserve: 0 }), newData('2026-12-15'));
    await call('topup', true);
    expect(started).toEqual([]);
  });

  it('is not the threshold of a batch on schedule', () => {
    const { batchCap } = require('../../plugins/automations/run.js');
    const [dir, data] = [newProject({ batchThreshold: 2 }), newData()];
    expect(batchCap(dir, data)).toBe(5);
    credits.saveSettings(dir, data, { batchThreshold: 1 });
    expect(batchCap(dir, data)).toBe(1);
  });
});

describe('what the person switches on in the window', () => {
  it('works, stays for the next window, and the project folder is not written', async () => {
    const [dir, data] = [newProject(), newData()];
    const first = openWindow(dir, data);
    expect((await first.call('topup', true)).topup).toBe(true);
    expect(first.started).toEqual(['run c1']);
    await first.call('batchAgents', true);

    const next = openWindow(dir, data);
    expect((await next.call('list')).settings).toEqual({ ...DEFAULTS, topup: true, batchAgents: true });
    await next.call('topupTick');
    expect(next.started).toEqual(['run c1']);
    expect(fs.existsSync(settingsFile(dir))).toBe(false);
  });

  it('"Use up the balance" is off in a folder that is new on this computer', async () => {
    const [dir, data] = [newProject(), newData()];
    await openWindow(dir, data).call('topup', true);
    const copied = path.join(work, `project-${++made}`);
    fs.cpSync(dir, copied, { recursive: true });
    const { started, call } = openWindow(copied, data);
    expect((await call('list')).settings.topup).toBe(false);
    expect((await call('topupTick')).act).toBe('off');
    expect(started).toEqual([]);
  });

  it('"Use up the balance" is of this project only', async () => {
    const data = newData();
    await openWindow(newProject(), data).call('topup', true);
    const other = openWindow(newProject(), data);
    await other.call('topupTick');
    expect(other.started).toEqual([]);
  });

  it('a file of another project or a damaged one is not taken', async () => {
    const [dir, data] = [newProject(), newData()];
    await openWindow(dir, data).call('topup', true);
    const folder = path.join(data, 'credits', 'projects');
    const file = path.join(folder, fs.readdirSync(folder)[0]);
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const text of [JSON.stringify({ ...kept, project: 'another' }), '{"project":', 'null']) {
      fs.writeFileSync(file, text);
      expect((await openWindow(dir, data).call('list')).settings).toEqual(DEFAULTS);
    }
  });

  it('settings asked for without the data folder are an error, not the defaults', () => {
    expect(() => credits.settings(newProject())).toThrow();
  });
});

describe('a copy of the project', () => {
  it('has the batches of card agents from the project, and never its queue', async () => {
    const [dir, data] = [newProject(), newData()];
    const main = openWindow(dir, data);
    await main.call('topup', true);
    await main.call('batchAgents', true);
    const copy = openWindow(newCopy(dir), data);
    expect((await copy.call('list')).settings).toEqual({ ...DEFAULTS, batchAgents: true });
    await copy.call('topupTick');
    expect(copy.started).toEqual([]);
    await copy.call('batchAgents', false);
    expect((await copy.call('list')).settings.batchAgents).toBe(false);
    expect((await main.call('list')).settings.batchAgents).toBe(true);
  });

  it('a folder that only names the project has nothing from it', async () => {
    const [dir, data] = [newProject(), newData()];
    await openWindow(dir, data).call('batchAgents', true);
    const named = newCopy(dir, false);
    expect((await openWindow(named, data).call('list')).settings).toEqual(DEFAULTS);
    // Git knows the first line here, and the second one names the project.
    const other = newProject();
    const two = newCopy(other);
    fs.appendFileSync(path.join(two, '.git'), `gitdir: ${path.join(dir, '.git', 'worktrees', 'x')}\n`);
    fs.writeFileSync(
      path.join(two, '.git'),
      fs
        .readFileSync(path.join(two, '.git'), 'utf8')
        .replace(path.join('.git', 'worktrees'), path.join('.git', 'Worktrees')),
    );
    expect((await openWindow(two, data).call('list')).settings).toEqual(DEFAULTS);
  });

  // On Windows two slashes at the beginning are the address of a server; one that is off holds the only main process for 21 seconds.
  it.runIf(process.platform === 'win32')('a server named in .git is not asked for anything', async () => {
    const asked: string[] = [];
    const watch = (on: any, name: string) => {
      const real = on[name];
      vi.spyOn(on, name).mockImplementation((...a: any[]) => {
        if (typeof a[0] !== 'string' || !/^[\\/]{2}/.test(a[0])) return real.apply(on, a);
        asked.push(`${name} ${a[0]}`);
        throw Object.assign(new Error('no such server'), { code: 'ENOENT' });
      });
    };
    try {
      watch(fs.realpathSync, 'native');
      for (const name of ['readFileSync', 'statSync', 'openSync', 'readdirSync', 'existsSync']) watch(fs, name);
      const servers = [
        '//server/share/.git/worktrees/x',
        '\\\\server\\share\\.git\\worktrees\\x',
        '//.git/worktrees/x',
      ];
      for (const to of servers) {
        const dir = newProject(EVERYTHING_ON);
        fs.writeFileSync(path.join(dir, '.git'), `gitdir: ${to}\n`);
        const { started, call } = openWindow(dir, newData());
        const list = await call('list');
        await call('topupTick');
        expect(asked).toEqual([]);
        // No copy: the defaults, and the line about what was on in this folder.
        expect(list.settings).toEqual(DEFAULTS);
        expect(list.former).toEqual(['topup', 'batchAgents']);
        expect(started).toEqual([]);
      }
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('the line about what was on in the project folder', () => {
  it('is in the list until it was seen, and the folder stays as it was', async () => {
    const [dir, data] = [newProject(EVERYTHING_ON), newData()];
    const before = fs.readFileSync(settingsFile(dir), 'utf8');
    const { call } = openWindow(dir, data);
    expect((await call('list')).former).toEqual(['topup', 'batchAgents']);
    expect((await call('list')).former).toEqual(['topup', 'batchAgents']);
    await call('formerSeen');
    expect(await call('list')).not.toHaveProperty('former');
    expect(await openWindow(dir, data).call('list')).not.toHaveProperty('former');
    expect(fs.readFileSync(settingsFile(dir), 'utf8')).toBe(before);
  });

  it('is not there if nothing was on, and names only what is still off', async () => {
    const quiet = openWindow(newProject({ topup: false, days: 9 }), newData());
    expect(await quiet.call('list')).not.toHaveProperty('former');
    const { call } = openWindow(newProject(EVERYTHING_ON), newData());
    await call('batchAgents', true);
    expect((await call('list')).former).toEqual(['topup']);
  });
});

describe('the panel', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const element = (): any => {
    const parts = new Map<string, any>();
    return {
      style: {},
      dataset: {},
      hidden: false,
      innerHTML: '',
      parentElement: null,
      setAttribute() {},
      addEventListener() {},
      appendChild(el: any) {
        el.parentElement = this;
      },
      remove() {},
      contains: () => false,
      querySelectorAll: () => [],
      querySelector(s: string) {
        if (!parts.has(s)) parts.set(s, element());
        return parts.get(s);
      },
    };
  };

  it('shows the line when it is open, says so once, and keeps it while the window lives', async () => {
    vi.useFakeTimers();
    const [dir, data] = [newProject(EVERYTHING_ON), newData()];
    const main = openWindow(dir, data);
    const all: any[] = [];
    const made = () => (all.push(element()), all.at(-1));
    vi.stubGlobal('document', { createElement: made, head: element(), body: element(), activeElement: null });
    vi.stubGlobal('window', {});
    const calls: string[] = [];
    let row: any;
    let going = 0;
    // The clock is not the real one, but the files are read for real: the answers are waited for.
    const later = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await vi.waitFor(() => expect(going).toBe(0), { timeout: 20_000, interval: 10 });
      await vi.advanceTimersByTimeAsync(0);
    };
    const stop = creditsSetup({
      side: { appendChild: (el: any) => (row = el), hidden: true },
      right: element(),
      call: async (cmd: string, ...a: unknown[]) => {
        calls.push(cmd);
        going++;
        try {
          return await main.call(cmd, ...a);
        } finally {
          going--;
        }
      },
    });
    const panel = all.find((el) => el.id === 'plugin-credits-panel');
    const line = () => /data-former="([^"]*)"/.exec(panel.innerHTML)?.[1];
    const seen = () => calls.filter((c) => c === 'formerSeen').length;

    await later(20_000);
    expect(calls).toContain('list');
    expect(seen()).toBe(0);
    row.onclick();
    await later(10_000);
    expect(line()).toBe('topup batchAgents');
    expect(seen()).toBe(1);
    await main.call('topup', true);
    await later(10_000);
    expect(line()).toBe('batchAgents');
    await main.call('batchAgents', true);
    await later(10_000);
    expect(line()).toBeUndefined();
    expect(seen()).toBe(1);
    stop();
  });

  it('says that the folder is not trusted while it is so', { timeout: 60_000 }, async () => {
    vi.useFakeTimers();
    const [dir, data] = [newProject(), newData()];
    const main = openWindow(dir, data);
    const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
    const say = (answer: 'yes' | 'no') => trust.sayTrust(String(process.env.KERMACH_DATA), trust.lookAt(dir), answer);
    const all: any[] = [];
    const made = () => (all.push(element()), all.at(-1));
    vi.stubGlobal('document', { createElement: made, head: element(), body: element(), activeElement: null });
    vi.stubGlobal('window', {});
    let row: any;
    const stop = creditsSetup({
      side: { appendChild: (el: any) => (row = el), hidden: true },
      right: element(),
      call: main.call,
    });
    const shown = () => all.find((el) => el.id === 'plugin-credits-panel').innerHTML.includes('Этой папке не доверяют');
    const becomes = (what: boolean) =>
      vi.waitFor(
        async () => {
          await vi.advanceTimersByTimeAsync(1000);
          expect(shown()).toBe(what);
        },
        { timeout: 20_000, interval: 10 },
      );
    say('no');
    row.onclick();
    await becomes(true);
    say('yes');
    await becomes(false);
    // At the job itself: what its process waits for, and "running" when it goes on.
    const j = credits.read(dir)[0];
    credits.patchHead(j.file, { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });
    const says = (text: string) =>
      vi.waitFor(
        async () => {
          await vi.advanceTimersByTimeAsync(3000);
          expect(all.find((el) => el.id === 'plugin-credits-panel').innerHTML).toContain(text);
        },
        { timeout: 20_000, interval: 10 },
      );
    for (const [what, text] of [
      ['agent', '<i class="k-sign" data-k="needs"></i>ждёт вашего ответа о папке'],
      ['check', '<i class="k-sign" data-k="needs"></i>агент закончил, проверка его работы ждёт вашего ответа о папке'],
      ['other', '<i class="k-sign" data-k="needs"></i>ждёт: сейчас не узнать, доверяют ли папке'],
      [null, '<i class="k-sign" data-k="working"></i>идёт'],
    ] as const) {
      origin.waiting(dir, data, j.id, what);
      await says(text);
    }
    stop();
  });
});

describe('kermach batch allow', { timeout: 120_000 }, () => {
  const kermach = (dir: string, data: string, args: string[], more: Record<string, string> = {}) => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
    delete env.ELECTRON_RUN_AS_NODE;
    const own = { KERMACH_PIPE: guard.mintPipe('test'), KERMACH_DATA: data, APPDATA: path.join(work, 'appdata') };
    return spawnSync(process.execPath, [CLI, ...args], {
      cwd: dir,
      env: guard.childOptions({ ...env, ...own, ...more }),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
    });
  };
  const AGENT = { KERMACH_CARD: 't12' };
  const AUTOMATION = { KERMACH_AUTOMATION: 'a-1234abcd' };

  it('does not switch it on from a terminal: only the window does', () => {
    const [dir, data] = [newProject(), newData()];
    for (const who of [{}, AGENT, AUTOMATION]) {
      const r = kermach(dir, data, ['batch', 'allow', 'on'], who);
      expect(r.status).toBe(5);
      expect(r.stderr).toMatch(/«Кредиты»/);
      expect(credits.settings(dir, data).batchAgents).toBe(false);
      expect(fs.existsSync(settingsFile(dir))).toBe(false);
    }
  });

  it('shows the setting to everyone, and not the one of the folder', () => {
    const [dir, data] = [newProject(EVERYTHING_ON), newData()];
    for (const who of [{}, AGENT, AUTOMATION]) {
      const r = kermach(dir, data, ['batch', 'allow'], who);
      expect([r.status, r.stdout]).toEqual([0, '«Агенты карт могут отправлять пачки»: выключено\n']);
    }
    credits.saveSettings(dir, data, { batchAgents: true });
    expect(kermach(dir, data, ['batch', 'allow'], AGENT).stdout).toMatch(/: включено\n$/);
  });

  it('switches it off, but not from the tab of an agent', () => {
    const [dir, data] = [newProject(), newData()];
    credits.saveSettings(dir, data, { batchAgents: true });
    for (const who of [AGENT, AUTOMATION]) expect(kermach(dir, data, ['batch', 'allow', 'off'], who).status).toBe(5);
    expect(credits.settings(dir, data).batchAgents).toBe(true);
    expect(kermach(dir, data, ['batch', 'allow', 'off']).status).toBe(0);
    expect(credits.settings(dir, data).batchAgents).toBe(false);
  });

  it('the estimate of a batch on schedule has the threshold of this computer', () => {
    const [dir, data] = [newProject({ batchThreshold: 0 }), newData()];
    fs.writeFileSync(path.join(dir, 'note.md'), 'one line');
    const ask = ['auto', 'estimate', '--batch', '--files', 'note.md', '--text', 'Sum it up', '--model', 'haiku'];
    const threshold = () => /Порог одной пачки — ([$][0-9.,]+)/.exec(kermach(dir, data, ask).stdout)?.[1];
    expect(threshold()).toBe('$5');
    credits.saveSettings(dir, data, { batchThreshold: 1 });
    expect(threshold()).toBe('$1');
  });

  it('a card agent sends no batch because the folder says so', () => {
    const [dir, data] = [newProject(EVERYTHING_ON), newData()];
    const send = ['batch', 'new', '--prompt', 'Sum it up', '--files', 'none-*.md'];
    expect(kermach(dir, data, send, AGENT).status).toBe(5);
    // Allowed by the person: the refusal is about the empty mask now.
    credits.saveSettings(dir, data, { batchAgents: true });
    const r = kermach(dir, data, send, AGENT);
    expect([r.status, r.stderr]).toEqual([1, expect.stringMatching(/нечего отправлять/)]);
  });
});

describe('a file that another process reads right now', () => {
  afterEach(() => vi.restoreAllMocks());
  /** The first calls end as Windows ends them while the file is read. */
  const busy = (name: 'renameSync' | 'readFileSync', times: number) => {
    const real = fs[name] as (...a: any[]) => unknown;
    let left = times;
    vi.spyOn(fs, name).mockImplementation(((...a: any[]) => {
      if (left-- > 0) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      return real.apply(fs, a);
    }) as never);
  };
  const names = (data: string) => (fs.readdirSync(data, { recursive: true }) as string[]).filter((n) => /tmp/.test(n));

  it('the settings are written', () => {
    const [dir, data] = [newProject(), newData()];
    busy('renameSync', 2);
    expect(credits.saveSettings(dir, data, { days: 9 }).days).toBe(9);
    expect(names(data)).toEqual([]);
  });

  it('a change keeps the other settings', () => {
    const [dir, data] = [newProject(), newData()];
    credits.saveSettings(dir, data, { days: 9 });
    busy('readFileSync', 2);
    credits.saveSettings(dir, data, { reserve: 1 });
    expect(credits.settings(dir, data)).toMatchObject({ days: 9, reserve: 1 });
  });

  it('a grant is added, and the ones before it stay', () => {
    const data = newData();
    busy('renameSync', 2);
    credits.addGrant(data, { amount: 50, expires: '2027-01-20' });
    vi.restoreAllMocks();
    busy('readFileSync', 2);
    credits.addGrant(data, { amount: 70, expires: '2027-02-20' });
    expect(credits.grants(data).map((g: { amount: number }) => g.amount)).toEqual([100, 50, 70]);
    expect(names(data)).toEqual([]);
  });

  it('one that cannot be read for long: the change is refused, and what was there stays', () => {
    const [dir, data] = [newProject(), newData()];
    credits.saveSettings(dir, data, { days: 9 });
    busy('readFileSync', 1000);
    expect(() => credits.saveSettings(dir, data, { reserve: 1 })).toThrow('EPERM');
    expect(() => credits.addGrant(data, { amount: 50, expires: '2027-01-20' })).toThrow('EPERM');
    expect(() => credits.removeGrant(data, '2026-11-22')).toThrow('EPERM');
    vi.restoreAllMocks();
    expect(credits.settings(dir, data)).toMatchObject({ days: 9, reserve: 5 });
    expect(credits.grants(data)).toHaveLength(1);
  });

  it('one that stays busy: the change is refused, what was there stays, and no file is left beside it', () => {
    const [dir, data] = [newProject(), newData()];
    credits.saveSettings(dir, data, { days: 9 });
    busy('renameSync', 100);
    expect(() => credits.saveSettings(dir, data, { days: 3 })).toThrow('EPERM');
    expect(() => credits.addGrant(data, { amount: 50, expires: '2027-01-20' })).toThrow('EPERM');
    expect(credits.settings(dir, data).days).toBe(9);
    expect(names(data)).toEqual([]);
  });
});
