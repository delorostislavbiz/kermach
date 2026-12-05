// The layers of the next daemon (plan 03 S7.8, docs/answers-03-s7.md §1): the file system and the xterm terminal are
// touched in `infra/` only. The rules (`core/`), the tab and the hooks (`domain/`) and the daemon program get them as
// services. `main.ts` is the wiring: it loads the modules and gives them to infra.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NEXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'daemon', 'next');
const files = (dir: string): string[] =>
  fs
    .readdirSync(path.join(NEXT, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => path.join(dir, e.name).replace(/\\/g, '/'));
/** The code of a file without its comments. */
const code = (file: string): string =>
  fs
    .readFileSync(path.join(NEXT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const OUTSIDE = [...files('core'), ...files('domain'), ...files('.').filter((f) => f !== 'main.ts')];
const hits = (re: RegExp): string[] => OUTSIDE.filter((f) => re.test(code(f)));

describe('outside infra/', () => {
  it('there are files to look at', () => {
    expect(OUTSIDE.length).toBeGreaterThan(25);
    expect(OUTSIDE).toContain('domain/Tab.ts');
    expect(OUTSIDE).toContain('core/update.ts');
    expect(OUTSIDE).toContain('core/hook-talk.ts');
    expect(OUTSIDE).toContain('domain/TabShell.ts');
  });

  it('nothing imports the file system', () => {
    expect(hits(/from 'node:fs'|from 'fs'|require\('(node:)?fs'\)|from 'node:fs\/promises'/)).toEqual([]);
  });

  // Plan 03 §7, line 1 of the definition of done.
  it('no timer of the platform: time is the clock of the daemon and the timers of a tab', () => {
    expect(hits(/\bsetTimeout\b|\bsetInterval\b|\bsetImmediate\b/)).toEqual([]);
  });

  it('no promise made by hand', () => {
    expect(hits(/new Promise\b|Promise\.withResolvers/)).toEqual([]);
  });

  it('no empty catch (a comment inside does not fill it)', () => {
    expect(hits(/catch\s*(\([^)]*\))?\s*\{\s*\}/)).toEqual([]);
  });

  it('nothing touches an xterm terminal: no module of it, no `term`, no buffer, no internals', () => {
    expect(hits(/@xterm\/|\.term\b|\.buffer\.active|\._core\b|translateToString|getNullCell/)).toEqual([]);
  });
});
