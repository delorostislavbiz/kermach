// The variants of "New project" when there is no file of templates (main/new-project.ts): the person reads them in the
// language of the program, and the name that goes back to the program is the same in every language.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const settings = require('../../dist/main/settings.js');
const i18n = require('../../dist/main/i18n.js');
const { list, write } = require('../../dist/main/new-project.js');

const NAMES = ['Сайт', 'Интернет-магазин', 'Исследование', 'Программа'];
const LABELS = {
  en: ['Website', 'Online store', 'Research', 'Program'],
  uk: ['Сайт', 'Інтернет-магазин', 'Дослідження', 'Програма'],
  de: ['Website', 'Onlineshop', 'Recherche', 'Programm'],
  ru: NAMES,
};
type Preset = { name: string; label: string; desc: string; files: unknown[] };

describe('the variants of a new project', () => {
  let dir = '';
  afterEach(() => removeFolder(dir));
  const start = (lang: string) => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-new-project-'));
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ lang }));
    settings.load(dir);
    i18n.init({ dataDir: dir, log: () => {} });
  };

  it.each(Object.entries(LABELS))('without the file of templates, language %s', (lang, labels) => {
    start(lang);
    const { presets, fromFile } = list(path.join(dir, 'none.md')) as { presets: Preset[]; fromFile: boolean };
    expect(fromFile).toBe(false);
    expect(presets.map((p) => p.name)).toEqual(NAMES);
    expect(presets.map((p) => p.label)).toEqual(labels);
    const descs = presets.map((p) => p.desc);
    expect(descs).not.toContain('');
    if (lang === 'en' || lang === 'de') expect(descs.join()).not.toMatch(/[А-Яа-яІіЇїЄєҐґ]/);
    if (lang === 'uk') expect(descs.join()).not.toMatch(/[ыэъё]/i);
    write(path.join(dir, 'made'), presets[2]);
    expect(fs.readdirSync(path.join(dir, 'made'))).toEqual([]);
  });

  it('a file of templates keeps its own words in every language', () => {
    start('en');
    const file = path.join(dir, 'project-setup.md');
    fs.writeFileSync(file, ['## Пресет: Сайт', 'Описание: сайт для клиента', ''].join('\n'));
    expect(list(file)).toMatchObject({
      fromFile: true,
      presets: [{ name: 'Сайт', label: 'Сайт', desc: 'сайт для клиента', icon: 'globe' }],
    });
  });
});
