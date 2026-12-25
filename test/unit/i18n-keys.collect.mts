// The literal i18n keys of the code (docs/answers-04-s3.md §3): every key the code passes to the translation as a
// string literal, with the file and line of each use. Read by test/unit/i18n-keys.test.mts; runs under plain Node too
// (type stripping), so a script can print the same list.
//
// What counts as a translation call:
//   - `I18n.t` / `I18n.n` (renderer/i18n.js), `i18n.t` / `i18n.n` and `require('…/i18n').t` / `.n` (main/i18n.js),
//     `o.t` / `o.n` (main/tray.js gets i18n.t and i18n.n as o.t and o.n);
//   - a wrapper a file defines over one of those: `const t = (k, ru, v) => I18n.t(\`auto.${k}\`, ru, v)` (the key is
//     the prefix plus the literal), `const tr = (k, ru, v) => … i18n').t(k, ru, v)`, `const t = i18n.t`; the position of
//     the key is the wrapper's parameter that goes into the call (`tx(el, key, ru)`);
//   - the run's sayer of the automations (plugins/automations/lang.js `sayer`, store.js `sayOf`): the same dictionaries;
//   - a function the file was given, whatever its name: `d.tr('a.key', 'A text')`, `say('a.key', 'A text')`. Told by what
//     is passed: a literal key and a literal text beside it; under the names t, n, T, tr, say any second argument will do.
//     The key may be one of the literals a condition chooses from: `d.tr(q ? 'a.key' : 'a.two', 'A text')`;
//   - a table with a key and its Russian text: `['a.key', 'Текст']` (main/notify.ts), `{ 'a.key': 'Текст' }`
//     (plugins/roadmap/board.js CLOSE_SAY), `{ 'Текст': 'a.key' }` (bin/src/kermach.ts CLOSE_KEYS);
//   - in renderer/next/ the three names of shared/i18n.ts and nothing else: `t(`, `n(` and `msg(`, also as a member
//     (`tr.t(`), with the key as a literal first argument. `nextProblems` below finds what would slip past it: a key
//     built at run time, a renamed function, a dictionary key written outside such a call;
//   - the html markup `data-i18n`, `data-i18n-title`, `-placeholder`, `-aria-label` (renderer/i18n.js), in .html files
//     and in html built by code.
// Not seen: a function under another name whose text is not a literal beside the key (`d.words('a.key', TEXT)`), and a key
// built at run time (`flag.${k}` in bin/src/kermach.ts).
// Not counted: the roadmap's own four-language tables (plugins/roadmap/board.js `WORDS`), which are not keys of the
// translate dictionaries; vendored code (marked, web-tree-sitter); the engines themselves (main/i18n.js,
// renderer/i18n.js, plugins/automations/lang.js).
import fs from 'node:fs';
import path from 'node:path';

export interface Use {
  key: string;
  file: string;
  line: number;
  /**
   * The text (or its three forms) the code has beside the key, as written; in the markup, the tag with its text. Absent if
   * it is not a literal there.
   */
  text?: string | undefined;
}
export interface Dynamic {
  file: string;
  line: number;
  arg: string;
}

const DIRS = ['main', 'renderer', 'plugins', 'bin'];
const SKIP_FILES = new Set([
  'main/i18n.js',
  'main/i18n.ts',
  'renderer/i18n.js',
  'plugins/automations/lang.js',
  'plugins/markdown/marked.umd.js',
  // The testids of the new pages: dotted too, but names of elements, and no text is written there.
  'renderer/next/src/shared/testids.ts',
]);
/** Vendored code, and the build of renderer/next/: its keys are counted in the sources. */
const SKIP_DIRS = ['plugins/roadmap/codemap/vendor/', 'renderer/dist/'];
/** The new pages of Migration 05: their texts are English. */
const NEXT = 'renderer/next/';
/** A full dictionary key: dotted words. */
const KEY = String.raw`[A-Za-z][\w-]*(?:\.[\w-]+)+`;
/** The literal a prefixed wrapper takes: one word or dotted words. */
const PART = String.raw`[\w-]+(?:\.[\w-]+)*`;
const OBJ = String.raw`(?:(?<![\w$.])(?:I18n|i18n|o)|require\(\s*['"][./\w-]*i18n['"]\s*\))\s*\.\s*(?:t|n)`;

/** Code and pages; .ts too (not .d.ts): the CLI is bin/src/kermach.ts since Migration 04 S9. */
function files(root: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.some((d) => `${r}/`.startsWith(d))) walk(r);
      } else if (/\.(?:c|m)?js$|\.html$|(?<!\.d)\.ts$/.test(e.name) && !SKIP_FILES.has(r)) out.push(r);
    }
  };
  for (const d of DIRS) walk(d);
  return out.sort();
}

const LITERAL = String.raw`(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\x60(?:[^\x60\\]|\\.)*\x60)`;
/** The text after a key: the next argument; for the plural forms a number may stand between. */
const TEXT = new RegExp(String.raw`\s*,\s*(?:(${LITERAL})|(?:[^,'"\x60[\]]+,\s*)?(\[\s*${LITERAL}[^\]]*\]))`, 'y');
/** A call of any function and its first argument: no comma in it but between the brackets of a call. */
const CALL = /([\w$]+|\))(?:\?\.)?\((?=((?:[^,;(){}]|\([^()]*\))+)[,)])/g;
/** The keys an argument may be: a literal, or the literals a condition chooses from. */
function keysOf(arg: string): string[] {
  const a = arg.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const one = new RegExp(String.raw`^(['"\x60])(${KEY})\1$`).exec(a);
  if (one) return [one[2] as string];
  return [...a.matchAll(new RegExp(String.raw`[?:|]\s*(['"\x60])(${KEY})\1(?=\s*(?::|$))`, 'g'))].map((m) => m[2]!);
}
/** An entry of an object, `'a.key': 'text'` or `'text': 'a.key'`. */
const PAIR = new RegExp(
  String.raw`(?<=[{,]\s*)(?:(['"])(${KEY})\1\s*:\s*(${LITERAL})|(${LITERAL})\s*:\s*(['"])(${KEY})\5)(?=\s*[,}])`,
  'g',
);
/** A name with a file's extension: 'automation.json', 'notepad.exe'. */
const FILE_NAME = /\.(?:json|md|js|cjs|mjs|ts|txt|html|css|png|svg|exe|cmd|ps1|log)$/i;
const LETTER = /\p{L}/u;

const lineAt = (s: string, i: number) => {
  let n = 1;
  for (let j = 0; j < i; j++) if (s.charCodeAt(j) === 10) n++;
  return n;
};
const esc = (s: string) => s.replace(/[$]/g, '\\$');
/** A parameter list without comments, defaults and TypeScript types (`k: string`, `v?: any`): the names. */
const params = (p: string) =>
  p
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(',')
    .map((x) =>
      x
        .replace(/=.*$/, '')
        .replace(/\??\s*:[\s\S]*$/, '')
        .trim(),
    );

interface Wrapper {
  name: string;
  prefix: string;
  /** The index of the key among the call's arguments. */
  at: number;
  /** The parameter that carries the key, and the lines of the body where it is passed on. */
  param: string;
  line: number;
  last: number;
}

/** The arguments before the key, for a call regex. */
const before = (at: number) => (at === 0 ? '' : String.raw`(?:[^,()]+,\s*){${at}}`);

/** The wrappers a file defines: over a translation call, then over those wrappers (dialogs.js `group` over `tx`). */
function wrappers(s: string): Wrapper[] {
  const out: Wrapper[] = [];
  const seen = new Set<string>();
  const push = (w: Wrapper) => {
    const id = `${w.name}|${w.prefix}|${w.at}`;
    if (!seen.has(id)) {
      seen.add(id);
      out.push(w);
    }
  };
  const defs = [
    // A TypeScript return type may stand between `)` and `=>` or `{` (main/plugin-bridge.ts `(k: string, …): string =>`).
    ...s.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\(([^)]*)\)(?:\s*:\s*[^=;{\n]+?)?\s*=>/g),
    // main/telegram.ts `function tr(key: string, ru: string, vars?: any): string { … }`
    ...s.matchAll(/(?<![\w$.])function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)(?:\s*:\s*[^{;\n]+?)?\s*\{/g),
  ];
  for (let pass = 0; pass < 2; pass++) {
    const inner = out.slice();
    for (const m of defs) {
      // The body: the rest of the line, or a block of a few lines.
      const from = m.index + m[0].length;
      const eol = s.indexOf('\n', from);
      const oneLine = s.slice(from, eol < 0 ? undefined : eol);
      const body = /^\s*\{?\s*$/.test(oneLine) ? s.slice(from, from + 600) : oneLine;
      for (const [at, p] of params(m[2]).entries()) {
        if (!/^[A-Za-z_$][\w$]*$/.test(p)) continue;
        const q = esc(p);
        let prefix: string | null = null;
        if (pass === 0) {
          const pre = new RegExp(String.raw`${OBJ}\(\s*\x60([\w.-]*)\$\{\s*${q}\s*\}\x60`).exec(body);
          if (pre) prefix = pre[1];
          else if (new RegExp(String.raw`${OBJ}\(\s*${q}\s*[,)]`).test(body)) prefix = '';
          // plugins/automations/run.js say0: a wrapper over the sayer.
          else if (new RegExp(String.raw`sayer\([^)]*\)\(\s*${q}\s*[,)]`).test(body)) prefix = '';
        } else {
          for (const w of inner)
            if (
              w.name !== m[1] &&
              new RegExp(String.raw`(?<![\w$.])${esc(w.name)}\(\s*${before(w.at)}${q}\s*[,)]`).test(body)
            )
              prefix = w.prefix;
        }
        if (prefix !== null) {
          push({ name: m[1], prefix, at, param: p, line: lineAt(s, m.index), last: lineAt(s, from + body.length) });
          break;
        }
      }
    }
    if (pass === 0)
      // An alias of a translation function, or a sayer of the automations (lang.js sayer, store.js sayOf).
      for (const m of s.matchAll(
        /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:(?:i18n|I18n)\s*\.\s*t\s*;|(?:o\.say\s*\|\|\s*)?(?:require\([^)]*\)\.|store\.)?(?:sayer|sayOf)\()/g,
      ))
        push({ name: m[1], prefix: '', at: 0, param: '', line: lineAt(s, m.index), last: lineAt(s, m.index) });
  }
  return out;
}

/**
 * Comments are blanked (newlines kept, so the line numbers stay): an example in a comment is not a use. Only the comment
 * itself: a line comment that starts its line, a block comment that starts its line, an inline `/** @type … *\/` cast;
 * the code after a cast stays.
 */
function blanked(text: string): string {
  const blank = (c: string) => c.replace(/[^\n]/g, ' ');
  return text
    .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, blank)
    .replace(/\/\*\*[^*\n]*?\*\//g, blank)
    .replace(/^[ \t]*\/\/.*$/gm, blank);
}

/** The calls of `t(`, `n(`, `msg(` in a file of renderer/next/: the literal key, or the first argument as written. */
function nextCalls(s: string): { key: string | null; arg: string; at: number }[] {
  const out: { key: string | null; arg: string; at: number }[] = [];
  for (const m of s.matchAll(/(?<![\w$])(?:t|n|msg)\(\s*(?:(['"])([^'"\n]*)\1(?=\s*[,)])|([^\s,)][^,)]*))/g))
    out.push({ key: m[2] ?? null, arg: m[2] ?? m[3] ?? '', at: m.index });
  return out;
}

/** The files of the new pages where the three names are defined, not used. */
const NEXT_ENGINE = new Set(['renderer/next/src/shared/i18n.ts', 'renderer/next/src/shared/globals.ts']);
/**
 * What in renderer/next/ the rule of the three names would not see, so a text could go without a translation:
 * - a first argument that is not a literal key;
 * - one of the functions under another name (`const { t: text } = …`, `const say2 = tr.t`, `import { msg as m }`);
 * - a key of the dictionary as a string outside such a call.
 */
export function nextProblems(root: string, dict: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const file of files(root)) {
    if (!file.startsWith(NEXT) || NEXT_ENGINE.has(file)) continue;
    const s = blanked(fs.readFileSync(path.join(root, file), 'utf8'));
    const calls = nextCalls(s);
    const say = (i: number, what: string) => out.push(`${file}:${lineAt(s, i)} ${what}`);
    for (const c of calls)
      if (!c.key || !new RegExp(`^${KEY}$`).test(c.key)) say(c.at, `the key is not a literal: ${c.arg.trim()}`);
    for (const m of s.matchAll(
      /[{,]\s*(?:t|n)\s*:\s*[\w$]+[^{}]*\}\s*=|(?<![\w$])msg\s+as\s|=\s*(?:[\w$()]+\.)?(?:t|n|msg)\s*[;,\n]|\.(?:t|n)\.bind\(/g,
    ))
      say(m.index, `another name for a translation function: ${m[0].trim()}`);
    const seen = new Set(calls.map((c) => `${lineAt(s, c.at)}|${c.key}`));
    for (const m of s.matchAll(new RegExp(String.raw`(['"\x60])(${KEY})\1`, 'g'))) {
      if (!Object.hasOwn(dict, m[2])) continue;
      // The key of a call may stand on the line after its bracket.
      const before = s.slice(0, m.index).trimEnd();
      if (seen.has(`${lineAt(s, m.index)}|${m[2]}`) || /(?<![\w$])(?:t|n|msg)\($/.test(before)) continue;
      say(m.index, `a key outside a translation call: ${m[2]}`);
    }
  }
  return out;
}

export function collect(root: string): { uses: Use[]; dynamic: Dynamic[]; wrappers: string[] } {
  const uses: Use[] = [];
  const dynamic: Dynamic[] = [];
  const wrapperNames: string[] = [];
  for (const file of files(root)) {
    const s = blanked(fs.readFileSync(path.join(root, file), 'utf8'));
    const ws = wrappers(s);
    for (const w of ws) wrapperNames.push(`${file}:${w.line} ${w.name}${w.prefix ? ` (${w.prefix}…)` : ''}`);
    /** `end`: where the literal of the key ends, to read the text beside it. */
    const add = (key: string, i: number, end?: number) => {
      TEXT.lastIndex = end ?? s.length;
      const m = TEXT.exec(s);
      uses.push({ key, file, line: lineAt(s, i), text: m?.[1] ?? m?.[2] });
    };
    /** The end of the literal of the key `k` in the match `m` of a call. */
    const endOf = (m: RegExpMatchArray, k: string) => (m.index as number) + m[0].lastIndexOf(k) + k.length + 1;
    const dynSeen = new Set<string>();
    const dyn = (arg: string, i: number) => {
      const line = lineAt(s, i);
      const a = arg.trim();
      // A wrapper passing its own key parameter on is not a key built at run time. Its own definition is not either:
      // in TypeScript the wrapper's regex meets `tr(key: string, …` there.
      const own = a.replace(/^([A-Za-z_$][\w$]*)\s*\??\s*:.*$/, '$1');
      if (ws.some((w) => line >= w.line && line <= w.last && (own === w.param || a.includes(`\${${w.param}}`)))) return;
      // The same for an inline arrow on the line: `tpl.list((k, ru) => say(k, ru))`, typed too: `(k: string, ru: string) =>`.
      if (/^[A-Za-z_$][\w$]*$/.test(a)) {
        const text = s.split('\n')[line - 1] || '';
        if (
          new RegExp(
            String.raw`\(([^()]*[\s,(])?${esc(a)}\s*\??\s*(?::[^,()]*)?(?:,[^()]*)?\)(?:\s*:\s*[^=;{\n]+?)?\s*=>`,
          ).test(` ${text}`)
        )
          return;
      }
      const id = `${line}|${a}`;
      if (dynSeen.has(id)) return;
      dynSeen.add(id);
      dynamic.push({ file, line, arg: a.slice(0, 80) });
    };
    // The translation objects.
    for (const m of s.matchAll(new RegExp(String.raw`${OBJ}\(\s*(?:(['"])(${KEY})\1\s*[,)]|([^\s'")][^,)]*))`, 'g'))) {
      if (m[2]) add(m[2], m.index, endOf(m, m[2]));
      else if (m[3] !== undefined) dyn(m[3], m.index);
    }
    // The wrappers of this file.
    for (const w of ws) {
      const lead = before(w.at);
      const lit = w.prefix ? PART : KEY;
      // Not a method `x.t(`, but a spread `...t(` is a call of the wrapper.
      const re = new RegExp(
        String.raw`(?<![\w$]|(?<!\.\.)\.)${esc(w.name)}\(\s*${lead}(?:(['"])(${lit})\1\s*[,)]|([^\s'")][^,)]*))`,
        'g',
      );
      for (const m of s.matchAll(re)) {
        if (m[2]) add(w.prefix + m[2], m.index, endOf(m, m[2]));
        else if (m[3] !== undefined && !/^(?:\/\*\*|\(|[A-Za-z_$][\w$]*\s*=>)/.test(m[3])) dyn(m[3], m.index);
      }
    }
    // The functions the file was given: a key and its text beside it. Not in renderer/next/, where nextProblems holds the
    // rule of the three names; not a wrapper with a prefix, whose literal is only a part of the key.
    if (!file.startsWith(NEXT)) {
      const had = new Set(uses.filter((u) => u.file === file).map((u) => `${u.line}|${u.key}`));
      for (const m of s.matchAll(CALL)) {
        const [name, arg] = [m[1] as string, m[2] as string];
        const keys = keysOf(arg).filter((k) => !had.has(`${lineAt(s, m.index)}|${k}`) && !FILE_NAME.test(k));
        if (!keys.length) continue;
        const member = /\.\s*$/.test(s.slice(0, m.index));
        if (!member && ws.some((w) => w.prefix && w.name === name)) continue;
        const end = m.index + m[0].length + arg.length;
        TEXT.lastIndex = end;
        const text = TEXT.exec(s);
        if (/^(?:t|n|T|tr|say)$/.test(name) || (text && LETTER.test(text[0])))
          for (const k of keys) add(k, m.index, end);
      }
      // The tables of an object: a key and its Russian text, either of them first (the refusals of `roadmap close`).
      for (const m of s.matchAll(PAIR)) {
        const [key, text] = m[2] ? [m[2], m[3]] : [m[6] as string, m[4]];
        const i = m.index + m[0].lastIndexOf(key);
        if (/[а-яё]/i.test(text as string) && !FILE_NAME.test(key)) uses.push({ key, file, line: lineAt(s, i), text });
      }
    }
    // The tables whose keys a call takes through a variable (main/notify.ts): a key literal
    // in an array or object, followed by its Russian text. Only in a file without a prefixed wrapper: there a table key
    // may be a suffix. A last word that is a file extension is a file name ('automation.json', 'задание.md').
    // Not in renderer/next/: a table there is made of msg(…).
    const next = file.startsWith(NEXT);
    if (next) for (const c of nextCalls(s)) if (c.key) add(c.key, c.at, s.indexOf(c.key, c.at) + c.key.length + 1);
    if (!next && !ws.some((w) => w.prefix)) {
      const had = new Set(uses.filter((u) => u.file === file).map((u) => `${u.line}|${u.key}`));
      const row = String.raw`(?:[[{,]|\bkey:)\s*(['"])(${KEY})\1\s*,\s*(?:\w+:\s*)?(['"\x60])[^'"\x60\n]*?[а-яёіїєґА-ЯЁІЇЄҐ]`;
      for (const m of s.matchAll(new RegExp(row, 'g'))) {
        if (FILE_NAME.test(m[2])) continue;
        const i = m.index + m[0].indexOf(m[2]);
        if (!had.has(`${lineAt(s, i)}|${m[2]}`)) add(m[2], i, i + m[2].length + 1);
      }
    }
    // The html markup.
    for (const m of s.matchAll(/data-i18n(?:-title|-placeholder|-aria-label)?=(["'])([^"']*)\1/g)) {
      if (new RegExp(String.raw`^${KEY}$`).test(m[2])) {
        const tag = /^<[^>]*>[^<]*/.exec(s.slice(s.lastIndexOf('<', m.index)));
        uses.push({
          key: m[2],
          file,
          line: lineAt(s, m.index),
          text: tag?.[0].replace(/\bdata-i18n[\w-]*="[^"]*"/g, ''),
        });
      } else dyn(`data-i18n="${m[2]}"`, m.index);
    }
  }
  return { uses, dynamic, wrappers: wrapperNames };
}

/**
 * Whether a use needs ru.json. The scripts of the plugins' windows have Russian texts beside their keys, and a person reads
 * those (docs/plan-migration-05.md S3); a text of placeholders and signs only is the same in every language. The new pages
 * have English texts, all of them.
 */
const needsRussian = (u: Use) =>
  u.file.startsWith(NEXT) ||
  u.text === undefined ||
  (LETTER.test(u.text.replace(/\{\w+\}/g, '')) && !/[А-Яа-яЁё]/.test(u.text));

/** The keys missing from the dictionary of a language, each with its first use that needs it. */
export function missing(uses: Use[], dict: Record<string, unknown>, lang: string): Use[] {
  const first = new Map<string, Use>();
  for (const u of uses) if (!first.has(u.key) && (lang !== 'ru' || needsRussian(u))) first.set(u.key, u);
  return [...first.values()]
    .filter((u) => !Object.prototype.hasOwnProperty.call(dict, u.key))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
