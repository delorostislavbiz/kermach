// No tab starts in a folder the person has not trusted (main/terminals, the build as the app loads it): neither an agent
// nor a plain terminal, neither a new tab nor one of the tab file. A refused tab leaves nothing behind; a tab of the file
// stays there with its conversation, and starts after the answer in the same program.
// The daemon is a stand-in that writes down every request, the agents are never started.
import '../unit/test-names.ts';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
// Stands Electron in before main is loaded.
import './projects-window-harness.ts';

const require = createRequire(import.meta.url);
// The real path: a temporary folder of Windows may come in the short spelling.
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-tab-trust-')));
const DATA = String(process.env.KERMACH_DATA);
/** As the program names a folder: in full, also when the temporary folder has a short name (RUNNER~1). */
const named = (dir: string) => fs.realpathSync.native(dir);
afterAll(() => {
  for (const d of [work, DATA]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
const CLAUDE = path.join(work, 'claude');
process.env.CLAUDE_CONFIG_DIR = CLAUDE;
fs.mkdirSync(path.join(CLAUDE, 'projects', 'x'), { recursive: true });
fs.writeFileSync(path.join(CLAUDE, '.claude.json'), JSON.stringify({ mcpServers: { one: { command: 'one' } } }));

const terminals = require('../../dist/main/terminals.js') as typeof import('../../main/terminals.ts');
const service = require('../../dist/main/terminals/service.js') as typeof import('../../main/terminals/service.ts');
const tabTrust =
  require('../../dist/main/terminals/tab-trust.js') as typeof import('../../main/terminals/tab-trust.ts');
const handlers = require('../../dist/main/terminals/handlers.js') as typeof import('../../main/terminals/handlers.ts');
const shared = require('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');
const tabs = require('../../dist/main/tabs.js') as typeof import('../../main/tabs.ts');
const projects = require('../../dist/main/projects.js') as typeof import('../../main/projects.ts');
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const projectWindow = require('../../dist/main/project-window.js');
const dirAlive = require('../../dist/main/dir-alive.js');
const programs = require('../../dist/main/find-program.js');
const agents = require('../../dist/main/agents.js');
// The agent is never the real one, and the daemon below does not start it either.
programs.findProgram = () => ({ file: process.execPath, pre: ['-e', '0'] });
agents.pokeShells = () => {};

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
const say = (dir: string, answer: 'yes' | 'no' = 'yes') => trust.sayTrust(DATA, trust.lookAt(dir), answer);
type Project = { id: string; path: string };
let count = 0;
const folder = (name = 'p') => {
  const dir = path.join(work, `${name}${++count}`);
  fs.mkdirSync(dir);
  return dir;
};
const asProject = (dir: string): Project => ({ id: projects.projectId(dir), path: dir });
const newProject = () => asProject(folder());
/** A conversation of Claude that is on the disk. */
const conversation = () => {
  const id = crypto.randomUUID();
  fs.writeFileSync(path.join(CLAUDE, 'projects', 'x', `${id}.jsonl`), '{}\n');
  return id;
};

/** Every request to the daemon, and what it holds. */
let asked: [string, any][] = [];
let sessions: any[] = [];
/** What happens while the daemon has made a terminal and its answer is on the way. */
let meanwhile: () => unknown = () => {};
const made = () => asked.filter(([cmd]) => cmd === 'create').map(([, a]) => a);
/** What could have started a program: all but the reading of the list. */
const starts = () => asked.filter(([cmd]) => !['list', 'sleep'].includes(cmd)).map(([cmd]) => cmd);
const daemon = {
  hooksSettings: '',
  codexHookArgs: ['-c', 'x=1'],
  on: () => {},
  off: () => {},
  request: async (cmd: string, a: any) => {
    asked.push([cmd, a]);
    if (cmd === 'list') return { sessions: [...sessions] };
    if (cmd === 'kill') sessions = sessions.filter((s) => s.sid !== a.sid);
    if (cmd !== 'create') return {};
    const session = { ...a, sid: `s${++count}`, pid: 1, createdAt: new Date().toISOString() };
    sessions.push(session);
    await meanwhile();
    return { session };
  },
};
/** The open project windows, and what they were sent. */
const open = new Map<string, any>();
const windowOf = (id: string) => open.get(id) ?? null;
projectWindow.windowFor = windowOf;
/** A window of the project that reads its list again at each term:changed, as the page does: the lists it got. */
function openWindow(p: Project) {
  const lists: any[][] = [];
  const read = async () => {
    const r: any = await on.list(webContents as any, p, {});
    lists.push(r.sessions);
  };
  const webContents = {
    id: ++count,
    isDestroyed: () => false,
    getURL: () => '',
    once: () => {},
    send: (ch: string) => {
      if (ch === 'term:changed') void read();
    },
  };
  open.set(p.id, { isDestroyed: () => false, webContents });
  return { lists, webContents };
}
const journal: string[] = [];
const ctx = { dataDir: DATA, log: (m: string) => journal.push(m), daemon: Promise.resolve(daemon) } as any;
const on = handlers.start(ctx, {
  fromId: () => null,
  projectWindows: () => [],
  windowOf: (id) => windowOf(id)?.webContents ?? null,
  onQuit: () => {},
  emit: ((wc: any, ch: string, ...a: unknown[]) => wc.send(ch, ...a)) as any,
})!;

beforeEach(() => {
  asked = [];
  sessions = [];
  meanwhile = () => {};
  shared.state.client = daemon as any;
  open.clear();
});
afterEach(() => vi.restoreAllMocks());

const REFUSED = { error: expect.stringMatching(/не доверяют/), code: 'UNTRUSTED' };
const tabsOf = (p: Project) => tabs.load(DATA, p.id, () => {}).tabs;
const tabFile = (p: Project) => path.join(DATA, 'tabs', `${p.id}.json`);
const mcpFiles = () => {
  try {
    return fs.readdirSync(path.join(DATA, 'mcp'));
  } catch {
    return [];
  }
};
/** The tab is refused in the words of the program; the daemon is not asked for anything, and nothing is written. */
async function refused(
  p: Project,
  open_: () => Promise<any>,
  about: { st?: string; project?: string } = {},
  error = REFUSED.error,
) {
  asked = [];
  const r = await open_();
  expect(r).toMatchObject({ ...REFUSED, error, trust: { st: 'ask', project: named(p.path), ...about } });
  expect(r.session).toBeUndefined();
  expect(starts()).toEqual([]);
  expect(fs.existsSync(tabFile(p))).toBe(false);
  expect(mcpFiles()).toEqual([]);
}

describe('a new tab in a folder that is not trusted', { timeout: 60_000 }, () => {
  it('neither an agent nor a terminal, opened by the person, a plugin or a task', async () => {
    const p = newProject();
    const human = { bypass: false };
    for (const kind of ['claude', 'codex', 'shell', 'agent:gemini'])
      await refused(p, () => service.openTab(p, kind, undefined, 80, 24, null, human));
    await refused(p, () => terminals.openFromPlugin(p, { kind: 'claude', prompt: 'do it' }));
    await refused(p, () => terminals.openAgentTask(p, 'claude', 'do it', { cli: true }));
    say(p.path, 'no');
    await refused(p, () => service.openTab(p, 'shell', undefined, 80, 24, null, human), { st: 'no' });
    say(p.path);
    for (const kind of ['claude', 'codex', 'shell'])
      expect(await service.openTab(p, kind, undefined, 80, 24, null, human)).toHaveProperty('session');
    expect(made().map((a) => a.cwd)).toEqual([p.path, p.path, p.path]);
    // For a trusted Codex the daemon is asked to start Codex itself before the tab: that was not done above either.
    expect(starts()).toContain('codexHook');
  });

  it('a damaged answer is a refusal, and a new one mends it', async () => {
    const p = newProject();
    const was = new Set(
      fs.existsSync(path.join(DATA, 'folder-trust')) ? fs.readdirSync(path.join(DATA, 'folder-trust')) : [],
    );
    say(p.path);
    const [file] = fs
      .readdirSync(path.join(DATA, 'folder-trust'))
      .filter((f) => !was.has(f) && f !== 'list-carried.json');
    fs.writeFileSync(path.join(DATA, 'folder-trust', file!), '{"answer":"yes"');
    const open_ = () => service.openTab(p, 'shell', undefined, 80, 24, null);
    await refused(p, open_, { st: 'broken' }, expect.stringMatching(/ответ о папке .* не читается/));
    say(p.path);
    expect(await service.openTab(p, 'shell', undefined, 80, 24, null)).toHaveProperty('session');
  });

  it('the file of the MCP servers goes with the refused tab, and stays while a neighbour has it', async () => {
    const p = newProject();
    const o = { kind: 'claude', mcp: ['one'] };
    await refused(p, () => terminals.openFromPlugin(p, o));
    say(p.path);
    expect(await terminals.openFromPlugin(p, o)).toHaveProperty('session');
    const has = mcpFiles();
    expect(has).toHaveLength(1);
    say(p.path, 'no');
    expect(await terminals.openFromPlugin(p, o)).toMatchObject(REFUSED);
    expect(mcpFiles()).toEqual(has);
    for (const s of shared.mcpFiles.keys()) shared.mcpFiles.delete(s);
    fs.rmSync(path.join(DATA, 'mcp'), { recursive: true });
  });

  it('the folder of the start decides: one with a repository of its own is asked about by itself', async () => {
    const p = newProject();
    say(p.path);
    const plain = path.join(p.path, 'src');
    const own = path.join(p.path, 'vendor');
    for (const d of [plain, own]) fs.mkdirSync(d);
    git(own, 'init', '-q');
    await refused(p, () => terminals.openFromPlugin(p, { kind: 'shell', cwd: 'vendor' }), { project: own });
    expect(await terminals.openFromPlugin(p, { kind: 'shell', cwd: 'src' })).toHaveProperty('session');
    say(own);
    expect(await terminals.openFromPlugin(p, { kind: 'shell', cwd: 'vendor' })).toHaveProperty('session');
  });

  it('a copy goes with its project', async () => {
    const p = newProject();
    fs.writeFileSync(path.join(p.path, 'a.txt'), 'a\n');
    say(p.path);
    git(p.path, 'init', '-q');
    git(p.path, 'add', '-A');
    git(p.path, 'commit', '-qm', 'one');
    const copy = await worktree.create(p.path, { name: 't1' });
    if ('error' in copy) throw new Error(copy.error);
    const card = { kind: 'claude', env: { KERMACH_CARD: 't1' }, prompt: 'do the card' };
    say(p.path, 'no');
    await refused(p, () => terminals.openCardInCopy(p, copy.path, card), { st: 'no' });
    say(p.path);
    expect(await terminals.openCardInCopy(p, copy.path, card)).toHaveProperty('session');
    expect(made()[0].cwd).toBe(copy.path);
  });

  it('a folder from a link has its own answer, whatever that of the project is', async () => {
    const p = newProject();
    const other = folder('other');
    say(p.path);
    await refused(p, () => terminals.openLinkTerminal(p, other, 'other'), { project: other });
    say(other);
    say(p.path, 'no');
    expect(await terminals.openLinkTerminal(p, other, 'other')).toHaveProperty('session');
    expect(made()[0].cwd).toBe(other);
  });

  it('the trust is taken back while the terminal is being started: it is ended, and nothing is left of it', async () => {
    const p = newProject();
    say(p.path);
    meanwhile = () => say(p.path, 'no');
    const o = { kind: 'claude', mcp: ['one'] };
    expect(await terminals.openFromPlugin(p, o)).toMatchObject({ ...REFUSED, trust: { st: 'no', project: p.path } });
    expect(starts()).toEqual(['create', 'kill']);
    expect(sessions).toEqual([]);
    expect(fs.existsSync(tabFile(p))).toBe(false);
    expect(mcpFiles()).toEqual([]);
    // The folder of a run is of the program: the answer about the project does not end its tab.
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    fs.mkdirSync(run, { recursive: true });
    const r = await terminals.openAutoContinue(p, { dir: run, resume: conversation(), title: 'run' });
    expect(r).toHaveProperty('session');
  });

  /** The files of the answers cannot be read so many times, as when another program holds them. */
  const held = (times: number) => {
    const back = trust.useFiles({
      read: (file, max) => {
        if (path.basename(path.dirname(file)) === 'folder-trust' && times-- > 0)
          throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
        return trust.nodeFiles.read(file, max);
      },
    });
    onTestFinished(back);
  };

  it('the answer cannot be read for a moment once the terminal is there: the terminal goes on', async () => {
    const p = newProject();
    say(p.path);
    meanwhile = () => held(3);
    expect(await service.openTab(p, 'shell', undefined, 80, 24, null)).toHaveProperty('session');
    expect(starts()).toEqual(['create']);
    // A "no" behind it is not lost.
    meanwhile = () => {
      say(p.path, 'no');
      held(3);
    };
    asked = [];
    expect(await service.openTab(p, 'shell', undefined, 80, 24, null)).toMatchObject({ trust: { st: 'no' } });
    expect(starts()).toEqual(['create', 'kill']);
  });

  it('the answer cannot be read at all: the terminal is ended, and the reason is that and not "not trusted"', async () => {
    const p = newProject();
    say(p.path);
    meanwhile = () => held(Infinity);
    const r: any = await service.openTab(p, 'shell', undefined, 80, 24, null);
    expect(r).toMatchObject({ code: 'UNTRUSTED', trust: { st: 'broken', why: 'damaged' } });
    expect(r.error).toContain('ответ о папке');
    expect(r.error).toContain(p.path);
    expect(r.error).not.toContain('не доверяют');
    expect(starts()).toEqual(['create', 'kill']);
  });

  it('a repository in the folder of a run: the tab of the automation starts, any other one asks', async () => {
    const p = newProject();
    say(p.path);
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    fs.mkdirSync(run, { recursive: true });
    git(run, 'init', '-q');
    // Opened as a project, or as a folder of a link: the person is asked.
    const its = asProject(run);
    const human = { bypass: false };
    for (const kind of ['claude', 'shell'])
      await refused(its, () => service.openTab(its, kind, undefined, 80, 24, null, human));
    await refused(p, () => terminals.openLinkTerminal(p, run, 'run'), { project: named(run) });
    // Nor does the tab of the automation start in the window of that very project before the answer.
    const tab = (at: Project) => terminals.openAutoContinue(at, { dir: run, resume: conversation(), title: 'run' });
    await refused(its, () => tab(its));
    expect(await tab(p)).toHaveProperty('session');
    // "No" to the folder is for the automation too.
    say(run, 'no');
    asked = [];
    expect(await tab(p)).toMatchObject({ ...REFUSED, trust: { st: 'no', project: named(run) } });
    expect(starts()).toEqual([]);
    say(run);
    expect(await tab(its)).toHaveProperty('session');
  });

  it('in the window of a repository below the folder of a run the tab of the automation waits for the answer about it', async () => {
    const p = newProject();
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    const clone = path.join(run, 'clone');
    fs.mkdirSync(clone, { recursive: true });
    git(clone, 'init', '-q');
    const its = asProject(clone);
    const tab = (at: Project) => terminals.openAutoContinue(at, { dir: run, resume: conversation(), title: 'run' });
    await refused(its, () => tab(its));
    expect(await tab(p)).toHaveProperty('session');
    say(clone);
    expect(await tab(its)).toHaveProperty('session');
  });

  it('the folder of a run of the automations is of the program, with a repository in it too', async () => {
    const p = newProject();
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    fs.mkdirSync(run, { recursive: true });
    git(run, 'init', '-q');
    const r = await terminals.openAutoContinue(p, { dir: run, resume: conversation(), title: 'run' });
    expect(r).toHaveProperty('session');
    // Only the core sets the mark of such a tab: the word of it in the options of a plugin does nothing.
    const own = path.join(p.path, 'own');
    fs.mkdirSync(own);
    expect(await terminals.openFromPlugin(p, { kind: 'shell', cwd: 'own', auto: true })).toMatchObject(REFUSED);
  });
});

describe('the tabs of the file', { timeout: 60_000 }, () => {
  /** A project with three tabs of an earlier run of the program: a Claude, a terminal in another folder, a Codex. */
  function before(p = newProject()) {
    const id = conversation();
    const other = folder('other');
    const add = (t: object) => tabs.add(DATA, p.id, { color: '#fff', icon: 'terminal', ...t }, () => {});
    add({ sid: `a${p.id}`, kind: 'claude', title: 'Work', claudeSessionId: id });
    add({ sid: `b${p.id}`, kind: 'shell', title: 'Other', extra: JSON.stringify({ cwd: other, link: true }) });
    add({ sid: `c${p.id}`, kind: 'codex', title: 'Codex' });
    return { p, id, other, sids: [`a${p.id}`, `b${p.id}`, `c${p.id}`] };
  }
  const settled = async (p: Project) => {
    for (let job = shared.reviving.get(p.id); job; job = shared.reviving.get(p.id)) await job;
  };
  const opened = async (p: Project) => {
    const w = openWindow(p);
    await on.list(w.webContents as any, p, { open: true, cols: 80, rows: 24 });
    await settled(p);
    return w;
  };

  it('do not start, stay in the file with the reason, and start after the answer in the same program', async () => {
    const { p, id, other, sids } = before();
    const file = fs.readFileSync(tabFile(p), 'utf8');
    const w = await opened(p);
    expect(starts()).toEqual([]);
    expect(fs.readFileSync(tabFile(p), 'utf8')).toBe(file);
    const seen: any = await on.list(w.webContents as any, p, {});
    expect(seen.sessions.map((s: any) => s.sid)).toEqual(sids);
    // The button "Trust" is above the terminals for the folder of the project only; the row says the same in short.
    const above = expect.stringMatching(/^(?!.*Kermach).*«Доверять»/);
    for (const [i, s] of seen.sessions.entries())
      expect(s).toMatchObject({ failed: true, why: 'Папке не доверяют', notice: i === 1 ? REFUSED.error : above });
    expect(seen.sessions[1].notice).toContain(other);
    // For a plugin they are not closed: a card of the Roadmap keeps its tab.
    expect(await terminals.projectTabs(p.id)).toMatchObject({ tabs: [], waiting: sids });

    // The answer about the project: the tab in the other folder still waits for its own.
    say(p.path);
    w.lists.length = 0;
    await service.startTrusted();
    expect(made().map((a) => [a.title, a.cwd])).toEqual([
      ['Work', p.path],
      ['Codex', p.path],
    ]);
    expect(made()[0].args.join(' ')).toContain(`--resume ${id}`);
    const now = tabsOf(p);
    expect(now.map((t) => t.title)).toEqual(['Work', 'Other', 'Codex']);
    expect(now[0]!.claudeSessionId).toBe(id);
    expect(now[1]!.sid).toBe(sids[1]);
    expect((await terminals.projectTabs(p.id)) as any).toMatchObject({ waiting: [sids[1]] });
    // The window takes a tab away for its new one only when it has seen it waiting for the start (renderer tabs.ts taken).
    const first = w.lists.find((l) => l.some((s) => s.connecting))!;
    expect(first.filter((s) => s.connecting).map((s) => s.sid)).toEqual([sids[0], sids[2]]);
    expect(w.lists.indexOf(first)).toBeLessThan(w.lists.findIndex((l) => l.some((s) => s.alive)));

    say(other);
    await service.startTrusted();
    expect(made().map((a) => a.cwd)).toEqual([p.path, p.path, other]);
    expect((await terminals.projectTabs(p.id)) as any).toMatchObject({ waiting: [] });
    // Nothing is left to start.
    await service.startTrusted();
    expect(made()).toHaveLength(3);
  });

  it('of a repository in the folder of a run: the tab of the automation comes back, those of a project there wait', async () => {
    const p = newProject();
    say(p.path);
    const run = path.join(DATA, 'automation-runs', `r${++count}`);
    fs.mkdirSync(run, { recursive: true });
    git(run, 'init', '-q');
    const its = asProject(run);
    const add = (of: Project, sid: string, auto: boolean) =>
      tabs.add(
        DATA,
        of.id,
        {
          sid: `${sid}${of.id}`,
          kind: 'claude',
          title: sid,
          color: '#fff',
          icon: 'terminal',
          claudeSessionId: conversation(),
          ...(auto ? { extra: JSON.stringify({ cwd: run, auto: true }) } : {}),
        },
        () => {},
      );
    add(p, 'auto', true);
    add(its, 'plain', false);
    add(its, 'auto', true);
    await opened(p);
    expect(made().map((a) => named(a.cwd))).toEqual([named(run)]);
    asked = [];
    await opened(its);
    expect(starts()).toEqual([]);
    expect([...(tabTrust.keptOf(its.id)?.tabs.keys() ?? [])]).toEqual([`plain${its.id}`, `auto${its.id}`]);
    say(run);
    await service.startTrusted();
    expect(made()).toHaveLength(2);
    expect(tabTrust.keptOf(its.id)).toBeUndefined();
  });

  it('no answer yet, or "no": nothing starts, however often it is asked', async () => {
    const { p, sids } = before();
    await opened(p);
    await service.startTrusted();
    say(p.path, 'no');
    await service.startTrusted();
    expect(starts()).toEqual([]);
    expect(tabsOf(p).map((t) => t.sid)).toEqual(sids);
  });

  it('a tab the person has closed or left does not come back with the answer', async () => {
    const { p, sids } = before();
    const w = await opened(p);
    expect(await on.close(p, sids[0])).toEqual({ ok: true });
    // A terminal that has ended since: it is in the file, and it was not kept back.
    tabs.add(DATA, p.id, { sid: `d${p.id}`, kind: 'shell', title: 'Ended', color: '', icon: '' }, () => {});
    say(p.path);
    await service.startTrusted();
    expect(made().map((a) => a.title)).toEqual(['Codex']);
    expect(w.lists.length).toBeGreaterThan(0);
  });

  it('a closed window starts nothing; the next one starts them all', async () => {
    const { p } = before();
    await opened(p);
    open.clear();
    say(p.path);
    await service.startTrusted();
    expect(starts()).toEqual([]);
    await opened(p);
    expect(made().map((a) => a.title)).toEqual(['Work', 'Codex']);
  });

  it('an answer that comes while the tabs are being looked at is not lost', async () => {
    const { p } = before();
    const w = openWindow(p);
    await on.list(w.webContents as any, p, { open: true, cols: 80, rows: 24 });
    say(p.path);
    await service.startTrusted();
    await settled(p);
    await service.startTrusted();
    expect(made().map((a) => a.title)).toHaveLength(2);
    expect(new Set(made().map((a) => a.title))).toEqual(new Set(['Work', 'Codex']));
  });

  it('the trust is taken back while a tab is being started again: it is ended, stays in the file and waits', async () => {
    const { p, id, sids } = before();
    await opened(p);
    say(p.path);
    meanwhile = () => say(p.path, 'no');
    await service.startTrusted();
    expect(made().map((a) => a.title)).toEqual(['Work']);
    expect(sessions).toEqual([]);
    expect(tabsOf(p).map((t) => t.sid)).toEqual(sids);
    expect(tabsOf(p)[0]!.claudeSessionId).toBe(id);
    expect(tabTrust.waits(sids[0]!)).toBe(true);
    expect(shared.notices.get(sids[0]!)).toContain('«Доверять»');
    meanwhile = () => {};
    say(p.path);
    await service.startTrusted();
    expect(sessions.map((s) => s.title)).toEqual(['Work', 'Codex']);
  });

  it('the window reads its list while a tab is being started again: the tab is in the file once, at its place', async () => {
    const { p, sids } = before();
    const w = await opened(p);
    say(p.path);
    meanwhile = () => on.list(w.webContents as any, p, {});
    await service.startTrusted();
    expect(tabsOf(p).map((t) => t.title)).toEqual(['Work', 'Other', 'Codex']);
    const seen: any = await on.list(w.webContents as any, p, {});
    expect(seen.sessions.map((s: any) => s.sid)).toEqual([sessions[0].sid, sids[1], sessions[1].sid]);
  });

  it('the same, and the trust is taken back meanwhile: the ended terminal is not left in the file', async () => {
    const { p, sids } = before();
    const w = await opened(p);
    say(p.path);
    meanwhile = async () => {
      await on.list(w.webContents as any, p, {});
      say(p.path, 'no');
    };
    await service.startTrusted();
    expect(sessions).toEqual([]);
    expect(tabsOf(p).map((t) => t.sid)).toEqual(sids);
    // A new tab leaves nothing either.
    say(p.path);
    expect(await service.openTab(p, 'shell', undefined, 80, 24, null)).toMatchObject(REFUSED);
    expect(tabsOf(p).map((t) => t.sid)).toEqual(sids);
  });

  it('a file where a tab is written twice is read with the tab once', () => {
    const p = newProject();
    const tab = (sid: string, title: string) => ({ sid, kind: 'shell', title });
    fs.mkdirSync(path.dirname(tabFile(p)), { recursive: true });
    fs.writeFileSync(tabFile(p), JSON.stringify({ v: 1, tabs: [tab('x', 'A'), tab('y', 'B'), tab('x', 'A')] }));
    expect(tabsOf(p).map((t) => t.sid)).toEqual(['x', 'y']);
  });

  it('"Restart now" does not stop an agent that could not start again', async () => {
    const p = newProject();
    say(p.path);
    const o = { resume: conversation() };
    const r: any = await service.openTab(p, 'claude', o, 80, 24, null);
    say(p.path, 'no');
    asked = [];
    expect(await on.restart(p, r.session.sid, 80, 24)).toMatchObject(REFUSED);
    expect(starts()).toEqual([]);
  });

  it('a server that does not answer: the disk is not touched, the tabs stay with the reason', async () => {
    const p = newProject();
    say(p.path);
    const far = '\\\\kermach-test-off\\share\\work';
    tabs.add(
      DATA,
      p.id,
      {
        sid: `n${p.id}`,
        kind: 'shell',
        title: 'Far',
        color: '',
        icon: '',
        extra: JSON.stringify({ cwd: far, link: true }),
      },
      () => {},
    );
    const waited: string[] = [];
    dirAlive.state = async (dir: string) => {
      waited.push(dir);
      return 'slow';
    };
    const touched: string[] = [];
    for (const name of ['statSync', 'lstatSync', 'existsSync', 'realpathSync'] as const) {
      const real = fs[name] as any;
      vi.spyOn(fs, name as any).mockImplementation((...a: any[]) => {
        if (String(a[0]).startsWith('\\\\kermach-test-off')) touched.push(`${name} ${a[0]}`);
        return real(...a);
      });
    }
    await opened(p);
    const r: any = await terminals.openLinkTerminal(p, far, 'Far');
    expect(r).toMatchObject({ code: 'UNTRUSTED', trust: { st: 'broken', why: 'offline' } });
    expect(waited).toContain(far);
    expect(touched).toEqual([]);
    expect(starts()).toEqual([]);
    expect(tabsOf(p).map((t) => t.sid)).toEqual([`n${p.id}`]);
    expect(shared.notices.get(`n${p.id}`)).toMatch(/не отвечает/);
    expect(tabTrust.waits(`n${p.id}`)).toBe(false);
  });
});
