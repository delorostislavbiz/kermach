// The layers of main (plan-migration-04 §3.4, docs/main-design.md §2.6, docs/main-architecture.md §2 rule 1), in the
// form of test/unit/layers.test.mts for the daemon: it strips the comments and greps the code.
// Only the entry, main/windows/, main/ipc/ and main/adapters/ may import `electron`. It covers main's TypeScript modules,
// so far as S8 converts them: a .js of main/ is not looked at until it is converted. A converted module that is an
// Electron adapter but stays in place (docs/main-architecture.md §5: S8 converts in place, it does not move) gets its
// name in IN_PLACE with the reason; the list only shrinks: a name whose file is gone or no longer imports Electron fails.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');

/** Every TypeScript module of main/ (not .d.ts), relative to main/, with forward slashes. */
const files = (): string[] =>
  fs
    .readdirSync(MAIN, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
    .map((e) => path.relative(MAIN, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
/** The code of a file without its comments. */
const code = (f: string): string =>
  fs
    .readFileSync(path.join(MAIN, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
/** An import, a require or a type import of Electron. */
const ELECTRON = /['"]electron['"]/;

/** The layers that may import Electron (docs/main-architecture.md §2). */
const MAY = (f: string): boolean =>
  f === 'main.ts' || f.startsWith('windows/') || f.startsWith('ipc/') || f.startsWith('adapters/');

/** Electron adapters converted in place, with the reason. Only shrinks. */
const IN_PLACE: Record<string, string> = {
  'attention.ts':
    'the "agent is waiting" mark: the flashing of a window frame, the dot over its taskbar button, the Dock badge',
  'tasks-badge.ts': "the number of today's tasks over the taskbar button and on the Dock",
  'sound.ts': 'the beep (shell.beep), after the focus check of the project window',
  // Converted in one piece first; its split moves the Electron part to main/ipc/terminals.ts and takes this name off.
  'terminals.ts': 'the window lookups (webContents) and will-quit, until the split of terminals.ts',
};

describe('main: Electron only in the entry, windows, IPC and adapters', () => {
  it('there are files to look at', () => {
    expect(files()).toContain('runtime.ts');
    expect(files()).toContain('tabs.ts');
  });

  it('no other TypeScript module of main/ imports Electron', () => {
    const hits = files().filter((f) => !MAY(f) && !(f in IN_PLACE) && ELECTRON.test(code(f)));
    expect(hits).toEqual([]);
  });

  it('each name of the in-place list is a file that still imports Electron (the list only shrinks)', () => {
    const stale = Object.keys(IN_PLACE).filter((f) => !files().includes(f) || !ELECTRON.test(code(f)));
    expect(stale).toEqual([]);
  });
});
