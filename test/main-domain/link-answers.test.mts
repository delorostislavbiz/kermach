// The answers of link:has from its real handler (main/ipc/links.ts, the build as the app loads it), decoded with the
// contract (docs/answers-05-s2.md §2, the owners' answers to «What the type does not check»): `{ has, dir }` for a path
// that exists or not, `{ has: false, error }` for a path the link rules refuse. The baselines hold only
// `{ has: false }` and the refusal. Every form here fits the contract as it was before this test: it shows the
// answers, it is not red first. Electron and ipcMain are stood in (test/main-domain/projects-window-harness.ts); node:fs
// is the real one, as main/app.ts passes it.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { fromProjectsWindow, misfit } from './projects-window-harness.ts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const links = require('../../dist/main/ipc/links.js') as typeof import('../../main/ipc/links.ts');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-link-answers-'));
const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
const has = (target: unknown) => handlers.get('link:has')!(fromProjectsWindow(), target);

beforeAll(() => {
  fs.mkdirSync(path.join(root, 'folder'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a.txt'), 'a\n');
  adapter._use({
    ipcMain: { handle: (ch, fn) => void handlers.set(ch, fn), on: (ch, fn) => void handlers.set(ch, fn) },
    allowed: () => true,
    log: () => {},
    loadAfterMs: 0,
  });
  links.serveLinks({ fs });
});

afterAll(() => {
  try {
    removeFolder(root);
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('link:has: the answers, decoded with the contract', () => {
  it('a folder: { has: true, dir: true }', async () => {
    const a = await has(path.join(root, 'folder'));
    expect(a).toEqual({ has: true, dir: true });
    expect(misfit('link:has', a)).toBe('');
  });
  it('a file, with the tail :line:column dropped: { has: true, dir: false }', async () => {
    const a = await has(`${path.join(root, 'a.txt')}:12:3`);
    expect(a).toEqual({ has: true, dir: false });
    expect(misfit('link:has', a)).toBe('');
  });
  it('a full path that does not exist: { has: false, dir: false }', async () => {
    const a = await has(path.join(root, 'nothing.txt'));
    expect(a).toEqual({ has: false, dir: false });
    expect(misfit('link:has', a)).toBe('');
  });
  it('a name that ends with a dot: { has: false, error }', async () => {
    const a = (await has(path.join(root, 'run.cmd.'))) as { has?: unknown; error?: unknown };
    expect(a.has).toBe(false);
    expect(a.error).toBeTypeOf('string');
    expect(misfit('link:has', a)).toBe('');
  });
  it('a relative path from a window without a project: { has: false, error }', async () => {
    const a = (await has('src/a.js')) as { has?: unknown; error?: unknown };
    expect(a.has).toBe(false);
    expect(a.error).toBeTypeOf('string');
    expect(misfit('link:has', a)).toBe('');
  });
  it('not a string: { has: false }', async () => {
    const a = await has(7);
    expect(a).toEqual({ has: false });
    expect(misfit('link:has', a)).toBe('');
  });
});
