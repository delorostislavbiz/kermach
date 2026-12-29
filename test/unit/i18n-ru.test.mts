// English is the source language of the code of main/ and plugins/ (Migration 05 S3, docs/plan-migration-05.md S3), and
// the Russian texts are plugins/translate/ru.json, written from the texts the code had. Under Russian nothing a person
// reads moves. These tests keep the two halves together:
//   - ru.json has no key that en.json lacks, with the same shape and the same {placeholders};
//   - no process-side dictionary call has a Russian text in the code any more (i18n-keys.test.mts: nor a window part);
//   - main/i18n.ts under Russian reads ru.json directly, with or without a translate plugin, and settings:dict stays null;
//   - every key the legacy pages had a Russian text for has one in ru.json (a record of the keys, not of the texts);
//   - the captions of renderer/icons.js, which the plugins' own windows load, are those of ru.json.
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { make } from '../../main/i18n.ts';
import { recordedCases } from './legacy-record.mts';
import { pageTexts } from './page-texts.mts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const DIR = path.join(ROOT, 'plugins', 'translate');
const en: Record<string, string | string[]> = read(path.join(DIR, 'en.json'));
const ru: Record<string, string | string[]> = read(path.join(DIR, 'ru.json'));
const CYR = /[А-Яа-яЁёІіЇїЄєҐґ]/;
/** Russian texts with no Cyrillic letter in them: names that Russian writes as they are, and rows of {fields} alone. */
const NO_CYRILLIC = [
  'dialogs.codexHook',
  'dialogs.secTg',
  'dialogs.uiTermius',
  'git.multiCopyName',
  'history.groupCount',
  'icons.wifi',
  'layout.grid4',
  'layout.one2',
  'limits.console',
  'page.grpHead',
  'page.kbdClose',
  'page.rowFor',
  'page.rowWhy',
  'page.rtGit',
  'page.shell',
  'projects.menuGit',
  'roadmap.pl.de',
  'roadmap.pl.en',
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

// Credits has its own dictionaries beside it: its window part asks main for the one of its language, Russian too.
describe('plugins/credits/i18n.ru.json', () => {
  const at = (lang: string): Record<string, string> => read(path.join(ROOT, 'plugins', 'credits', `i18n.${lang}.json`));

  it('has every key of the English one, with a Russian text and the same placeholders', () => {
    const [mine, english] = [at('ru'), at('en')];
    expect(Object.keys(mine).sort()).toEqual(Object.keys(english).sort());
    const bad = Object.entries(mine).filter(
      // credits.actFail is «{id}: {e}» in every language.
      ([k, v]) =>
        (!CYR.test(v) && k !== 'credits.actFail') ||
        JSON.stringify(holes(v)) !== JSON.stringify(holes(english[k] ?? '')),
    );
    expect(bad).toEqual([]);
  });
});

// A plugin's own window shows the text of the call under Russian (pluginWin:dict is null there), the pages the entry of
// ru.json. So a person sees the same captions of the icons in both only while these are equal.
describe('the Russian texts of renderer/icons.js', () => {
  const page = pageTexts(ROOT, ['renderer/icons.js'], (k) => en[k] !== undefined);

  it('every key is read with its text', () => {
    expect(page.unread).toEqual([]);
    expect(new Set(page.texts.map((t) => t.key)).size).toBeGreaterThan(20);
  });

  it('ru.json has every one of them, with the text of the call', () => {
    const bad = page.texts
      .filter((t) => JSON.stringify(ru[t.key]) !== JSON.stringify(t.text))
      .map((t) => `${t.key} (${t.file}:${t.line}): ${ru[t.key] === undefined ? 'missing' : 'another text'}`);
    expect(bad).toEqual([]);
  });
});

describe('the Russian texts of the project window (Migration 05 S7, request 18b)', () => {
  it('the word of the shell', () => {
    expect(ru['page.shell']).toBe('Shell');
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

// The keys the legacy pages had a Russian text for, by group: each has one in ru.json, or the new pages show it in English.
// The texts are free: ru.json is a source like the other dictionaries (the owners, docs/answers-05-s10.md §2.8).
describe('the keys the legacy pages had a Russian text for', () => {
  const record = recordedCases('ru-texts');
  const GROUPS = ['dialogs', 'icons', 'layout', 'page', 'projects', 'states', 'term', 'the rest'];
  /**
   * divergence: D-100. The words that went in 1.5.0: "New tab ▾" (the plus is an icon now) and the bare "N waiting" of a project.
   * divergence: D-101. The count of the terminals under the page is no more: the list has it, or "N need you".
   * divergence: D-103. The menu "New tab" has groups: "A named agent", "Add an agent…", "Claude on API credits" are new words.
   */
  const GONE = [
    'page.agentsDlg',
    'page.agenty',
    'page.credits',
    'page.newTabBtn',
    'page.railWaitN',
    'page.tabCount.waiting',
  ];
  for (const group of GROUPS)
    it(`the group "${group}": every recorded key has a text in ru.json`, () => {
      const keys = record.want(group) as string[];
      const texts = (k: string) => [ru[k] ?? ''].flat();
      expect(keys.length).toBeGreaterThan(0);
      const lacking = keys.filter((k) => texts(k).some((x) => !x.trim()));
      expect(lacking).toEqual(GONE.filter((k) => keys.includes(k)));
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

  // main/find-program.ts `notFound` had a Russian "и" between the two names in every language; the row of the tab shows it.
  it('names the two files a program can have on Windows with the word of the language', () => {
    const said = (lang: string) => {
      const i = make(
        deps(lang, { plugins: () => [{ id: 'translate', dir: DIR, defaultOn: true }], pluginOn: () => true }),
      );
      const list = i.t('find.pair', '{c}.exe or {c}.cmd', { c: 'codex' });
      return i.t('find.notWin', 'no {list} in PATH', { list });
    };
    expect(['en', 'de', 'uk', ''].map(said)).toEqual([
      'no codex.exe or codex.cmd in PATH',
      'kein codex.exe oder codex.cmd in PATH',
      'немає codex.exe і codex.cmd у PATH',
      'нет codex.exe и codex.cmd в PATH',
    ]);
    expect(fs.readFileSync(path.join(ROOT, 'main', 'find-program.ts'), 'utf8')).not.toMatch(CYR);
  });

  it('does not read the Russian file again and again, and a missing file leaves the English texts', () => {
    let asked = 0;
    const gone = make(deps('', { ruFile: () => (asked++, path.join(DIR, 'no-such-file.json')) }));
    expect(gone.t('agents.off', 'English {title}', { title: 'A' })).toBe('English A');
    expect(gone.t('agents.off', 'English {title}', { title: 'B' })).toBe('English B');
    expect(asked).toBe(1);
  });
});
