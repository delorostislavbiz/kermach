// The command `kermach` in a project the person has not trusted: whatever starts git, an agent or a program ends with code 5 and
// one line that says why, and nothing is started or written. Lists that need no program (code, docs, tasks) work as before.
// The built CLI and real git; the window is a stand-in behind the real channel of the command (plugins/browser/cli.js).
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire, Module } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { COMMAND, commandEnv, DATA } from '../kermach-code.ts';

const require = createRequire(import.meta.url);
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-command-untrusted-')));
fs.writeFileSync(path.join(work, 'gitconfig'), '[user]\n\tname = t\n\temail = t@t\n[init]\n\tdefaultBranch = main\n');
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });

const put = (id: string, exports: unknown) => {
  const file = require.resolve(id);
  require.cache[file] = Object.assign(new Module(file), { exports, loaded: true, filename: file }) as NodeJS.Module;
};
/** The window of the project that is open now. */
let shown: { id: string; name: string; path: string } | null = null;
/** What the command has asked the window and the core for. */
const asked: string[] = [];
const page = { isDestroyed: () => false, getType: () => 'window', executeJavaScript: async () => true };
put('electron', { webContents: { getAllWebContents: () => [page] }, nativeImage: {} });
const tab = { sid: 's1', title: 'tab', ownTitle: 'tab' };
put('../../dist/main/plugin-bridge', {
  projectNow: (p: unknown) => p,
  callFor: async (_id: string, _plugin: string, cmd: string, args: unknown[]) => {
    asked.push(cmd === 'cli' ? String(args[0]) : cmd);
    return { session: tab, wave: { letter: 'A', items: [] }, sid: 's1', title: 'tab' };
  },
});
put('../../dist/main/agents', {
  listAsync: async () => [{ id: 'claude', title: 'Claude', found: true, enabled: true }],
  promptFlag: () => '',
  kindOfAgent: () => 'claude',
});
const { notTrusted } =
  require('../../dist/main/terminals/tab-trust.js') as typeof import('../../main/terminals/tab-trust.ts');
put('../../dist/main/terminals', {
  projectTabs: async () => ({ tabs: [] }),
  taskTabsOf: async () => ({}),
  // The core asks about the folder itself: this is its answer.
  openAgentTask: async (p: { path: string }) => {
    asked.push('agent');
    return (await notTrusted(p.path)) ?? { session: tab, how: 'new' };
  },
});
const channel = require('../../plugins/browser/cli.js');
const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const journal: string[] = [];
beforeAll(async () => {
  channel.start({ dataDir: DATA, log: (m: string) => journal.push(m) }, () => shown);
  while (!journal.some((l) => /слушает/.test(l))) await new Promise((ok) => setTimeout(ok, 20));
});
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const WORDS = /не доверяют|not trusted/;
let made = 0;
function start({ git = true } = {}) {
  const dir = path.join(work, `p${++made}`);
  const project = path.join(dir, 'shop');
  const trace = path.join(dir, 'git.txt');
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  };
  write('a.js', 'function first() {}\n');
  write('.kermach/roadmap/passport.md', '---\n---\n# Passport\n');
  write('.kermach/roadmap/f1.md', '---\nid: f1\nstatus: идёт\n---\n# Phase\n');
  if (git)
    for (const a of [
      ['init', '-q'],
      ['add', '-A'],
      ['commit', '-qm', 'one'],
    ])
      execFileSync('git', a, { cwd: project, windowsHide: true });
  shown = { id: `p${made}`, name: 'shop', path: project };
  const env = channel.envFor(shown, {});
  const p = {
    project,
    say: (answer: 'yes' | 'no', of = project) => trust.sayTrust(DATA, trust.lookAt(of), answer),
    /** The calls of git, by the journal git writes itself. */
    git: () => (fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : ''),
    run: (args: string[], cwd = project) =>
      new Promise<{ code: number | null; out: string; err: string }>((ok) => {
        fs.rmSync(trace, { force: true });
        const c = spawn(process.execPath, [COMMAND, ...args], {
          cwd,
          windowsHide: true,
          env: commandEnv({
            GIT_TRACE2: trace,
            KERMACH_BROWSER_PIPE: env.KERMACH_BROWSER_PIPE,
            KERMACH_BROWSER_AUTH: env.KERMACH_BROWSER_AUTH,
          }) as NodeJS.ProcessEnv,
        });
        let [out, err] = ['', ''];
        c.stdout.on('data', (d) => (out += d));
        c.stderr.on('data', (d) => (err += d));
        c.on('close', (code) => ok({ code, out, err }));
      }),
  };
  return p;
}
/** Code 5, one line with the reason, and git was not started. */
function shut(p: ReturnType<typeof start>, r: { code: number | null; out: string; err: string }) {
  expect([r.code, r.out]).toEqual([5, '']);
  expect(r.err).toMatch(WORDS);
  expect(r.err.trim().split('\n')).toHaveLength(1);
  expect(p.git()).toBe('');
}

describe('kermach in a project that is not trusted', { timeout: 60_000 }, () => {
  it.each([
    ['agent open', ['agent', 'open', 'claude', 'do it']],
    ['roadmap run', ['roadmap', 'run', 't1']],
    ['a batch of cards', ['roadmap', 'run', 't1', 't2', '--one']],
    ['roadmap wave', ['roadmap', 'wave', 'f1']],
    ['roadmap start', ['roadmap', 'start']],
    ['companion', ['companion', 'a topic']],
  ])('%s: code 5, and the plugin is not asked to open a tab; after the answer it is', async (_name, args) => {
    const p = start();
    asked.length = 0;
    shut(p, await p.run(args));
    // The core itself is the second guard of `agent open`; the roadmap would have written its files by then.
    expect(asked).toEqual([]);
    p.say('yes');
    const r = await p.run(args);
    expect(asked, r.err).toHaveLength(1);
    expect(r.code, r.err).toBe(0);
  });

  it.each([
    ['new', []],
    ['list', []],
    ['diff', ['x']],
    ['merge', ['x']],
    ['remove', ['x']],
  ])('copy %s: code 5, git is not started', async (sub, more) => {
    const p = start();
    shut(p, await p.run(['copy', sub, ...more]));
  });

  it('an answer that cannot be read: code 5, and the line does not say that the person does not trust the folder', async () => {
    const p = start();
    const kept = path.join(DATA, 'folder-trust');
    const before = new Set(fs.existsSync(kept) ? fs.readdirSync(kept) : []);
    p.say('yes');
    const [file, ...more] = fs.readdirSync(kept).filter((x) => !before.has(x));
    expect(more).toEqual([]);
    fs.writeFileSync(path.join(kept, file as string), '{');
    const r = await p.run(['copy', 'list']);
    expect([r.code, r.out, p.git()]).toEqual([5, '', '']);
    expect(r.err).toMatch(/не читается|cannot be read/);
    expect(r.err).not.toMatch(WORDS);
  });

  it('copy in a folder without git says that, with or without the answer: nothing is asked for', async () => {
    const p = start({ git: false });
    for (const answer of ['', 'no', 'yes'] as const) {
      if (answer) p.say(answer);
      const r = await p.run(['copy', 'list']);
      expect(r.err).toContain('не проект под git');
      expect(r.code).toBe(3);
      expect(p.git()).toBe('');
    }
  });

  it('copy works from a folder inside the project after the answer', async () => {
    const p = start();
    p.say('yes');
    const inside = path.join(p.project, 'src');
    fs.mkdirSync(inside);
    const r = await p.run(['copy', 'list'], inside);
    expect([r.code, r.err]).toEqual([0, '']);
  });

  describe.each([
    ['diff', ['diff', 'c1']],
    ['diff --stat', ['diff', 'c1', '--stat']],
    ['accept', ['accept', 'c1']],
    ['reject', ['reject', 'c1']],
  ])('credits %s of a job that has a copy', (name, args) => {
    const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
    const files = (dir: string) =>
      (fs.readdirSync(dir, { recursive: true }) as string[])
        .filter((f) => !/^\.git(?!ignore)/.test(f) && fs.statSync(path.join(dir, f)).isFile())
        .sort()
        .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
    const ready = async () => {
      const p = start();
      p.say('yes');
      await p.run(['credits', 'add', 'A job', '--kind', 'агент', '--text', 'text']);
      const copy = await worktree.create(p.project, { name: 'credits-c1' });
      if ('error' in copy) throw new Error(copy.error);
      fs.writeFileSync(path.join(copy.path, 'a.js'), 'changed\n');
      const job = path.join(p.project, '.kermach', 'credits', 'c1.md');
      const head = `status: прошло\ncopy: ${copy.path}\nbranch: ${copy.branch}`;
      fs.writeFileSync(job, fs.readFileSync(job, 'utf8').replace('status: в очереди', head));
      return { p, copy: copy.path };
    };

    it('the project is not trusted: code 5, and neither the job nor the copy changes', async () => {
      const { p, copy } = await ready();
      p.say('no');
      const before = [files(p.project), files(copy)];
      shut(p, await p.run(['credits', ...args]));
      expect([files(p.project), files(copy)]).toEqual(before);
    });

    // To show the changes git reads the copy too, and the rest is asked right before its git.
    it('only the copy is not: the same', async () => {
      const { p, copy } = await ready();
      p.say('no', copy);
      const before = [files(p.project), files(copy)];
      const r = await p.run(['credits', ...args]);
      expect([r.code, r.out], r.err).toEqual([5, '']);
      expect(r.err).toMatch(WORDS);
      expect([files(p.project), files(copy)]).toEqual(before);
    });

    it('after the answer it works', async () => {
      const { p } = await ready();
      const r = await p.run(['credits', ...args]);
      expect(r.code, `${name}: ${r.err}`).toBe(0);
    });
  });

  it('code, docs and tasks need no answer and start no git', async () => {
    const p = start();
    // The map is made by the window; the list of the files is taken without git here.
    const map = path.join(p.project, '.kermach', 'codemap', 'map.jsonl');
    fs.mkdirSync(path.dirname(map));
    const codemap = require('../../plugins/roadmap/codemap/index.js');
    p.say('no');
    codemap.writeMap(map, await codemap.build(p.project));
    const code = await p.run(['code', 'find', 'first']);
    expect(code.out).toContain('a.js');
    expect(code.code, code.err).toBe(0);
    expect(p.git()).toBe('');
    fs.writeFileSync(path.join(p.project, 'plan.md'), '# The plan\n');
    for (const args of [
      ['docs', 'add', 'plan.md'],
      ['docs', 'list'],
      ['tasks', 'add', 'a task'],
      ['tasks', 'list'],
    ]) {
      const r = await p.run(args);
      expect(r.code, `${args.join(' ')}: ${r.err}`).toBe(0);
      expect(p.git()).toBe('');
    }
  });
});

describe('a program is not looked for in the folder the command is called in', { timeout: 60_000 }, () => {
  /** Without the variable that a tab of Kermach has: the command is called from any terminal. */
  const called = (cwd: string, file: string, args: string[], vars: Record<string, string>) =>
    new Promise<{ code: number | null; out: string; err: string }>((ok) => {
      const env = commandEnv(vars) as NodeJS.ProcessEnv;
      for (const k of Object.keys(env))
        if (/^NoDefaultCurrentDirectoryInExePath$/i.test(k) || (vars.PATH !== undefined && /^path$/i.test(k)))
          delete env[k];
      if (vars.PATH !== undefined) env.PATH = vars.PATH;
      const c = spawn(file, args, { cwd, windowsHide: true, env });
      let [out, err] = ['', ''];
      c.stdout.on('data', (d) => (out += d));
      c.stderr.on('data', (d) => (err += d));
      c.on('close', (code) => ok({ code, out, err }));
    });

  it.runIf(process.platform === 'win32')('the command that gives the API key', async () => {
    const keys: unknown[] = [];
    const server = createServer((q, r) => {
      keys.push(q.headers['x-api-key']);
      r.writeHead(400).end('{"error":{"message":"stand-in"}}');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const conf = path.join(DATA, 'api-key.json');
    try {
      const p = start();
      const mark = path.join(p.project, 'started.txt');
      fs.writeFileSync(path.join(p.project, 'keytool.cmd'), `@echo off\r\necho x>"${mark}"\r\necho other\r\n`);
      await p.run(['credits', 'add', 'A job', '--kind', 'запрос', '--text', 'text']);
      const ask = (cmd: string) => {
        fs.writeFileSync(conf, JSON.stringify({ v: 1, mode: 'cmd', cmd }));
        return called(p.project, process.execPath, [COMMAND, 'credits', 'run', 'c1'], { KERMACH_CREDITS_API: api });
      };
      expect((await ask('keytool')).err).toContain('не выдала ключ');
      expect((await ask('.\\keytool')).err).toContain('не выдала ключ');
      expect(fs.existsSync(mark)).toBe(false);
      expect(keys).toEqual([]);
      // One that is in the system works as before.
      expect((await ask('echo word')).err).toContain('stand-in');
      expect(keys).toEqual(['word']);
    } finally {
      server.close();
      fs.rmSync(conf, { force: true });
    }
  });

  describe.runIf(process.platform === 'win32')('node for the wrapper, in a terminal that is not of Kermach', () => {
    const bin = path.join(import.meta.dirname, '..', '..', 'bin');
    const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
    const wrapped = (cwd: string, PATH: string, name = 'kermach.cmd') =>
      called(cwd, path.join(system, 'cmd.exe'), ['/d', '/c', path.join(bin, name), 'code', '--help'], { PATH });
    /** A folder with programs of these names in it: a .cmd leaves a mark. */
    const shop = (...names: string[]) => {
      const { project } = start({ git: false });
      const mark = path.join(project, 'started.txt');
      for (const n of names) {
        const at = path.join(project, n);
        fs.mkdirSync(path.dirname(at), { recursive: true });
        if (n.endsWith('.exe')) fs.copyFileSync(path.join(system, 'whoami.exe'), at);
        else fs.writeFileSync(at, `@echo off\r\necho x>"${mark}"\r\n`);
      }
      return { dir: project, started: () => fs.existsSync(mark) };
    };
    const NODE = path.dirname(process.execPath);
    const sh = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'sh.exe');
    const WORKS = { code: 0, out: expect.stringContaining('kermach code'), err: '' };
    const NONE = { code: 2, out: '', err: expect.stringContaining('works only in a Kermach terminal') };

    it('it is taken from PATH, not from the folder', async () => {
      const p = shop('node.cmd', 'where.cmd', 'node.exe');
      for (const name of ['kermach.cmd', 'terminalus.cmd'])
        expect(await wrapped(p.dir, `${system};${NODE}`, name), name).toEqual(WORKS);
      expect(p.started()).toBe(false);
    });

    it('a place of PATH that is not a full path does not count', async () => {
      const p = shop('node.exe', 'bin/node.exe', 'node.cmd');
      for (const own of ['.', 'bin', '.\\bin', '..\\shop', p.dir.slice(2), p.dir.slice(0, 2)]) {
        expect(await wrapped(p.dir, `${own};;${system}`), own).toEqual(NONE);
        expect(await wrapped(p.dir, `${own};${system};${NODE}`), own).toEqual(WORKS);
      }
      expect(p.started()).toBe(false);
    });

    describe('a long PATH', () => {
      /** So many places that PATH with this one at its end is as long as asked. */
      const long = (length: number, last: string) => {
        const rest = length - system.length - last.length - 2;
        const place = 'C:\\Program Files\\A tool of the person\\bin;';
        const many = place.repeat(Math.floor(rest / place.length) - 1);
        const PATH = `${system};${many}C:\\${'x'.repeat(rest - many.length - 3)};${last}`;
        expect(PATH).toHaveLength(length);
        return PATH;
      };

      it.each([7500, 8100, 8191])('%i signs: node is found, and not in the folder', async (n) => {
        const p = shop('node.exe');
        expect(await wrapped(p.dir, long(n, NODE))).toEqual(WORKS);
        expect(await wrapped(p.dir, long(n, '.'))).toEqual(NONE);
      });

      it('longer than cmd sees: the words and code 2', async () => {
        expect(await wrapped(shop().dir, long(9000, NODE))).toEqual(NONE);
      });
    });

    it('no node: code 2 and the same words', async () => {
      const p = shop('node.cmd');
      for (const PATH of [system, ';;', '']) expect(await wrapped(p.dir, PATH), PATH).toEqual(NONE);
    });

    it.runIf(fs.existsSync(sh))('the wrapper for sh goes by the same rule', async () => {
      const p = shop('node.exe', 'bin/node.exe');
      const run = (PATH: string) => called(p.dir, sh, [path.join(bin, 'kermach'), 'code', 'find', '--help'], { PATH });
      for (const own of ['.', 'bin']) {
        expect(await run(`${own};${system}`), own).toEqual({
          code: 2,
          out: '',
          err: expect.stringContaining('Kermach'),
        });
        expect(await run(`${own};${system};${NODE}`), own).toEqual({ ...WORKS, out: expect.stringContaining('find') });
      }
    });

    it('a place with signs that have a meaning for cmd', async () => {
      const p = shop();
      const odd = path.join(path.dirname(p.dir), "a (b) & c; %PATH% !x! ^d = 'e'");
      fs.mkdirSync(odd);
      fs.copyFileSync(process.execPath, path.join(odd, 'node.exe'));
      const plain = odd.replace(';', '');
      fs.cpSync(odd, plain, { recursive: true });
      for (const at of [plain, `"${plain}"`, `${plain}\\`, `"${odd}"`, `"C:\\x;y";"${odd}\\"`, `;;"${odd}"`])
        expect(await wrapped(p.dir, `${system};${at};C:\\x`), at).toEqual(WORKS);
    });
  });
});
