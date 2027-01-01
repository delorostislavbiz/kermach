// @ts-check
'use strict';
/**
 * The folder a credits job works in: a copy of this project that was made for this job (git worktree, branch kermach/credits-cN).
 * The file of the job only names the folder; git of the project says whether it is one. Nothing is started in the folder before that.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const projectKey = require('../roadmap/project-key.js');

const WIN = process.platform === 'win32';
/**
 * The long real path, off the main thread. Of the path as it is written: after a link ".." is another folder for the system than for path.resolve.
 * Some disks do not tell it (a disk in memory). Then on Windows node goes through the links itself: there ".." is taken away before a folder is opened, by the system too.
 * @param {string} p @returns {Promise<string>}
 */
const realpath = (p) => new Promise((resolve, reject) => {
  const back = (/** @type {Error | null} */ e, /** @type {string} */ r) => (e ? reject(e) : resolve(r));
  fs.realpath.native(p, (e, r) => (e && WIN ? fs.realpath(p, back) : back(e, r)));
});

/**
 * own: the copy, with its path and branch as git knows them, and the folder of git of the project (common): from here on this path is used, not the one in the file; gone: there is no such folder; other: the folder is something else;
 * unknown: git gave no answer, and why; untrusted: it was not started, the person has not trusted the project.
 * @typedef {{ is: 'own', path: string, branch: string, common: string } | { is: 'gone' } | { is: 'other' } | { is: 'unknown', why: string, untrusted?: true }} Found
 */

/** The share of a path on a server, \\server\share; '' for any other, \\?\ and \\.\ too. @param {string} p */
const shareOf = (p) => (/^\\\\[^\\?.][^\\]*\\[^\\]+/.exec(path.resolve(p).toLowerCase()) || [''])[0];
/**
 * The address of a server that is not to be asked: one that is off holds the call for 21 seconds. The share the project itself lies on is asked anyway,
 * also if the project is opened by the letter of a network drive. @param {string} p @param {string} dir the project, or a folder in it
 */
const onServer = (p, dir) => WIN && path.resolve(p).startsWith('\\\\') && !(shareOf(p) && [dir, projectKey.keyOf(dir)].some((d) => shareOf(d) === shareOf(p)));

/** The folder is there; another server is not asked. For what is shown: it does not say whose the folder is. @param {string | undefined} copy @param {string} dir the project, or a folder in it */
const there = (copy, dir) => !!copy && path.isAbsolute(copy) && !onServer(copy, dir) && fs.existsSync(copy);

/** @param {string} dir @param {string[]} args @returns {Promise<{ out: string, why: string, untrusted?: true }>} */
async function git(dir, args) {
  const { gitExe, gitNear, isUntrusted } = require('../../dist/main/find-program');
  await gitNear(dir);
  /** @type {ReturnType<typeof gitExe>} */
  let g;
  try { g = gitExe(dir); } catch (e) {
    if (!isUntrusted(e)) throw e;
    return { out: '', why: require('../../dist/main/worktree').inWords(e).message, untrusted: true };
  }
  return new Promise((resolve) => {
    execFile(g.file, [...g.pre, ...args], { cwd: dir, timeout: 60000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (e, out, err) => {
      resolve({ out: String(out || ''), why: e ? String(err || e.message).trim().split('\n').pop() || 'git' : '' });
    });
  });
}

/** Whether both are one folder on the disk; one that is not there is none. @param {string} a @param {string} b @param {string} dir the project */
async function same(a, b, dir) {
  if (onServer(a, dir) || onServer(b, dir)) return false;
  try {
    const [x, y] = await Promise.all([realpath(a), realpath(b)]);
    return projectKey.asWritten(x) === projectKey.asWritten(y);
  } catch { return false; }
}

/** The file .git of the copy leads to the record of this copy in git of the project (common), and the record leads back. @param {string} copy @param {string} common @param {string} dir the project */
async function linked(copy, common, dir) {
  try {
    const file = path.join(copy, '.git');
    if (!(await fs.promises.lstat(file)).isFile()) return false;
    // As git reads it: only the ends of lines are cut off, and the path is the system's to open.
    const [, to] = /^gitdir: (.+)[\r\n]*$/.exec(await fs.promises.readFile(file, 'utf8')) || [];
    if (!to) return false;
    const from = (/** @type {string} */ base, /** @type {string} */ p) => (path.isAbsolute(p) ? p : `${base}${path.sep}${p}`);
    if (onServer(from(copy, to), dir)) return false;
    const own = await realpath(from(copy, to));
    if (!await same(path.dirname(own), path.join(common, 'worktrees'), dir)) return false;
    return await same(from(own, (await fs.promises.readFile(path.join(own, 'gitdir'), 'utf8')).trim()), file, dir);
  } catch { return false; }
}

/**
 * What the folder is for this job. branch is the one in the file of the job; without it any branch of the job will do.
 * @param {string} dir the project @param {string} id cN @param {string | undefined} copy @param {string} [branch] @returns {Promise<Found>}
 */
async function find(dir, id, copy, branch) {
  if (!copy) return { is: 'gone' };
  if (!path.isAbsolute(copy) || onServer(copy, dir)) return { is: 'other' };
  const [list, common] = await Promise.all([git(dir, ['worktree', 'list', '--porcelain']), git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])]);
  if (list.why || common.why) return { is: 'unknown', why: list.why || common.why, ...(list.untrusted || common.untrusted ? { untrusted: true } : {}) };
  const name = `kermach/credits-${id}`;
  // The first one is the main folder of the project.
  for (const block of list.out.split(/\r?\n\r?\n/).slice(1)) {
    const at = (/^worktree (.+?)\r?$/m.exec(block) || [])[1];
    const on = (/^branch refs\/heads\/(.+?)\r?$/m.exec(block) || [])[1] || '';
    if (!at || (on !== name && !(on.startsWith(`${name}-`) && /^\d+$/.test(on.slice(name.length + 1)))) || (branch && branch !== on)) continue;
    let own = path.resolve(at);
    if (!await same(own, copy, dir) || await same(own, dir, dir)) continue;
    // For git a network drive is the address of its server, and cmd.exe does not start in one: the letter stays.
    if (shareOf(own) && !shareOf(copy)) own = path.resolve(copy);
    return await linked(own, common.out.trim(), dir) ? { is: 'own', path: own, branch: on, common: common.out.trim() } : { is: 'other' };
  }
  return await exists(copy) ? { is: 'other' } : { is: 'gone' };
}

/**
 * The commit the branch of a copy stands on, by the files of git of the project: git may not start in a folder that is not trusted any more.
 * '' when it is not in them. @param {string} common the folder of git @param {string} branch
 */
function tipOf(common, branch) {
  if (!common || !branch) return '';
  const ref = `refs/heads/${branch}`;
  const read = (/** @type {string} */ name) => { try { return fs.readFileSync(path.join(common, name), 'utf8'); } catch { return ''; } };
  const packed = () => read('packed-refs').split(/\r?\n/).find((l) => l.slice(l.indexOf(' ') + 1) === ref) || '';
  return (/^(?:[0-9a-f]{40}|[0-9a-f]{64})(?=\s|$)/.exec(read(ref) || packed()) || [''])[0];
}

/** @param {string} p */
const exists = (p) => fs.promises.lstat(p).then(() => true, () => false);

/** Why nothing is done with the folder; '' if it is the copy or is not there. @param {string} id @param {string | undefined} copy @param {Found} at */
function refusal(id, copy, at) {
  if (at.is === 'other') return `${id}: папка ${copy} — не копия этого проекта для задания ${id}, поэтому Kermach с ней ничего не делает`;
  if (at.is === 'unknown' && at.untrusted) return `${id}: ${at.why}`;
  return at.is === 'unknown' ? `${id}: git не ответил, копия ли этого проекта папка ${copy}: ${at.why}` : '';
}

module.exports = { find, there, refusal, tipOf };
