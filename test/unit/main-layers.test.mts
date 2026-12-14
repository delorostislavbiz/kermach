// The import rule of main (plan-migration-04 §3.4, docs/main-design.md §2.6, docs/main-architecture.md §2 rule 1):
// application code does not import `electron`. Only the entry, the windows, the IPC adapters and the Electron adapters
// may. The JavaScript of main/ that S8 has not converted yet is listed by name; the list only shrinks. A converted
// module that is an Electron adapter but stays in place (docs/main-architecture.md §5: S8 converts in place, it does
// not move) gets its name in IN_PLACE with the reason; that list only shrinks too.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');

/** Every code file under main/, relative to it with `/`. */
const files = (): string[] => {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const e of fs.readdirSync(path.join(MAIN, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (/\.(c?js|ts)$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(r);
    }
  };
  walk('');
  return out.sort();
};

/** The code of a file without its comments. */
const code = (rel: string): string =>
  fs
    .readFileSync(path.join(MAIN, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

/** A load of `electron` (a type-only import counts too: it names the module). */
const ELECTRON = /from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)|import\(\s*['"]electron['"]\s*\)/;

/** Where `electron` may be imported (docs/main-architecture.md §2). */
const mayImport = (rel: string): boolean =>
  /^main\.(js|ts)$/.test(rel) ||
  rel.startsWith('windows/') ||
  rel.startsWith('ipc/') ||
  rel.startsWith('adapters/electron/') ||
  // The preload of the windows (main/preload.ts, S6): it runs in the page and is Electron's contextBridge itself.
  rel === 'preload.ts';

/** The JavaScript of main/ that still imports `electron` and is not converted yet. Only shrinks. */
const NOT_CONVERTED = new Set([
  'app-scheme.js',
  'dashboard-window.js',
  'legacy-storage.js',
  'new-project.js',
  'notify.js',
  'project-window.js',
  'projects-window.js',
  'projects.js',
  'settings.js',
  'tray.js',
  'window-buttons.js',
  'window-state.js',
]);

/** Electron adapters converted in place by S8 part A, with the reason. Only shrinks. */
const IN_PLACE: Record<string, string> = {
  'attention.ts':
    'the "agent is waiting" mark: the flashing of a window frame, the dot over its taskbar button, the Dock badge',
  'tasks-badge.ts': "the number of today's tasks over the taskbar button and on the Dock",
  'sound.ts': 'the beep (shell.beep), after the focus check of the project window',
};

/** The modules converted by S8 part C (services and the plugin host): none of them imports `electron`. */
const CONVERTED_C = [
  'claude-limits.ts',
  'codex-limits.ts',
  'diag-cpu.ts',
  'exec-worker.ts',
  'hang-watch.ts',
  'plugin-bridge.ts',
  'plugin-windows.ts',
  'plugins.ts',
  'sender.ts',
  'stop-all.ts',
  'telegram.ts',
  'update.ts',
  'worktree.ts',
  'agent-limits/amp.ts',
  'agent-limits/antigravity.ts',
  'agent-limits/command-code.ts',
  'agent-limits/copilot.ts',
  'agent-limits/cursor.ts',
  'agent-limits/droid.ts',
  'agent-limits/gemini.ts',
  'agent-limits/grok.ts',
  'agent-limits/index.ts',
  'agent-limits/kimi.ts',
  'agent-limits/opencode.ts',
  'agent-limits/zcode.ts',
];

describe('main imports electron only at its edges', () => {
  it('there are files to look at', () => {
    const all = files();
    expect(all.length).toBeGreaterThan(50);
    expect(all).toContain('runtime.ts');
    expect(all).toContain('ipc/adapter.ts');
    expect(all).toContain('tabs.ts');
  });

  it('no TypeScript module outside the entry, windows/, ipc/ and adapters/electron/ imports electron', () => {
    const hits = files().filter(
      (f) => f.endsWith('.ts') && !mayImport(f) && !(f in IN_PLACE) && ELECTRON.test(code(f)),
    );
    expect(hits).toEqual([]);
  });

  it('each name of the in-place list is a file that still imports electron (the list only shrinks)', () => {
    const stale = Object.keys(IN_PLACE).filter((f) => !files().includes(f) || !ELECTRON.test(code(f)));
    expect(stale).toEqual([]);
  });

  it('a JavaScript file that imports electron is on the list of files not converted yet', () => {
    const hits = files().filter((f) => !f.endsWith('.ts') && !mayImport(f) && ELECTRON.test(code(f)));
    expect(hits.filter((f) => !NOT_CONVERTED.has(f))).toEqual([]);
  });

  it('the list names only JavaScript, and files that are there', () => {
    expect([...NOT_CONVERTED].filter((f) => f.endsWith('.ts'))).toEqual([]);
    expect([...NOT_CONVERTED].filter((f) => !files().includes(f))).toEqual([]);
  });

  it('the converted services and plugin host are TypeScript and import no electron', () => {
    for (const f of CONVERTED_C) {
      expect(fs.existsSync(path.join(MAIN, f)), f).toBe(true);
      expect(code(f), f).not.toMatch(ELECTRON);
    }
  });
});
