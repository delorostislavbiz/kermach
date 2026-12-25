// @ts-check
// Rust in the code map: what of a .rs file goes into the map (index.js extract) and whom a call leads to (links.js).
// It is apart from the other languages: a method lies in an impl block, which is not a declaration with a name and may be in another file than
// the type; a name comes from a path (crate::board::Board), and a path follows files and modules; the text inside a macro call is not parsed
// by the grammar at all, it is a list of tokens, and tests are written almost only that way: assert_eq!(f(1), 2).
// A call in the map: the name, and as the receiver the text before the dot (self, board.list), or the path with "::" at the end (crate::board::),
// or "!" for a macro. Names brought by `use` are written with their full path, so links.js does not need the `use` lines of the caller.
// Not looked at: #[path], Cargo.toml, the text of attributes (#[case(f())]), declarations made by macros, the type of a variable (x.f() is found by the name of the method, as in the other languages).
'use strict';
const path = require('path');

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
(return_expression [(identifier) (scoped_identifier) (generic_function)] @ref)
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

/** Kinds of types: a method and an associated function belong to them. */
const TYPES = new Set(['struct', 'union', 'enum', 'trait', 'type']);
/** What a call without a receiver may lead to: a function or a tuple struct. */
const BARE = new Set(['function', 'struct', 'union']);
const VARS = new Set(['const', 'variable']);
/** A longer receiver before a dot becomes "?", as in the other languages. A path says exactly whose name it is, so it may be longer. */
const RECV_MAX = 40;
const PATH_MAX = 200;
/** Re-exports may go in a circle and make a path longer every time; a path of the sources is much shorter than this. */
const PARTS_MAX = 24;
/** So many modules looked through for one path: enough for hundreds of files with `pub use …::*`. */
const STEPS_MAX = 3000;

/** A name without r#. @param {string} s */
const plain = (s) => s.replace(/^r#/, '');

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
  for (let p = n.parent; p; p = p.parent) { const x = f(p); if (x) return x; }
  return null;
}
/** The names of the inline modules around a node: mod tests { … } → ['tests']. @param {any} n */
function modulesOf(n) {
  /** @type {string[]} */
  const out = [];
  for (let p = n.parent; p; p = p.parent) if (p.type === 'mod_item') out.unshift(plain(p.childForFieldName('name').text));
  return out;
}

/** @typedef {{ local: string, parts: string[], node: any, from: number, to: number, top: boolean }} Use one name of a `use` line and the piece of the text where it is seen; local '*' is a whole module */

/** The names of one `use` line. @param {any} node @returns {Use[]} */
function usesOf(node) {
  const scope = above(node, (p) => (['block', 'declaration_list', 'source_file'].includes(p.type) ? p : null)) || node;
  /** @type {Use[]} */
  const out = [];
  const add = (/** @type {string} */ local, /** @type {string[]} */ parts) => {
    if (local !== '_') out.push({ local, parts, node, from: scope.startIndex, to: scope.endIndex, top: scope.type === 'source_file' });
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

/** The variables of a pattern; constants and types in it start with a capital letter. @param {any} n @param {Set<string>} into */
function namesIn(n, into) {
  for (const i of n.descendantsOfType(['identifier', 'shorthand_field_identifier'])) if (/^[a-z_]/.test(i.text)) into.add(i.text);
}

/** Words of the language that are also names: in the text of a macro the grammar gives them as words, Board::default() too. */
const WEAK = new Set(['default', 'union', 'gen']);
/** What a path in the text of a macro is made of. */
const PATH_TOKENS = new Set(['identifier', 'self', 'super', 'crate', 'primitive_type', 'metavariable', ...WEAK]);
/** Brackets with tokens in them, and $( … )* of a macro: a node with its own list. @param {any} n */
const isGroup = (n) => n.type === 'token_tree' || n.type === 'token_repetition';
/**
 * The variables made in the text of a macro: let x =, |x|, for x in, f(x: u8), Some(x) =>. Lines of the text are not parsed, so a name that is
 * a variable in one place of it is taken for one in all of it.
 * @param {any} tree @returns {Set<string>}
 */
function boundIn(tree) {
  /** @type {Set<string>} */
  const out = new Set();
  const take = (/** @type {any[]} */ nodes) => { for (const n of nodes) { if (isGroup(n)) namesIn(n, out); else if (n.type === 'identifier' && /^[a-z_]/.test(n.text)) out.add(n.text); } };
  const todo = [tree];
  for (let t = todo.pop(); t; t = todo.pop()) {
    /** @type {any[]} */
    const c = t.children;
    const text = c.map((x) => (isGroup(x) ? '' : x.text));
    /** Where the branch of a match starts. */
    let arm = 0;
    for (let i = 0; i < c.length; i++) {
      if (isGroup(c[i])) {
        todo.push(c[i]);
        // A => { … } B => …: a comma is not needed there.
        if (text[i - 1] === '=>') arm = i + 1;
        continue;
      }
      if (text[i] === ',') arm = i + 1;
      if (text[i] === '=>') { take(c.slice(arm, i)); arm = i + 1; }
      if (text[i + 1] === ':' && text[0] === '(') take([c[i]]);
      const end = text[i] === 'let' ? '=' : text[i] === 'for' ? 'in' : text[i] === '|' && (!c[i - 1]?.isNamed || text[i - 1] === 'move') ? '|' : '';
      if (!end) continue;
      let to = i + 1;
      while (to < c.length && text[to] !== end && text[to] !== ';') to++;
      if (text[to] !== end) continue;
      take(c.slice(i + 1, to));
      if (end === '|') i = to;
    }
  }
  return out;
}

/**
 * The links of one file, as linksOf of index.js gives them. imports are the `use` names of the file itself: other files get them through it (pub use).
 * @param {any[]} matches @param {Map<string, any>} defs @param {(n: any) => string} keyOf
 * @returns {{ aliases: string[][], calls: any[][], imports: string[][] }}
 */
function linksOf(matches, defs, keyOf) {
  /** @type {Record<string, any[]>} */
  const by = { use: [], call: [], new: [], macro: [], tokens: [], ref: [], const: [] };
  for (const m of matches) for (const c of m.captures) by[c.name].push(c.node);
  const uses = by.use.flatMap(usesOf);
  const own = new Set([...defs.values()].map((d) => d.name));
  /** A whole module brought by `use` may have any name. */
  const starred = uses.some((u) => u.local === '*' && !STD.has(u.parts[0]));
  const brought = new Set(uses.map((u) => u.local));
  /** @type {any[][]} */
  const calls = [];
  const seen = new Set();

  /** The names of a function: those that can be called (a parameter, a variable with a closure) and all of them. @type {Map<string, { called: Set<string>, all: Set<string> }>} */
  const locals = new Map();
  const localsOf = (/** @type {any} */ fn) => {
    const key = keyOf(fn);
    let got = locals.get(key);
    if (got) return got;
    got = { called: new Set(), all: new Set() };
    for (const n of fn.descendantsOfType(['let_declaration', 'let_condition', 'for_expression', 'match_pattern', 'parameter', 'closure_parameters'])) {
      const at = n.childForFieldName('pattern') || (n.type === 'match_pattern' || n.type === 'closure_parameters' ? n : null);
      if (!at) continue;
      namesIn(at, got.all);
      if (n.type === 'let_declaration' && n.childForFieldName('value')?.type === 'closure_expression') namesIn(at, got.called);
    }
    const ps = fn.childForFieldName('parameters');
    for (const p of ps ? ps.namedChildren : []) if (p.type === 'parameter') namesIn(p.childForFieldName('pattern'), got.called);
    locals.set(key, got);
    return got;
  };
  /**
   * The name is a variable here and not a function of the project. For a call only what can be called counts: in `let line = line(s)` the function is called.
   * @param {string} name @param {any} at @param {boolean} called
   */
  const isLocal = (name, at, called) => {
    for (let p = at.parent; p; p = p.parent) {
      if (p.type === 'closure_expression') {
        /** @type {Set<string>} */
        const names = new Set();
        const ps = p.childForFieldName('parameters');
        if (ps) namesIn(ps, names);
        if (names.has(name)) return true;
      }
      // Names of the outer function are not seen inside an inner one.
      if (p.type === 'function_item') return localsOf(p)[called ? 'called' : 'all'].has(name);
    }
    return false;
  };
  /** Is it a type or const parameter of a declaration around. @param {string} name @param {any} at */
  const isParam = (name, at) => !!above(at, (p) => (p.childForFieldName('type_parameters')?.namedChildren || [])
    .some((/** @type {any} */ t) => t.childForFieldName('name')?.text === name));

  /**
   * The path as seen from the file: `use` names opened, Self and super of an inline module replaced; null means it is not known (a type parameter).
   * @param {string[]} parts @param {any} at where it is written @param {Use[]} [opened] `use` names already opened on the way @returns {string[] | null}
   */
  function full(parts, at, opened = []) {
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
    /** @type {Use | null} */
    let best = null;
    for (const u of uses) if (u.local === first && !opened.includes(u) && u.from <= at.startIndex && at.endIndex <= u.to && (!best || u.from >= best.from)) best = u;
    return best ? full([...best.parts, ...rest], best.node, [...opened, best]) : parts;
  }

  /** The id of the declaration around a node. @param {any} at @returns {string} */
  const holderOf = (at) => above(at, (p) => defs.get(keyOf(p)))?.id || '';
  /** @param {string} name @param {number} line @param {string} inId @param {string} recv @param {string} kind '' is a call, n is a struct with its fields, r is by value */
  const put = (name, line, inId, recv, kind) => {
    const row = [name, line, inId, recv, kind];
    while (row.length > 3 && row[row.length - 1] === '') row.pop();
    const k = row.join('\0');
    if (seen.has(k)) return;
    seen.add(k);
    calls.push(row);
  };
  /** A name or a path: f(), a::b::f(), Board { … }, map(f). @param {string[] | null} parts @param {any} at @param {number} line @param {string} inId @param {string} kind */
  const putPath = (parts, at, line, inId, kind) => {
    if (!parts) return;
    const single = parts.length === 1;
    if (single && /^[a-z_]/.test(parts[0]) && isLocal(parts[0], at, kind !== 'r')) return;
    const got = full(parts, at);
    if (!got) { if (!single) put(parts[parts.length - 1], line, inId, '?', kind); return; }
    if (STD.has(got[0]) || (PRELUDE.has(got[0]) && !own.has(got[0]))) return;
    const name = got[got.length - 1];
    // By value a bare name is almost always a variable: only the file's own names and those a whole module may have brought are written.
    if (kind === 'r' && got.length === 1 && !own.has(name) && !starred) return;
    const recv = got.length > 1 ? `${got.slice(0, -1).join('::')}::` : '';
    put(name, line, inId, recv.length > PATH_MAX ? '?' : recv, kind);
  };
  /** @param {string[] | null} parts @param {any} at @param {number} line @param {string} inId */
  const putMacro = (parts, at, line, inId) => {
    if (!parts || (parts.length === 1 && STD_MACROS.has(parts[0]) && !own.has(parts[0]))) return;
    const got = full(parts, at);
    if (got && !STD.has(got[0])) put(got[got.length - 1], line, inId, '!', '');
  };

  /**
   * Calls in the tokens of a macro. The grammar gives them as a flat list: names, signs, nested brackets and repetitions $( … )*.
   * @param {any} tree a token_tree @param {string} inId
   */
  const putTokens = (tree, inId) => {
    /** @type {Set<string> | null} */
    let bound = null;
    const todo = [tree];
    for (let t = todo.pop(); t; t = todo.pop()) {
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
        if (isGroup(c[i])) { todo.push(c[i]); continue; }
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
        const value = !macro && !call && !made && text[j] !== '::' && (caps || (!body && /^[a-z_]/.test(text[i])));
        if (!macro && !call && !made && !value) continue;
        const line = c[i].startPosition.row + 1;
        const name = plain(text[i]);
        if (text[i - 1] === '.') {
          if (!call) continue;
          let k = i;
          while (text[k - 1] === '.' && (isName(k - 2) || c[k - 2]?.type === 'integer_literal')) k -= 2;
          const recv = text.slice(k, i - 1).join('');
          put(name, line, inId, k === i || ['.', '::', '?'].includes(text[k - 1]) || recv.length > RECV_MAX ? '?' : recv, '');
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
        if (!parts) { if (call) put(name, line, inId, '?', ''); continue; }
        if (value && !caps) {
          if (!isValue(start, j)) continue;
          if (parts.length === 1 && (!(own.has(name) || starred || brought.has(name)) || (bound ||= boundIn(tree)).has(name))) continue;
        }
        if (macro) putMacro(parts, c[i], line, inId);
        else putPath(parts, c[i], line, inId, call ? '' : made ? 'n' : 'r');
      }
    }
  };

  for (const n of by.call) {
    let f = n.childForFieldName('function');
    if (f?.type === 'generic_function') f = f.childForFieldName('function');
    if (!f) continue;
    if (f.type === 'field_expression') {
      const field = f.childForFieldName('field');
      const recv = f.childForFieldName('value')?.text || '';
      if (field?.type !== 'field_identifier') continue;
      put(plain(field.text), field.startPosition.row + 1, holderOf(n), recv.length <= RECV_MAX && /^\w+(?:\.\w+)*$/.test(recv) ? recv : '?', '');
    } else if (f.type === 'identifier') putPath(partsOf(f), f, f.startPosition.row + 1, holderOf(n), '');
    else if (f.type === 'scoped_identifier') {
      const name = f.childForFieldName('name');
      const parts = partsOf(f);
      // <[T]>::f() and the like: only the name is known.
      if (parts) putPath(parts, f, name.startPosition.row + 1, holderOf(n), '');
      else put(plain(name.text), name.startPosition.row + 1, holderOf(n), '?', '');
    }
  }
  for (const n of by.new) { const t = n.childForFieldName('name'); if (t) putPath(partsOf(t), t, t.startPosition.row + 1, holderOf(n), 'n'); }
  for (const n of by.ref) putPath(partsOf(n), n, n.startPosition.row + 1, holderOf(n), 'r');
  for (const n of by.macro) {
    const m = n.childForFieldName('macro');
    const inId = holderOf(n);
    if (m) putMacro(partsOf(m), m, m.startPosition.row + 1, inId);
    for (const t of n.namedChildren) if (t.type === 'token_tree') putTokens(t, inId);
  }
  for (const n of by.tokens) putTokens(n, holderOf(n));
  // Reads of constants. Those in the tokens of a macro are already found. A name of one letter is most often a type parameter.
  for (const n of by.const) {
    const p = n.parent;
    if (!p || p.type === 'token_tree' || (n.text.length < 2 && !own.has(n.text))) continue;
    const line = n.startPosition.row + 1;
    if (p.type === 'scoped_identifier') {
      // Only the end of a path is read: in A::b::C these are neither A nor b. A call and a value are already found by their own kind.
      if (p.childForFieldName('name')?.startIndex !== n.startIndex) continue;
      if (/^(?:use_|scoped_|call_|generic_f|macro_inv|arguments$|field_init)/.test(p.parent?.type || '')) continue;
      putPath(partsOf(p), p, line, holderOf(n), 'r');
      continue;
    }
    const declared = p.type === 'const_item' || p.type === 'static_item';
    if (declared && p.childForFieldName('name')?.startIndex === n.startIndex) continue;
    if (/^(?:use_|scoped_|macro_|attribute|call_|generic_f|arguments$|field_init|const_param|enum_variant$)/.test(p.type)) continue;
    putPath([n.text], n, line, holderOf(n), 'r');
  }

  /** @type {string[][]} */
  const imports = [];
  for (const u of uses) {
    if (!u.top) continue;
    const got = full(u.parts, u.node, [u]);
    if (!got || STD.has(got[0])) continue;
    if (u.local === '*') imports.push(['*', got.join('::'), '*']);
    else if (got.length > 1) imports.push([u.local, got.slice(0, -1).join('::'), got[got.length - 1]]);
  }
  return { aliases: [], calls, imports };
}

/** The last part of a full name: 'Board' for 'tests.Board'. @param {string} q */
const last = (q) => q.slice(q.lastIndexOf('.') + 1);

/**
 * Whom a call leads to, over the whole map: the resolve of links.js for .rs files.
 * @typedef {import('./links').Sym} Sym
 * @typedef {{ file: string, inner: string[] }} Mod a file and the inline modules in it
 * @param {Map<string, { rec: any, syms: Sym[], byId: Map<string, Sym> }>} files all files of the map @param {Map<string, Sym[]>} byName
 * @param {(s: Sym) => string} parentOf @param {string} project the project folder: its name is most often the name of its crate
 */
function linker(files, byName, parentOf, project) {
  const isRust = (/** @type {string} */ file) => files.get(file)?.rec.lang === 'rs';
  /** The Rust declarations with a name. @param {string} name */
  const named = (name) => (byName.get(name) || []).filter((s) => isRust(s.file));
  const { join, dirname: up, basename } = path.posix;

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
  /** A path from an inline module, then from its file: such a module is most often tests with `use super::*`. @param {string} file @param {string[]} inner @param {string[]} parts */
  const reach = (file, inner, parts) => walk({ file, inner }, parts) || (inner.length ? walk({ file, inner: [] }, parts) : null);
  /** The declarations a type name means where s is written; empty when it is not known: a type parameter, a type made by a macro, an alias. @param {Sym} s @param {string} type */
  const typesAt = (s, type) => (reach(s.file, innerOf(s.file, s.q), [type])?.to || []).filter((t) => TYPES.has(t.kind) && t.kind !== 'type');
  /** Methods and constants in the impl blocks of all types with this name. @param {string} type @param {string} name */
  const membersOf = (type, name) => named(name).filter((s) => (s.kind === 'method' || VARS.has(s.kind)) && last(parentOf(s)) === type);
  /**
   * The members of a type; they may lie in another file than the type. foreign: all of them are written where this name means another type,
   * so they are only "maybe". They are not dropped: an impl block may name its type by a path, and of two types under different #[cfg]
   * a path comes to the first one.
   * @param {string} type @param {string} name @param {Sym[]} decls the declarations of the type, empty when not known @param {string} near a file to prefer
   */
  function ownMembers(type, name, decls, near) {
    const all = membersOf(type, name);
    const here = all.filter((s) => s.file === near);
    if (here.length) return { to: here, foreign: false };
    const isOther = (/** @type {Sym} */ s) => { const is = typesAt(s, type); return is.length > 0 && !is.some((t) => decls.includes(t)); };
    return { to: all, foreign: all.length > 0 && decls.length > 0 && all.every(isOther) };
  }
  /** The path of the type behind `type Name = a::B<T>;`, from the signature; null when it does not fit there or is not a path. @param {Sym} s @returns {string[] | null} */
  function aliased(s) {
    const m = /=\s*(?:&\s*(?:'\w+\s+)?(?:mut\s+)?)?((?:\w+::)*\w+)\s*[<;]/.exec(s.sig);
    return m && m[1] !== s.name ? m[1].split('::') : null;
  }
  /** The methods written in traits: a type has them without a declaration of its own. Those of impl dyn Trait lie outside the trait. @param {string} name */
  const ofTraits = (name) => named(name).filter((s) => s.kind === 'method' && at(s.file, parentOf(s)).some((p) => p.kind === 'trait' && p.start <= s.start && s.end <= p.end));

  /** @typedef {{ to: Sym[], type?: string, foreign?: boolean }} Found type: the path came to a type, and to are its members; foreign: see ownMembers */
  /** Answers already found: the same path is asked by many calls. @type {Map<string, Found | null>} */
  const walked = new Map();
  /**
   * The declarations at the end of a path, seen from a module.
   * The near places are looked at first; modules with `*` and other crates only when nothing nearer has the name.
   * @param {Mod} start @param {string[]} asked @returns {Found | null}
   */
  function walk(start, asked) {
    const ask = `${start.file}\0${start.inner.join('.')}\0${asked.join('.')}`;
    let got = walked.get(ask);
    if (got === undefined) walked.set(ask, (got = search(start, asked)));
    return got;
  }
  /** @param {Mod} start @param {string[]} asked @returns {Found | null} */
  function search(start, asked) {
    /**
     * m, parts: the module and the path from it; opened: the path is that of a `use` of this module, so its start is not looked for
     * in the other `use` lines, linksOf has opened them.
     * @typedef {{ m: Mod, parts: string[], opened: boolean }} Step
     * @type {Step[]}
     */
    const near = [{ m: start, parts: asked, opened: false }];
    /** @type {Step[]} */
    const far = [];
    const seen = new Set();
    const go = (/** @type {Step[]} */ queue, /** @type {Mod[]} */ mods, /** @type {string[]} */ parts, opened = false) => { for (const m of mods) queue.push({ m, parts, opened }); };
    for (let step = near.shift(); step; step = near.shift() || far.shift()) {
      const { m, parts, opened } = step;
      const [first, ...rest] = parts;
      const key = `${m.file}\0${m.inner.join('.')}\0${parts.join('.')}\0${opened}`;
      if (first === undefined || parts.length > PARTS_MAX || seen.has(key)) continue;
      if (seen.size >= STEPS_MAX) return null;
      seen.add(key);
      if (first === 'crate') { go(near, rootsOf(m.file).map((file) => ({ file, inner: [] })), rest); continue; }
      // linksOf writes self as the file itself, with the inline modules after it.
      if (first === 'self') { go(near, [{ file: m.file, inner: [] }], rest); continue; }
      if (first === 'super') { go(near, parentsOf(m), rest); continue; }
      if (first === '') { go(near, crateOf(rest[0]), rest.slice(1)); continue; }
      const here = at(m.file, [...m.inner, first].join('.'));
      if (!rest.length) { if (here.length) return { to: here }; } else {
        const type = here.find((s) => TYPES.has(s.kind));
        if (type && type.kind === 'type') {
          const to = aliased(type);
          if (!to) return null;
          go(near, [m], [...to, ...rest]);
          continue;
        }
        if (type) return { ...(rest.length === 1 ? ownMembers(first, rest[0], here.filter((s) => TYPES.has(s.kind)), type.file) : { to: [] }), type: first };
        if (here.some((s) => s.kind === 'module')) go(near, [{ file: m.file, inner: [...m.inner, first] }], rest);
        const child = childOf(m, first);
        if (child) go(near, [child], rest);
      }
      if (!m.inner.length && !opened) {
        /** @type {string[][]} */
        const imports = files.get(m.file)?.rec.imports || [];
        for (const [local, from, name] of imports) if (local === first) go(near, [m], [...from.split('::'), name, ...rest], true);
        for (const [local, from] of imports) if (local === '*') go(far, [m], [...from.split('::'), ...parts], true);
      }
      if (rest.length) go(far, crateOf(first), rest);
    }
    return null;
  }

  /**
   * @param {string} file @param {any[]} row a call of the map: name, line, declaration around, receiver, kind
   * @returns {import('./links').Hit | null}
   */
  return function resolve(file, row) {
    const [name, , inId, recv = '', kind = ''] = row;
    const f = files.get(file);
    const all = named(name);
    if (!f || !all.length) return null;
    const hit = (/** @type {Sym[]} */ to, /** @type {string} */ how, maybe = false) => (to.length ? { to, maybe: maybe || to.length > 1, how } : null);
    if (recv === '!') {
      const macros = all.filter((s) => s.kind === 'macro');
      const here = macros.filter((s) => s.file === file);
      return hit(here.length ? here : macros, 'name');
    }
    const byValue = kind === 'r';
    const free = (/** @type {Sym} */ s) => BARE.has(s.kind) || (byValue && VARS.has(s.kind)) || (kind === 'n' && s.kind === 'type');
    const caller = f.byId.get(inId);
    const cq = caller ? caller.q : '';
    const inner = innerOf(file, cq);

    if (!recv) {
      // A function inside a function hides the outer ones. Constants of a type are not seen by a bare name.
      const local = f.syms.filter((s) => {
        const p = parentOf(s);
        return s.name === name && free(s) && p && (cq === p || cq.startsWith(`${p}.`)) && at(file, p).some((x) => !TYPES.has(x.kind));
      });
      const deep = Math.max(0, ...local.map((s) => parentOf(s).length));
      if (local.length) return hit(local.filter((s) => parentOf(s).length === deep), 'file');
      const to = (reach(file, inner, [name])?.to || []).filter(free);
      return to.length ? hit(to, to[0].file === file ? 'file' : 'import') : hit(all.filter(free), 'name', true);
    }

    const methods = all.filter((s) => s.kind === 'method');
    if (recv.endsWith('::')) {
      const parts = recv.slice(0, -2).split('::');
      const got = reach(file, inner, [...parts, name]);
      const to = (got?.to || []).filter((s) => s.kind === 'method' || free(s));
      if (got?.foreign) return hit([...new Set([...to, ...ofTraits(name)])], 'name', true);
      if (to.length) return hit(to, got?.type ? 'class' : 'import');
      const type = parts[parts.length - 1];
      // $t::f() in a macro: what $t is, a type or a module, only those who call the macro know.
      if (type.startsWith('$')) return hit(all.filter((s) => free(s) || s.kind === 'method'), 'name', true);
      if (!/^[A-Z]/.test(type)) return hit(all.filter(free), 'name', true);
      if (!got?.type) {
        // The path did not come to the type: a macro made it, its crate is named otherwise than the folder, or it is a namesake from a foreign crate.
        const known = named(type).filter((s) => TYPES.has(s.kind));
        const others = known.map((s) => (s.kind === 'type' && aliased(s) || []).pop()).filter((t) => typeof t === 'string');
        const by = [...new Set([type, ...others])].flatMap((t) => membersOf(t, name)).filter((s) => s.kind === 'method' || byValue);
        if (by.length) return hit(by, 'class', parts.length > 1 || others.length > 0);
        if (!known.length) return null;
      }
      return hit(ofTraits(name), 'name', true);
    }
    let maybe = STD_METHODS.has(name);
    if (recv === 'self' && caller) {
      const type = last(parentOf(caller));
      const got = ownMembers(type, name, typesAt(caller, type), file);
      const to = got.to.filter((s) => s.kind === 'method');
      // A slice, a tuple and the like are types of the language and have its methods too.
      if (to.length && !got.foreign) return hit(to, 'self', maybe && !/^\w+$/.test(type));
      maybe ||= to.length > 0;
    }
    return hit(methods, 'name', maybe);
  };
}

module.exports = { QUERY, CALLS, kindOf, implOf, linksOf, linker };
