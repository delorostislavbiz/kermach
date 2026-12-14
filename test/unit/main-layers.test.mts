// The layers of main (plan-migration-04 §3.4, docs/main-architecture.md §2, rule 1): application code does not import
// Electron. Only the entry, the windows and the tray, the IPC layer and the Electron adapters may; each such module of
// main/ in TypeScript is named in test/unit/main-electron.ts with its reason. The application modules converted in place
// in S8 that still take an Electron API are named there as debts, so the list only shrinks.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ELECTRON_OK, loadsElectron, runtimeCode } from './main-electron.ts';

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');
const tsFiles = (): string[] =>
  fs
    .readdirSync(MAIN, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
    .map((e) => path.relative(MAIN, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .sort();
const loads = (f: string): boolean => loadsElectron(runtimeCode(fs.readFileSync(path.join(MAIN, f), 'utf8')));

describe('main/: Electron only in the entry, the windows, the IPC layer and the adapters', () => {
  it('finds the TypeScript modules', () => {
    expect(tsFiles()).toContain('runtime.ts');
    expect(tsFiles()).toContain('ipc/adapter.ts');
  });

  it('every module that loads Electron is named, with its reason', () => {
    const unnamed = tsFiles().filter((f) => loads(f) && !(f in ELECTRON_OK));
    expect(unnamed).toEqual([]);
  });

  it('every name is a TypeScript module that loads Electron (an entry no longer needed is removed)', () => {
    const stale = Object.keys(ELECTRON_OK).filter((f) => !tsFiles().includes(f) || !loads(f));
    expect(stale).toEqual([]);
  });

  it('catches the forms it forbids', () => {
    const code = (s: string): boolean => loadsElectron(runtimeCode(s));
    expect(code("import { app } from 'electron';")).toBe(true);
    expect(code("import {\n  app,\n  BrowserWindow,\n} from 'electron';")).toBe(true);
    expect(code("const { app } = require('electron');")).toBe(true);
    expect(code("  const w = require('electron').BrowserWindow;")).toBe(true);
    expect(code("import type { BrowserWindow } from 'electron';")).toBe(false);
    expect(code("let w: typeof import('electron') | null = null;")).toBe(false);
    expect(code("// require('electron') in a comment")).toBe(false);
  });
});
