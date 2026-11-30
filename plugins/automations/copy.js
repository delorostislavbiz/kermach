// @ts-check
// Прогон в копии проекта (t1920, ФУНКЦИИ-автоматизации.md п. 20). Автоматизация с «Писать в папку проекта» пишет не в проект,
// а в новую копию kermach copy (main\worktree.js): своя папка «<Проект>-копии\auto-<номер>-<прогон>» и ветка kermach/auto-<номер>-<прогон>.
// Сама в проект правка не вливается никогда: «Посмотреть изменения», «Влить», «Выбросить» — в окне прогона.
// Копия на каждый прогон — от свежего состояния проекта. Невлитых копий MAX_PENDING — прогон не идёт (пауза), пока человек не решит.
// Счёт невлитых — по git (worktree list), а не своим списком: копию можно влить и командой kermach copy, история прогонов держит 50 последних.
const { execFile } = require('child_process');
const worktree = require('../../main/worktree');
const { gitExe } = require('../../main/find-program');

/** Невлитых копий, при которых автоматизация на паузе. */
const MAX_PENDING = 3;
/** Сколько знаков диффа отдаётся окну: больше — обрезка с пометкой. */
const DIFF_MAX = 400000;

/** Начало имени копии автоматизации. @param {string} id */
const prefix = (id) => `auto-${id}-`;
/** Имя копии прогона. @param {string} id @param {string} stamp */
const nameOf = (id, stamp) => `${prefix(id)}${stamp}`;

/**
 * Невлитые копии автоматизации: копии проекта с именем auto-<номер>-…; git не ответил — null.
 * @param {string} project @param {string} id
 */
async function pending(project, id) {
  const all = await worktree.copies(project);
  if (!all) return null;
  return all.filter((c) => c.name.startsWith(prefix(id)) && c.branch === `kermach/${c.name}`);
}

/**
 * Копия одного прогона — от свежего состояния проекта, но только файлов под git: последний коммит плюс несохранённые правки человека
 * в файлах под git (снимок commit-tree тем же автором и сообщением, что у kermach copy, — mergeCopy узнаёт его, d366).
 * Неотслеженные файлы в копию не идут, в отличие от kermach copy new: там лежит и папка автоматизаций проекта (.kermach\automations —
 * описание, прогоны, running.json), и «Влить» занесло бы её в историю проекта (проба t1920, первый прогон).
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
  return { path: t.dir, branch, name: t.name };
}

/**
 * git в папке проекта. @param {string[]} args @param {string} cwd @param {Record<string, string>} [env]
 * @returns {Promise<{ code: number, out: string, err: string }>}
 */
function git(args, cwd, env) {
  return new Promise((resolve) => {
    const g = gitExe();
    execFile(g.file, [...g.pre, ...args], { cwd, windowsHide: true, timeout: 60000, encoding: 'utf8', env: env && { ...process.env, ...env } }, (e, out, err) => resolve({
      code: e ? (typeof (/** @type {any} */ (e)).code === 'number' ? /** @type {any} */ (e).code : 1) : 0, out: String(out || ''), err: String(err || (e && e.message) || ''),
    }));
  });
}

/**
 * Удалить копию вместе с веткой, даже невлитой (worktree.remove ветку невлитой копии оставляет).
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
 * Конец прогона в копии: правки агента — коммитом в ветке копии (mergeCopy несохранённое не сливает), список файлов — от общей основы
 * с проектом. Агент ничего не поменял — копия удаляется сразу, в счёт невлитых не идёт.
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
 * Основа правки агента: первый коммит ветки, если это снимок несохранённых правок человека (make), иначе общая основа с проектом.
 * Так правки человека, взятые в копию снимком, не считаются правкой агента (иначе прогон без правок в проекте с несохранёнными файлами
 * оставлял бы копию «файлов N» и вёл к паузе).
 * @param {string} project @param {string} branch @returns {Promise<{ base: string } | { error: string }>}
 */
async function agentBase(project, branch) {
  const mb = await git(['merge-base', 'HEAD', branch], project);
  if (mb.code !== 0) return { error: `нет общей основы проекта и ${branch}` };
  const fork = mb.out.trim();
  const first = await git(['rev-list', '--first-parent', '--reverse', `${fork}..${branch}`], project);
  const S = first.code === 0 ? (first.out.split('\n')[0] || '').trim() : '';
  if (!S) return { base: fork };
  const info = await git(['log', '-1', '--format=%P%n%ae%n%s', S], project);
  const [par = '', mail = '', subj = ''] = info.out.split('\n');
  const snap = info.code === 0 && par.trim() === fork && mail.trim() === 'copy@kermach.local' && subj.startsWith('Kermach: несохранённые правки проекта перед копией');
  return { base: snap ? S : fork };
}

/**
 * Правка агента: от основы (agentBase) до конца ветки копии. stat — список файлов с числом строк, иначе текст диффа.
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
 * Невлитые копии автоматизации с числом файлов правки агента — для экрана автоматизации: снять паузу можно и тогда,
 * когда у прогона нет итога с кнопками (прогон оборвался, итог вытеснен из истории).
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
 * Копия прогона по имени — только из списка git, путь из окна не принимается.
 * @param {string} project @param {string} id @param {string} stamp
 */
async function find(project, id, stamp) {
  const all = await worktree.copies(project);
  if (!all) return { error: 'git не ответил: git worktree list' };
  const c = all.find((x) => x.name === nameOf(id, stamp) && x.branch === `kermach/${x.name}`);
  return c ? { copy: c } : { gone: true };
}

/**
 * Что изменено в копии — текст диффа для окна, с обрезкой. @param {string} project @param {{ path: string, branch: string }} c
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
 * «Влить»: слияние коммитом в текущую ветку проекта (worktree.mergeCopy — проверка без касания, конфликт ничего не меняет); влито — копия удаляется.
 * @param {string} project @param {{ name: string, path: string, branch: string }} c
 */
async function merge(project, c) {
  // Копия, у которой прогон оборвался до итога, может держать несохранённое — mergeCopy его не сливает.
  const s = await worktree.saveCopy(c.path, 'Kermach: несохранённое в копии автоматизации');
  if ('error' in s) return s;
  const r = await worktree.mergeCopy(project, c);
  if ('conflict' in r) return { error: `конфликт с правками проекта, ничего не изменено: ${r.conflict.map((x) => x.file).join(', ')}`, conflict: r.conflict };
  if ('error' in r) return { error: r.error, ...(r.humanDirty ? { files: r.humanDirty } : {}), ...(r.copyDirty ? { files: r.copyDirty } : {}) };
  const merged = 'nothing' in r ? 0 : r.merged;
  const d = await drop(project, c);
  return { ok: true, merged, ...('commit' in r ? { commit: r.commit } : {}), ...('error' in d ? { warn: `влито, но копия не удалена: ${d.error}` } : {}) };
}

module.exports = { MAX_PENDING, DIFF_MAX, prefix, nameOf, pending, pendingList, make, settle, drop, find, diff, merge, agentBase };
