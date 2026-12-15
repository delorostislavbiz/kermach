// The Russian texts for a test double of main/i18n (Migration 05 S3). The code's own texts are English now, and the
// program under Russian reads plugins/translate/ru.json. A test that checks what a person under Russian reads makes its
// `t` from this file: the same dictionary, the same fill, no copy of the texts in the test.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const RU_FILE = path.join(HERE, '..', '..', 'plugins', 'translate', 'ru.json');
const ru: Record<string, unknown> = JSON.parse(fs.readFileSync(RU_FILE, 'utf8'));

/** {name} becomes its value; an unknown name stays as it is (main/i18n.ts fill). */
export const fill = (s: string, vars?: Record<string, unknown>): string =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s;

/** `t` of main/i18n under Russian: the text of ru.json for the key, else the English text of the call. */
export const ruT = (key: string, en: string, vars?: Record<string, unknown>): string => {
  const v = ru[key];
  return fill(typeof v === 'string' ? v : en, vars);
};
