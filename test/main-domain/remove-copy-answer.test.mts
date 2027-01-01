// The answer of projects:removeCopy when the copy has unsaved changes (docs/answers-05-s2.md §2): main's handler
// (main/projects-window.ts, the build as the app loads it) answers `{ error, dirty }` with `dirty` the list of the
// copy's changed files (worktree.leftovers: the lines of git status), and the contract's success schema has to decode
// that answer. Before m05 the schema said `dirty: Schema.Boolean`; no baseline held this answer, so nothing failed
// (docs/renderer-design.md §12.1). A real git repository with a real copy (git worktree) in a temporary folder; the
// stand is test/main-domain/projects-window-harness.ts.
import '../unit/test-names.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { fromProjectsWindow, misfit, serveProjectsWindow } from './projects-window-harness.ts';
import { removeFolder } from '../remove-folder.ts';

const { trustFolders } = createRequire(import.meta.url)('../trusted.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-remove-copy-'));
const MAIN = path.join(root, 'alpha');
// A copy is a folder in "<project>-копии" whose .git is a file (main/projects-window.ts isCopyDir).
const COPY = path.join(root, 'alpha-копии', 'alpha-1');
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    stdio: 'pipe',
    windowsHide: true,
  });

let stand: Awaited<ReturnType<typeof serveProjectsWindow>>;

beforeAll(async () => {
  fs.mkdirSync(MAIN, { recursive: true });
  git(MAIN, 'init', '-q', '-b', 'main');
  trustFolders(process.env.KERMACH_DATA, MAIN);
  fs.writeFileSync(path.join(MAIN, 'a.txt'), 'a\n');
  git(MAIN, 'add', 'a.txt');
  git(MAIN, 'commit', '-q', '-m', 'a');
  fs.mkdirSync(path.dirname(COPY), { recursive: true });
  git(MAIN, 'worktree', 'add', '-q', '-b', 'kermach/alpha-1', COPY);
  // The unsaved change of the copy: a new file.
  fs.writeFileSync(path.join(COPY, 'note.txt'), 'n\n');
  stand = await serveProjectsWindow({
    dataDir: path.join(root, 'data'),
    projects: [
      { id: 'alpha', name: 'alpha', path: MAIN, color: '#888888', icon: '', group: null },
      { id: 'alpha-1', name: 'alpha-1', path: COPY, color: '#888888', icon: '', group: null },
    ],
  });
});

afterAll(() => {
  fs.rmSync(String(process.env.KERMACH_DATA), { recursive: true, force: true });
  try {
    git(MAIN, 'worktree', 'remove', '--force', COPY);
  } catch {
    // the folder goes below anyway
  }
  try {
    removeFolder(root);
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('projects:removeCopy: the answer of a copy with unsaved changes', () => {
  it('is { error, dirty } with dirty the list of the changed files, and the contract decodes it', async () => {
    const answer = (await stand.call('projects:removeCopy', fromProjectsWindow(), 'alpha-1', false)) as {
      error?: unknown;
      dirty?: unknown;
    };
    expect(answer.error).toBeTypeOf('string');
    // The lines of git status as they are (worktree.leftovers), here one new file.
    expect(answer.dirty).toEqual(['?? note.txt']);
    // The copy is still there: a refusal with a list does not touch it.
    expect(fs.existsSync(path.join(COPY, 'note.txt'))).toBe(true);
    // register() and the handler write nothing to the journal on this path.
    expect(stand.logs).toEqual([]);
    expect(misfit('projects:removeCopy', answer)).toBe('');
  });
});
