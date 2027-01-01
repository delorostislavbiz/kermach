// The automations in a folder the person has not trusted: a run starts neither the script nor the agent nor git, it is kept in the
// history as refused, and the same refusal is told once. After "I trust it" the next run goes by itself. None is turned on there.
// The real run, store and window part of the automations, real git; the agent is a script of the test. Electron and the Scheduler
// are stand-ins: no window is opened and no task is written.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { execFileSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import channel from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire, Module } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import '../kermach-code.ts';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const DATA = process.env.KERMACH_DATA!;
/** As the program names a folder: in full, also when the temporary folder has a short name (RUNNER~1). */
const named = (dir: string) => fs.realpathSync.native(dir);
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-auto-untrusted-')));
const RAN = path.join(work, 'ran.txt');
const note = (who: string) =>
  `require('fs').appendFileSync(${JSON.stringify(RAN)}, '${who} ' + process.cwd() + '\\n');`;
fs.writeFileSync(
  path.join(work, 'claude.js'),
  `${note('agent')}
process.stdin.resume();
process.stdin.on('end', () => console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', total_cost_usd: 0, num_turns: 1 })));
`,
);
fs.writeFileSync(path.join(work, 'gitconfig'), '[user]\n\tname = t\n\temail = t@t\n[init]\n\tdefaultBranch = main\n');
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'),
  GIT_CONFIG_NOSYSTEM: '1',
  KERMACH_CLAUDE: path.join(work, 'claude.js'),
});

// ── Electron and the Scheduler ──
const page = pathToFileURL(path.join(ROOT, 'plugins', 'automations', 'window.html')).href;
class Contents extends EventEmitter {
  id = 1;
  mainFrame = { url: page };
  getType = () => 'window';
  isDestroyed = () => false;
  setWindowOpenHandler() {}
  setZoomFactor() {}
  send() {}
}
const windows: Window[] = [];
class Window extends EventEmitter {
  webContents = new Contents();
  constructor() {
    super();
    windows.push(this);
  }
  isDestroyed = () => false;
  loadFile() {}
  setIcon() {}
  setAppDetails() {}
}
const put = (id: string, exports: unknown) => {
  const file = require.resolve(id);
  require.cache[file] = Object.assign(new Module(file), { exports, loaded: true, filename: file }) as NodeJS.Module;
};
put('electron', {
  app: { isPackaged: true, getPath: () => work, on() {}, getVersion: () => '0.0.0' },
  BrowserWindow: Window,
  webContents: { getAllWebContents: () => [] },
  shell: {},
  ipcMain: { on() {}, handle() {} },
  nativeTheme: { on() {} },
  screen: {},
});
/** What the Scheduler was asked for. */
const tasks: string[][] = [];
put('../../dist/main/exec-worker', {
  execWorker: () => ({
    run: async (_file: string, args: string[]) => {
      tasks.push(args);
      return { code: 0, err: null, stdout: '', stderr: '', out: '' };
    },
    stop() {},
  }),
});

const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const projectKey = require('../../plugins/roadmap/project-key.js');
const store = require('../../plugins/automations/store.js');
const { runAutomation } = require('../../plugins/automations/run.js');

const born: string[] = [];
const seen = (m: unknown) => {
  const c = (m as { process: ChildProcess }).process;
  queueMicrotask(() => born.push((c.spawnargs ?? []).join(' ')));
};
channel.subscribe('child_process', seen);

const CFG = {
  name: 'every day',
  model: 'sonnet',
  budget: 1,
  repeat: { kind: 'daily', time: '10:00' },
  notify: false,
  telegram: 'off',
};
const WORDS = /не доверяют|not trusted/;
const say = (dir: string, answer: 'yes' | 'no') => trust.sayTrust(DATA, trust.lookAt(dir), answer);
const answerFile = (dir: string) =>
  path.join(DATA, 'folder-trust', `${projectKey.hashOf(projectKey.asWritten(named(dir)))}.json`);
const ran = () => (fs.existsSync(RAN) ? fs.readFileSync(RAN, 'utf8').trim().split('\n') : []);

let made = 0;
/** A project with a board, in the list of the program, not answered about yet; git: with a commit in it. */
function shop(git = false) {
  const project = path.join(work, `p${++made}`, 'shop');
  const board = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(board, { recursive: true });
  fs.writeFileSync(path.join(board, 'passport.md'), '---\nlang: ru\n---\n# P\n');
  fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ projects: [{ path: project }] }));
  if (git)
    for (const a of [
      ['init', '-q'],
      ['add', '-A'],
      ['commit', '-qm', 'start'],
    ])
      execFileSync('git', a, { cwd: project, windowsHide: true });
  return project;
}
/** An automation that is on, as one that was turned on while the folder was trusted; the answer is given after it. */
function auto(project: string, more: object = {}, answer: 'yes' | 'no' = 'no') {
  say(project, 'yes');
  const cfg = { ...CFG, ...more } as typeof CFG & { script?: object };
  const id: string = store.create(DATA, { project, cfg, task: 'x' });
  if (cfg.script) allowScript(id, note('script'));
  say(project, answer);
  return id;
}
/** The script of the automation, with the "yes" of the person to it. */
function allowScript(id: string, text: string) {
  const item = store.find(DATA, id);
  fs.writeFileSync(path.join(item.dir, 'run.js'), text);
  store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
}
/** One run; its result as it is kept in the history. */
async function run(id: string, trigger: object | null = null) {
  const log: string[] = [];
  const code = await runAutomation({ dataDir: DATA, id, log: (m: string) => log.push(m), trigger });
  const dir = path.join(store.runsOf(DATA, id), store.runDirs(DATA, id)[0]);
  return { code, log, dir, names: fs.readdirSync(dir).sort(), ...store.readResult(dir) };
}
const REFUSED = { code: 2, status: 'refused', error: expect.stringMatching(WORDS) };

beforeAll(() => {
  trust.carryProjects(DATA);
});
beforeEach(() => {
  fs.rmSync(RAN, { force: true });
  born.length = 0;
  tasks.length = 0;
});
afterAll(() => {
  channel.unsubscribe('child_process', seen);
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('a run in a folder that is not trusted', { timeout: 60_000 }, () => {
  it.each([
    ['a script', { script: { file: 'run.js' } }, false],
    ['a script and then an agent', { script: { file: 'run.js', agent: true } }, false],
    ['an agent', {}, false],
    ['an agent that writes into a copy', { writeProject: true }, true],
  ])('%s: nothing is started, and the run is kept as refused', async (_what, more, git) => {
    const project = shop(git);
    const id = auto(project, more);
    born.length = 0;
    const r = await run(id);
    expect(r).toMatchObject(REFUSED);
    expect(r.muted).toBeUndefined();
    expect(ran()).toEqual([]);
    expect(born).toEqual([]);
    expect(r.names).toEqual(['итог.json', 'ответ.md']);
    expect(fs.readFileSync(path.join(r.dir, 'ответ.md'), 'utf8')).toMatch(WORDS);
    // It stays on, is no failure, and the board of the project says nothing.
    expect(store.find(DATA, id).on).toBe(true);
    expect(store.fails(DATA, id).n).toBe(0);
    expect(fs.readdirSync(path.join(project, '.kermach', 'roadmap'))).toEqual(['passport.md']);
  });

  it('the same refusal is told once, another one again, and after the answer the run goes by itself', async () => {
    const project = shop();
    const id = auto(project, { script: { file: 'run.js' } });
    expect((await run(id)).muted).toBeUndefined();
    const again = await run(id);
    expect(again).toMatchObject({ ...REFUSED, muted: true });
    expect(again.log.join('\n')).toContain('без уведомления');
    fs.writeFileSync(answerFile(project), '{');
    const other = await run(id);
    expect(other).toMatchObject({ ...REFUSED, error: expect.stringMatching(/не читается|cannot be read/) });
    expect(other.muted).toBeUndefined();
    expect(ran()).toEqual([]);
    say(project, 'yes');
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    expect(ran()).toEqual([`script ${project}`]);
    // Taken back later: it is told anew.
    say(project, 'no');
    const back = await run(id);
    expect(back).toMatchObject(REFUSED);
    expect(back.muted).toBeUndefined();
  });

  it('the repeats of the refusal do not push the runs with answers out of the history', async () => {
    const project = shop();
    const id = auto(project, {}, 'yes');
    const dir = store.runsOf(DATA, id);
    const kept = (name: string, result: object) => {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'итог.json'), JSON.stringify(result));
    };
    const two = (n: number) => String(n).padStart(2, '0');
    for (let n = 0; n < 30; n++) kept(`2026-01-01_0000${two(n)}`, { status: 'done' });
    kept('2026-01-02_000000', { status: 'refused', folderState: 'no' });
    for (let n = 0; n < 19; n++)
      kept(`2026-01-03_0000${two(n)}`, { status: 'refused', folderState: 'no', muted: true });
    say(project, 'no');
    for (let n = 0; n < 3; n++) await run(id);
    const runs = store.runs(DATA, id) as { status: string; stamp: string; muted?: boolean }[];
    expect(runs).toHaveLength(store.KEEP);
    expect(runs.filter((r) => r.status === 'done')).toHaveLength(30);
    // The one that was told stays too, and so does the last repeat: it says when the run was refused last.
    expect(runs.at(-31)!.stamp).toBe('2026-01-02_000000');
    expect(runs[0]).toMatchObject({ status: 'refused', muted: true });
    // When there are no repeats left, the oldest one goes, as before.
    const last = runs[0]!.stamp;
    for (let n = 0; n < 40; n++) kept(`2026-02-01_0000${two(n)}`, { status: 'error' });
    store.prune(DATA, id);
    const left = store.runs(DATA, id) as typeof runs;
    expect(left).toHaveLength(store.KEEP);
    expect(left[0]!.stamp).toBe(last);
    expect(left.filter((r) => r.muted)).toHaveLength(1);
    expect(left.at(-1)!.status).toBe('done');
  });

  it('the output is written in pieces, not one by one, and all of it is in the file', async () => {
    const id = auto(shop(), { script: { file: 'run.js' } }, 'yes');
    allowScript(
      id,
      `let n = 0; const t = setInterval(() => { console.log('line ' + n); if (++n === 200) clearInterval(t); }, 3);`,
    );
    const was = store.append;
    let count = 0;
    store.append = (...a: unknown[]) => {
      count++;
      return was(...a);
    };
    try {
      const r = await run(id);
      const text = Array.from({ length: 200 }, (_, n) => `line ${n}\n`).join('');
      expect(r.status).toBe('done');
      expect(fs.readFileSync(path.join(r.dir, 'ход.md'), 'utf8')).toBe(text);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(40);
    } finally {
      store.append = was;
    }
  });

  it('a project under a folder whose name grows in lower case keeps its automations in itself', async () => {
    const project = path.join(work, `p${++made}`, 'İİ', 'shop');
    fs.mkdirSync(path.join(project, '.kermach', 'roadmap'), { recursive: true });
    const id = auto(project, { script: { file: 'run.js' } }, 'yes');
    expect(store.find(DATA, id).dir).toBe(path.join(store.projectRoot(project), id));
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    expect(fs.readdirSync(project)).toEqual(['.kermach']);
  });

  describe('a script that lies in another folder', () => {
    /** An automation with a script, which takes a file beside it, in a folder of its own; nothing is said of that folder. */
    const ready = (project: string, name = 'run.js', more = {}) => {
      const at = path.join(work, `scripts${++made}`);
      const file = path.join(at, name);
      fs.mkdirSync(at);
      fs.writeFileSync(path.join(at, 'near.js'), note('near'));
      fs.writeFileSync(file, name.endsWith('.js') ? `require('./near');` : 'echo x > "$(dirname "$0")/near.txt"\n');
      const id = auto(project, { script: { file, ...more } }, 'yes');
      const item = store.find(DATA, id);
      store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
      born.length = 0;
      return { id, at };
    };

    it.each(['run.js', 'run.ps1', 'run.sh'])(
      '%s: that folder is asked about too, before anything is started',
      async (n) => {
        const a = ready(shop(), n);
        const r = await run(a.id);
        expect(r).toMatchObject(REFUSED);
        expect(r.error).toContain(a.at);
        expect(r.muted).toBeUndefined();
        expect([ran(), born]).toEqual([[], []]);
        expect(fs.readdirSync(a.at).sort()).toEqual(['near.js', n]);
        expect((await run(a.id)).muted).toBe(true);
      },
    );

    it('after the answer it works, after "no" it is refused and told anew', async () => {
      const project = shop();
      const a = ready(project);
      await run(a.id);
      say(a.at, 'yes');
      expect(await run(a.id)).toMatchObject({ code: 0, status: 'done' });
      expect(ran()).toEqual([`near ${project}`]);
      say(a.at, 'no');
      const r = await run(a.id);
      expect(r).toMatchObject(REFUSED);
      expect(r.muted).toBeUndefined();
      expect(ran()).toHaveLength(1);
    });

    it('a shared automation: a script beside its description needs no answer, one that lies elsewhere does', async () => {
      const own = store.create(DATA, { project: '', cfg: { ...CFG, script: { file: 'run.js' } }, task: 'x' });
      allowScript(own, note('script'));
      expect(await run(own)).toMatchObject({ code: 0, status: 'done' });
      expect(ran()).toEqual([`script ${store.workOf(DATA, own)}`]);
      const at = path.join(work, `scripts${++made}`);
      fs.mkdirSync(at);
      const file = path.join(at, 'run.js');
      fs.writeFileSync(file, note('far'));
      const id = store.create(DATA, { project: '', cfg: { ...CFG, script: { file } }, task: 'x' });
      const item = store.find(DATA, id);
      store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
      expect(await run(id)).toMatchObject(REFUSED);
      expect(ran()).toHaveLength(1);
    });

    /** The update of a computer with the automations as they are now: what is written then of the scripts comes into the data folder. */
    const update = () => {
      const at = path.join(work, `data-scripts${++made}`);
      fs.mkdirSync(at);
      fs.copyFileSync(path.join(DATA, 'automations.json'), path.join(at, 'automations.json'));
      trust.carryProjects(at);
      for (const n of fs.readdirSync(path.join(at, 'folder-trust')).filter((name) => name.startsWith('script-')))
        fs.copyFileSync(path.join(at, 'folder-trust', n), path.join(DATA, 'folder-trust', n));
      return at;
    };
    const DONE = { code: 0, status: 'done' };

    it.each(['run.js', 'run.ps1', 'run.sh'])(
      '%s of an automation that was on before the update goes on, and its folder is asked about for all else',
      async (n) => {
        const project = shop();
        const a = ready(project, n);
        const inner = path.join(a.at, 'plain');
        fs.mkdirSync(inner);
        const at = update();
        for (const data of [at, DATA])
          expect([a.at, inner].map((d) => trust.trustOf(data, d).st)).toEqual(['ask', 'ask']);
        expect(await run(a.id)).toMatchObject(DONE);
        if (n === 'run.js') expect(ran()).toEqual([`near ${project}`]);
        expect(trust.trustOf(DATA, a.at).st).toBe('ask');
      },
    );

    it('"no" of the person to the folder, or to the one it lies in, is above that, and "yes" acts as ever', async () => {
      const a = ready(shop());
      const above = path.join(a.at, '..', `above${++made}`);
      fs.mkdirSync(above);
      const at = path.join(above, 'scripts');
      fs.cpSync(a.at, at, { recursive: true });
      const b = auto(shop(), { script: { file: path.join(at, 'run.js') } }, 'yes');
      const item = store.find(DATA, b);
      store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
      update();
      expect(await run(b)).toMatchObject(DONE);
      say(above, 'no');
      expect(await run(b)).toMatchObject(REFUSED);
      say(at, 'yes');
      expect(await run(b)).toMatchObject(DONE);
      say(at, 'no');
      say(above, 'yes');
      expect(await run(b)).toMatchObject(REFUSED);
      expect(ran()).toHaveLength(2);
    });

    it('that is only for an automation that was on, with the script as it was allowed', async () => {
      const [off, changed, moved] = [ready(shop()), ready(shop()), ready(shop())];
      store.setOn(DATA, store.find(DATA, off.id), false);
      fs.appendFileSync(path.join(changed.at, 'run.js'), '\n');
      update();
      const allow = (id: string) => {
        const item = store.find(DATA, id);
        store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
      };
      store.setOn(DATA, store.find(DATA, off.id), true);
      allow(changed.id);
      for (const a of [off, changed, ready(shop())]) expect(await run(a.id)).toMatchObject(REFUSED);
      // Another script of the same automation, in another folder.
      const other = path.join(work, `scripts${++made}`);
      fs.cpSync(moved.at, other, { recursive: true });
      const item = store.find(DATA, moved.id);
      store.update(item, { ...item.cfg, script: { file: path.join(other, 'run.js') } }, 'x');
      allow(moved.id);
      expect(await run(moved.id)).toMatchObject(REFUSED);
      expect(ran()).toEqual([]);
    });

    it('a script that has changed since is not started by that until it is allowed again', async () => {
      const a = ready(shop());
      update();
      fs.appendFileSync(path.join(a.at, 'run.js'), '\n');
      expect(trust.scriptTrust(DATA, a.id, a.at).st).toBe('ask');
      expect(await run(a.id)).toMatchObject({ code: 2, status: 'refused' });
      expect(ran()).toEqual([]);
      const item = store.find(DATA, a.id);
      store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
      expect(await run(a.id)).toMatchObject(DONE);
      store.setOn(DATA, store.find(DATA, a.id), false);
      expect(trust.scriptTrust(DATA, a.id, a.at).st).toBe('ask');
    });
  });

  it('git in the folder where a shared automation works changes nothing', async () => {
    const id = store.create(DATA, { project: '', cfg: CFG, task: 'x' });
    await run(id);
    execFileSync('git', ['init', '-q'], { cwd: store.workOf(DATA, id), windowsHide: true });
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    expect(ran()).toHaveLength(2);
  });

  it('a repository that a shared automation works in is a question for all else, and "no" to it is for the automation too', async () => {
    const id = store.create(DATA, { project: '', cfg: { ...CFG, script: { file: 'run.js', agent: true } }, task: 'x' });
    allowScript(id, `${note('script')} process.exitCode = 1;`);
    const at = store.workOf(DATA, id);
    const clone = path.join(at, 'clone');
    const { dir } = store.find(DATA, id);
    fs.mkdirSync(clone, { recursive: true });
    for (const cwd of [at, clone, dir]) execFileSync('git', ['init', '-q'], { cwd, windowsHide: true });
    const answers = () => [at, clone, dir].map((d) => trust.trustOf(DATA, d).st);
    expect(answers()).toEqual(['ask', 'ask', 'ask']);
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    expect(ran()).toEqual([`script ${at}`, `agent ${at}`]);
    // Of the clone the person may say what they like: the automation works in the folder above.
    say(clone, 'no');
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    for (const d of [at, dir]) {
      say(d, 'no');
      const r = await run(id);
      expect(r).toMatchObject(REFUSED);
      expect(r.error).toContain(named(d));
      say(d, 'yes');
    }
    expect(ran()).toHaveLength(4);
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
  });

  it.each([
    ['its script', { script: { file: 'run.js' } }],
    ['its agent', {}],
  ])('"no" to the folder where a shared automation works is told once: %s', async (_what, more: object) => {
    const id = store.create(DATA, { project: '', cfg: { ...CFG, ...more }, task: 'x' });
    if ('script' in more) allowScript(id, note('script'));
    expect(await run(id)).toMatchObject({ status: 'done' });
    const at = store.workOf(DATA, id);
    execFileSync('git', ['init', '-q'], { cwd: at, windowsHide: true });
    say(at, 'no');
    const told = [];
    for (let n = 0; n < 3; n++) told.push(await run(id));
    for (const r of told) expect(r).toMatchObject(REFUSED);
    expect(told.map((r) => r.muted)).toEqual([undefined, true, true]);
    // After the answer it works, and a later "no" is told anew.
    say(at, 'yes');
    expect(await run(id)).toMatchObject({ status: 'done' });
    say(at, 'no');
    expect((await run(id)).muted).toBeUndefined();
  });

  it('a script in a repository that another automation has made is asked about', async () => {
    const other = store.create(DATA, { project: '', cfg: CFG, task: 'x' });
    const clone = path.join(store.workOf(DATA, other), 'clone');
    fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
    fs.writeFileSync(path.join(clone, 'near.js'), note('near'));
    const file = path.join(clone, 'run.js');
    fs.writeFileSync(file, `require('./near');`);
    const script = { file };
    const shared = store.create(DATA, { project: '', cfg: { ...CFG, script }, task: 'x' });
    const item = store.find(DATA, shared);
    store.approveScript(DATA, item, store.scriptState(DATA, item).hash);
    for (const id of [auto(shop(), { script }, 'yes'), shared]) {
      const r = await run(id);
      expect(r).toMatchObject(REFUSED);
      expect(r.error).toContain(named(clone));
    }
    expect(ran()).toEqual([]);
    say(clone, 'yes');
    expect(await run(shared)).toMatchObject({ status: 'done' });
    expect(ran()).toHaveLength(1);
  });

  it('an automation of a project that lies there needs the answer about it', async () => {
    const own = store.create(DATA, { project: '', cfg: CFG, task: 'x' });
    const project = path.join(store.workOf(DATA, own), 'app');
    fs.mkdirSync(path.join(project, '.git'), { recursive: true });
    expect(() => store.create(DATA, { project, cfg: CFG, task: 'x' })).toThrow(WORDS);
    const id = auto(project, {}, 'yes');
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    fs.rmSync(answerFile(project));
    expect(await run(id)).toMatchObject(REFUSED);
    expect(ran()).toHaveLength(1);
  });

  it('a run by an event is refused in the same way', async () => {
    const id = auto(shop(), { events: { on: ['commit'] } });
    expect(await run(id, { kind: 'commit', chain: [] })).toMatchObject(REFUSED);
    expect(ran()).toEqual([]);
  });

  it('the answer is taken back while the script works: the agent after it does not start', async () => {
    const project = shop();
    const id = auto(project, { script: { file: 'run.js', agent: true } }, 'yes');
    const hold = path.join(work, 'hold');
    fs.writeFileSync(hold, '');
    allowScript(
      id,
      `${note('script')} console.log('news');
const t = setInterval(() => { if (require('fs').existsSync(${JSON.stringify(hold)})) return; clearInterval(t); process.exitCode = 1; }, 25);`,
    );
    const going = run(id);
    await expect.poll(ran, { timeout: 20_000 }).toEqual([`script ${project}`]);
    say(project, 'no');
    fs.rmSync(hold);
    expect(await going).toMatchObject(REFUSED);
    expect(ran()).toEqual([`script ${project}`]);
  });

  it('a project folder that is gone is refused as before', async () => {
    const project = shop();
    const id = auto(project);
    fs.rmSync(project, { recursive: true });
    const r = await run(id);
    expect(r).toMatchObject({ code: 2, status: 'refused' });
    expect(r.error).not.toMatch(WORDS);
  });

  it.runIf(process.platform === 'win32')('an agent paid by the key gets the key from a program of PATH', async () => {
    const conf = path.join(DATA, 'api-key.json');
    const agent = path.join(work, 'claude.js');
    const text = fs.readFileSync(agent, 'utf8');
    const was = process.env.NoDefaultCurrentDirectoryInExePath;
    delete process.env.NoDefaultCurrentDirectoryInExePath;
    fs.writeFileSync(conf, JSON.stringify({ v: 1, mode: 'cmd', cmd: 'keytool' }));
    fs.writeFileSync(agent, note("' + process.env.NoDefaultCurrentDirectoryInExePath + '"));
    try {
      const project = shop();
      await run(auto(project, { pay: 'key' }, 'yes'));
      expect(ran()).toEqual([`1 ${project}`]);
    } finally {
      fs.writeFileSync(agent, text);
      fs.rmSync(conf);
      if (was !== undefined) process.env.NoDefaultCurrentDirectoryInExePath = was;
    }
  });

  it('a shared automation works in the folder of the runs without a question', async () => {
    const id = store.create(DATA, { project: '', cfg: CFG, task: 'x' });
    expect(await run(id)).toMatchObject({ code: 0, status: 'done' });
    expect(ran()).toEqual([`agent ${store.workOf(DATA, id)}`]);
  });
});

describe('the files of a run stay in the project', { timeout: 60_000 }, () => {
  /** An automation of a project, its folder of runs, and a folder beside the project with a file. */
  const ready = (answer: 'yes' | 'no' = 'yes') => {
    const project = shop();
    const id = auto(project, {}, answer);
    const runs = path.join(project, '.kermach', 'automations', 'automation-runs', id);
    const other = path.join(path.dirname(project), 'other');
    fs.mkdirSync(runs, { recursive: true });
    fs.mkdirSync(other);
    const mine = path.join(other, 'a.txt');
    fs.writeFileSync(mine, 'mine');
    const left = () => fs.readdirSync(other).map((n) => [n, fs.readFileSync(path.join(other, n), 'utf8')]);
    return { project, id, runs, other, mine, left };
  };
  const MINE = [['a.txt', 'mine']];

  it('they are written there', async () => {
    const a = ready();
    const r = await run(a.id);
    expect(r).toMatchObject({ code: 0, status: 'done' });
    expect(path.dirname(r.dir)).toBe(a.runs);
    expect(r.names).toEqual(['cmd.txt', 'вывод.json', 'итог.json', 'ответ.md']);
    expect(fs.existsSync(path.join(a.runs, 'running.json'))).toBe(false);
  });

  it('a mark that has another name elsewhere keeps there what was in it', async () => {
    const a = ready('no');
    fs.linkSync(a.mine, path.join(a.runs, 'отказ-доверие.txt'));
    expect(await run(a.id)).toMatchObject(REFUSED);
    expect(a.left()).toEqual(MINE);
  });

  it('the new file beside the lock has a name nobody knows before', async () => {
    const a = ready();
    fs.linkSync(a.mine, path.join(a.runs, `running.json.${process.pid}.tmp`));
    expect(await run(a.id)).toMatchObject({ code: 0, status: 'done' });
    expect(a.left()).toEqual(MINE);
  });

  it('a folder for the work of the agent that lies elsewhere: the agent is not started', async () => {
    const a = ready();
    fs.symlinkSync(a.other, path.join(a.runs, 'работа'), 'junction');
    const r = await run(a.id);
    expect(r).toMatchObject({ code: 1, status: 'error', error: expect.stringContaining('работа') });
    expect(ran()).toEqual([]);
    expect(a.left()).toEqual(MINE);
  });

  it('a folder of the runs that leads to another folder of the project: they go to the data of the program', async () => {
    const a = ready();
    const real = path.join(a.project, 'real');
    fs.mkdirSync(real);
    fs.rmdirSync(a.runs);
    fs.symlinkSync(real, a.runs, 'junction');
    const r = await run(a.id);
    expect(r).toMatchObject({ code: 2, status: 'refused' });
    expect(path.dirname(r.dir)).toBe(path.join(DATA, 'automation-runs', a.id));
    expect(fs.readdirSync(real)).toEqual([]);
  });
});

describe('an automation is not turned on in a folder that is not trusted', { timeout: 60_000 }, () => {
  const app = require('../../plugins/automations/app.js');
  const log: string[] = [];
  const call = (cmd: string, ...args: unknown[]) => {
    const wc = windows[0]!.webContents;
    return app.core.handle(cmd, args, { event: { sender: wc, senderFrame: wc.mainFrame } });
  };
  beforeAll(() => {
    app.register({ dataDir: DATA, log: (m: string) => log.push(m) });
    app.open('');
  });
  afterAll(() => app.stop());
  /** The refusal as the window gets it: the reason, and what the question of the window will need. */
  const no = (project: string) => ({
    error: expect.stringMatching(WORDS),
    code: 'UNTRUSTED',
    trust: expect.objectContaining({ project }),
  });
  const registry = () => JSON.stringify(store.registry(DATA));

  it('by the switch; it can be turned off without a question', async () => {
    const project = shop();
    const id = auto(project);
    const { dir } = store.find(DATA, id);
    expect(await call('auto:toggle', dir, false)).toMatchObject({ ok: true });
    tasks.length = 0;
    const before = registry();
    expect(await call('auto:toggle', dir, true)).toEqual(no(project));
    expect(registry()).toBe(before);
    expect(tasks).toEqual([]);
    say(project, 'yes');
    expect(await call('auto:toggle', dir, true)).toMatchObject({ ok: true });
    expect(store.find(DATA, id).on).toBe(true);
  });

  it('by the form: neither a new one nor a change is written; one that stays off is', async () => {
    const project = shop();
    const form = { ...CFG, project, task: 'x', on: true };
    const before = registry();
    expect(await call('auto:save', form)).toEqual(no(project));
    expect(registry()).toBe(before);
    expect(fs.existsSync(path.join(project, '.kermach', 'automations'))).toBe(false);
    const off = await call('auto:save', { ...form, on: false });
    expect(off).toMatchObject({ ok: true });
    const task = path.join(off.dir, 'задание.md');
    expect(await call('auto:save', { ...form, dir: off.dir, task: 'y' })).toEqual(no(project));
    expect(fs.readFileSync(task, 'utf8')).toBe('x');
    say(project, 'yes');
    expect(await call('auto:save', { ...form, dir: off.dir, task: 'y' })).toMatchObject({ ok: true });
    expect(store.find(DATA, path.basename(off.dir)).on).toBe(true);
  });

  it('by "Review and enable" of what an agent has made', async () => {
    const project = shop();
    const id = store.create(DATA, { project, cfg: CFG, task: 'x', agent: true });
    const { dir } = store.find(DATA, id);
    const { hash } = await call('auto:review', dir);
    expect(await call('auto:review-ok', dir, hash)).toEqual(no(project));
    expect(store.find(DATA, id)).toMatchObject({ on: false, agent: 'new' });
    say(project, 'yes');
    expect(await call('auto:review-ok', dir, hash)).toMatchObject({ ok: true });
    expect(store.find(DATA, id)).toMatchObject({ on: true, agent: '' });
  });

  it('"Run now" says it at once and starts no run', async () => {
    const project = shop();
    const id = auto(project);
    born.length = 0;
    expect(await call('auto:run-now', store.find(DATA, id).dir)).toEqual(no(project));
    expect(store.runDirs(DATA, id)).toEqual([]);
    expect(born).toEqual([]);
  });

  it('the refusal has the question of the person with it: after "Trust" the same call goes through', async () => {
    const project = shop();
    const id = auto(project);
    const { dir } = store.find(DATA, id);
    await call('auto:toggle', dir, false);
    const first = await call('auto:toggle', dir, true);
    expect(first.trust).toMatchObject({ st: 'no', project, ask: expect.any(String) });
    // The window names the question by its number: a folder is not taken from it.
    expect(await call('auto:trust', project, true)).toHaveProperty('error');
    expect(await call('auto:trust', first.trust.ask, false)).toMatchObject({ st: 'no' });
    expect(trust.trustOf(DATA, project).st).toBe('no');
    const { trust: again } = await call('auto:toggle', dir, true);
    expect(await call('auto:trust', again.ask, true)).toMatchObject({ st: 'yes', project });
    expect(await call('auto:toggle', dir, true)).toMatchObject({ ok: true });
    expect(store.find(DATA, id).on).toBe(true);
  });

  describe('the script lies outside of the project', () => {
    /** An automation that is off in a trusted project, with its script in a folder nobody has answered about. */
    function away() {
      const project = shop();
      say(project, 'yes');
      const at = path.join(work, `away${++made}`);
      fs.mkdirSync(at);
      const file = path.join(at, 'run.js');
      fs.writeFileSync(file, note('away'));
      const form = { ...CFG, project, task: 'x', mode: 'script', scriptKind: 'file', scriptFile: file };
      const id: string = store.create(DATA, { project, cfg: { ...CFG, script: { file } }, task: 'x', on: false });
      return { project, at, file, form, id, dir: store.find(DATA, id).dir as string };
    }
    const hashOf = (id: string) => store.scriptState(DATA, store.find(DATA, id)).hash as string;
    const noScript = (at: string) => ({ ...no(at), script: true });
    const answer = (q: { trust: { ask: string } }) => call('auto:trust', q.trust.ask, true);

    it('the switch asks about the project first, then about the folder of the script, and turns on after both', async () => {
      const a = away();
      say(a.project, 'no');
      const before = registry();
      const first = await call('auto:toggle', a.dir, true);
      expect(first).toEqual(no(a.project));
      await answer(first);
      const second = await call('auto:toggle', a.dir, true);
      expect(second).toEqual(noScript(a.at));
      expect(registry()).toBe(before);
      await answer(second);
      expect(await call('auto:toggle', a.dir, true)).toMatchObject({ ok: true });
      expect(store.find(DATA, a.id).on).toBe(true);
    });

    it('the form asks before anything is written, for a new one too', async () => {
      const a = away();
      const before = registry();
      expect(await call('auto:save', { ...a.form, on: true })).toEqual(noScript(a.at));
      expect(await call('auto:save', { ...a.form, dir: a.dir, task: 'y', on: true })).toEqual(noScript(a.at));
      expect(registry()).toBe(before);
      expect(fs.readFileSync(path.join(a.dir, 'задание.md'), 'utf8')).toBe('x');
      expect(await call('auto:save', { ...a.form, dir: a.dir, on: false })).toMatchObject({ ok: true });
      say(a.at, 'yes');
      expect(await call('auto:save', { ...a.form, dir: a.dir, on: true })).toMatchObject({ ok: true });
    });

    it('"Review and enable" and "Run now" ask about it', async () => {
      const a = away();
      const id = store.create(DATA, {
        project: a.project,
        cfg: { ...CFG, script: { file: a.file } },
        task: 'x',
        agent: true,
      });
      const { dir } = store.find(DATA, id);
      const { hash } = await call('auto:review', dir);
      expect(await call('auto:review-ok', dir, hash)).toEqual(noScript(a.at));
      expect(store.find(DATA, id).on).toBe(false);
      store.approveScript(DATA, store.find(DATA, a.id), hashOf(a.id), []);
      expect(await call('auto:run-now', a.dir)).toEqual(noScript(a.at));
      expect(store.runDirs(DATA, a.id)).toEqual([]);
    });

    it('"Yes" to the script asks about it; the "Yes" is to the text and stays, the script does not start', async () => {
      const a = away();
      store.setOn(DATA, store.find(DATA, a.id), true);
      const q = await call('auto:script-ok', a.dir, hashOf(a.id), []);
      expect(q).toEqual(noScript(a.at));
      expect(await run(a.id)).toMatchObject(REFUSED);
      expect(ran()).toEqual([]);
      await answer(q);
      expect(await call('auto:script-ok', a.dir, hashOf(a.id), [])).toEqual({ ok: true });
      expect(await run(a.id)).toMatchObject({ code: 0, status: 'done' });
      expect(ran()).toEqual([`away ${a.project}`]);
    });

    it('no question where the script goes on since the update, also when it has changed and is allowed again', async () => {
      const a = away();
      const item = () => store.find(DATA, a.id);
      store.setOn(DATA, item(), true);
      store.approveScript(DATA, item(), hashOf(a.id), []);
      const at = path.join(work, `data-window${++made}`);
      fs.mkdirSync(at);
      fs.copyFileSync(path.join(DATA, 'automations.json'), path.join(at, 'automations.json'));
      trust.carryProjects(at);
      const n = `script-${a.id}.json`;
      fs.copyFileSync(path.join(at, 'folder-trust', n), path.join(DATA, 'folder-trust', n));
      expect(trust.trustOf(DATA, a.at).st).toBe('ask');
      expect(await call('auto:script-ok', a.dir, hashOf(a.id), [])).toEqual({ ok: true });
      expect(await call('auto:toggle', a.dir, true)).toMatchObject({ ok: true });
      expect(await call('auto:save', { ...a.form, dir: a.dir, on: true })).toMatchObject({ ok: true });
      fs.appendFileSync(a.file, '\n');
      expect(await call('auto:script-ok', a.dir, hashOf(a.id), [])).toEqual({ ok: true });
      expect(await run(a.id)).toMatchObject({ code: 0, status: 'done' });
      expect(trust.trustOf(DATA, a.at).st).toBe('ask');
    });

    it('no question about a script that is not there, or for a command', async () => {
      const a = away();
      fs.rmSync(a.file);
      expect(await call('auto:toggle', a.dir, true)).toMatchObject({ ok: true });
      const cfg = { ...CFG, script: { command: 'echo 1' } };
      const id = store.create(DATA, { project: a.project, cfg, task: 'x', on: false });
      expect(await call('auto:toggle', store.find(DATA, id).dir, true)).toMatchObject({ ok: true });
    });
  });

  it('another page than the window of the automations cannot answer', async () => {
    const project = shop();
    const { dir } = store.find(DATA, auto(project));
    const q = await call('auto:run-now', dir);
    const wc = windows[0]!.webContents;
    const event = { sender: wc, senderFrame: { url: 'https://example.invalid/' } };
    expect(await app.core.handle('auto:trust', [q.trust.ask, true], { event })).toHaveProperty('error');
    expect(trust.trustOf(DATA, project).st).toBe('no');
  });

  it('nor past the window: the store itself refuses', () => {
    const project = shop();
    const id = auto(project);
    store.setOn(DATA, store.find(DATA, id), false);
    const before = registry();
    expect(() => store.setOn(DATA, store.find(DATA, id), true)).toThrow(WORDS);
    expect(() => store.create(DATA, { project, cfg: CFG, task: 'x' })).toThrow(WORDS);
    expect(registry()).toBe(before);
  });
});

describe('an automation that an agent has changed', () => {
  it('gives no trust to its folder by the registry of the program', () => {
    const project = shop();
    const id = auto(project);
    store.agentEdit(DATA, store.find(DATA, id), { ...CFG, name: 'other' }, 'y');
    // The registry is taken over once, by the first start of a data folder: here a new one with the registry as it is now.
    const at = path.join(work, 'data-after');
    fs.mkdirSync(at);
    fs.copyFileSync(path.join(DATA, 'automations.json'), path.join(at, 'automations.json'));
    trust.carryProjects(at);
    expect(trust.trustOf(at, project).st).toBe('ask');
  });
});
