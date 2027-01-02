// A settings file outside git (.env and the like) goes into a copy of the project, or a check that needs it fails there,
// but never into the project's history: not with the snapshot of `kermach copy new`, not when the edits of the copy are
// recorded, not with the merge (main/worktree.ts). The password here is made up, the repositories are temporary, and
// it is looked for in every commit (`git log -p`), not only in the last one: a merge brings all the commits of a copy.
// The modules are the built ones (dist/): the build is made before the tests (`pnpm run build`). divergence: D-091
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-copy-settings-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

// Git's settings of the machine (a global .gitignore, autocrlf, signing) must not decide here.
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n\ttemplateDir =\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
// The person's answers about the folders are read here, not on this computer.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = path.join(work, 'data');
// A UTF-8 locale, as on Linux, macOS and the runners of GitHub: git converts the messages by it even with --encoding=none.
process.env.LC_ALL = 'en_US.UTF-8';

const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
worktree.useText((_key, text) => text);
const { marksOf, listed, inListed } =
  require('../../dist/main/settings-marks.js') as typeof import('../../main/settings-marks.ts');
const credits = require('../../plugins/credits/main.js');
const automations = require('../../plugins/automations/copy.js');
const points = require('../../plugins/git/points.js');

const PASSWORD = 'made-up-password-7f3a';
const ENV = `KEY=${PASSWORD}\n`;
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
/** The password in the commits of these refs. */
const leaked = (dir: string, ...refs: string[]) => git(dir, 'log', '-p', '-m', ...refs).includes(PASSWORD);

let count = 0;
/** The repositories newProject has made, by their committed files: a copy of a folder is much faster than four runs of git. */
const samples = new Map<string, string>();
function newProject(committed: Files = {}, files: Files = {}) {
  const all = { 'src/a.js': 'module.exports = 0;\n', ...committed };
  const key = JSON.stringify(all);
  let sample = samples.get(key);
  if (!sample) {
    sample = path.join(work, `sample${samples.size}`);
    put(sample, all);
    git(sample, 'init', '-q');
    commit(sample, 'first');
    samples.set(key, sample);
  }
  const dir = path.join(work, `p${++count}`);
  fs.cpSync(sample, dir, { recursive: true });
  trustFolders(process.env.KERMACH_DATA, dir);
  put(dir, files);
  return dir;
}
/** The project itself is a linked working folder on its own branch. */
function linked(committed: Files, files: Files = {}) {
  // The main folder has a .env of its own: it is not the project the copy is made from.
  const main = newProject({}, { '.env': 'PORT=3\n' });
  const project = `${main}-linked`;
  git(main, 'worktree', 'add', '-q', '-b', 'feature', project);
  trustFolders(process.env.KERMACH_DATA, project);
  put(project, { 'own.txt': 'feature\n', ...committed });
  commit(project, 'feature');
  put(project, files);
  return project;
}
async function newCopy(project: string, name = 'c1') {
  const r = await worktree.create(project, { name });
  if ('error' in r) throw new Error(r.error);
  return { name, path: r.path, branch: r.branch };
}
type Copy = Awaited<ReturnType<typeof newCopy>>;
/** What the program does to take a copy: its edits are recorded, then merged. The words of the refusal, or ''. */
async function take(project: string, copy: Copy) {
  const saved = await worktree.saveCopy(copy.path, 'edits of the copy');
  if ('error' in saved) return saved.error;
  const r = await worktree.mergeCopy(project, copy);
  if ('error' in r) return r.error;
  expect(r).toHaveProperty('merged');
  return '';
}
/** The branch, the index and the working files of a folder. */
const state = (dir: string) => [
  git(dir, 'rev-parse', 'HEAD'),
  git(dir, 'ls-files', '-s'),
  git(dir, 'status', '--porcelain', '-uall', '--ignored'),
  read(dir, '.gitignore'),
  read(dir, '.env'),
];

/** What the agent writes when git ignores a settings file of the person and nobody brought it into the copy, and the file the refusal names. */
const BESIDE: { say: string; person: string; agent: Files; named: string }[] = [
  {
    say: 'the password of an ignored .env in a file of another name',
    person: '.env',
    agent: { 'other.key': `${ENV}A=1\n` },
    named: 'other.key',
  },
  {
    say: 'another text in the place of an ignored file',
    person: 'secrets.json',
    agent: { '.gitignore': '# nothing\n', 'secrets.json': '{ "of": "the agent" }\n' },
    named: 'secrets.json',
  },
];
/** Refused by name, as edits and as a commit of the agent: the history and the file of the person stay as they were. */
async function besideRefused(b: (typeof BESIDE)[number], copyOf: (project: string) => Copy | Promise<Copy>) {
  for (const committed of [false, true]) {
    const project = newProject({ '.gitignore': `${b.person}\n` }, { [b.person]: ENV });
    const copy = await copyOf(project);
    expect(read(copy.path, b.person), 'not in the copy').toBe(null);
    put(copy.path, b.agent);
    if (committed) commit(copy.path, 'agent');
    const before = state(project);
    expect(await take(project, copy), `committed: ${committed}`).toContain(b.named);
    expect(leaked(project, 'HEAD')).toBe(false);
    expect(state(project)).toEqual(before);
    expect(read(project, b.person), 'the file of the person').toBe(ENV);
  }
}

const BOTH = 'node_modules/\n.env\n';
const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`probe/${i}.txt`, `${i}\n`]));

interface Case {
  say: string;
  /** In the last commit of the project. */
  committed?: Files;
  /** Written after it. */
  files: Files;
  /** .git/info/exclude of the project. */
  exclude?: string;
  /** What the agent does in the copy besides src/t1.js. */
  agent?: (copy: string) => void;
  /** The settings file the refusal names; '' — merged without it. */
  refused: string;
  /** The agent wrote the password into the branch of the copy: only the history of the project can stay clean. */
  own?: boolean;
}

const unignore = (copy: string) => put(copy, { '.gitignore': 'node_modules/\n' });
const CASES: Case[] = [
  { say: '.env is not in .gitignore', files: { '.env': ENV }, refused: '.env' },
  {
    say: '.env is not in .gitignore, in a new folder',
    committed: { '.gitignore': BOTH.replace('.env', '/.env') },
    files: { 'config/.env': ENV },
    refused: 'config/.env',
  },
  {
    say: '.env is added to the index of the project, not committed',
    files: { '.env': ENV },
    refused: '.env',
  },
  { say: '.gitignore is new, not committed', files: { '.gitignore': BOTH, '.env': ENV }, refused: '' },
  {
    say: '.gitignore is new, not committed, and there are more than 100 new files',
    files: { '.gitignore': BOTH, '.env': ENV, ...many },
    refused: '.env',
  },
  {
    say: '.env is not in .gitignore, and there are more than 100 new files',
    files: { '.env': ENV, ...many },
    refused: '.env',
  },
  {
    say: '.env is added to the index of the project, and there are more than 100 new files',
    files: { '.env': ENV, ...many },
    refused: '.env',
  },
  {
    say: 'the line .env of .gitignore is not committed',
    committed: { '.gitignore': 'node_modules/\n' },
    files: { '.gitignore': BOTH, '.env': ENV },
    refused: '',
  },
  {
    say: 'a new .gitignore in a new folder',
    committed: { '.gitignore': 'node_modules/\n' },
    files: { 'config/.gitignore': '.env\n', 'config/.env': ENV },
    refused: '',
  },
  {
    say: '.gitignore is hidden by .git/info/exclude',
    files: { '.gitignore': BOTH, '.env': ENV },
    exclude: '.gitignore\n',
    refused: '.env',
  },
  {
    say: 'the agent took .env out of .gitignore',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: unignore,
    refused: '.env',
  },
  {
    say: 'the agent took .env out of .gitignore and committed everything',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      unignore(copy);
      commit(copy, 'agent');
    },
    refused: '.env',
    own: true,
  },
  {
    say: 'the agent committed .env and took it out with the next commit',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      unignore(copy);
      commit(copy, 'agent');
      put(copy, { '.gitignore': BOTH });
      git(copy, 'rm', '-q', '--cached', '.env');
      commit(copy, 'undo');
    },
    refused: '.env',
    own: true,
  },
  {
    say: 'the agent brought .env with a merge commit only',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => {
      git(copy, 'checkout', '-q', '-b', 'side');
      put(copy, { 'side.txt': 'side\n' });
      commit(copy, 'side');
      git(copy, 'checkout', '-q', 'kermach/c1');
      put(copy, { 'own.txt': 'own\n' });
      commit(copy, 'own');
      git(copy, 'merge', '-q', '--no-commit', '--no-ff', 'side');
      git(copy, 'add', '-f', '.env');
      git(copy, 'commit', '-qm', 'merge');
    },
    refused: '.env',
    own: true,
  },
  {
    // Git ignores the file and yet has it: a list of what git sees as new does not show it.
    say: 'the agent added .env to git by force, .gitignore as it was',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    agent: (copy) => void git(copy, 'add', '-f', '.env'),
    refused: '',
  },
  {
    say: '.gitignore is committed whole',
    committed: { '.gitignore': BOTH },
    files: { '.env': ENV },
    refused: '',
  },
];

// The tests go side by side (concurrent): most of their time git is at work.
describe.concurrent('a settings file outside git and a copy of the project', { timeout: 120000 }, () => {
  for (const c of CASES) {
    it(`${c.say}: ${c.refused ? 'the merge is refused' : 'merged without the file'}`, async () => {
      const project = newProject(c.committed, c.files);
      if (c.exclude) put(project, { '.git/info/exclude': c.exclude });
      if (c.say.includes('index of the project')) git(project, 'add', '.env');
      const env = Object.keys(c.files).find((f) => f.endsWith('.env')) as string;

      const copy = await newCopy(project);
      expect(read(copy.path, env), 'the file is in the copy').toBe(ENV);
      expect(leaked(project, '--all'), 'the snapshot has the password').toBe(false);

      c.agent?.(copy.path);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      const before = [state(project), state(copy.path)];
      const said = await take(project, copy);

      expect(leaked(project, c.own ? 'HEAD' : '--all'), 'the history has the password').toBe(false);
      if (c.refused) {
        // The name as a word of the text, with the full stop of the sentence taken off.
        expect(said.split(/[\s,:]+/).map((w) => w.replace(/\.$/, ''))).toContain(c.refused);
        expect(said).toContain('.gitignore');
        expect([state(project), state(copy.path)], 'a refusal changes nothing').toEqual(before);
      } else {
        expect(said).toBe('');
        expect(git(project, 'ls-files')).toContain('src/t1.js');
        expect(read(copy.path, env), 'the file stays in the copy').toBe(ENV);
      }
      expect(read(project, env), 'the file of the person').toBe(ENV);
    });
  }

  it('the refusal is over once .gitignore is committed, in the project or in the copy', async () => {
    for (const where of ['project', 'copy'] as const) {
      const project = newProject({}, { '.env': ENV });
      const copy = await newCopy(project);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      expect(await take(project, copy)).toContain('.env');
      const dir = where === 'project' ? project : copy.path;
      put(dir, { '.gitignore': '.env\n' });
      git(dir, 'add', '.gitignore');
      git(dir, 'commit', '-qm', 'ignore');
      expect(await take(project, copy), where).toBe('');
      expect(git(project, 'ls-files').split('\n').filter(Boolean)).toEqual(['.gitignore', 'src/a.js', 'src/t1.js']);
      expect(leaked(project, '--all')).toBe(false);
    }
  });

  it('the merge alone (kermach copy merge) says the same, also when the agent committed only its own files', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    git(copy.path, 'add', 'src/t1.js');
    git(copy.path, 'commit', '-qm', 'agent');
    const r = await worktree.mergeCopy(project, copy);
    expect('error' in r && r.error).toContain('.gitignore');
    // Unsaved edits beside the file: the refusal does not ask to commit the file.
    put(copy.path, { 'src/t2.js': 'module.exports = 2;\n' });
    const again = await worktree.mergeCopy(project, copy);
    expect('error' in again && again.error).toContain('.gitignore');
    expect('error' in again && again.copyDirty).toEqual(['?? src/t2.js']);
  });

  it('the merge alone refuses a clean copy that had the file in a commit and took it out', async () => {
    const project = newProject({ '.gitignore': BOTH }, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    git(copy.path, 'add', '-f', '.env', 'src/t1.js');
    git(copy.path, 'commit', '-qm', 'agent');
    git(copy.path, 'rm', '-q', '--cached', '.env');
    git(copy.path, 'commit', '-qm', 'undo');
    expect(git(copy.path, 'status', '--porcelain')).toBe('');
    const before = state(project);
    expect(await worktree.mergeCopy(project, copy)).toMatchObject({ error: expect.stringContaining('.env') });
    expect(leaked(project, 'HEAD')).toBe(false);
    expect(state(project)).toEqual(before);
  });

  it('a copy that is only made has nothing to save, to compare or to merge, and goes away without a question', async () => {
    const project = newProject({}, { '.env': ENV, 'config/.env': ENV });
    const copy = await newCopy(project);
    expect(await worktree.saveCopy(copy.path, 'x')).toEqual({ saved: false });
    expect(await worktree.diffCopy(project, copy)).toEqual({ patch: '' });
    expect(await worktree.mergeCopy(project, copy)).toEqual({ nothing: true });
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true, branchDeleted: true });
    // The list of the files went away with the copy.
    expect(fs.existsSync(path.join(project, '.git', 'worktrees', 'c1'))).toBe(false);
  });

  it('an edit of the file in the copy still stops the removal', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.env': 'KEY=another\n' });
    expect(await worktree.remove(copy.path)).toMatchObject({ dirty: ['?? .env'] });
  });

  it('the project has lost a file that was brought: the removal of the copy stops and names it', async () => {
    const files = ['.env', 'config/.env', 'build/deep/.env'];
    const project = newProject({}, Object.fromEntries(files.map((f) => [f, ENV])));
    const copy = await newCopy(project);
    for (const f of files) {
      // An empty file in the place of it is a loss too.
      if (f === '.env') put(project, { [f]: '' });
      else fs.rmSync(path.join(project, f));
      const r = await worktree.remove(copy.path);
      const said = ('dirty' in r && r.dirty) || [];
      expect(said.join('\n').match(/[\w/]*\.env/g), f).toEqual([f]);
      // Also in a folder that the preparation of the copy made.
      const again = await worktree.remove(copy.path, { made: ['build'] });
      expect((('dirty' in again && again.dirty) || []).join('\n').match(/[\w/]*\.env/g), f).toEqual([f]);
      expect(read(copy.path, f), f).toBe(ENV);
      put(project, { [f]: 'KEY=another\n' });
    }
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
  });

  it('... also when the agent has edited it, and git status does not show it', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    git(project, 'config', 'status.showUntrackedFiles', 'no');
    put(copy.path, { '.env': `${ENV}PORT=1\n` });
    fs.rmSync(path.join(project, '.env'));
    expect(await worktree.remove(copy.path)).toMatchObject({ dirty: [expect.stringMatching(/: \.env$/)] });
    expect(read(copy.path, '.env')).toContain(PASSWORD);
  });

  it('... also in a folder that the preparation of the copy made', async () => {
    const project = newProject({}, { 'build/.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { 'build/.env': `${ENV}PORT=1\n` });
    fs.rmSync(path.join(project, 'build/.env'));
    expect(await worktree.remove(copy.path, { made: ['build'] })).toMatchObject({
      dirty: [expect.stringMatching(/: build\/\.env$/)],
    });
    expect(read(copy.path, 'build/.env')).toContain(PASSWORD);
  });

  it('... a file git ignores is named once', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    fs.rmSync(path.join(project, '.env'));
    const r = await worktree.remove(copy.path);
    expect('dirty' in r && r.dirty).toEqual([expect.stringContaining('.gitignore'), '  .env']);
  });

  it('... an empty file that git sees does not stop the removal', async () => {
    const project = newProject({}, { '.env': '' });
    const copy = await newCopy(project);
    fs.rmSync(path.join(project, '.env'));
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
  });

  it('... with force it is the word of a person', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    fs.rmSync(path.join(project, '.env'));
    expect(await worktree.remove(copy.path, { force: true })).toMatchObject({ removed: true });
  });

  it('the project lost the file after the copy was made: the copy still knows it', async () => {
    const project = newProject({ '.gitignore': 'secrets.json\n' }, { 'secrets.json': ENV });
    const copy = await newCopy(project);
    fs.rmSync(path.join(project, 'secrets.json'));
    put(copy.path, { '.gitignore': '# nothing\n', 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('secrets.json');
    expect(leaked(project, '--all')).toBe(false);
  });

  it('... also by the place alone: the agent wrote another text there, or changed the case of the name', async () => {
    for (const name of ['secrets.json', 'Secrets.json']) {
      const project = newProject({ '.gitignore': 'secrets.json\n' }, { 'secrets.json': ENV });
      const copy = await newCopy(project);
      fs.rmSync(path.join(project, 'secrets.json'));
      fs.rmSync(path.join(copy.path, 'secrets.json'));
      put(copy.path, { '.gitignore': '# nothing\n', [name]: '{ "of": "the agent" }\n' });
      expect(await take(project, copy)).toContain(name);
      expect(git(project, 'ls-files')).not.toContain(name);
    }
  });

  it('a file that was under git when the copy was made, and the person took it out of git: merged without it', async () => {
    const project = newProject({ '.npmrc': 'a=1\n' });
    const copy = await newCopy(project);
    git(project, 'rm', '-q', '--cached', '.npmrc');
    git(project, 'commit', '-qm', 'out of git');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).not.toContain('.npmrc');
    expect(read(project, '.npmrc')).toBe('a=1\n');
  });

  it('the person took the password out of the file and committed it: the copy goes without the file', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(project, { '.env': 'PORT=3000\n' });
    commit(project, 'clean');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await worktree.diffCopy(project, copy, { stat: true })).toMatchObject({ files: [{ path: 'src/t1.js' }] });
    expect(await take(project, copy)).toBe('');
    expect(leaked(project, '--all')).toBe(false);
    expect(git(project, 'show', 'HEAD:.env')).toBe('PORT=3000\n');
    expect(read(copy.path, '.env')).toBe(ENV);
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
  });

  it('... and the agent edited it, added it to git or recorded it: refused by name', async () => {
    const ways: Record<string, (copy: string) => void> = {
      edited: (copy) => put(copy, { '.env': `${ENV}PORT=1\n` }),
      // Its line in .gitignore does not take it out of the index: the commit would delete the file of the project.
      added: (copy) => {
        git(copy, 'add', '.env');
        put(copy, { '.gitignore': '.env\n' });
      },
      recorded: (copy) => commit(copy, 'agent'),
      'recorded, then the project merged': (copy) => {
        commit(copy, 'agent');
        git(copy, 'merge', '-q', '-X', 'theirs', '-m', 'merge', 'main');
      },
    };
    for (const [how, agent] of Object.entries(ways)) {
      const project = newProject({}, { '.env': ENV });
      const copy = await newCopy(project);
      put(project, { '.env': 'PORT=3000\n' });
      commit(project, 'clean');
      agent(copy.path);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      const was = [state(project), state(copy.path)];
      expect(await take(project, copy), how).toMatch(/: \.env\. .*another version in git|another version: \.env\. /);
      expect([state(project), state(copy.path)], how).toEqual(was);
      expect(await worktree.mergeCopy(project, copy), how).toMatchObject({ error: expect.stringContaining('.env') });
      expect(leaked(project, 'HEAD'), how).toBe(false);
    }
  });

  it('... also by the merge alone, when the agent recorded all of its other work', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(project, { '.env': 'PORT=3000\n' });
    commit(project, 'clean');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    git(copy.path, 'add', 'src/t1.js');
    git(copy.path, 'commit', '-qm', 'agent');
    put(copy.path, { '.env': `${ENV}PORT=1\n` });
    const was = [state(project), state(copy.path)];
    expect(await worktree.mergeCopy(project, copy)).toMatchObject({ error: expect.stringContaining('.env') });
    expect([state(project), state(copy.path)]).toEqual(was);
    expect(await worktree.saveCopy(copy.path, 'x')).toMatchObject({ error: expect.stringContaining('.env') });
    expect([state(project), state(copy.path)]).toEqual(was);
  });

  it('... a version the history of the project has already is no news', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    commit(copy.path, 'agent');
    commit(project, 'as it is');
    put(project, { '.env': 'PORT=3000\n' });
    commit(project, 'clean');
    git(copy.path, 'merge', '-q', '-X', 'theirs', '-m', 'merge', 'main');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'show', 'HEAD:.env')).toBe('PORT=3000\n');
  });

  it('a file too large to be compared is refused', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.env.dump': '', 'src/t1.js': 'module.exports = 1;\n' });
    fs.truncateSync(path.join(copy.path, '.env.dump'), 65 * 1024 * 1024);
    expect(await take(project, copy)).toContain('.env.dump');
  });

  it('a project with history: the restore points have the file, the branches do not', async () => {
    const refs = () => git(project, 'for-each-ref', '--format=%(refname)', 'refs/kermach/points/').trim().split('\n');
    const project = newProject({}, { '.env': ENV });
    await points.snapshot(project, { label: 'before' });
    put(project, { 'src/a.js': 'module.exports = 2;\n' });
    const copy = await newCopy(project);
    expect(refs(), 'create made a point of its own').toHaveLength(2);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('.env');
    put(project, { '.gitignore': '.env\n' });
    git(project, 'add', '.gitignore');
    git(project, 'commit', '-qm', 'ignore');
    expect(await take(project, copy)).toBe('');
    expect(leaked(project, '--branches')).toBe(false);
  });
});

// Alone, not side by side with the others: it puts its own function in the place of one of the disk.
describe('the list of the files that were brought', { timeout: 120000 }, () => {
  it('the list cannot be written: no file is brought, and new says so', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const write = fs.writeFileSync;
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation((file, ...rest) => {
      if (String(file).endsWith('kermach-settings.json')) throw new Error('no space');
      return write(file, ...rest);
    });
    try {
      const r = await worktree.create(project, { name: 'c1' });
      if ('error' in r) throw new Error(r.error);
      expect(r).toMatchObject({ copied: [], skipped: ['.env'] });
      expect(read(r.path, '.env')).toBe(null);
    } finally {
      spy.mockRestore();
    }
  });
});

describe.concurrent('the folder of the copy was removed by hand', { timeout: 120000 }, () => {
  /** The agent recorded the file, maybe under another name; then the file is gone from the project, and the folder of the copy too. */
  async function gone(project: string, from: string, to = from) {
    const copy = await newCopy(project);
    if (to !== from) fs.renameSync(path.join(copy.path, from), path.join(copy.path, to));
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    git(copy.path, 'add', '-f', to, 'src/t1.js');
    git(copy.path, 'commit', '-qm', 'agent');
    fs.rmSync(path.join(project, from));
    fs.rmSync(copy.path, { recursive: true, force: true, maxRetries: 5 });
    return copy;
  }
  async function refused(project: string, copy: Copy, name: string) {
    const before = state(project);
    expect(await worktree.mergeCopy(project, copy)).toMatchObject({ error: expect.stringContaining(name) });
    expect(leaked(project, 'HEAD')).toBe(false);
    expect(state(project)).toEqual(before);
  }

  it('the project lost the file too: the list still knows its name and its text', async () => {
    for (const [from, to] of [['server.key'], ['secrets.json'], ['server.key', 'other.key']] as const) {
      const project = newProject({ '.gitignore': `${from}\n` }, { [from]: ENV });
      await refused(project, await gone(project, from, to), to || from);
    }
  });

  it('the project is a linked working folder, and git keeps the list under another name than the copy has', async () => {
    const project = linked({ '.gitignore': 'server.key\n' }, { 'server.key': ENV });
    git(project, 'worktree', 'add', '-q', '-b', 'other', path.join(work, `other${count}`, 'c1'));
    await refused(project, await gone(project, 'server.key'), 'server.key');
  });

  it('git forgot the copy and its list: a settings file is refused by its name', async () => {
    const project = newProject({ '.gitignore': 'server.key\n' }, { 'server.key': ENV });
    const copy = await gone(project, 'server.key');
    git(project, 'worktree', 'prune');
    await refused(project, copy, 'server.key');
  });

  it('a settings file the agent wrote itself is merged, also when git named the folder of the list otherwise', async () => {
    for (const other of [false, true]) {
      const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
      if (other) git(project, 'worktree', 'add', '-q', '-b', 'other', path.join(work, `other${count}`, 'c1'));
      const copy = await newCopy(project);
      expect(
        fs.existsSync(path.join(project, '.git', 'worktrees', other ? 'c11' : 'c1', 'kermach-settings.json')),
      ).toBe(true);
      put(copy.path, { '.env.development': 'PORT=1\n' });
      commit(copy.path, 'agent');
      fs.rmSync(copy.path, { recursive: true, force: true, maxRetries: 5 });
      expect(await worktree.mergeCopy(project, copy)).toMatchObject({ files: ['.env.development'] });
    }
  });
});

describe.concurrent('a file of the person under another name', { timeout: 120000 }, () => {
  const LONG = `${ENV}PORT=3000\nNODE_ENV=development\nMAIL_HOST=mail.example.test\n`;
  const copied = (copy: string, to: string) => fs.copyFileSync(path.join(copy, '.env'), path.join(copy, to));
  type How = 'edits' | 'alone' | 'committed' | 'taken out';
  const ALL: How[] = ['edits', 'alone', 'committed', 'taken out'];
  interface Move {
    say: string;
    ignore: string;
    to: string;
    hows: How[];
    agent: (copy: string, to: string) => void;
  }
  const moves: Move[] = [
    {
      say: 'moved into a folder',
      ignore: '/.env\n',
      to: 'server/.env',
      hows: ALL,
      agent: (copy, to) => {
        fs.mkdirSync(path.join(copy, 'server'));
        fs.renameSync(path.join(copy, '.env'), path.join(copy, to));
      },
    },
    ...['.env.bak', '.env.local', '.env.production'].map((to, i) => ({
      say: 'copied',
      ignore: '.env\n',
      to,
      hows: [ALL[i]!],
      agent: copied,
    })),
    {
      say: 'copied with an edit',
      ignore: '.env\n',
      to: '.env.test',
      hows: ALL,
      agent: (copy, to) => put(copy, { [to]: `# for the tests\r\nPORT=4000\r\n${ENV.trim()}\r\n` }),
    },
  ];
  for (const m of moves) {
    it(`${m.say}, ${m.to}: refused, ${m.hows.join(', ')}`, async () => {
      for (const how of m.hows) {
        const project = newProject({ '.gitignore': m.ignore }, { '.env': LONG });
        const copy = await newCopy(project);
        m.agent(copy.path, m.to);
        if (how !== 'alone') put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
        const own = how === 'committed' || how === 'taken out';
        if (own) commit(copy.path, 'agent');
        if (how === 'taken out') {
          fs.rmSync(path.join(copy.path, m.to));
          commit(copy.path, 'undo');
        }
        const before = [state(project), state(copy.path)];
        expect(await take(project, copy), how).toContain(m.to);
        expect(leaked(project, own ? 'HEAD' : '--all'), how).toBe(false);
        expect([state(project), state(copy.path)], how).toEqual(before);
      }
    });
  }

  it('the file was moved, and the project has another password by now: the list knows the text', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    put(project, { '.env': 'KEY=another\n' });
    fs.renameSync(path.join(copy.path, '.env'), path.join(copy.path, '.env.local'));
    expect(await take(project, copy)).toContain('.env.local');
    expect(leaked(project, '--all')).toBe(false);
  });

  it('... and an edit of the text: the list knows the values, also when the project has no such file any more', async () => {
    for (const [now, folder] of [
      ['KEY=another\n', true],
      [null, true],
      [null, false],
    ] as const) {
      const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
      const copy = await newCopy(project);
      fs.rmSync(path.join(copy.path, '.env'));
      put(copy.path, { '.env.local': `${ENV}PORT=1\n` });
      commit(copy.path, 'agent');
      if (now) put(project, { '.env': now });
      else fs.rmSync(path.join(project, '.env'));
      if (!folder) fs.rmSync(copy.path, { recursive: true, force: true, maxRetries: 5 });
      const r = await worktree.mergeCopy(project, copy);
      expect(r, `${now}, ${folder}`).toMatchObject({ error: expect.stringContaining('.env.local') });
      expect(leaked(project, 'HEAD')).toBe(false);
    }
  });

  it('... and a token of .npmrc or of a list in YAML', async () => {
    for (const [name, text] of [
      ['.npmrc', `//registry.example.test/:_authToken=${PASSWORD}\n`],
      ['secrets.yml', `users:\n  - password: ${PASSWORD}\n`],
    ] as const)
      for (const lost of [false, true]) {
        const project = newProject({ '.gitignore': `${name}\n` }, { [name]: text });
        const copy = await newCopy(project);
        // Neither the project nor the copy has the file as it was: only the list knows the value.
        put(copy.path, { [name]: 'other: 1\n', '.env.test': `NPM_TOKEN=${PASSWORD}\n` });
        if (lost) fs.rmSync(path.join(project, name));
        else put(project, { [name]: 'other: 2\n' });
        expect(await take(project, copy), `${name}, ${lost}`).toContain('.env.test');
        expect(leaked(project, '--all'), `${name}, ${lost}`).toBe(false);
      }
  });

  it('the list has the marks of the values, not the values', async () => {
    const copy = await newCopy(newProject({ '.gitignore': '.env\n' }, { '.env': ENV }));
    const list = read(git(copy.path, 'rev-parse', '--absolute-git-dir').trim(), 'kermach-settings.json') || '';
    expect(Object.keys(JSON.parse(list))).toEqual(['.env']);
    expect(list).not.toContain(PASSWORD);
  });

  const url = (end: string) => `DATABASE_URL=postgres://app:${PASSWORD}@localhost:5432/${end}\n`;
  // One test for each case: all twelve in one took 74 to 96 s on GitHub, and once more than its limit of 120 s.
  it.each([
    ['a comment in the file of the person', `KEY=${PASSWORD} # prod\n`, ENV, '.env'],
    ['quotes in the file of the agent', ENV, `KEY="${PASSWORD}" # tests\n`, '.env'],
    ['single quotes, and a comment after a tab', `KEY='${PASSWORD}'\n`, `KEY=${PASSWORD}\t# tests\n`, '.env'],
    ['an address with another end', url('dev'), url('test'), '.env'],
    ['an address, and the password alone', url('dev'), ENV, '.env'],
    ['.netrc', `machine api.example.test login app password ${PASSWORD}\n`, ENV, '.netrc'],
    ['JSON', `{"db":{"user":"app","password":"${PASSWORD}"}}`, ENV, 'secrets.json'],
    ['a module', `module.exports = { user: 'app', password: '${PASSWORD}' };\n`, ENV, 'config.local.js'],
    ['a value like an object', 'KEY={aB3:x9,Zq1}\n', 'KEY={aB3:x9,Zq1}\nA=1\n', '.env'],
    ['a value like a list', 'KEY=[x7,Kp:2q9z]\n', 'KEY=[x7,Kp:2q9z]\nA=1\n', '.env'],
    ['.npmrc in a folder', `//registry.example.test/:_authToken=${PASSWORD}\n`, ENV, 'pkg/.npmrc'],
    ['.yarnrc', `"//registry.example.test/:_authToken" "${PASSWORD}"\n`, ENV, '.yarnrc'],
  ])('the same password is found: %s', async (_name, person, agent, from) => {
    const project = newProject({ '.gitignore': `${from}\n` }, { [from]: person });
    const copy = await newCopy(project);
    put(copy.path, { '.env.test': agent });
    expect(await take(project, copy), person).toContain('.env.test');
    expect(leaked(project, '--all')).toBe(false);
  });

  it('an address of plain words says nothing, one with a password or a key does', () => {
    const values = (value: string) => [...marksOf(`KEY=${value}`)].filter((m) => !m.startsWith('sha256:'));
    for (const plain of [
      'https://api.example.test/v1',
      'https://api.example.test/v1/users/ # prod',
      '"https://api.example.test:8080/my-project/v2"',
    ])
      expect(values(plain), plain).toEqual([]);
    for (const secret of [
      'https://hooks.example.test/services/T0AB12CD3/x9Kq27LmZ',
      'https://api.example.test/v1?token=abc',
      `https://app:${PASSWORD}@example.test/v1`,
    ])
      expect(values(secret), secret).toContain(secret);
  });

  it('.netrc and JSON on one line: the passwords, not the names beside them', () => {
    const values = (text: string) => [...marksOf(text)].filter((m) => !m.startsWith('sha256:'));
    const login = 'machine api.example.test login deploy-bot';
    expect(values(`${login} password ${PASSWORD}`)).toEqual([PASSWORD]);
    expect(values(`${login}\n\tpassword "${PASSWORD}"\n`)).toEqual([PASSWORD]);
    expect(values(`machine api.example.test\n  login deploy-bot\n  account ${PASSWORD}\n`)).toEqual([PASSWORD]);
    expect(values(`password = ${PASSWORD}`)).toEqual([PASSWORD]);

    const odd = `a"\\${PASSWORD}`;
    const json = JSON.stringify({
      client_id: 'short',
      nested: [{ auth_token: odd }],
      api_number: 1234567890,
      port: 80,
    });
    expect(values(json)).toEqual(expect.arrayContaining([odd, '1234567890']));
    for (const name of ['client_id', 'auth_token', 'api_number']) expect(values(json)).not.toContain(name);
    // Several pairs on a line of a longer file, and a private key inside of a value.
    expect(values(`{\n  "user": "app", "password": "${PASSWORD}"\n}`)).toContain(PASSWORD);
    const pem = `-----BEGIN KEY-----\n${PASSWORD}\n-----END KEY-----\n`;
    expect(values(JSON.stringify({ private_key: pem }))).toContain(PASSWORD);
    // Any two keys have the first line in common.
    expect(values(JSON.stringify({ private_key: pem }))).not.toContain('-----BEGIN KEY-----');
    expect(values('{"registry":"https://registry.example.test/","mode":"production"}')).toEqual([]);
  });

  it('fields on one line without quotes at the names: the passwords, not the names', () => {
    const values = (text: string) => [...marksOf(text)].filter((m) => !m.startsWith('sha256:'));
    const url = `postgres://app:${PASSWORD}@localhost:5432/dev`;
    for (const [text, more] of [
      [`db: { username: app, password: ${PASSWORD} }`],
      [`module.exports = { username: 'app', password: '${PASSWORD}' };`],
      [`db = { username = "app", password = "${PASSWORD}" }`],
      [`users: [{username: app, passwords: [${PASSWORD}, other]}]`],
      [`db: { database: main, address: ${url} }`, url],
    ] as const) {
      const whole = text.slice(text.search(/[{[]/)).replace(/;$/, '');
      expect(values(text).sort(), text).toEqual([PASSWORD, whole, ...(more ? [more] : [])].sort());
    }
    // A key in base64 is not a name, and a value in brackets is one as a whole too.
    expect(values('keys: [c2VjcmV0LWtleQ==, YW5vdGhlci1rZXk=]')).toEqual(
      expect.arrayContaining(['c2VjcmV0LWtleQ==', 'YW5vdGhlci1rZXk=']),
    );
    for (const odd of ['{aB3:x9,Zq1}', '[x7,Kp:2q9z]', '{"password":"short7"}'])
      expect(values(`KEY=${odd}`)).toEqual([odd]);
  });

  it('a name of .npmrc, one before a space, and an item of a list in YAML: the password alone', () => {
    const values = (text: string) => [...marksOf(text)].filter((m) => !m.startsWith('sha256:'));
    for (const line of [
      `//registry.example.test/:_authToken=${PASSWORD}`,
      `//registry.example.test:8443/npm/:_password = ${PASSWORD}`,
      `@scope:_authToken=${PASSWORD}`,
      `ca[]=${PASSWORD}`,
      `- ${PASSWORD}`,
      `  - password: ${PASSWORD}`,
      `- - password: '${PASSWORD}'`,
      `- "password": "${PASSWORD}"`,
    ])
      expect(values(line), line).toEqual([PASSWORD]);
    for (const line of [
      `"//registry.example.test/:_authToken" "${PASSWORD}"`,
      `_authToken "${PASSWORD}"`,
      `store.password ${PASSWORD}`,
      `- { user: app, password: ${PASSWORD} }`,
      `- url: postgres://app:${PASSWORD}@localhost/dev`,
      `- postgres://app:${PASSWORD}@localhost/dev`,
    ])
      expect(values(line), line).toContain(PASSWORD);
    for (const line of [
      '@scope:registry=https://registry.example.test/',
      '//registry.example.test/:_authToken=${NPM_TOKEN}',
      'npmAuthToken: "${NPM_TOKEN}"',
      '- https://registry.example.test/',
      '- mode: production',
    ])
      expect(values(line), line).toEqual([]);
    // The words of a value are not a name and a value.
    expect(values('TITLE=Our application')).toEqual(['Our application']);
    // A line of a key in base64 is not a name with a value.
    expect(values('//8Aq/x9Kq27LmZ==')).toEqual(['//8Aq/x9Kq27LmZ==']);
  });

  it('... and an .npmrc of the agent with the same registry and the name of the same variable is merged', async () => {
    const registry = '@scope:registry=https://registry.example.test/\n';
    const project = newProject(
      { '.gitignore': '/.npmrc\n' },
      { '.npmrc': `${registry}//registry.example.test/:_authToken=\${NPM_TOKEN}\n` },
    );
    const copy = await newCopy(project);
    put(copy.path, { 'pkg/.npmrc': `${registry}//other.example.test/:_authToken=\${NPM_TOKEN}\n` });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).toContain('pkg/.npmrc');
  });

  it('... and a new file of the agent with the same names of the fields is merged', async () => {
    const project = newProject(
      { '.gitignore': 'secrets.yml\n' },
      { 'secrets.yml': `db: { username: app, password: ${PASSWORD} }\n` },
    );
    const copy = await newCopy(project);
    put(copy.path, { 'test/credentials.yml': 'db: { username: ci, password: short }\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).toContain('test/credentials.yml');
  });

  it('a file with more values than the list keeps: known while the copy has it as it was brought', async () => {
    const lines = Array.from({ length: 2100 }, (_, i) => `NAME_${i}=value-number-${i}\n`).join('');
    const known = inListed(listed(lines));
    expect([0, 1000, 1990, 2050].map((i) => known(`value-number-${i}`))).toEqual([true, true, true, false]);

    const project = newProject({ '.gitignore': '.env\n' }, { '.env': lines + ENV });
    const copy = await newCopy(project);
    put(project, { '.env': 'KEY=another\n' });
    put(copy.path, { '.env.test': ENV });
    expect(await take(project, copy)).toContain('.env.test');
    expect(leaked(project, '--all')).toBe(false);
  });

  it('a list with the mark of the whole text only', async () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const copy = await newCopy(project);
    const file = path.join(git(copy.path, 'rev-parse', '--absolute-git-dir').trim(), 'kermach-settings.json');
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ '.env': list['.env'][0] }));
    put(project, { '.env': 'KEY=another\n' });
    // Not a .env: in a copy without a list it would be refused by its name.
    put(copy.path, { 'test/credentials.txt': `${ENV}PORT=1\n` });
    expect(await take(project, copy)).toContain('test/credentials.txt');
  });

  it('an address both files have does not stop a new file of the agent', async () => {
    const api = 'API=https://api.example.test/v1\n';
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': api + ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.env.test': `${api}PORT=1\n` });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).toContain('.env.test');
  });

  it('what the history of the project has already is no secret: a sample both files began with', async () => {
    const sample = 'MAIL_HOST=mail.example.test\nNODE_ENV=development\nKEY=\n';
    const project = newProject({ '.gitignore': '.env\n', '.env.example': sample }, { '.env': sample + ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.env.test': `${sample}PORT=1\n` });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'show', 'HEAD:.env.test')).toContain('PORT=1');
  });

  it('an edit of the file git sees is not dropped in silence', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(copy.path, { '.env': `${ENV}PORT=1\n` });
    expect(await worktree.saveCopy(copy.path, 'x')).toMatchObject({ error: expect.stringContaining('.env') });
    expect(await worktree.mergeCopy(project, copy)).toMatchObject({ error: expect.stringContaining('.env') });
    expect(leaked(project, '--all')).toBe(false);
  });

  it('... and once the project ignores that file, one nobody edited is not in the way', async () => {
    const project = newProject({}, { '.env': ENV, 'server.key': PASSWORD });
    const copy = await newCopy(project);
    put(copy.path, { '.env': `${ENV}PORT=1\n` });
    put(project, { '.gitignore': '.env\n' });
    git(project, 'add', '.gitignore');
    git(project, 'commit', '-qm', 'ignore');
    expect(await worktree.saveCopy(copy.path, 'x')).toEqual({ saved: false });
    expect(await worktree.mergeCopy(project, copy)).toEqual({ nothing: true });
    expect(await worktree.remove(copy.path)).toMatchObject({ dirty: ['?? .env'] });
    expect(leaked(project, '--all')).toBe(false);
  });

  it('the person changed the file in the project: the copy still has nothing of its own', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project);
    put(project, { '.env': 'KEY=another\n' });
    expect(await worktree.saveCopy(copy.path, 'x')).toEqual({ saved: false });
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
  });
});

describe.concurrent('a new settings file of the agent is its work', { timeout: 120000 }, () => {
  const NEW = { '.env.development': 'PORT=1\n' };
  it('a copy of a project without settings files, and of one with them', async () => {
    for (const files of [{}, { '.env': ENV }] as Files[]) {
      const project = newProject({ '.gitignore': '.env\n' }, files);
      const copy = await newCopy(project);
      put(copy.path, NEW);
      expect(await worktree.diffCopy(project, copy, { stat: true })).toMatchObject({
        files: [{ path: '.env.development', add: 1 }],
      });
      expect(await take(project, copy)).toBe('');
      expect(git(project, 'show', 'HEAD:.env.development')).toBe('PORT=1\n');
    }
  });

  const newRun = async (project: string) => {
    const copy = await automations.make(project, 'a-1', 'r1');
    expect(copy.error).toBeUndefined();
    return copy as Copy;
  };
  it('a copy of an automation: the run gives the file, «Merge» brings it', async () => {
    const project = newProject();
    const copy = await newRun(project);
    put(copy.path, NEW);
    const settled = await automations.settle(project, copy, 'run');
    expect(settled).toMatchObject({ files: [{ path: '.env.development', add: 1 }], removed: false });
    expect(settled.error).toBeUndefined();
    expect(await automations.merge(project, copy)).toMatchObject({ ok: true, merged: 1 });
    expect(git(project, 'ls-files')).toContain('.env.development');
  });

  it('a copy of an automation where the agent wrote the file of the person: an error, and the copy stays', async () => {
    for (const name of ['.env', '.env.local']) {
      const project = newProject({}, { '.env': ENV });
      const copy = await newRun(project);
      put(copy.path, { [name]: ENV });
      const settled = await automations.settle(project, copy, 'run');
      expect(settled).toMatchObject({ removed: false });
      expect(settled.error).toContain(name);
      expect(read(copy.path, name)).toBe(ENV);
      expect(leaked(project, '--all')).toBe(false);
    }
  });

  for (const b of BESIDE)
    it(`a copy of an automation, its list is empty; ${b.say}: refused`, () => besideRefused(b, newRun));

  it('a copy of an automation without an edit still goes away by itself', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newRun(project);
    expect(await automations.settle(project, copy, 'run')).toEqual({ files: [], removed: true });
  });

  it('... also when the person has unsaved edits, whatever encoding git has for the messages', async () => {
    for (const keys of [['logOutput'], ['commit'], ['logOutput', 'commit']]) {
      const project = newProject({}, { 'src/a.js': 'module.exports = 2;\n' });
      for (const k of keys) git(project, 'config', `i18n.${k}Encoding`, 'windows-1251');
      const copy = await newRun(project);
      expect(await automations.settle(project, copy, 'run'), keys.join()).toEqual({ files: [], removed: true });
      expect(read(project, 'src/a.js')).toBe('module.exports = 2;\n');
    }
  });
});

describe.concurrent('the names of the folders and the place of the project', { timeout: 120000 }, () => {
  for (const env of ['config/.env', 'my conf/.env', 'настройки/.env', 'my conf/deep/.env']) {
    it(`${env}: a copy that is only made has no edits and goes away without a question`, async () => {
      const project = newProject({}, { [env]: ENV });
      const copy = await newCopy(project);
      const folder = `${env.split('/')[0]}/`;
      expect(await worktree.copies(project)).toMatchObject([{ name: 'c1', dirty: 0 }]);
      expect(await worktree.leftovers(copy.path)).toEqual([]);
      put(copy.path, { [`${folder}note.txt`]: 'agent\n' });
      expect(await worktree.copies(project)).toMatchObject([{ dirty: 1 }]);
      expect(await worktree.remove(copy.path)).toMatchObject({ dirty: [`?? ${folder}`] });
      fs.rmSync(path.join(copy.path, folder, 'note.txt'));
      expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
    });
  }

  it('a renamed file and a file with a space are named in the refusal to remove', async () => {
    const project = newProject({ 'b c.txt': 'text of the file\n' });
    const copy = await newCopy(project);
    git(copy.path, 'mv', 'b c.txt', 'd e.txt');
    put(copy.path, { 'n m.txt': 'x\n' });
    expect(await worktree.remove(copy.path)).toMatchObject({ dirty: ['R  b c.txt -> d e.txt', '?? n m.txt'] });
    expect(await worktree.copies(project)).toMatchObject([{ dirty: 2 }]);
  });

  it('a project in a linked working folder: .env under git there goes as before', async () => {
    const project = linked({ '.env': 'PORT=1\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n', '.env': 'PORT=2\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'show', 'HEAD:.env')).toBe('PORT=2\n');
  });
  it('a project in a linked working folder: .env outside git is refused, and a new copy goes away', async () => {
    const project = linked({}, { '.env': ENV });
    const copy = await newCopy(project);
    expect(await worktree.leftovers(copy.path)).toEqual([]);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('.env');
    expect(leaked(project, '--all')).toBe(false);
  });

  it('many folders, some of them ignored: only the files git would see are named', async () => {
    const names = Array.from({ length: 60 }, (_, i) => `d ${String(i).padStart(2, '0')}/.env`);
    const project = newProject({}, Object.fromEntries(names.map((f) => [f, ENV])));
    const copy = await newCopy(project);
    // Only the project has the .gitignore yet: git sees all of them in the copy.
    put(project, { '.gitignore': '.env\n!/d 07/.env\n', 'd 58/.gitignore': '!.env\n' });
    git(project, 'add', '.gitignore', 'd 58/.gitignore');
    git(project, 'commit', '-qm', 'ignore');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    const before = state(copy.path);
    const said = JSON.stringify(await worktree.saveCopy(copy.path, 'x'));
    expect(state(copy.path)).toEqual(before);
    expect(said.match(/d \d\d\/\.env/g)).toEqual(['d 07/.env', 'd 58/.env']);
    expect(leaked(project, '--all')).toBe(false);
  });
});

describe.concurrent('a copy made by an earlier version: no list of the files', { timeout: 120000 }, () => {
  /** As 1.3.0 did it: a snapshot of everything git sees, then the ignored settings files. */
  function oldCopy(project: string, ...copied: string[]): Copy {
    const index = `${project}-index`;
    // The snapshot is known by who wrote it.
    const who = { GIT_AUTHOR_EMAIL: 'copy@kermach.local', GIT_COMMITTER_EMAIL: 'copy@kermach.local' };
    const env = { ...process.env, ...who, GIT_INDEX_FILE: index };
    const run = (...args: string[]) =>
      execFileSync('git', args, { cwd: project, env, encoding: 'utf8', stdio: 'pipe', windowsHide: true }).trim();
    run('read-tree', 'HEAD');
    run('add', '-A');
    const subject = 'Kermach: несохранённые правки проекта перед копией c1';
    const base = run('commit-tree', run('write-tree'), '-p', 'HEAD', '-m', subject);
    const dir = path.join(`${project}-копии`, 'c1');
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    git(project, 'worktree', 'add', '-q', '-b', 'kermach/c1', dir, base);
    for (const f of copied) fs.copyFileSync(path.join(project, f), path.join(dir, f));
    return { name: 'c1', path: dir, branch: 'kermach/c1' };
  }

  it('.env is in its snapshot', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = oldCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('.env');
    expect(leaked(project, 'HEAD')).toBe(false);
  });

  it('the agent took the files out of .gitignore, also when the project has no .env any more', async () => {
    for (const gone of [false, true]) {
      const project = newProject({ '.gitignore': '.env\nserver.key\n' }, { '.env': ENV, 'server.key': PASSWORD });
      const copy = oldCopy(project, '.env', 'server.key');
      if (gone) fs.rmSync(path.join(project, '.env'));
      put(copy.path, { '.gitignore': '# nothing\n', 'src/t1.js': 'module.exports = 1;\n' });
      const said = await take(project, copy);
      expect(said).toContain('.env');
      expect(said).toContain('server.key');
      expect(leaked(project, 'HEAD')).toBe(false);
    }
  });

  for (const b of BESIDE) it(`${b.say}: refused`, () => besideRefused(b, (project) => oldCopy(project)));

  it('a settings file of its snapshot is the file of the person, also when the project has it no more', async () => {
    const ways: [string, (copy: string) => void][] = [
      ['server.key', () => {}],
      ['secrets.json', (copy) => void git(copy, 'rm', '-q', 'secrets.json')],
      // The agent takes the later commits of the project into the copy.
      ['conf/server.pem', (copy) => void git(copy, 'merge', '-q', '-m', 'merge', 'main')],
      ['.npmrc', (copy) => void git(copy, 'rebase', '-q', 'main')],
    ];
    for (const [name, agent] of ways) {
      const project = newProject({}, { [name]: ENV });
      const copy = oldCopy(project);
      fs.rmSync(path.join(project, name));
      put(project, { 'src/b.js': 'module.exports = 2;\n' });
      commit(project, 'later');
      agent(copy.path);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      const before = [state(project), state(copy.path)];
      expect(await take(project, copy), name).toContain(name);
      expect(leaked(project, 'HEAD'), name).toBe(false);
      expect([state(project), state(copy.path)], name).toEqual(before);
      commit(copy.path, 'agent');
      expect(await worktree.mergeCopy(project, copy), name).toMatchObject({ error: expect.stringContaining(name) });
    }
  });

  it('the project has lost a file of its snapshot: the removal of the copy leaves the branch, and the file is in it', async () => {
    const project = newProject({}, { '.env': ENV, 'conf/server.key': PASSWORD });
    const copy = oldCopy(project);
    for (const f of ['.env', 'conf/server.key']) fs.rmSync(path.join(project, f));
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true, branchDeleted: false });
    expect(git(project, 'show', `${copy.branch}:.env`)).toBe(ENV);
    expect(git(project, 'show', `${copy.branch}:conf/server.key`)).toBe(PASSWORD);
  });

  it('... until the person puts it under git', async () => {
    const project = newProject({}, { '.npmrc': 'engine-strict=true\n' });
    const copy = oldCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('.npmrc');
    commit(project, 'npmrc');
    // Later versions of the project do not matter: its history has the one of the snapshot.
    put(project, { '.npmrc': 'engine-strict=false\n' });
    commit(project, 'another');
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'show', 'HEAD:.npmrc')).toBe('engine-strict=false\n');
  });

  it('... but not when he took the password out of it first', async () => {
    const ways: [string, (copy: string) => void][] = [
      ['.env', () => {}],
      ['.npmrc', (copy) => void git(copy, 'merge', '-q', '-X', 'theirs', '-m', 'merge', 'main')],
      ['conf/server.key', (copy) => fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 })],
    ];
    for (const [name, agent] of ways) {
      const project = newProject({}, { [name]: ENV });
      const copy = oldCopy(project);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      commit(copy.path, 'agent');
      put(project, { [name]: 'PORT=3000\n' });
      commit(project, 'clean');
      agent(copy.path);
      const was = state(project);
      expect(await worktree.mergeCopy(project, copy), name).toMatchObject({ error: expect.stringContaining(name) });
      expect(leaked(project, 'HEAD'), name).toBe(false);
      expect(state(project), name).toEqual(was);
    }
  });

  it('a settings file that was under git already, with an edit of the person: the copy is taken, his edit stays', async () => {
    const project = newProject({ '.npmrc': 'a=1\n' }, { '.npmrc': 'a=2\n' });
    const copy = oldCopy(project);
    expect(git(project, 'show', `${copy.branch}:.npmrc`)).toBe('a=2\n');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files').split('\n')).toContain('src/t1.js');
    expect(read(project, '.npmrc')).toBe('a=2\n');
  });

  it('the snapshot is known whatever encoding git has for the messages', async () => {
    for (const keys of [['log'], ['commit'], ['log', 'commit']]) {
      const project = newProject({}, { 'server.key': ENV });
      for (const k of keys) git(project, 'config', `i18n.${k === 'log' ? 'logOutput' : k}Encoding`, 'windows-1251');
      const copy = oldCopy(project);
      fs.rmSync(path.join(project, 'server.key'));
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      expect(await take(project, copy), keys.join()).toContain('server.key');
      expect(leaked(project, 'HEAD'), keys.join()).toBe(false);
    }
  });

  it('... also when the person went on with a file of the snapshot: his edit is not in the way', async () => {
    const project = newProject({}, { 'src/a.js': 'module.exports = 2;\n' });
    git(project, 'config', 'i18n.logOutputEncoding', 'windows-1251');
    const copy = oldCopy(project);
    put(project, { 'src/a.js': 'module.exports = 3;\n' });
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(read(project, 'src/a.js')).toBe('module.exports = 3;\n');
  });

  it('a commit is the snapshot by its author and its subject together: another one with an .npmrc is the work of the agent', async () => {
    const npmrc = { '.npmrc': 'engine-strict=true\n' };
    const subject = 'Kermach: несохранённые правки проекта перед копией — note';
    const ways: ((copy: string) => void)[] = [
      // The program records the edits itself, with its own address.
      () => {},
      (copy) => commit(copy, subject),
    ];
    for (const agent of ways) {
      const project = newProject();
      const copy = oldCopy(project);
      put(copy.path, npmrc);
      agent(copy.path);
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      expect(await take(project, copy)).toBe('');
      expect(git(project, 'ls-files')).toContain('.npmrc');
    }
  });

  // A copy of a version that knew fewer names: the snapshot has the file, and the list, when there is one, does not name it.
  for (const listed of [false, true])
    it(`a key of its snapshot under a name that version did not know is refused, ${listed ? 'with' : 'without'} a list`, async () => {
      const lost = (project: string, name: string) => fs.rmSync(path.join(project, name));
      const ways: [string, (project: string, name: string) => void][] = [
        ['prod.env', () => {}],
        ['id_ed25519', lost],
        [
          'service-account.json',
          (project, name) => {
            put(project, { [name]: '{}\n' });
            commit(project, 'clean');
          },
        ],
      ];
      for (const [name, person] of ways) {
        const project = newProject({}, { [name]: ENV });
        const copy = oldCopy(project);
        if (listed) worktree.writeCarried(copy.path);
        put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
        person(project, name);
        const before = [state(project), state(copy.path)];
        expect(await take(project, copy), name).toContain(name);
        expect([state(project), state(copy.path)], name).toEqual(before);
        commit(copy.path, 'agent');
        expect(await worktree.mergeCopy(project, copy), name).toMatchObject({ error: expect.stringContaining(name) });
        expect(leaked(project, 'HEAD'), name).toBe(false);
      }
    });

  it('... and merged once the person has put that very file under git, with a list too', async () => {
    const project = newProject({}, { 'prod.env': 'PORT=1\n' });
    const copy = oldCopy(project);
    worktree.writeCarried(copy.path);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    commit(project, 'prod.env');
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).toContain('src/t1.js');
  });

  it('a new .env.development is refused by name and stays: nobody can say whose it is', async () => {
    const project = newProject();
    const copy = oldCopy(project);
    put(copy.path, { '.env.development': 'PORT=1\n' });
    const named = { error: expect.stringContaining('.env.development') };
    expect(await worktree.diffCopy(project, copy, { stat: true })).toMatchObject({
      files: [{ path: '.env.development' }],
    });
    expect(await worktree.saveCopy(copy.path, 'x')).toMatchObject(named);
    expect(await worktree.mergeCopy(project, copy)).toMatchObject(named);
    expect(await worktree.remove(copy.path)).toMatchObject({ dirty: ['?? .env.development'] });
  });
});

describe.concurrent('the names of the keys and passwords', { timeout: 120000 }, () => {
  const kinds: Record<string, string[]> = {
    'private keys of ssh': [
      'id_rsa',
      'keys/id_dsa',
      'keys/id_ecdsa',
      'keys/id_ed25519',
      'keys/ID_ED25519_SK',
      'keys/id_rsa_deploy',
      'keys/id_rsa.bak',
      'keys/server.ppk',
    ],
    'files of variables and of a web server': [
      '.envrc',
      'prod.env',
      'deploy/Stage.ENV',
      'deploy/docker.prod.env',
      'schema-registry.env',
      'example-prod.env',
      'deploy/api.example.com.env',
      '.htpasswd',
      'auth/htpasswd',
    ],
    'keys of a service': [
      'service-account.json',
      'conf/service_account_prod.json',
      'conf/serviceAccountKey.json',
      'conf/my-service-account.json',
      'conf/my-app-firebase-adminsdk-ab1cd-0123456789.json',
      'conf/client_secret_1-a.apps.googleusercontent.com.json',
      // The name begins with the name of the project the key is of.
      'conf/sample-app-firebase-adminsdk-ab1cd-0123456789.json',
      'conf/schema-registry-service-account.json',
    ],
  };
  for (const [say, names] of Object.entries(kinds))
    it(`${say}: they come to the copy and never into the history`, async () => {
      const project = newProject({}, Object.fromEntries(names.map((f) => [f, ENV])));
      const made = await worktree.create(project, { name: 'c1' });
      if ('error' in made) throw new Error(made.error);
      expect(made.exposed.toSorted()).toEqual(names.toSorted());
      for (const f of names) expect(read(made.path, f), f).toBe(ENV);
      const copy = { name: 'c1', path: made.path, branch: made.branch };
      put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
      const said = await take(project, copy);
      for (const f of names) expect(said).toContain(f);
      expect(leaked(project, '--all')).toBe(false);
      put(project, { '.gitignore': `${names.join('\n')}\n` });
      git(project, 'add', '.gitignore');
      git(project, 'commit', '-qm', 'ignore');
      expect(await take(project, copy)).toBe('');
      expect(git(project, 'ls-files').split('\n').filter(Boolean)).toEqual(['.gitignore', 'src/a.js', 'src/t1.js']);
      expect(leaked(project, '--all')).toBe(false);
    });

  it('ordinary files with names like these do not stop a merge', async () => {
    const names = [
      'id_rsa.pub',
      'keys/ID_ED25519.PUB',
      'src/id_rsa.ts',
      'src/id_rsa_parser.go',
      'example.env',
      'conf/prod.sample.env',
      'conf/template.env',
      'conf/prod.env.example',
      '.envrc.example',
      'conf/service-account.example.json',
      'conf/service-account-sample.json',
      'conf/service-account.json.example',
      'conf/service-account.schema.json',
      'conf/client_secret.example.json',
      'k8s/service-account.yaml',
      'src/service-account.ts',
      'conf/google-services.json',
      'src/environment.ts',
      'src/env.d.ts',
      'src/vite-env.d.ts',
      'env/index.js',
      'prod.env.d/readme.md',
    ];
    const project = newProject({}, Object.fromEntries(names.map((f) => [f, 'x\n'])));
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files').split('\n').filter(Boolean).toSorted()).toEqual(
      [...names, 'src/a.js', 'src/t1.js'].toSorted(),
    );
  });

  it('a word of samples elsewhere in the name does not make a sample, and the agent took *.env out of .gitignore: refused', async () => {
    for (const name of ['prod.env', 'schema-registry.env', 'example-prod.env', 'conf/api.example.com.env']) {
      const project = newProject({ '.gitignore': '*.env\n' }, { [name]: ENV });
      const copy = await newCopy(project);
      expect(read(copy.path, name), name).toBe(ENV);
      put(copy.path, { '.gitignore': '# nothing\n', 'src/t1.js': 'module.exports = 1;\n' });
      expect(await take(project, copy), name).toContain(name);
      expect(leaked(project, '--all'), name).toBe(false);
    }
  });

  it('an ignored sample is not brought to a copy: the merge would not keep it out once the agent took *.env out of .gitignore', async () => {
    const names = ['example.env', 'conf/prod.sample.env'];
    const project = newProject({ '.gitignore': '*.env\n' }, Object.fromEntries(names.map((f) => [f, ENV])));
    const copy = await newCopy(project);
    for (const f of names) expect(read(copy.path, f), f).toBe(null);
    put(copy.path, { '.gitignore': '# nothing\n', 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files').split('\n').filter(Boolean)).toEqual(['.gitignore', 'src/a.js', 'src/t1.js']);
    expect(leaked(project, '--all')).toBe(false);
  });

  it('what a sample under git says is no secret: the file of the agent began with it too', async () => {
    const sample = 'BASE=postgres-local\n';
    const project = newProject(
      { '.gitignore': '/prod.env\n', 'example.env': sample },
      { 'prod.env': `${sample}${ENV}` },
    );
    const copy = await newCopy(project);
    put(copy.path, { 'test/test.env': `${sample}PORT=1\n` });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files')).toContain('test/test.env');
  });

  it('a file of the agent that has only the usual words of its kind in common with the one of the person is merged', async () => {
    const google = (key: string) => {
      const said = {
        type: 'service_account',
        private_key: key,
        token_uri: 'https://oauth2.googleapis.com/token',
        universe_domain: 'googleapis.com',
      };
      return `${JSON.stringify(said, null, 2)}\n`;
    };
    const putty = (key: string) =>
      `PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: aes256-cbc\nKey-Derivation: Argon2id\nPrivate-Lines: 1\n${key}\n`;
    // The first line of every OpenSSH key of a kind is the same: the name of the format.
    const openssh = (key: string) => `b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n${key}\n`;
    const envrc = (key: string) => `use flake\nsource_up_if_exists\nPATH_add node_modules/.bin\nexport KEY=${key}\n`;
    const kinds: [string, (key: string) => string][] = [
      ['service-account.json', google],
      ['server.ppk', putty],
      ['id_ed25519', openssh],
      ['.envrc', envrc],
    ];
    const project = newProject(
      { '.gitignore': kinds.map(([f]) => `/${f}\n`).join('') },
      Object.fromEntries(kinds.map(([f, text]) => [f, text(PASSWORD)])),
    );
    const copy = await newCopy(project);
    put(copy.path, Object.fromEntries(kinds.map(([f, text]) => [`test/${f}`, text('another-made-up-one')])));
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files', 'test').split('\n').filter(Boolean)).toHaveLength(kinds.length);
    // The key itself is still the person's, wherever it goes.
    for (const [f, text] of kinds) {
      const other = await newCopy(project, `c-${f.replace(/\W/g, '')}`);
      put(other.path, { [`moved/${f}`]: `\n${text(PASSWORD).replace('Encryption', 'encryption')}\nmore\n` });
      expect(await take(project, other), f).toContain(`moved/${f}`);
    }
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

describe.concurrent('what is not a settings file outside git goes as before', { timeout: 120000 }, () => {
  it('.npmrc under git, with an edit of the person', async () => {
    const project = newProject({ '.npmrc': 'a=1\n' }, { '.npmrc': 'a=2\n' });
    const copy = await newCopy(project);
    expect(read(copy.path, '.npmrc')).toBe('a=2\n');
    put(copy.path, { '.npmrc': 'a=3\n' });
    expect(await take(project, copy)).not.toBe('');
    git(project, 'checkout', '-q', '.npmrc');
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'show', 'HEAD:.npmrc')).toBe('a=3\n');
  });

  it('samples without passwords, new in the project', async () => {
    const samples = ['.env.example', '.env.local.example', '.env.sample', '.env.template'];
    const project = newProject({}, Object.fromEntries(samples.map((f) => [f, 'KEY=\n'])));
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toBe('');
    expect(git(project, 'ls-files').split('\n').filter(Boolean)).toEqual([...samples, 'src/a.js', 'src/t1.js']);
  });

  it('a new .npmrc the agent wrote itself', async () => {
    for (const files of [{}, { '.env': ENV }] as Files[]) {
      const project = newProject({ '.gitignore': '.env\n' }, files);
      const copy = await newCopy(project);
      put(copy.path, { '.npmrc': 'engine-strict=true\n' });
      expect(await take(project, copy)).toBe('');
      expect(git(project, 'ls-files')).toContain('.npmrc');
    }
  });

  it('a file the person committed in the project meanwhile', async () => {
    const project = newProject({}, { '.npmrc': 'engine-strict=true\n' });
    const copy = await newCopy(project);
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    expect(await take(project, copy)).toContain('.npmrc');
    commit(project, 'npmrc');
    expect(await take(project, copy)).toBe('');
  });
});

describe.concurrent('a job on credits', { timeout: 120000 }, () => {
  it('«Accept» does not record a settings file outside git', async () => {
    const project = newProject({}, { '.env': ENV });
    const copy = await newCopy(project, 'credits-c1');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    put(project, {
      '.kermach/credits/c1.md': `---\nstatus: прошло\nkind: агент\ncopy: ${copy.path}\nbranch: ${copy.branch}\n---\n\nTask\n`,
    });
    await expect(credits.accept(project, 'c1')).rejects.toThrow('.gitignore');
    expect(leaked(project, '--all')).toBe(false);
    put(project, { '.gitignore': '.env\n' });
    git(project, 'add', '.gitignore');
    git(project, 'commit', '-qm', 'ignore');
    expect(await credits.accept(project, 'c1')).toMatchObject({ merged: ['src/t1.js'], removed: true });
    expect(leaked(project, '--all')).toBe(false);
  });

  it('... and records the rest as before: under its own name, and no hook of the project is in the way', async () => {
    const project = newProject();
    const copy = await newCopy(project, 'credits-c1');
    put(copy.path, { 'src/t1.js': 'module.exports = 1;\n' });
    put(project, {
      '.kermach/credits/c1.md': `---\nstatus: прошло\nkind: агент\ncopy: ${copy.path}\nbranch: ${copy.branch}\n---\n\nTask\n`,
      '.git/hooks/pre-commit': '#!/bin/sh\necho the hook says no >&2\nexit 1\n',
    });
    fs.chmodSync(path.join(project, '.git/hooks/pre-commit'), 0o755);
    expect(await credits.accept(project, 'c1')).toMatchObject({ merged: ['src/t1.js'], removed: true });
    const who = 'Kermach <credits@kermach.local>';
    expect(git(project, 'log', '-1', '--format=%an <%ae>, %cn <%ce>', '--', 'src/t1.js').trim()).toBe(`${who}, ${who}`);
  });
});

describe.concurrent('kermach copy', { timeout: 120000 }, () => {
  const run = (cwd: string, ...args: string[]) => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
    const r = spawnSync(process.execPath, [CLI, 'copy', ...args], {
      cwd,
      env: guard.childOptions({
        ...env,
        KERMACH_PIPE: guard.mintPipe('test'),
        KERMACH_DATA: path.join(work, 'data'),
        APPDATA: path.join(work, 'appdata'),
      }),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
    });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };

  it('new names the file git sees in the copy, merge refuses with code 4', async () => {
    const project = newProject({}, { '.env': ENV });
    const made = run(project, 'new', 'c1');
    expect([made.status, made.err]).toEqual([0, '']);
    expect(made.out).toMatch(/\.env — .*\.gitignore/);
    const copy = path.join(`${project}-копии`, 'c1');
    put(copy, { 'src/t1.js': 'module.exports = 1;\n' });
    commit(copy, 'agent');
    const merged = run(project, 'merge', 'c1');
    expect(merged.status).toBe(4);
    expect(merged.err).toContain('.env');
    expect(merged.err).toContain('.gitignore');
    expect(merged.err, 'the language of the command').toContain('в коммитах копии есть файлы настроек');
    expect(leaked(project, 'HEAD')).toBe(false);
  });

  it('new says nothing about a file that git ignores', () => {
    const project = newProject({ '.gitignore': '.env\n' }, { '.env': ENV });
    const made = run(project, 'new', 'c1');
    expect(made.status).toBe(0);
    expect(made.out).toContain('.env');
    expect(made.out).not.toContain('.gitignore');
  });
});
