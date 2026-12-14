// The import rule of main (plan-migration-04 §3.4, docs/main-design.md §2.6, docs/main-architecture.md §2 rule 1):
// application code does not import `electron`. Only the entry, the windows, the IPC adapters and the Electron adapters
// may. The JavaScript of main/ that S8 has not converted yet is listed by name; the list only shrinks.
// The modules converted in place in S8 part B (the entry, the windows and the tray at the root of main/, and the
// application modules that still take an Electron API) are named with their reason in test/unit/main-electron.ts;
// that list only shrinks too.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ELECTRON_OK, loadsElectron, runtimeCode } from './main-electron.ts';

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

/** Whether the file loads Electron at run time (a type-only import loads nothing). */
const loads = (rel: string): boolean => loadsElectron(runtimeCode(fs.readFileSync(path.join(MAIN, rel), 'utf8')));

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
  'agents.js',
  'attention.js',
  'sound.js',
  'tab-look.js',
  'tasks-badge.js',
  'terminals.js',
]);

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
  });

  it('no TypeScript module outside the entry, windows/, ipc/ and adapters/electron/ imports electron, unless named', () => {
    const hits = files().filter((f) => f.endsWith('.ts') && !mayImport(f) && ELECTRON.test(code(f)));
    expect(hits.filter((f) => !(f in ELECTRON_OK))).toEqual([]);
  });

  it('every name of main-electron.ts is a TypeScript module that names electron; a types entry loads none of it', () => {
    const all = files();
    const stale = Object.keys(ELECTRON_OK).filter((f) => !all.includes(f) || !ELECTRON.test(code(f)));
    expect(stale).toEqual([]);
    const typesLoad = Object.entries(ELECTRON_OK).filter(([f, [why]]) => why === 'types' && loads(f));
    expect(typesLoad.map(([f]) => f)).toEqual([]);
    const othersOnlyTypes = Object.entries(ELECTRON_OK).filter(([f, [why]]) => why !== 'types' && !loads(f));
    expect(othersOnlyTypes.map(([f]) => f)).toEqual([]);
  });

  it('a JavaScript file that imports electron is on the list of files not converted yet', () => {
    const hits = files().filter((f) => !f.endsWith('.ts') && !mayImport(f) && ELECTRON.test(code(f)));
    expect(hits.filter((f) => !NOT_CONVERTED.has(f))).toEqual([]);
  });

  it('the list names only JavaScript', () => {
    expect([...NOT_CONVERTED].filter((f) => f.endsWith('.ts'))).toEqual([]);
  });

  it('the converted services and plugin host are TypeScript and import no electron', () => {
    for (const f of CONVERTED_C) {
      expect(fs.existsSync(path.join(MAIN, f)), f).toBe(true);
      expect(code(f), f).not.toMatch(ELECTRON);
    }
  });

  it('catches the forms of a run-time load', () => {
    const at = (s: string): boolean => loadsElectron(runtimeCode(s));
    expect(at("import { app } from 'electron';")).toBe(true);
    expect(at("import {\n  app,\n  BrowserWindow,\n} from 'electron';")).toBe(true);
    expect(at("const { app } = require('electron');")).toBe(true);
    expect(at("  const w = require('electron').BrowserWindow;")).toBe(true);
    expect(at("import type { BrowserWindow } from 'electron';")).toBe(false);
    expect(at("let w: typeof import('electron') | null = null;")).toBe(false);
    expect(at("// require('electron') in a comment")).toBe(false);
  });
});
