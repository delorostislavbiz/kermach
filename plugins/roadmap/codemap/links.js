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
    const fam = family.get(file);
    const all = (byName.get(name) || []).filter((s) => family.get(s.file) === fam);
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
      const free = all.filter((s) => BARE.has(s.kind) && s.file !== file);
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
      const cls = all.filter((s) => s.q.endsWith(`${base}.${name}`) && (byName.get(base) || []).some((c) => c.kind === 'class' && c.file === s.file));
      if (cls.length) return one(cls, 'class');
    }
    const to = kind === 'n' ? all.filter((s) => BARE.has(s.kind)) : all.filter((s) => !VARS.has(s.kind));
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

  /** Declarations by name: an exact name or a full one (Session.setState, setState), also as Rust and PHP write it: Session::new, shout!, crate::session::Session::new. @param {string} asked @returns {Sym[]} */
  function find(asked) {
    const name = asked.replace(/::/g, '.').replace(/!$/, '');
    const tail = name.split('.').pop() || name;
    const got = (byName.get(tail) || []).filter((s) => s.name === name || s.q === name || s.q.endsWith(`.${name}`));
    return asked.includes('::') ? [...new Set([...got, ...rustLinks.byPath(asked)])] : got;
  }

  return { find, callers, callees, resolve, files, byName };
}

module.exports = { index, parentOf };
