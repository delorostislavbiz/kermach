// The agents of a live window are stand-ins, and the real ones of the computer are out of its reach: findProgram takes an .exe of
// any folder of PATH and of the home folder before a .cmd, so a stand-in that is only the first in PATH is not enough.
'use strict';
const fs = require('fs');
const path = require('path');

const AGENTS = ['claude', 'codex', 'grok', 'agy'];
const has = (dir) =>
  AGENTS.some((n) => ['', '.exe', '.cmd', '.bat', '.ps1'].some((e) => fs.existsSync(path.join(dir, n + e))));

/** The environment with another home folder and with no folder of a real agent in PATH; bin, the stand-ins, is the first there. */
function away(env, bin, home) {
  const at = path.join(home, 'AppData');
  for (const d of ['Local', 'Roaming']) fs.mkdirSync(path.join(at, d), { recursive: true });
  const rest = (env.PATH || env.Path || '').split(path.delimiter).filter((d) => d && !has(d));
  return {
    USERPROFILE: home,
    HOME: home,
    APPDATA: path.join(at, 'Roaming'),
    LOCALAPPDATA: path.join(at, 'Local'),
    PATH: [bin, ...rest].join(path.delimiter),
  };
}

/**
 * What is wrong with what the program finds, '' if nothing: each agent of names is the stand-in in bin, another one is not found at
 * all, and with no stand-ins none is.
 */
function wrong(findProgram, env, bin, names) {
  const bare = {
    ...env,
    PATH: env.PATH.split(path.delimiter)
      .filter((d) => d !== bin)
      .join(path.delimiter),
  };
  for (const n of AGENTS) {
    const real = findProgram(n, bare);
    if (real) return `${n} of the computer is in reach: ${JSON.stringify(real)}`;
    const found = findProgram(n, env);
    const file = found && (found.pre.at(-1) || found.file);
    if (names.includes(n) ? !file || path.dirname(file) !== bin : found)
      return `${n} is not the stand-in: ${JSON.stringify(found)}`;
  }
  return '';
}

module.exports = { away, wrong };
