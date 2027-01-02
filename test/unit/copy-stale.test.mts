// `kermach roadmap close` in a copy of the project (copyStale in bin/src/kermach.ts): a file that git wrote there with the snapshot of the
// person's edits has the time of the copy, and is no proof of the work, whatever encoding git has for the messages.
// The repositories are temporary and real. The build is made before the tests (`pnpm run build`). divergence: D-091
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const trust = require('../../dist/main/folder-trust.js') as typeof import('../../main/folder-trust.ts');
const board = require('../../plugins/roadmap/board.js');
const CLI = path.join(import.meta.dirname, '..', '..', 'dist', 'bin', 'kermach.cjs');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-copy-stale-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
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

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe', windowsHide: true });
const put = (dir: string, name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};

/** The tab of the card in the copy closes it with this file as the proof. */
function close(copy: string, proof = 'spikes/old.txt') {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['close', 't1', '--done', 'Done.', '--proof', proof, '--tested', 'настоящая'];
  const r = spawnSync(process.execPath, [CLI, 'roadmap', ...args], {
    cwd: copy,
    env: guard.childOptions({
      ...env,
      KERMACH_CARD: 't1',
      KERMACH_PIPE: guard.mintPipe('test'),
      KERMACH_DATA: path.join(work, 'data'),
      APPDATA: path.join(work, 'appdata'),
    }),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

it.each([
  { say: 'the usual one', keys: [] },
  { say: 'i18n.logOutputEncoding', keys: ['logOutput'] },
  { say: 'i18n.commitEncoding', keys: ['commit'] },
  { say: 'both', keys: ['logOutput', 'commit'] },
])('a file of the person from the snapshot of his edits is no proof: $say', { timeout: 60000 }, async ({ keys }) => {
  const project = path.join(work, `p-${keys.join('-')}`);
  put(project, 'spikes/old.txt', 'old\n');
  put(project, '.kermach/roadmap/passport.md', '# Паспорт проекта\n\n## Зачем\n\nПроба.\n');
  git(project, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, project);
  board.create(project, 'card', { title: 'Первая', what: 'Сделать.', files: '`src/a.js`' });
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'one');
  for (const k of keys) git(project, 'config', `i18n.${k}Encoding`, 'windows-1251');
  put(project, 'spikes/old.txt', 'an edit of the person\n');
  // Made before the work on the card: the one in the copy gets the time of the copy from git.
  const before = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(project, 'spikes/old.txt'), before, before);
  const copy = await worktree.create(project, { name: 't1' });
  if ('error' in copy) throw new Error(String(copy.error));
  expect(copy.changed).toBeGreaterThan(0);
  put(copy.path, '.kermach/proofs/t1/checklist.md', '- сделано — spikes/old.txt\n');
  const r = close(copy.path);
  expect([r.code, r.out]).toEqual([4, '']);
  expect(board.oneCard(copy.path, 't1').status).not.toBe('готово');
  // What the agent has written there since is its work.
  put(copy.path, 'spikes/old.txt', 'a run of the agent\n');
  expect(close(copy.path).err).toBe('');
});

/** A copy of a repository with the board in this folder of it; the answer is that folder in the copy. */
async function boardIn(name: string, inner: string, proof: string) {
  const repo = path.join(work, name);
  const project = path.join(repo, inner);
  put(project, 'spikes/old.txt', 'old\n');
  put(project, '.kermach/roadmap/passport.md', '# Паспорт проекта\n\n## Зачем\n\nПроба.\n');
  git(repo, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, repo);
  board.create(project, 'card', { title: 'Первая', what: 'Сделать.', files: '`src/a.js`' });
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'one');
  const before = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(project, 'spikes/old.txt'), before, before);
  const copy = await worktree.create(repo, { name: 't1' });
  if ('error' in copy) throw new Error(String(copy.error));
  const at = path.join(copy.path, inner);
  put(at, '.kermach/proofs/t1/checklist.md', `- сделано — ${proof}\n`);
  return at;
}

describe('a file git wrote into the copy is an old one, however it is named', () => {
  const refused = (at: string, proof: string) => {
    const r = close(at, proof);
    expect([r.code, r.out], r.err).toEqual([4, '']);
    expect(r.err).toContain('старше');
    expect(board.oneCard(at, 't1').status).not.toBe('готово');
  };
  const taken = (at: string, proof: string) => {
    expect(close(at, proof)).toMatchObject({ code: 0, err: '' });
    expect(board.oneCard(at, 't1').status).toBe('готово');
  };

  it.runIf(process.platform === 'win32')('in another case', { timeout: 60000 }, async () => {
    const at = await boardIn('n-case', '', 'Spikes/OLD.txt');
    refused(at, 'Spikes/OLD.txt');
    put(at, 'spikes/old.txt', 'a run of the agent\n');
    taken(at, 'Spikes/OLD.txt');
  });

  it('through a link in the copy', { timeout: 60000 }, async () => {
    const at = await boardIn('n-link', '', 'lnk/old.txt');
    const link = path.join(at, 'lnk');
    fs.symlinkSync(path.join(at, 'spikes'), link, 'junction');
    try {
      refused(at, 'lnk/old.txt');
      put(at, 'spikes/old.txt', 'a run of the agent\n');
      taken(at, 'lnk/old.txt');
    } finally {
      fs.unlinkSync(link);
    }
  });

  it('when the board lies in a folder of the repository', { timeout: 60000 }, async () => {
    const at = await boardIn('n-inner', 'web', 'spikes/old.txt');
    refused(at, 'spikes/old.txt');
    put(at, 'spikes/old.txt', 'a run of the agent\n');
    taken(at, 'spikes/old.txt');
  });

  it('a new file in such a folder is the work', { timeout: 60000 }, async () => {
    const at = await boardIn('n-new', 'web', 'spikes/new.txt');
    put(at, 'spikes/new.txt', 'a run of the agent\n');
    taken(at, 'spikes/new.txt');
  });
});

it(
  'in a project the person has not trusted a file of the snapshot does not pass for a fresh proof',
  { timeout: 60000 },
  async () => {
    const project = path.join(work, 'p-untrusted');
    put(project, 'spikes/old.txt', 'old\n');
    put(project, '.kermach/roadmap/passport.md', '# Паспорт проекта\n\n## Зачем\n\nПроба.\n');
    git(project, 'init', '-q');
    trustFolders(process.env.KERMACH_DATA, project);
    board.create(project, 'card', { title: 'Первая', what: 'Сделать.', files: '`src/a.js`' });
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'one');
    const copy = await worktree.create(project, { name: 't1' });
    if ('error' in copy) throw new Error(String(copy.error));
    put(copy.path, '.kermach/proofs/t1/checklist.md', '- сделано — spikes/old.txt\n');
    trust.sayTrust(String(process.env.KERMACH_DATA), trust.lookAt(project), 'no');
    const r = close(copy.path);
    expect([r.code, r.out]).toEqual([5, '']);
    expect(r.err).toContain('roadmap close:');
    expect(board.oneCard(copy.path, 't1').status).not.toBe('готово');
  },
);

it('when git cannot tell which files of the copy are old, the card is not closed', { timeout: 60000 }, async () => {
  const project = path.join(work, 'p-broken');
  put(project, 'spikes/old.txt', 'old\n');
  put(project, '.kermach/roadmap/passport.md', '# Паспорт проекта\n\n## Зачем\n\nПроба.\n');
  git(project, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, project);
  board.create(project, 'card', { title: 'Первая', what: 'Сделать.', files: '`src/a.js`' });
  git(project, 'add', '-A');
  git(project, 'commit', '-qm', 'one');
  // The one in the project is older than the card, the one in the copy gets the time of the copy from git.
  const before = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(project, 'spikes/old.txt'), before, before);
  const copy = await worktree.create(project, { name: 't1' });
  if ('error' in copy) throw new Error(String(copy.error));
  put(copy.path, '.kermach/proofs/t1/checklist.md', '- сделано — spikes/old.txt\n');
  const index = path.join(project, '.git', 'worktrees', 't1', 'index');
  const whole = fs.readFileSync(index);
  fs.writeFileSync(index, 'not an index');
  const r = close(copy.path);
  expect([r.code, r.out]).toEqual([4, '']);
  expect(r.err).toMatch(/карта не закрыта: git [^\n]*index/);
  expect(board.oneCard(copy.path, 't1').status).not.toBe('готово');
  // Git works again: the file is told to be an old one.
  fs.writeFileSync(index, whole);
  expect(close(copy.path)).toEqual({ code: 4, out: '', err: expect.stringContaining('старше') });
});
