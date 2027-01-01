// The copy a card of the roadmap works in without a person: made from the last commit, so that nothing the person has not
// committed gets into the history with it, and the four checks around it (main/pilot-copies.ts). The order here is the one
// the caller keeps: the project is asked, the copy is made and asked, the preparation puts its folders there and the copy
// is asked again, the agent works, the copy is asked before its edits are recorded, then the merge. The history is looked
// at whole (`git log --all`), not only the last commit: a merge brings all the commits of a copy.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-pilot-copies-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

// Git's settings of the machine (a global .gitignore, autocrlf, signing) must not decide here.
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
// The person's answers about the folders are read here, not on this computer.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = path.join(work, 'data');

const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
worktree.useText((_key, text) => text);
const pilot = () => require('../../dist/main/pilot-copies.js') as typeof import('../../main/pilot-copies.ts');
const board = require('../../plugins/roadmap/board.js');

const PASSWORD = 'made-up-password-7f3a';
const ENV = `KEY=${PASSWORD}\n`;
const BOTH = 'node_modules/\n.env\n';
const CARD = '.kermach/roadmap/t1.md';
type Files = Record<string, string>;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  });
const put = (dir: string, files: Files = {}) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
};
const read = (dir: string, name: string) => {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8');
  } catch {
    return null;
  }
};
const commit = (dir: string, message: string) => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', message);
};
/** Every file the commits of these refs touched. */
const inHistory = (dir: string, ...refs: string[]) => [
  ...new Set(
    git(dir, 'log', '--format=', '--name-only', '--no-renames', '-m', ...refs)
      .split('\n')
      .filter(Boolean),
  ),
];
const leaked = (dir: string, ...refs: string[]) => git(dir, 'log', '-p', '-m', ...refs).includes(PASSWORD);

let count = 0;
function newProject(committed: Files = {}, files: Files = {}) {
  const dir = path.join(work, `p${++count}`);
  put(dir, { 'src/a.js': 'module.exports = 0;\n', ...committed });
  git(dir, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, dir);
  commit(dir, 'first');
  put(dir, files);
  return dir;
}
/** The answer of a function that may give an error instead. */
const ok = <T extends object>(r: T): Exclude<T, { error: string }> => {
  if ('error' in r) throw new Error(String(r.error));
  return r as Exclude<T, { error: string }>;
};
async function newCopy(project: string, name = 'pilot-t1-1') {
  const r = ok(await worktree.create(project, { name, fromHead: true }));
  return { ...r, name };
}
const prepare = (copy: string) => put(copy, { 'node_modules/ms/index.js': 'module.exports = 1;\n' });

describe('a copy from the last commit', { timeout: 120000 }, () => {
  for (const where of ['in git', 'not in git', 'in .gitignore'] as const) {
    for (const later of [true, false]) {
      it(`the board is ${where}, ${later ? 'and is written after the copy is made' : 'and stays as it was'}: neither it, nor a draft, nor an edit of the person gets into the history`, async () => {
        const project = newProject();
        put(project, {
          '.kermach/roadmap/passport.md': fs.readFileSync(
            path.join(import.meta.dirname, '../../plugins/roadmap/samples/passport.md'),
            'utf8',
          ),
        });
        board.create(project, 'phase', { title: 'Phase', goal: 'goal' });
        board.create(project, 'card', { title: 'Card one', phase: 'f1', what: 'do it', why: 'why', check: 'npm test' });
        if (where === 'in .gitignore') put(project, { '.gitignore': '.kermach/\n' });
        if (where === 'in git') git(project, 'add', '-A');
        if (where === 'in .gitignore') git(project, 'add', '.gitignore');
        if (where !== 'not in git') git(project, 'commit', '-qm', 'board');
        const start = git(project, 'rev-parse', 'HEAD').trim();
        board.update(project, 't1', { tries: '1' });
        put(project, {
          'draft.txt': 'a draft\n',
          'src/a.js': 'module.exports = "an edit";\n',
          'staged.txt': 'staged\n',
        });
        git(project, 'add', 'staged.txt');

        const copy = await newCopy(project);
        const from = git(copy.path, 'rev-parse', 'HEAD').trim();
        put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
        ok(await worktree.saveCopy(copy.path, 't1'));
        if (later) board.update(project, 't1', { checked: 'done 2026-12-26 05:40' });
        const mine = () => ['draft.txt', 'src/a.js', 'staged.txt', CARD].map((f) => read(project, f));
        const before = mine();

        expect(inHistory(project, `${start}..${copy.branch}`), 'the branch of the copy').toEqual(['src/t1.js']);
        expect(await worktree.mergeCopy(project, copy)).toMatchObject({ files: ['src/t1.js'] });
        expect(inHistory(project, '--all', `^${start}`), 'the history').toEqual(['src/t1.js']);
        expect(mine(), 'the files of the person').toEqual(before);
        expect(from).toBe(start);
        expect(copy).toMatchObject({ changed: 0, untracked: 0, nested: [], exposed: [] });
      });
    }
  }

  it('settings files outside git come along; one that git does not ignore does not', async () => {
    const project = newProject(
      { '.gitignore': '.env\n*.local.json\n' },
      { '.env': ENV, '.claude/settings.local.json': '{}\n', 'server.key': PASSWORD },
    );
    const copy = await newCopy(project);
    expect(copy.copied.toSorted()).toEqual(['.claude/settings.local.json', '.env']);
    expect(read(copy.path, '.env')).toBe(ENV);
    expect(read(copy.path, 'server.key')).toBe(null);
  });

  it('without the option a copy has the edits of the person as before', async () => {
    const project = newProject({}, { 'draft.txt': 'a draft\n', 'src/a.js': 'module.exports = 5;\n' });
    const r = ok(await worktree.create(project, { name: 'c1' }));
    expect(r.changed).toBe(2);
    expect([read(r.path, 'draft.txt'), read(r.path, 'src/a.js')]).toEqual(['a draft\n', 'module.exports = 5;\n']);
  });
});

type Stop = 'before the copy' | 'after it is made' | 'after the preparation' | 'before the edits are recorded' | '';
interface Case {
  say: string;
  committed?: Files;
  files: Files;
  exclude?: string;
  /** What the agent does in the copy besides src/t1.js. */
  agent?: (copy: string) => unknown;
  stop: Stop;
  /** What the check names. */
  names?: string[];
  /** The agent wrote the password into the branch of the copy: only the history of the project can stay clean. */
  own?: boolean;
}
const unignore = (copy: string) => put(copy, { '.gitignore': 'node_modules/\n' });
const CASES: Case[] = [
  {
    say: '.gitignore is new, not committed',
    files: { '.gitignore': BOTH, '.env': ENV },
    stop: 'before the copy',
    names: ['.gitignore'],
  },
  {
    say: 'the line .env of .gitignore is not committed',
    committed: { '.gitignore': 'node_modules/\n' },
    files: { '.gitignore': BOTH, '.env': ENV },
    stop: 'before the copy',
    names: ['.gitignore'],
  },
  {
    say: 'a new .gitignore in a new folder',
    committed: { '.gitignore': 'node_modules/\n' },
    files: { 'config/.gitignore': '.env\n', 'config/.env': ENV },
    stop: 'before the copy',
    names: ['config/.gitignore'],
  },
  {
    say: '.env in a new folder, not in .gitignore',
    committed: { '.gitignore': 'node_modules/\n' },
    files: { 'config/.env': ENV },
    stop: 'before the copy',
    names: ['config/.env'],
  },
  {
    say: '.gitignore itself is hidden by .git/info/exclude',
    files: { '.gitignore': BOTH, '.env': ENV },
    exclude: '.gitignore\n',
    stop: 'after it is made',
    names: ['.env'],
  },
  {
    say: '.gitignore is committed and has no node_modules',
    committed: { '.gitignore': '.env\n' },
    files: { '.env': ENV },
    stop: 'after the preparation',
    names: ['node_modules/'],
  },
  {
    say: 'the agent took .env out of .gitignore',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: unignore,
    stop: 'before the edits are recorded',
    names: ['.env'],
  },
  {
    say: '... and committed everything',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      unignore(copy);
      commit(copy, 'agent');
    },
    stop: 'before the edits are recorded',
    names: ['.env'],
    own: true,
  },
  {
    say: '... and took .env out of git with the next commit',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      unignore(copy);
      commit(copy, 'agent');
      put(copy, { '.gitignore': BOTH });
      git(copy, 'rm', '-q', '--cached', '.env');
      commit(copy, 'undo');
    },
    stop: 'before the edits are recorded',
    names: ['.env'],
    own: true,
  },
  { say: '.gitignore is committed whole', committed: { '.gitignore': BOTH }, files: { '.env': ENV }, stop: '' },
  // What the checks of the settings files alone would not see.
  {
    say: 'the agent took node_modules out of .gitignore',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => put(copy, { '.gitignore': '.env\n' }),
    stop: 'before the edits are recorded',
    names: ['node_modules/'],
  },
  {
    say: 'the agent committed node_modules by force and took it out with the next commit',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      git(copy, 'add', '-f', 'node_modules');
      git(copy, 'commit', '-qm', 'agent');
      git(copy, 'rm', '-rq', '--cached', 'node_modules');
      git(copy, 'commit', '-qm', 'undo');
    },
    stop: 'before the edits are recorded',
    names: ['node_modules/'],
  },
  // Git ignores both and has them in the index: the next commit takes them.
  {
    say: 'the agent put node_modules into the index by force',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => git(copy, 'add', '-f', 'node_modules'),
    stop: 'before the edits are recorded',
    names: ['node_modules/'],
  },
  {
    say: 'the agent put .env into the index by force',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => git(copy, 'add', '-f', '.env'),
    stop: 'before the edits are recorded',
    names: ['.env'],
  },
  {
    // As a link is for git: the line node_modules/ is about folders only.
    say: 'the agent put a file in the place of node_modules',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      fs.rmSync(path.join(copy, 'node_modules'), { recursive: true });
      put(copy, { node_modules: '/somewhere/else', 'packages/a/node_modules': '/somewhere/else' });
    },
    stop: 'before the edits are recorded',
    names: ['node_modules', 'packages/a/node_modules'],
  },
];

describe(
  'the checks around a copy: what git ignores in the project and what of that is committed',
  {
    timeout: 120000,
  },
  () => {
    for (const c of CASES) {
      it(`${c.say}: ${c.stop ? `stopped ${c.stop}` : 'merged'}`, async () => {
        const project = newProject(c.committed, c.files);
        if (c.exclude) fs.writeFileSync(path.join(project, '.git', 'info', 'exclude'), c.exclude);
        const start = git(project, 'rev-parse', 'HEAD').trim();
        const env = Object.keys(c.files).find((f) => f.endsWith('.env')) as string;

        /** As the caller does it: the first check that names a file is the end. */
        const run = async (): Promise<{ stop: Stop; names: string[] }> => {
          const first = ok(await pilot().beforeCopy(project));
          expect(first.apart).toEqual([]);
          if (first.fresh.length || first.ignore.length)
            return { stop: 'before the copy', names: [...first.fresh, ...first.ignore] };
          const copy = await newCopy(project);
          expect(read(copy.path, env), 'the settings file is in the copy').toBe(ENV);
          const made = ok(await pilot().seenInCopy(copy.path));
          if (!made.files.length) prepare(copy.path);
          const ready = made.files.length ? made : ok(await pilot().seenInCopy(copy.path));
          if (ready.files.length) {
            // The copy has no work in it: it goes away without force.
            expect(await worktree.remove(copy.path, { made: [] })).toMatchObject({
              removed: true,
              branchDeleted: true,
            });
            return { stop: made.files.length ? 'after it is made' : 'after the preparation', names: ready.files };
          }
          put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
          c.agent?.(copy.path);
          const last = ok(await pilot().beforeRecord(project, copy.path));
          const names = [...last.settings, ...last.made];
          if (names.length) return { stop: 'before the edits are recorded', names };
          ok(await worktree.saveCopy(copy.path, 't1'));
          expect(await worktree.mergeCopy(project, copy)).toMatchObject({ files: ['src/t1.js'] });
          expect(await worktree.remove(copy.path, { made: [] })).toMatchObject({ removed: true, branchDeleted: true });
          return { stop: '', names: [] };
        };
        const said = await run();

        expect(inHistory(project, 'HEAD', `^${start}`), 'the history').toEqual(c.stop ? [] : ['src/t1.js']);
        expect(leaked(project, c.own ? 'HEAD' : '--all'), 'the history has the password').toBe(false);
        expect(said).toEqual({ stop: c.stop, names: c.names || [] });
        expect(read(project, env), 'the file of the person').toBe(ENV);
      });
    }
  },
);

describe('the check of the project before a copy', { timeout: 120000 }, () => {
  it('names a settings file that is only in the index, and a .gitignore that is changed, removed or only in the index', async () => {
    const project = newProject({ '.gitignore': 'dist/\n', 'b/.gitignore': 'x\n', '.npmrc': 'a=1\n' });
    put(project, { '.env': ENV, 'c/.gitignore': 'y\n', '.npmrc': 'a=2\n', '.env.example': 'KEY=\n' });
    git(project, 'add', '.env', 'c/.gitignore');
    put(project, { '.gitignore': 'dist/\nout/\n' });
    fs.rmSync(path.join(project, 'b/.gitignore'));
    const r = ok(await pilot().beforeCopy(project));
    // .npmrc is under git and .env.example is a sample: neither is a password outside git.
    expect(r.fresh).toEqual(['.env']);
    expect(r.ignore.toSorted()).toEqual(['.gitignore', 'b/.gitignore', 'c/.gitignore']);
  });

  it('names the keys that have no usual ending too, and not the open key or a sample', async () => {
    const project = newProject(
      { '.gitignore': 'secrets/\n' },
      { 'prod.env': ENV, 'keys/ID_RSA': PASSWORD, 'keys/id_rsa.pub': 'x\n', 'example.env': 'KEY=\n' },
    );
    put(project, { 'secrets/id_ed25519': PASSWORD, 'secrets/id_ed25519.pub': 'x\n', 'secrets/.htpasswd': PASSWORD });
    const r = ok(await pilot().beforeCopy(project));
    expect(r.fresh.toSorted()).toEqual(['keys/ID_RSA', 'prod.env']);
    expect(r.apart.toSorted()).toEqual(['secrets/.htpasswd', 'secrets/id_ed25519']);
  });

  it('names the settings files that would not reach the copy: in a folder ignored whole, or too large', async () => {
    const project = newProject(
      { '.gitignore': 'secrets/\n.claude/\n.env\n*.key\nnode_modules/\nvendor/\nbuild/\nother/\n' },
      {
        '.env': ENV,
        'config/.env': ENV,
        'secrets/.env': ENV,
        'secrets/deep/er/server.pem': PASSWORD,
        'secrets/readme.txt': 'x\n',
        'secrets/.env.example': 'KEY=\n',
        '.claude/settings.local.json': '{}\n',
        'node_modules/a/.npmrc': 'a=1\n',
        'vendor/node_modules/a/.npmrc': 'a=1\n',
        'build/cert.pem': 'x\n',
        // Another repository inside the project: its files are not this project's, so it is only told that nobody looked there.
        'other/.git/HEAD': 'ref: refs/heads/main\n',
        'other/.env': ENV,
      },
    );
    put(project, { 'big.key': '' });
    fs.truncateSync(path.join(project, 'big.key'), 6 * 1024 * 1024);
    const outside = path.join(work, `outside-${count}`);
    put(outside, { '.env': ENV });
    fs.symlinkSync(outside, path.join(project, 'secrets', 'link'), 'junction');

    const r = ok(await pilot().beforeCopy(project, { made: ['build'] }));
    expect(r).toMatchObject({ fresh: [], ignore: [], unread: ['other/'] });
    const apart = ['.claude/settings.local.json', 'big.key', 'secrets/.env', 'secrets/deep/er/server.pem'];
    expect(r.apart.toSorted()).toEqual(apart);
    expect(ok(await pilot().beforeCopy(project)).apart.toSorted()).toEqual([...apart, 'build/cert.pem'].toSorted());
    // It says what the copy then has.
    const copy = await newCopy(project);
    expect(copy.copied.toSorted()).toEqual(['.env', 'config/.env']);
    for (const f of apart) expect(read(copy.path, f), f).toBe(null);
  });

  it('a folder too large to look through is named, not passed over', async () => {
    const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`cache/${i}/x.txt`, 'x\n']));
    const project = newProject({ '.gitignore': 'secrets/\ncache/\n' }, { ...files, 'secrets/.env': ENV });
    expect(ok(await pilot().beforeCopy(project, { limit: 20 })).unread).toContain('cache/');
    expect(ok(await pilot().beforeCopy(project))).toMatchObject({ apart: ['secrets/.env'], unread: [] });
  });

  it('an ignored folder that is a repository of its own, or has one inside, is named: its .env is not in the copy', async () => {
    const project = newProject(
      { '.gitignore': 'secrets/\nkeys/\nnode_modules/\n' },
      {
        'secrets/.env': ENV,
        'keys/a.pem': 'x\n',
        'keys/team/b.pem': 'x\n',
        // A repository in node_modules holds nothing of the person.
        'node_modules/a/.git/HEAD': 'ref: refs/heads/main\n',
      },
    );
    git(path.join(project, 'secrets'), 'init', '-q');
    git(path.join(project, 'keys/team'), 'init', '-q');
    const r = ok(await pilot().beforeCopy(project));
    expect({ ...r, unread: r.unread.toSorted() }).toEqual({
      fresh: [],
      ignore: [],
      apart: ['keys/a.pem'],
      unread: ['keys/', 'secrets/'],
    });
    expect(read((await newCopy(project)).path, 'secrets/.env')).toBe(null);
  });

  it('a folder that cannot be read is named too', async () => {
    const project = newProject({ '.gitignore': 'secrets/\nkeys/\n' }, { 'secrets/.env': ENV, 'keys/a.pem': 'x\n' });
    const readdir = fs.promises.readdir as (...a: unknown[]) => Promise<never>;
    const spy = vi
      .spyOn(fs.promises, 'readdir')
      .mockImplementation(((dir: string, ...rest: unknown[]) =>
        path.basename(dir) === 'secrets' ? Promise.reject(new Error('EPERM')) : readdir(dir, ...rest)) as never);
    try {
      expect(await pilot().beforeCopy(project)).toMatchObject({ apart: ['keys/a.pem'], unread: ['secrets/'] });
    } finally {
      spy.mockRestore();
    }
  });

  // Elsewhere a link is a file for git, so it is not in the list of folders.
  it.runIf(process.platform === 'win32')(
    'a junction that git lists as an ignored folder is looked through',
    async () => {
      const project = newProject({ '.gitignore': 'keys/\n' });
      const outside = path.join(work, `outside-${count}`);
      put(outside, { '.env': ENV });
      fs.symlinkSync(outside, path.join(project, 'keys'), 'junction');
      expect(ok(await pilot().beforeCopy(project)).apart).toEqual(['keys/.env']);
    },
  );

  it('git does not answer: an error, not «nothing found»', async () => {
    const dir = path.join(work, 'no-git');
    fs.mkdirSync(dir, { recursive: true });
    expect(await pilot().beforeCopy(dir)).toHaveProperty('error');
    expect(await pilot().seenInCopy(dir)).toHaveProperty('error');
    expect(await pilot().beforeRecord(newProject(), dir)).toHaveProperty('error');
    expect(await pilot().nextPilot(dir, 't1')).toHaveProperty('error');
  });
});

describe('the checks of a copy', { timeout: 120000 }, () => {
  it('see an edit of a file under git, a removed one and a new one, also when git status is told to hide new files', async () => {
    const project = newProject({ 'b.txt': 'b\n' });
    const copy = await newCopy(project);
    expect(await pilot().seenInCopy(copy.path)).toEqual({ files: [] });
    git(project, 'config', 'status.showUntrackedFiles', 'no');
    put(copy.path, { 'src/a.js': 'module.exports = 2;\n', 'my out/x.txt': 'x\n', 'my out/y.txt': 'y\n' });
    fs.rmSync(path.join(copy.path, 'b.txt'));
    expect(ok(await pilot().seenInCopy(copy.path)).files.toSorted()).toEqual(['b.txt', 'my out/', 'src/a.js']);
  });

  it('before the edits are recorded: the list of the brought files is read from the disk, the name does not matter', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    fs.rmSync(path.join(project, '.env'));
    fs.renameSync(path.join(copy.path, '.env'), path.join(copy.path, '.env.local'));
    expect(await pilot().beforeRecord(project, copy.path)).toEqual({ settings: ['.env.local'], made: [] });
  });

  it('a new settings file of the agent is its work, and a folder of the preparation the project has in git too', async () => {
    const project = newProject({ '.gitignore': '.env\n', 'build/pack.js': '1\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.npmrc': 'engine-strict=true\n', 'build/new.js': '2\n', 'out/x.js': '3\n' });
    const said = (made: string[]) => pilot().beforeRecord(project, copy.path, { made });
    expect(await said(['build'])).toEqual({ settings: [], made: [] });
    expect(await said(['build', 'out/'])).toEqual({ settings: [], made: ['out/'] });
  });

  it('a file named node_modules that the project has in git is no reason to stop, nor is a name that only ends so', async () => {
    const project = newProject({ 'packages/a/node_modules': '../node_modules\n' });
    const copy = await newCopy(project);
    put(copy.path, {
      'packages/a/node_modules': '../../node_modules\n',
      my_node_modules: 'a file of the agent\n',
      'its_node_modules/x.js': '1\n',
    });
    expect(await pilot().beforeRecord(project, copy.path)).toEqual({ settings: [], made: [] });
  });

  // The merge takes the branch of the copy, while the edits are recorded where its HEAD is.
  const LEFT: [string, string[]][] = [
    ['a commit without a branch', ['--detach']],
    ['another branch', ['-b', 'kermach/other']],
  ];
  for (const [say, how] of LEFT)
    for (const what of ['node_modules', '.env'])
      it(`the agent committed ${what} by force and went to ${say}: stopped, the branch still has it`, async () => {
        const project = newProject({ '.gitignore': BOTH }, { '.env': ENV });
        const start = git(project, 'rev-parse', 'HEAD').trim();
        const copy = await newCopy(project);
        prepare(copy.path);
        put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
        git(copy.path, 'add', '-f', 'src', what);
        git(copy.path, 'commit', '-qm', 'agent');
        git(copy.path, 'checkout', '-q', ...how, start);
        const said = await pilot().beforeRecord(project, copy.path);
        // As the caller does it.
        if (!('error' in said) && ![...said.settings, ...said.made].length) await worktree.mergeCopy(project, copy);
        expect(inHistory(project, 'HEAD', `^${start}`), 'the history').toEqual([]);
        expect(said).toMatchObject({ error: expect.stringContaining(copy.branch), away: true });

        git(copy.path, 'checkout', '-q', copy.branch);
        const back = ok(await pilot().beforeRecord(project, copy.path));
        expect([...back.settings, ...back.made]).toEqual([what === '.env' ? '.env' : 'node_modules/']);
      });

  it('the name of a folder of the preparation in another case: the same folder on Windows, another one elsewhere', async () => {
    const project = newProject({ '.gitignore': '.env\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'build/x.js': '1\n' });
    const win = process.platform === 'win32';
    const said = await pilot().beforeRecord(project, copy.path, { made: ['Build'] });
    expect(said).toEqual({ settings: [], made: win ? ['build/'] : [] });
    const r = await worktree.remove(copy.path, { made: ['Build'] });
    expect(r).toMatchObject(win ? { removed: true } : { dirty: ['?? build/'] });
  });
});

describe('the removal of a copy that was prepared', { timeout: 120000 }, () => {
  const MADE = ['build', 'packages/a/dist'];
  const ready = async (ignore = 'node_modules/\nbuild/\ndist/\nnotes/\n.env\n') => {
    const project = newProject({ '.gitignore': ignore, 'packages/a/a.js': '1\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    prepare(copy.path);
    put(copy.path, {
      'packages/a/node_modules/b/index.js': '1\n',
      'packages/a/dist/x.js': '1\n',
      'build/deep/x.js': '1\n',
    });
    return { project, copy };
  };

  it('the folders of the preparation are no work: it goes without force, node_modules at any depth', async () => {
    const { copy } = await ready();
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject({ removed: true, branchDeleted: true });
    expect(fs.existsSync(copy.path)).toBe(false);
  });

  it('also inside a folder git ignores whole, while nothing else is there', async () => {
    const project = newProject({ '.gitignore': 'out/\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'out/build/x.js': '1\n', 'out/notes.md': 'n\n' });
    const r = await worktree.remove(copy.path, { made: ['out/build'] });
    expect('dirty' in r && r.dirty?.at(-1)?.trim()).toBe('out/');
    fs.rmSync(path.join(copy.path, 'out/notes.md'));
    expect(await worktree.remove(copy.path, { made: ['out/build'] })).toMatchObject({ removed: true });
  });

  it('also when git does not ignore them', async () => {
    const { copy } = await ready('.env\n');
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject({ removed: true });
  });

  it('without the option it is refused as before', async () => {
    const { copy } = await ready();
    const r = await worktree.remove(copy.path);
    expect(r).toHaveProperty('error');
    expect('dirty' in r && r.dirty?.join('\n')).toContain('node_modules/');
    expect(fs.existsSync(path.join(copy.path, 'build/deep/x.js'))).toBe(true);
  });

  const LOST: [string, Files, string][] = [
    ['an edit of a file under git', { 'src/a.js': 'module.exports = 7;\n' }, 'src/a.js'],
    ['a new file', { 'src/new.js': '1\n' }, 'src/new.js'],
    ['a new file beside a folder of the preparation', { 'packages/a/new.js': '1\n' }, 'packages/a/new.js'],
    ['a note in a folder git ignores', { 'notes/t1.md': 'n\n' }, 'notes/'],
    ['a folder with a name that begins alike', { 'build2/x.js': '1\n' }, 'build2/'],
    ['a folder with a name that ends in node_modules', { 'my_node_modules/x.js': '1\n' }, 'my_node_modules/'],
    ['a file with the name of a folder inside another one', { 'src/build/x.js': '1\n' }, 'src/build/'],
    ['another text of the settings file', { '.env': 'KEY=another\n' }, '.env'],
  ];
  for (const [say, files, name] of LOST)
    it(`${say} still stops it, and only that is named`, async () => {
      const { copy } = await ready();
      put(copy.path, files);
      const r = await worktree.remove(copy.path, { made: MADE });
      const dirty = ('dirty' in r && r.dirty) || [];
      expect(dirty.filter((l) => !l.endsWith(':')).map((l) => l.trim().replace(/^\S+ /, ''))).toEqual([name]);
      for (const [f, text] of Object.entries(files)) expect(read(copy.path, f)).toBe(text);
    });

  it('... also when git status is told to hide new files', async () => {
    const { project, copy } = await ready();
    git(project, 'config', 'status.showUntrackedFiles', 'no');
    put(copy.path, { 'src/new.js': '1\n' });
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject({ dirty: ['?? src/new.js'] });
  });

  it('a folder that has files under git was not made by the preparation', async () => {
    const project = newProject({ 'build/pack.js': '1\n', '.gitignore': '*.log\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'build/new.js': '1\n', 'build/run.log': '1\n' });
    const r = await worktree.remove(copy.path, { made: ['build'] });
    expect('dirty' in r && r.dirty?.map((l) => l.trim())).toEqual(
      expect.arrayContaining(['?? build/new.js', 'build/run.log']),
    );
  });

  it('... also when the agent took them out of git with a commit', async () => {
    const project = newProject({ 'build/pack.js': '1\n' });
    const copy = await newCopy(project);
    git(copy.path, 'rm', '-rq', 'build');
    git(copy.path, 'commit', '-qm', 'agent');
    put(copy.path, { 'build/new.js': '1\n' });
    expect(await worktree.remove(copy.path, { made: ['build'] })).toMatchObject({ dirty: ['?? build/'] });
    // The project takes them out as well: the commit the copy was made from still has them.
    git(project, 'rm', '-rq', 'build');
    git(project, 'commit', '-qm', 'no build');
    expect(await worktree.remove(copy.path, { made: ['build'] })).toMatchObject({ dirty: ['?? build/'] });
    expect(read(copy.path, 'build/new.js')).toBe('1\n');
  });

  it('... also when it was the agent who put files of it under git', async () => {
    const copy = await newCopy(newProject());
    put(copy.path, { 'build/pack.js': '1\n' });
    commit(copy.path, 'agent');
    put(copy.path, { 'build/new.js': '1\n' });
    expect(await worktree.remove(copy.path, { made: ['build'] })).toMatchObject({ dirty: ['?? build/new.js'] });
  });

  for (const ignore of ['build', '*.log'])
    it(`a file with the name of a folder of the preparation is no such folder, with ${ignore} in .gitignore`, async () => {
      const copy = await newCopy(newProject({ '.gitignore': `${ignore}\n` }));
      put(copy.path, { build: 'work\n' });
      const r = await worktree.remove(copy.path, { made: ['build'] });
      expect('dirty' in r && r.dirty?.at(-1)?.replace(/^\S* +/, '')).toBe('build');
      expect(read(copy.path, 'build')).toBe('work\n');
    });

  it('a settings file as it was brought is no work, also when the person has changed his since; the last one there is stays', async () => {
    const { project, copy } = await ready();
    const stopped = { dirty: [expect.any(String), '  .env'] };
    put(project, { '.env': 'KEY=changed later\n' });
    put(copy.path, { '.env': 'KEY=of the agent\n' });
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject(stopped);
    put(copy.path, { '.env': ENV });
    fs.rmSync(path.join(project, '.env'));
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject(stopped);
    put(project, { '.env': 'KEY=changed later\n' });
    // Without the option a person is asked, as before.
    const asked = await worktree.remove(copy.path);
    expect('dirty' in asked && asked.dirty).toContain('  .env');
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject({ removed: true });
  });

  it('a name that is no folder inside the copy allows nothing', async () => {
    const project = newProject({ '.gitignore': 'notes/\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'new.js': '1\n', 'notes/a.md': '1\n' });
    for (const made of ['', '.', './', '/', '..', '../pilot-t1-1', 'x/../..', copy.path, 'new.js'])
      expect(await worktree.remove(copy.path, { made: [made] }), made).toMatchObject({
        dirty: ['?? new.js', expect.any(String), '  notes/'],
      });
    // Other ways to write the same folder.
    for (const made of ['./notes', 'notes/', 'x/../notes'])
      expect(await worktree.remove(copy.path, { made: [made] }), made).toMatchObject({ dirty: ['?? new.js'] });
  });

  it('a commit that is not merged stays on its branch', async () => {
    const { project, copy } = await ready();
    put(copy.path, { 'src/t1.js': '1\n' });
    commit(copy.path, 'agent');
    expect(await worktree.remove(copy.path, { made: MADE })).toMatchObject({ removed: true, branchDeleted: false });
    expect(git(project, 'show', `${copy.branch}:src/t1.js`)).toBe('1\n');
  });

  // Git does not collapse such a file into its folder: the folder is not ignored as a whole, the file is by its own line.
  const INSIDE: [string, string, string, string[]][] = [
    ['a settings file in node_modules', '.env\n', 'node_modules/a/.env', []],
    ['a map in a folder the caller names', '*.map\n', 'build/x.map', ['build']],
    ['a log deep in node_modules of a package', '*.log\n', 'packages/a/node_modules/b/c/run.log', []],
  ];
  for (const [say, ignore, file, made] of INSIDE)
    it(`${say}, ignored by a line of its own, is no work`, async () => {
      const copy = await newCopy(newProject({ '.gitignore': ignore, 'packages/a/a.js': '1\n' }));
      // With a file beside it that no line ignores, else git names the whole folder.
      put(copy.path, { [file]: 'of the preparation\n', [`${path.posix.dirname(file)}/index.js`]: '1\n' });
      expect(await worktree.remove(copy.path, { made })).toMatchObject({ removed: true, branchDeleted: true });
      expect(fs.existsSync(copy.path)).toBe(false);
    });

  const KEPT: [string, Files, Files, string][] = [
    ['in a folder with a name that ends in node_modules', {}, { 'my_node_modules/a/.env': ENV }, 'my_node_modules/'],
    ['in a named folder that has files under git', { 'build/pack.js': '1\n' }, { 'build/x.map': '1\n' }, 'build/x.map'],
    ['beside a folder of the preparation', {}, { 'notes.log': '1\n' }, 'notes.log'],
  ];
  for (const [say, committed, files, name] of KEPT)
    it(`an ignored file ${say} still stops it, and only that is named`, async () => {
      const copy = await newCopy(newProject({ '.gitignore': '.env\n*.map\n*.log\n', ...committed }));
      prepare(copy.path);
      put(copy.path, { 'node_modules/ms/.env': '1\n', ...files });
      const r = await worktree.remove(copy.path, { made: ['build'] });
      const dirty = ('dirty' in r && r.dirty) || [];
      expect(dirty.filter((l) => !l.endsWith(':')).map((l) => l.trim())).toEqual([name]);
      for (const [f, text] of Object.entries(files)) expect(read(copy.path, f)).toBe(text);
    });
});

describe('the questions to git when a copy is removed', { timeout: 120000 }, () => {
  // Git answers with the real path of the repository. The folder of the project may be spelled another way: through a
  // link, or with a short 8.3 name in it. That is one folder, so no more is asked about it.
  for (const how of ['as git spells it', 'through a link'] as const)
    it(`an ordinary removal asks the same, with the folder of the project ${how}`, async () => {
      let project = fs.realpathSync.native(newProject({ '.gitignore': '.env\n' }, { '.env': ENV }));
      const name = path.basename(project);
      if (how === 'through a link') {
        fs.symlinkSync(project, `${project}-link`, 'junction');
        project = `${project}-link`;
      }
      const copy = await newCopy(project);
      const asked = vi.spyOn(require('../../dist/main/processes.js').processes(), 'execFile');
      try {
        expect(await worktree.leftovers(copy.path)).toEqual([]);
        expect(await worktree.remove(copy.path)).toMatchObject({ removed: true, branchDeleted: true });
        const said = asked.mock.calls.map((call) => {
          const [, args, options] = call as unknown as [string, string[], { cwd: string }];
          const where = path.basename(options.cwd);
          return `${where === copy.name ? 'copy' : where}: ${args.join(' ')}`;
        });
        // Every call of git says this first (D-105, D-106).
        const pre = '-c core.fsmonitor=false -c safe.bareRepository=explicit';
        const status = `copy: ${pre} -c core.quotePath=false status --porcelain --ignored`;
        const common = `copy: ${pre} rev-parse --path-format=absolute --git-common-dir`;
        expect(said).toEqual([
          status,
          common,
          common,
          status,
          common,
          `copy: ${pre} rev-parse --abbrev-ref HEAD`,
          `${name}: ${pre} worktree prune`,
          `${name}: ${pre} branch -d ${copy.branch}`,
        ]);
      } finally {
        asked.mockRestore();
      }
    });
});

describe('the removal of a copy with commits that no branch has', { timeout: 120000 }, () => {
  /** The agent leaves the branch of the copy and commits. */
  const away = async () => {
    const project = newProject();
    const copy = await newCopy(project);
    git(copy.path, 'checkout', '-q', '--detach');
    put(copy.path, { 'src/w.js': '1\n' });
    commit(copy.path, 'work of the agent');
    return { project, copy, sha: git(copy.path, 'rev-parse', 'HEAD').trim() };
  };

  it('they stop it, and each is named', async () => {
    const { copy, sha } = await away();
    const r = await worktree.remove(copy.path, { made: [] });
    expect(r).toMatchObject({
      error: expect.any(String),
      dirty: [expect.stringMatching(/^[0-9a-f]+ work of the agent$/)],
    });
    expect('dirty' in r && sha.startsWith(r.dirty![0]!.split(' ')[0]!)).toBe(true);
    expect(read(copy.path, 'src/w.js')).toBe('1\n');
    // With force it is the word of a person.
    expect(await worktree.remove(copy.path, { made: [], force: true })).toMatchObject({ removed: true });
  });

  for (const keep of ['branch', 'tag'])
    it(`with a ${keep} that has them it goes`, async () => {
      const { project, copy, sha } = await away();
      git(project, keep, 'kept', sha);
      expect(await worktree.remove(copy.path, { made: [] })).toMatchObject({ removed: true });
      expect(git(project, 'show', 'kept:src/w.js')).toBe('1\n');
    });

  it('without the option the removal is as before', async () => {
    const { copy } = await away();
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
  });
});

describe('the name of a copy', { timeout: 120000 }, () => {
  it('the next number is after the folders, the branches and the records of the caller', async () => {
    const project = newProject();
    const next = async (...used: string[]) => ok(await pilot().nextPilot(project, 't12', used)).name;
    expect(await next()).toBe('pilot-t12-1');
    // Other cards and copies of other kinds have their own numbers.
    git(project, 'branch', 'kermach/pilot-t1-8');
    git(project, 'branch', 'kermach/pilot-t123-9');
    git(project, 'branch', 'kermach/auto-t12-7');
    expect(await next('pilot-t1-5', 'pilot-t120-6')).toBe('pilot-t12-1');

    const first = await newCopy(project, await next());
    expect(await next()).toBe('pilot-t12-2');
    // The folder is gone, the branch with its work is not merged.
    put(first.path, { 'src/t12.js': '1\n' });
    commit(first.path, 'agent');
    await worktree.remove(first.path);
    expect(await next()).toBe('pilot-t12-2');
    git(project, 'branch', 'kermach/pilot-t12-9');
    expect(await next()).toBe('pilot-t12-10');
    // A folder git does not know.
    put(`${project}-копии`, { 'pilot-t12-11/x.txt': 'x\n' });
    expect(await next()).toBe('pilot-t12-12');
    expect(await next('pilot-t12-20', 'pilot-t12-3')).toBe('pilot-t12-21');
    // One folder for Windows, whatever the case.
    expect(await next('Pilot-T12-30')).toBe('pilot-t12-31');
    expect(await worktree.create(project, { name: 'pilot-t12-9', fromHead: true })).toMatchObject({ taken: true });
  });

  it('one that is taken while the copy is being made is told as taken, another failure of git is not', async () => {
    const project = newProject();
    // The folder of the copies is made after create has looked whether the name is free, and before git is called.
    const spy = vi.spyOn(fs, 'mkdirSync').mockImplementationOnce((() => {
      git(project, 'branch', 'kermach/pilot-t1-1');
    }) as never);
    try {
      const late = await worktree.create(project, { name: 'pilot-t1-1', fromHead: true });
      expect(late).toEqual({ error: expect.stringContaining('already exists'), taken: true });
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
    // A hook that fails leaves the folder and the branch behind: with taken the caller would go on to the next name for ever.
    const hook = '.git/hooks/post-checkout';
    put(project, { [hook]: '#!/bin/sh\necho no >&2\nexit 1\n' });
    fs.chmodSync(path.join(project, hook), 0o755);
    expect(await worktree.create(project, { name: 'pilot-t1-2', fromHead: true })).toEqual({ error: 'no' });
  });

  it('is only for a card', async () => {
    const project = newProject();
    for (const card of ['', 'f1', 't', 't1-2', '../t1', 't1 '])
      await expect(pilot().nextPilot(project, card), card).rejects.toThrow('card');
  });
});
