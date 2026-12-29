// @ts-check
// The code map (t838, index I9): where in the project functions, classes and methods are declared. The parser is tree-sitter, no models and no network.
// Without Electron: the same code works in the main process, in the worker and in bare node (the check.js check).
// The file list is the shared project-files module (the Files plugin takes it too): in a git folder `git ls-files` without what .gitignore ignores, otherwise a walk;
// node_modules, .git and links to folders are skipped. The map does not read file links itself: a link may lead outside the project.
// The map is JSON lines: the first is the header, then one line per file with all its declarations. The code body is not put into the map:
// a piece for search by meaning is taken by file + start/end, and the file sha1 says whether it went stale.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** The project file list: a walk shared with "Files". */
const { entriesOrHang, within, hungError, HUNG, SKIP } = require('../../../dist/main/project-files');
/** The folders a person left out of the map. */
const skips = require('./skip');
/** Rust has rules of its own: impl blocks, paths, macros. */
const rust = require('./rust');
/** CSS has neither functions nor calls: its names are found apart. */
const css = require('./css');
/** HTML has the places of those names. */
const html = require('./html');
const limit = require('./limit');

/** The map format version: a different one means the map is built anew. 2 adds the declaration id, the full sha1, grammar versions and rules in the header, cancelled. */
const FORMAT = 2;
/** A larger file is not parsed: sources are smaller, big ones are builds and dumps (like the text search of "Files"). */
const MAX_BYTES = 1024 * 1024;
/** Minified builds: one line for the whole file, nobody needs the declarations in them. */
const MINIFIED = /\.min\.(?:js|mjs|cjs|css)$/i;
/**
 * Foreign code in the project (t924): folders of third-party packages and ready builds. Their declarations cluttered the search:
 * `callers delete` in src gave lines from vendor\web-tree-sitter.cjs and marked.umd.js. There is no own code there.
 */
const VENDOR = /(?:^|\/)(?:vendor|third[_-]party|bower_components)\/|\.(?:umd|bundle)\.(?:js|mjs|cjs)$/i;
/** The end of a third-party folder name in a path. */
const VENDOR_DIR = /(?:^|\/)(?:vendor|third[_-]party|bower_components)(?=\/)/i;
/**
 * What of the project goes into the map, by path alone: code files outside the listed folders and foreign code. What is left out is counted, not listed:
 * a folder of probes may have tens of thousands of files, and the header is read whole. Shared by build and the map process (worker.js).
 * Code of a language without a parser (OTHER_CODE) is counted too, by folder and extension, so an answer can send the agent to ordinary search.
 * The files are counted by name, so the list has to hold only those that are on the disk (projectFiles).
 * @param {string[]} skip folders of the list (skip.js)
 */
function sieve(skip) {
  const listed = skips.finder(skip);
  /** @type {Map<string, number>} */
  const list = new Map([...skip].sort().map((d) => [d, 0]));
  /** @type {Map<string, number>} */
  const vendor = new Map();
  let built = 0;
  /** @type {Map<string, number>} ".ext/folder" → files of a language without a parser */
  const other = new Map();
  return {
    /** Is the entry for the map; for a folder, whether code of the map may lie in it. @param {string} rel with forward slashes @param {boolean} dir */
    takes(rel, dir) {
      const code = !dir && isCode(rel) ? 1 : 0;
      const own = listed(rel);
      if (own) { list.set(own, /** @type {number} */ (list.get(own)) + code); return false; }
      const m = VENDOR_DIR.exec(dir ? `${rel}/` : rel);
      if (m) {
        // A folder without code is written down too: files may come later, and an answer has to name it then.
        const d = rel.slice(0, m.index + m[0].length);
        vendor.set(d, (vendor.get(d) || 0) + code);
        return false;
      }
      if (dir) return true;
      if (!code) return false;
      if (VENDOR.test(rel)) { built++; return false; }
      const ext = path.extname(rel).toLowerCase();
      if (!OTHER_CODE.has(ext)) return true;
      const key = `${ext}/${rel.slice(0, Math.max(0, rel.lastIndexOf('/')))}`;
      other.set(key, (other.get(key) || 0) + 1);
      return false;
    },
    /** For the map header. @returns {import('./skip').LeftOut} */
    leftOut: () => ({ list: [...list], vendor: [...vendor].sort((a, b) => (a[0] < b[0] ? -1 : 1)), built }),
    /** For the map header, in a fixed order: the map process compares it with the written one. @returns {Unparsed[]} */
    other: () => summed([...other.keys()].sort().map((key) => {
      const at = key.indexOf('/');
      return [key.slice(at + 1), key.slice(0, at), /** @type {number} */ (other.get(key))];
    })),
  };
}
/** A longer list of counts is summed up into parent folders: the header is read whole, and the card prompt reads only its first megabyte. */
const OTHER_BYTES = 256 * 1024;
/** @param {Unparsed[]} rows @returns {Unparsed[]} */
function summed(rows) {
  let out = rows;
  let depth = rows.reduce((max, [dir]) => Math.max(max, dir ? dir.split('/').length : 0), 0);
  while (depth > 0 && Buffer.byteLength(JSON.stringify(out)) > OTHER_BYTES) {
    depth--;
    /** @type {Map<string, Unparsed>} */
    const by = new Map();
    for (const [dir, ext, n, below] of out) {
      const parts = dir ? dir.split('/') : [];
      const up = parts.slice(0, depth).join('/');
      const key = `${ext}/${up}`;
      /** @type {Unparsed} */
      const row = by.get(key) || [up, ext, 0];
      row[2] += n;
      if (below || parts.length > depth) row[3] = 1;
      by.set(key, row);
    }
    out = [...by.keys()].sort().map((k) => /** @type {Unparsed} */ (by.get(k)));
  }
  return out;
}
/**
 * The project files that are on the disk. git names a deleted file until it is told about the deletion, and telling it changes no folder of the project,
 * so the map process would not look again. The folders stay as git names them: a file may come back into a folder whose last file was deleted.
 * One read per folder instead of one lstat per file: a folder of probes may have tens of thousands of files.
 * @param {string} root @param {() => boolean} stop
 */
async function projectFiles(root, stop) {
  const list = await entriesOrHang(root, stop);
  // A walk names only what it has just read from the disk.
  if (!list.git) return list;
  /** @type {Map<string, Set<string> | null>} folder → the names in it; null when it could not be read, and then its files are believed to be there */
  const names = new Map();
  const entries = [];
  let last = performance.now();
  for (const e of list.entries) {
    if (stop()) break;
    if (e.dir) { entries.push(e); continue; }
    const dir = path.dirname(e.rel);
    let has = names.get(dir);
    if (has === undefined) {
      const full = path.join(root, dir);
      const p = fs.promises.readdir(full).then((l) => new Set(l), (err) => (['ENOENT', 'ENOTDIR'].includes(err.code) ? new Set() : null));
      const got = await within(p);
      if (got === HUNG) throw hungError(`папка ${full}`, p);
      has = /** @type {Set<string> | null} */ (got);
      names.set(dir, has);
    }
    if (!has || has.has(path.basename(e.rel)) || (has.size && await exists(path.join(root, e.rel)))) entries.push(e);
    if (performance.now() - last > YIELD_MS) { await breathe(); last = performance.now(); }
  }
  return { ...list, entries };
}
/** git may write a name in another letter case or Unicode form than the disk: the disk itself is asked. @param {string} full */
async function exists(full) {
  const p = fs.promises.lstat(full).then(() => true, (e) => !['ENOENT', 'ENOTDIR'].includes(e.code));
  const got = await within(p);
  if (got === HUNG) throw hungError(`файл ${full}`, p);
  return got;
}
/** A declaration signature: the first line, no longer than this. */
const SIG_MAX = 120;
/** Rename attempts when writing the map; a pause up to 20·i ms, in total no more than 0.6 s (t856). */
const RENAME_TRIES = 8;

/** Extension → map language; language → grammar file. */
const LANG_OF = { '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'js', '.ts': 'ts', '.mts': 'ts', '.cts': 'ts', '.tsx': 'tsx', '.php': 'php', '.py': 'py', '.rs': 'rs', '.css': 'css', '.html': 'html', '.htm': 'html' };
const GRAMMAR = { js: 'tree-sitter-javascript.wasm', ts: 'tree-sitter-typescript.wasm', tsx: 'tree-sitter-tsx.wasm', php: 'tree-sitter-php.wasm', py: 'tree-sitter-python.wasm', rs: 'tree-sitter-rust.wasm', css: 'tree-sitter-css.wasm', html: 'tree-sitter-html.wasm' };
/** Extensions of code the map may have no parser for; data, texts and pictures are not here. A language that gets a parser leaves by itself. */
const OTHER_CODE = new Set(('go java kt kts scala groovy clj cljs c h cc cpp cxx hpp hh hxx m mm cs fs vb swift dart rb pl pm lua r jl ex exs erl hs ml mli elm zig nim cr pas asm sol '
  + 'proto thrift graphql gql prisma pyi pyw pyx pxd ipynb phtml inc twig jsp cshtml razor erb ejs hbs gradle cmake mk tf hcl nix gd coffee tcl awk d v sv vhd vhdl '
  + 'f f77 f90 f95 f03 for s rkt lisp el scm ss glsl vert frag hlsl wgsl metal wat cu ino adb ads cob cbl bas vbs xaml odin gleam purs '
  + 'sh bash zsh ksh fish ps1 psm1 bat cmd sql vue svelte astro html htm css scss sass less styl').split(' ').map((e) => `.${e}`).filter((e) => !(e in LANG_OF)));
/** Is it a code file, by its name; the map may have no parser for it. @param {string} name */
const isCode = (name) => { const ext = path.extname(name).toLowerCase(); return ext in LANG_OF || OTHER_CODE.has(ext); };
/** @typedef {[string, string, number, 1?]} Unparsed folder ('' is the project folder), extension, number of files; 1 when the files of its subfolders are summed in */

/** The counts of the map header. The header may come from another version or from a foreign repository: only rows of the known shape are taken. @param {any} head @returns {Unparsed[]} */
const otherOf = (head) => (head && Array.isArray(head.other) ? head.other : []).filter((/** @type {any} */ x) => Array.isArray(x)
  && (x[0] === '' || skips.folder(x[0]) === x[0]) && OTHER_CODE.has(x[1]) && Number.isSafeInteger(x[2]) && x[2] > 0);

// Queries: @def is the declaration node, @name is the name. The capture name of @def is the declaration kind (function, class, method…).
// @var is a top-level variable of the file (t929): extract decides the kind const or variable; with a function, a class or require as the value it is not that.
const JS_COMMON = `
(function_declaration name: (identifier) @name) @function
(generator_function_declaration name: (identifier) @name) @function
(class_declaration name: (_) @name) @class
(class name: (_) @name) @class
(method_definition name: (_) @name) @method
(variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @function
(variable_declarator name: (identifier) @name value: (class)) @class
(assignment_expression left: (member_expression property: (property_identifier) @name) right: [(arrow_function) (function_expression)]) @function
(pair key: [(property_identifier) (string)] @name value: [(arrow_function) (function_expression)]) @method
(program (lexical_declaration (variable_declarator name: (identifier) @name) @var))
(program (variable_declaration (variable_declarator name: (identifier) @name) @var))
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @name) @var)))
`;
const QUERY = {
  js: JS_COMMON + '(field_definition property: (property_identifier) @name value: [(arrow_function) (function_expression)]) @method\n',
  ts: JS_COMMON + `
(public_field_definition name: (property_identifier) @name value: [(arrow_function) (function_expression)]) @method
(abstract_class_declaration name: (_) @name) @class
(abstract_method_signature name: (_) @name) @method
(interface_declaration name: (_) @name) @interface
(type_alias_declaration name: (_) @name) @type
(enum_declaration name: (_) @name) @enum
`,
  php: `
(function_definition name: (name) @name) @function
(method_declaration name: (name) @name) @method
(class_declaration name: (name) @name) @class
(interface_declaration name: (name) @name) @interface
(trait_declaration name: (name) @name) @trait
(enum_declaration name: (name) @name) @enum
(namespace_definition name: (namespace_name) @name) @namespace
(program (const_declaration (const_element . (name) @name) @phpconst))
(class_declaration body: (declaration_list (const_declaration (const_element . (name) @name) @phpconst)))
(interface_declaration body: (declaration_list (const_declaration (const_element . (name) @name) @phpconst)))
`,
  py: `
(function_definition name: (identifier) @name) @function
(class_definition name: (identifier) @name) @class
(module (expression_statement (assignment left: (identifier) @name) @pyvar))
`,
};
QUERY.tsx = QUERY.ts;
QUERY.rs = rust.QUERY;
QUERY.css = css.QUERY;
QUERY.html = html.QUERY;

// Links (t839, I10): call sites. @callee is the name being called, @recv is what it is called on (a in a.b()), the kind is the node capture name:
// @call is a call, @new is new X(), @ref is a function passed as a value (list.map(cb), { cb: f }, x.onclick = f): it will be called later.
// Who calls whom is decided by links.js over the whole map: a file is parsed alone and does not know the names of its neighbors. So all calls are here, built-in ones too.
const JS_CALLS = `
(call_expression function: (identifier) @callee) @call
(call_expression function: (member_expression object: (_) @recv property: (property_identifier) @callee)) @call
(call_expression function: (subscript_expression object: (_) @recv index: (string (string_fragment) @callee))) @call
(new_expression constructor: (identifier) @callee) @new
(new_expression constructor: (member_expression object: (_) @recv property: (property_identifier) @callee)) @new
(arguments (identifier) @callee) @ref
(arguments (member_expression object: (_) @recv property: (property_identifier) @callee)) @ref
(pair value: (identifier) @callee) @ref
(assignment_expression right: (identifier) @callee) @ref
(variable_declarator name: (_) @lhs value: (call_expression function: (identifier) @req arguments: (arguments . (_) @spec)) (#eq? @req "require")) @import
(import_statement source: (string) @spec) @import
`;
const CALLS = {
  js: JS_CALLS,
  ts: JS_CALLS,
  tsx: JS_CALLS,
  php: `
(function_call_expression function: [(name) (qualified_name)] @callee) @call
(member_call_expression object: (_) @recv name: (name) @callee) @call
(nullsafe_member_call_expression object: (_) @recv name: (name) @callee) @call
(scoped_call_expression scope: (_) @recv name: (name) @callee) @call
(object_creation_expression [(name) (qualified_name)] @callee) @new
`,
  py: `
(call function: (identifier) @callee) @call
(call function: (attribute object: (_) @recv attribute: (identifier) @callee)) @call
(argument_list (identifier) @callee) @ref
(argument_list (attribute object: (_) @recv attribute: (identifier) @callee)) @ref
(import_from_statement) @import
(import_statement) @import
`,
  rs: rust.CALLS,
  css: css.CALLS,
  html: html.CALLS,
};
/** The link kind in the map: a call has no mark, n is new, r is passed as a value. */
const LINK = { call: '', new: 'n', ref: 'r' };
/** JS built-in objects: their methods are not project code. */
const GLOBALS = new Set(['JSON', 'Math', 'console', 'Object', 'Array', 'Promise', 'Number', 'String', 'Date', 'Reflect', 'Symbol', 'Buffer', 'Atomics', 'Intl', 'BigInt', 'RegExp', 'Error']);
/** Receiver "the object itself": the method is searched in the same class. */
const SELF = new Set(['this', 'self', 'cls', '$this', 'static']);
/** A longer receiver becomes "?": it cannot tell whose method is called anyway. */
const RECV_MAX = 40;

/** Declaration wrappers where its piece starts; a variable declaration only with one variable. */
const WRAP = new Set(['decorated_definition', 'lexical_declaration', 'variable_declaration', 'export_statement']);

/** Variable values that have their own declaration kind: a function or class is already in the map as function and class. */
const FUNC_VALUE = new Set(['arrow_function', 'function_expression', 'generator_function', 'function', 'class']);
/** Kinds of top-level variables (t929). */
const VARS = new Set(['const', 'variable']);
/** A declaring name, not a use: a parameter, a parse pattern. For a parameter with a default (n = LIMIT) the declaration is only the left part. @param {any} n */
function binds(n) {
  const p = n.parent;
  if (!p) return false;
  if (p.type === 'formal_parameters' || p.type === 'array_pattern' || p.type === 'rest_pattern' || p.type === 'object_pattern') return true;
  // Python parameters (t1677): def f(MAX, *MAX, **MAX), lambda MAX: …, MAX: int; for a default value the declaration is only the name.
  if (p.type === 'parameters' || p.type === 'lambda_parameters' || p.type === 'list_splat_pattern' || p.type === 'dictionary_splat_pattern') return true;
  if ((p.type === 'default_parameter' || p.type === 'typed_default_parameter') && p.childForFieldName('name')?.startIndex === n.startIndex) return true;
  if (p.type === 'typed_parameter' && p.namedChild(0)?.startIndex === n.startIndex) return true;
  // An import line (t971): import { A } from, import A from, import * as A introduce the name, they do not read it.
  if (p.type === 'import_specifier' || p.type === 'import_clause' || p.type === 'namespace_import') return true;
  const left = p.type === 'assignment_pattern' ? p.childForFieldName('left') : p.type === 'pair_pattern' ? p.childForFieldName('value')
    : p.type === 'required_parameter' || p.type === 'optional_parameter' ? p.childForFieldName('pattern') : null;
  return !!left && left.startIndex === n.startIndex;
}
/** Python and PHP nodes where the name is not read: import, declaration, type, namespace (t1677). */
const NOT_READ = new Set(['dotted_name', 'aliased_import', 'import_from_statement', 'import_statement', 'global_statement', 'nonlocal_statement',
  'object_creation_expression', 'named_type', 'qualified_name', 'namespace_name', 'namespace_use_clause', 'base_clause', 'class_interface_clause']);
/** The field of the node that holds n; '' means no field. @param {any} n */
function fieldOf(n) {
  const p = n.parent;
  for (let i = 0; i < p.childCount; i++) if (p.child(i).startIndex === n.startIndex && p.child(i).type === n.type) return p.fieldNameForChild(i) || '';
  return '';
}
/**
 * Python and PHP (t1677, d275): name n is a read of a constant, not its declaration, assignment, parameter, field name or call.
 * A call MAX() is already in the links by its own kind. @param {any} n
 */
function readsVar(n) {
  const p = n.parent;
  if (NOT_READ.has(p.type) || binds(n)) return false;
  // A::X: X is read, A is a class; const B = A: the first name is declared, the second is read.
  if (p.type === 'class_constant_access_expression' || p.type === 'const_element') return p.namedChild(0)?.startIndex !== n.startIndex;
  const f = fieldOf(n);
  if (p.type === 'assignment' || p.type === 'augmented_assignment') return f !== 'left';
  return !['name', 'function', 'attribute', 'alias', 'parameters'].includes(f);
}
/** The name is covered by a parameter of the enclosing function: function g(A) { return A } is not the top-level A. @param {any} n */
function shadowed(n) {
  for (let q = n.parent; q; q = q.parent) {
    const ps = q.childForFieldName('parameters') || q.childForFieldName('parameter');
    if (!ps) continue;
    if (ps.type === 'identifier' ? ps.text === n.text : ps.descendantsOfType(['identifier', 'shorthand_property_identifier_pattern']).some((/** @type {any} */ i) => i.text === n.text && (i.type !== 'identifier' || binds(i)))) return true;
  }
  return false;
}

/** Kinds inside which a function is a method. */
const CLASSY = new Set(['class', 'interface', 'trait', 'enum', 'impl']);

/**
 * The parser: web-tree-sitter from the vendor folder (wasm).
 * @param {{ vendor?: string }} [o]
 */
async function openParser(o = {}) {
  /** @type {Record<string, any>} */
  const langs = {};
  /** @type {Record<string, any>} */
  const parsers = {};
  /** @type {Record<string, any>} */
  const queries = {};
  /** @type {Record<string, any>} */
  const calls = {};
  const vendor = o.vendor || path.join(__dirname, 'vendor');
  const { Parser, Language, Query } = require(path.join(vendor, 'web-tree-sitter.cjs'));
  await Parser.init({ locateFile: (/** @type {string} */ f) => path.join(vendor, f) });
  // Versions come from the vendor.json list: another grammar may give other declarations, and the map header shows it.
  /** @type {{ packages: Record<string, { version: string }>, files: { file: string, package: string }[] }} */
  const list = JSON.parse(fs.readFileSync(path.join(vendor, 'vendor.json'), 'utf8'));
  const ver = (/** @type {string} */ file) => { const f = list.files.find((x) => x.file === file); return f ? `${f.package} ${list.packages[f.package].version}` : '?'; };
  return {
    name: `${ver('web-tree-sitter.wasm')} (wasm)`,
    grammars: Object.fromEntries(Object.entries(GRAMMAR).map(([l, f]) => [l, ver(f)])),
    /** The grammar loads at the first file of its language. @param {string} l */
    async ready(l) {
      // A page has style sheets inside.
      if (l === 'html') await this.ready('css');
      if (parsers[l]) return;
      langs[l] = await Language.load(path.join(vendor, GRAMMAR[l]));
      parsers[l] = new Parser(); parsers[l].setLanguage(langs[l]);
      queries[l] = new Query(langs[l], QUERY[l]);
      calls[l] = new Query(langs[l], CALLS[l]);
    },
    /** @param {string} l @param {string} text */
    parse(l, text) {
      // A file that takes too long (limit.js): the parser stops at the place it is in, and it has to forget that place before the next file.
      const stop = { progressCallback: limit.over };
      const tree = parsers[l].parse(text, null, stop);
      if (!tree) { parsers[l].reset(); throw new limit.Slow('разбор'); }
      // wasm memory is not collected by the garbage collector: the tree is deleted by hand after parsing a file.
      try {
        const got = { root: tree.rootNode, matches: queries[l].matches(tree.rootNode, stop), calls: calls[l].matches(tree.rootNode, stop), done() { tree.delete(); } };
        // A query that was stopped gives what it has found so far.
        if (limit.over()) throw new limit.Slow('поиск в дереве');
        return got;
      } catch (e) { tree.delete(); throw e; }
    },
    close() { for (const l of Object.keys(parsers)) { queries[l].delete(); calls[l].delete(); parsers[l].delete(); } },
  };
}

/** A node key, the same in both builds. @param {any} n */
const keyOf = (n) => `${n.startIndex}:${n.endIndex}:${n.type}`;

/**
 * The declarations of one file. Lines count from one, as in an editor; end is the last line of the declaration.
 * id is where the name starts: "line:column", both from one; the column is in characters of a JS string (UTF-16 code units, as in an editor),
 * not in UTF-8 bytes. An id does not repeat in one file: a getter and a setter on one line differ by the column. The key of I10 links is file + id.
 * @param {any} ps the parser from openParser
 * @param {string} lang
 * @param {string} text
 * @returns {{ symbols: { id: string, kind: string, name: string, q: string, start: number, end: number, sig: string }[], ns: string[], broken: boolean, calls: any[][], imports: string[][], packed?: boolean, uses?: any[][], parts?: any[][], scripts?: boolean, tight?: boolean }}
 */
function extract(ps, lang, text) {
  return limit.limited(() => extractNow(ps, lang, text));
}

/** @param {any} ps @param {string} lang @param {string} text @returns {ReturnType<typeof extract>} */
function extractNow(ps, lang, text) {
  if (lang === 'css') return css.extract(ps, text);
  if (lang === 'html') return html.extract(ps, text);
  let r = ps.parse(lang, text);
  const again = lang === 'rs' && r.root.hasError && rust.readable(text, r.root);
  if (again) { r.done(); r = ps.parse(lang, again); }
  try {
    /** @type {Map<string, { id: string, kind: string, name: string, node: any, q: string, start: number, end: number, sig: string }>} */
    const defs = new Map();
    /** @type {string[]} */
    const ns = [];
    for (const m of r.matches) {
      limit.tick();
      const def = m.captures.find((/** @type {any} */ c) => c.name !== 'name');
      const nm = m.captures.find((/** @type {any} */ c) => c.name === 'name');
      if (!def || !nm) continue;
      let name = nm.node.text;
      if (nm.node.type === 'string') name = name.replace(/^['"`]|['"`]$/g, '');
      if (!name) continue;
      if (def.name === 'namespace') { ns.push(name); continue; }
      let kind = def.name;
      if (kind === 'var') {
        const v = def.node.childForFieldName('value');
        if (v && (FUNC_VALUE.has(v.type) || (v.type === 'call_expression' && v.childForFieldName('function')?.text === 'require'))) continue;
        kind = def.node.parent.child(0).type === 'const' ? 'const' : 'variable';
      }
      // Python and PHP constants (t1677, d275): MAX = 5 at the module top level, const X in PHP are like const and variable in JS (t929).
      // In Python a constant is by convention an upper-case name; the rest at the top level is variable. lambda is a function as a value, it is not in the map.
      if (kind === 'pyvar') {
        if (def.node.childForFieldName('right')?.type === 'lambda') continue;
        kind = /^[A-Z_][A-Z0-9_]*$/.test(name) && /[A-Z]/.test(name) ? 'const' : 'variable';
      }
      if (kind === 'phpconst') kind = 'const';
      if (lang === 'rs') {
        name = name.replace(/^r#/, '');
        kind = rust.kindOf(def.node, kind, name);
        if (!kind) continue;
      }
      // The piece starts with a wrapper: a Python decorator, "const" of an arrow function, "export".
      let outer = def.node;
      for (let p = outer.parent; p && WRAP.has(p.type) && (p.type !== 'lexical_declaration' && p.type !== 'variable_declaration' || p.namedChildCount === 1); p = p.parent) outer = p;
      const nl = text.indexOf('\n', outer.startIndex);
      const line = text.slice(outer.startIndex, nl < 0 ? undefined : nl).trim();
      // The column is counted from the text. The parser column for a JS line is the same now (both builds, q-col.js), but in the tree-sitter C library it is in bytes:
      // the count by text does not depend on that.
      const at = nm.node.startIndex;
      const id = `${nm.node.startPosition.row + 1}:${at - text.lastIndexOf('\n', at - 1)}`;
      // For a variable the piece is the declaration line: a multi-line value (the HELP text) stayed as file lines,
      // otherwise the search by words (cli.js byWords) would rank such a constant above functions (t929).
      const start = outer.startPosition.row + 1;
      defs.set(keyOf(def.node), { id, kind, name, node: def.node, q: name, start, end: VARS.has(kind) ? start : def.node.endPosition.row + 1, sig: line.slice(0, SIG_MAX) });
    }
    // Nesting: the nearest ancestor declaration gives the full name (Class.method) and makes a function in a class a method (Python, Rust).
    // A Rust impl block is not a declaration, but its type is a part of the full name: Board.new.
    for (const d of defs.values()) {
      /** @type {string[]} */
      const chain = [];
      let parentKind = '';
      for (let p = d.node.parent; p; p = p.parent) {
        limit.tick();
        const up = defs.get(keyOf(p));
        const impl = !up && lang === 'rs' ? rust.implOf(p) : '';
        if (up) { chain.unshift(up.name); if (!parentKind) parentKind = up.kind; } else if (impl) { chain.unshift(impl); if (!parentKind) parentKind = 'impl'; }
      }
      if (chain.length) d.q = `${chain.join('.')}.${d.name}`;
      if (d.kind === 'function' && CLASSY.has(parentKind) && (lang === 'py' || lang === 'rs')) d.kind = 'method';
    }
    const symbols = [...defs.values()].map(({ id, kind, name, q, start, end, sig }) => ({ id, kind, name, q, start, end, sig }))
      .sort((a, b) => a.start - b.start || b.end - a.end);
    return { symbols, ns, broken: !!r.root.hasError, ...(lang === 'rs' ? rust.linksOf(r.calls, defs, keyOf) : linksOf(r.calls, defs, lang, r.root)) };
  } finally { r.done(); }
}

/** The call receiver as one string: this, a name, a chain of names (a.b.c); anything complex (a call, an index) is "?". @param {any} n */
function recvOf(n) {
  const t = n.text;
  return t.length <= RECV_MAX && /^[\w$]+(?:(?:\.|->|::)[\w$]+)*$/.test(t) ? t : '?';
}

/** The module string of require and import: 'x' and the path from path.join(__dirname, 'a', 'b.js') is './a/b.js'; anything else is ''. @param {any} n */
function specOf(n) {
  if (n.type === 'string') return n.text.slice(1, -1);
  if (n.type !== 'call_expression' || !/^path\.(?:join|resolve)$/.test(n.childForFieldName('function')?.text || '')) return '';
  const args = n.childForFieldName('arguments')?.namedChildren || [];
  if (!args.length || args[0].text !== '__dirname' || args.slice(1).some((/** @type {any} */ a) => a.type !== 'string')) return '';
  return ['.', ...args.slice(1).map((/** @type {any} */ a) => a.text.slice(1, -1))].join('/');
}

/**
 * Imports of one node: [local name, module, name in the module]. The name '*' in the module means the whole module (const m = require('./m'), import * as m),
 * 'default' is import m from. Python: from .board import read → ['read', '.board', 'read']; import a.b → ['a.b', 'a.b', '*'].
 * @param {any} m a query match @returns {string[][]}
 */
function importsOf(m) {
  const node = m.captures.find((/** @type {any} */ c) => c.name === 'import').node;
  /** @type {string[][]} */
  const out = [];
  if (node.type === 'variable_declarator') {
    const spec = specOf(m.captures.find((/** @type {any} */ c) => c.name === 'spec').node);
    const lhs = m.captures.find((/** @type {any} */ c) => c.name === 'lhs').node;
    if (!spec) return out;
    if (lhs.type === 'identifier') out.push([lhs.text, spec, '*']);
    else if (lhs.type === 'object_pattern') {
      for (const p of lhs.namedChildren) {
        if (p.type === 'shorthand_property_identifier_pattern') out.push([p.text, spec, p.text]);
        else if (p.type === 'pair_pattern' && p.childForFieldName('value')?.type === 'identifier') out.push([p.childForFieldName('value').text, spec, p.childForFieldName('key').text]);
      }
    }
  } else if (node.type === 'import_statement' && node.childForFieldName('source')) {
    const spec = node.childForFieldName('source').text.slice(1, -1);
    const clause = node.namedChildren.find((/** @type {any} */ c) => c.type === 'import_clause');
    for (const c of clause ? clause.namedChildren : []) {
      if (c.type === 'identifier') out.push([c.text, spec, 'default']);
      else if (c.type === 'namespace_import') { const id = c.namedChildren.find((/** @type {any} */ x) => x.type === 'identifier'); if (id) out.push([id.text, spec, '*']); }
      else if (c.type === 'named_imports') {
        for (const s of c.namedChildren) {
          if (s.type !== 'import_specifier') continue;
          const nm = s.childForFieldName('name')?.text;
          if (nm) out.push([s.childForFieldName('alias')?.text || nm, spec, nm]);
        }
      }
    }
  } else if (node.type === 'import_from_statement') {
    const spec = node.childForFieldName('module_name')?.text || '';
    for (const n of node.childrenForFieldName('name')) {
      if (n.type === 'aliased_import') out.push([n.childForFieldName('alias').text, spec, n.childForFieldName('name').text]);
      else out.push([n.text, spec, n.text]);
    }
  } else if (node.type === 'import_statement') {
    for (const n of node.childrenForFieldName('name')) {
      if (n.type === 'aliased_import') out.push([n.childForFieldName('alias').text, n.childForFieldName('name').text, '*']);
      else out.push([n.text, n.text, '*']);
    }
  }
  return out;
}

/**
 * File links (t839): calls is [name, line, id of the declaration the call is inside ('' means outside declarations), receiver, kind], empty tails cut;
 * imports is [local name, module, name in the module]. Repeats (the same call twice on a line) count once.
 * @param {any[]} matches @param {Map<string, any>} defs @param {string} lang @param {any} [root] the tree root, for variable uses
 * @returns {{ calls: any[][], imports: string[][] }}
 */
function linksOf(matches, defs, lang, root) {
  /** @type {any[][]} */
  const calls = [];
  /** @type {string[][]} */
  const imports = [];
  const seen = new Set();
  for (const m of matches) {
    const kind = m.captures.find((/** @type {any} */ c) => c.name === 'call' || c.name === 'new' || c.name === 'ref' || c.name === 'import');
    if (!kind) continue;
    if (kind.name === 'import') {
      for (const x of importsOf(m)) { const k = `i\0${x.join('\0')}`; if (!seen.has(k)) { seen.add(k); imports.push(x); } }
      continue;
    }
    const callee = m.captures.find((/** @type {any} */ c) => c.name === 'callee');
    const recv = m.captures.find((/** @type {any} */ c) => c.name === 'recv');
    // PHP: \N\f() and new \N\C: the name is the last, the namespace is already in the file record of the map.
    const name = callee.node.text.replace(/^.*\\/, '');
    if (!name) continue;
    let inId = '';
    for (let p = kind.node.parent; p; p = p.parent) { const d = defs.get(keyOf(p)); if (d) { inId = d.id; break; } }
    const row = [name, callee.node.startPosition.row + 1, inId, recv ? recvOf(recv.node) : '', LINK[/** @type {'call' | 'new' | 'ref'} */ (kind.name)]];
    while (row.length > 3 && row[row.length - 1] === '') row.pop();
    const k = row.join('\0');
    if (seen.has(k)) continue;
    seen.add(k);
    calls.push(row);
  }
  // Uses of top-level variables (t929): own ones and ones taken by name from a project module (const { DEFAULTS } = require('./settings')).
  // The kind is "by value": { ...DEFAULTS }, DEFAULTS.ui, module.exports = { DEFAULTS }. Other names are not searched: the map would swell (t839).
  const vars = new Set([...defs.values()].filter((d) => VARS.has(d.kind)).map((d) => d.name)
    // Python (t1677): from conf import MAX is a project module even without a dot (sys.path), like outer below.
    .concat(imports.filter((x) => (lang === 'py' || /^[./]/.test(x[1])) && x[2] !== '*' && x[2] !== 'default').map((x) => x[0])));
  // Python and PHP (t1677, d275): a read of a top constant: MAX in an expression, self::X and A::X in PHP (the receiver is a class, as for a method).
  if (vars.size && root) {
    const other = lang === 'py' || lang === 'php';
    for (const n of root.descendantsOfType(lang === 'php' ? ['name'] : ['identifier', 'shorthand_property_identifier'])) {
      if (!vars.has(n.text)) continue;
      const p = n.parent;
      if (!p || (other ? !readsVar(n) : binds(n)) || shadowed(n)) continue;
      if (other) {
        let inId = '';
        for (let q = p; q; q = q.parent) { const d = defs.get(keyOf(q)); if (d) { inId = d.id; break; } }
        const recv = p.type === 'class_constant_access_expression' ? recvOf(p.namedChild(0)) : '';
        const row = [n.text, n.startPosition.row + 1, inId, recv, 'r'];
        const k = row.join('\0');
        if (!seen.has(k)) { seen.add(k); calls.push(row); }
        continue;
      }
      if (p.type === 'variable_declarator' && p.childForFieldName('name')?.startIndex === n.startIndex) continue;
      // A call and new are already in the links by their own kind.
      if ((p.type === 'call_expression' && p.childForFieldName('function')?.startIndex === n.startIndex) || (p.type === 'new_expression' && p.childForFieldName('constructor')?.startIndex === n.startIndex)) continue;
      let inId = '';
      for (let q = p; q; q = q.parent) { const d = defs.get(keyOf(q)); if (d) { inId = d.id; break; } }
      const row = [n.text, n.startPosition.row + 1, inId, '', 'r'];
      const k = row.join('\0');
      if (seen.has(k)) continue;
      seen.add(k);
      calls.push(row);
    }
  }
  // A read of a project module field (cm.VENDOR, cm.MAX_BYTES): whose field it is is decided by links.js. A call cm.f() is already in the links.
  const mods = new Set(imports.filter((x) => /^[./]/.test(x[1]) && x[2] === '*').map((x) => x[0]));
  if (mods.size && root && lang !== 'py' && lang !== 'php') {
    for (const n of root.descendantsOfType('member_expression')) {
      const o = n.childForFieldName('object');
      const f = n.childForFieldName('property');
      if (!o || !f || o.type !== 'identifier' || f.type !== 'property_identifier' || !mods.has(o.text)) continue;
      const p = n.parent;
      if (p && (p.childForFieldName('function') || p.childForFieldName('constructor'))?.startIndex === n.startIndex && /^(?:call|new)_expression$/.test(p.type)) continue;
      let inId = '';
      for (let q = p; q; q = q.parent) { const d = defs.get(keyOf(q)); if (d) { inId = d.id; break; } }
      const row = [f.text, f.startPosition.row + 1, inId, o.text, 'r'];
      const k = row.join('\0');
      if (seen.has(k)) continue;
      seen.add(k);
      calls.push(row);
    }
  }
  // What certainly does not lead to project code does not go into the map, or the links would be three times the declarations (t839: 25 thousand lines on src, 1.1 MB):
  // calls on built-in objects (JSON.parse) and on external modules of the file (fs, path); by value only the file's own name or an import:
  // f(root), f(id) are almost always variables, not functions.
  // Python: import utils may be a project module (sys.path), so external ones exist only for JS and TS: a module without ./ and / is a package.
  const outer = new Set(lang === 'py' || lang === 'php' ? [] : imports.filter((x) => !/^[./]/.test(x[1])).map((x) => x[0]));
  const own = new Set([...defs.values()].map((d) => d.name).concat(imports.map((x) => x[0])));
  // A variable receiver (f(cur.plugins), LIMIT.tabs) is a data field, not a project method: as before t929, such links are not written.
  const ownRecv = new Set([...defs.values()].filter((d) => !VARS.has(d.kind)).map((d) => d.name).concat(imports.map((x) => x[0])));
  return {
    aliases: lang === 'py' || lang === 'php' || !root ? [] : aliasesOf(root, new Set([...defs.values()].filter((d) => d.q === d.name).map((d) => d.name))),
    calls: calls.filter((c) => {
      const base = String(c[3] || '').split(/\.|->|::/)[0];
      if (GLOBALS.has(base) || outer.has(base)) return false;
      return c[4] !== 'r' || (c[3] ? SELF.has(base) || ownRecv.has(base) : own.has(c[0]));
    }),
    imports,
  };
}

/**
 * An export under another name (t968): [name outside, local name]: module.exports = { stopping: stopping_ }, exports.a = b, export { b as a }.
 * Only the top declarations of a file: from these pairs links.js finds stopping_ for the call stop.stopping().
 * @param {any} root @param {Set<string>} top names of top declarations @returns {string[][]}
 */
function aliasesOf(root, top) {
  /** @type {string[][]} */
  const out = [];
  const add = (/** @type {string} */ outer, /** @type {any} */ v) => { if (v && v.type === 'identifier' && v.text !== outer && top.has(v.text)) out.push([outer, v.text]); };
  for (const st of root.namedChildren) {
    if (st.type === 'export_statement') {
      for (const sp of st.descendantsOfType('export_specifier')) {
        const name = sp.childForFieldName('name'); const alias = sp.childForFieldName('alias');
        if (name && alias) add(alias.text, name);
      }
      continue;
    }
    const a = st.type === 'expression_statement' ? st.namedChildren[0] : null;
    if (!a || a.type !== 'assignment_expression') continue;
    const left = a.childForFieldName('left')?.text || ''; const right = a.childForFieldName('right');
    if (/^(?:module\.)?exports$/.test(left) && right && right.type === 'object') {
      for (const p of right.namedChildren) {
        const k = p.type === 'pair' ? p.childForFieldName('key') : null;
        if (k && (k.type === 'property_identifier' || k.type === 'string')) add(k.type === 'string' ? k.text.slice(1, -1) : k.text, p.childForFieldName('value'));
      }
    } else {
      const m = /^(?:module\.)?exports\.([\w$]+)$/.exec(left);
      if (m) add(m[1], right);
    }
  }
  return out;
}

/** The file record fields that extract gives beyond declarations: ns, broken, links (t839), export under another name (t968), places in a page (html.js). Shared by build and the polling round (worker.js). @param {any} rec @param {any} x */
function fill(rec, x) {
  if (x.ns.length) Object.assign(rec, { ns: x.ns });
  if (x.broken) Object.assign(rec, { broken: true });
  if (x.packed) Object.assign(rec, { packed: true });
  if (x.uses && x.uses.length) Object.assign(rec, { uses: x.uses });
  if (x.parts && x.parts.length) Object.assign(rec, { parts: x.parts });
  for (const k of ['scripts', 'tight']) if (x[k]) Object.assign(rec, { [k]: true });
  if (x.calls.length) Object.assign(rec, { calls: x.calls });
  if (x.imports.length) Object.assign(rec, { imports: x.imports });
  if (x.aliases && x.aliases.length) Object.assign(rec, { aliases: x.aliases });
  return rec;
}

/**
 * Give the event loop back between files when more than YIELD_MS has passed since the last pause. This is not a limit: parsing one file is synchronous
 * (0.2 ms per KB, a 1 MB file takes about 200 ms), so in the program a separate process builds the map (t840).
 */
const YIELD_MS = 20;
const breathe = () => new Promise((res) => setImmediate(res));

/** The extraction rules version: other queries or another line count mean other declarations in the map though the format is the same. 3 adds the calls and imports links (t839).
 * 4 adds top-level variables (const, variable) and their uses (t929). 5 adds export under another name, aliases (t968).
 * 6: the import { A } from line is not a read of A (t971). 7 adds Python and PHP constants and their reads (t1677, d275).
 * 8 adds Rust. 9: Rust functions of impl dyn Trait and of types without a name (a slice, a tuple) are methods.
 * 10: Rust calls inside $( … )* and after &mut in a macro, a Rust function by value outside the arguments of a call.
 * 11: Rust calls in attributes and on types of the language, `use` lines of inner modules and of functions, variants under #[cfg].
 * 12: Rust names given by `use … as` in the text of a macro and to a module of the same folder, #[key = f], <f32 as Make>::new().
 * 13: a Rust name is looked for scope by scope, an inner module does not see the names of its file; Rust functions by value in brackets, closures and comparisons.
 * 14 adds CSS. 15 adds HTML. 16: signs of templates inside styles and scripts of HTML, names with a text of a template beside them.
 * 17: a Rust name that may come more ways than one is "maybe": by a `*`, under #[cfg], not pub; rows of imports have who sees them.
 * 18: the same for a Rust variable under #[cfg], and for a name that another block of the functions around has too.
 * 19: the same for a `*` of an enum or of the language, whose `use` lines are rows of imports now, and for #[cfg] inside a pattern.
 * 20: the same for a Rust name that the text of a macro brings or declares itself. */
const EXTRACT = 20;

/**
 * Build the code map of folder root. It writes nothing: writing is writeMap.
 * If cancelled (cancelled returned true), the header has cancelled: true and the map is incomplete; writeMap does not write such a map, readMap does not read it.
 * @param {string} root
 * gramFail: a language grammar did not load: the file goes to skipped.failed, the build goes on, and whoever builds reports the failure (t894).
 * was: the folders left out of the map that is replaced: they stay out if the list on disk is spoiled.
 * @param {{ vendor?: string, cancelled?: () => boolean, gramFail?: (lang: string, e: unknown) => void, was?: string[] }} [o]
 */
async function build(root, o = {}) {
  const t0 = performance.now();
  const stop = o.cancelled || (() => false);
  // The folder did not answer (t870): an error marked hung: an incomplete list would give an incomplete map. Repeat when the read returns (worker.js begin).
  const list = await projectFiles(root, stop);
  // No folder: an empty list with missing (t854, t861): the map would come out empty instead of an error.
  if (list.missing) throw new Error(`нет папки ${root}`);
  const now = await skips.load(root);
  const sift = sieve(now.broken ? o.was || [] : now.skip);
  const ps = await openParser(o);
  /** @type {any[]} */
  const files = [];
  /** @type {{ big: string[], minified: string[], links: string[], failed: string[], slow: string[] }} */
  const skipped = { big: [], minified: [], links: [], failed: [], slow: [] };
  /** Size and time of the files that took too long: they are not tried again until they change. @type {Record<string, number[]>} */
  const slowAt = {};
  let symbols = 0;
  let cancelled = false;
  let lastYield = performance.now();
  try {
    for (const e of list.entries) {
      if (stop()) { cancelled = true; break; }
      const rel = e.rel.split(path.sep).join('/');
      if (!sift.takes(rel, e.dir) || e.dir) continue;
      const lang = LANG_OF[path.extname(e.rel).toLowerCase()];
      if (MINIFIED.test(rel)) { skipped.minified.push(rel); continue; }
      const full = path.join(root, e.rel);
      let st;
      // A file read deadline (t870): if it hangs, the build breaks off with an error marked hung instead of waiting for the disk forever.
      const lp = fs.promises.lstat(full);
      try { st = await within(lp); } catch { skipped.failed.push(rel); continue; }
      if (st === HUNG) throw hungError(`файл ${full}`, lp);
      // A link to a file: git lists it, and readFile would follow it, even outside the project. Link folders are cut off by entriesOf.
      if (st.isSymbolicLink()) { skipped.links.push(rel); continue; }
      if (!st.isFile()) { skipped.failed.push(rel); continue; }
      if (st.size > MAX_BYTES) { skipped.big.push(rel); continue; }
      let buf;
      const rp = fs.promises.readFile(full);
      try { buf = await within(rp); } catch { skipped.failed.push(rel); continue; }
      if (buf === HUNG) throw hungError(`файл ${full}`, rp);
      // The grammar did not load (the file is damaged, removed by an antivirus): the file goes to failed, and the polling round will look at it again (t894).
      // An exception used to break the whole build: the project stayed without a map even after the grammar came back.
      if (ps.ready) {
        try { await ps.ready(lang); } catch (err) { skipped.failed.push(rel); if (o.gramFail) o.gramFail(lang, err); continue; }
      }
      let x;
      try { x = extract(ps, lang, buf.toString('utf8')); } catch (err) {
        if (err instanceof limit.Slow) { skipped.slow.push(rel); slowAt[rel] = [st.size, Math.round(st.mtimeMs)]; } else skipped.failed.push(rel);
        continue;
      }
      // mtime and size are a quick filter "the file was not touched"; whether the content changed is decided by the full sha1.
      files.push(fill({ file: rel, lang, size: st.size, mtime: Math.round(st.mtimeMs), sha1: crypto.createHash('sha1').update(buf).digest('hex'), symbols: x.symbols }, x));
      symbols += x.symbols.length;
      if (performance.now() - lastYield > YIELD_MS) { await breathe(); lastYield = performance.now(); }
    }
  } finally { ps.close(); }
  // A folder walk without git that was stopped by cancel also returns an incomplete list.
  if (stop()) cancelled = true;
  const head = {
    codemap: FORMAT, extract: EXTRACT, root, built: new Date().toISOString(), parser: ps.name, grammars: ps.grammars || null,
    // File selection rules: if they changed, the map composition is different.
    rules: { maxBytes: MAX_BYTES, minified: MINIFIED.source, vendor: VENDOR.source, skipDirs: [...SKIP], links: 'skip', langs: LANG_OF },
    git: list.git, gitignore: list.gitignore, files: files.length, symbols, ms: Math.round(performance.now() - t0), skipped, leftOut: sift.leftOut(), other: sift.other(),
  };
  if (skipped.slow.length) Object.assign(head, { slowAt });
  if (list.noIgnore) Object.assign(head, { noIgnore: list.noIgnore });
  if (list.cut) Object.assign(head, { cut: list.cut });
  if (cancelled) Object.assign(head, { cancelled: true });
  return { head, files };
}

/** The map lines: the header, then files in path order. @param {{ head: any, files: any[] }} map */
const toJsonl = (map) => [map.head, ...[...map.files].sort((a, b) => (a.file < b.file ? -1 : 1))].map((r) => JSON.stringify(r)).join('\n') + '\n';

/** Put the temp file in place of file; if that fails, the temp file is removed. The list of folders (skip.js) is written the same way. @param {string} tmp @param {string} file */
function moveOver(tmp, file) {
  // Windows: the file is busy for a moment: another program copy renames it or an antivirus opened it. Then rename gives EPERM, EACCES or EBUSY.
  // Repeat with a growing pause, like graceful-fs; the pause is random so two copies do not repeat attempts at the same moment.
  // Probe t856, two copies, 20 edits: without repeats 0-4 failures per run, with repeats none, waiting no more than 21 ms. If it fails, remove .tmp and throw.
  for (let i = 1; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (i >= RENAME_TRIES || !['EPERM', 'EACCES', 'EBUSY'].includes(/** @type {any} */ (e).code)) {
        try { fs.rmSync(tmp, { force: true }); } catch { /* no harm: the next write will overwrite it */ }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(Math.random() * 20 * i));
    }
  }
}

/**
 * Write the whole map: into a temp file, then rename, so a reader does not see half.
 * A cancelled map is not written: an incomplete map does not replace a full one.
 * @param {string} file @param {{ head: any, files: any[] }} map
 */
function writeMap(file, map) {
  if (map.head.cancelled) throw new Error('карта неполная: построение отменено');
  const tmp = `${file}.${process.pid}.tmp`;
  // The temp file is only a new one (wx), as with long prompts (t562, t903): a hard link or junction on its name would lead the write outside.
  // If the name is taken (a link, a leftover of a failure), remove the name itself, the linked file stays whole.
  const text = toJsonl(map);
  try { fs.writeFileSync(tmp, text, { flag: 'wx' }); } catch (e) {
    if (/** @type {any} */ (e).code !== 'EEXIST') throw e;
    fs.unlinkSync(tmp);
    fs.writeFileSync(tmp, text, { flag: 'wx' });
  }
  // A folder in place of the map (t1677, d293): rename onto it gives EPERM, eight repeats (~270 ms) do not help, and the map would never be written.
  // Like the map .gitignore (worker.js mapDir, t911): remove an empty one, move a non-empty one aside; a foreign thing is not deleted.
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) {
    try {
      try { fs.rmdirSync(file); } catch (e) {
        if (!['ENOTEMPTY', 'EEXIST'].includes(/** @type {any} */ (e).code)) throw e;
        fs.renameSync(file, `${file}.dir-${Date.now()}`);
      }
    } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') { try { fs.rmSync(tmp, { force: true }); } catch { /* the next write will overwrite it */ } throw e; } }
  }
  moveOver(tmp, file);
}

/**
 * The map file path stays inside the project (t1200, d277): only relative, without "..", a drive, ":" and control characters.
 * The map could be swapped (a committed map in a foreign repository): such a path would go into a file read and into the agent prompt.
 * @param {any} file
 */
function inside(file) {
  if (typeof file !== 'string' || !file || file.includes(':') || /[\u0000-\u001f]/.test(file)) return false;
  if (path.isAbsolute(file) || /^[\\/]/.test(file)) return false;
  return !file.split(/[\\/]/).includes('..');
}

/** The map text → the header and files; records with a path outside the project are dropped. @param {string} text */
function parseMap(text) {
  try {
    const lines = text.split('\n').filter(Boolean);
    const head = JSON.parse(lines[0]);
    if (head.codemap !== FORMAT || head.extract !== EXTRACT || head.cancelled) return null;
    return { head, files: lines.slice(1).map((l) => JSON.parse(l)).filter((r) => r && inside(r.file)) };
  } catch { return null; }
}

/** Read the map: the header and files. A different format version or a spoiled line means null (build anew). @param {string} file */
function readMap(file) {
  try { return parseMap(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/**
 * The same without stopping the thread (t1200, d267): the map executor does not stall on a hung disk.
 * If the read did not answer in time, it is a hungError (repeat when the read returns, like for project files); no map or a spoiled one means null.
 * @param {string} file
 */
async function readMapAsync(file) {
  const p = fs.promises.readFile(file, 'utf8').catch(() => null);
  const got = await within(p);
  if (got === HUNG) throw hungError(`карта ${file}`, p);
  return typeof got === 'string' ? parseMap(got) : null;
}

module.exports = { build, extract, fill, openParser, toJsonl, writeMap, moveOver, readMap, readMapAsync, inside, sieve, projectFiles, isCode, otherOf, LANG_OF, MAX_BYTES, MINIFIED, VENDOR, FORMAT, EXTRACT };
