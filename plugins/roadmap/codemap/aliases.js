// @ts-check
// Imports by a path alias ('@/lib/db', '~/util', a key of "paths" in tsconfig.json, or a path from the folder of its "baseUrl"). The code map does not
// follow them, so links.js has no link for them: `kermach code top` says how many there are, and a center that is missing from its lists does not pass in silence.
'use strict';
const fs = require('fs');
const path = require('path');
const { MAX_BYTES } = require('./index');
const { scriptAt } = require('./links');

/** No package has a name that starts so. */
const MARKED = /^(?:@@?\/|~~?\/|#|\$lib(?:\/|$))/;
/** A sheet, a picture or data is not code: its import would count nowhere. */
const ASSET = /\.(?:css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|json|html|md|txt)(?:\?.*)?$/i;
/** Languages of the map whose imports may have aliases. */
const SCRIPTS = new Set(['js', 'ts', 'tsx']);
/**
 * A string, which is kept, or a comment; a string or a comma before a closing bracket. A string and a comment without an end go to the end of the text:
 * searched again from each quote inside it, a broken config would take minutes.
 */
const COMMENTS = /("[^"\\]*(?:\\[\s\S]?[^"\\]*)*"?)|\/\/.*|\/\*[\s\S]*?(?:\*\/|$)/g;
const COMMAS = /("[^"\\]*(?:\\[\s\S]?[^"\\]*)*"?)|,(?=\s*[\]}])/g;

/** @param {string} file */
const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/** A config of TypeScript has comments and commas before a closing bracket. A broken one, or one bigger than any file of the map, is not read. @param {string} file @returns {any} */
function readConfig(file) {
  const keep = (/** @type {string} */ _, /** @type {string | undefined} */ string) => string || '';
  try {
    if (fs.statSync(file).size > MAX_BYTES) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(COMMENTS, keep).replace(COMMAS, keep));
  } catch { return null; }
}

/** A config named in another one: as it is written, without .json, or a folder. @param {string} from @param {string} name */
function configAt(from, name) {
  const to = path.resolve(path.dirname(from), name);
  return [to, `${to}.json`, path.join(to, 'tsconfig.json')].find(isFile) || to;
}

/**
 * An option of a config and the config where it is written. As in TypeScript, its own one takes the place of what it extends, and of several extended
 * configs the last one with the option is taken. A config taken from a package ("extends": "@org/tsconfig") is not looked for.
 * @param {string} file @param {'paths' | 'baseUrl'} option @param {Set<string>} seen configs may extend each other @returns {{ value: any, at: string } | undefined}
 */
function optionOf(file, option, seen) {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const json = readConfig(file) || {};
  const value = (json.compilerOptions || {})[option];
  if (value !== undefined) return { value, at: file };
  for (const name of [json.extends].flat().reverse()) {
    const got = typeof name === 'string' && name.startsWith('.') ? optionOf(configAt(file, name), option, seen) : undefined;
    if (got) return got;
  }
  return undefined;
}

/**
 * The keys of "paths" of a config and of the configs it refers to, and the places where a path that looks like a package may be: src/* for
 * the folder of "baseUrl", and what the key of anything ('*') points to. A key that only points to types in node_modules is not an alias.
 * @param {string} file @param {Set<string>} seen configs may refer to each other @returns {{ keys: string[], bases: string[] }[]}
 */
function settingsOf(file, seen) {
  if (seen.has(file)) return [];
  seen.add(file);
  const paths = optionOf(file, 'paths', new Set());
  const keys = Object.entries((paths && paths.value) || {})
    .filter(([key, targets]) => key !== '*' && Array.isArray(targets) && !targets.every((t) => /node_modules/.test(t))).map(([key]) => key);
  const base = optionOf(file, 'baseUrl', new Set());
  const bases = base && typeof base.value === 'string' ? [path.resolve(path.dirname(base.at), base.value, '*')] : [];
  const any = paths && paths.value && paths.value['*'];
  const dir = bases[0] ? path.dirname(bases[0]) : path.dirname((paths || { at: file }).at);
  bases.push(...(Array.isArray(any) ? any : []).filter((t) => typeof t === 'string' && t.includes('*')).map((t) => path.resolve(dir, t)));
  const { references } = readConfig(file) || {};
  // A full path, or one of another disk (Z:app), may lead to a network folder: a project that came from elsewhere must not send there.
  const parts = Array.isArray(references) ? references.map((r) => r && r.path).filter((p) => typeof p === 'string' && !path.isAbsolute(p) && !/^[a-z]:/i.test(p)) : [];
  return [{ keys, bases }, ...parts.flatMap((p) => settingsOf(configAt(file, p), seen))];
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
  const inMap = new Set(files.map((rec) => rec.file));
  /** @type {Map<string, { keys: string[], bases: string[] }>} folder of the project → the keys seen from it, and the places from the project folder */
  const known = new Map();
  /** The settings of the nearest folder, up to the project one, that has a config. @param {string} dir @returns {{ keys: string[], bases: string[] }} */
  function settingsAt(dir) {
    let got = known.get(dir);
    if (got) return got;
    const own = ['tsconfig.json', 'jsconfig.json'].map((n) => path.join(root, dir, n)).filter(isFile);
    if (own.length || dir === '.') {
      const all = own.flatMap((file) => settingsOf(file, new Set()));
      got = { keys: all.flatMap((x) => x.keys), bases: [...new Set(all.flatMap((x) => x.bases))].map((b) => path.relative(path.resolve(root), b).replace(/\\/g, '/')) };
    } else got = settingsAt(path.posix.dirname(dir));
    known.set(dir, got);
    return got;
  }
  let n = 0;
  for (const rec of files) {
    if (!SCRIPTS.has(rec.lang)) continue;
    for (const spec of new Set((rec.imports || []).map((x) => x[1]))) {
      if (ASSET.test(spec)) continue;
      if (MARKED.test(spec)) { n++; continue; }
      const { keys, bases } = settingsAt(path.posix.dirname(rec.file));
      // A path from there looks like a package, so it is one only when there is such a file in the map.
      if (keys.some((key) => fits(key, spec)) || (!/^[./]/.test(spec) && bases.some((b) => scriptAt(path.posix.normalize(b.replace('*', () => spec)), rec.lang, (p) => inMap.has(p))))) n++;
    }
  }
  return n;
}

module.exports = { count };
