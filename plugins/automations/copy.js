// @ts-check
// A run in a copy of the project (t1920, the automation functions spec, item 20). An automation with "Write to the project folder" does not write to the project,
// but to a new kermach copy (main\worktree.js): its own folder "<Project>-copies\auto-<number>-<run>" (the folder suffix is Russian in the code) and the branch kermach/auto-<number>-<run>.
// The changes are never merged into the project by themselves: "View changes", "Merge", "Discard" are in the run window.
// Each run gets a copy from the fresh state of the project. With MAX_PENDING unmerged copies the run does not start (a pause) until the person decides.
// Unmerged copies are counted from git (worktree list), not from our own list: a copy can also be merged with the kermach copy command, and the run history keeps the last 50.
const { execFile } = require('child_process');
const worktree = require('../../dist/main/worktree');
const { gitExe, gitNear } = require('../../dist/main/find-program');

/** The number of unmerged copies at which the automation is paused. */
const MAX_PENDING = 3;
/** How many characters of the diff go to the window: more is cut and marked. */
const DIFF_MAX = 400000;

/** The start of an automation's copy name. @param {string} id */
const prefix = (id) => `auto-${id}-`;
/** The name of a run's copy. @param {string} id @param {string} stamp */
const nameOf = (id, stamp) => `${prefix(id)}${stamp}`;

/**
 * The unmerged copies of an automation: project copies named auto-<number>-…; null if git did not answer. Throws if the project is not trusted (isUntrusted).
 * @param {string} project @param {string} id
 */
async function pending(project, id) {
  const all = await worktree.copies(project);
  if (!all) return null;
  return all.filter((c) => c.name.startsWith(prefix(id)) && c.branch === `kermach/${c.name}`);
}

/**
 * The copy of one run: from the fresh state of the project, but only files under git: the last commit plus the person's unsaved edits
 * in files under git (a commit-tree snapshot with the same author and message as kermach copy, so mergeCopy recognises it, d366).
 * Untracked files do not go into the copy, unlike kermach copy new: that one also takes the project's automations folder (.kermach\automations:
 * the description, the runs, running.json), and "Merge" would carry it into the project history (probe t1920, the first run).
 * @param {string} project @param {string} id @param {string} stamp
 * @returns {Promise<{ path: string, branch: string, name: string } | { error: string }>}
 */
async function make(project, id, stamp) {
  const name = nameOf(id, stamp);
  const t = worktree.target(project, new Date(), name);
  const branch = `kermach/${t.name}`;
  const w = await worktree.workTree(project, { untracked: false });
  if ('error' in w) return w;
  let base = 'HEAD';
  if (w.tree !== w.headTree) {
    const who = { GIT_AUTHOR_NAME: 'Kermach', GIT_AUTHOR_EMAIL: 'copy@kermach.local', GIT_COMMITTER_NAME: 'Kermach', GIT_COMMITTER_EMAIL: 'copy@kermach.local' };
    const c = await git(['-c', 'commit.gpgsign=false', 'commit-tree', w.tree, '-p', 'HEAD', '-m', `Kermach: несохранённые правки проекта перед копией ${t.name}`], project, who);
    if (c.code !== 0) return { error: `git commit-tree: ${c.err.trim().split('\n').pop()}` };
    base = c.out.trim();
  }
  require('fs').mkdirSync(t.root, { recursive: true });
  const add = await git(['worktree', 'add', '-q', '-b', branch, t.dir, base], project);
  if (add.code !== 0) return { error: add.err.trim().split('\n').pop() || 'git worktree add не удался' };
  // An empty list: no settings file was brought, so a new one in the copy is the agent's (worktree.settingsIn).
  worktree.writeCarried(t.dir);
  return { path: t.dir, branch, name: t.name };
}

/**
 * Runs git in the project folder. Throws if the project is not trusted, in the words for the person. @param {string[]} args @param {string} cwd @param {Record<string, string>} [env]
 * @returns {Promise<{ code: number, out: string, err: string }>}
 */
async function git(args, cwd, env) {
  await gitNear(cwd);
  /** @type {ReturnType<typeof gitExe>} */
  let g;
  try { g = gitExe(cwd); } catch (e) { throw worktree.inWords(e); }
  return new Promise((resolve) => {
    execFile(g.file, [...g.pre, ...args], { cwd, windowsHide: true, timeout: 60000, encoding: 'utf8', env: env && { ...process.env, ...env } }, (e, out, err) => resolve({
      code: e ? (typeof (/** @type {any} */ (e)).code === 'number' ? /** @type {any} */ (e).code : 1) : 0, out: String(out || ''), err: String(err || (e && e.message) || ''),
    }));
  });
}

/**
 * Deletes a copy together with its branch, even an unmerged one (worktree.remove keeps the branch of an unmerged copy).
 * @param {string} project @param {{ path: string, branch: string, missing?: boolean }} c
 * @returns {Promise<{ ok: true } | { error: string }>}
 */
async function drop(project, c) {
  if (!c.missing) {
    const r = await worktree.remove(c.path, { force: true });
    if ('error' in r) return { error: r.error };
  } else await git(['worktree', 'prune'], project);
  if (c.branch.startsWith('kermach/auto-')) {
    const code = (await git(['branch', '-D', c.branch], project)).code;
    if (code !== 0 && (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${c.branch}`], project)).code === 0) return { error: `ветка ${c.branch} не удалена` };
  }
  return { ok: true };
}

/**
 * The end of a run in a copy: the agent's edits are committed on the copy branch (mergeCopy does not merge unsaved changes), the file list is taken from the base
 * shared with the project. If the agent changed nothing, the copy is deleted at once and does not count as unmerged.
 * @param {string} project @param {{ path: string, branch: string, name: string }} c @param {string} message
 * @returns {Promise<{ files: { path: string, add: number, del: number, binary: boolean }[], removed: boolean, error?: string }>}
 */
async function settle(project, c, message) {
  const s = await worktree.saveCopy(c.path, message);
  if ('error' in s) return { files: [], removed: false, error: s.error };
  const d = await agentDiff(project, c, true);
  if ('error' in d) return { files: [], removed: false, error: d.error };
  if (d.files.length) return { files: d.files, removed: false };
  const r = await drop(project, c);
  return { files: [], removed: !('error' in r), ...('error' in r ? { error: r.error } : {}) };
}

/**
 * The base of the agent's edit: the first commit of the branch if it is a snapshot of the person's unsaved edits (make), otherwise the base shared with the project.
 * This way the person's edits taken into the copy as a snapshot do not count as the agent's edit (otherwise a run that changed nothing, in a project with unsaved files,
 * would leave a copy with "N files" and lead to a pause).
 * @param {string} project @param {string} branch @returns {Promise<{ base: string } | { error: string }>}
 */
async function agentBase(project, branch) {
  const mb = await git(['merge-base', 'HEAD', branch], project);
  if (mb.code !== 0) return { error: `нет общей основы проекта и ${branch}` };
  const fork = mb.out.trim();
  const first = await git(['rev-list', '--first-parent', '--reverse', `${fork}..${branch}`], project);
  const S = first.code === 0 ? (first.out.split('\n')[0] || '').trim() : '';
  if (!S) return { base: fork };
  const found = await worktree.snapshotsOf(project, ['-1', S]);
  return { base: !('error' in found) && found.get(S) === fork ? S : fork };
}

/**
 * The agent's edit: from the base (agentBase) to the end of the copy branch. With stat, a file list with line counts; otherwise the diff text.
 * @param {string} project @param {{ branch: string }} c @param {boolean} stat
 * @returns {Promise<{ files: { path: string, add: number, del: number, binary: boolean }[], patch: string } | { error: string }>}
 */
async function agentDiff(project, c, stat) {
  const b = await agentBase(project, c.branch);
  if ('error' in b) return b;
  const range = [b.base, `refs/heads/${c.branch}`];
  if (!stat) {
    const d = await git(['-c', 'core.quotePath=false', 'diff', '-M', '--ignore-cr-at-eol', ...range], project);
    return d.code === 0 ? { files: [], patch: d.out } : { error: `git diff: ${d.err.trim()}` };
  }
  const d = await git(['-c', 'core.quotePath=false', 'diff', '-M', '--numstat', '-z', ...range], project);
  if (d.code !== 0) return { error: `git diff: ${d.err.trim()}` };
  /** @type {{ path: string, add: number, del: number, binary: boolean }[]} */
  const files = [];
  const recs = d.out.split('\0');
  for (let i = 0; i < recs.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(recs[i]);
    if (!m) continue;
    let to = m[3];
    if (to === '') { const from = recs[++i] || ''; to = `${from} → ${recs[++i] || ''}`; }
    files.push({ path: to, add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }
  return { files, patch: '' };
}

/**
 * The unmerged copies of an automation with the number of files in the agent's edit, for the automation screen: the pause can be lifted even
 * when the run has no result with buttons (the run was cut off, the result was pushed out of the history).
 * @param {string} project @param {string} id
 */
async function pendingList(project, id) {
  const left = await pending(project, id);
  if (!left) return { error: 'git не ответил: git worktree list' };
  const out = [];
  for (const c of left) {
    const d = await agentDiff(project, c, true);
    out.push({ name: c.name, stamp: c.name.slice(prefix(id).length), files: 'error' in d ? -1 : d.files.length, dirty: c.dirty });
  }
  return { list: out.sort((a, b) => (a.stamp < b.stamp ? 1 : -1)) };
}

/**
 * A run's copy by name: only from the git list; a path from the window is not accepted.
 * @param {string} project @param {string} id @param {string} stamp
 */
async function find(project, id, stamp) {
  const all = await worktree.copies(project);
  if (!all) return { error: 'git не ответил: git worktree list' };
  const c = all.find((x) => x.name === nameOf(id, stamp) && x.branch === `kermach/${x.name}`);
  return c ? { copy: c } : { gone: true };
}

/**
 * What changed in the copy: the diff text for the window, cut if long. @param {string} project @param {{ path: string, branch: string }} c
 * @returns {Promise<{ patch: string, cut: boolean } | { error: string }>}
 */
async function diff(project, c) {
  const s = await worktree.saveCopy(c.path, 'Kermach: несохранённое в копии автоматизации');
  if ('error' in s) return s;
  const r = await agentDiff(project, c, false);
  if ('error' in r) return r;
  const p = r.patch;
  return { patch: p.length > DIFF_MAX ? p.slice(0, DIFF_MAX) : p, cut: p.length > DIFF_MAX };
}

/**
 * "Merge": a merge commit into the current project branch (worktree.mergeCopy checks without touching anything, a conflict changes nothing); once merged, the copy is deleted.
 * @param {string} project @param {{ name: string, path: string, branch: string }} c
 */
async function merge(project, c) {
  // A copy whose run was cut off before the result may hold unsaved changes, and mergeCopy does not merge them.
  const s = await worktree.saveCopy(c.path, 'Kermach: несохранённое в копии автоматизации');
  if ('error' in s) return s;
  const r = await worktree.mergeCopy(project, c);
  if ('conflict' in r) return { error: `конфликт с правками проекта, ничего не изменено: ${r.conflict.map((x) => x.file).join(', ')}`, conflict: r.conflict };
  if ('error' in r) return { error: r.error, ...(r.humanDirty ? { files: r.humanDirty } : {}), ...(r.copyDirty ? { files: r.copyDirty } : {}) };
  const merged = 'nothing' in r ? 0 : r.merged;
  const d = await drop(project, c);
  return { ok: true, merged, ...('commit' in r ? { commit: r.commit } : {}), ...('error' in d ? { warn: `влито, но копия не удалена: ${d.error}` } : {}) };
}

/**
 * What the window and a run call: a refusal of git is an { error } here too.
 * @param {string} project @param {{ path: string, branch: string, name: string }} c @param {string} message
 */
const settled = async (project, c, message) => {
  const r = await worktree.told(settle)(project, c, message);
  return 'files' in r ? r : { files: [], removed: false, error: r.error };
};
const { told } = worktree;

module.exports = {
  MAX_PENDING, DIFF_MAX, prefix, nameOf, pending, agentBase, settle: settled,
  pendingList: told(pendingList), make: told(make), drop: told(drop), find: told(find), diff: told(diff), merge: told(merge),
};
