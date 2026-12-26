// The answer of projects:copy (main/projects-window.ts, the build as the app loads it) about the settings files git sees
// in the new copy: `kermach copy new` names them, and the window has to be able to. A real git repository in a temporary
// folder, the password is made up; the stand is test/main-domain/projects-window-harness.ts.
import '../unit/test-names.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { fromProjectsWindow, misfit, serveProjectsWindow } from './projects-window-harness.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-copy-answer-'));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    stdio: 'pipe',
    windowsHide: true,
  });
const project = (id: string, ignore: string) => {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, '.gitignore'), ignore);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'a');
  fs.writeFileSync(path.join(dir, '.env'), 'KEY=made-up-password-7f3a\n');
  return { id, name: id, path: dir, color: '#888888', icon: '', group: null };
};

let stand: Awaited<ReturnType<typeof serveProjectsWindow>>;
beforeAll(async () => {
  const projects = [project('open', 'node_modules/\n'), project('hidden', '.env\n')];
  stand = await serveProjectsWindow({ dataDir: path.join(root, 'data'), projects });
});
afterAll(() => {
  try {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('projects:copy: the settings files git sees in the copy', () => {
  it('are named when no .gitignore names them, and the contract decodes the answer', async () => {
    const answer = await stand.call('projects:copy', fromProjectsWindow(), 'open');
    expect(answer).toMatchObject({ ok: true, copied: 1, seen: '.env' });
    expect(misfit('projects:copy', answer)).toBe('');
  }, 30000);
  it('are not spoken of when git ignores them: the answer is as before', async () => {
    const answer = await stand.call('projects:copy', fromProjectsWindow(), 'hidden');
    expect(Object.keys(answer as object).sort()).toEqual(['copied', 'ok', 'project']);
    expect(misfit('projects:copy', answer)).toBe('');
  }, 30000);
});
