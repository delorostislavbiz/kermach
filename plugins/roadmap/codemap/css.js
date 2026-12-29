// @ts-check
// CSS in the code map: where classes, ids and variables are declared; where they stand in HTML is found by html.js, which also reads <style> by this file. A name is kept with its sign (.btn, #main, --accent), so it is never taken
// for a name of the code, and links.js does not see style sheets at all.
// The grammar alone is not enough. On ordinary sheets it loses what stands after a value with braces (--x: { … }), an empty value, a filter of old browsers
// or a condition of @container, does not know letters that are not Latin, and takes a brace inside a string for a rule. So the sheet is cut into
// statements here (cut), and the grammar reads what it is good at: selectors, one by one. It says whether a rule is about the class or only mentions it.
// A selector that it does not understand still gives its names.
// Not looked at: which script uses a class, names inside [class~="btn"], Sass and Less.
'use strict';

/** Selectors of the rules; selectorsOf looks into the nodes itself. */
const QUERY = '(selectors) @selectors';
/** There are no calls in a style sheet. */
const CALLS = '';

/** A selector longer than this is cut in the map. */
const SIG_MAX = 120;
/** A line longer than this with PACKED_RULES rules or more was written by a program that compresses sheets. An animation in one line is shorter. */
const PACKED_LINE = 1000;
const PACKED_RULES = 20;

/** Comments, strings, addresses without quotes, escaped characters, letters that are not Latin, and the brackets of an HTML comment. */
const ODD = /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?|\burl\(\s*(?!["'\s])(?:[^)\\\n]|\\.)*\)?|\\(?:[0-9a-f]{1,6}(?:\r\n|[ \t\n\r\f])?|[^\n\r\f0-9a-f])|[^\0-\x7f]+|<!--|(?<![\w-])-->/gi;
const COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/g;
/** A class or an id in a selector, after plain. A name does not start with a digit: .5em is a number. */
const NAME = /[.#](?:--|-?[a-z_])[\w-]*/gi;
/** What the grammar reads in a selector without an error; another one would spoil the reading of the next ones too. */
const READABLE = /^[\w\s.#:*>+~|,()[\]="^$-]*$/;
/** A selector longer than this is not given to the grammar: it is slow on many brackets inside brackets, and its names are found without it. */
const HEAD_MAX = 2000;
/** Nodes that join two parts of a selector: the rule is about the last part. */
const JOINS = new Set(['descendant_selector', 'child_selector', 'sibling_selector', 'adjacent_sibling_selector', 'namespace_selector']);

/**
 * The sheet with everything odd covered by plain characters, of the same length: a place in it is the same place in the text. Lines of comments stay lines.
 * After it a brace, a semicolon, a comma or a dot is always what it looks like.
 * @param {string} text
 */
const plain = (text) => text.replace(ODD, (m, /** @type {number} */ at) => {
  const c = m[0];
  if (c === '"' || c === "'") return m.length > 1 ? `"${'x'.repeat(m.length - 2)}"` : ' ';
  if (c === '/' || c === '<' || c === '-') return m.replace(/[^\n]/g, ' ');
  return c === '\ufeff' && at === 0 ? ` ${'a'.repeat(m.length - 1)}` : 'a'.repeat(m.length);
});

/** A name as HTML and scripts write it: md\:flex is md:flex. @param {string} s */
const unescape = (s) => s.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|([\s\S]))/gi, (_, hex, c) => {
  if (!hex) return c;
  const n = parseInt(hex, 16);
  return n && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
});

/** Text of the sheet in one line, without comments; the beginning is enough, only SIG_MAX of it is kept. @param {string} s */
const flat = (s) => s.slice(0, 20 * SIG_MAX).replace(COMMENT, ' ').replace(/\s+/g, ' ').trim();

/**
 * Is the sheet compressed, whatever its name is: most of it stands in long lines of many rules. All its declarations would have one line number.
 * @param {string} p the sheet after plain
 */
function isPacked(p) {
  let packed = 0;
  let all = 0;
  for (const l of p.split('\n')) {
    const line = l.trim(); // a comment is blank here: it is not text of the sheet
    all += line.length;
    if (line.length > PACKED_LINE && line.split('{').length > PACKED_RULES) packed += line.length;
  }
  return packed * 2 > all;
}

/**
 * @typedef {{ at: number, head: string, end: number }} Rule at: where its selector starts; head: the selector after plain; end: the closing brace
 * @typedef {{ at: number, name: number, end: number, value: number }} Var at: the name; name: its end; value: where the value starts (0 for @property); end: the end of the value
 */

/**
 * The selectors of an at-rule, of the same length: `@scope (.card) to (.content)` as a list, and the old writing of nested rules, `@nest .card &`.
 * Other at-rules have none: a dot there is a number or a name of a layer.
 * @param {string} head
 */
function headOf(head) {
  if (/^@(?:nest|at-root)\s/i.test(head)) return head.replace(/^@[\w-]+/, (m) => ' '.repeat(m.length));
  if (!/^@scope\s*\(/i.test(head)) return '';
  const s = head.replace(/^@scope/i, (m) => ' '.repeat(m.length)).replace(/\)\s*to\s*\(/i, (m) => ','.padEnd(m.length));
  const from = s.indexOf('(');
  const to = s.lastIndexOf(')');
  return s.split('').map((c, i) => ((i === from || i === to) ? ' ' : c)).join('');
}

/**
 * The rules and the variables of a sheet. A statement ends with a brace or a semicolon: with "{" it is a rule or an at-rule, otherwise a declaration.
 * A variable is told by its name: its value may have braces of its own.
 * @param {string} p the sheet after plain @returns {{ rules: Rule[], vars: Var[] }}
 */
function cut(p) {
  /** @type {Rule[]} */
  const rules = [];
  /** @type {Var[]} */
  const vars = [];
  /** Blocks that are open now; null is a block that is not a rule with names. @type {(Rule | null)[]} */
  const open = [];
  const mark = /[{};]/g;
  const custom = /--[\w-]+(?=\s*:)/y;
  const blank = /[\s;]*/y;
  /** The next brace or semicolon from a place; the end of the sheet when there is none. @param {number} from */
  const next = (from) => { mark.lastIndex = from; const m = mark.exec(p); return m ? m.index : p.length; };
  let i = 0;
  while (i < p.length) {
    blank.lastIndex = i;
    blank.exec(p);
    i = blank.lastIndex;
    if (i >= p.length) break;
    if (p[i] === '}') {
      const rule = open.pop();
      if (rule) rule.end = i;
      i++;
      continue;
    }
    custom.lastIndex = i;
    const v = custom.exec(p);
    if (v) {
      const name = i + v[0].length;
      const value = p.indexOf(':', name) + 1;
      let end = next(value);
      for (let deep = 0; end < p.length && (deep || p[end] === '{'); end = next(end + 1)) deep += p[end] === '{' ? 1 : p[end] === '}' ? -1 : 0;
      // Outside every block it is not a declaration.
      if (open.length) vars.push({ at: i, name, value, end });
      i = end;
      continue;
    }
    const end = next(i);
    if (p[end] === '{') {
      let head = p.slice(i, end);
      if (head[0] === '@') {
        const prop = /^@property\s+(?=--[\w-])/i.exec(head);
        if (prop) { const at = i + prop[0].length; vars.push({ at, name: at + (/^[\w-]+/.exec(p.slice(at, end)) || [''])[0].length, value: 0, end: at }); }
        head = headOf(head);
      }
      const rule = head.search(NAME) < 0 ? null : { at: i, head, end: p.length };
      if (rule) rules.push(rule);
      open.push(rule);
    }
    i = p[end] === '}' ? end : end + 1;
  }
  return { rules, vars };
}

/**
 * What the grammar says of the names of all rules: the place of a name in the list of selectors → is the rule about it (true) or only mentions it.
 * @param {any} ps the parser from openParser @param {string} list @returns {Map<number, boolean>}
 */
function selectorsOf(ps, list) {
  /** @type {Map<number, boolean>} */
  const out = new Map();
  const r = ps.parse('css', list);
  try {
    /** @param {any} n @param {boolean} about */
    const walk = (n, about) => {
      if (n.type === 'class_name' || n.type === 'id_name') { out.set(n.startIndex - 1, about); return; }
      const kids = n.namedChildren;
      const join = JOINS.has(n.type);
      kids.forEach((/** @type {any} */ k, /** @type {number} */ i) => walk(k, about && k.type !== 'arguments' && (!join || i === kids.length - 1)));
    };
    for (const m of r.matches) walk(m.captures[0].node, true);
  } finally { r.done(); }
  return out;
}

/** What gives the line of a place in a text, from one. @param {string} text */
function liner(text) {
  /** Where the lines start. */
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return Object.assign((/** @type {number} */ at) => {
    let a = 0;
    let b = starts.length;
    while (b - a > 1) { const m = (a + b) >> 1; if (starts[m] <= at) a = m; else b = m; }
    return a + 1;
  }, { starts });
}

/**
 * The declarations of one sheet, in the form of index.js extract. start is the line of the name itself, end the last line of its rule. A rule that has the name
 * twice gives it once. broken: a name is not in UTF-8, so it is lost, and the sheet is named in the answers. w is how close the rule is: none is a rule of this name alone, 1 is about it with something else (.card .btn, .btn:hover), 2 only mentions it (.btn .icon, :not(.btn)).
 * @param {any} ps the parser from openParser @param {string} text
 */
function extract(ps, text) {
  // UTF-16 read as UTF-8: with a byte order mark or without it. The file is named among the ones that could not be read, not taken as an empty one.
  if (/^(?:\ufffd\ufffd|[^\0]?\0)/.test(text)) throw new Error('not UTF-8');
  const none = { ns: /** @type {string[]} */ ([]), broken: false, calls: /** @type {any[][]} */ ([]), imports: /** @type {string[][]} */ ([]) };
  const p = plain(text);
  if (isPacked(p)) return { symbols: [], ...none, packed: true };
  const { rules, vars } = cut(p);

  const lineOf = liner(text);
  /** @type {{ id: string, kind: string, name: string, q: string, start: number, end: number, sig: string, w?: number }[]} */
  const symbols = [];
  /** A name with letters that could not be read: in an old encoding all of them look the same. */
  let broken = false;
  const lost = (/** @type {string} */ raw) => { const yes = raw.includes('\ufffd'); if (yes) broken = true; return yes; };
  /** @param {string} kind @param {string} name @param {number} at @param {number} end @param {string} sig @param {number} [w] */
  const add = (kind, name, at, end, sig, w) => {
    const start = lineOf(at);
    symbols.push({ id: `${start}:${at - lineOf.starts[start - 1] + 1}`, kind, name, q: name, start, end: Math.max(start, lineOf(end)), sig: sig.slice(0, SIG_MAX), ...(w ? { w } : {}) });
  };

  // One rule on a line, with nothing in it: an error in one selector does not reach the next. & is the rule around, for the grammar it is an element.
  let list = '';
  const placed = rules.map((r) => {
    if (r.head.length > HEAD_MAX || !READABLE.test(r.head.replace(/&/g, '*'))) return -1;
    const at = list.length;
    list += `${r.head.replace(/&/g, '*').replace(/^\s*[>+~]/, (m) => ' '.repeat(m.length))}{}\n`;
    return at;
  });
  const about = selectorsOf(ps, list);

  rules.forEach((r, k) => {
    /** The best place of each name in the rule. @type {Map<string, { at: number, w: number, sig: string }>} */
    const best = new Map();
    const head = r.head.replace(/\[[^\]]*\]/g, (m) => ' '.repeat(m.length));
    // The selectors of a list are divided by commas that are not in brackets.
    const ends = [];
    let deep = 0;
    for (let i = 0; i < head.length; i++) {
      const c = head[i];
      if (c === '(') deep++; else if (c === ')') deep = Math.max(0, deep - 1); else if (c === ',' && !deep) ends.push(i);
    }
    ends.push(head.length);
    let one = 0;
    for (const m of head.matchAll(NAME)) {
      while (ends[one] < m.index) one++;
      const from = one ? ends[one - 1] + 1 : 0;
      const raw = text.slice(r.at + m.index, r.at + m.index + m[0].length);
      if (lost(raw)) continue;
      const name = m[0][0] + unescape(raw.slice(1));
      const alone = r.head.slice(from, ends[one]).trim() === m[0];
      const w = alone ? 0 : placed[k] >= 0 && about.get(placed[k] + m.index) === false ? 2 : 1;
      const was = best.get(name);
      if (!was || w < was.w) best.set(name, { at: r.at + m.index, w, sig: alone ? raw : flat(text.slice(r.at + from, r.at + ends[one])) });
    }
    for (const [name, b] of best) add(name[0] === '#' ? 'css-id' : 'css-class', name, b.at, r.end, b.sig, b.w);
  });
  for (const v of vars) {
    if (lost(text.slice(v.at, v.name))) continue;
    const name = `--${unescape(text.slice(v.at + 2, v.name))}`;
    const end = v.value + p.slice(v.value, v.end).trimEnd().length;
    const value = v.value ? flat(text.slice(v.value, end)) : '';
    add('css-var', name, v.at, v.value ? end - 1 : v.end, v.value ? `${name}${value ? `: ${value}` : ''}` : `@property ${name}`);
  }
  symbols.sort((a, b) => a.start - b.start || b.end - a.end);
  return { symbols, ...none, broken };
}

/** Is it a record of a style sheet. @param {{ lang: string }} rec */
const isSheet = (rec) => rec.lang === 'css';
/** The same by the path, where the record is not read. @param {string} file */
const isSheetPath = (file) => /\.css$/i.test(file);
/** Is a name asked about with the sign of CSS: .btn, #main, --accent. @param {string} asked */
const isSigned = (asked) => /^(?:[.#]|--)[^\s]/.test(asked);

/**
 * Declarations by name: with its sign or without it, also as a sheet writes it (md\:flex). The rules of the name itself are first. A page has them in its <style>.
 * @param {any[]} files map files @param {string} asked @returns {(import('./links').Sym & { w?: number })[]}
 */
function find(files, asked) {
  const name = unescape(asked);
  const names = new Set(isSigned(name) ? [name] : [`.${name}`, `#${name}`, `--${name}`]);
  return files.filter((rec) => isSheet(rec) || rec.lang === 'html').flatMap((rec) => rec.symbols.filter((/** @type {any} */ s) => names.has(s.name)).map((/** @type {any} */ s) => ({ file: rec.file, ...s })))
    .sort((a, b) => (a.w || 0) - (b.w || 0));
}

/** What an answer line says of a declaration besides its name: the selector, the value; '' when that is the name itself. @param {{ name: string, sig: string }} s */
const detail = (s) => (s.sig === s.name ? '' : s.sig.startsWith(`${s.name}: `) ? s.sig.slice(s.name.length + 2) : s.sig);

/** Why a file is not in the map, by the list of the map header it stands in. @type {[string, string][]} */
const REASONS = [['big', 'больше 1 МБ'], ['slow', 'разбирается слишком долго'], ['minified', 'сжатый'], ['links', 'ссылка'], ['failed', 'не удалось разобрать']];
/**
 * Files of one kind that the map does not have, or has without some of their names, with the reason.
 * The header may come from another version or from a foreign repository.
 * @param {any} head the map header @param {any[]} files map files of this kind @param {(file: string) => boolean} fits @param {(file: string) => boolean} ofKind @returns {{ file: string, why: string }[]}
 */
function absent(head, files, fits, ofKind) {
  const skipped = head && head.skipped || {};
  return [
    ...REASONS.flatMap(([key, why]) => (Array.isArray(skipped[key]) ? skipped[key] : []).filter((/** @type {any} */ f) => typeof f === 'string' && ofKind(f)).map((/** @type {string} */ file) => ({ file, why }))),
    ...files.filter((r) => r.packed).map((r) => ({ file: r.file, why: 'сжатый' })),
    ...files.filter((r) => r.tight).map((r) => ({ file: r.file, why: 'сжатый <style>' })),
    ...files.filter((r) => r.broken).map((r) => ({ file: r.file, why: 'не в UTF-8, часть имён не прочитана' })),
  ].filter((x) => fits(x.file)).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/**
 * Style sheets that the map does not have, or not whole: an answer names them, or a class of such a sheet would look like one that is declared nowhere.
 * @param {any} head the map header @param {any[]} files map files @param {(file: string) => boolean} fits
 */
const missing = (head, files, fits) => absent(head, files.filter(isSheet), fits, isSheetPath);

module.exports = { QUERY, CALLS, extract, liner, unescape, isSheet, isSheetPath, isSigned, find, detail, absent, missing };
