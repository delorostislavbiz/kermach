// The Russian texts the legacy pages carry in their code, each with its dictionary key (Migration 05 S5). The legacy page
// shows the text of its call under Russian, because settings:dict is null there until S10; the new page shows the entry
// of plugins/translate/ru.json. test/unit/i18n-ru.test.mts holds the two equal, and ru.json got its page texts from this
// list. The pages are parsed, not matched by a regular expression, so a text with a quote or an escape comes out as the
// page shows it.
//
// The rule: a string literal that is a key of the dictionaries, in the arguments of a call or in an array (the tables of
// renderer/dialogs.js), and the text is the next argument or element: a literal, or the three plural forms
// (after the number in I18n.n). A row { key, name } is a pair too, and a choice between two keys takes the text of the
// same branch. The html markup is data-i18n and its attributes, read as
// renderer/i18n.js applyDom reads them. Whatever does not fit the rule is listed in `unread`, so no key is lost in
// silence; a key built at run time has no literal and is out of scope, as in i18n-keys.collect.mts.
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'vite-plus';

export type PageString = string | string[];
export interface PageText {
  key: string;
  text: PageString;
  file: string;
  line: number;
}

/** The legacy projects window and the layer it shares with the project window (docs/renderer-inventory.md §2, §3). */
export const PROJECTS_WINDOW = [
  'renderer/projects.html',
  'renderer/projects-page.js',
  'renderer/dialogs.js',
  'renderer/states.js',
  'renderer/icons.js',
];

/** The legacy project window itself (Migration 05 S7, request 18b): its code and its markup. */
export const PROJECT_FILES = ['renderer/project-page.js', 'renderer/index.html'];

/**
 * The terminal of the legacy project window (Migration 05 S6): terminal.js whole, and the two lines that project-page.js
 * writes into a terminal. The rest of project-page.js comes with the project window (S7).
 */
export const TERMINAL_FILE = 'renderer/terminal.js';
export const TERMINAL_LINES = {
  file: 'renderer/project-page.js',
  keys: ['page.svyazSDemonomTerminalov', 'page.zavershilsyaKod'],
};

interface Node {
  type: string;
  start: number;
  end: number;
  [field: string]: unknown;
}
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';

/** The value of a string literal, or of a template without substitutions. */
const stringOf = (n: unknown): string | undefined => {
  if (!isNode(n)) return undefined;
  if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n.type === 'TemplateLiteral' && (n.expressions as Node[]).length === 0)
    return (n.quasis as { value: { cooked: string } }[])[0]?.value.cooked;
  return undefined;
};
/** A text, or its three plural forms. */
const textOf = (n: unknown): PageString | undefined => {
  if (isNode(n) && n.type === 'ArrayExpression') {
    const forms = (n.elements as unknown[]).map(stringOf);
    return forms.length === 3 && forms.every((f) => f !== undefined) ? (forms as string[]) : undefined;
  }
  return stringOf(n);
};

export function pageTexts(
  root: string,
  files: readonly string[],
  known: (key: string) => boolean,
): { texts: PageText[]; unread: string[] } {
  const texts: PageText[] = [];
  const unread: string[] = [];
  for (const file of files) {
    const s = fs.readFileSync(path.join(root, file), 'utf8');
    const lineAt = (i: number) => s.slice(0, i).split('\n').length;
    if (file.endsWith('.html')) {
      html(s, (key, text, at) => {
        if (text === undefined) unread.push(`${file}:${lineAt(at)} ${key}`);
        else texts.push({ key, text, file, line: lineAt(at) });
      });
      continue;
    }
    const parsed = parseSync(file, s, { sourceType: 'script' });
    if (parsed.errors.length) throw new Error(`${file}: ${parsed.errors[0]?.message}`);
    /** The key literals already read with their text. */
    const read = new Set<unknown>();
    const pair = (key: unknown, text: unknown): void => {
      if (
        isNode(key) &&
        isNode(text) &&
        key.type === 'ConditionalExpression' &&
        text.type === 'ConditionalExpression' &&
        code(key.test) === code(text.test)
      ) {
        pair(key.consequent, text.consequent);
        pair(key.alternate, text.alternate);
        return;
      }
      const k = stringOf(key);
      if (k === undefined || !known(k)) return;
      const t = textOf(text);
      if (t === undefined) return; // stays unread
      read.add(key);
      texts.push({ key: k, text: t, file, line: lineAt((key as Node).start) });
    };
    const code = (n: unknown) => (isNode(n) ? s.slice(n.start, n.end) : '');
    const walk = (v: unknown, visit: (n: Node) => void): void => {
      if (Array.isArray(v)) for (const x of v) walk(x, visit);
      else if (isNode(v)) {
        visit(v);
        for (const x of Object.values(v)) if (x && typeof x === 'object') walk(x, visit);
      }
    };
    walk(parsed.program, (n) => {
      const list = n.type === 'CallExpression' ? n.arguments : n.type === 'ArrayExpression' ? n.elements : null;
      if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i++) pair(list[i], list[i + 1]);
      // I18n.n(key, n, forms): the number stands between the key and its text.
      if (n.type === 'CallExpression' && Array.isArray(list) && code(n.callee) === 'I18n.n') pair(list[0], list[2]);
      // A table row as an object: { key: 'dialogs.mobilnyy', name: 'Мобильный', … } (renderer/dialogs.js).
      if (n.type === 'ObjectExpression') {
        const field = (name: string) => (n.properties as Node[]).find((p) => code(p.key) === name)?.value;
        pair(field('key'), field('name'));
      }
    });
    walk(parsed.program, (n) => {
      const k = stringOf(n);
      if (k !== undefined && known(k) && !read.has(n)) unread.push(`${file}:${lineAt(n.start)} ${k}`);
    });
  }
  return { texts, unread };
}

/** The markup: the first direct text of a data-i18n element, trimmed, and the attribute beside data-i18n-<attribute>. */
function html(s: string, give: (key: string, text: string | undefined, at: number) => void): void {
  const body = s.replace(/<!--[\s\S]*?-->|<style>[\s\S]*?<\/style>/g, (c) => c.replace(/[^\n]/g, ' '));
  const plain = (t: string | undefined) => (t === undefined || t.includes('&') ? undefined : t); // no entity is decoded here
  for (const m of body.matchAll(/<[a-zA-Z][\w-]*((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>([^<]*)/g)) {
    const attrs = new Map([...(m[1] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2] ?? '']));
    for (const [name, key] of attrs) {
      if (name === 'data-i18n') give(key, plain((m[2] ?? '').trim() || undefined), m.index);
      else if (name?.startsWith('data-i18n-')) give(key, plain(attrs.get(name.slice('data-i18n-'.length))), m.index);
    }
  }
}
