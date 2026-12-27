// @ts-check
// Imports by a path alias ('@/lib/db', '~/util', or a key of "paths" in tsconfig.json). The code map does not follow them, so links.js has no link
// for them: `kermach code top` says how many there are, and a center that is missing from its lists does not pass in silence.
'use strict';
const fs = require('fs');
const path = require('path');

/** No package has a name that starts so. */
const MARKED = /^(?:@@?\/|~~?\/|#|\$lib(?:\/|$))/;
/** A sheet, a picture or data is not code: its import would count nowhere. */
const ASSET = /\.(?:css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|json|html|md|txt)(?:\?.*)?$/i;
/** Languages of the map whose imports may have aliases. */
const SCRIPTS = new Set(['js', 'ts', 'tsx']);

/** @param {string} file */
const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/** A config of TypeScript has comments and commas before a closing bracket; both are left alone inside strings. @param {string} file @returns {any} */
function readConfig(file) {
  const keep = (/** @type {string} */ _, /** @type {string | undefined} */ string) => string || '';
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, keep).replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, keep));
  } catch { return null; }
}

/** A config named in another one: as it is written, without .json, or a folder. @param {string} from @param {string} name */
function configAt(from, name) {
  const to = path.resolve(path.dirname(from), name);
  return [to, `${to}.json`, path.join(to, 'tsconfig.json')].find(isFile) || to;
}

/**
 * "paths" of a config. As in TypeScript, its own ones take the place of all that it extends, and of several extended configs the last one with paths is taken.
 * A config taken from a package ("extends": "@org/tsconfig") is not looked for.
 * @param {string} file @param {Set<string>} seen configs may extend each other @returns {Record<string, any> | undefined}
 */
function pathsOf(file, seen) {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const json = readConfig(file) || {};
  const own = (json.compilerOptions || {}).paths;
  if (own !== undefined) return own || {};
  for (const name of [json.extends].flat().reverse()) {
    const got = typeof name === 'string' && name.startsWith('.') ? pathsOf(configAt(file, name), seen) : undefined;
    if (got) return got;
  }
  return undefined;
}

/**
 * The keys of "paths" of a config and of the configs it refers to. The key of anything ('*') and a key
 * that only points to types in node_modules are not aliases.
 * @param {string} file @param {Set<string>} seen configs may refer to each other @returns {string[]}
 */
function keysOf(file, seen) {
  if (seen.has(file)) return [];
  seen.add(file);
  const own = Object.entries(pathsOf(file, new Set()) || {})
    .filter(([key, targets]) => key !== '*' && Array.isArray(targets) && !targets.every((t) => /node_modules/.test(t))).map(([key]) => key);
  const { references } = readConfig(file) || {};
  const parts = Array.isArray(references) ? references.map((r) => r && r.path).filter((p) => typeof p === 'string') : [];
  return [...own, ...parts.flatMap((p) => keysOf(configAt(file, p), seen))];
}

/** Is spec of the key: '@app/*' or 'config'. @param {string} key @param {string} spec */
function fits(key, spec) {
  const [head, tail] = key.split('*');
  return tail === undefined ? spec === key : spec.length >= head.length + tail.length && spec.startsWith(head) && spec.endsWith(tail);
}

/**
 * How many imports of the files of the map go by a path alias. One path imported by a file is one import, whatever it takes from it.
 * @param {{ file: string, lang: string, imports?: string[][] }[]} files @param {string} root the project folder
 */
function count(files, root) {
  /** @type {Map<string, string[]>} folder of the project → the keys seen from it */
  const known = new Map();
  /** The keys of the nearest folder, up to the project one, that has a config. @param {string} dir @returns {string[]} */
  function keysAt(dir) {
    let got = known.get(dir);
    if (got) return got;
    const own = ['tsconfig.json', 'jsconfig.json'].map((n) => path.join(root, dir, n)).filter(isFile);
    if (own.length || dir === '.') got = own.flatMap((file) => keysOf(file, new Set()));
    else got = keysAt(path.posix.dirname(dir));
    known.set(dir, got);
    return got;
  }
  let n = 0;
  for (const rec of files) {
    if (!SCRIPTS.has(rec.lang)) continue;
    for (const spec of new Set((rec.imports || []).map((x) => x[1]))) {
      if (ASSET.test(spec)) continue;
      if (MARKED.test(spec) || keysAt(path.posix.dirname(rec.file)).some((key) => fits(key, spec))) n++;
    }
  }
  return n;
}

module.exports = { count };
