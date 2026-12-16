// The adapter-only rule of the new pages (docs/renderer-design.md §1.7), the way main-layers.test.mts holds main's
// layers: outside renderer/next/src/adapter/ nothing reads window.kermach, window.terminalus, globalThis.kermach,
// ipcRenderer or a bare `kermach.` of the global; localStorage appears only in adapter/prefs-import.ts and
// shared/moved.ts; sendSync appears nowhere in renderer/next/ (plan §7).
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..', '..', 'renderer', 'next');
const SRC = path.join(ROOT, 'src');
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : files(p);
    return /\.(ts|mts|cts|tsx|js|html)$/.test(d.name) ? [p] : [];
  });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join('/');
/** The code of a file without its comments, so a comment that names the bridge does not count. */
const code = (p: string) =>
  fs
    .readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

// The start of a text ('kermach.moved', a name of localStorage) is not the bridge; `${kermach.x}` in a template is.
const GLOBAL =
  /\bwindow\.kermach\b|\bwindow\.terminalus\b|\bglobalThis\.kermach\b|\bipcRenderer\b|(?<![.\w'"`])kermach\./;
const STORAGE_OK = new Set(['adapter/prefs-import.ts', 'shared/moved.ts']);

describe('renderer/next: only the adapter reads the bridge (§1.7)', () => {
  it('no file outside src/adapter/ reads the bridge', () => {
    const bad = files(SRC)
      .filter((p) => !rel(p).startsWith('adapter/'))
      .filter((p) => GLOBAL.test(code(p)))
      .map(rel);
    expect(bad).toEqual([]);
  });

  it('localStorage only in adapter/prefs-import.ts and shared/moved.ts', () => {
    const bad = files(SRC)
      .filter((p) => !STORAGE_OK.has(rel(p)))
      .filter((p) => /\blocalStorage\b/.test(code(p)))
      .map(rel);
    expect(bad).toEqual([]);
  });

  it('no sendSync anywhere in renderer/next/', () => {
    const bad = files(ROOT)
      .filter((p) => /\bsendSync\b/.test(code(p)))
      .map((p) => path.relative(ROOT, p));
    expect(bad).toEqual([]);
  });

  it('the rule finds what it looks for (a probe line in each form)', () => {
    for (const line of [
      'window.kermach.term.list()',
      'const k = globalThis.kermach;',
      'kermach.settings.get()',
      '`${kermach.version}`',
      '(kermach.log)',
    ])
      expect(GLOBAL.test(line), line).toBe(true);
    for (const line of ['bridge.kermach', "'kermach/Bridge'", 'this.kermach.x', "s.getItem('kermach.moved')"])
      expect(GLOBAL.test(line), line).toBe(false);
  });
});
