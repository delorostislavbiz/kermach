// Every literal i18n key of the code exists in the English and the Ukrainian dictionary (docs/answers-04-s3.md §3), so
// that "English by default" cannot show a Russian line by accident. The keys are found by
// test/unit/i18n-keys.collect.mts; keys built at run time (template strings, variables) are out of scope.
// The keys missing today are listed in test/unit/i18n-missing.json: a ratchet, red on a new missing key and on a listed
// key that is no longer missing (then it is taken off the list).
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, missing, nextProblems } from './i18n-keys.collect.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const LANGS = ['en', 'uk'] as const;
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const allow: Record<(typeof LANGS)[number], string[]> = read(path.join(HERE, 'i18n-missing.json'));
const found = collect(ROOT);

describe('i18n keys of the code', () => {
  it('finds the keys of every kind of call', () => {
    expect(new Set(found.uses.map((u) => u.key)).size).toBeGreaterThan(2000);
    const files = new Set(found.uses.map((u) => u.file));
    // A translation object, a prefixed wrapper, a sayer of the automations, the html markup.
    for (const f of [
      'main/agents.ts',
      'plugins/automations/page.js',
      'plugins/automations/run.js',
      'plugins/dashboard/window.html',
    ])
      expect(files).toContain(f);
  });
  it('sees the keys of renderer/next/ and not the build of it in renderer/dist/', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-i18n-keys-'));
    try {
      const put = (f: string, text: string) => {
        fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
        fs.writeFileSync(path.join(root, f), text);
      };
      for (const d of ['main', 'plugins', 'bin']) fs.mkdirSync(path.join(root, d));
      // The three names of shared/i18n.ts with a literal key; a channel, a path, a file name, a localStorage key and an
      // example in a comment are not uses, whatever text stands beside them.
      put(
        'renderer/next/src/a.ts',
        [
          "// t('next.comment', 'An example')",
          "const a = t('next.call', 'Projects');",
          "const b = tr.n('next.forms', n, ['{n} tab', '{n} tabs', '{n} tabs']);",
          "const rows = { open: msg('next.row', 'Open') };",
          "const c = [...t('next.spread', `Group`)];",
          "const e = t(\n  'next.line',\n  'On its own line',\n);",
          "localStorage.setItem('kermach.moved', '1');",
          "const d = [call(bridge, 'settings:first', 'a'), link('theme.css', 'rel'), at('next.channel', 'x')];",
        ].join('\n'),
      );
      put('renderer/next/src/shared/testids.ts', "export const TESTID = { a: 'projects.root', b: 'project.root' };");
      put('renderer/old.js', "const t = (k, ru) => I18n.t(k, ru);\nconst m = [...t('old.spread', 'Группа')];\n");
      put('renderer/dist/assets/a.js', "I18n.t('dist.call', 'Projects');");
      put('renderer/dist/projects.html', '<p data-i18n="dist.markup">Projects</p>');
      expect(
        collect(root)
          .uses.map((u) => u.key)
          .sort(),
      ).toEqual(['next.call', 'next.forms', 'next.line', 'next.row', 'next.spread', 'old.spread']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  it('nothing in renderer/next/ slips past the three names', () => {
    expect(nextProblems(ROOT, read(path.join(ROOT, 'plugins', 'translate', 'en.json')))).toEqual([]);
  });
  it('finds each way past them (a probe line of each kind)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-i18n-next-'));
    try {
      for (const d of ['main', 'plugins', 'bin', 'renderer/next/src'])
        fs.mkdirSync(path.join(root, d), { recursive: true });
      const at = (line: string) => {
        fs.writeFileSync(path.join(root, 'renderer/next/src/a.ts'), line);
        return nextProblems(root, { 'a.key': 'A' }).length;
      };
      for (const line of [
        "t(key, 'Open');",
        "t(`a.${x}`, 'Open');",
        "t(on ? 'a.key' : 'a.two', 'Open');",
        'const { t: text } = translator(lang);',
        'const say2 = tr.t;',
        "import { msg as m } from './i18n.ts';",
        "const row = { key: 'a.key', en: 'A' };",
        "other('a.key', 'A');",
      ])
        expect(at(line), line).toBeGreaterThan(0);
      for (const line of [
        'const { t, n } = translator(lang);',
        "const s = t('a.key', 'A') + n('a.key', 2, ['a', 'b', 'c']);",
        "const row = { gear: msg('a.key', 'A') };",
        "link('theme.css', 'rel');",
      ])
        expect(at(line), line).toBe(0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  for (const lang of LANGS) {
    const dict = read(path.join(ROOT, 'plugins', 'translate', `${lang}.json`));
    const now = missing(found.uses, dict);
    it(`${lang}.json has every literal key, but the listed ones`, () => {
      const listed = new Set(allow[lang]);
      expect(now.filter((u) => !listed.has(u.key)).map((u) => `${u.key} (${u.file}:${u.line})`)).toEqual([]);
    });
    it(`${lang}: no listed key is in the dictionary already`, () => {
      const still = new Set(now.map((u) => u.key));
      expect(allow[lang].filter((k) => !still.has(k))).toEqual([]);
    });
  }
});
