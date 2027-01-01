// kermach-transcript: what every call of git says first (divergences D-105 and D-106). An entry of divergences.json
//   { "id": "D-0xx", "session", "gitFirst": ["-c", "core.fsmonitor=false"] }
// puts these arguments before the ones of each call of git in the baseline of that session, the launch thread's calls too; of several
// entries of one session the arguments follow each other in the order of the entries. Then
// all is compared exactly: a call of git without them, or with them in another place, is red. An entry that finds no call is refused.
'use strict';

/** The app starts two programs whose path is not compared: git, and the PowerShell of the system, which begins so. */
const POWERSHELL = '-NoProfile';
const isGit = (/** @type {any} */ r) =>
  r.k === 'edge' &&
  r.what === 'execFile' &&
  r.file === '<path>' &&
  Array.isArray(r.args) &&
  r.args.length > 0 &&
  r.args[0] !== POWERSHELL;

/** Is this entry one of the first arguments of git; a wrong one is refused. @param {any} d */
function isGitFirst(d) {
  if (!('gitFirst' in d)) return false;
  const known = Object.keys(d).every((k) => ['id', 'session', 'gitFirst', 'about'].includes(k));
  const args = Array.isArray(d.gitFirst) && d.gitFirst.length > 0;
  if (!known || !args || !d.gitFirst.every((/** @type {unknown} */ a) => typeof a === 'string' && !!a))
    throw new Error(
      `divergences.json: "gitFirst" without its arguments, or with more: ${JSON.stringify(d).slice(0, 200)}`,
    );
  return true;
}

/**
 * The baseline whose calls of git say this first; as it is when the session has no entry.
 * @param {string} session @param {any[]} base the baseline's records after `adjusted`
 * @param {any[]} all test/transcripts/divergences.json @returns {any[]}
 */
function withGitFirst(session, base, all) {
  const first = all.filter((e) => isGitFirst(e) && e.session === session).flatMap((d) => d.gitFirst);
  if (!first.length) return base;
  if (!base.some(isGit))
    throw new Error(`divergences.json: "gitFirst" for ${session}, whose baseline has no call of git`);
  return base.map((r) => (isGit(r) ? { ...r, args: [...first, ...r.args] } : r));
}

module.exports = { withGitFirst, isGitFirst };
