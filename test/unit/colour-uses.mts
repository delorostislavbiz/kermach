// Which colour each rule of a style sheet gives to what: `selector { color: var(--text) }`, for colour-uses.test.mts.

/** No comments, one space, one way to write a string, a number and a colour. The spaces of a selector stay: they mean something. */
const plain = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll("'", '"')
    .replace(/\s+/g, ' ')
    .replace(/ ?, ?/g, ',')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .replace(/(^|[^\w.])\.(\d)/g, '$10.$2')
    .replace(/(\.\d*[1-9])0+(?!\d)/g, '$1')
    .replace(/#[\da-f]+\b/gi, (c) => c.toLowerCase());

/** Splits at `by`, not inside brackets and strings. */
const split = (text: string, by: string): string[] => {
  const parts = [''];
  let depth = 0;
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted) depth += c === '(' ? 1 : c === ')' ? -1 : 0;
    if (c === by && !quoted && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
};

/** A colour as it is written: a number, a function, a word. */
export const WRITTEN =
  /#[\da-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\((?:[^()]|\([^()]*\))*\)|\bcolor(?:-mix)?\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|(?<![\w-])(?:transparent|currentcolor|white|black|red|green|blue|gray|grey|orange|yellow|canvas|canvastext)(?![\w-])/gi;
export const VARIABLE = /var\(--[\w-]+(?:,(?:[^()]|\([^()]*\))*)?\)/g;
/** The properties that paint: a variable in them is a colour, or stands beside one. */
const PAINTS =
  /^(?:-webkit-)?(?:color|background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|box-shadow|text-shadow|text-decoration(?:-color)?|text-(?:fill|stroke)-color|text-stroke|column-rule(?:-color)?|fill|stroke|caret-color|accent-color|scrollbar-color|stop-color)$/;
/** A property whose value is a colour, or a variable of a sheet, which may be one. */
export const isPaint = (name: string): boolean => PAINTS.test(name) || name.startsWith('--');
/** These change the colour of what is drawn already, whatever the value is. */
const FADES = /^(?:opacity|filter|backdrop-filter|mix-blend-mode|color-scheme|forced-color-adjust)$/;
/** `none` and `0` take a paint away: with them the rule under it does not show. */
const NOTHING = /^(?:none|0|0px|unset|initial|inherit|revert)$/;

/** The colours of one declaration (`border: 1px solid var(--line)`), '' for none. */
export const usesOf = (declaration: string): string => {
  const at = declaration.indexOf(':');
  const name = declaration.slice(0, at).trim();
  const important = declaration.endsWith('!important') ? ' !important' : '';
  const value = declaration
    .slice(at + 1)
    .replace(/ ?!important$/, '')
    .trim();
  if (FADES.test(name)) return `${name}: ${value}${important}`;
  // An address is no colour, whatever stands in it.
  const text = value.replace(/url\((?:"[^"]*"|[^)]*)\)/g, '');
  // A variable of a sheet is a colour or not: only the names of the sizes and the fonts are known not to be.
  const paints = PAINTS.test(name) || (name.startsWith('--') && !/^var.--(font|fs|ease)-/.test(value));
  if (PAINTS.test(name) && NOTHING.test(text)) return `${name}: ${text}${important}`;
  const found: Array<[at: number, text: string]> = [];
  for (const m of text.matchAll(WRITTEN)) found.push([m.index, m[0]]);
  // A variable inside a colour that is written (`rgba(var(--muted-rgb),.2)`) is a part of it.
  if (paints)
    for (const m of text.matchAll(VARIABLE))
      if (!found.some(([from, t]) => m.index >= from && m.index < from + t.length)) found.push([m.index, m[0]]);
  if (!found.length) return '';
  const whole = found.filter(([from]) => !found.some(([a, t]) => a < from && from < a + t.length));
  const colours = whole.sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  return `${name}: ${colours.join(' ')}${important}`;
};

/** A line for each rule that says a colour, in the order of the sheet; the sizes and the fonts are not told. */
export const colourUses = (css: string): string[] => {
  const lines: string[] = [];
  const read = (text: string, around: string) => {
    let from = 0;
    for (let open = text.indexOf('{'); open >= 0; open = text.indexOf('{', from)) {
      let depth = 1;
      let end = open + 1;
      for (; end < text.length && depth > 0; end++) depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0;
      // What stands before a rule without brackets (`@import "a.css";`) is no part of its selector.
      const selector = split(text.slice(from, open), ';').at(-1) ?? '';
      const body = text.slice(open + 1, end - 1);
      from = end;
      if (body.includes('{')) {
        read(body, `${around}${selector} | `);
        continue;
      }
      const uses = split(body, ';').map(usesOf).filter(Boolean);
      if (uses.length) lines.push(`${around}${selector} { ${uses.join('; ')} }`);
    }
  };
  read(plain(css), '');
  return lines;
};
