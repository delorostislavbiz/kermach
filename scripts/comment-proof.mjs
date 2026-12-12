// The proof of a comment-only change (CONTRIBUTING.md, «Comments»). For every changed file it scans the text before and
// after with the scanner of TypeScript and compares:
//   (a) the tokens, without comments and whitespace;
//   (b) the directives and the JSDoc tags with their types, as lists;
// and it lists (d) the comments that still hold Cyrillic. (c), the type check, is `scripts/typecheck.cjs`.
//
//   node scripts/comment-proof.mjs proof <base-ref> [path…]  the working tree against <base-ref>; exit 1 on a difference
//   node scripts/comment-proof.mjs cyrillic <path…>          the comments with Cyrillic, by file; exit 1 if there is one
//   node scripts/comment-proof.mjs count <path…>             lines of comments with Cyrillic, per file, and the total
//
// The scanner is not a parser. A `/` that starts a regular expression and a `}` that goes on with a template literal are
// told apart by the previous token, as a parser would. A file that does not scan cleanly is reported, never passed.
import { createScanner } from 'typescript/unstable/ast/scanner';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const tsDir = dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
const { SyntaxKind: K } = await import(pathToFileURL(join(tsDir, 'dist/enums/syntaxKind.js')).href);

const CODE = new Set(['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs']);
const SKIP = new Set(['node_modules', 'dist', 'out', 'release', '.git', 'test-results']);
const FROZEN = 'test/fixtures/legacy-daemon/';
const CYR = /[Ѐ-ӿ]/;

// After one of these a `/` is a division; after anything else it starts a regular expression.
const ENDS_VALUE = new Set([
  K.Identifier,
  K.PrivateIdentifier,
  K.NumericLiteral,
  K.BigIntLiteral,
  K.StringLiteral,
  K.RegularExpressionLiteral,
  K.NoSubstitutionTemplateLiteral,
  K.TemplateTail,
  K.CloseParenToken,
  K.CloseBracketToken,
  K.CloseBraceToken,
  K.PlusPlusToken,
  K.MinusMinusToken,
  K.ThisKeyword,
  K.SuperKeyword,
  K.TrueKeyword,
  K.FalseKeyword,
  K.NullKeyword,
]);
const isKeywordName = (kind) => kind >= K.FirstKeyword && kind <= K.LastKeyword;

/** Scan a file: the code tokens and the comments, in order. Throws when the text does not scan cleanly. */
export function scan(text, name) {
  const s = createScanner(false, 0, text);
  const tokens = [];
  const comments = [];
  const stack = []; // 'tpl' for an open `${`, 'brace' for `{`
  let prev = K.Unknown;
  for (;;) {
    let t = s.scan();
    if (t === K.EndOfFile) break;
    if (t === K.WhitespaceTrivia || t === K.NewLineTrivia) continue;
    const shebang = t === K.Unknown && s.getTokenStart() === 0 && s.getTokenText().startsWith('#!');
    if (t === K.SingleLineCommentTrivia || t === K.MultiLineCommentTrivia || shebang) {
      comments.push({ text: s.getTokenText(), pos: s.getTokenStart() });
      continue;
    }
    if (t === K.ConflictMarkerTrivia) throw new Error(`${name}: a conflict marker at ${s.getTokenStart()}`);
    if (
      (t === K.SlashToken || t === K.SlashEqualsToken) &&
      !(
        ENDS_VALUE.has(prev) ||
        (isKeywordName(prev) &&
          prev !== K.ReturnKeyword &&
          prev !== K.TypeOfKeyword &&
          prev !== K.CaseKeyword &&
          prev !== K.DoKeyword &&
          prev !== K.ElseKeyword &&
          prev !== K.InKeyword &&
          prev !== K.InstanceOfKeyword &&
          prev !== K.NewKeyword &&
          prev !== K.DeleteKeyword &&
          prev !== K.VoidKeyword &&
          prev !== K.ThrowKeyword &&
          prev !== K.YieldKeyword &&
          prev !== K.AwaitKeyword &&
          prev !== K.OfKeyword)
      )
    ) {
      t = s.reScanSlashToken();
    }
    if (t === K.TemplateHead) stack.push('tpl');
    else if (t === K.OpenBraceToken) stack.push('brace');
    else if (t === K.CloseBraceToken) {
      if (stack.at(-1) === 'tpl') {
        t = s.reScanTemplateToken(false);
        if (t === K.TemplateTail) stack.pop();
      } else stack.pop();
    }
    if (s.isUnterminated()) throw new Error(`${name}: an unterminated token at ${s.getTokenStart()}`);
    if (t === K.Unknown)
      throw new Error(`${name}: an unknown character at ${s.getTokenStart()}: ${JSON.stringify(s.getTokenText())}`);
    tokens.push(`${t}:${s.getTokenText()}`);
    prev = t;
  }
  if (stack.length) throw new Error(`${name}: ${stack.length} brace(s) left open at the end`);
  return { tokens, comments };
}

const DIRECTIVE =
  /@ts-(?:check|nocheck|expect-error|ignore)\b.*|(?:eslint|oxlint)-(?:disable|enable)[\w-]*.*|^\/\/\/\s*<reference[^>]*>|^#!.*/;
const TYPED_TAG =
  /@(param|arg|argument|returns?|type|typedef|template|property|prop|callback|this|enum|satisfies|import|implements|extends|augments|throws|yields)\b/g;

/** Read a `{…}` type with nested braces at `i` (on `{`); return its end. */
function braceEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return j + 1;
  }
  return -1;
}

/** The directives and the JSDoc tags with their types (and, for @param, @property and @typedef, the name). */
export function contract(comments) {
  const out = [];
  for (const { text } of comments) {
    for (const line of text.split('\n')) {
      const m =
        line.replace(/^\s*(\/\*\*?|\*\/?|\/\/)?\s?/, '').match(DIRECTIVE) ??
        (/^\/\/\/\s*<reference/.test(line.trim()) || line.startsWith('#!') ? [line.trim()] : null);
      if (m) out.push(`directive ${m[0].trim()}`);
    }
    if (!text.startsWith('/**')) continue;
    TYPED_TAG.lastIndex = 0;
    let m;
    while ((m = TYPED_TAG.exec(text))) {
      let i = TYPED_TAG.lastIndex;
      while (text[i] === ' ' || text[i] === '\t') i++;
      let type = '';
      if (text[i] === '{') {
        const e = braceEnd(text, i);
        if (e < 0) throw new Error(`an unclosed type after @${m[1]}`);
        type = text.slice(i, e).replace(/\s*\n\s*\*?\s*/g, ' ');
        i = e;
        while (text[i] === ' ' || text[i] === '\t') i++;
      }
      let name = '';
      if (/^(param|arg|argument|property|prop|typedef|callback|template)$/.test(m[1]))
        name = (text.slice(i).match(/^\[?[\w$.\[\]=,'"-]+\]?/) ?? [''])[0];
      out.push(`@${m[1]} ${type} ${name}`.trim());
    }
  }
  return out;
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
// A file without an extension is code when it starts with a shebang of node (`bin/kermach`).
const nodeScript = (f) => {
  try {
    return readFileSync(f, 'utf8').startsWith('#!/usr/bin/env node');
  } catch {
    return false;
  }
};
const isCode = (f) =>
  (CODE.has(extname(f)) || (extname(f) === '' && nodeScript(f))) && !f.startsWith(FROZEN) && !f.endsWith('.d.ts');

function walk(paths) {
  const out = [];
  const go = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const e of readdirSync(p)) if (!SKIP.has(e)) go(join(p, e).replaceAll('\\', '/'));
    } else if (isCode(p)) out.push(p);
  };
  for (const p of paths) go(p.replace(/\/$/, ''));
  return out.sort();
}

const firstDiff = (a, b) => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return `#${i}: ${JSON.stringify(a[i])} → ${JSON.stringify(b[i])}`;
  return `lengths ${a.length} → ${b.length}`;
};

function proof(base, paths) {
  const changed = git('diff', '--name-only', '--diff-filter=AMDR', base, '--', ...(paths.length ? paths : ['.']))
    .split('\n')
    .filter(Boolean);
  let bad = 0;
  let files = 0;
  for (const f of changed) {
    if (!isCode(f)) {
      console.log(`NOT CODE  ${f}  (not compared: only code files may change in a comment-only pull request)`);
      bad++;
      continue;
    }
    files++;
    let before;
    let after;
    try {
      before = scan(git('show', `${base}:${f}`), `${base}:${f}`);
      after = scan(readFileSync(f, 'utf8'), f);
    } catch (e) {
      console.log(`SCAN      ${e.message}`);
      bad++;
      continue;
    }
    const ta = before.tokens.join('\n') === after.tokens.join('\n');
    const ca = contract(before.comments);
    const cb = contract(after.comments);
    const tb = ca.join('\n') === cb.join('\n');
    if (!ta) console.log(`TOKENS    ${f}  ${firstDiff(before.tokens, after.tokens)}`);
    if (!tb) console.log(`CONTRACT  ${f}  ${firstDiff(ca, cb)}`);
    if (ta && tb) console.log(`same      ${f}  (${after.tokens.length} tokens, ${cb.length} tags and directives)`);
    else bad++;
  }
  console.log(`\n${files} code files compared against ${base}; ${bad ? `${bad} DIFFER` : 'all identical'}`);
  return bad ? 1 : 0;
}

function cyrillic(paths, countOnly) {
  let total = 0;
  let n = 0;
  for (const f of walk(paths)) {
    let r;
    try {
      r = scan(readFileSync(f, 'utf8'), f);
    } catch (e) {
      console.log(`SCAN ${e.message}`);
      n++;
      continue;
    }
    const lines = r.comments.flatMap((c) => c.text.split('\n')).filter((l) => CYR.test(l)).length;
    if (!lines) continue;
    total += lines;
    n++;
    console.log(`${String(lines).padStart(5)}  ${f}`);
  }
  console.log(`${String(total).padStart(5)}  lines of comments with Cyrillic in ${n} files`);
  return countOnly ? 0 : n ? 1 : 0;
}

const [cmd, ...rest] = process.argv.slice(2);
if (import.meta.url !== pathToFileURL(process.argv[1] ?? '').href) {
  // imported, not run: only the exports
} else if (cmd === 'proof') process.exitCode = proof(rest[0], rest.slice(1));
else if (cmd === 'cyrillic' || cmd === 'count') process.exitCode = cyrillic(rest, cmd === 'count');
else {
  console.error('usage: proof <base-ref> [path…] | cyrillic <path…> | count <path…>');
  process.exitCode = 2;
}
