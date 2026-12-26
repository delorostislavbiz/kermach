// The journal lines of the project window: every Russian text of the page's code (renderer/next/src), read by test/unit/renderer-project-page.test.mts. The code is parsed,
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
