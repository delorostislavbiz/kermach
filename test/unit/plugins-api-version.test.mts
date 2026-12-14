// apiVersion in plugin.json (docs/main-design.md §8.5, D-026): missing or the number 1 loads the plugin as v1; any other
// value skips it with the line «плагин <id> пропущен: apiVersion <value> не поддерживается (нужна 1) (<plugin.json>)»,
// and the plugin is absent from list(). Every bundled plugin.json says 1; the browser is a core part without one.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
// The build: main's sources require TypeScript siblings (main/sender.ts) that only the build resolves (Migration 04 S8).
const plugins = require('../../dist/main/plugins.js') as {
  full: (dirs: string[], log: (m: string) => void) => Array<{ id: string }>;
  list: (dirs: string[], log: (m: string) => void) => Array<Record<string, unknown>>;
};

/** A program folder (empty) and a user folder with one plugin whose plugin.json has the given apiVersion text. */
function folders(version: string | null) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-apiversion-'));
  const core = path.join(base, 'core');
  const own = path.join(base, 'own');
  fs.mkdirSync(core);
  fs.mkdirSync(path.join(own, 'p1'), { recursive: true });
  const field = version === null ? '' : `, "apiVersion": ${version}`;
  fs.writeFileSync(path.join(own, 'p1', 'plugin.json'), `{ "name": "P1"${field} }`);
  fs.writeFileSync(path.join(own, 'p1', 'window.js'), '');
  return {
    dirs: [core, own],
    conf: path.join(own, 'p1', 'plugin.json'),
    done: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

describe('plugin.json apiVersion (docs/main-design.md §8.5)', () => {
  it.each([
    ['missing', null],
    ['the number 1', '1'],
  ])('%s: the plugin loads, with no journal line', (_name, version) => {
    const f = folders(version);
    try {
      const log: string[] = [];
      expect(plugins.full(f.dirs, (m) => log.push(m)).map((p) => p.id)).toEqual(['p1']);
      expect(log).toEqual([]);
      // The window's list does not carry the field: the window and the Worker protocol do not change (§8.5).
      const [one] = plugins.list(f.dirs, () => {});
      expect(one && 'apiVersion' in one).toBe(false);
    } finally {
      f.done();
    }
  });

  it.each([
    ['2', '2'],
    ['the string "1"', '"1"'],
    ['null', 'null'],
    ['1.5', '1.5'],
    ['0', '0'],
    ['an object', '{ "v": 1 }'],
  ])('%s: the plugin is skipped with its journal line and is not listed', (_name, version) => {
    const f = folders(version);
    try {
      const log: string[] = [];
      expect(plugins.full(f.dirs, (m) => log.push(m))).toEqual([]);
      expect(plugins.list(f.dirs, () => {})).toEqual([]);
      const shown = JSON.stringify(JSON.parse(`{ "v": ${version} }`).v);
      expect(log).toEqual([`плагин p1 пропущен: apiVersion ${shown} не поддерживается (нужна 1) (${f.conf})`]);
    } finally {
      f.done();
    }
  });

  it('every bundled plugin.json says "apiVersion": 1; the browser has no plugin.json', () => {
    const dir = path.join(ROOT, 'plugins');
    const withJson = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'plugin.json')))
      .map((d) => d.name);
    expect(withJson).toHaveLength(14);
    for (const id of withJson) {
      const j = JSON.parse(fs.readFileSync(path.join(dir, id, 'plugin.json'), 'utf8'));
      expect([id, j.apiVersion]).toEqual([id, 1]);
    }
    // The browser is a core part with a folder and no plugin.json; the dashboard has no folder here (main/dashboard-window.js).
    expect(fs.existsSync(path.join(dir, 'browser', 'plugin.json'))).toBe(false);
  });
});
