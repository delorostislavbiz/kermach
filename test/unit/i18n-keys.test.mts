// Every literal i18n key of the code exists in the English and the Ukrainian dictionary (docs/answers-04-s3.md §3), so
// that "English by default" cannot show a Russian line by accident. The keys are found by
// test/unit/i18n-keys.collect.mts; keys built at run time (template strings, variables) are out of scope.
// The keys missing today are listed in test/unit/i18n-missing.json: a ratchet, red on a new missing key and on a listed
// key that is no longer missing (then it is taken off the list).
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, missing } from './i18n-keys.collect.mts';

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
      'main/agents.js',
      'plugins/automations/page.js',
      'plugins/automations/run.js',
      'renderer/index.html',
    ])
      expect(files).toContain(f);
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
