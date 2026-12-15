// The answer of projects:removeCopy when the copy has unsaved changes (docs/answers-05-s2.md §2): main's handler
// (main/projects-window.ts, the build as the app loads it) answers `{ error, dirty }` with `dirty` the list of the
// copy's changed files (worktree.leftovers: the lines of git status), and the contract's success schema has to decode that answer. Before m05 the
// schema said `dirty: Schema.Boolean`; no baseline held this answer, so nothing failed (docs/renderer-design.md §12.1).
// A real git repository with a real copy (git worktree) in a temporary folder; ipcMain is a stand-in that keeps the
// handlers the adapter registers.
import '../unit/test-names.ts';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Exit } from 'effect';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { byTag, decode } from '../transcripts/schemas.mts';

const require = createRequire(import.meta.url);
// A stand-in for Electron: this is node, not Electron, and no window opens. The app is never ready (whenReady waits),
// so the parts that wait for it do nothing; the rest is what register() of the Projects window reads at once.
const noop = () => {};
const electron = {
  app: {
    whenReady: () => new Promise<never>(noop),
    isReady: () => false,
    on: noop,
    once: noop,
    getLocale: () => 'ru',
    getPreferredSystemLanguages: () => ['ru'],
    getPath: () => os.tmpdir(),
  },
  ipcMain: { handle: noop, on: noop },
  webContents: { getAllWebContents: () => [] },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  nativeTheme: { shouldUseDarkColors: false, themeSource: 'system', on: noop },
  systemPreferences: { getAccentColor: () => '', on: noop },
  dialog: {},
  nativeImage: {},
  net: {},
  session: {},
  protocol: {},
  Menu: {},
  Tray: {},
  clipboard: {},
  powerMonitor: { on: noop },
  shell: {},
  screen: { getAllDisplays: () => [], on: noop },
};
require.cache[require.resolve('electron')] = { exports: electron } as unknown as NodeJS.Module;
// The build, as the app loads it: main's sources require TypeScript siblings that only the build resolves (S8).
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const paths = require('../../dist/main/paths.js') as typeof import('../../main/paths.ts');
const projectsWindow = require('../../dist/main/projects-window.js') as typeof import('../../main/projects-window.ts');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-remove-copy-'));
const data = path.join(root, 'data');
const MAIN = path.join(root, 'alpha');
// A copy is a folder in "<project>-копии" whose .git is a file (main/projects-window.ts isCopyDir).
const COPY = path.join(root, 'alpha-копии', 'alpha-1');
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    stdio: 'pipe',
    windowsHide: true,
  });

/** The handlers the adapter registered, by channel. */
const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
const logs: string[] = [];

/** An event from the Projects window: its main frame, a page of the program (main/sender.ts allowed). */
const fromProjectsWindow = () => {
  const frame = { url: pathToFileURL(path.join(paths.TARGETS.renderer, 'projects.html')).href };
  return { senderFrame: frame, sender: { id: 1, mainFrame: frame, getType: () => 'window', isDestroyed: () => false } };
};

beforeAll(async () => {
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(MAIN, { recursive: true });
  git(MAIN, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(MAIN, 'a.txt'), 'a\n');
  git(MAIN, 'add', 'a.txt');
  git(MAIN, 'commit', '-q', '-m', 'a');
  fs.mkdirSync(path.dirname(COPY), { recursive: true });
  git(MAIN, 'worktree', 'add', '-q', '-b', 'kermach/alpha-1', COPY);
  // The unsaved change of the copy: a new file.
  fs.writeFileSync(path.join(COPY, 'note.txt'), 'n\n');

  adapter._use({
    ipcMain: {
      handle: (ch, fn) => void handlers.set(ch, fn),
      on: (ch, fn) => void handlers.set(ch, fn),
    },
    allowed: () => true,
    log: (m) => logs.push(m),
    loadAfterMs: 0,
  });
  const list = {
    version: 2,
    groups: [],
    projects: [
      { id: 'alpha', name: 'alpha', path: MAIN, color: '#888888', icon: '', group: null },
      { id: 'alpha-1', name: 'alpha-1', path: COPY, color: '#888888', icon: '', group: null },
    ],
  };
  // openFolder registers the window's handlers once per process (register), without a window; the folder is not one.
  await projectsWindow.openFolder(
    {
      dataDir: data,
      log: (m) => logs.push(m),
      daemon: new Promise(() => {}),
      data: list as unknown as NonNullable<Parameters<typeof projectsWindow.openFolder>[0]['data']>,
    },
    path.join(root, 'no-such-folder'),
  );
});

afterAll(() => {
  try {
    git(MAIN, 'worktree', 'remove', '--force', COPY);
  } catch {
    // the folder goes below anyway
  }
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('projects:removeCopy: the answer of a copy with unsaved changes', () => {
  it('is { error, dirty } with dirty the list of the changed files, and the contract decodes it', async () => {
    const fn = handlers.get('projects:removeCopy');
    expect(fn, 'the handler is registered through the adapter').toBeTypeOf('function');
    const answer = (await fn!(fromProjectsWindow(), 'alpha-1', false)) as { error?: unknown; dirty?: unknown };
    expect(answer.error).toBeTypeOf('string');
    // The lines of git status as they are (worktree.leftovers), here one new file.
    expect(answer.dirty).toEqual(['?? note.txt']);
    // The copy is still there: a refusal with a list does not touch it.
    expect(fs.existsSync(path.join(COPY, 'note.txt'))).toBe(true);
    const op = byTag.get('projects:removeCopy');
    expect(op).toBeDefined();
    // register() and the handler write nothing to the journal on this path.
    expect(logs).toEqual([]);
    const exit = decode(op!.success, answer);
    expect(Exit.isSuccess(exit), Exit.isFailure(exit) ? String(exit.cause).slice(0, 400) : '').toBe(true);
  });
});
