// English is the source language of the code of main/ and plugins/ (Migration 05 S3, docs/plan-migration-05.md S3), and
// the Russian texts are plugins/translate/ru.json, written from the texts the code had. Under Russian nothing a person
// reads moves. These tests keep the two halves together:
//   - ru.json has no key that en.json lacks, with the same shape and the same {placeholders};
//   - no process-side dictionary call has a Russian text in the code any more (the page-side files are the S10 step);
//   - main/i18n.ts under Russian reads ru.json directly, with or without a translate plugin, and settings:dict stays null;
//   - every text of the legacy projects window (Migration 05 S5) and of the legacy terminal (S6) is in ru.json word for
//     word: the new pages read it there.
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { make } from '../../main/i18n.ts';
import { digest, recordedCases } from './legacy-record.mts';
import { pageTexts, PROJECT_FILES, PROJECTS_WINDOW, TERMINAL_FILE, TERMINAL_LINES } from './page-texts.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const DIR = path.join(ROOT, 'plugins', 'translate');
const en: Record<string, string | string[]> = read(path.join(DIR, 'en.json'));
const ru: Record<string, string | string[]> = read(path.join(DIR, 'ru.json'));
const CYR = /[А-Яа-яЁёІіЇїЄєҐґ]/;
/** Russian texts with no Cyrillic letter in them: names that Russian writes as they are. */
const NO_CYRILLIC = [
  'dialogs.codexHook',
  'dialogs.secTg',
  'dialogs.uiTermius',
  'icons.wifi',
  'layout.grid4',
  'layout.one2',
  'page.kbdClose',
  'page.rtGit',
  'page.shell',
  'projects.menuGit',
];
const holes = (s: string | string[]) =>
  (Array.isArray(s) ? s : [s]).map((x) =>
    [...x.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(','),
  );

describe('ru.json', () => {
  it('has only keys of en.json, in the same shape and with the same placeholders', () => {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(ru)) {
      const e = en[k];
      if (e === undefined) bad.push(`${k}: not in en.json`);
      else if (Array.isArray(v) !== Array.isArray(e) || (Array.isArray(v) && v.length !== 3)) bad.push(`${k}: shape`);
      else if (JSON.stringify(holes(v)) !== JSON.stringify(holes(e))) bad.push(`${k}: placeholders`);
      else if (!CYR.test(JSON.stringify(v)) && !NO_CYRILLIC.includes(k)) bad.push(`${k}: not Russian`);
    }
    expect(bad).toEqual([]);
    expect(Object.keys(ru).length).toBeGreaterThan(700);
  });

  it('each name listed as written without Cyrillic is there, and is such a name', () => {
    expect(NO_CYRILLIC.filter((k) => ru[k] === undefined || CYR.test(JSON.stringify(ru[k])))).toEqual([]);
  });
});

// The legacy page shows the text of its call under Russian (settings:dict is null until S10), the new page the entry of
// ru.json. So a person sees the same words on both only while these are equal. The legacy pages go in S10, this test too.
describe('the Russian texts of the projects window and the shared layer', () => {
  const page = pageTexts(ROOT, PROJECTS_WINDOW, (k) => en[k] !== undefined);

  it('every key of the pages is read with its text', () => {
    expect(page.unread).toEqual([]);
    expect(new Set(page.texts.map((t) => t.key)).size).toBeGreaterThan(400);
    for (const f of PROJECTS_WINDOW) expect(page.texts.map((t) => t.file)).toContain(f);
  });

  it('ru.json has every key of the pages, with the text of the call', () => {
    const bad = page.texts
      .filter((t) => JSON.stringify(ru[t.key]) !== JSON.stringify(t.text))
      .map((t) => `${t.key} (${t.file}:${t.line}): ${ru[t.key] === undefined ? 'missing' : 'another text'}`);
    expect(bad).toEqual([]);
  });
});

describe('the Russian texts of the project window (Migration 05 S7, request 18b)', () => {
  const legacy = pageTexts(ROOT, PROJECT_FILES, (k) => en[k] !== undefined);

  it('every key of the legacy project window is read with its text', () => {
    // A key written twice (data-i18n beside the call that gives the text) is read by the call. The markup of
    // page.shell has no text of its own (an icon first): its word is the name Shell.
    const read = new Set(legacy.texts.map((t) => t.key));
    expect(legacy.unread.filter((u) => !read.has(u.split(' ')[1] as string))).toEqual([
      'renderer/index.html:172 page.shell',
    ]);
    expect(ru['page.shell']).toBe('Shell');
    // The count under the strip: the key is built at run time (`page.tabCount.${form}`), so the parser does not see it.
    expect([ru['page.tabCount.one'], ru['page.tabCount.few'], ru['page.tabCount.many']]).toEqual([
      '{n} терминал',
      '{n} терминала',
      '{n} терминалов',
    ]);
    expect(new Set(legacy.texts.filter((t) => t.key.startsWith('page.')).map((t) => t.key)).size).toBeGreaterThan(70);
  });

  it('ru.json has every one of them, with the text of the call', () => {
    const bad = legacy.texts
      .filter((t) => JSON.stringify(ru[t.key]) !== JSON.stringify(t.text))
      .map((t) => `${t.key} (${t.file}:${t.line}): ${ru[t.key] === undefined ? 'missing' : 'another text'}`);
    expect(bad).toEqual([]);
  });

  it('every page.* key the new project window calls is in ru.json, en.json and uk.json', () => {
    const uk: Record<string, string | string[]> = read(path.join(DIR, 'uk.json'));
    const used = new Set<string>();
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const r = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(r);
        else if (e.name.endsWith('.ts'))
          for (const m of fs.readFileSync(path.join(ROOT, r), 'utf8').matchAll(/\bt\(\s*'(page\.[\w.]+)'/g))
            used.add(m[1] as string);
      }
    };
    walk('renderer/next/src');
    expect(used.size).toBeGreaterThan(90);
    const lacking = (d: Record<string, unknown>) => [...used].filter((k) => d[k] === undefined);
    expect({ ru: lacking(ru), en: lacking(en), uk: lacking(uk) }).toEqual({ ru: [], en: [], uk: [] });
  });
});

describe('the Russian texts of the terminal', () => {
  const whole = pageTexts(ROOT, [TERMINAL_FILE], (k) => en[k] !== undefined);
  const lines = pageTexts(ROOT, [TERMINAL_LINES.file], (k) => TERMINAL_LINES.keys.includes(k));
  const texts = [...whole.texts, ...lines.texts];

  it('every key of terminal.js is read with its text, and the two lines of project-page.js', () => {
    expect([...whole.unread, ...lines.unread]).toEqual([]);
    expect(new Set(whole.texts.map((t) => t.key)).size).toBe(13);
    expect([...new Set(lines.texts.map((t) => t.key))].sort()).toEqual(TERMINAL_LINES.keys);
  });

  it('ru.json has every one of them, with the text of the call', () => {
    const bad = texts
      .filter((t) => JSON.stringify(ru[t.key]) !== JSON.stringify(t.text))
      .map((t) => `${t.key} (${t.file}:${t.line}): ${ru[t.key] === undefined ? 'missing' : 'another text'}`);
    expect(bad).toEqual([]);
  });
});

// The same comparison without the legacy pages: their texts, a digest for each group of keys, against ru.json. A text of
// ru.json written better on purpose makes its group red: the message says the new digest, and it goes into
// test/fixtures/legacy-pages/ru-texts.json by hand. `keys` are the keys the legacy pages had in the group.
describe('the Russian texts the legacy pages had, recorded', () => {
  const record = recordedCases('ru-texts');
  type Group = { keys: string[]; texts: string };
  const legacyTexts = new Map(
    [
      ...pageTexts(ROOT, PROJECTS_WINDOW, (k) => en[k] !== undefined).texts,
      ...pageTexts(ROOT, PROJECT_FILES, (k) => en[k] !== undefined).texts,
      ...pageTexts(ROOT, [TERMINAL_FILE], (k) => en[k] !== undefined).texts,
      ...pageTexts(ROOT, [TERMINAL_LINES.file], (k) => TERMINAL_LINES.keys.includes(k)).texts,
    ].map((t) => [t.key, t.text] as const),
  );
  const GROUPS = ['dialogs', 'icons', 'layout', 'page', 'projects', 'states', 'term', 'the rest'];
  const groupOf = (key: string) => {
    const name = key.split('.')[0] as string;
    return GROUPS.includes(name) ? name : 'the rest';
  };
  for (const group of GROUPS)
    it(`the group "${group}" of ru.json has the recorded texts`, () => {
      // The legacy side; it goes with the legacy pages (S10).
      const keys = [...legacyTexts.keys()].filter((k) => groupOf(k) === group).sort();
      record.legacy(group, { keys, texts: digest(keys.map((k) => legacyTexts.get(k))) });
      const had = record.want(group) as Group;
      record.now(group, { keys: had.keys, texts: digest(had.keys.map((k) => ru[k])) });
    });
});

/** A dictionary call with a string literal key and a string literal text: the text is what the code carries. */
const CALL =
  /(?<![\w$.])(?:t|T|tr|say\w*|RU|i18n\.[tn]|o\.[tn]|io\.t|sayOf\([^)]*\))\(\s*(['"`])[\w.-]+\1\s*,\s*(['"`])((?:(?!\2)[^\\\n]|\\.)*)\2/g;

/** Files of main/ and plugins/ that run in the main process or the CLI: the ones without the page's global I18n. */
function processFiles(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!/vendor|translate/.test(r)) walk(r);
      } else if (/\.(?:c|m)?js$|(?<!\.d)\.ts$/.test(e.name) && !/marked\.umd/.test(e.name)) {
        if (!/\bI18n\.[tn]\(/.test(fs.readFileSync(path.join(ROOT, r), 'utf8'))) out.push(r);
      }
    }
  };
  walk('main');
  walk('plugins');
  return out.sort();
}

describe('the source language of main/ and plugins/', () => {
  it('no process-side dictionary call carries a Russian text', () => {
    const found: string[] = [];
    for (const f of processFiles()) {
      const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
      for (const m of s.matchAll(CALL)) {
        const text = (m[3] as string).split('задание.md').join(''); // a file name of the product, not a Russian text
        // plugins/credits keeps its own dictionaries (i18n.<lang>.json beside it): not the translate plugin's.
        if (CYR.test(text) && f !== 'plugins/credits/main.js') found.push(`${f}: ${m[0].slice(0, 90)}`);
      }
    }
    expect(found).toEqual([]);
  });
});

describe('main/i18n.ts under Russian', () => {
  const RU_FILE = path.join(DIR, 'ru.json');
  const deps = (lang: string, extra: object = {}) => ({
    lang: () => lang,
    plugins: () => [],
    pluginOn: () => false,
    log: () => {},
    ruFile: () => RU_FILE,
    ...extra,
  });

  it('gives the Russian text of ru.json for an empty language and for ru, with no plugin at all', () => {
    for (const lang of ['', 'ru']) {
      const i = make(deps(lang));
      expect(i.t('agents.off', 'in English', { title: 'Claude' })).toBe(
        (ru['agents.off'] as string).replace('{title}', 'Claude'),
      );
      // a key ru.json has not: the English text of the call
      expect(i.t('no.such.key', 'in English {x}', { x: 1 })).toBe('in English 1');
    }
  });

  it('reads the plural forms of ru.json by the Russian rule, and the call’s English forms by the English rule', () => {
    const ruI = make(deps(''));
    expect(ruI.n('tray.status', 1, ['one', 'few', 'many'])).toBe('Демон работает · 1 агент');
    expect(ruI.n('tray.status', 3, ['one', 'few', 'many'])).toBe('Демон работает · 3 агента');
    expect(ruI.n('tray.status', 5, ['one', 'few', 'many'])).toBe('Демон работает · 5 агентов');
    // no dictionary: the English rule, one form for 1 and the last for the rest (2-4 do not take the middle form)
    const none = make(deps('', { ruFile: undefined }));
    expect(none.n('x.y', 1, ['{n} tab', '{n} tabs (few)', '{n} tabs'])).toBe('1 tab');
    expect(none.n('x.y', 3, ['{n} tab', '{n} tabs (few)', '{n} tabs'])).toBe('3 tabs');
  });

  it('answers null from dict() for Russian, as settings:dict did, and still serves another language', () => {
    expect(make(deps('')).dict()).toBeNull();
    expect(make(deps('ru')).dict()).toBeNull();
  });

  // divergence: D-037
  it('gives the new pages ru.json for Russian (firstDict, the part `dict` of settings:first)', () => {
    for (const lang of ['', 'ru']) expect(make(deps(lang)).firstDict()).toEqual({ lang: 'ru', dict: ru });
    // no file: null, and the page shows the English texts of its calls
    expect(make(deps('', { ruFile: undefined })).firstDict()).toBeNull();
    // another language: the same answer as settings:dict
    const uk = make(
      deps('uk', { plugins: () => [{ id: 'translate', dir: DIR, defaultOn: true }], pluginOn: () => true }),
    );
    expect(uk.firstDict()?.lang).toBe('uk');
    expect(uk.firstDict()).toEqual(uk.dict());
  });

  it('does not read the Russian file again and again, and a missing file leaves the English texts', () => {
    let asked = 0;
    const gone = make(deps('', { ruFile: () => (asked++, path.join(DIR, 'no-such-file.json')) }));
    expect(gone.t('agents.off', 'English {title}', { title: 'A' })).toBe('English A');
    expect(gone.t('agents.off', 'English {title}', { title: 'B' })).toBe('English B');
    expect(asked).toBe(1);
  });
});
