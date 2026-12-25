// Every literal i18n key of the code exists in the English, the Ukrainian and the German dictionary (docs/answers-04-s3.md
// §3), so that no language shows a line of another by accident. ru.json needs a key only where the code has no Russian
// text of its own: the scripts of the plugins' windows carry theirs. The keys are found by
// test/unit/i18n-keys.collect.mts; keys built at run time (template strings, variables) are out of its reach, and are
// held by the comparison of the three full dictionaries with each other.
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
const LANGS = ['en', 'uk', 'de', 'ru'] as const;
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const allow: Record<(typeof LANGS)[number], string[]> = read(path.join(HERE, 'i18n-missing.json'));
const dictOf = (lang: string): Record<string, unknown> => read(path.join(ROOT, 'plugins', 'translate', `${lang}.json`));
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
  it('sees a key that is passed to a function the file was given', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-i18n-given-'));
    try {
      for (const d of ['main', 'renderer', 'bin', 'plugins/a']) fs.mkdirSync(path.join(root, d), { recursive: true });
      const at = (text: string) => {
        fs.writeFileSync(path.join(root, 'plugins/a/a.js'), text);
        return collect(root).uses.map((u) => u.key);
      };
      for (const line of [
        "const f = (d) => d.tr('a.key', 'A text');",
        "const f = (d) => d.tr('a.key', TEXT, { q });",
        "const f = (d) => d.tr(\n  'a.key',\n  'A text',\n);",
        'const f = (io) => io.t("a.key", `A text`);',
        "const f = (io) => io.n('a.key', n, ['{n} tab', '{n} tabs', '{n} tabs']);",
        "function check(b, say) { return say('a.key', 'A text'); }",
        "const f = (d) => d.words('a.key', 'A text');",
        "const s = `${require('./lang').sayer(c.dataDir)('a.key', 'A text')}`;",
        "throw new Error(sayOf(dataDir)('a.key', 'A text'));",
        "const T = require('../../dist/main/i18n').t;\nT('a.key', 'A text');",
        "const f = (d) => d.tr?.('a.key', 'A text');",
        "const f = (d) => d.tr(`a.key`, 'A text');",
        "const f = (d) => d.tr(/* why */ 'a.key', 'A text');",
      ])
        expect.soft(at(line), line).toEqual(['a.key']);
      // One of two keys, whatever the condition.
      for (const line of [
        "const f = (d) => d.tr(q ? 'a.key' : 'a.two', 'A text');",
        "const f = (d) => d.tr?.(\n  is(q) && w === 'x' ? 'a.key' : 'a.two',\n  'A text',\n);",
        "I18n.t(q ? 'a.key' : 'a.two', 'A text');",
      ])
        expect.soft(at(line), line).toEqual(['a.key', 'a.two']);
      // The tables of the refusals of `roadmap close`: the key and its Russian text, either of them first.
      for (const line of [
        "const SAY = {\n  'a.key': 'нет файла {rel}',\n};",
        "const KEYS = {\n  'нет файла {rel}':\n    'a.key',\n};",
        "const KEYS = { 'нет файла {rel}': 'a.key' };",
      ])
        expect.soft(at(line), line).toEqual(['a.key']);
      // The key of a wrapper with a prefix is only the full one.
      expect(at("const T = (k, ru) => I18n.t(`a.${k}`, ru);\nT('b.key', 'A text');")).toEqual(['a.b.key']);
      // A storage key, a program, a file and an example in a comment are not keys.
      for (const line of [
        "localStorage.setItem('kermach.moved', '1');",
        "cp.spawn('notepad.exe', [t], { stdio: 'ignore' });",
        "path.join('board.json', 'cards');",
        "// d.tr('a.key', 'A text')",
        "path.join(q ? 'board.json' : 'board.md', 'cards');",
        "const A = { 'board.json': 'доска' };",
        "const s = q ? 'доска' : 'a.key';",
      ])
        expect.soft(at(line), line).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  it('sees every refusal of `roadmap close`: they stand in tables (board.js CLOSE_SAY, kermach.ts CLOSE_KEYS)', () => {
    const keys = new Set(found.uses.map((u) => u.key));
    expect(Object.keys(dictOf('en')).filter((k) => k.startsWith('close.') && !keys.has(k))).toEqual([]);
  });
  it('the English, Ukrainian and German dictionaries have the same keys', () => {
    // Also the keys built at run time, which the search of the code cannot see.
    const full = ['en', 'uk', 'de'].map((l) => [l, new Set(Object.keys(dictOf(l)))] as const);
    const lacking = full.flatMap(([a, keys]) =>
      full.flatMap(([b, there]) => [...keys].filter((k) => !there.has(k)).map((k) => `${k}: in ${a}, not in ${b}`)),
    );
    expect(lacking).toEqual([]);
  });
  for (const lang of LANGS) {
    const now = missing(found.uses, dictOf(lang), lang);
    it(`${lang}.json has every literal key it needs, but the listed ones`, () => {
      const listed = new Set(allow[lang]);
      expect(now.filter((u) => !listed.has(u.key)).map((u) => `${u.key} (${u.file}:${u.line})`)).toEqual([]);
    });
    it(`${lang}: no listed key is in the dictionary already`, () => {
      const still = new Set(now.map((u) => u.key));
      expect(allow[lang].filter((k) => !still.has(k))).toEqual([]);
    });
    it(`${lang}: a key taken out of the dictionary is missed`, () => {
      const { 'roadmap.scrTrust': text, ...rest } = dictOf(lang);
      expect(text).toBeTruthy();
      expect(missing(found.uses, rest, lang).map((u) => u.key)).toContain('roadmap.scrTrust');
    });
  }
  it('ru.json needs a key only where the code has no Russian text of its own', () => {
    const needed = (text: string | undefined, file = 'plugins/a.js') =>
      missing([{ key: 'a.key', file, line: 1, text }], {}, 'ru').length === 1;
    expect(needed("'Open'")).toBe(true);
    expect(needed("['{n} tab', '{n} tabs', '{n} tabs']")).toBe(true);
    expect(needed("'Открыть'")).toBe(false);
    // Only places for values: there is nothing to say in Russian.
    expect(needed("'{name} ({id}): {state}'")).toBe(false);
    // The text is not beside the key: whose language it is, is not known, so the key is asked for.
    expect(needed(undefined)).toBe(true);
    // The new pages have English texts only.
    expect(needed("'{n}'", 'renderer/next/src/a.ts')).toBe(true);
  });
});
