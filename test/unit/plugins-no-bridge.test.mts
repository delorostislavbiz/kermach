// The static test of docs/main-design.md §8.4 (after the last pull request of S5): the code of the plugins reaches the
// window only through its host (host.caps, host.call, host.on, kermachPluginCore), never through the bridge.
// Narrowed to code: comments are cut first (the files explain what they replaced), and `.terminalus` is the old bridge
// name `window.terminalus` only, not the old project folder `.terminalus` the automations store still moves
// (plugins/automations/store.js OLD_HOME). The vendored marked.umd.js is not the program's code.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';

const PLUGINS = path.join(import.meta.dirname, '..', '..', 'plugins');
const VENDORED = new Set(['marked.umd.js']);

/** Every .js and .cjs file under plugins/. */
const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'node_modules' ? [] : files(p);
    return /\.c?js$/.test(d.name) && !VENDORED.has(d.name) ? [p] : [];
  });

/** The text without block comments, whole-line comments and trailing ` // …` comments. */
const code = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => (/^\s*\/\//.test(l) ? '' : l.replace(/\s\/\/\s.*$/, '')))
    .join('\n');

/** The forbidden forms: the bridge object itself, under both names, and the host's removed bridge field. */
const FORBIDDEN = [
  /\b(?:w|window)\.kermach(?![A-Za-z0-9_$])/,
  /\b(?:w|window)\.terminalus(?![A-Za-z0-9_$])/,
  /\bhost\.bridge\b/,
];

describe('plugins: no bridge (docs/main-design.md §8.4)', () => {
  it('no plugin file uses window.kermach, window.terminalus or host.bridge in its code', () => {
    const found: string[] = [];
    for (const f of files(PLUGINS)) {
      const lines = code(fs.readFileSync(f, 'utf8')).split('\n');
      lines.forEach((l, i) => {
        for (const re of FORBIDDEN)
          if (re.test(l)) found.push(`${path.relative(PLUGINS, f)}:${i + 1}: ${l.trim().slice(0, 120)}`);
      });
    }
    expect(found).toEqual([]);
  });

  it('the test sees the forms it forbids', () => {
    const hits = (s: string) => FORBIDDEN.some((re) => re.test(code(s)));
    expect(hits('const t = w.kermach;')).toBe(true);
    expect(hits('window.terminalus.openLink(x)')).toBe(true);
    expect(hits('host.bridge.settings.get()')).toBe(true);
    expect(hits('w.kermachPlugin((host) => {})')).toBe(false);
    expect(hits("const OLD_HOME = '.terminalus';")).toBe(false);
    expect(hits('// before: host.bridge.browser')).toBe(false);
  });
});
