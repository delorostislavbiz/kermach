// @ts-check
// HTML in the code map: where classes and ids stand, so that a name of CSS is answered with its rules and with its places in pages.
// A page has thousands of such places, so they are not declarations: the record of a file keeps `uses`, a name with its sign and its lines, and links.js,
// top and the count of declarations do not see them. The rules of <style> inside a page are declarations, as in a style sheet (css.js).
// The grammar tells what is a comment, a script, a style or the text of a <textarea>. The attributes are read here (tagsOf), by the rules of browsers:
// the grammar loses them in a tag with a quote inside a value (alt="socks "BEST" 40") or with something else that is not HTML.
// Pages are often templates (Jinja, Handlebars, PHP, ERB): a tag of a template is covered before the parsing, and a name that it is a part of is not taken.
// Not looked at: classes that a script puts, attributes of frameworks (:class, [ngClass]), functions of scripts inside pages (`scripts` marks such pages).
'use strict';

const css = require('./css');

const QUERY = `
(comment) @text
(raw_text) @raw
(element (start_tag (tag_name) @name) (#match? @name "^([tT][eE][xX][tT][aA][rR][eE][aA]|[tT][iI][tT][lL][eE])$")) @plain
`;
/** There are no calls in a page. */
const CALLS = '';

/** Tags of templates by how they open; `${` is of templates in scripts. A comment of Handlebars may have braces inside. <?xml … > is not of PHP. */
const OPEN = /\{\{!--|\{\{|\{%|\{#|<%|<\?(?!xml)|\$\{/;
/** What has only a text inside, by how it opens: a tag of a template that begins there ends there. */
const TEXT = /<!--|<(?:script|style|textarea|title)(?=[\s/>])/;
/** The two together, in the order of the page, and the second alone. */
const SIGNS = new RegExp(`${OPEN.source}|${TEXT.source}`, 'gi');
const TEXTS = new RegExp(TEXT.source, 'gi');
/** @type {Record<string, string>} */
const CLOSE = { '{{!--': '--}}', '{{': '}}', '{%': '%}', '{#': '#}', '<%': '%>', '<?': '?>', '${': '}' };
/** Words of a tag that chooses or repeats a part of the page and puts no text of its own. */
const CHOICE = /^(?:if|ifchanged|unless|elif|elsif|elseif|else|end\w*|for|foreach|each|range|with|case|when|switch|block|define|set|assign|macro|autoescape|spaceless)\b/i;

/**
 * A tag of a template. kind: "out" puts a text, "choice" chooses or repeats what stands after it, "end" ends that, "none" is a comment.
 * @typedef {{ at: number, end: number, kind: 'out' | 'choice' | 'end' | 'none' }} Piece
 */

/** What a tag of a template does. @param {string} s @param {string} open @returns {Piece['kind']} */
function kindOf(s, open) {
  if (open === '{{!--' || open === '{#' || /^(?:\{\{!|<%--)/.test(s)) return 'none';
  if (open === '${') return 'out';
  const word = s.slice(open.length).replace(/^php\b/i, '').replace(/^[-~=+\s]*/, '');
  if (open === '{{' && word[0] === '/') return 'end';
  // <% } %> and <?php } ?>, but not <% } else { %>.
  if (/^(?:end|\}(?![\s\S]*\{))/i.test(word)) return 'end';
  if (CHOICE.test(word) || (open === '{{' && /^[#^]/.test(word))) return 'choice';
  if (open === '<%') return /^<%[-=]/.test(s) ? 'out' : 'choice';
  if (open === '<?') return /^<\?=|\b(?:echo|print|printf)\b/.test(s) ? 'out' : 'choice';
  return 'out';
}

/** Looks for the nearest sign after a place; the places asked about go forward, so each sign is looked for once and not for every place. @param {string} text */
function nearest(text) {
  /** @type {Record<string, number>} */
  const near = {};
  return (/** @type {string} */ sign, /** @type {number} */ from) => {
    if (!(near[sign] >= from)) { const i = text.indexOf(sign, from); near[sign] = i < 0 ? Infinity : i; }
    return near[sign];
  };
}

/** Looks for the end of what TEXT opens, in the same way. A comment is closed by --!> too, and <!--> is a whole one: it is looked for from its dashes. @param {string} text */
function endOf(text) {
  /** @type {Record<string, number>} */
  const near = {};
  return (/** @type {string} */ open, /** @type {number} */ at) => {
    const key = open.toLowerCase();
    const from = at + 2;
    if (!(near[key] >= from)) {
      const close = key === '<!--' ? /-->|(?<!<!)--!>/g : new RegExp(`</${key.slice(1)}(?=[\\s/>])`, 'gi');
      close.lastIndex = from;
      const m = close.exec(text);
      near[key] = m ? m.index : Infinity;
    }
    return near[key];
  };
}

/** Does a value of an attribute begin right here: title="<!-- a" has no comment. @param {string} text @param {number} at */
const opensValue = (text, at) => /=[ \t\n\r\f]*["']$/.test(text.slice(Math.max(0, at - 20), at));

/** The tags of templates in a page, in order. @param {string} text */
function piecesOf(text) {
  /** @type {Piece[]} */
  const out = [];
  const next = nearest(text);
  const textEnd = endOf(text);
  /** Where the style, the script or the comment around ends. */
  let wall = 0;
  SIGNS.lastIndex = 0;
  for (let m = SIGNS.exec(text); m; m = SIGNS.exec(text)) {
    const open = m[0];
    const close = CLOSE[open];
    if (!close) {
      const end = m.index < wall || (open === '<!--' && opensValue(text, m.index)) ? Infinity : textEnd(open, m.index);
      if (end !== Infinity) wall = end;
      continue;
    }
    const from = m.index + open.length;
    let end = next(close, from);
    if (end === Infinity) continue;
    // @media print{#menu{…}} in a style, evaluate: "<%" in a script: the closing sign below is of another tag.
    if (m.index < wall && end >= wall) continue;
    // {{{ a }}}
    if (open === '{{' && text[end + 2] === '}' && text[from] === '{') end++;
    end += close.length;
    // Braces also stand in a text about templates and in scripts: a tag between them is a tag of the page.
    if (/^(?:\{\{|\{%|\$\{)$/.test(open)) {
      if (end - from > 1000 || /<[a-z/!]/i.test(text.slice(from, end))) continue;
      // These do hold tags: a comment, a code. But they do not stand one in another: the first sign is a text when the second one comes before the end.
    } else if (next(open, from) < end) continue;
    out.push({ at: m.index, end, kind: kindOf(text.slice(m.index, end), open) });
    SIGNS.lastIndex = end;
  }
  return out;
}

/** The page with the tags of templates covered, of the same length: letters for a text, blanks for the rest, but not in place of a value. @param {string} text @param {Piece[]} pieces */
function plain(text, pieces) {
  let out = '';
  let at = 0;
  for (const p of pieces) {
    out += text.slice(at, p.at);
    out += (p.kind === 'out' || text[p.at - 1] === '=' ? 'x' : ' ').repeat(p.end - p.at);
    at = p.end;
  }
  return out + text.slice(at);
}

/**
 * The names in the value of an attribute, with their places. A name glued to the text of a template, or made of several parts, is not known: btn-{{ size }}.
 * It is marked as a part when it may be a whole name too: btn{{ more }} may put "btn active".
 * @param {string} text @param {number} from @param {number} to @param {Piece[]} pieces those of the value @returns {{ at: number, raw: string, part?: boolean }[]}
 */
function namesIn(text, from, to, pieces) {
  /** @type {{ at: number, raw: string, part?: boolean }[]} */
  const out = [];
  /** What stands without a blank in between: words, and tags of a template as their kind. @type {({ at: number, raw: string } | Piece['kind'])[]} */
  let run = [];
  const flush = () => {
    const words = run.filter((x) => typeof x !== 'string');
    // {% if a %}on{% else %}off{% endif %}: each word stands alone after its choice.
    const whole = !run.includes('out') && (words.length === 1 || run.every((x, i) => typeof x === 'string' || run[i - 1] === 'choice'));
    if (whole) out.push(.../** @type {{ at: number, raw: string }[]} */ (words));
    else run.forEach((x, i) => { if (typeof x !== 'string' && !(i && /^[-_:]/.test(x.raw)) && !(i < run.length - 1 && /[-_:]$/.test(x.raw))) out.push({ ...x, part: true }); });
    run = [];
  };
  /** @param {number} a @param {number} b */
  const words = (a, b) => {
    for (const m of text.slice(a, b).matchAll(/[ \t\n\r\f]+|[^ \t\n\r\f]+/g)) {
      if (/^[ \t\n\r\f]/.test(m[0])) flush(); else run.push({ at: a + m.index, raw: m[0] });
    }
  };
  let at = from;
  for (const p of pieces) {
    words(at, p.at);
    if (p.kind !== 'none') run.push(p.kind);
    at = p.end;
  }
  words(at, to);
  flush();
  return out;
}

/** The characters that a value of an attribute writes in another way. @type {Record<string, string>} */
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** @param {string} s */
const decoded = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
  if (name) return ENTITY[name.toLowerCase()];
  const n = dec ? Number(dec) : parseInt(hex, 16);
  return n && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

/** An opening tag, or a sign "less" that opens nothing. */
const ANGLE = /<(?:[a-z][^\s/<>]*|(?![a-z/!?]))/gi;
/** The tags whose text is not a page. The first two last to the end of a page when nothing closes them. */
const TEXTUAL = /^<(?:script|style|(textarea|title))$/i;

/**
 * The page with its comments as the grammar understands them, of the same length: it does not know that <!--> is a whole comment and that --!> closes one,
 * and it takes a comment for begun at the start of a value, title="<!-- a". @param {string} p
 */
function tidy(p) {
  const textEnd = endOf(p);
  let out = '';
  let done = 0;
  /** @param {number} at @param {string} s */
  const put = (at, s) => { out += p.slice(done, at) + s; done = at + s.length; };
  TEXTS.lastIndex = 0;
  for (let m = TEXTS.exec(p); m; m = TEXTS.exec(p)) {
    const at = m.index;
    const comment = m[0] === '<!--';
    if (comment && opensValue(p, at)) { put(at, '    '); continue; }
    const end = textEnd(m[0], at);
    if (end === Infinity) continue;
    if (comment && end < at + 4) put(at, ' '.repeat(end + 3 - at));
    else if (comment && p[end + 2] === '!') put(end, ' -->');
    TEXTS.lastIndex = Math.max(done, end);
  }
  return out + p.slice(done);
}

/**
 * The page for the grammar, with every common tag as <br>: the grammar keeps a stack of open tags, and its time grows as the square of their depth.
 * Covered for the same reason: a sign "less" alone, and what nothing closes after it, a comment or a <textarea> that somebody is still writing.
 * back gives the place in the page by a place here: a name of one letter gets longer. @param {string} p
 */
function flat(p) {
  p = tidy(p);
  /** @type {number[]} places of the letters added */
  const added = [];
  const last = p.lastIndexOf('-->');
  const ends = [...p.matchAll(/<\/(?:textarea|title)(?=[\s/>])/gi)];
  const lastEnd = ends.length ? ends[ends.length - 1].index : -1;
  const text = (p.slice(0, last + 1) + p.slice(last + 1).replaceAll('<!--', '    ')).replace(ANGLE, (tag, /** @type {number} */ at) => {
    if (tag === '<') return ' ';
    const own = TEXTUAL.exec(tag);
    if (own && (!own[1] || at < lastEnd)) return tag;
    if (tag.length === 2) added.push(at + 2 + added.length);
    return '<br'.padEnd(tag.length);
  });
  return { text, back: (/** @type {number} */ at) => {
    let a = 0;
    let b = added.length;
    while (a < b) { const m = (a + b) >> 1; if (added[m] < at) a = m + 1; else b = m; }
    return at - a;
  } };
}

const TAG = /<[a-z][^\s/>]*/gi;
const TAG_END = /[\s/]*(?:>|$|(?=<[a-z]))/iy;
/** An attribute as browsers read it: its name may be anything, even a quote left from the value before. */
const ATTR = /[\s/]*([^\s/>][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'][^\s>]*)))?/y;

/**
 * The tags of a page with their attributes, comments and the texts of scripts and styles left out.
 * @param {string} p the page after plain @param {{ at: number, end: number }[]} closed what is left out, in order
 * @param {(tag: { at: number, end: number }, attrs: { name: string, from: number, to: number }[]) => void} each from and to are the ends of a value
 */
function tagsOf(p, closed, each) {
  let k = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(p); m; m = TAG.exec(p)) {
    const at = m.index;
    while (k < closed.length && closed[k].end <= at) k++;
    if (k < closed.length && closed[k].at <= at) { TAG.lastIndex = closed[k].end; continue; }
    /** @type {{ name: string, from: number, to: number }[]} */
    const attrs = [];
    let i = TAG.lastIndex;
    for (;;) {
      // The next tag begins before this one is closed: it is a tag that somebody is still writing.
      TAG_END.lastIndex = i;
      if (TAG_END.test(p)) { i = TAG_END.lastIndex; break; }
      ATTR.lastIndex = i;
      const a = ATTR.exec(p);
      if (!a) break;
      i = ATTR.lastIndex;
      const quoted = a[2] ?? a[3];
      const value = quoted ?? a[4];
      if (value === undefined) continue;
      const to = quoted === undefined ? i : i - 1;
      attrs.push({ name: a[1].toLowerCase(), from: to - value.length, to });
    }
    TAG.lastIndex = Math.max(i, TAG.lastIndex);
    each({ at, end: i }, attrs);
  }
}

/** The type of a <script> or <style>, '' when it is not said. @param {string} tag */
const typeOf = (tag) => (/\stype\s*=\s*["']?\s*([^\s"'>]*)/i.exec(tag) || ['', ''])[1].toLowerCase();
/** A script of this type is a piece of a page for later: text/template, text/x-handlebars, text/html. */
const MARKUP = /template|tmpl|handlebars|mustache|html/;
/** Other types than these are data. */
const CODE = /^(?:module|text\/babel|(?:text|application)\/(?:x-)?(?:java|ecma|type)script)?$/;

/**
 * The names and the rules of one page, in the form of index.js extract. uses: [name with its sign, line, line…], a line once, in the order of the page.
 * parts: the same for names with a text of a template right beside them.
 * scripts: there is code inside the page. tight: a <style> inside is compressed, and its rules are not taken. broken: a name is not in UTF-8 and is lost.
 * @param {any} ps the parser from openParser @param {string} text
 */
function extract(ps, text) {
  // UTF-16 read as UTF-8, as in css.js.
  if (/^(?:\ufffd\ufffd|[^\0]?\0)/.test(text)) throw new Error('not UTF-8');
  const out = {
    symbols: /** @type {ReturnType<typeof css.extract>['symbols']} */ ([]), ns: /** @type {string[]} */ ([]), broken: false,
    calls: /** @type {any[][]} */ ([]), imports: /** @type {string[][]} */ ([]), uses: /** @type {any[][]} */ ([]), parts: /** @type {any[][]} */ ([]), scripts: false, tight: false,
  };
  const lineOf = css.liner(text);
  /** @type {{ at: number, name: string, part: boolean }[]} */
  const found = [];

  /** The rules of a <style>. @param {number} from @param {number} to */
  const styles = (from, to) => {
    let got;
    try { got = css.extract(ps, text.slice(from, to)); } catch { out.broken = true; return; }
    if (got.packed) out.tight = true;
    if (got.broken) out.broken = true;
    const row = lineOf(from) - 1;
    const col = from - (text.lastIndexOf('\n', from - 1) + 1);
    for (const s of got.symbols) {
      const [line, at] = s.id.split(':').map(Number);
      out.symbols.push({ ...s, id: `${line + row}:${line === 1 ? at + col : at}`, start: s.start + row, end: s.end + row });
    }
  };

  /** A page, or a piece of a page in a script. @param {number} base where it starts @param {string} part */
  const read = (base, part) => {
    const pieces = piecesOf(part);
    const p = plain(part, pieces);
    /** Texts that have no tags of the page. @type {{ at: number, end: number }[]} */
    const closed = [];
    /** @type {{ at: number, end: number, tag: string }[]} */
    const raw = [];
    const { text: bare, back } = flat(p);
    const r = ps.parse('html', bare);
    try {
      for (const m of r.matches) {
        const { name, node } = m.captures[0];
        if (name === 'plain') closed.push({ at: back(node.namedChild(0).endIndex), end: back(node.endIndex) });
        else closed.push({ at: back(node.startIndex), end: back(node.endIndex) });
        if (name === 'raw') { const tag = node.previousNamedSibling; raw.push({ at: back(node.startIndex), end: back(node.endIndex), tag: tag ? bare.slice(tag.startIndex, tag.endIndex) : '' }); }
      }
    } finally { r.done(); }
    closed.sort((a, b) => a.at - b.at || a.end - b.end);

    let k = 0;
    tagsOf(p, closed, (tag, attrs) => {
      while (k < pieces.length && pieces[k].end <= tag.at) k++;
      const own = [];
      for (let i = k; i < pieces.length && pieces[i].at < tag.end; i++) own.push(pieces[i]);
      /** @type {Set<string>} */
      const seen = new Set();
      let j = 0;
      for (const a of attrs) {
        if (/^on[a-z]/.test(a.name) && a.to > a.from) out.scripts = true;
        if (a.name !== 'class' && a.name !== 'id') continue;
        // A browser takes the first of two; in a template they may stand in different branches.
        if (seen.has(a.name) && !own.length) continue;
        seen.add(a.name);
        while (j < own.length && own[j].at < a.from) j++;
        const inside = [];
        for (; j < own.length && own[j].end <= a.to; j++) inside.push(own[j]);
        const names = namesIn(part, a.from, a.to, inside);
        // An id with a blank is one name that a selector cannot write.
        if (a.name === 'id' && names.length > 1 && !inside.length) continue;
        for (const n of names) {
          if (n.raw.includes('\ufffd')) { out.broken = true; continue; }
          found.push({ at: base + n.at, name: `${a.name === 'id' ? '#' : '.'}${decoded(n.raw)}`, part: !!n.part });
        }
      }
    });
    for (const x of raw) {
      const type = typeOf(x.tag);
      if (/^<style/i.test(x.tag)) { if (!type || type === 'text/css') styles(base + x.at, base + x.end); } else if (/^<script/i.test(x.tag)) {
        if (MARKUP.test(type)) read(base + x.at, part.slice(x.at, x.end));
        else if (CODE.test(type) && part.slice(x.at, x.end).trim()) out.scripts = true;
      }
    }
  };
  read(0, text);

  found.sort((a, b) => a.at - b.at);
  const rowsOf = (/** @type {boolean} */ part) => {
    /** @type {Map<string, any[]>} */
    const rows = new Map();
    for (const { at, name } of found.filter((x) => x.part === part)) {
      const line = lineOf(at);
      const row = rows.get(name);
      if (!row) rows.set(name, [name, line]); else if (row[row.length - 1] !== line) row.push(line);
    }
    return [...rows.values()];
  };
  out.uses = rowsOf(false);
  out.parts = rowsOf(true);
  out.symbols.sort((a, b) => a.start - b.start || b.end - a.end);
  return out;
}

/** Is it a record of a page. @param {{ lang: string }} rec */
const isPage = (rec) => rec.lang === 'html';
/** The same by the path, where the record is not read. @param {string} file */
const isPagePath = (file) => /\.html?$/i.test(file);
/** Is it a record of a page or of a style sheet: such files are not the code, answers about the code do not count them. @param {{ lang: string }} rec */
const isWeb = (rec) => isPage(rec) || css.isSheet(rec);
/** The same by the path. @param {string} file */
const isWebPath = (file) => isPagePath(file) || css.isSheetPath(file);

/** What of the two there is among files, to be named in an answer; '' when there is nothing. @param {string[]} files */
const kinds = (files) => [files.some(css.isSheetPath) ? 'стилях (CSS)' : '', files.some(isPagePath) ? 'HTML' : ''].filter(Boolean).join(' и ');

/**
 * Where a class or an id stands: by its name with the sign or without it. The map may come from a foreign repository: only rows of the known shape are taken.
 * @param {any[]} files map files @param {string} asked @param {'uses' | 'parts'} [of] @returns {{ file: string, start: number, end: number, kind: string, name: string, q: string }[]}
 */
function find(files, asked, of = 'uses') {
  const name = css.unescape(asked);
  const names = new Set(css.isSigned(name) ? [name] : [`.${name}`, `#${name}`]);
  return files.filter((rec) => isPage(rec) && Array.isArray(rec[of])).flatMap((rec) => rec[of].filter((/** @type {any} */ u) => Array.isArray(u) && names.has(u[0]))
    .flatMap((/** @type {any[]} */ [q, ...lines]) => lines.filter(Number.isSafeInteger).map((start) => ({ file: rec.file, start, end: start, kind: q[0] === '#' ? 'html-id' : 'html-class', name: q, q }))));
}

/** The first place of every file, then the second ones: an answer shows only some of many places. @template {{ file: string }} T @param {T[]} list */
function spread(list) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  return list.map((x) => { const n = seen.get(x.file) || 0; seen.set(x.file, n + 1); return { x, n }; }).sort((a, b) => a.n - b.n).map(({ x }) => x);
}

/** The tag with a name in a line of a page; the beginning of the line when the tag starts above. @param {string} line @param {string} name with its sign */
function excerpt(line, name) {
  const at = line.search(new RegExp(`(?<![^\\s"'=}])${name.slice(1).replace(/[$.*+?^()[\]{}|\\]/g, '\\$&')}(?![^\\s"'>{])`));
  return line.slice(at < 0 ? 0 : Math.max(0, line.lastIndexOf('<', at))).trim().slice(0, 100);
}

/** Pages that the map does not have, or has without a part of their names, with the reason. @param {any} head the map header @param {any[]} files map files @param {(file: string) => boolean} fits */
const missing = (head, files, fits) => css.absent(head, files.filter(isPage), fits, isPagePath);

module.exports = { QUERY, CALLS, extract, isPage, isPagePath, isWeb, isWebPath, kinds, find, spread, excerpt, missing };
