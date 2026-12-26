// The texts the plugins' window parts (plugins/*/window.js) give with their translation calls. The parts run in the pages of
// the program, whose texts are English in the code; the Russian ones are plugins/translate/ru.json, and
// plugins/credits/i18n.ru.json for Credits, which has its own dictionaries. The scripts are parsed, not matched by a
// regular expression.
//
// What is read:
//   - `I18n.t`, `I18n.n` (also `w.I18n.t`) and the wrappers a file makes over them: `const T = (k, en, v) =>
//     I18n.t(`roadmap.${k}`, en, v)`. The text is every string inside the argument, so a choice of two texts too, but
//     not a word something is compared with (`key === 'cardInbox' ? …`);
//   - the constants such a call names in its text (`const OPEN = 'Open'`), those of the same file;
//   - the tables such a call takes its text from by a key (`EFFORT[e.key]`): the strings of the table's values. The
//     table is an object literal of the same file; its own keys are not read, they may be words of the data;
//   - the tables whose rows go into such a call through variables: a key and its text side by side in an array
//     (`['new', 'nt.new', 'new']`, and `['g', 'zel', 'green']` where the key is built from the word), and a row with the
//     field `key` (`{ key: 'what', en: 'what to do' }`).
// Not seen here: a text that comes from main in a variable, one that a variable gets in a later assignment or from a
// second variable or a table, and the `side.js` of automations and tasks, two window parts that keep their Russian texts
// in the code (D-093).
import fs from 'node:fs';
import path from 'node:path';
import { parseSync } from 'vite-plus';

interface Node {
  type: string;
  start: number;
  end: number;
  [field: string]: unknown;
}
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
const CYR = /[А-Яа-яЁёІіЇїЄєҐґ]/;

/** Each node under `n`, itself first. */
function* walk(n: unknown): Generator<Node> {
  if (Array.isArray(n)) for (const x of n) yield* walk(x);
  else if (n && typeof n === 'object') {
    if (isNode(n)) yield n;
    for (const [k, v] of Object.entries(n)) if (k !== 'type' && v && typeof v === 'object') yield* walk(v);
  }
}
const stringOf = (n: unknown): string | undefined => {
  if (!isNode(n)) return undefined;
  if (n.type === 'Literal' && typeof n['value'] === 'string') return n['value'];
  if (n.type === 'TemplateLiteral' && (n['expressions'] as Node[]).length === 0)
    return (n['quasis'] as { value: { cooked: string } }[])[0]?.value.cooked;
  return undefined;
};
/** The strings written inside an expression, without those it only compares with. */
const stringsIn = (n: unknown): string[] => {
  const all = [...walk(n)];
  const compared = new Set(
    all
      .filter((x) => x.type === 'BinaryExpression' && /^[!=]==?$/.test(String(x['operator'])))
      .flatMap((x) => [...walk(x)]),
  );
  return all.flatMap((x) => {
    if (compared.has(x)) return [];
    if (x.type === 'Literal' && typeof x['value'] === 'string') return [x['value']];
    return x.type === 'TemplateElement' ? [(x['value'] as { cooked: string }).cooked] : [];
  });
};
const nameOf = (n: unknown): string => (isNode(n) && n.type === 'Identifier' ? String(n['name']) : '');

/** The names whose value is, or may be, the value of an expression: not its conditions and not the arguments in it. */
const valuesOf = (n: unknown): Node[] => {
  if (!isNode(n)) return [];
  if (n.type === 'Identifier') return [n];
  if (n.type === 'ConditionalExpression') return [n['consequent'], n['alternate']].flatMap(valuesOf);
  if (n.type === 'LogicalExpression' || (n.type === 'BinaryExpression' && n['operator'] === '+'))
    return [n['left'], n['right']].flatMap(valuesOf);
  if (n.type === 'ParenthesizedExpression') return valuesOf(n['expression']);
  if (n.type === 'TemplateLiteral') return (n['expressions'] as unknown[]).flatMap(valuesOf);
  if (n.type === 'ArrayExpression') return (n['elements'] as unknown[]).flatMap(valuesOf);
  return [];
};
/** What a constant with a text is: the text, a choice of texts, the forms of a text. */
const CONSTANT = new Set([
  'Literal',
  'TemplateLiteral',
  'ConditionalExpression',
  'LogicalExpression',
  'BinaryExpression',
  'ArrayExpression',
]);

/** `t` or `n` for `I18n.t` and `w.I18n.n`. */
const engine = (callee: unknown): 't' | 'n' | undefined => {
  if (!isNode(callee) || callee.type !== 'MemberExpression') return undefined;
  const of = callee['object'];
  const owner = nameOf(of) || (isNode(of) && of.type === 'MemberExpression' ? nameOf(of['property']) : '');
  const name = nameOf(callee['property']);
  return owner === 'I18n' && (name === 't' || name === 'n') ? name : undefined;
};

export interface PartText {
  /** The whole key, with the prefix of the wrapper; '' for one built at run time. */
  key: string;
  /** What a key built at run time starts with: `roadmap.pnote.` of T(`pnote.${key}`); '' when nothing is known. */
  head?: string;
  /** The strings of the text. */
  texts: string[];
  file: string;
  line: number;
}

/** The files read: the window part of each plugin. */
export const partFiles = (root: string): string[] =>
  fs
    .readdirSync(path.join(root, 'plugins'))
    .map((p) => `plugins/${p}/window.js`)
    .filter((f) => fs.existsSync(path.join(root, f)))
    .sort();

export function partTexts(root: string, known: (key: string) => boolean): PartText[] {
  const out: PartText[] = [];
  for (const file of partFiles(root)) {
    const s = fs.readFileSync(path.join(root, file), 'utf8');
    const parsed = parseSync(file, s, { sourceType: 'script' });
    if (parsed.errors.length) throw new Error(`${file}: ${parsed.errors[0]?.message}`);
    const nodes = [...walk(parsed.program)];
    const add = (key: string, texts: string[], at: Node, head?: string) => {
      const line = s.slice(0, at.start).split('\n').length;
      out.push(head === undefined ? { key, texts, file, line } : { key, head, texts, file, line });
    };

    /** The object literals of the file, by the name of their variable. */
    const tables = nodes.filter(
      (n) => n.type === 'VariableDeclarator' && isNode(n['init']) && n['init'].type === 'ObjectExpression',
    );
    /** The rows of the tables the text of a call is taken from: those of `X` for `X[key]` and for `(X)[key]`, a cast. */
    const tableRows = (text: unknown): Node[] => {
      const names = [...walk(text)]
        .filter((x) => x.type === 'MemberExpression')
        .map(({ object: o }) => nameOf(isNode(o) && o.type === 'ParenthesizedExpression' ? o['expression'] : o));
      return tables
        .filter((n) => names.includes(nameOf(n['id'])))
        .flatMap((n) => (n['init'] as Node)['properties'] as Node[])
        .filter((p) => p.type === 'Property');
    };

    /** What declares a name, and where it is seen: a variable in its block, a parameter in its function. */
    const names: { name: string; init?: unknown; scope: Node }[] = [];
    const declare = (n: unknown, scope: Node): void => {
      if (Array.isArray(n)) for (const x of n) declare(x, scope);
      if (!n || typeof n !== 'object' || Array.isArray(n)) return;
      if (!isNode(n)) return declare(Object.values(n), scope);
      const own = /Function|^BlockStatement$|^For|^CatchClause$/.test(n.type) ? n : scope;
      if (/Function/.test(n.type)) for (const p of n['params'] as unknown[]) bind(p, own);
      if (n.type === 'VariableDeclarator') bind(n['id'], own, n['init']);
      for (const [k, v] of Object.entries(n)) if (k !== 'type') declare(v, own);
    };
    const bind = (id: unknown, scope: Node, init?: unknown): void => {
      if (nameOf(id)) names.push({ name: nameOf(id), init, scope });
      // The names of a pattern hide the outer ones; what they hold is not read.
      else for (const x of walk(id)) if (nameOf(x)) names.push({ name: nameOf(x), scope });
    };
    declare(parsed.program, parsed.program as unknown as Node);
    /** The strings of the constants a text names, each constant the nearest one with its name. */
    const named = (text: unknown): string[] =>
      valuesOf(text).flatMap((x) => {
        const near = names
          .filter((d) => d.name === nameOf(x) && d.scope.start <= x.start && x.end <= d.scope.end)
          .sort((d, e) => e.scope.start - d.scope.start)[0];
        return isNode(near?.init) && CONSTANT.has(near.init.type) ? stringsIn(near.init) : [];
      });

    // The wrappers: a named function that gives its own parameters to the engine. The parameter of the text may go
    // through a variable first (Credits takes its own dictionary before it).
    const prefixes = new Map<string, string>();
    for (const n of nodes) {
      const fn = n.type === 'VariableDeclarator' ? n['init'] : n.type === 'FunctionDeclaration' ? n : undefined;
      if (!isNode(fn) || !/Function/.test(fn.type)) continue;
      const params = (fn['params'] as unknown[]).map(nameOf);
      const key = params[0];
      if (!key || params.length < 2 || !nameOf(n['id'])) continue;
      const calls = [...walk(fn['body'])].filter((x) => x.type === 'CallExpression' && engine(x['callee']) === 't');
      if (calls.length !== 1) continue;
      const templates = [...walk(fn['body'])].filter(
        (x) =>
          x.type === 'TemplateLiteral' &&
          (x['expressions'] as Node[]).length === 1 &&
          nameOf((x['expressions'] as Node[])[0]) === key,
      );
      const plain = nameOf((calls[0]?.['arguments'] as unknown[])[0]) === key;
      if (templates.length !== 1 && !plain) continue;
      const head = (templates[0]?.['quasis'] as { value: { cooked: string } }[] | undefined)?.[0]?.value.cooked ?? '';
      prefixes.set(nameOf(n['id']), head);
    }
    const whole = (k: string): string | undefined =>
      known(k) ? k : [...prefixes.values()].map((p) => p + k).find((x) => known(x));
    /** The first words of the keys this file builds: `health.` of T(`health.${x}`). */
    const heads = nodes.flatMap((n) => {
      const first = n.type === 'CallExpression' && prefixes.has(nameOf(n['callee'])) && (n['arguments'] as Node[])[0];
      return first && first.type === 'TemplateLiteral'
        ? [(first['quasis'] as { value: { cooked: string } }[])[0]?.value.cooked ?? '']
        : [];
    });

    for (const n of nodes) {
      if (n.type === 'CallExpression') {
        const args = n['arguments'] as unknown[];
        const own = engine(n['callee']);
        const prefix = own ? '' : prefixes.get(nameOf(n['callee']));
        if (prefix === undefined) continue;
        const key = stringOf(args[0]);
        const text = args[own === 'n' ? 2 : 1];
        const first = args[0];
        const start =
          isNode(first) && first.type === 'TemplateLiteral'
            ? (first['quasis'] as { value: { cooked: string } }[])[0]?.value.cooked
            : '';
        const head = key === undefined ? prefix + (start ?? '') : undefined;
        add(key === undefined ? '' : prefix + key, [...stringsIn(text), ...named(text)], n, head);
        for (const row of tableRows(text)) add('', stringsIn(row['value']), row, head);
      } else if (n.type === 'ArrayExpression') {
        const row = n['elements'] as unknown[];
        for (const [i, x] of row.entries()) {
          const k = stringOf(x);
          const key =
            k === undefined ? undefined : ['', ...heads].map((h) => whole(h + k)).find((x) => x !== undefined);
          const text = stringOf(row[i + 1]);
          if (key !== undefined && text !== undefined) add(key, [text], n);
        }
      } else if (n.type === 'ObjectExpression') {
        const fields = (n['properties'] as Node[]).filter((p) => p.type === 'Property');
        const row = new Map(fields.map((p) => [nameOf(p['key']), stringOf(p['value'])]));
        if (row.get('key') === undefined) continue;
        for (const name of ['ru', 'en', 'text', 'name', 'hint', 'title'])
          if (row.get(name) !== undefined) add('', [row.get(name) as string], n);
      }
    }
  }
  return out;
}

/** The names of the languages, each in its own language: the English dictionary has them so too. */
const LANGUAGE_NAMES = new Set(['roadmap.pl.ru', 'roadmap.pl.uk']);
/** The file of the load flag: its name is Russian in every language. */
const FLAG_FILE = 'СТОП-НАГРУЗКА.txt';
/** The texts that are not English: those with a Cyrillic letter. */
export const notEnglish = (all: readonly PartText[]): string[] =>
  all
    .filter((x) => !LANGUAGE_NAMES.has(x.key) && x.texts.some((t) => CYR.test(t.replaceAll(FLAG_FILE, ''))))
    .map((x) => `${x.file}:${x.line} ${x.key} «${x.texts.join('|')}»`);

/** The keys of the texts written beside a key built at run time: those with the same start and the same English text. */
export const keysOfTexts = (
  all: readonly PartText[],
  en: Record<string, string | string[]>,
): { unknown: string[]; keys: string[] } => {
  const unknown = new Set<string>();
  const keys = new Set<string>();
  for (const { head, texts, file, line } of all) {
    if (head === undefined) continue;
    const group = Object.keys(en).filter((k) => k.startsWith(head));
    for (const text of texts.filter(Boolean)) {
      const same = group.filter((k) => [en[k]].flat().includes(text));
      if (!same.length) unknown.add(`${file}:${line} ${head} «${text}»`);
      for (const k of same) keys.add(k);
    }
  }
  return { unknown: [...unknown], keys: [...keys] };
};
