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
import { keysOfTexts, notEnglish, partFiles, partTexts } from './part-texts.mts';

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

// The window parts of the plugins run in the pages of the program, so their texts are written as there: English in the
// code, the Russian ones in the Russian dictionary.
describe('the texts of the window parts of the plugins', () => {
  const dict = (f: string): Record<string, string | string[]> => {
    const file = path.join(ROOT, 'plugins', f);
    return fs.existsSync(file) ? read(file) : {};
  };
  const en = { ...dict('translate/en.json'), ...dict('credits/i18n.en.json') };
  const ru = { ...dict('translate/ru.json'), ...dict('credits/i18n.ru.json') };
  const all = partTexts(ROOT, (k) => Object.hasOwn(en, k));

  it('are found in every part that has texts', () => {
    expect(all.length).toBeGreaterThan(1300);
    const silent = partFiles(ROOT).filter((f) => !all.some((x) => x.file === f && x.key));
    expect(silent).toEqual(['plugins/frame/window.js', 'plugins/translate/window.js']);
  });
  it('are English in the code', () => {
    expect(notEnglish(all)).toEqual([]);
  });
  it('have a Russian text for every key, the keys built at run time too', () => {
    // Not the keys whose text comes from main in a variable (`roadmap.part.rules`): it is of the language of the board.
    const built = ['st', 'ph', 'health', 'f', 'hint', 'pass', 'eff', 'human', 'kind'].flatMap((g) => {
      const keys = Object.keys(en).filter((k) => k.startsWith(`roadmap.${g}.`));
      expect(keys.length, g).toBeGreaterThan(1);
      return keys;
    });
    const keys = new Set([...all.filter((x) => x.key && x.texts.length).map((x) => x.key), ...built]);
    expect([...keys].filter((k) => !Object.hasOwn(ru, k))).toEqual([]);
  });
  it('have a Russian text for each text written beside a key built at run time', () => {
    // A group may be mixed: of `roadmap.pnote.` one text is in the code, the others come from main. So the key is found
    // by its English text, among the keys with the same start.
    const { unknown, keys } = keysOfTexts(all, en);
    expect(unknown).toEqual([]);
    expect(keys).toContain('roadmap.pnote.cardInbox');
    expect(keys.filter((k) => !Object.hasOwn(ru, k))).toEqual([]);
  });
  it('do not depend on lang() being "ru": under Russian it is an empty string', () => {
    const asks = partFiles(ROOT).filter((f) =>
      /\blang\(\)\s*[!=]==?\s*['"]ru['"]/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')),
    );
    expect(asks).toEqual([]);
  });
  it('beside a built key lead to their keys, and to no key of another group', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-part-heads-'));
    try {
      fs.mkdirSync(path.join(root, 'plugins', 'one'), { recursive: true });
      const words = { 'one.note.in': 'Inbox', 'one.note.main': 'From main', 'two.in': 'Inbox', 'one.st.go': 'going' };
      const at = (line: string) => {
        const T = 'const T = (k, en, v) => I18n.t(`one.${k}`, en, v); ';
        fs.writeFileSync(path.join(root, 'plugins', 'one', 'window.js'), T + line);
        return keysOfTexts(
          partTexts(root, (k) => Object.hasOwn(words, k)),
          words,
        );
      };
      expect(at("T(`note.${k}`, k === 'in' ? 'Inbox' : p.note);")).toEqual({ unknown: [], keys: ['one.note.in'] });
      expect(at("const NAMES = { go: 'going' }; T(`st.${x}`, NAMES[x]);")).toEqual({
        unknown: [],
        keys: ['one.st.go'],
      });
      expect(at("T('note.in', 'Inbox'); T(`note.${k}`, p.note);")).toEqual({ unknown: [], keys: [] });
      // A text no key of the group has: nothing says which Russian text it needs.
      expect(at("T(`note.${k}`, 'Outbox');").unknown).toEqual(['plugins/one/window.js:1 one.note. «Outbox»']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  it('are found in each kind of call (a probe line of each)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-part-texts-'));
    try {
      fs.mkdirSync(path.join(root, 'plugins', 'one'), { recursive: true });
      const at = (line: string) => {
        fs.writeFileSync(path.join(root, 'plugins', 'one', 'window.js'), line);
        return notEnglish(partTexts(root, (k) => ['a.key', 'one.key', 'one.st.go'].includes(k))).length;
      };
      const T = 'const T = (k, en, v) => I18n.t(`one.${k}`, en, v); ';
      const own =
        'const T = (k, en, v) => { const key = `one.${k}`; const mine = own[key] || en; return w.I18n.t(key, mine, v); }; ';
      for (const line of [
        "I18n.t('a.key', 'Открыть');",
        "w.I18n.t('a.key', on ? 'Open' : 'Закрыть');",
        "I18n.n('a.key', 2, ['{n} tab', '{n} вкладки', '{n} tabs']);",
        "I18n.t(`a.${x}`, 'Открыть');",
        `${T}T('key', 'Открыть');`,
        T + 'T(`st.${x}`, `Открыть ${n}`);',
        `${own}T('key', 'Открыть');`,
        "for (const [v, k, en] of [['', 'a.key', 'Как общая']]) I18n.t(k, en);",
        `${T}const ROWS = [['new', 'key', 'новые']];`,
        T + "const ROWS = [['g', 'go', 'идёт']]; T(`st.${x}`, y);",
        "const ROWS = [{ key: 'what', en: 'что сделать' }];",
        T + "const NAMES = { go: 'going', no: 'нет' }; T(`st.${x}`, NAMES[x]);",
        T + "const NAMES = { go: 'идёт' }; T(`st.${x.key}`, NAMES[x.key] || x.word);",
        T + "const NAMES = { go: 'идёт' }; T(`st.${x}`, /** @type {any} */ (NAMES)[x]);",
        "const OPEN = 'Открыть'; I18n.t('a.key', OPEN);",
        "const open = on ? 'Open' : 'Открыть'; I18n.t('a.key', open);",
        "const FORMS = ['{n} tab', '{n} вкладки', '{n} tabs']; I18n.n('a.key', 2, FORMS);",
      ])
        expect(at(line), line).toBe(1);
      // Words of the data and of the journal are not texts of the window.
      for (const line of [
        "I18n.t('a.key', 'Open'); if (s === 'идёт') host.log(`в фоне: ${s}`);",
        `${T}T('key', 'Open'); api('save', 'готово'); const S = { 'идёт': { key: 'run', en: 'active' } };`,
        // A table of the data: its words are the keys, or the call does not take its text from it.
        T + "const NAMES = { 'идёт': 'going' }; T(`st.${x}`, NAMES[x]);",
        T + "const WORDS = { go: 'идёт' }; T(`st.${WORDS[x]}`, 'going'); save(WORDS[x]);",
        "I18n.t('a.key', s === 'идёт' ? 'Stop' : 'Start');",
        "const note = 'идёт'; save(note); I18n.t('a.key', p.note);",
        "const s = 'идёт'; I18n.t('a.key', s ? 'Stop' : word(s));",
        "const en = 'идёт'; const T = (k, en) => I18n.t(k, en); for (const [k, en] of rows) T(k, en);",
      ])
        expect(at(line), line).toBe(0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
