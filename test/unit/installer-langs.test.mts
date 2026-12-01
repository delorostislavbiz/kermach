// Installer UI strings (plan 5.4 acceptance): every LangString exists in English, Russian, Ukrainian and German.
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const nsi = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'build', 'kermach-setup.nsi'),
  'utf8',
);
const LANGS = ['ENGLISH', 'RUSSIAN', 'UKRAINIAN', 'GERMAN'];

describe('installer strings', () => {
  const byLang = new Map<string, Set<string>>(LANGS.map((l) => [l, new Set<string>()]));
  for (const m of nsi.matchAll(/^LangString (\w+) \$\{LANG_(\w+)\} "(.*)"\s*$/gm)) {
    if (m[3].trim()) byLang.get(m[2])?.add(m[1]);
  }
  const all = new Set([...byLang.values()].flatMap((s) => [...s]));

  it('has strings at all', () => {
    expect(all.size).toBeGreaterThan(10);
  });
  for (const lang of LANGS) {
    it(`${lang} has every string, none empty`, () => {
      const missing = [...all].filter((id) => !byLang.get(lang)?.has(id));
      expect(missing).toEqual([]);
    });
    it(`${lang} is a language of the installer`, () => {
      const name = lang[0] + lang.slice(1).toLowerCase();
      expect(nsi).toContain(`!insertmacro MUI_LANGUAGE "${name}"`);
    });
  }
  it('channel parameters have stable defaults', () => {
    expect(nsi).toMatch(/!ifndef AUMID\s+!define AUMID "electron\.app\.Kermach"/);
    expect(nsi).toMatch(/!ifndef DATANAME\s+!define DATANAME "Kermach"/);
    expect(nsi).toMatch(/!ifndef DISPLAY\s+!define DISPLAY "\$\{NAME\}"/);
  });
});
