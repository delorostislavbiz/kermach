// The Russian words of the window parts, for tests that draw a part without the pages. The code holds the English texts, so
// a test that reads what a person sees takes them by the key from ru.json, as the program does under Russian.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, '..', '..', 'plugins', 'translate', 'ru.json');
const RU: Record<string, string | string[]> = JSON.parse(fs.readFileSync(FILE, 'utf8'));

const filled = (text: string, v: Record<string, unknown> = {}): string =>
  text.replace(/\{(\w+)\}/g, (all, k) => (k in v ? String(v[k]) : all));
/** The text of a key; one that ru.json does not have is an error of the code under test. */
function of(key: string): string | string[] {
  const text = RU[key];
  if (text === undefined) throw new Error(`ru.json has no ${key}`);
  return text;
}
const t = (key: string, _en?: string, v?: Record<string, unknown>): string => filled(String(of(key)), v);
/** `I18n` of a page under Russian; a counted text comes in its form for many. */
export const I18n = {
  t,
  n: (key: string, n: number, _en?: string[], v?: Record<string, unknown>): string =>
    filled(String(of(key).at(-1)), { n, ...v }),
};
/** `T` of plugins/roadmap/window.js: the same with the keys of the roadmap. */
export const T = (key: string, en?: string, v?: Record<string, unknown>): string => t(`roadmap.${key}`, en, v);
