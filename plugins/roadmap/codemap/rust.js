// @ts-check
// Rust in the code map: what of a .rs file goes into the map (index.js extract) and whom a call leads to (links.js).
// It is apart from the other languages: a method lies in an impl block, which is not a declaration with a name and may be in another file than
// the type; a name comes from a path (crate::board::Board), and a path follows files and modules; the text inside a macro call is not parsed
// by the grammar at all, it is a list of tokens, and tests are written almost only that way: assert_eq!(f(1), 2).
// A call in the map: the name, and as the receiver the text before the dot (self, board.list), or the path with "::" at the end (crate::board::),
// or "!" for a macro. Names brought by `use` are written with their full path, so links.js does not need the `use` lines of the caller.
// The rule for what is not sure: such a link is "maybe". It is neither exact nor left out, or a function in use would look like one nobody calls.
// Exact is only a name that comes one way. It is not sure next to a `*` in a function, on a way with a #[cfg], or not pub behind a `*`; nor is a call
// in the text of an attribute, it has "?" at the end of its row. The text of a macro is not read as code, so a name in it that also stands after its own
// `use`, const, static or let is not sure either; with a `use` the end is "*", and all declarations with the name count.
// A call through a `use` under #[cfg], or through a `pub use` of another file, is written with the name it has there; with `as` that is not the name of
// the declaration, so the linker keeps both ways: what a new name stands for (meanings) and under what names a declaration is called (calledAs).
// Not looked at: #[path], Cargo.toml, names in strings (#[serde(default = "f")]), declarations made by macros, the type of a variable (x.f() is found by the name of the method, as in the other languages).
'use strict';
const path = require('path');
const { tick } = require('./limit');

/** Declarations. A const inside a function and a type inside an impl are dropped by kindOf. */
const QUERY = `
(function_item name: (identifier) @name) @function
(function_signature_item name: (identifier) @name) @function
(struct_item name: (type_identifier) @name) @struct
(union_item name: (type_identifier) @name) @union
(enum_item name: (type_identifier) @name) @enum
(trait_item name: (type_identifier) @name) @trait
(type_item name: (type_identifier) @name) @type
(mod_item name: (identifier) @name body: (declaration_list)) @module
(macro_definition name: (identifier) @name) @macro
(const_item name: (identifier) @name) @const
(static_item name: (identifier) @name) @const
`;
/** What may be a call or a use of a name; linksOf looks into the nodes itself. */
const CALLS = `
(use_declaration) @use
(call_expression) @call
(struct_expression) @new
(macro_invocation) @macro
(macro_rule right: (token_tree) @tokens)
(attribute arguments: (token_tree)) @attr
(attribute value: (_) @value)
((attribute_item (attribute (identifier) @cfg)) (#eq? @cfg "cfg"))
(arguments [(identifier) (scoped_identifier) (generic_function)] @ref)
(field_initializer value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(shorthand_field_initializer (identifier) @ref)
(assignment_expression right: [(identifier) (scoped_identifier) (generic_function)] @ref)
(let_declaration value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(const_item value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(static_item value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(array_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
(tuple_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
(reference_expression value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(type_cast_expression value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(match_arm value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(closure_expression body: [(identifier) (scoped_identifier) (generic_function)] @ref)
(parenthesized_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
(binary_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
(enum_variant value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(return_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
(attribute value: [(identifier) (scoped_identifier) (generic_function)] @ref)
(block [(identifier) (scoped_identifier) (generic_function)] @ref)
((identifier) @const (#match? @const "^[A-Z][A-Z0-9_]*$"))
`;

/** Crates of the language itself: nothing of the project is there. */
const STD = new Set(['std', 'core', 'alloc', 'proc_macro']);
/** Names every file has without a declaration; the project may still declare its own ones. */
const PRELUDE = new Set(['Some', 'None', 'Ok', 'Err', 'Option', 'Result', 'Vec', 'String', 'Box', 'Default', 'From', 'Into', 'Iterator', 'drop',
  'bool', 'char', 'str', 'f32', 'f64', 'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'u8', 'u16', 'u32', 'u64', 'u128', 'usize']);
const STD_MACROS = new Set(('println print eprintln eprint format format_args write writeln vec panic assert assert_eq assert_ne debug_assert debug_assert_eq '
  + 'debug_assert_ne matches todo unimplemented unreachable dbg cfg concat env option_env file line column include include_str include_bytes module_path stringify '
  + 'compile_error thread_local').split(' '));
/**
 * Attributes of the language: the words in their brackets are never calls, as in #[cfg(any(unix, windows))].
 * test and bench are not here: those of the language have no brackets, so with brackets they are of another crate.
 */
const STD_ATTRS = new Set(('cfg derive allow warn deny forbid expect doc inline repr must_use deprecated link link_name link_section export_name no_mangle unsafe used target_feature '
  + 'instruction_set track_caller cold ignore should_panic macro_use macro_export path recursion_limit type_length_limit feature non_exhaustive proc_macro_derive '
  + 'diagnostic rustfmt clippy').split(' '));
/** Methods that values of the standard library have too: the only `push` of the project is not surely the one of x.push(), so such a link is "maybe". */
const STD_METHODS = new Set(('new default from into try_from try_into clone eq ne cmp partial_cmp hash fmt drop deref deref_mut borrow borrow_mut as_ref as_mut '
  + 'as_str as_bytes as_slice as_ptr as_deref to_string to_owned to_vec len is_empty push push_str pop insert remove get get_mut get_or_insert_with contains '
  + 'contains_key entry or_insert or_default clear extend append drain retain truncate resize reserve capacity first last split split_at splitn split_whitespace lines '
  + 'chars bytes trim trim_start trim_end starts_with ends_with strip_prefix strip_suffix find rfind replace parse repeat join concat sort sort_by sort_by_key dedup '
  + 'reverse swap iter iter_mut into_iter keys values next peek map map_err and_then or_else unwrap unwrap_or unwrap_or_else unwrap_or_default expect ok ok_or '
  + 'ok_or_else err is_some is_none is_ok is_err take filter filter_map flat_map flatten fold for_each collect count sum product min max min_by max_by '
  + 'min_by_key max_by_key any all position enumerate zip chain rev skip step_by take_while skip_while windows chunks copied cloned cycle nth abs pow sqrt floor ceil '
  + 'round lock read write flush read_line read_to_string read_to_end write_all write_str write_fmt seek send recv try_recv join spawn wait kill output status arg args '
  + 'env store load fetch_add poll wake exists is_file is_dir to_path_buf file_name parent extension with_extension display path metadata compare_exchange '
  + 'compare_exchange_weak fetch_sub assume_init into_inner elapsed checked_add checked_sub').split(' '));

/** What nearly every type of the language has itself: String::new() is not of a trait of the project that has new() too. */
const STD_MAKERS = new Set(['new', 'default', 'from', 'try_from']);
/** Does this type of the language have such a function itself. Numbers, str, Option and Result have no new(). @param {string} type @param {string} name */
const makes = (type, name) => STD_MAKERS.has(name) && !(name === 'new' && /^(?:\p{Ll}|Option$|Result$)/u.test(type));

/** Kinds of types: a method and an associated function belong to them. */
const TYPES = new Set(['struct', 'union', 'enum', 'trait', 'type']);
/** What a call without a receiver may lead to: a function or a tuple struct. */
const BARE = new Set(['function', 'struct', 'union']);
const VARS = new Set(['const', 'variable']);
/** What may be used without a receiver, by the kind of the row. @param {Sym} s @param {string} kind */
const isFree = (s, kind) => BARE.has(s.kind) || (kind === 'r' && VARS.has(s.kind)) || (kind === 'n' && s.kind === 'type');
/** A longer receiver before a dot becomes "?", as in the other languages. A path says exactly whose name it is, so it may be longer. */
const RECV_MAX = 40;
const PATH_MAX = 200;
/** Re-exports may go in a circle and make a path longer every time; a path of the sources is much shorter than this. */
const PARTS_MAX = 24;
/** So many modules looked through for one path: enough for hundreds of files with `pub use …::*`. */
const STEPS_MAX = 3000;

/** A name without r#. @param {string} s */
const plain = (s) => s.replace(/^r#/, '');
/** Names of types and constants start with a capital letter, those of variables, functions and modules do not, in any alphabet. @param {string} s */
const isCapital = (s) => /^(?:r#)?\p{Lu}/u.test(s);
/** Is it the name of a type: Board, f32. @param {string | undefined} s */
const isTypeName = (s) => !!s && (isCapital(s) || PRELUDE.has(s));

/**
 * A path as its parts: crate::a::B<T> → ['crate', 'a', 'B']; ::x::y → ['', 'x', 'y'] (surely a crate). null means it is not a path.
 * @param {any} n @returns {string[] | null}
 */
function partsOf(n) {
  if (!n) return null;
  switch (n.type) {
    case 'identifier': case 'type_identifier': case 'crate': case 'self': case 'super': case 'primitive_type': return [plain(n.text)];
    case 'metavariable': return n.text === '$crate' ? ['crate'] : null;
    case 'scoped_identifier': case 'scoped_type_identifier': {
      const p = n.childForFieldName('path');
      const up = p ? partsOf(p) : [''];
      const name = n.childForFieldName('name');
      return up && name ? [...up, plain(name.text)] : null;
    }
    case 'generic_type': case 'generic_type_with_turbofish': case 'reference_type': return partsOf(n.childForFieldName('type'));
    // <Board as Count>::f: the type itself; whether it is a type parameter is known to full().
    case 'bracketed_type': return partsOf(n.namedChild(0));
    case 'qualified_type': return partsOf(n.childForFieldName('type'));
    // dyn Shape + Send, (dyn Shape + Send), dyn for<'a> Fn(&'a u8): the first trait. A function type without a trait, fn(u8), has no name.
    case 'dynamic_type': case 'function_type': return partsOf(n.childForFieldName('trait'));
    case 'higher_ranked_trait_bound': return partsOf(n.childForFieldName('type'));
    // parse::<u8> by value.
    case 'generic_function': return partsOf(n.childForFieldName('function'));
    case 'bounded_type': return n.namedChildren.map(partsOf).find(Boolean) || null;
    case 'tuple_type': return n.namedChildCount === 1 && !n.children.some((/** @type {any} */ c) => c.type === ',') ? partsOf(n.namedChild(0)) : null;
    default: return null;
  }
}

/** The path by the trait of <f32 as Make>::new: Make::new; null for other paths. @param {any} n @returns {string[] | null} */
function traitPathOf(n) {
  const holder = n.type === 'scoped_identifier' ? n.childForFieldName('path') : null;
  const type = holder?.type === 'bracketed_type' ? holder.namedChild(0) : null;
  const trait = type?.type === 'qualified_type' ? partsOf(type.childForFieldName('alias')) : null;
  return trait && [...trait, plain(n.childForFieldName('name').text)];
}

/** A longer text of a type without a name is cut in a full name. */
const TYPE_MAX = 40;
/**
 * The type of an impl block: Board for impl<T> Count for crate::board::Board<T>, Shape for impl dyn Shape; '' for other nodes.
 * A slice, a tuple and the like have no name, there it is the type as it is written, without paths: [T], (A, Arc<B>). A dot parts full names, so it has none.
 * @param {any} n
 */
function implOf(n) {
  let type = n.type === 'impl_item' ? n.childForFieldName('type') : null;
  while (type && type.type === 'reference_type') type = type.childForFieldName('type');
  if (!type) return '';
  const name = (partsOf(type) || []).pop();
  return name || type.text.replace(/(?:\w*::)+|\./g, '').replace(/\s+/g, ' ').slice(0, TYPE_MAX).trim();
}

/**
 * What the text of a macro says of names itself: its `use` lines and the names after const, static and let. It is not read as code: where a name is seen
 * is not looked at, and of a `use` only its words. names: what the line may bring; variants: its `*` is of enums only; std: it leads into the language.
 * @typedef {{ words: string[], names: Set<string>, star: boolean, variants: boolean, std: boolean, as: string[][] }} Said
 * @param {any} tree a token_tree @returns {{ uses: Said[], names: Set<string> }}
 */
function saidIn(tree) {
  /** @type {Said[]} */
  const uses = [];
  /** @type {Set<string>} */
  const names = new Set();
  if (!/\b(?:use|const|static|let)\s/.test(tree.text)) return { uses, names };
  for (const n of tree.descendantsOfType(['use', 'const', 'static', 'let'])) {
    tick();
    const ends = n.type === 'use' ? [';'] : [';', '=', ':'];
    let line = '';
    for (let x = n.nextSibling; x && !ends.includes(x.text); x = x.nextSibling) line += /comment$/.test(x.type) ? ' ' : `${x.text} `;
    line = line.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/r#/g, '');
    /** Each word, and what is after it when a path or a new name goes on. */
    const words = [...line.matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*(::|as\b)?/gu)];
    const all = words.map((w) => w[1]);
    if (n.type === 'let') { for (const w of all) if (!isCapital(w)) names.add(w); continue; }
    if (n.type !== 'use') {
      // Not *const T, &'static T, const fn f and const { … }.
      const name = /^[\p{L}_]/u.test(line) && all[all[0] === 'mut' ? 1 : 0];
      if (name && !["'", '*'].includes(n.previousSibling?.text) && !/^(?:fn|unsafe|async|extern|move)$/.test(name)) names.add(name);
      continue;
    }
    // impl Fn() + use<'a>
    if (line.startsWith('<')) continue;
    const last = words.filter((w) => !w[2]).map((w) => w[1]);
    const stars = [...line.matchAll(/([\p{L}_][\p{L}\p{N}_]*)\s*::\s*(?:\{[^{}]*)?\*/gu)];
    uses.push({
      words: all,
      // use a::b::{self}: the module b.
      names: new Set(last.includes('self') ? all : last),
      star: line.includes('*'),
      variants: stars.length === line.split('*').length - 1 && stars.every((w) => isCapital(w[1])),
      std: STD.has(all[0]) && !line.startsWith('{'),
      as: words.flatMap((w, i) => (w[2] === 'as' && w[1] !== 'self' && all[i + 1] !== '_' ? [[all[i + 1], w[1]]] : [])),
    });
  }
  return { uses, names };
}

/** The kind of a declaration for the map; '' means it does not go there. @param {any} node @param {string} kind @param {string} name */
function kindOf(node, kind, name) {
  const holder = node.parent && node.parent.type === 'declaration_list' ? node.parent.parent : null;
  if (kind === 'type') return holder && holder.type === 'impl_item' ? '' : kind;
  if (kind !== 'const') return kind;
  if (name === '_' || !(holder || node.parent?.type === 'source_file')) return '';
  return node.type === 'static_item' && node.namedChildren.some((/** @type {any} */ c) => c.type === 'mutable_specifier') ? 'variable' : kind;
}

/** The first answer that is not empty, from the parent of a node upward. @template T @param {any} n @param {(p: any) => T | null} f @returns {T | null} */
function above(n, f) {
  for (let p = n.parent; p; p = p.parent) { tick(); const x = f(p); if (x) return x; }
  return null;
}
/** The names of the inline modules around a node: mod tests { … } → ['tests']. @param {any} n */
function modulesOf(n) {
  /** @type {string[]} */
  const out = [];
  for (let p = n.parent; p; p = p.parent) if (tick(), p.type === 'mod_item') out.unshift(plain(p.childForFieldName('name').text));
  return out;
}

/** The whole file; one the grammar did not make out may have no source_file at all. @param {any} n */
const isRoot = (n) => n.type === 'source_file' || (n.type === 'ERROR' && !n.parent);
/** The declarations of extern "C" { … } are seen next to it. @param {any} n @returns {any[]} */
const itemsOf = (n) => (n.type === 'foreign_mod_item' ? n.childForFieldName('body')?.namedChildren || [] : [n]);
/** Who sees a declaration or a `use` line, as it is written: pub, pub(crate); '' is only its own module. @param {string} text */
const visOf = (text) => (/^pub\b(?:\s*\([^)]*\))?/.exec(text)?.[0] || '').replace(/\s/g, '');

/** May the `*` after this path bring the name: one of an enum brings its variants, and they are not in the map. @param {string[]} parts @param {string} name */
const mayBring = (parts, name) => !isCapital(parts[parts.length - 1] || '') || isCapital(name);

/** @typedef {{ local: string, parts: string[], node: any, scope: any, cfg: string, vis: string }} Use one name of a `use` line and the scope where it is seen; local '*' is a whole module */

/** The names of one `use` line. @param {any} node @param {string} cfg its condition @returns {Use[]} */
function usesOf(node, cfg) {
  const scope = above(node, (p) => (['block', 'declaration_list'].includes(p.type) || isRoot(p) ? p : null));
  const vis = visOf(node.text);
  /** @type {Use[]} */
  const out = [];
  const add = (/** @type {string} */ local, /** @type {string[]} */ parts) => {
    if (local !== '_') out.push({ local, parts, node, scope, cfg, vis });
  };
  /** @type {[any, string[]][]} */
  const todo = [[node.childForFieldName('argument'), []]];
  for (let x = todo.pop(); x; x = todo.pop()) {
    const [n, up] = x;
    if (!n) continue;
    if (n.type === 'use_list') { for (const c of n.namedChildren) todo.push([c, up]); continue; }
    if (n.type === 'scoped_use_list') {
      const p = n.childForFieldName('path');
      todo.push([n.childForFieldName('list'), [...up, ...(p ? partsOf(p) || [] : [''])]]);
      continue;
    }
    if (n.type === 'use_wildcard') { add('*', [...up, ...(partsOf(n.namedChild(0)) || [])]); continue; }
    const as = n.type === 'use_as_clause';
    const own = partsOf(as ? n.childForFieldName('path') : n);
    if (!own) continue;
    // use a::b::{self}: the module b itself.
    const parts = own.length === 1 && own[0] === 'self' && up.length ? up : [...up, ...own];
    add(as ? plain(n.childForFieldName('alias').text) : parts[parts.length - 1], parts);
  }
  return out;
}

/**
 * The grammar does not know attributes in patterns and in the parameters of closures, S { #[cfg(unix)] path, .. }, and what follows them may be lost up to the end
 * of the function. Such an attribute is made a comment of the same length. The text with it, or '' when there is nothing to change.
 * @param {string} text @param {any} root the tree with errors
 */
function readable(text, root) {
  const got = text.replace(/(?:#\[[^\]]*\S\]\s*)+(?=(?:(?:(?:ref|mut)\s+|&\s*)*(?:r#)?[\p{L}_][\p{L}\p{N}_]*\s*(?:[,}|@]|:(?!:)))|\([^()]*\)\s*:)/gu, (all, i) => {
    const p = root.descendantForIndex(i).parent;
    if (/^(?:token_tree|field_declaration_list|enum_variant_list|field_initializer_list)$/.test((p?.type === 'attribute_item' ? p.parent : p)?.type)) return all;
    return all.replace(/#\[([^\]]*)\S\]/g, '/*$1*/');
  });
  return got === text ? '' : got;
}

/** Is a part of a pattern under #[cfg], see readable. @param {any} n */
function isHalf(n) {
  let p = n.previousSibling;
  while (p?.type === 'block_comment' && !p.text.startsWith('/*cfg(')) p = p.previousSibling;
  return p?.type === 'block_comment';
}
/** The variables of a pattern, true for those that are not only under #[cfg]; constants and types in it start with a capital letter. @param {any} n @param {Map<string, boolean>} into */
function namesIn(n, into) {
  for (const i of n.descendantsOfType(['identifier', 'shorthand_field_identifier'])) {
    tick();
    if (isCapital(i.text)) continue;
    let p = i;
    while (p && !isHalf(p) && p.id !== n.id) p = p.parent;
    into.set(plain(i.text), into.get(plain(i.text)) || !p || !isHalf(p));
  }
}

/** Words of the language that are also names: in the text of a macro the grammar gives them as words, Board::default() too. */
const WEAK = new Set(['default', 'union', 'gen']);
/** What a path in the text of a macro is made of. */
const PATH_TOKENS = new Set(['identifier', 'self', 'super', 'crate', 'primitive_type', 'metavariable', ...WEAK]);
/** Brackets with tokens in them, and $( … )* of a macro: a node with its own list. @param {any} n */
const isGroup = (n) => n.type === 'token_tree' || n.type === 'token_repetition';
/**
 * The variables made in the text of a macro: let x =, |x|, for x in, f(x: u8), Some(x) =>, each with the piece of the text where it is seen; half: only under #[cfg].
 * @typedef {{ name: string, from: number, to: number, half?: boolean }} Bound
 * @param {any} tree @returns {Bound[]}
 */
function boundIn(tree) {
  /** @type {Bound[]} */
  const out = [];
  const take = (/** @type {any[]} */ nodes, /** @type {number} */ from, /** @type {number} */ to, half = false) => {
    /** @type {Map<string, boolean>} */
    const names = new Map();
    // f(…) is not a variable.
    half ||= nodes.some((n) => n.text === '#' || (isGroup(n) && /#\s*\[\s*cfg\b/.test(n.text)));
    nodes.forEach((n, i) => { if (isGroup(n)) namesIn(n, names); else if (n.type === 'identifier' && !isCapital(n.text) && !(nodes[i + 1] && isGroup(nodes[i + 1]))) names.set(plain(n.text), true); });
    // In the pattern itself it is not a value either.
    for (const name of names.keys()) out.push({ name, from, to, half }, { name, from: nodes[0].startIndex, to: nodes[nodes.length - 1].endIndex });
  };
  /** @type {{ t: any, body: number }[]} body: the end of what follows the brackets, for the parameters of a function */
  const todo = [{ t: tree, body: 0 }];
  for (let x = todo.pop(); x; x = todo.pop()) {
    tick();
    const { t, body } = x;
    /** @type {any[]} */
    const c = t.children;
    const text = c.map((n) => (isGroup(n) ? '' : n.text));
    const isBlock = (/** @type {number} */ k) => !!c[k] && isGroup(c[k]) && c[k].child(0)?.text === '{';
    /** The first of these signs, or -1; '{' is a block. @param {number} k @param {string[]} signs */
    const next = (k, signs) => { for (; k < c.length; k++) if (signs.includes(text[k]) || (signs.includes('{') && isBlock(k))) return k; return -1; };
    /** The end of what starts here: the block when it is one, otherwise up to a comma or a semicolon. @param {number} k */
    const until = (k) => { if (isBlock(k)) return c[k].endIndex; const e = next(k, [',', ';']); return e < 0 ? t.endIndex : c[e].startIndex; };
    /** Is it right under #[cfg(…)], maybe among other attributes. @param {number} k */
    const isHalf = (k) => { while (text[k - 2] === '#' && isGroup(c[k - 1]) && c[k - 1].child(1)?.text !== 'cfg') k -= 2; return text[k - 2] === '#'; };
    /** Where the branch of a match starts. */
    let arm = 0;
    for (let i = 0; i < c.length; i++) {
      if (text[i + 1] === ':' && text[0] === '(') take([c[i]], t.startIndex, body || t.endIndex, isHalf(i));
      if (isGroup(c[i])) {
        // fn f(…) … { … } and fn f<T>(…) … { … }
        let f = i - 1;
        while (f >= 0 && text[f] !== 'fn' && text[f] !== ';' && !isGroup(c[f])) f--;
        const b = text[f] === 'fn' ? next(i + 1, ['{', ';']) : -1;
        todo.push({ t: c[i], body: b >= 0 && isBlock(b) ? c[b].endIndex : 0 });
        // A => { … } B => …: a comma is not needed there.
        if (text[i - 1] === '=>') arm = i + 1;
        continue;
      }
      if (text[i] === ',') arm = i + 1;
      if (text[i] === '=>') {
        // The words after `if` are not a pattern, but the variables are already seen there.
        // In x = f() => …, as select! has it, the pattern is over at the sign.
        const end = Math.min(...['if', '='].map((s) => text.indexOf(s, arm)).filter((k) => k >= 0), i);
        take(c.slice(arm, end), c[text[end] === 'if' ? end : i].startIndex, until(i + 1));
        arm = i + 1;
      }
      const sign = text[i] === 'let' ? '=' : text[i] === 'for' ? 'in' : text[i] === '|' && (!c[i - 1]?.isNamed || text[i - 1] === 'move') ? '|' : '';
      if (!sign) continue;
      const to = next(i + 1, [sign, ';']);
      if (to < 0 || text[to] !== sign) continue;
      const names = c.slice(i + 1, to);
      if (sign === '|') {
        // |x| -> T { … }
        const block = text[to + 1] === '->' ? next(to + 1, ['{']) : -1;
        take(names, c[to].startIndex, block < 0 ? until(to + 1) : c[block].endIndex);
        i = to;
      } else if (sign === '=' && !['if', 'while', '&&'].includes(text[i - 1])) {
        // Before the end of the line it is not made yet: let x = x();
        const end = next(to, [';']);
        if (end >= 0) take(names, c[end].startIndex, t.endIndex, isHalf(i));
      } else {
        const block = next(to, ['{']);
        if (block >= 0) take(names, c[block].startIndex, c[block].endIndex);
      }
    }
  }
  return out;
}

/**
 * The links of one file, as linksOf of index.js gives them. imports are the names of the `use` lines: other files get them through these (pub use),
 * and what a `*` or a `use` under #[cfg] brings is looked for over the whole map. A row: [local name, path, name there, where, how, pub], where is the full name
 * of the module or function with the line ('' is the file), how has 'c' for a line under #[cfg], 'b' for a `*` in a function, 'u' for a path whose first part
 * has variants itself. The path is empty for use unix as imp. A row with only a name is a declaration under #[cfg], of a macro with "!" after it.
 * aliases are the names given by `use … as` in the text of a macro, [new name, name]: where such a `use` leads is not known.
 * @param {any[]} matches @param {Map<string, any>} defs @param {(n: any) => string} keyOf
 * @returns {{ aliases: string[][], calls: any[][], imports: string[][] }}
 */
function linksOf(matches, defs, keyOf) {
  /** @type {Record<string, any[]>} */
  const by = { use: [], call: [], new: [], macro: [], tokens: [], attr: [], value: [], cfg: [], ref: [], const: [] };
  for (const m of matches) for (const c of m.captures) by[c.name].push(c.node);
  /** What is right under #[cfg(…)], by its key: the node and the text of the condition. @type {Map<string, { n: any, cfg: string }>} */
  const halves = new Map();
  for (const { parent: { parent: a } } of by.cfg) {
    let n = a.nextNamedSibling;
    while (n && /^(?:attribute_item|line_comment|block_comment)$/.test(n.type)) n = n.nextNamedSibling;
    for (const x of n ? itemsOf(n) : []) halves.set(keyOf(x), { n: x, cfg: cfgOf(x) + a.text });
  }
  /** The condition of a declaration or a `use` line; '' when it is always there. @param {any} n */
  function cfgOf(n) { return halves.get(keyOf(n))?.cfg || ''; }
  const uses = by.use.flatMap((n) => usesOf(n, cfgOf(n)));
  const own = new Set([...defs.values()].map((d) => d.name));
  /** The functions and modules with a declaration in them, by the name of the declaration: only such a name may hide another one. @type {Map<string, string[]>} */
  const holders = new Map();
  for (const d of defs.values()) if (d.q !== d.name && !/^(?:impl|trait)_item$/.test(d.node.parent.parent?.type || '')) holders.set(d.name, [...(holders.get(d.name) || []), d.q.slice(0, -d.name.length - 1)]);
  const ofStd = (/** @type {Use} */ u) => STD.has(u.parts[0]);
  /** A whole module brought by `use` may have any name. */
  let starred = uses.some((u) => u.local === '*' && !ofStd(u));
  const brought = new Set(uses.map((u) => u.local));
  /** @type {Map<string, string[]>} */
  const aliases = new Map();
  /** The texts of macros with what each of them says of names. */
  const texts = [...by.macro.flatMap((n) => n.namedChildren.filter((/** @type {any} */ t) => t.type === 'token_tree')), ...by.tokens].map((tree) => ({ tree, said: saidIn(tree) }));
  // cfg_if! { … use a::f; … }: the grammar does not read these lines, so what they bring is known only by name.
  for (const { said } of texts) {
    for (const u of said.uses) {
      starred ||= u.star;
      for (const w of u.words) brought.add(w);
      for (const x of u.as) aliases.set(x.join(' '), x);
    }
  }
  /** What the text of the macro that is looked through now says of names; null outside a macro. @type {ReturnType<typeof saidIn> | null} */
  let said = null;
  /**
   * May the name of a call, or the start of its path, be one that the text of the macro has itself: "*" by a `use`, "?" some other way or by a `use` of the language.
   * @param {string[]} parts
   */
  const doubtOf = (parts) => {
    if (!said || /^(?:crate|self|super|Self|)$/.test(parts[0])) return '';
    const from = said.uses.filter((u) => u.names.has(parts[0]) || (u.star && (!u.variants || isCapital(parts[0]))));
    return from.some((u) => !u.std) ? '*' : from.length || (parts.length === 1 && said.names.has(parts[0])) ? '?' : '';
  };
  /** @type {any[][]} */
  const calls = [];
  const seen = new Set();

  /** The variables a node makes, by the node: it is asked again for every name in it. @type {Map<string, Map<string, boolean>>} */
  const made = new Map();
  /** @param {any} n @param {any[]} nodes its patterns */
  const namesOf = (n, nodes) => {
    const key = keyOf(n);
    let got = made.get(key);
    if (!got) { made.set(key, (got = new Map())); for (const x of nodes) if (x) namesIn(x, got); }
    return got;
  };
  /** The names of a block: a variable is seen after its line, a constant in all of the block. One under #[cfg] may be not there. @type {Map<string, { name: string, after: number, cfg: string }[]>} */
  const blocks = new Map();
  const namesOfBlock = (/** @type {any} */ b) => {
    const key = keyOf(b);
    let got = blocks.get(key);
    if (got) return got;
    blocks.set(key, (got = []));
    for (const n of b.namedChildren) {
      const isConst = n.type === 'const_item' || n.type === 'static_item';
      /** @type {Map<string, boolean>} */
      const names = new Map();
      if (isConst) names.set(plain(n.childForFieldName('name').text), true);
      const p = n.type === 'let_declaration' && n.childForFieldName('pattern');
      if (p) namesIn(p, names);
      for (const [name, sure] of names) got.push({ name, after: isConst ? 0 : n.endIndex, cfg: sure ? cfgOf(n) : '?' });
    }
    return got;
  };
  const within = (/** @type {any} */ at, /** @type {any} */ n) => !!n && n.startIndex <= at.startIndex && at.endIndex <= n.endIndex;
  /** #[key = f()]: what the value means only the macro of the attribute knows, so its links are "maybe". */
  const values = by.value.filter((v) => v.type !== 'string_literal');
  const inAttr = (/** @type {any} */ n) => values.some((v) => within(n, v));
  /**
   * The name is a variable here, or a constant of a function, and not a name of the project. Only what is seen from this place counts:
   * a parameter of a closure is not seen after it, and in `let line = line(s)` the function is called.
   * "maybe": a name of a block may be nearer, it is there only under #[cfg], or it is a constant of the function around this one.
   * @param {string} name @param {any} at @returns {boolean | 'maybe'}
   */
  const isLocal = (name, at) => {
    let yes = /** @type {true | 'maybe'} */ (true), half = false;
    const has = (/** @type {any} */ n, /** @type {any[]} */ nodes) => { const sure = namesOf(n, nodes).get(name); half ||= sure === false; return sure; };
    for (let p = at.parent; p; p = p.parent) {
      switch (p.type) {
        case 'closure_expression': if (has(p, [p.childForFieldName('parameters')])) return yes; break;
        case 'block':
          for (const x of namesOfBlock(p)) if (x.name === name && x.after <= at.startIndex) { if (!x.cfg) return yes; half = true; }
          if ((holders.has(name) || usesIn(p).length) && gives(p, name)) yes = 'maybe';
          break;
        case 'for_expression': if (within(at, p.childForFieldName('body')) && has(p, [p.childForFieldName('pattern')])) return yes; break;
        case 'match_arm': {
          const m = p.childForFieldName('pattern');
          const cond = m?.childForFieldName('condition');
          if (m && has(p, m.namedChildren.filter((/** @type {any} */ x) => x.startIndex !== cond?.startIndex))) return yes;
          break;
        }
        case 'if_expression': case 'while_expression': {
          const cond = p.childForFieldName('condition');
          const inside = within(at, cond) || within(at, p.childForFieldName('consequence') || p.childForFieldName('body'));
          if (!inside || !cond) break;
          const lets = [cond, ...cond.namedChildren].filter((/** @type {any} */ x) => x.type === 'let_condition' && x.endIndex <= at.startIndex);
          for (const l of lets) if (has(l, [l.childForFieldName('pattern')])) return yes;
          break;
        }
        // Variables of the outer function are not seen inside an inner one, its constants are.
        case 'function_item':
          for (const x of p.childForFieldName('parameters')?.namedChildren || []) if (x.type === 'parameter' && has(x, [x.childForFieldName('pattern')])) { if (!cfgOf(x) && !isHalf(x)) return yes; half = true; }
          half ||= !!above(p, (b) => b.type === 'block' && namesOfBlock(b).some((x) => !x.after && x.name === name));
          return half && 'maybe';
        default:
      }
    }
    return half && 'maybe';
  };
  /** Is it a type or const parameter of a declaration around. @param {string} name @param {any} at */
  const isParam = (name, at) => !!above(at, (p) => (p.childForFieldName('type_parameters')?.namedChildren || [])
    .some((/** @type {any} */ t) => t.childForFieldName('name')?.text === name));

  /** The scope a name of a node is looked for in first: a block, an inline module or the file. An impl block and a trait give no names without a path. @param {any} n */
  const scopeOf = (n) => above(n, (p) => (p.type === 'block' || isRoot(p) || (p.type === 'declaration_list' && p.parent?.type === 'mod_item') ? p : null));
  /** The `use` names of a scope, by the scope. @type {Map<string, Use[]>} */
  const usesBy = new Map();
  for (const u of uses) { const k = keyOf(u.scope); const l = usesBy.get(k); if (l) l.push(u); else usesBy.set(k, [u]); }
  const usesIn = (/** @type {any} */ scope) => usesBy.get(keyOf(scope)) || [];
  /** Does a scope have a `*` that may bring this name. @param {any} s @param {string} name */
  const hasStar = (s, name) => usesIn(s).some((u) => u.local === '*' && mayBring(u.parts, name));

  /** What a scope declares itself: the kinds of the name (v a value, t a type or a module, m a macro) and its #[cfg]. @type {Map<string, Map<string, { kinds: string, cfg: string }[]>>} */
  const declared = new Map();
  const declaredIn = (/** @type {any} */ scope) => {
    const key = keyOf(scope);
    let got = declared.get(key);
    if (got) return got;
    declared.set(key, (got = new Map()));
    for (const n of scope.namedChildren.flatMap(itemsOf)) {
      const name = /_item$|^macro_definition$/.test(n.type) && n.childForFieldName('name');
      if (!name) continue;
      // struct Unit; and struct Pair(u8); are values too.
      const kinds = n.type === 'macro_definition' ? 'm' : n.type === 'struct_item' ? (n.childForFieldName('body')?.type === 'field_declaration_list' ? 't' : 'tv') : /^(?:function|const|static)_/.test(n.type) ? 'v' : 't';
      got.set(plain(name.text), [...(got.get(plain(name.text)) || []), { kinds, cfg: cfgOf(n) }]);
    }
    return got;
  };

  /**
   * What the `use` lines of one scope say about a name; see brings. Under #[cfg] it is never sure.
   * @param {string} name @param {any} scope @param {Use[]} near @returns {{ one: Use | null, how: string }}
   */
  const judge = (name, scope, near) => {
    /** Is the name given in a scope around too. @param {any} s @returns {boolean} */
    const around = (s) => s.type === 'block' && (gives(scopeOf(s), name) || around(scopeOf(s)));
    const mine = (declaredIn(scope).get(name) || []).some((d) => d.cfg);
    const std = near.every(ofStd);
    // #[cfg(unix)] use std::x::f; and otherwise f is the one of a `*` or of the file. Two such lines under two conditions are for all systems.
    const half = std && !mine ? near.every((u) => u.cfg && u.cfg === near[0].cfg) && (hasStar(scope, name) || around(scope)) : mine || near.some((u) => u.cfg);
    // Two names of one scope are of different kinds, as in use kit::{self, kit}.
    return half ? { one: null, how: 'c' } : { one: std || near.every((u) => u.parts.join('::') === near[0].parts.join('::')) ? near[0] : null, how: '' };
  };
  /** The module so many times above the one of a scope; null when it is in another file. @param {any} scope @param {number} times */
  const outside = (scope, times) => {
    let s = scope;
    for (let n = 0; s; s = scopeOf(s)) if (s.type !== 'block' && n++ === times) break;
    return s;
  };
  /**
   * What the `use` lines say about a name at a place. one: it is this `use` and nothing else. null in it: there are several, or something else may be meant
   * where the condition of the `use` does not hold; the resolver looks through all of them. how is the mark of the row in imports.
   * The scopes are asked from the inside out, as the language does it: in each one its declarations, its `use` lines, then its `*`. A module does not see
   * the names of the file around it, they come only by use super::*; and a name that both this `*` and another one bring is an error of the language.
   * @param {string} name @param {any} from the innermost scope @param {Use[]} opened @param {string} [kind] v, t or m, see declaredIn; '' is any @returns {{ one: Use | null, how: string } | null}
   */
  const bringsFrom = (name, from, opened, kind = '') => {
    if (!brought.has(name) && !holders.has(name)) return null;
    for (let scope = from; scope; scope = scopeOf(scope)) {
      const here = usesIn(scope);
      const near = here.filter((u) => u.local === name && !opened.includes(u));
      const mine = (declaredIn(scope).get(name) || []).filter((d) => d.kinds.includes(kind));
      if (mine.some((d) => !d.cfg) && (kind || !near.length)) return null;
      if (near.length) return judge(name, scope, near);
      const isBlock = scope.type === 'block';
      if (mine.length) return isBlock ? { one: null, how: '' } : null;
      for (const u of here) {
        if (u.local !== '*' || u.cfg || u.parts.some((p) => p !== 'super')) continue;
        const got = bringsFrom(name, outside(scope, u.parts.length), opened, kind);
        if (got) return got;
      }
      if (!isBlock) return null;
      if (hasStar(scope, name)) return { one: null, how: '' };
    }
    return null;
  };
  const brings = (/** @type {string} */ name, /** @type {any} */ at, /** @type {Use[]} */ opened, kind = '') => bringsFrom(name, scopeOf(at), opened, kind);

  /** The full name of the module or the declaration a scope belongs to; '' is the file. @param {any} scope */
  const placeOf = (scope) => (scope.type === 'source_file' ? '' : above(scope, (p) => defs.get(keyOf(p)))?.q || '');
  /** The conditions under which a scope gives a name itself; '' in it is always. @param {any} s @param {string} name */
  const given = (s, name) => [...usesIn(s).filter((u) => u.local === name), ...(declaredIn(s).get(name) || [])].map((x) => x.cfg);
  /** Does a scope give a name itself, or by a `*`. @param {any} s @param {string} name */
  const gives = (s, name) => hasStar(s, name) || given(s, name).length > 0;
  /** The last name asked for is, or may be, of a block, and a function between has one too in some other block: the answer is not sure then. */
  let mixed = false;
  /**
   * May a name of another block of the same function be taken for this one: the map knows only the function of a `use` line and of a declaration, not the block.
   * @param {string} name @param {any} at
   */
  const isAstray = (name, at) => {
    const places = [...uses.filter((u) => u.local === name && u.scope.type === 'block').map((u) => placeOf(u.scope)), ...(holders.get(name) || [])];
    if (!places.length) return false;
    let s = scopeOf(at), soft = false;
    /** The functions around that give it under #[cfg]: there it is not of another block. */
    const near = new Set();
    for (; s.type === 'block'; s = scopeOf(s)) {
      const cfgs = given(s, name);
      if (cfgs.includes('')) break;
      if (cfgs.length) near.add(placeOf(s));
      soft ||= gives(s, name);
    }
    const outer = placeOf(s);
    const q = above(at, (p) => defs.get(keyOf(p)))?.q || '';
    const is = places.some((place) => place.length > outer.length && !near.has(place) && (q === place || q.startsWith(`${place}.`)))
      || (soft && s.type === 'block' && places.filter((place) => place === outer).length > 1);
    // A module inside a function has no path from the file.
    if (!soft && s.type !== 'block' && outer === modulesOf(at).join('.')) return is;
    mixed ||= is;
    return false;
  };

  /** Does the start of the path of a `use` mean something else at a place than at the `use` itself. @param {string} first @param {any} at @param {Use} u */
  const isOther = (first, at, u) => {
    let s = scopeOf(at);
    while (s.type === 'block' && s.startIndex > u.scope.startIndex && !gives(s, first)) s = scopeOf(s);
    return s.startIndex > u.scope.startIndex;
  };

  /**
   * The path as seen from the file: `use` names opened, Self and super of an inline module replaced; null means it is not known (a type parameter).
   * @param {string[]} parts @param {any} at where it is written @param {Use[]} [opened] `use` names already opened on the way
   * @param {string} [kind] what a name without a path is: v, t or m, see declaredIn @returns {string[] | null}
   */
  function full(parts, at, opened = [], kind = '') {
    const [first, ...rest] = parts;
    if (first === 'Self') {
      const of = above(at, (p) => (p.type === 'impl_item' ? partsOf(p.childForFieldName('type')) || ['Self'] : p.type === 'trait_item' ? [plain(p.childForFieldName('name').text)] : null));
      return of && of[0] !== 'Self' ? full([...of, ...rest], at, opened) : null;
    }
    if (first === 'self' || first === 'super') {
      const mods = modulesOf(at);
      let n = 0;
      while (parts[n] === 'super') n++;
      const tail = first === 'self' ? rest : parts.slice(n);
      return n <= mods.length ? ['self', ...mods.slice(0, mods.length - n), ...tail] : [...Array(n - mods.length).fill('super'), ...tail];
    }
    if (first === 'crate' || first === '') return parts;
    if (isParam(first, at)) return null;
    const one = brings(first, at, opened, parts.length > 1 ? 't' : kind)?.one;
    const path = one ? full([...one.parts, ...rest], one.node, [...opened, one], kind) : parts;
    if (!path || /^(?:crate|self|super|)$/.test(path[0]) || STD.has(path[0]) || (PRELUDE.has(path[0]) && !own.has(path[0]))) return path;
    // The path starts where the `use` is written: use a::f outside, and use crate::b as a next to the call.
    const from = one ? one.node : at;
    return (one && one.scope.type !== 'block' && isOther(path[0], at, one)) || isAstray(path[0], at) ? ['self', ...modulesOf(from), ...path] : path;
  }

  /** The id of the declaration around a node. @param {any} at @returns {string} */
  const holderOf = (at) => above(at, (p) => defs.get(keyOf(p)))?.id || '';
  /**
   * @param {string} name @param {number} line @param {string} inId @param {string} recv @param {string} kind '' is a call, n is a struct with its fields, r is by value
   * @param {boolean | string} [unsure] it may be something else than a call; "*" is see doubtOf
   */
  const put = (name, line, inId, recv, kind, unsure = false) => {
    const row = [name, line, inId, recv, kind, unsure === '*' ? unsure : unsure ? '?' : ''];
    while (row.length > 3 && row[row.length - 1] === '') row.pop();
    const k = row.join('\0');
    if (seen.has(k)) return;
    seen.add(k);
    calls.push(row);
  };
  /** A name or a path: f(), a::b::f(), Board { … }, map(f). @param {string[] | null} parts @param {any} at @param {number} line @param {string} inId @param {string} kind @param {boolean} [unsure] */
  const putPath = (parts, at, line, inId, kind, unsure = false) => {
    if (!parts) return;
    const single = parts.length === 1;
    const doubt = doubtOf(parts), wide = doubt === '*';
    const local = single && isLocal(parts[0], at);
    if (local === true && !wide) return;
    unsure ||= !!local || inAttr(at);
    mixed = false;
    // What the names of the file open may be not what is meant.
    const got = wide ? parts : full(parts, at, [], kind === 'n' ? 't' : 'v');
    unsure ||= mixed;
    if (!got) { if (!single) put(parts[parts.length - 1], line, inId, '?', kind, doubt || unsure); return; }
    // f32::limit() may be a method of the project on a type of the language; the other paths into the language are not.
    if (!wide && (STD.has(got[0]) || (PRELUDE.has(got[0]) && !own.has(got[0]))) && !isTypeName(got[got.length - 2])) return;
    const name = got[got.length - 1];
    // By value a bare name is almost always a variable: only the file's own names and those a `use` may have brought are written.
    // So are the words of an attribute: rename(…) of #[serde(rename(…))] is not a function of another file.
    if ((kind === 'r' || unsure) && got.length === 1 && !own.has(name) && !starred && !brought.has(name)) return;
    const recv = got.length > 1 ? `${got.slice(0, -1).join('::')}::` : '';
    put(name, line, inId, recv.length > PATH_MAX ? '?' : recv, kind, doubt || unsure);
  };
  /** <String as Make>::new(): String has its own new(), so the trait says whose it is. @param {any} n @param {number} line @param {string} inId @param {string} kind */
  const putTrait = (n, line, inId, kind) => {
    const parts = traitPathOf(n);
    const type = parts && full(partsOf(n) || [], n);
    if (parts && type && (STD.has(type[0]) || PRELUDE.has(type[0])) && makes(type[type.length - 2], type[type.length - 1])) putPath(parts, n, line, inId, kind, true);
  };
  /** @param {string[] | null} parts @param {any} at @param {number} line @param {string} inId @param {boolean} [unsure] */
  const putMacro = (parts, at, line, inId, unsure = false) => {
    if (!parts || (parts.length === 1 && STD_MACROS.has(parts[0]) && !own.has(parts[0]))) return;
    const doubt = doubtOf(parts), wide = doubt === '*';
    const got = wide ? parts : full(parts, at, [], 'm');
    if (got && !STD.has(got[0])) put(got[got.length - 1], line, inId, '!', '', doubt || unsure || inAttr(at));
  };
  /** @param {string} name the attribute: case, case::one */
  const isStdAttr = (name) => STD_ATTRS.has(name.split('::')[0]);
  /**
   * The brackets of an attribute: #[case(f())], #[arg(value_parser = f)]. Only the macro of the attribute knows what its words mean, so the links are "maybe".
   * @param {string} name the attribute: case, case::one @param {any} tree @param {string} inId
   */
  const putAttr = (name, tree, inId) => {
    if (name !== 'cfg_attr') { if (!isStdAttr(name)) putTokens(tree, inId, true); return; }
    // cfg_attr(condition, attribute, attribute(…)): the condition is over at the first comma.
    /** @type {any[]} */
    const c = tree.children;
    let on = false, inner = '';
    for (const n of c) {
      if (isGroup(n)) { if (on && inner) putAttr(inner, n, inId); } else if (n.text === ',') { on = true; inner = ''; } else inner += n.text;
    }
  };

  /**
   * Calls in the tokens of a macro. The grammar gives them as a flat list: names, signs, nested brackets and repetitions $( … )*.
   * @param {any} tree a token_tree @param {string} inId @param {boolean} [unsure] it is the text of an attribute
   */
  function putTokens(tree, inId, unsure = false) {
    /** @type {Bound[] | null} */
    let bound = null;
    /**
     * Is a variable made in the text of the macro seen here.
     * @param {string} name @param {any} n @param {boolean} [sure] and surely this one: not only under #[cfg], and no function or `use` where it is seen
     */
    const isBound = (name, n, sure = false) => (bound ||= boundIn(tree)).some((b) => b.name === name && b.from <= n.startIndex && n.startIndex < b.to
      && !(sure && (b.half || /\b(?:fn|use)\s/.test(tree.text.slice(b.from - tree.startIndex, b.to - tree.startIndex)))));
    const todo = [tree];
    for (let t = todo.pop(); t; t = todo.pop()) {
      tick();
      /** @type {any[]} */
      const c = t.children;
      /** @type {string[]} */
      const text = c.map((x) => (isGroup(x) ? '' : x.text));
      const opens = (/** @type {number} */ i, /** @type {string} */ sign) => c[i]?.type === 'token_tree' && c[i].child(0)?.text === sign;
      const isName = (/** @type {number} */ i) => !!c[i] && PATH_TOKENS.has(c[i].type);
      /** Is it a type before the brackets of a body: fn f() -> Board {, impl Count for &mut Board {, impl<T> Board {. @param {number} k where its path starts @param {boolean} caps */
      const isType = (k, caps) => {
        let m = k - 1;
        while (text[m] === '&' || text[m] === 'mut' || text[m - 1] === "'") m -= text[m - 1] === "'" ? 2 : 1;
        // if x > LIMIT { compares.
        return ['->', 'for', 'impl', 'dyn'].includes(text[m]) || (!caps && /^>+$/.test(text[m] || ''));
      };
      /** Is it a whole value: an argument, an item of a list, a = f, a: f, x => f, &f. @param {number} k where its path starts @param {number} j what is after it */
      const isValue = (k, j) => {
        if (j < c.length && ![',', ';', ')', ']', '}', 'as'].includes(text[j])) return false;
        const before = text[text[k - 1] === 'mut' ? k - 2 : k - 1];
        // S { a, b } may be a pattern too.
        return ['(', '[', '=', '=>', ':', '&'].includes(before) || (before === ',' && text[0] !== '{');
      };
      for (let i = 0; i < c.length; i++) {
        if (isGroup(c[i])) {
          // #[case(f())], #![…]; cfg!(any(unix, windows)) has the same words as #[cfg(…)].
          const isAttr = opens(i, '[') && (text[i - 1] === '#' || (text[i - 1] === '!' && text[i - 2] === '#'));
          if (isAttr) {
            /** @type {any[]} */
            const inner = c[i].children;
            const k = inner.findIndex((x) => isGroup(x) || x.text === '=');
            const word = inner.slice(1, Math.max(k, 1)).map((x) => x.text).join('');
            // #[key = f]: all of it is looked through, a name before the sign is not a value.
            if (word && isGroup(inner[k])) putAttr(word, inner[k], inId); else if (word && !isStdAttr(word)) putTokens(c[i], inId, true);
          } else if (text[i - 1] !== '!' || text[i - 2] !== 'cfg') todo.push(c[i]);
          continue;
        }
        if (c[i].type !== 'identifier' && !WEAK.has(c[i].type)) continue;
        // f::<u8>(…): the types are skipped.
        let j = i + 1;
        if (text[j] === '::' && text[j + 1] === '<') {
          let open = 0;
          for (j++; j < c.length; j++) {
            if (/^<+$/.test(text[j])) open += text[j].length;
            else if (/^>+$/.test(text[j])) open -= text[j].length;
            if (open <= 0) { j++; break; }
          }
        }
        const caps = /^[A-Z][A-Z0-9_]*$/.test(text[i]);
        const macro = text[j] === '!' && c[j + 1]?.type === 'token_tree';
        const call = !macro && opens(j, '(');
        const body = !macro && !call && opens(j, '{');
        // In if x > LIMIT { … } it is a constant. A name of one letter is more often a struct.
        const made = body && /^[A-Z]/.test(text[i]) && !(caps && text[i].length > 1);
        const value = !macro && !call && !made && text[j] !== '::' && (caps || (!body && !isCapital(text[i])));
        if (!macro && !call && !made && !value) continue;
        const line = c[i].startPosition.row + 1;
        const name = plain(text[i]);
        if (text[i - 1] === '.') {
          if (!call) continue;
          let k = i;
          while (text[k - 1] === '.' && (isName(k - 2) || c[k - 2]?.type === 'integer_literal')) k -= 2;
          const recv = text.slice(k, i - 1).join('');
          put(name, line, inId, k === i || ['.', '::', '?'].includes(text[k - 1]) || recv.length > RECV_MAX ? '?' : recv, '', unsure);
          continue;
        }
        /** @type {string[] | null} */
        let parts = [name];
        let start = i;
        for (; text[start - 1] === '::'; start -= 2) {
          if (!isName(start - 2)) { parts = c[start - 2] && />$/.test(text[start - 2]) ? null : ['', ...parts]; break; }
          parts.unshift(text[start - 2] === '$crate' ? 'crate' : plain(text[start - 2]));
        }
        // A declaration inside a macro is not a call: fn f(…), struct S { … }, impl S { … }, impl T for S { … }, static mut N. And &mut f(…) is a call.
        const before = text[start - 1];
        if (['fn', 'struct', 'enum', 'union', 'trait', 'impl', 'for', 'const', 'static'].includes(before) || (before === 'mut' && text[start - 2] === 'static')) continue;
        if (body && isType(start, caps)) continue;
        if (!parts) { if (call) put(name, line, inId, '?', '', unsure); continue; }
        if (value && !caps) {
          if (!isValue(start, j)) continue;
          if (parts.length === 1 && (!(own.has(name) || starred || brought.has(name)) || isBound(name, c[i], true))) continue;
        }
        if (macro) putMacro(parts, c[i], line, inId, unsure);
        // A call of what looks like a variable, let f = …; f(), is not sure.
        else putPath(parts, c[i], line, inId, call ? '' : made ? 'n' : 'r', unsure || (parts.length === 1 && !isCapital(name) && isBound(name, c[i])));
      }
    }
  }

  for (const n of by.call) {
    let f = n.childForFieldName('function');
    // (f)(), but not (self.f)(): there f is a field.
    let bare = f;
    while (bare?.type === 'parenthesized_expression') bare = bare.namedChild(0);
    if (bare?.type !== 'field_expression') f = bare;
    if (f?.type === 'generic_function') f = f.childForFieldName('function');
    if (!f) continue;
    if (f.type === 'field_expression') {
      const field = f.childForFieldName('field');
      const recv = f.childForFieldName('value')?.text || '';
      if (field?.type !== 'field_identifier') continue;
      put(plain(field.text), field.startPosition.row + 1, holderOf(n), recv.length <= RECV_MAX && /^\w+(?:\.\w+)*$/.test(recv) ? recv : '?', '', inAttr(n));
    } else if (f.type === 'identifier') putPath(partsOf(f), f, f.startPosition.row + 1, holderOf(n), '');
    else if (f.type === 'scoped_identifier') {
      const name = f.childForFieldName('name');
      const parts = partsOf(f);
      // <[T]>::f() and the like: only the name is known.
      if (parts) { putPath(parts, f, name.startPosition.row + 1, holderOf(n), ''); putTrait(f, name.startPosition.row + 1, holderOf(n), ''); }
      else put(plain(name.text), name.startPosition.row + 1, holderOf(n), '?', '', inAttr(n));
    }
  }
  for (const n of by.new) { const t = n.childForFieldName('name'); if (t) putPath(partsOf(t), t, t.startPosition.row + 1, holderOf(n), 'n'); }
  for (const n of by.ref) {
    let out = n.parent;
    while (out?.type === 'parenthesized_expression') out = out.parent;
    // (f)() is found as a call.
    if (out?.type === 'call_expression') continue;
    if (n.parent?.type === 'attribute' && isStdAttr(n.parent.namedChild(0)?.text.replace(/\s/g, '') || '')) continue;
    putPath(partsOf(n), n, n.startPosition.row + 1, holderOf(n), 'r');
    putTrait(n, n.startPosition.row + 1, holderOf(n), 'r');
  }
  for (const n of by.macro) {
    tick();
    const m = n.childForFieldName('macro');
    const inId = holderOf(n);
    if (m) putMacro(partsOf(m), m, m.startPosition.row + 1, inId);
  }
  for (const { tree, said: words } of texts) if (tree.parent.childForFieldName('macro')?.text !== 'cfg') { said = words; putTokens(tree, holderOf(tree)); }
  said = null;
  for (const n of by.attr) putAttr(n.namedChild(0)?.text.replace(/\s/g, '') || '', n.childForFieldName('arguments'), holderOf(n));
  // Reads of constants. Those in the tokens of a macro are already found. A name of one letter is most often a type parameter.
  for (const n of by.const) {
    const p = n.parent;
    if (!p || p.type === 'token_tree' || (n.text.length < 2 && !own.has(n.text))) continue;
    const line = n.startPosition.row + 1;
    if (p.type === 'scoped_identifier') {
      // Only the end of a path is read: in A::b::C these are neither A nor b. A call and a value are already found by their own kind.
      if (p.childForFieldName('name')?.startIndex !== n.startIndex) continue;
      if (/^(?:use_|scoped_|call_|generic_f|macro_inv|arguments$|field_init|attribute$)/.test(p.parent?.type || '')) continue;
      putPath(partsOf(p), p, line, holderOf(n), 'r');
      continue;
    }
    const declared = p.type === 'const_item' || p.type === 'static_item';
    if (declared && p.childForFieldName('name')?.startIndex === n.startIndex) continue;
    if (/^(?:use_|scoped_|macro_|attribute|call_|generic_f|arguments$|field_init|const_param|enum_variant$)/.test(p.type)) continue;
    putPath([n.text], n, line, holderOf(n), 'r');
  }

  /** @type {Map<string, string[]>} */
  const imports = new Map();
  const putImport = (/** @type {string[]} */ row) => { while (row[row.length - 1] === '') row.pop(); imports.set(row.join('\0'), row); };
  for (const { n } of halves.values()) {
    const name = /_item$|^macro_definition$/.test(n.type) && n.childForFieldName('name');
    if (!name || (n.parent.type === 'declaration_list' && !/mod_item$/.test(n.parent.parent.type))) continue;
    putImport([plain(name.text) + (n.type === 'macro_definition' ? '!' : ''), '', '', placeOf(scopeOf(n)), 'c']);
  }
  for (const u of uses) {
    const isBlock = u.scope.type === 'block', where = placeOf(u.scope);
    const how = u.local !== '*' ? brings(u.local, u.node, [])?.how || '' : isBlock ? 'b' : u.cfg && 'c';
    // A block of no declaration, const _: () = { … }: the others of the module do not see its names.
    if (isBlock && !how && where === modulesOf(u.node).join('.')) continue;
    const got = full(u.parts, u.node, [u]);
    if (!got) continue;
    const start = brings(got[0], u.node, [u], got.length > 1 ? 't' : '')?.one === null ? 'u' : '';
    if (u.local === '*') putImport(['*', got.join('::'), '*', where, how + start, u.vis]);
    else putImport([u.local, got.slice(0, -1).join('::'), got[got.length - 1], where, how + start, u.vis]);
  }
  return { aliases: [...aliases.values()], calls, imports: [...imports.values()] };
}

/** The last part of a full name: 'Board' for 'tests.Board'. @param {string} q */
const last = (q) => q.slice(q.lastIndexOf('.') + 1);
/** Does a row of imports lead into the language. @param {string[]} r */
const isStd = (r) => STD.has((r[1] || '').split('::')[0]);

/**
 * Whom a call leads to, over the whole map: resolve of links.js for .rs files, and byPath for a name asked with its module.
 * @typedef {import('./links').Sym} Sym
 * @typedef {{ file: string, inner: string[] }} Mod a file and the inline modules in it
 * calledAs: the other names a declaration with this name is called by. handedOn: what a file gives to others by a `pub use`.
 * @param {Map<string, { rec: any, syms: Sym[], byId: Map<string, Sym> }>} files all files of the map @param {Map<string, Sym[]>} byName
 * @param {(s: Sym) => string} parentOf @param {string} project the project folder: its name is most often the name of its crate
 */
function linker(files, byName, parentOf, project) {
  const isRust = (/** @type {string} */ file) => files.get(file)?.rec.lang === 'rs';
  /** The Rust declarations with a name. @param {string} name */
  const named = (name) => (byName.get(name) || []).filter((s) => isRust(s.file));
  const { join, dirname: up, basename } = path.posix;

  /** use a::deep as low, in all files: low → deep, and back. @type {Map<string, Set<string>>} */
  const meant = new Map();
  /** @type {Map<string, Set<string>>} */
  const renamed = new Map();
  for (const { rec } of files.values()) {
    if (rec.lang !== 'rs') continue;
    for (const [local, name] of [...(rec.imports || []).filter((/** @type {string[]} */ r) => !isStd(r)).map((/** @type {string[]} */ r) => [r[0], r[2]]), ...(rec.aliases || [])]) {
      if (local === name || !name) continue;
      for (const [m, from, to] of /** @type {[Map<string, Set<string>>, string, string][]} */ ([[meant, local, name], [renamed, name, local]])) { const s = m.get(from); if (s) s.add(to); else m.set(from, new Set([to])); }
    }
  }
  /** All names behind this one, a chain of new names to its end; without the name itself. @param {Map<string, Set<string>>} by @param {string} name @returns {string[]} */
  const chain = (by, name) => { const got = new Set([name]); for (const n of got) for (const x of by.get(n) || []) got.add(x); got.delete(name); return [...got]; };
  const meanings = (/** @type {string} */ name) => chain(meant, name);
  const calledAs = (/** @type {string} */ name) => chain(renamed, name);

  /** @type {Map<string, Map<string, Sym[]>>} file → full name → declarations */
  const fullNames = new Map();
  const at = (/** @type {string} */ file, /** @type {string} */ q) => {
    let m = fullNames.get(file);
    if (!m) {
      fullNames.set(file, (m = new Map()));
      for (const s of files.get(file)?.syms || []) { const l = m.get(s.q); if (l) l.push(s); else m.set(s.q, [s]); }
    }
    return m.get(q) || [];
  };

  /**
   * The root files of the crate of a file: src/lib.rs and src/main.rs are two crates over the same files.
   * A file of src/bin, and one of tests, examples and benches outside src, is a crate of its own.
   * @param {string} file @returns {string[]}
   */
  function rootsOf(file) {
    if (/^(?:lib|main)\.rs$/.test(basename(file)) || /(?:^|\/)src\/bin\/[^/]+\.rs$/.test(file)) return [file];
    for (let d = up(file); ; d = up(d)) {
      const got = ['lib.rs', 'main.rs'].map((n) => join(d, n)).filter(isRust);
      if (got.length) return got;
      if (d === up(d)) return [file];
    }
  }
  /** The folder with the files of the modules declared in a file. @param {string} file */
  const folderOf = (file) => (basename(file) === 'mod.rs' || rootsOf(file).includes(file) ? up(file) : file.replace(/\.rs$/, ''));
  /** The file of a module declared in this one. @param {Mod} m @param {string} name @returns {Mod | null} */
  function childOf(m, name) {
    const dir = join(folderOf(m.file), ...m.inner);
    const file = [join(dir, `${name}.rs`), join(dir, name, 'mod.rs')].find((f) => f !== m.file && isRust(f));
    return file ? { file, inner: [] } : null;
  }
  /** The modules above: for a file of a crate with lib.rs and main.rs there are two. @param {Mod} m @returns {Mod[]} */
  function parentsOf(m) {
    if (m.inner.length) return [{ file: m.file, inner: m.inner.slice(0, -1) }];
    if (rootsOf(m.file).includes(m.file)) return [];
    const dir = basename(m.file) === 'mod.rs' ? up(up(m.file)) : up(m.file);
    return [join(dir, 'mod.rs'), `${dir}.rs`, join(dir, 'lib.rs'), join(dir, 'main.rs')].filter((f) => f !== m.file && isRust(f)).map((file) => ({ file, inner: [] }));
  }

  /** Crate name → its src/lib.rs. The map has no Cargo.toml, so the name is that of the folder. @type {Map<string, Mod[]> | null} */
  let crates = null;
  const crateOf = (/** @type {string} */ name) => {
    if (!crates) {
      crates = new Map();
      for (const file of files.keys()) {
        const m = /^(?:(.*)\/)?src\/lib\.rs$/.exec(file);
        if (!m) continue;
        const key = basename(m[1] || project.replace(/\\/g, '/')).replace(/-/g, '_');
        crates.set(key, [...(crates.get(key) || []), { file, inner: [] }]);
      }
    }
    return crates.get(name) || [];
  };

  /** The inline modules around a declaration with this full name. @param {string} file @param {string} q @returns {string[]} */
  function innerOf(file, q) {
    /** @type {string[]} */
    const inner = [];
    for (const p of q.split('.')) { if (!at(file, [...inner, p].join('.')).some((s) => s.kind === 'module')) break; inner.push(p); }
    return inner;
  }
  /** What the `use` lines of a module or a function bring, by its full name; '' is the file. @type {Map<string, Map<string, string[][]>>} */
  const brought = new Map();
  const importsOf = (/** @type {string} */ file, /** @type {string} */ where) => {
    let m = brought.get(file);
    if (!m) {
      brought.set(file, (m = new Map()));
      for (const row of files.get(file)?.rec.imports || []) { const k = row[3] || ''; const l = m.get(k); if (l) l.push(row); else m.set(k, [row]); }
    }
    return m.get(where) || [];
  };
  /**
   * A path as it is seen from a declaration: from its function when that has `use` lines, then from its inline module, then from the file:
   * such a module is most often tests with `use super::*`.
   * @param {string} file @param {string} q the full name of the declaration @param {string[]} parts @param {boolean} [all] what is nearer is not sure @returns {Found | null}
   */
  function reach(file, q, parts, all = false) {
    const inner = innerOf(file, q);
    const names = q ? q.split('.') : [];
    let got = /** @type {Found | null} */ (null);
    /** A function has a `*` of what is not in the map, or a `use` of the name under #[cfg] that leads out of it: the name may be from there. */
    let blind = false;
    /** The name is declared in a function only under #[cfg]. */
    let half = false;
    const doubt = (/** @type {Found | null} */ x) => (x && blind ? { ...x, maybe: true } : x);
    const has = (/** @type {string[]} */ where) => at(file, [...where, parts[0]].join('.')).length > 0;
    const strays = (/** @type {string[]} */ where, /** @type {Found | null} */ here) => (!here && (has(where) || importsOf(file, where.join('.')).some((r) => r[0] === parts[0]))) || leaks({ file, inner: where }, parts);
    for (let n = names.length; n > inner.length; n--) {
      const where = names.slice(0, n);
      const rows = importsOf(file, where.join('.')), own = has(where);
      // A name without a path is never one of a type.
      if ((!rows.length && !own) || !at(file, where.join('.')).some((s) => !TYPES.has(s.kind))) continue;
      const here = walk({ file, inner: where }, parts);
      blind ||= strays(where, here);
      half ||= rows.some((r) => r[0] === parts[0] && !r[2]);
      got = joined(got, here);
      // The search takes a declaration and leaves out a `use` of that name in another block.
      if (all && own) for (const r of rows) if (r[0] === parts[0] && r[2] && !r[4]) got = joined(got, walk({ file, inner }, [...(r[1] ? r[1].split('::') : []), r[2], ...parts.slice(1)], true));
      if (got && !got.open && !all) return doubt(got);
    }
    const out = walk({ file, inner }, parts);
    blind ||= half && !out && strays(inner, out);
    got = doubt(joined(got, out));
    if (got || !inner.length) return got;
    // A module does not see the names of its file, so they come some other way: by a macro, or by a `*` of what is not in the map.
    got = walk({ file, inner: [] }, parts);
    return got && { ...got, maybe: true };
  }
  /**
   * May a `*` of a module or a function bring the start of a path from outside the map: from the language, a crate that is not there, an enum.
   * @param {Mod} m @param {string[]} parts @param {Mod} [from] who asks, when m is behind a `*` itself @param {Set<string>} [seen] @returns {boolean}
   */
  function leaks(m, parts, from, seen = new Set()) {
    if (/^(?:crate|self|super|)$/.test(parts[0]) || seen.has(idOf(m))) return false;
    seen.add(idOf(m));
    const where = m.inner.join('.');
    // A type that is another name of one from outside.
    if (from && at(m.file, [...m.inner, parts[0]].join('.')).some((s) => { const path = s.kind === 'type' && aliased(s); return path && !walk(m, path); })) return true;
    return importsOf(m.file, where).some((r) => {
      if (!r[2] || (r[0] !== '*' && (!from || r[0] !== parts[0])) || (from && !r[5] && !sees(from, '', m))) return false;
      const path = r[1] ? r[1].split('::') : [];
      const ends = (/** @type {string[]} */ tail) => (isStd(r) ? null : walk({ file: m.file, inner: innerOf(m.file, where) }, [...path, ...tail], !r[4]?.includes('u')));
      // The file of a module is found only by what is in it.
      if (r[0] !== '*') return !ends([r[2]])?.to.length && !ends([r[2], '*'])?.mods?.length;
      const got = ends(['*']);
      // A variant is not a type or a module, so a longer path does not start with it.
      return got?.mods?.length && !got.lost.length ? got.mods.some((x) => leaks(x, parts, from || m, seen)) : mayBring(path, parts.length > 1 ? '' : parts[0]);
    });
  }
  /** Two answers of which either may be right. @param {Found | null} a @param {Found | null} b @returns {Found | null} */
  const joined = (a, b) => (a && b ? { to: [...new Set([...a.to, ...b.to])], type: a.type || b.type, foreign: a.foreign && b.foreign, maybe: a.maybe || b.maybe, lost: [...a.lost, ...b.lost], open: b.open } : a || b);
  /** The declarations a type name means where s is written; empty when it is not known: a type parameter, a type made by a macro, an alias. @param {Sym} s @param {string} type */
  const typesAt = (s, type) => (reach(s.file, parentOf(s), [type])?.to || []).filter((t) => TYPES.has(t.kind) && t.kind !== 'type');
  /** Methods and constants in the impl blocks of all types with this name. @param {string} type @param {string} name */
  const membersOf = (type, name) => named(name).filter((s) => (s.kind === 'method' || VARS.has(s.kind)) && last(parentOf(s)) === type);
  /**
   * The members of a type; they may lie in another file than the type. foreign: all of them are written where this name means another type,
   * so they are only "maybe". They are not dropped: an impl block may name its type by a path, and of two types under different #[cfg]
   * a path comes to the first one.
   * @param {string} type @param {string} name @param {Sym[]} decls the declarations of the type, empty when not known @param {string} near a file to prefer
   * @param {boolean} [others] with those of the same type in other files too: such a method is there under another #[cfg] or comes from a trait
   */
  function ownMembers(type, name, decls, near, others = false) {
    const all = membersOf(type, name);
    const here = all.filter((s) => s.file === near);
    if (here.length) return { to: others ? all.filter((s) => s.file === near || typesAt(s, type).some((t) => decls.includes(t))) : here, foreign: false };
    const isOther = (/** @type {Sym} */ s) => { const is = typesAt(s, type); return is.length > 0 && !is.some((t) => decls.includes(t)); };
    return { to: all, foreign: all.length > 0 && decls.length > 0 && all.every(isOther) };
  }
  /** The path of the type behind `type Name = a::B<T>;`, from the signature; null when it does not fit there or is not a path. @param {Sym} s @returns {string[] | null} */
  function aliased(s) {
    const m = /=\s*(?:&\s*(?:'\w+\s+)?(?:mut\s+)?)?((?:\w+::)*\w+)\s*[<;]/.exec(s.sig);
    return m && m[1] !== s.name ? m[1].split('::') : null;
  }
  /**
   * The methods written in traits, and by value the constants: a type has them without a declaration of its own. Those of impl dyn Trait lie outside the trait.
   * @param {string} name @param {boolean} byValue
   */
  const ofTraits = (name, byValue) => named(name).filter((s) => (s.kind === 'method' || (byValue && VARS.has(s.kind))) && at(s.file, parentOf(s)).some((p) => p.kind === 'trait' && p.start <= s.start && s.end <= p.end));

  /**
   * What is at the end of a path. type: the path came to a type, and to are its members; foreign: see ownMembers; maybe: there are variants, and not all of them
   * are in the map or lead to one place; lost: the paths of variants that led nowhere, so what is at their end counts by name;
   * open: the name is there only under #[cfg] or comes by a `*` of a function, so an outer scope may have it too; mods: the modules a path with `*` comes to.
   * @typedef {{ to: Sym[], type?: string, foreign?: boolean, maybe?: boolean, lost: string[][], open?: boolean, mods?: Mod[] }} Found
   */
  /** Answers already found: the same path is asked by many calls. @type {Map<string, Found | null>} */
  const walked = new Map();
  /** The searches that go on now: one that comes to itself is a circle and not a path that leads nowhere. */
  const going = new Set();
  /** The searches inside one another, and the modules looked through by all of them. */
  let depth = 0, steps = 0;
  const idOf = (/** @type {Mod} */ m) => `${m.file}:${m.inner.join('.')}`;
  const askOf = (/** @type {Mod} */ m, /** @type {string[]} */ asked, /** @type {boolean} */ ready, /** @type {number} */ names, /** @type {number} */ hops, /** @type {Mod | null} */ by) => [idOf(m), asked, ready, names, hops, by && idOf(by)].join('\0');
  /**
   * The declarations at the end of a path, seen from a module.
   * The near places are looked at first; modules with `*` and other crates only when nothing nearer has the name.
   * @param {Mod} start @param {string[]} asked @param {boolean} [ready] see opened of a step @param {number} [names] see tail of a step @param {number} [hops] see hops of a step @param {Mod | null} [by] see by of a step @returns {Found | null}
   */
  function walk(start, asked, ready = false, names = Infinity, hops = 0, by = null) {
    const ask = askOf(start, asked, ready, names, hops, by);
    let got = walked.get(ask);
    // The empty answer is written first: the search asks for types itself, and a circle must end.
    if (got !== undefined) return got;
    walked.set(ask, null);
    going.add(ask);
    if (!depth++) steps = 0;
    got = search(start, asked, ready, names, hops, by);
    going.delete(ask);
    // A part of an answer that was cut short is not kept.
    if (--depth && steps >= STEPS_MAX) walked.delete(ask); else walked.set(ask, got);
    return got;
  }
  /** Does a module see what another one has with these words before it. @param {Mod} from @param {string} vis see visOf @param {Mod} m */
  function sees(from, vis, m) {
    const tops = (vis === 'pub' ? [from] : vis === 'pub(crate)' ? rootsOf(m.file).map((file) => ({ file, inner: [] })) : vis === 'pub(super)' ? parentsOf(m) : [m]).map(idOf);
    let l = [from];
    while (l.length && !l.some((x) => tops.includes(idOf(x)))) l = l.flatMap(parentsOf);
    return l.length > 0;
  }
  /** @param {Mod} start @param {string[]} asked @param {boolean} ready @param {number} names @param {number} hops @param {Mod | null} by @returns {Found | null} */
  function search(start, asked, ready, names, hops, by) {
    /**
     * m, parts: the module and the path from it; opened: the path is that of a `use` of this module, so its start is not looked for
     * in the other `use` lines, linksOf has opened them.
     * tail: so many last parts are the name behind a `*`; the parts before them are where the `*` leads. From a type it brings only variants of an enum.
     * hops: how many times the path to a `*` itself went through another `*`; once is enough, two such lines in one module would go round for long.
     * by: the module with that `*`; sure: nothing on the way is a `*` of a function, under #[cfg] or not seen from that module.
     * @typedef {{ m: Mod, parts: string[], opened: boolean, tail: number, hops: number, by: Mod | null, sure: boolean }} Step
     * @type {Step[]}
     */
    const near = [{ m: start, parts: asked, opened: ready, tail: names, hops, by, sure: true }];
    /** What is behind a `*`, and other crates: a crate gives way to a `*` met with it, and waits in later. */
    let [stars, crates, later] = /** @type {Step[][]} */ ([[], [], []]);
    const seen = new Set();
    /** What is not sure is apart: it never ends the search, and with it the whole answer is "maybe". */
    const to = new Set(/** @type {Sym[]} */ ([])), perhaps = new Set(/** @type {Sym[]} */ ([]));
    let found = false, settled = false, wide = false, type = '', own = false, foreign = false, maybe = false, closed = false, outer = false;
    const lost = /** @type {string[][]} */ ([]), ends = /** @type {Mod[]} */ ([]);
    const take = (/** @type {Sym[]} */ syms, /** @type {boolean} */ sure, others = false) => {
      for (const s of syms) (sure ? to : perhaps).add(s);
      [found, settled] = [true, settled || sure];
      if (others) foreign = true; else if (syms.length) own = true;
    };
    for (;;) {
      const step = near.shift();
      if (!step) {
        if (closed || (settled && !wide)) break;
        if (later.length && !found) { near.push(...later); later = []; continue; }
        if (found) crates = [];
        if (!stars.length && !crates.length) break;
        near.push(...stars);
        later = crates;
        [stars, crates] = [[], []];
        continue;
      }
      const { m, parts, opened, tail } = step;
      const [first, ...rest] = parts;
      const key = `${askOf(m, parts, opened, tail, step.hops, step.by)}\0${step.sure}`;
      if (first === undefined || parts.length > PARTS_MAX || seen.has(key)) continue;
      // What is not looked through may have the name too.
      if (++steps > STEPS_MAX) { maybe = true; lost.push(asked); break; }
      seen.add(key);
      /** The module whose `*` came to its end here. */
      const via = parts.length === tail ? step.by : null;
      const go = (/** @type {Step[]} */ queue, /** @type {Mod[]} */ mods, /** @type {string[]} */ path, /** @type {Partial<Step>} */ more = {}) => { for (const x of mods) queue.push({ ...step, opened: false, by: via ? null : step.by, ...more, m: x, parts: path }); };
      // The module itself: does a path lead into the map.
      if (first === '*') { take([], true); ends.push(m); continue; }
      if (first === 'crate') { go(near, rootsOf(m.file).map((file) => ({ file, inner: [] })), rest); continue; }
      // linksOf writes self as the file itself, with the inline modules after it, and super as the module above the file.
      if (first === 'self') { go(near, [{ file: m.file, inner: [] }], rest); continue; }
      if (first === 'super') { go(near, parentsOf({ file: m.file, inner: [] }), rest); continue; }
      if (first === '') { go(near, crateOf(rest[0]), rest.slice(1)); continue; }
      const where = m.inner.join('.');
      const rows = importsOf(m.file, where);
      /** The module of a function: a path in it is most often written from there. */
      const base = { file: m.file, inner: innerOf(m.file, where) };
      /** The name is declared here only under #[cfg]. */
      const half = rows.some((r) => r[0] === first && !r[2]);
      if (half && !via) { wide = true; outer ||= m === start; }
      const isSure = (/** @type {string} */ vis) => step.sure && (!via || (!half && sees(via, vis, m)));
      const isOpen = (/** @type {Sym} */ s) => isSure(visOf(s.sig));
      const here = at(m.file, [...m.inner, first].join('.'));
      const inners = here.filter((s) => s.kind === 'module');
      // The name is of the language, or without the condition it comes by a `*`.
      if (rows.some((r) => r[0] === first && ((isStd(r) && !here.length) || (/c/.test(r[4]) && leaks(m, parts))))) maybe = true;
      if (!rest.length) for (const s of here) take([s], isOpen(s)); else {
        const types = here.filter((s) => TYPES.has(s.kind));
        const real = types.filter((s) => s.kind !== 'type');
        for (const s of types) {
          if (s.kind !== 'type') continue;
          const path = aliased(s);
          if (!path) { closed = true; continue; }
          if (types.length > 1) maybe = true;
          let mods = [base];
          // In a function: what it does not have itself is of the functions around and of its module.
          if (m.inner.length > base.inner.length && !/^(?:self|super)$/.test(path[0])) {
            const got = reach(m.file, where, [...path, ...rest]);
            if (!got) continue;
            take(got.to, isOpen(s), got.foreign);
            type ||= got.type || '';
            maybe ||= !!got.maybe;
            lost.push(...got.lost);
            continue;
          }
          for (; path[0] === 'self' || path[0] === 'super'; path.shift()) if (path[0] === 'super') mods = mods.flatMap(parentsOf);
          go(near, mods, [...path, ...rest], { sure: isOpen(s) });
        }
        if (real.length && rest.length < tail) {
          const got = rest.length === 1 ? ownMembers(first, rest[0], real, real[0].file, true) : { to: [], foreign: false };
          take(got.to, real.every(isOpen), got.foreign);
          type = first;
        }
        const child = childOf(m, first);
        // A module written twice is for different systems; what one of them brings may be out of the map.
        if (inners.length + Number(!!child) > 1) maybe = true;
        if (inners.length) go(near, [{ file: m.file, inner: [...m.inner, first] }], rest, { sure: inners.every(isOpen) });
        // The line `mod b;` is not in the map, so whether another module sees it is not known.
        if (child) go(near, [child], rest, { sure: isSure('') });
      }
      if (!opened) {
        // A declaration and a `use` of one name are two things of different kinds, or variants, and such a `use` has a mark; of two blocks see reach.
        const named = here.length > inners.length;
        // Only a name with variants may be of the function itself.
        const mods = base.inner.length === m.inner.length ? [m] : [m, base];
        for (const [local, from, name, , how = '', vis = ''] of rows) {
          const path = from ? from.split('::') : [];
          const raw = how.includes('u');
          const places = raw ? mods : [base];
          const sure = isSure(vis) && !/[bc]/.test(how);
          if (local === '*') {
            const far = parts.length > tail;
            // One variant may have the name at once and the other behind one more `*`.
            if (far && step.hops) continue;
            if (how.includes('b')) { if (m !== start) continue; wide = outer = true; }
            go(stars, places, [...path, ...parts], { opened: !raw, sure, by: far ? step.by : base, tail: far ? tail : parts.length, hops: step.hops + Number(far) });
            continue;
          }
          if (local !== first || !name || (named && !how)) continue;
          path.push(name, ...rest);
          if (!how.includes('c')) { go(near, places, path, { opened: !raw, sure }); continue; }
          // A variant is looked for by itself: that another one is found does not end its search.
          wide = true;
          outer ||= m === start;
          const on = via ? null : step.by;
          if (places.some((x) => going.has(askOf(x, path, !raw, tail, step.hops, on)))) continue;
          const got = places.reduce((/** @type {Found | null} */ a, x) => joined(a, walk(x, path, !raw, tail, step.hops, on)), null);
          if (!got) { lost.push(path); continue; }
          take(got.to, false, got.foreign);
          type ||= got.type || '';
          // Without a declaration it is a variant of an enum.
          maybe ||= !!got.maybe || !got.to.length;
          lost.push(...got.lost);
        }
      }
      // A function has no crates of its own: its module is asked after it.
      if (rest.length && !(where && at(m.file, where).some((s) => s.kind !== 'module'))) go(crates, crateOf(first), rest);
    }
    maybe ||= [...perhaps].some((s) => !to.has(s));
    return found ? { to: [...new Set([...to, ...perhaps])], type: type || undefined, foreign: foreign && !own, maybe, lost, open: outer, mods: ends } : null;
  }

  /** The declarations of the project that other files get from a file by a name it does not declare itself. @param {string} file @param {string} name */
  const handedOn = (file, name) => (walk({ file, inner: [] }, [name])?.to || []).filter((s) => s.kind !== 'module');

  /** The modules of files above a file, from the root of its crate: ['util', 'text'] for src/util/text.rs. @param {string} file */
  function modsOf(file) {
    const root = rootsOf(file)[0];
    if (root === file) return [];
    return path.posix.relative(up(root), file).replace(/(?:\/mod)?\.rs$/, '').split('/');
  }
  /** The declarations by a name with its path, as Rust writes it: crate::a::f, a::Board::new, side_kit::open. @param {string} asked @returns {Sym[]} */
  function byPath(asked) {
    const parts = asked.replace(/!$/, '').split(/::|\./).map(plain);
    while (['', 'self', 'super'].includes(parts[0])) parts.shift();
    const name = parts[parts.length - 1];
    if (parts.length < 2) return [];
    const crate = crateOf(parts[0]).map((m) => m.file);
    const tail = `.${parts.join('.')}`;
    const rest = `.${parts.slice(1).join('.')}`;
    const got = named(name).filter((s) => {
      const whole = `.${[...modsOf(s.file), s.q].join('.')}`;
      return parts[0] === 'crate' ? whole === rest : whole.endsWith(tail) || (whole === rest && rootsOf(s.file).some((r) => crate.includes(r)));
    });
    if (got.length) return got;
    // The path of a `pub use`.
    const roots = [...files.keys()].filter((file) => isRust(file) && rootsOf(file)[0] === file);
    return [...new Set(roots.flatMap((file) => walk({ file, inner: [] }, parts[0] === 'crate' ? parts.slice(1) : parts)?.to || []))].filter((s) => isRust(s.file));
  }

  /**
   * Whom a path may lead to by the names at its end, when the map does not have the way there; all of it is "maybe", but for a method of a type with one name.
   * @param {string[]} parts @param {string} kind the kind of the row @returns {import('./links').Hit | null}
   */
  function guess(parts, kind) {
    const name = parts[parts.length - 1];
    const type = parts[parts.length - 2];
    const byValue = kind === 'r';
    const hit = (/** @type {Sym[]} */ found, /** @type {string} */ how, maybe = true) => { const to = [...new Set(found)]; return to.length ? { to, maybe: maybe || to.length > 1, how } : null; };
    const alone = () => [name, ...meanings(name)].flatMap(named).filter((s) => isFree(s, kind));
    if (type === undefined) return hit(alone(), 'name');
    // $t::f() in a macro: what $t is, a type or a module, only those who call the macro know.
    if (type.startsWith('$')) return hit([...alone(), ...named(name).filter((s) => s.kind === 'method')], 'name');
    const std = STD.has(parts[0]);
    if (std && !isTypeName(type)) return null;
    if (std || (parts.length === 2 && PRELUDE.has(type))) {
      // A type of the language: it has functions of its own, which the map does not know, so f32::max() is only "maybe" the one of the project.
      const by = membersOf(type, name).filter((s) => (s.kind === 'method' || byValue) && !typesAt(s, type).length);
      return by.length || !makes(type, name) ? hit([...by, ...ofTraits(name, byValue)], by.length ? 'class' : 'name') : null;
    }
    if (!isCapital(type)) return hit(alone(), 'name');
    // The path did not come to the type: a macro made it, its crate is named otherwise than the folder, or it is a namesake from a foreign crate.
    const names = [type, ...meanings(type)];
    const known = names.flatMap(named).filter((s) => TYPES.has(s.kind));
    const others = known.map((s) => (s.kind === 'type' && aliased(s) || []).pop()).filter((t) => typeof t === 'string');
    const by = [...new Set([...names, ...others])].flatMap((t) => membersOf(t, name)).filter((s) => s.kind === 'method' || byValue);
    if (by.length) return hit(by, 'class', parts.length > 2 || names.length > 1 || others.length > 0);
    return known.length ? hit(ofTraits(name, byValue), 'name') : null;
  }
  /** What is found, and what the variants that led nowhere may be. @param {Found | null} got @param {string} kind @returns {Sym[]} */
  const allOf = (got, kind) => (got ? [...new Set([...got.to, ...got.lost.flatMap((path) => guess(path, kind)?.to || [])])] : []);

  /**
   * @param {string} file @param {any[]} row a call of the map: name, line, declaration around, receiver, kind, is it unsure
   * @returns {import('./links').Hit | null}
   */
  function resolve(file, row) {
    const got = near(file, row);
    const [name, , , recv = '', kind = '', unsure] = row;
    if (unsure !== '*' || recv === '!') return got;
    // A `use` in the text of a macro may bring any declaration with the name.
    const others = guess([...recv.split('::').slice(0, -1), name], kind);
    return got && others ? { ...got, to: [...new Set([...got.to, ...others.to])] } : got || others;
  }
  /** Whom a call leads to by what is around it, see resolve. @param {string} file @param {any[]} row @returns {import('./links').Hit | null} */
  function near(file, row) {
    const [name, , inId, recv = '', kind = '', unsure = ''] = row;
    const f = files.get(file);
    const all = named(name);
    if (!f || !(all.length || meant.has(name))) return null;
    const hit = (/** @type {Sym[]} */ to, /** @type {string} */ how, maybe = false) => (to.length ? { to, maybe: maybe || !!unsure || to.length > 1, how } : null);
    const caller = f.byId.get(inId);
    const cq = caller ? caller.q : '';
    const imports = /** @type {string[][]} */ (f.rec.imports || []);
    const starred = imports.some((r) => r[0] === '*' && mayBring(r[1].split('::'), '') && (!isStd(r) || !r[3] || `${cq}.`.startsWith(`${r[3]}.`)));
    /** The path is not in the map. With a `*` in the file, one of the language only around the call, or a `use` of its start under #[cfg], it may be from there. @param {string[]} parts */
    const guessed = (parts) => { const r = guess(parts, kind); return r && { ...r, maybe: r.maybe || !!unsure || starred || imports.some((i) => i[0] === parts[0] && !!i[4]) }; };
    /** There are variants that are not all found. @param {Found | null} got */
    const doubted = (got) => !!got && (!!got.maybe || got.lost.length > 0);
    if (recv === '!') {
      const macros = all.filter((s) => s.kind === 'macro');
      const here = macros.filter((s) => s.file === file);
      // A macro is called without its path, so of use log_unix as log_it only the names are known.
      const rows = imports.filter((r) => r[0] === name || r[0] === `${name}!`);
      const others = here.length && !rows.some((r) => r[1]) ? [] : meanings(name).flatMap(named).filter((s) => s.kind === 'macro');
      // The macro of the file or the `use` is there only under #[cfg], so otherwise it is another one. pub(crate) use mk; has no path, it is the one of the file.
      const both = unsure === '*' || rows.some((r) => r[4]?.includes('c') && (r[1] ? r[2] === name : starred));
      return hit([...new Set([...(here.length && !both ? here : macros), ...others])], 'name', both || others.length > 0);
    }
    const byValue = kind === 'r';
    const free = (/** @type {Sym} */ s) => isFree(s, kind);

    if (!recv) {
      const got = reach(file, cq, [name], !!unsure);
      const to = allOf(got, kind).filter(free);
      return to.length ? hit(to, to[0].file === file ? 'file' : 'import', doubted(got)) : guessed([name]);
    }

    /** By value it may be a constant of a type or a trait too: T::LIMIT. */
    const members = all.filter((s) => s.kind === 'method' || (byValue && VARS.has(s.kind) && !!parentOf(s) && !at(s.file, parentOf(s)).some((p) => p.kind === 'module')));
    if (recv.endsWith('::')) {
      const parts = recv.slice(0, -2).split('::');
      const type = parts[parts.length - 1];
      const got = STD.has(parts[0]) ? null : reach(file, cq, [...parts, name], !!unsure);
      const to = allOf(got, kind).filter((s) => s.kind === 'method' || free(s));
      if (got?.foreign) return hit([...new Set([...to, ...ofTraits(name, byValue)])], 'name', true);
      if (to.length) return hit(to, got?.type ? 'class' : 'import', doubted(got));
      return got?.type && isCapital(type) ? hit(ofTraits(name, byValue), 'name', true) : guessed([...parts, name]);
    }
    let maybe = STD_METHODS.has(name);
    if (recv === 'self' && caller) {
      const type = last(parentOf(caller));
      const got = ownMembers(type, name, typesAt(caller, type), file);
      const to = got.to.filter((s) => s.kind === 'method');
      // A slice, a tuple, f32 and the like are types of the language and have its methods too.
      if (to.length && !got.foreign) return hit(to, 'self', maybe && (!/^[\p{L}\p{N}_]+$/u.test(type) || PRELUDE.has(type)));
      maybe ||= to.length > 0;
    }
    return hit(members, 'name', maybe);
  }
  return { resolve, byPath, calledAs, handedOn };
}

module.exports = { QUERY, CALLS, readable, kindOf, implOf, isStd, linksOf, linker };
