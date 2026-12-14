// The wire and the handlers of the terminal channels (Migration 04 part B, docs/main-design.md §2.1): main/ipc/terminals.ts
// registers the channels, checks the sender and takes the project, and calls one handler of
// main/terminals/handlers.ts. The logic and the state stay out of the wire; Electron stays out of the handlers.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const MAIN = path.join(import.meta.dirname, '..', '..', 'main');
const code = (rel: string): string =>
  fs
    .readFileSync(path.join(MAIN, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
const imports = (rel: string): string[] =>
  [...code(rel).matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!).sort((a, b) => a.localeCompare(b));

describe('the terminal channels: the wire and the handlers', () => {
  it('the wire imports Electron, the adapter, the sender check, the project windows and the handlers only', () => {
    expect(imports('ipc/terminals.ts')).toEqual([
      '../project-window.ts',
      '../sender.ts',
      '../terminals/handlers.ts',
      '../terminals/state.ts',
      './adapter.ts',
      'electron',
    ]);
    // state.ts gives the wire its type only.
    expect(code('ipc/terminals.ts')).toMatch(/import type \{ Ctx \} from '\.\.\/terminals\/state\.ts'/);
  });

  it('each channel of the wire checks the sender and calls one handler; no tab store, daemon or state in it', () => {
    const wire = code('ipc/terminals.ts');
    for (const bad of [/\btabs\./, /\bstate\.(?!ts')/, /\bdaemon\(/, /\bawait\b/, /\brequest\(/, /\blog\(/])
      expect(wire, String(bad)).not.toMatch(bad);
    const channels = [...wire.matchAll(/(?:serveTerminals|ipc\.serveRaw)\('([^']+)'/g)].map((m) => m[1]);
    expect(channels).toHaveLength(20);
    for (const ch of channels) expect(wire, ch).toContain(`sender.allowed(e, '${ch}')`);
  });

  it('the handlers import no Electron and no IPC adapter at run time', () => {
    const h = code('terminals/handlers.ts');
    expect(h).not.toMatch(/from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/);
    expect(h).toMatch(/import type \* as Adapter from '\.\.\/ipc\/adapter\.ts'/);
    expect(imports('terminals/handlers.ts').filter((f) => f.includes('ipc/'))).toEqual(['../ipc/adapter.ts']);
  });
});
