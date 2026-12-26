// @ts-check
// Code map links (t839, I10): who calls a function and what it calls. It reads the ready map (index.js: calls and imports of a file), writes nothing.
// A call in the map is only a name, a receiver and a line: whom exactly it calls is decided here, over the whole map. The rules go from exact to "maybe":
// 1) no receiver: a declaration of the same file in scope (a nested function is visible inside its parent), then an import of the file;
// 2) this.m(), self.m(), $this->m(): a method of the same class or object;
// 3) m.f(), where m is require('./m') or an import: the declaration of f in that file; an external module (fs, path) is not project code, no link;
// 4) X.f(), where X is a project class: its method f.
// Otherwise all declarations with the same name, marked "maybe". One candidate with an unknown receiver is exact only for a method:
// a free function cannot be called as x.f() without an import, but a built-in method with the same name (JSON.parse, list.find) can.
// A function passed as a value (list.map(cb)) is a link of the kind "by value", only when the candidate is exact: otherwise it is almost always a variable.
// In Rust it is shown as "maybe" too: its variables are left out before (rust.js), and two candidates there are a declaration for two systems.
// As in Orca: there are no call links there (a search for "callers", "callHierarchy" in ref\orca-out\main finds nothing), so there is nothing to compare with.
const path = require('path');
const rust = require('./rust');

/** Extensions that require and import add when written without one. */
const JS_EXT = ['', '.js', '.ts', '.mjs', '.cjs', '.jsx', '.tsx', '/index.js', '/index.ts'];
const SELF = new Set(['this', 'self', 'cls', '$this', 'static']);
/** Declaration kinds that can be called without a receiver; new covers classes and constructor functions. */
const BARE = new Set(['function', 'class']);
/** Top-level variables (t929): visible in their file and through an import, but not "by name": there are many same-name constants (MAX_BYTES). */
const VARS = new Set(['const', 'variable']);
/** Languages that call each other: JS and TS connect to each other, the others only to themselves. */
const FAMILY = /** @type {Record<string, string>} */ ({ js: 'js', ts: 'js', tsx: 'js' });

/**
 * @typedef {{ file: string, id: string, kind: string, name: string, q: string, start: number, end: number, sig: string }} Sym
 * @typedef {{ to: Sym[], maybe: boolean, how: string }} Hit how is the rule that found it: file, import, self, class or name (by name only)
 */

/** The parent of a declaration by full name: 'Session' for 'Session.setState', '' for a top-level one. @param {Sym} s */
const parentOf = (s) => (s.q.length > s.name.length ? s.q.slice(0, s.q.length - s.name.length - 1) : '');

/**
 * Links over the map. map is { head, files } from readMap or build.
 * @param {{ head: any, files: any[] }} map
 */
function index(map) {
  /** name → declarations. A Map, not an object: the name "constructor" is already taken on an object. @type {Map<string, Sym[]>} */
  const byName = new Map();
  /** file → language family: a JS function cannot be called from PHP, so name candidates come only from the same family. @type {Map<string, string>} */
  const family = new Map(map.files.map((rec) => [rec.file, FAMILY[rec.lang] || rec.lang]));
  /** @type {Map<string, { rec: any, syms: Sym[], byId: Map<string, Sym>, imports: Map<string, string[]>, aliases: Map<string, string> }>} */
  const files = new Map();
  /** Outer names from an export under another name (t968): stopping in { stopping: stopping_ }; a call by them is not dropped at once. */
  const outerNames = new Set();
  for (const rec of map.files) {
    const syms = rec.symbols.map((/** @type {any} */ s) => ({ file: rec.file, ...s }));
    for (const s of syms) { const l = byName.get(s.name); if (l) l.push(s); else byName.set(s.name, [s]); }
    for (const x of rec.aliases || []) outerNames.add(x[0]);
    files.set(rec.file, { rec, syms, byId: new Map(syms.map((/** @type {Sym} */ s) => [s.id, s])), imports: new Map((rec.imports || []).map((/** @type {string[]} */ x) => [x[0], [x[1], x[2]]])), aliases: new Map((rec.aliases || []).map((/** @type {string[]} */ x) => [x[0], x[1]])) });
  }

  /**
   * The map file that file from imports with spec; an external package is null, a file not in the map is ''.
   * @param {string} from @param {string} spec @param {string} lang @returns {string | null}
   */
  function moduleOf(from, spec, lang) {
    if (lang === 'py') {
      const dots = /^\.*/.exec(spec)[0].length;
      const rest = spec.slice(dots).split('.').filter(Boolean).join('/');
      /** @type {string[]} */
      const bases = [];
      if (dots) { let d = path.posix.dirname(from); for (let i = 1; i < dots; i++) d = path.posix.dirname(d); bases.push(d); }
      else bases.push(path.posix.dirname(from), '.');
      for (const b of bases) {
        for (const tail of ['.py', '/__init__.py']) {
          const p = path.posix.normalize(path.posix.join(b, rest || '__init__') + (rest ? tail : '.py'));
          if (files.has(p)) return p;
        }
      }
      return dots ? '' : null;
    }
    if (!/^\.{1,2}(?:\/|$)/.test(spec)) return null;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    for (const e of JS_EXT) if (files.has(base + e)) return base + e;
    return '';
  }

  /** Candidates in a module: name name; for a name from a module (const { Parser } = require) it is its method. @param {string} mod @param {string} imported @param {string} name */
  function inModule(mod, imported, name) {
    const m = /** @type {any} */ (files.get(mod));
    const syms = m.syms;
    if (imported && imported !== '*' && imported !== 'default' && imported !== name) return syms.filter((/** @type {Sym} */ s) => s.q.endsWith(`${imported}.${name}`));
    // An export under another name (t968): stop.stopping() is the top-level stopping_ from module.exports = { stopping: stopping_ }.
    const local = m.aliases.get(name);
    if (local) { const to = syms.filter((/** @type {Sym} */ s) => s.name === local && !parentOf(s)); if (to.length) return to; }
    const all = syms.filter((/** @type {Sym} */ s) => s.name === name);
    // First what is visible from outside: a top-level declaration and the exports fields, then the nested ones.
    const top = all.filter((/** @type {Sym} */ s) => !parentOf(s) || /^(?:module\.)?exports$/.test(parentOf(s)));
    return top.length ? top : all;
  }

  /**
   * The declarations with a name in one language family, by what a call may mean. A common name (run, get) has thousands of declarations and calls,
   * so the lists are made once per name and not per call. They are shared: nobody changes them.
   * @typedef {{ all: Sym[], bare: Sym[], bareIn: Set<string>, callable: Sym[] }} Pool bareIn: the files of bare
   * @type {Map<string, Map<string, Pool>>}
   */
  const pools = new Map();
  /** @param {string} name @param {string} fam @returns {Pool} */
  function poolOf(name, fam) {
    let by = pools.get(fam);
    if (!by) pools.set(fam, (by = new Map()));
    let p = by.get(name);
    if (!p) {
      const all = (byName.get(name) || []).filter((s) => family.get(s.file) === fam);
      const bare = all.filter((s) => BARE.has(s.kind));
      by.set(name, (p = { all, bare, bareIn: new Set(bare.map((s) => s.file)), callable: all.filter((s) => !VARS.has(s.kind)) }));
    }
    return p;
  }
  /** Files where a class with this name is declared. @type {Map<string, Set<string>>} */
  const classFiles = new Map();
  /** @param {string} name */
  function classIn(name) {
    let got = classFiles.get(name);
    if (!got) classFiles.set(name, (got = new Set((byName.get(name) || []).filter((c) => c.kind === 'class').map((c) => c.file))));
    return got;
  }

  /** Rust: a name comes from a path over files and modules, the rules are its own (rust.js). */
  const rustLinks = rust.linker(files, byName, parentOf, String(map.head && map.head.root || ''));

  /**
   * Whom the link line row from file file calls. null means not project code (built-in, external module) or no candidates.
   * @param {string} file @param {any[]} row [name, line, id, receiver, kind] @returns {Hit | null}
   */
  function resolve(file, row) {
    const f = files.get(file);
    if (!f) return null;
    if (f.rec.lang === 'rs') return rustLinks.resolve(file, row);
    const [name, , inId, recv = '', kind = ''] = row;
    const lang = f.rec.lang;
    const caller = f.byId.get(inId);
    const cq = caller ? caller.q : '';
    const pool = poolOf(name, family.get(file) || '');
    const { all } = pool;
    if (!all.length && !outerNames.has(name)) return null;
    const one = (/** @type {Sym[]} */ to, /** @type {string} */ how) => (to.length ? { to, maybe: to.length > 1, how } : null);
    // A variable is only read (kind "by value"): the call stop.stopping() is not `let stopping` but the function with the same name in exports.
    const fit = (/** @type {Sym[]} */ l) => (kind === 'r' ? l : l.filter((s) => !VARS.has(s.kind)));
    if (!recv) {
      // 1. Own file, in scope: top-level or in the parent of the call. The nearest parent hides the far ones (a nested val in parse).
      const local = f.syms.filter((s) => s.name === name && (BARE.has(s.kind) || (kind === 'r' && VARS.has(s.kind))) && (() => { const p = parentOf(s); return !p || cq === p || cq.startsWith(`${p}.`); })());
      if (local.length) {
        const deep = Math.max(...local.map((s) => parentOf(s).length));
        return one(local.filter((s) => parentOf(s).length === deep), 'file');
      }
      const imp = f.imports.get(name);
      if (imp) {
        const mod = moduleOf(file, imp[0], lang);
        if (mod === null) return null;
        if (mod) { const r = one(fit(inModule(mod, imp[1], name)), 'import'); if (r) return r; }
      }
      // PHP: functions are global, and if there is one with this name, it is that. JS and Python: the name could come from anywhere (a parameter, a window global): only "maybe".
      const free = pool.bareIn.has(file) ? pool.bare.filter((s) => s.file !== file) : pool.bare;
      if (!free.length) return null;
      return { to: free, maybe: !(lang === 'php' && free.length === 1), how: 'name' };
    }
    const parts = String(recv).split(/\.|->|::/);
    const base = parts[0];
    if (SELF.has(base) && parts.length === 1) {
      // A method of the same class or object: the nearest enclosing one, then higher (a nested object in a class method).
      const up = cq.split('.');
      for (let k = up.length - 1; k >= 1; k--) {
        const want = `${up.slice(0, k).join('.')}.${name}`;
        const hit = f.syms.filter((s) => s.q === want);
        if (hit.length) return one(hit, 'self');
      }
    }
    // Python: in `import a.b` the local name is 'a.b' as a whole; in JS it is the first name of the chain.
    const imp = f.imports.get(recv) || (parts.length === 1 || lang !== 'py' ? f.imports.get(base) : undefined);
    if (imp && !SELF.has(base)) {
      const mod = moduleOf(file, imp[0], lang);
      if (mod === null) return null;
      if (mod) {
        // m.sub.f(): f is searched by the last link of the chain inside the module.
        const r = one(fit(parts.length > 1 && lang !== 'py' ? inModule(mod, parts[parts.length - 1], name) : inModule(mod, imp[1], name)), 'import');
        if (r) return r;
        // A project module field by value (sender.id, where sender is require('./sender')): it is not in the module, and we do not search by name: it is not a method from another file.
        if (kind === 'r' && parts.length === 1) return null;
      }
    }
    if (parts.length === 1 && !SELF.has(base)) {
      const own = classIn(base);
      const cls = own.size ? all.filter((s) => own.has(s.file) && s.q.endsWith(`${base}.${name}`)) : [];
      if (cls.length) return one(cls, 'class');
    }
    const to = kind === 'n' ? pool.bare : pool.callable;
    if (!to.length) return null;
    return { to, maybe: !(to.length === 1 && to[0].kind === 'method'), how: 'name' };
  }

  /** Is it a name by value that is most likely a variable: such links are not shown. @param {any} f the file of the row @param {any[]} row @param {Hit} r */
  const isVariable = (f, row, r) => row[4] === 'r' && r.maybe && f.rec.lang !== 'rs';

  /**
   * Who calls declaration s: call sites with their own declaration (from; null means outside declarations). Exact ones first, then "maybe".
   * @param {Sym} s @returns {{ file: string, line: number, from: Sym | null, maybe: boolean, kind: string, how: string }[]}
   */
  function callers(s) {
    const out = [];
    // From outside s is also called under the export name (t968): stop.stopping() for stopping_.
    const own = /** @type {any} */ (files.get(s.file));
    const names = new Set([s.name]);
    if (own && !parentOf(s)) for (const [outer, local] of own.aliases) if (local === s.name) names.add(outer);
    // Rust: use a::deep as low, and the call is low(). A method has no other names.
    if (own?.rec.lang === 'rs' && s.kind !== 'method') for (const n of rustLinks.calledAs(s.name)) names.add(n);
    for (const [file, f] of files) {
      for (const row of f.rec.calls || []) {
        if (!names.has(row[0])) continue;
        const r = resolve(file, row);
        if (!r || !r.to.some((t) => t.file === s.file && t.id === s.id)) continue;
        if (isVariable(f, row, r)) continue;
        out.push({ file, line: row[1], from: f.byId.get(row[2]) || null, maybe: r.maybe, kind: row[4] || '', how: r.how });
      }
    }
    return out.sort((a, b) => Number(a.maybe) - Number(b.maybe) || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  }

  /**
   * What declaration s calls: calls right in its body (in nested declarations they belong to those), project code only.
   * @param {Sym} s @returns {{ line: number, name: string, to: Sym[], maybe: boolean, kind: string }[]}
   */
  function callees(s) {
    const f = files.get(s.file);
    if (!f) return [];
    const out = [];
    for (const row of f.rec.calls || []) {
      if (row[2] !== s.id) continue;
      const r = resolve(s.file, row);
      if (!r || isVariable(f, row, r)) continue;
      // Reading a constant is not a call: "what it calls" shows only functions, classes and methods (t929).
      if (row[4] === 'r' && r.to.every((t) => VARS.has(t.kind))) continue;
      out.push({ line: row[1], name: row[0], to: r.to, maybe: r.maybe, kind: row[4] || '' });
    }
    return out.sort((a, b) => a.line - b.line);
  }

  /**
   * What the rest of the code refers to most: files and declarations by the number of other files that do it, then by the number of places (lines).
   * Files go before places: 300 calls from one neighbor say less than one call from each of 40 files. Calls inside the own file do not count.
   * Exact links go first, and the others never add to them. Here a link by name only is not exact even when callers() calls it so: the one method
   * `filter` of a project may be in a stub of a test, and every list.filter() leads to it. Such places are `maybe`, below all exact ones.
   * A link that fits many declarations by name raises none of them, it is only counted (several). All calls are looked at once:
   * callers() for each declaration would take the product of the calls and the declarations of a name.
   * @typedef {{ files: number, places: number, maybe: boolean }} Used
   * @param {(file: string) => boolean} [inDir] the files asked about: of the others only `several` is left out, the lists are whole
   * @returns {{ files: (Used & { file: string })[], symbols: (Used & { s: Sym })[], several: number }} the most used first
   */
  function top(inDir = () => true) {
    /** @typedef {{ files: number, places: number, last: string, lines: Set<number> }} Count last: the file counted now, lines: those of it */
    /** @template K @param {Map<K, Count>} by @param {K} key @param {string} from @param {number} line */
    const add = (by, key, from, line) => {
      let c = by.get(key);
      if (!c) by.set(key, (c = { files: 0, places: 0, last: '', lines: new Set() }));
      if (c.last !== from) { c.files++; c.last = from; c.lines = new Set(); }
      if (!c.lines.has(line)) { c.lines.add(line); c.places++; }
    };
    /** Exact links and the others: files and declarations. @type {{ files: Map<string, Count>, symbols: Map<Sym, Count> }[]} */
    const [exact, loose] = [0, 1].map(() => ({ files: new Map(), symbols: new Map() }));
    let several = 0;
    for (const [from, f] of files) {
      for (const row of f.rec.calls || []) {
        const r = resolve(from, row);
        if (!r || isVariable(f, row, r)) continue;
        // A macro of Rust has no other link than its name.
        const byNameOnly = r.how === 'name' && (r.maybe || (!!row[3] && row[3] !== '!'));
        if (byNameOnly && r.to.length > 1) { if (r.to.some((s) => s.file !== from && inDir(s.file))) several++; continue; }
        const others = r.to.filter((s) => s.file !== from);
        for (const s of others) if (!VARS.has(s.kind)) add((r.maybe || byNameOnly ? loose : exact).symbols, s, from, row[1]);
        // Two variants of a function in one file: which of them is called is not known, the file is. In Rust a link may be "maybe" for other reasons too.
        const sure = !byNameOnly && (!r.maybe || (f.rec.lang !== 'rs' && r.to.length > 1 && r.to.every((s) => s.file === r.to[0].file)));
        for (const file of new Set(others.map((s) => s.file))) add((sure ? exact : loose).files, file, from, row[1]);
      }
      // A file of types or of values taken as module.NAME has no calls, only imports; an import has no line in the map.
      if (f.rec.lang === 'rs') continue;
      for (const [spec] of f.imports.values()) {
        const file = moduleOf(from, spec, f.rec.lang);
        if (file && file !== from && exact.files.get(file)?.last !== from) add(exact.files, file, from, 0);
      }
    }
    /** @template K @param {Map<K, Count>} sure @param {Map<K, Count>} other @param {(key: K) => string} name */
    const sorted = (sure, other, name) => [sure, other].flatMap((by, k) => [...by].filter(([key]) => !k || !sure.has(key))
      .map(([key, { files, places }]) => ({ key, name: name(key), files, places, maybe: k > 0 }))
      .sort((a, b) => b.files - a.files || b.places - a.places || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
    return {
      files: sorted(exact.files, loose.files, (file) => file).map(({ key, files, places, maybe }) => ({ file: key, files, places, maybe })),
      symbols: sorted(exact.symbols, loose.symbols, (s) => `${s.file}:${String(s.start).padStart(7, '0')}`).map(({ key, files, places, maybe }) => ({ s: key, files, places, maybe })),
      several,
    };
  }

  /** Declarations by name: an exact name or a full one (Session.setState, setState), also as Rust and PHP write it: Session::new, shout!, crate::session::Session::new. @param {string} asked @returns {Sym[]} */
  function find(asked) {
    const name = asked.replace(/::/g, '.').replace(/!$/, '');
    const tail = name.split('.').pop() || name;
    const got = (byName.get(tail) || []).filter((s) => s.name === name || s.q === name || s.q.endsWith(`.${name}`));
    return asked.includes('::') ? [...new Set([...got, ...rustLinks.byPath(asked)])] : got;
  }

  return { find, callers, callees, top, resolve, files, byName };
}

module.exports = { index, parentOf };
