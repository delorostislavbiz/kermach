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
// Style sheets and pages are left out: a class is not called, and an import of a sheet leads to no code. Their names are found by css.js and html.js.
// As in Orca: there are no call links there (a search for "callers", "callHierarchy" in ref\orca-out\main finds nothing), so there is nothing to compare with.
const path = require('path');
const rust = require('./rust');
const html = require('./html');

/** Extensions that require and import add when written without one. */
const JS_EXT = ['', '.js', '.ts', '.mjs', '.cjs', '.jsx', '.tsx', '.mts', '.cts', '/index.js', '/index.ts', '/index.mjs', '/index.cjs', '/index.jsx', '/index.tsx', '/index.mts', '/index.cts'];
/** TypeScript names a file as it will be after the build: './core.js' is core.ts. @type {Record<string, string[]>} */
const TS_SOURCE = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
/** A folder or a file of tests, by its usual name: tests/bootstrap.php, src/stub.rs, src/a.test.ts. */
const TESTS = /(?:^|\/)(?:tests?|specs?|__tests__|__mocks__|mocks?|stubs?|fixtures?)(?:\/|\.[^/]*$)|\.(?:test|spec)\.[^/]*$/i;
const SELF = new Set(['this', 'self', 'cls', '$this', 'static']);
/** Declaration kinds that can be called without a receiver; new covers classes and constructor functions. */
const BARE = new Set(['function', 'class']);
/** Top-level variables (t929): visible in their file and through an import, but not "by name": there are many same-name constants (MAX_BYTES). */
const VARS = new Set(['const', 'variable']);
/** Languages that call each other: JS and TS connect to each other, the others only to themselves. */
const FAMILY = /** @type {Record<string, string>} */ ({ js: 'js', ts: 'js', tsx: 'js' });
/**
 * Functions and classes that the language itself has, or the place where it runs, by family. A call of such a name without a receiver is most likely that one and not a namesake of the project.
 * PHP is not here: it does not let a project declare a function with such a name, outside a namespace.
 * @type {Record<string, Set<string>>}
 */
const BUILT_IN = {
  // The language, then what a browser and Node add to it. Not here: names that a project often has for its own (open, close, stop, print, Node, Text).
  js: new Set(('parseInt parseFloat isNaN isFinite encodeURI encodeURIComponent decodeURI decodeURIComponent escape unescape eval ' +
    'String Number Boolean Array Object Function Symbol BigInt Date RegExp Map Set WeakMap WeakSet WeakRef FinalizationRegistry Promise Proxy ' +
    'Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError ArrayBuffer SharedArrayBuffer DataView ' +
    'Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array BigInt64Array BigUint64Array ' +
    'setTimeout setInterval setImmediate clearTimeout clearInterval clearImmediate queueMicrotask requestAnimationFrame cancelAnimationFrame ' +
    'requestIdleCallback cancelIdleCallback fetch structuredClone atob btoa require alert confirm prompt getComputedStyle matchMedia ' +
    'addEventListener removeEventListener dispatchEvent postMessage URL URLSearchParams Blob File FileReader FormData Headers Request Response ' +
    'AbortController WebSocket EventSource XMLHttpRequest Worker SharedWorker BroadcastChannel MessageChannel Event EventTarget CustomEvent ' +
    'KeyboardEvent MouseEvent PointerEvent MessageEvent DOMException DOMParser XMLSerializer MutationObserver ResizeObserver IntersectionObserver ' +
    'PerformanceObserver TextEncoder TextDecoder ReadableStream WritableStream TransformStream Image Audio AudioContext Notification Buffer').split(' ')),
  py: new Set(('abs aiter all anext any ascii bin bool breakpoint bytearray bytes callable chr classmethod compile complex delattr dict dir divmod ' +
    'enumerate eval exec exit filter float format frozenset getattr globals hasattr hash help hex id input int isinstance issubclass iter len list ' +
    'locals map max memoryview min next object oct open ord pow print property quit range repr reversed round set setattr slice sorted staticmethod ' +
    'str sum super tuple type vars zip BaseException Exception ArithmeticError AssertionError AttributeError BlockingIOError BrokenPipeError ' +
    'BufferError ChildProcessError ConnectionAbortedError ConnectionError ConnectionRefusedError ConnectionResetError EOFError EnvironmentError ' +
    'FileExistsError FileNotFoundError FloatingPointError GeneratorExit IOError ImportError IndentationError IndexError InterruptedError ' +
    'IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError ModuleNotFoundError NameError NotADirectoryError NotImplementedError ' +
    'OSError OverflowError PermissionError ProcessLookupError RecursionError ReferenceError RuntimeError StopAsyncIteration StopIteration ' +
    'SyntaxError SystemError SystemExit TabError TimeoutError TypeError UnboundLocalError UnicodeDecodeError UnicodeEncodeError UnicodeError ' +
    'ValueError ZeroDivisionError Warning DeprecationWarning RuntimeWarning UserWarning').split(' ')),
};

/**
 * @typedef {{ file: string, id: string, kind: string, name: string, q: string, start: number, end: number, sig: string }} Sym
 * @typedef {{ to: Sym[], maybe: boolean, how: string }} Hit how is the rule that found it: file, import, self, class or name (by name only)
 */

/** The parent of a declaration by full name: 'Session' for 'Session.setState', '' for a top-level one. @param {Sym} s */
const parentOf = (s) => (s.q.length > s.name.length ? s.q.slice(0, s.q.length - s.name.length - 1) : '');

/** Is it visible from outside its file: at the top level or a field of exports. @param {Sym} s */
const isOuter = (s) => !parentOf(s) || /^(?:module\.)?exports$/.test(parentOf(s));

/**
 * Links over the map. map is { head, files } from readMap or build.
 * @param {{ head: any, files: any[] }} map
 */
function index(map) {
  const code = map.files.filter((rec) => !html.isWeb(rec));
  /** name → declarations. A Map, not an object: the name "constructor" is already taken on an object. @type {Map<string, Sym[]>} */
  const byName = new Map();
  /** file → language family: a JS function cannot be called from PHP, so name candidates come only from the same family. @type {Map<string, string>} */
  const family = new Map(code.map((rec) => [rec.file, FAMILY[rec.lang] || rec.lang]));
  /** @type {Map<string, { rec: any, syms: Sym[], byId: Map<string, Sym>, imports: Map<string, string[]>, aliases: Map<string, string> }>} */
  const files = new Map();
  /** Outer names from an export under another name (t968): stopping in { stopping: stopping_ }; a call by them is not dropped at once. */
  const outerNames = new Set();
  for (const rec of code) {
    const syms = rec.symbols.map((/** @type {any} */ s) => ({ file: rec.file, ...s }));
    for (const s of syms) { const l = byName.get(s.name); if (l) l.push(s); else byName.set(s.name, [s]); }
    for (const x of rec.aliases || []) outerNames.add(x[0]);
    files.set(rec.file, { rec, syms, byId: new Map(syms.map((/** @type {Sym} */ s) => [s.id, s])), imports: new Map((rec.imports || []).map((/** @type {string[]} */ x) => [x[0], [x[1], x[2]]])), aliases: new Map((rec.aliases || []).map((/** @type {string[]} */ x) => [x[0], x[1]])) });
  }

  /**
   * Rust: the folder with the root of the crate of a file, and its modules from there: src and ['util', 'text'] for src/util/text.rs.
   * @param {string} file @returns {{ crate: string, mods: string[] }}
   */
  function crateOf(file) {
    const own = path.posix.dirname(file);
    let crate = own;
    for (let d = own; ; d = path.posix.dirname(d)) {
      if (['lib.rs', 'main.rs'].some((n) => files.has(path.posix.join(d, n)))) { crate = d; break; }
      if (d === path.posix.dirname(d)) break;
    }
    const mods = path.posix.relative(crate, file).replace(/(?:(?:^|\/)mod|^lib|^main)?\.rs$/, '').split('/').filter(Boolean);
    return { crate, mods };
  }
  /** Crate folder and modules → the file, and the name of a crate → its folder: the map has no Cargo.toml, so the name is that of the folder. @type {Map<string, string> | null} */
  let rustFiles = null;
  /** The file of a Rust module by the path of a `use`; an inline module is not a file. @param {string} from @param {string} spec @returns {string | null} */
  function rustModule(from, spec) {
    if (!rustFiles) {
      rustFiles = new Map();
      for (const [file, f] of files) {
        if (f.rec.lang !== 'rs') continue;
        const { crate, mods } = crateOf(file);
        rustFiles.set(`${crate}\0${mods.join('/')}`, file);
        if (!mods.length && /(?:^|\/)src$/.test(crate)) rustFiles.set(`${path.posix.basename(path.posix.dirname(crate)).replace(/-/g, '_')}\0`, crate);
      }
    }
    const parts = spec.split('::');
    let { crate, mods } = crateOf(from);
    if (parts[0] === 'crate') { parts.shift(); mods = []; } else if (parts[0] === 'self') parts.shift();
    else if (parts[0] !== 'super') {
      const known = rustFiles.get(`${parts.shift()}\0`);
      if (!known) return null;
      crate = known;
      mods = [];
    }
    for (; parts[0] === 'super'; parts.shift()) mods = mods.slice(0, -1);
    return rustFiles.get(`${crate}\0${[...mods, ...parts].join('/')}`) || '';
  }

  /**
   * The map file that file from imports with spec; an external package is null, a file not in the map is ''.
   * @param {string} from @param {string} spec @param {string} lang @returns {string | null}
   */
  function moduleOf(from, spec, lang) {
    if (lang === 'rs') return rustModule(from, spec);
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
    const ext = path.posix.extname(base);
    const source = (TS_SOURCE[ext] || []).map((e) => base.slice(0, -ext.length) + e);
    const named = JS_EXT.map((e) => base + e);
    // With both files there TypeScript takes the source, and a script the file it names.
    return (lang === 'js' ? [...named, ...source] : [...source, ...named]).find((p) => files.has(p)) || '';
  }

  /** Has a file a declaration that is seen from outside by this name. A Rust module is not one: its file is another. @param {string} file @param {string} name */
  const declares = (file, name) => { const m = files.get(file); return !!m && (m.aliases.has(name) || m.syms.some((s) => s.name === name && s.kind !== 'module' && isOuter(s))); };
  /** Where an import row leads; the rows are objects of the map, so each is looked for once. @type {Map<string[], { mod: string, name: string } | null>} */
  const led = new Map();
  /**
   * The file an import of file from leads to, and the name in it ('*' is the whole file). null is an external package, an empty mod is a file not in the map.
   * A name that the file only takes from another one and hands on (from .core import center in __init__.py) leads to that one.
   * In Python the name may be a module: from . import core, from app import core.
   * @param {string} from @param {string[]} imp [module, name in the module] @param {string} lang @returns {{ mod: string, name: string } | null}
   */
  function target(from, imp, lang) {
    const known = led.get(imp);
    if (known !== undefined) return known;
    const [spec, name] = imp;
    const mod = moduleOf(from, spec, lang);
    /** @type {{ mod: string, name: string } | null} */
    let got = mod === null ? null : { mod, name };
    // Written before the search: two modules may take a name from each other.
    led.set(imp, got);
    if (!name || name === '*' || name === 'default' || (mod && declares(mod, name))) return got;
    const next = mod && mod !== from ? files.get(mod)?.imports.get(name) : undefined;
    const on = next ? target(mod || '', next, lang) : null;
    if (on && on.mod) got = on;
    else if (lang === 'py') {
      const sub = moduleOf(from, `${spec}${spec.endsWith('.') ? '' : '.'}${name}`, lang);
      if (sub) got = { mod: sub, name: '*' };
    }
    led.set(imp, got);
    return got;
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
    const top = all.filter(isOuter);
    return top.length ? top : all;
  }

  /**
   * The declarations with a name in one language family, by what a call may mean. A common name (run, get) has thousands of declarations and calls,
   * so the lists are made once per name and not per call. They are shared: nobody changes them.
   * @typedef {{ all: Sym[], bare: Sym[], bareIn: Set<string>, callable: Sym[], free: { file: string, list: Sym[] } }} Pool bareIn: the files of bare;
   * free: bare without the ones of a file, for the file asked about last, as the calls of one file go together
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
      by.set(name, (p = { all, bare, bareIn: new Set(bare.map((s) => s.file)), callable: all.filter((s) => !VARS.has(s.kind)), free: { file: '', list: [] } }));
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

  /** Class and method → the methods, together and by file: K.run() with K in a thousand files. @type {Map<string, { all: Sym[], byFile: Map<string, Sym[]> }>} */
  const methods = new Map();
  /** @param {string} fam @param {string} cls @param {string} name */
  function methodsOf(fam, cls, name) {
    const key = `${fam}\0${cls}\0${name}`;
    let got = methods.get(key);
    if (!got) {
      const own = classIn(cls);
      const all = poolOf(name, fam).all.filter((s) => own.has(s.file) && s.q.endsWith(`${cls}.${name}`));
      methods.set(key, (got = { all, byFile: new Map() }));
      for (const s of all) { const l = got.byFile.get(s.file); if (l) l.push(s); else got.byFile.set(s.file, [s]); }
    }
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
        const at = target(file, imp, lang);
        if (!at) return null;
        // Python: from app import center found the module app/center.py, and a module is not called. So the name is another one, that app takes with a `*`,
        // and a `*` is not in the map: whose it is, is not known, and it is looked for by name.
        const isModule = lang === 'py' && at.name === '*' && imp[1] !== '*';
        if (at.mod && !isModule) { const r = one(fit(inModule(at.mod, at.name, name)), 'import'); if (r) return r; }
      }
      // PHP: functions are global, and if there is one with this name, it is that. JS and Python: the name could come from anywhere (a parameter, a window global): only "maybe".
      if (pool.bareIn.has(file) && pool.free.file !== file) pool.free = { file, list: pool.bare.filter((s) => s.file !== file) };
      const free = pool.bareIn.has(file) ? pool.free.list : pool.bare;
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
      const at = target(file, imp, lang);
      if (!at) return null;
      if (at.mod) {
        // m.sub.f(): f is searched by the last link of the chain inside the module.
        const r = one(fit(inModule(at.mod, parts.length > 1 && lang !== 'py' ? parts[parts.length - 1] : at.name, name)), 'import');
        if (r) return r;
        // A project module field by value (sender.id, where sender is require('./sender')): it is not in the module, and we do not search by name: it is not a method from another file.
        if (kind === 'r' && parts.length === 1) return null;
      }
    }
    if (parts.length === 1 && !SELF.has(base)) {
      const cls = classIn(base).size ? methodsOf(family.get(file) || '', base, name) : null;
      // The class of the own file hides its namesakes.
      if (cls && cls.all.length) return one(cls.byFile.get(file) || cls.all, 'class');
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

  /** Paths of `use` lines that start with the name of a crate or of a module: do they lead into the project. @type {Map<string, boolean>} */
  const ownUses = new Map();
  /** Does a `use` bring a name of the project. A macro with #[macro_export] is at the root of its crate, wherever it is written. @param {string[]} imp [path, name there] */
  function isOwnUse([from, name]) {
    if (/^(?:crate|self|super)(?:::|$)/.test(from)) return true;
    const key = `${from}::${name}`;
    let got = ownUses.get(key);
    if (got === undefined) ownUses.set(key, (got = rustLinks.byPath(key).length > 0));
    return got;
  }

  /** Is a file of the map in the tests. @type {Map<string, boolean>} */
  const tests = new Map([...files.keys()].map((file) => [file, TESTS.test(file)]));
  const isTest = (/** @type {string} */ file) => !!tests.get(file);

  /**
   * Is a link known only by a name: of a function, a method or a class. No import and no path says that it is this one, so with a single candidate too
   * it may be a namesake of the language or of a library: a stub of it in a test would collect the calls of the whole project.
   * A macro of a Rust project is called without a `use`, so it is by name only when a `use` brings it from a foreign crate, or when only the tests declare it.
   * @param {any} f the file of the row @param {any[]} row @param {Hit} r
   */
  function isByName(f, row, r) {
    if (f.rec.lang !== 'rs') return r.how === 'name' || r.how === 'class';
    if (row[3] === '!') { const use = f.imports.get(row[0]); return use ? !isOwnUse(use) : !isTest(f.rec.file) && r.to.every((s) => isTest(s.file)); }
    return r.how === 'name';
  }

  /**
   * What the rest of the code refers to most: files and declarations by the number of other files that do it, then by the number of places (lines).
   * Files go before places: 300 calls from one neighbor say less than one call from each of 40 files. Calls inside the own file do not count.
   * A place stands by its strongest links, the weaker ones never add to them and are told beside (more, named): 0) exact ones; 1) by name only (isByName), without a receiver or with a class;
   * 2) by name only, a method of something unknown, x.f(), or a declaration of the tests called from outside them: the program does not call its tests,
   * so it is a stub of something foreign. All but the exact ones are `maybe`. callers() may call a link by name exact, it is not here.
   * A link that fits many declarations by name raises none of them, it is only counted (several). All calls are looked at once:
   * callers() for each declaration would take the product of the calls and the declarations of a name.
   * @typedef {{ files: number, places: number, maybe: boolean, level: number, more: number, named: number, foreign: number }} Used more: other files that
   * refer to the place by weaker links only; named: those of them that do it by links of level 1; foreign: of the files of level 1 (files at this level,
   * named at level 0) those that do it only by a name of the language (BUILT_IN)
   * @param {(file: string) => boolean} [inDir] the files asked about: of the others only `several` is left out, the lists are whole
   * @returns {{ files: (Used & { file: string })[], symbols: (Used & { s: Sym })[], several: number }} the most used first
   */
  function top(inDir = () => true) {
    /**
     * files and places are by the strength of the links; a file counts once, by its strongest link.
     * @typedef {{ files: number[], places: number[], last: string, best: number, lines: Set<number>, own: boolean, odd: boolean, foreign: number }} Count
     * last: the file counted now; best, lines, own (it has a link of level 1 by a name of the project) and odd (it is in foreign): of that file
     */
    /** @template K @param {Map<K, Count>} by @param {K} key @param {string} from @param {number} level @param {number} line @param {boolean} [borrowed] */
    const add = (by, key, from, level, line, borrowed = false) => {
      let c = by.get(key);
      if (!c) by.set(key, (c = { files: [0, 0, 0], places: [0, 0, 0], last: '', best: 0, lines: new Set(), own: false, odd: false, foreign: 0 }));
      if (c.last !== from) { c.files[level]++; c.last = from; c.best = level; c.lines = new Set(); c.own = false; c.odd = false; }
      else if (level < c.best) { c.files[c.best]--; c.files[level]++; c.best = level; }
      if (level === 1 && !borrowed) c.own = true;
      const odd = c.best === 1 && !c.own;
      if (odd !== c.odd) { c.foreign += odd ? 1 : -1; c.odd = odd; }
      const at = line * 3 + level;
      if (!c.lines.has(at)) { c.lines.add(at); c.places[level]++; }
    };
    /** @type {Map<string, Count>} */
    const usedFiles = new Map();
    /** @type {Map<Sym, Count>} */
    const usedSyms = new Map();
    /**
     * Two items of a list are enough to tell whether there is one, and whether there is another besides the file of the call. A list may have thousands of them
     * and is shared by the calls (Pool), so it is looked through once. Weak: some lists are made for one file or one call.
     * @param {(s: Sym, got: Sym[]) => boolean} fits @returns {(l: Sym[]) => Sym[]}
     */
    const firstTwo = (fits) => {
      const known = new WeakMap();
      return (l) => {
        let got = known.get(l);
        if (!got) { known.set(l, (got = [])); for (const s of l) if (fits(s, got)) { got.push(s); if (got.length > 1) break; } }
        return got;
      };
    };
    const outside = firstTwo((s) => !isTest(s.file));
    const asked = firstTwo((s, got) => (!got.length || got[0].file !== s.file) && inDir(s.file));
    const askedOutside = firstTwo((s, got) => (!got.length || got[0].file !== s.file) && !isTest(s.file) && inDir(s.file));
    let several = 0;
    for (const [from, f] of files) {
      for (const row of f.rec.calls || []) {
        const r = resolve(from, row);
        if (!r || isVariable(f, row, r)) continue;
        const byName = isByName(f, row, r);
        // The program does not call its tests: of the candidates the ones outside them are left, if there are any.
        const program = byName && !isTest(from) ? outside(r.to) : [];
        const to = program.length ? program : r.to;
        if (byName && to.length > 1) { if ((program.length ? askedOutside : asked)(r.to).some((s) => s.file !== from)) several++; continue; }
        const unknown = r.how === 'name' && !!row[3] && row[3] !== '!';
        const level = !byName ? 0 : unknown || (isTest(to[0].file) && !isTest(from)) ? 2 : 1;
        const others = to.filter((s) => s.file !== from);
        // A name that the file imports is not of the language, even when the import leads only to a file that hands it on (export … from).
        const borrowed = byName && !row[3] && !f.imports.has(row[0]) && !!BUILT_IN[family.get(from) || '']?.has(row[0]);
        for (const s of others) if (!VARS.has(s.kind)) add(usedSyms, s, from, level || Number(r.maybe), row[1], borrowed);
        // Two variants of a function in one file: which of them is called is not known, the file is. In Rust a link may be "maybe" for other reasons too.
        const sure = !r.maybe || (f.rec.lang !== 'rs' && to.length > 1 && to.every((s) => s.file === to[0].file));
        for (const file of new Set(others.map((s) => s.file))) add(usedFiles, file, from, level || Number(!sure), row[1], borrowed);
      }
      // A file of types or of values taken as module.NAME has no calls, only imports; an import has no line in the map.
      for (const imp of f.imports.values()) {
        const at = target(from, imp, f.rec.lang);
        // Rust: use a::b may bring a module that is written in the file of a, and `use a::*` says nothing of the names.
        const file = at && (f.rec.lang !== 'rs' || declares(at.mod, at.name)) ? at.mod : '';
        const c = usedFiles.get(file);
        if (file && file !== from && !(c && c.last === from && c.best === 0)) add(usedFiles, file, from, 0, 0);
      }
    }
    /** @template K @param {Map<K, Count>} by @param {(key: K) => string} name */
    const sorted = (by, name) => [...by].map(([key, { files, places, foreign }]) => {
      const level = files.findIndex((n) => n > 0);
      const named = level ? 0 : files[1];
      return { key, name: name(key), files: files[level], places: places[level], maybe: level > 0, level, more: named + (level < 2 ? files[2] : 0), named, foreign };
    }).sort((a, b) => a.level - b.level || b.files - a.files || b.places - a.places || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return {
      files: sorted(usedFiles, (file) => file).map(({ key, name, ...used }) => ({ file: name, ...used })),
      symbols: sorted(usedSyms, (s) => `${s.file}:${String(s.start).padStart(7, '0')}`).map(({ key, name, ...used }) => ({ s: key, ...used })),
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
