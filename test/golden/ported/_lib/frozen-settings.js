// t2017: a stand-in ctx.settings for plugin probes, with the same properties as the app (src/main/settings.js + plugin-bridge.js).
// Why: the probes gave the plugin get: () => bag - the probe's own mutable bag. A plugin that writes into the get result
// "saved" settings without set and the probe stayed green; in the app the get result is frozen (t1991) and such a write is lost.
//
// Converting a probe takes one line, the probe's storage stays as it was:
//   was:  settings: { get: () => bag, set: (v) => { bag = v; } },
//   now:  settings: require('../_lib/frozen-settings.js')(() => bag, (v) => { bag = v; }),
//
// Properties (as in the app):
// - get: a deeply frozen copy of the bag, the same one until the bag changes (settings.js pluginSettingsOf, t1991).
//   No bag - a new empty {} on every call (plugin-bridge.js: `return s ? s : {}`).
// - set(v): the probe's storage gets a JSON copy of v, not the plugin's own object (settings.js puts a new object into cur).
//   The result is a mutable copy of the bag after the write (bridge: settings.set(...).pluginSettings[id] is a copy of get()).
//   The refused flag (t1989, non-enumerable) is carried from the probe setter's result into the result.
// - A change of the bag that bypasses set (the probe edits its bag in place or assigns a new one) is visible to the plugin at the next get -
//   like a write by another writer in the app. So the comparison with the previous copy is by JSON text, not by reference.
//   This is cheap for a probe (the bags are small); the app does not need it: there only set changes the bag.
'use strict';

/** Deep freeze, like deepFreeze in src/main/settings.js. @param {any} v */
const deepFreeze = (v) => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k of Object.keys(v)) deepFreeze(v[k]); }
  return v;
};
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * @param {() => any} getter the probe's bag right now
 * @param {(v: any) => any} [setter] the probe's write of the bag; a result with a non-enumerable refused means the write was refused
 * @returns {{ get: () => any, set: (v: any) => any }}
 */
module.exports = function frozenSettings(getter, setter) {
  let lastText = null;
  /** @type {any} */
  let frozen = null;
  const get = () => {
    const s = getter();
    if (!s || typeof s !== 'object') { lastText = null; frozen = null; return {}; }
    const text = JSON.stringify(s);
    if (text !== lastText || !frozen) { frozen = deepFreeze(JSON.parse(text)); lastText = text; }
    return frozen;
  };
  const set = (v) => {
    const r = setter ? setter(copy(v)) : undefined;
    const now = getter();
    const out = now && typeof now === 'object' ? copy(now) : {};
    if (r && typeof r === 'object' && r.refused) Object.defineProperty(out, 'refused', { value: r.refused });
    return out;
  };
  return { get, set };
};
