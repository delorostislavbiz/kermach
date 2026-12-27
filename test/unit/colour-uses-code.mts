// Which colours the code of a page gives, and to what: `mateMarks | style | color: #ECA855`, for colour-uses.test.mts.
// The code is parsed, so a comment (`#262`) is never a colour. A line has the declaration of the module the colour is in, the
// nearest name (a key, a constant, a call), and the colour. No line numbers: moved code keeps its lines.
import { parseSync } from 'vite-plus';
import { colourUses, isPaint, usesOf, VARIABLE, WRITTEN } from './colour-uses.mts';

type Node = { type: string; start: number; end: number } & Record<string, unknown>;
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
const childrenOf = (n: Node): Node[] => Object.values(n).flat().filter(isNode);

/** The words of the theme: its colours (`accent`) and the variables of the sheets (`--accent`). */
export interface ThemeWords {
  readonly names: ReadonlySet<string>;
  readonly variables: ReadonlySet<string>;
}

/** The helpers that take the name of a colour of the theme (shared/look.ts, shared/states.ts, renderer/theme.js). */
const TONES = /^(?:color|colorOf|toneOf|tinted|stateColor|stateShapes|stateIcon)$/;
/** What a canvas paints with. */
const CANVAS = /^(?:fillStyle|strokeStyle|shadowColor)$/;
/** A colour that is a word (`red`) is one only as the value of a paint: a text of the program may have the word. */
const IS_WORD = /^[a-z]+$/i;
/** The variables of the sheets that are no colour. */
const NO_COLOUR = /^var\(--(?:font|fs|ease|mono|pane-pad|r)\b/;
const paints = (name: string): boolean =>
  CANVAS.test(name) ||
  (!!name && isPaint(name.startsWith('--') ? name : name.replace(/[A-Z]/g, (c) => `-${c}`.toLowerCase())));

/** The name a node gives to what is in it. */
const nameOf = (n: Node | undefined): string => {
  if (!n) return '';
  if (n.type === 'Identifier' || n.type === 'PrivateIdentifier') return String(n['name']);
  if (n.type === 'Literal') return String(n['value']);
  if (n.type === 'MemberExpression') return nameOf(n['property'] as Node);
  return '';
};

export const codeColours = (file: string, code: string, theme: ThemeWords): string[] => {
  const { program, errors } = parseSync(file, code);
  if (errors.length) throw new Error(`${file}: ${errors[0]!.message}`);
  const lines: string[] = [];
  /** In a file that never asks the sheets for a variable, `--title` is an option of a command. */
  const asksSheets = /getPropertyValue|setProperty|getComputedStyle/.test(code);
  const tell = (top: string, near: string, what: string) =>
    lines.push([top, near === top ? '' : near, what].filter(Boolean).join(' | '));
  const source = (n: Node): string => code.slice(n.start, n.end).replace(/\s+/g, ' ').replaceAll("'", '"').trim();

  /** The text of a literal, a template or a sum of them; what is worked out at run time is `$(source)`. */
  const textOf = (n: Node): string | null => {
    if (n.type === 'Literal') return typeof n['value'] === 'string' ? n['value'] : null;
    // A bracket or a quote of the source would be taken for one of the text.
    const hole = (e: Node) => (/["`{};<>]/.test(source(e)) ? '$()' : `$(${source(e)})`);
    if (n.type === 'TemplateLiteral') {
      const holes = n['expressions'] as Node[];
      return (n['quasis'] as Node[])
        .map((q, i) => (q['value'] as { cooked: string }).cooked + (holes[i] ? hole(holes[i]) : ''))
        .join('');
    }
    if (n.type === 'BinaryExpression' && n['operator'] === '+') {
      const [a, b] = [n['left'] as Node, n['right'] as Node];
      const [ta, tb] = [textOf(a), textOf(b)];
      return ta === null && tb === null ? null : (ta ?? hole(a)) + (tb ?? hole(b));
    }
    return null;
  };
  /** The parts of such a text that are code of their own. */
  const holesOf = (n: Node): Node[] =>
    n.type === 'TemplateLiteral'
      ? (n['expressions'] as Node[])
      : n.type === 'BinaryExpression'
        ? [n['left'] as Node, n['right'] as Node].flatMap((e) => (textOf(e) === null ? [e] : holesOf(e)))
        : [];

  const read = (text: string, top: string, near: string) => {
    if (asksSheets && theme.variables.has(text)) return tell(top, near, text);
    // A sheet that the code writes.
    if (/\{[^{}]*:[^{}]*\}/.test(text) && !text.includes('</')) {
      for (const line of colourUses(text)) tell(top, near, line);
      return;
    }
    // The attributes of a drawing, the declarations of a `style`, and a colour that stands alone.
    const declared = (all: string, name: string, value: string): string => {
      // A size, a sentence (`color: один из …`) and an option of a command (`--before: …`) are none.
      const known = !name.startsWith('--') || theme.variables.has(name) || code.includes(`var(${name}`);
      if (!isPaint(name) || !known || !value.trim() || (name.startsWith('--') && value.includes('px'))) return all;
      if (/[а-яё]/i.test(value)) return all;
      const use = value.includes('$(') ? `${name}: ${value.trim()}` : usesOf(`${name}: ${value.trim()}`);
      if (use) tell(top, near, use);
      return use ? ' ' : all;
    };
    const rest = text
      .replace(/(?<![\w-])(fill|stroke|stop-color)=["']([^"']*)/g, declared)
      .replace(
        /(?<![\w-])(--[\w-]+|[a-z][a-z-]*)\s*:\s*((?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|[^;"'<>{}()])*)/g,
        declared,
      );
    const found = [...rest.matchAll(WRITTEN), ...rest.matchAll(VARIABLE)];
    // Not the fallback of a variable once more, and not a function of the code by the name `lab`.
    const alone = found.filter(
      (m) => !found.some((o) => o !== m && o.index <= m.index && m.index + m[0].length <= o.index + o[0].length),
    );
    for (const m of alone.filter((o) => !/^(?:lab|lch|color)\(\$/.test(o[0])))
      if (IS_WORD.test(m[0]) ? rest.trim() === m[0] && paints(near) : !NO_COLOUR.test(m[0])) tell(top, near, m[0]);
  };

  /** What a helper is asked for: the words among its own arguments, not those of a function in them. */
  const asked = (n: Node): string[] => {
    if (/Function/.test(n.type)) return [];
    const text = textOf(n);
    return text === null ? childrenOf(n).flatMap(asked) : [text];
  };

  const walk = (n: Node, top: string, near: string): void => {
    // A type says nothing; `x as T`, `x satisfies T` and `x!` have an expression in them.
    if (/^TS|^Import/.test(n.type) && !/^TS(?:As|Satisfies|NonNull)/.test(n.type)) return;
    const text = textOf(n);
    if (text !== null) {
      read(text, top, near);
      for (const e of holesOf(n)) walk(e, top, near);
      return;
    }
    if (n.type === 'VariableDeclarator' || /^(?:Function|Class)Declaration$/.test(n.type)) {
      const name = nameOf(n['id'] as Node);
      for (const c of childrenOf(n)) walk(c, top || name, n.type === 'VariableDeclarator' ? name : near);
      return;
    }
    if (n.type === 'Property' || n.type === 'PropertyDefinition') {
      const [key, value] = [nameOf(n['key'] as Node), n['value'] as Node | null];
      if (!value) return;
      // In `.style({…})` the value of a paint, whatever gives it: `background: p.color`.
      if (near === 'style' && paints(key) && textOf(value) === null) return tell(top, near, `${key}: ${source(value)}`);
      // Which colour of the theme a state or another colour takes: `role: ['danger']`, `menu: 'input'`.
      const list = value.type === 'ArrayExpression';
      const words = (list ? (value['elements'] as Node[]) : [value]).map((e) => textOf(e) ?? '');
      if ((key === 'role' ? list : top === 'FALLBACK') && words.length && words.every((w) => theme.names.has(w)))
        tell(top, key, words.join(', '));
      return walk(value, top, key);
    }
    if (n.type === 'AssignmentExpression') {
      const [left, value] = [n['left'] as Node, n['right'] as Node];
      const name = nameOf(left);
      // `x.style.color = …`, `canvas.fillStyle = …`: the value, whatever gives it.
      const styled = left.type === 'MemberExpression' && nameOf(left['object'] as Node) === 'style' && paints(name);
      if ((styled || CANVAS.test(name)) && textOf(value) === null) return tell(top, '', `${name} = ${source(value)}`);
      return walk(value, top, name || near);
    }
    if (n.type === 'CallExpression') {
      const args = n['arguments'] as Node[];
      const name = nameOf(n['callee'] as Node);
      const texts = args.map((a) => textOf(a) ?? '');
      if (TONES.test(name)) {
        const words = args.flatMap(asked);
        if (words.length) tell(top, near, `${name}(${words.join(', ')})`);
        return;
      }
      walk(n['callee'] as Node, top, near);
      if (name === 'style') {
        for (const a of args) walk(a, top, name);
        return;
      }
      if (/^(?:attr|setAttribute|setProperty)$/.test(name) && args.length === 2 && texts[0]) {
        if (theme.variables.has(texts[0])) read(texts[0], top, near);
        return walk(args[1]!, top, texts[0]);
      }
      // A helper of the file that takes a colour; a name of a colour beside it is what the theme gives instead.
      const spoken = texts.some((t) => /^#[\da-f]{3,8}$/i.test(t));
      if (spoken)
        tell(top, near, `${name}(${texts.filter((t) => theme.names.has(t) || t.startsWith('#')).join(', ')})`);
      for (const [i, a] of args.entries()) if (!spoken || !texts[i]) walk(a, top, near);
      return;
    }
    for (const c of childrenOf(n)) walk(c, top, near);
  };
  for (const n of program.body as unknown as Node[]) walk(n, '', '');
  return lines;
};
