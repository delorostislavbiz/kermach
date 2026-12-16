// The drawings of the program as elements of a view. They are kept as markup (icons-data.ts, states.ts, the own icons after
// cleanSvg), and effect/ui has no way to put markup into a view, so the markup is read into nodes once. Only what our
// drawings are made of is read: shapes and groups with quoted attributes, no text and no entities.
// test/unit/renderer-icons.test.mts checks that every drawing comes out the same, attribute by attribute.
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

export type SvgNode = {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: readonly SvgNode[];
};

const read = new Map<string, readonly SvgNode[]>();
/** The own icons are the user's and there are few of them, but a state's drawing has a colour inside. */
const KEEP = 500;

/** The nodes of a piece of svg markup. */
export const nodesOf = (markup: string): readonly SvgNode[] => {
  const had = read.get(markup);
  if (had) return had;
  type Open = { readonly tag: string; readonly attrs: Record<string, string>; readonly children: Open[] };
  const top: Open[] = [];
  const open: Open[] = [];
  for (const m of markup.matchAll(/<(\/?)([a-zA-Z]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) {
      open.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1] as string] = a[2] as string;
    const node: Open = { tag: m[2] as string, attrs, children: [] };
    (open.at(-1)?.children ?? top).push(node);
    if (!m[4]) open.push(node);
  }
  if (read.size >= KEEP) read.clear();
  read.set(markup, top);
  return top;
};

/** The shapes of a piece of markup, for the children of an `h.svg`. */
export const drawing = <M>(h: Html.H<M>, markup: string) => {
  const draw = (node: SvgNode): View.ContainerBuilder<M> =>
    h
      .el(node.tag)
      .attrs(node.attrs)
      .children(...node.children.map(draw));
  return nodesOf(markup).map(draw);
};
