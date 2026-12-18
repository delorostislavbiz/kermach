// The journal lines of the project window: the legacy ones (`t.log(...)` of renderer/project-page.js) and every Russian
// text of the new page's code (renderer/next/src), read by test/unit/renderer-project-page.test.mts. The code is parsed,
// not matched by a regular expression. A text is compared with what stands in place of each substitution taken out:
// `плагин ${id}: ${e}` is «плагин {}: {}». The words inside a substitution (`${ok ? 'да' : 'НЕТ'}`) are part of it.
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

/** A literal with its substitutions as «{}», or null when the node is no string. */
const textOf = (n: Node): string | null => {
  if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n.type === 'TemplateLiteral')
    return (n.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('{}');
  return null;
};
const lineAt = (s: string, at: number) => s.slice(0, at).split('\n').length;

/** Calls `visit` for each node; a node `visit` answers `false` to is not entered. */
const walk = (v: unknown, visit: (n: Node) => boolean | void): void => {
  if (Array.isArray(v)) for (const x of v) walk(x, visit);
  else if (isNode(v)) {
    if (visit(v) === false) return;
    for (const x of Object.values(v)) if (x && typeof x === 'object') walk(x, visit);
  }
};

export interface Legacy {
  line: number;
  /** null: the argument is no literal (the terminal's own lines, `t.log(m)`). */
  text: string | null;
}

/** Every call `t.log(...)` of the legacy project page, in the order of the file. */
export function legacyLines(root: string, file = 'renderer/project-page.js'): Legacy[] {
  const s = fs.readFileSync(path.join(root, file), 'utf8');
  const out: Legacy[] = [];
  walk(parseSync(file, s, { sourceType: 'script' }).program, (n) => {
    const callee = n.type === 'CallExpression' ? (n.callee as Node) : null;
    if (
      callee?.type === 'MemberExpression' &&
      (callee.object as Node).type === 'Identifier' &&
      (callee.object as { name: string }).name === 't' &&
      (callee.property as { name?: string }).name === 'log'
    ) {
      const arg = (n.arguments as Node[])[0];
      out.push({ line: lineAt(s, n.start), text: arg ? textOf(arg) : null });
    }
  });
  return out;
}

export interface Found {
  file: string;
  line: number;
  text: string;
}

const RUSSIAN = /[А-яЁё]/;
/** Every text with a Russian letter in the code of `dir`, outside comments; the literals inside a substitution of such a text are part of it. */
export function russianTexts(root: string, dir: string, skip: (file: string) => boolean): Found[] {
  const out: Found[] = [];
  const files = (d: string): string[] =>
    fs
      .readdirSync(path.join(root, d), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  for (const file of files(dir).filter((f) => /\.tsx?$/.test(f) && !skip(f))) {
    const s = fs.readFileSync(path.join(root, file), 'utf8');
    walk(parseSync(file, s, { sourceType: 'module' }).program, (n) => {
      const text = textOf(n);
      if (text === null) return;
      if (!RUSSIAN.test(text)) return;
      out.push({ file, line: lineAt(s, n.start), text });
      return false;
    });
  }
  return out;
}
