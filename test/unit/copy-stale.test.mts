// `kermach roadmap close` in a copy of the project (copyStale in bin/src/kermach.ts): a file that git wrote there with the snapshot of the
// person's edits has the time of the copy, and is no proof of the work, whatever encoding git has for the messages.
// The repositories are temporary and real. The build is made before the tests (`pnpm run build`). divergence: D-091
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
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
function close(copy: string) {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  const args = ['close', 't1', '--done', 'Done.', '--proof', 'spikes/old.txt', '--tested', 'настоящая'];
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
