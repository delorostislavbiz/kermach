// @ts-check
// "A task for several agents" (t1476): one task goes to the chosen agents, each with its own project copy, then the solutions are compared side by side.
// The window creates the copies through the existing channels projects.copy, update and removeCopy: there is one project list per app,
// and our own projects.load here would write the file over it. Here are the agent tabs, the state, the changes and "take the solution".
// The launch record is in the plugin's data folder: the comparison opens even after the window is closed.
// The window polls multiStatus; git runs here only at the window's request (multiFiles, multiDiff): polling the state spawns no processes.
const fs = require('fs');
const path = require('path');
const worktree = require('../../dist/main/worktree');
const i18n = require('../../dist/main/i18n');
const tune = require('../roadmap/agents');
const { parseDiff, SHOW_LINES } = require('./status');

/** How many launches to remember: older copies do not disappear because of this, they stay in the project list. */
const KEEP_RUNS = 10;
/** Text longer than this does not go as a launch argument, as in terminals.openAgentTask (t1611). */
const ARG_MAX = 16000;

/** A folder for comparison: letter case does not matter on Windows. @param {string} p */
const samePath = (p) => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };

/** @param {any} ctx */
const fileOf = (ctx) => path.join(ctx.dataDir, `multi-${ctx.project.id}.json`);

/** The project's launches, newest first. If the file is missing or corrupted, the result is empty. @param {any} ctx @returns {any[]} */
function load(ctx) {
  try {
    const d = JSON.parse(fs.readFileSync(fileOf(ctx), 'utf8'));
    return Array.isArray(d.runs) ? d.runs : [];
  } catch { return []; }
}

/** @param {any} ctx @param {any[]} runs */
function save(ctx, runs) {
  const file = fileOf(ctx);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ runs: runs.slice(0, KEEP_RUNS) }, null, 1));
  fs.renameSync(tmp, file);
}

/** The record and the item by the numbers from the window. @param {any[]} runs @param {any} id @param {any} [i] */
function itemOf(runs, id, i) {
  const run = runs.find((r) => r.id === id);
  if (!run) return { error: i18n.t('git.multiNoRun', 'The record of this run was not found') };
  if (i === undefined) return { run };
  const item = Number.isInteger(i) ? run.items[i] : null;
  if (!item) return { error: i18n.t('git.multiNoRun', 'The record of this run was not found') };
  return { run, item };
}

/**
 * The task text for one agent: the task, who does the other copies, and the working rule (d483).
 * @param {string} task @param {string} me @param {string[]} others
 */
function taskFor(task, me, others) {
  const list = others.length > 1 ? `${others.slice(0, -1).join(', ')}${i18n.t('git.multiTaskAnd', ' and ')}${others[others.length - 1]}` : others[0];
  return [
    `${i18n.t('git.multiTaskMe', 'You are doing this copy of the project ({me}).', { me })} ${i18n.t('git.multiTaskOthers', 'Other copies with this same task: {n}. They are being done by {list}.', { n: others.length, list })}`,
    i18n.t('git.multiTaskWhy', 'You work separately and do not disturb each other. Then a human will compare the solutions and take one. Work only in this folder.'),
    '',
    i18n.t('git.multiTaskTitle', 'Task:'),
    task,
    '',
    i18n.t('git.multiTaskRule', 'Do the work yourself, do not start subagents. A turn ends with a question to the human, not with the words “waiting” or “I will continue”.'),
  ].join('\n');
}

/**
 * A long task with a model: a file in the copy, and the agent gets a reference to it. The folder is outside git (its own .gitignore), as in terminals.openAgentTask.
 * @param {string} dir @param {string} text
 */
function writeTask(dir, text) {
  const d = path.join(dir, '.kermach', 'prompts');
  fs.mkdirSync(d, { recursive: true });
  try { fs.writeFileSync(path.join(d, '.gitignore'), '# Kermach: длинные задания агентам — не для git.\n*\n', { flag: 'wx' }); } catch { /* already exists */ }
  const name = `multi-${Date.now().toString(36)}.md`;
  fs.writeFileSync(path.join(d, name), `﻿${text}`); // UTF-8 with BOM: otherwise Codex on Windows reads Cyrillic as cp1251 (t1749, t1755)
  return i18n.t('git.multiFileFirst', 'The whole task is in the file {rel} in the project folder. Read this file completely and carry it out.', { rel: `.kermach/prompts/${name}` });
}

/**
 * An agent tab in the copy with the task. Without a model it uses the shared openAgentTask path, which also handles agents that take the task only as typed input.
 * With a model it uses a launch key: openAgentTask has none, hence openFromPlugin and its own file reference if the text cannot be passed as an argument.
 * @param {any} p the copy's project @param {string} id @param {string} model @param {string} text
 */
async function launch(p, id, model, text) {
  const terminals = require('../../dist/main/terminals');
  if (!model) return terminals.openAgentTask(p, id, text);
  const kind = tune.kindOf(id);
  const base = { kind, args: tune.launchArgs(id, model, '').args, ...(kind === 'claude' ? { followBypass: true } : {}) };
  /** @param {string} prompt */
  const open = (prompt) => terminals.openFromPlugin(p, { ...base, prompt }, { core: true });
  const r = text.length > ARG_MAX ? null : await open(text);
  if (r && r.code !== 'cmd-unsafe') return r;
  return open(writeTask(p.path, text));
}

/** @param {any} ctx @param {any} o */
async function start(ctx, o) {
  const dir = ctx.project.path;
  const task = String((o && o.task) || '').trim();
  if (!task) return { error: i18n.t('git.multiNoTask', 'There is no task text') };
  const asked = o && Array.isArray(o.items) ? o.items : [];
  if (asked.length < 2) return { error: i18n.t('git.multiNeedTwo', 'Select at least two agents.') };
  const known = await ctx.agents();
  const mine = await worktree.copies(dir);
  if (!mine) return { error: 'git worktree list не ответил' };
  const bridge = require('../../dist/main/plugin-bridge');
  const src = bridge.projectNow(ctx.project);
  const items = [];
  for (const it of asked) {
    const entry = known.find((/** @type {any} */ a) => a.id === it.agent);
    if (!entry) return { error: i18n.t('git.multiBadAgent', 'Agent {id} is missing or turned off', { id: String(it.agent) }) };
    const p = bridge.projectNow({ id: String(it.copyId) });
    const copy = p.path ? mine.find((c) => samePath(c.path) === samePath(p.path)) : null;
    if (!copy) return { error: i18n.t('git.multiNotCopy', 'Folder {id} is not a copy of this project', { id: String(it.copyId) }) };
    // An agent that takes the task only as typed input cannot receive a model key: the window does not show the field.
    const model = entry.prompt === false ? '' : String(it.model || '').trim();
    items.push({ p, agent: entry.id, model, label: String(it.label || entry.title).slice(0, 120), copyId: p.id, name: copy.name, path: copy.path, branch: copy.branch, sid: '', error: '' });
  }
  for (const it of items) {
    const others = items.filter((x) => x !== it).map((x) => x.label);
    // The "no permission questions" setting is copied from the source project: the copy is a new list entry, and without it the agent would stop at the first question.
    const r = await launch({ ...it.p, bypass: src.bypass === true }, it.agent, it.model, taskFor(task, it.label, others)).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
    if (!r || 'error' in r) {
      it.error = String((r && r.error) || 'нет ответа');
      ctx.log(`задача нескольким агентам: ${it.agent} в ${it.path} не запустился: ${it.error}`);
    } else {
      it.sid = r.session.sid;
      ctx.log(`задача нескольким агентам: ${it.agent}${it.model ? ` (${it.model})` : ''} в ${it.path}, ветка ${it.branch}, вкладка ${it.sid}`);
    }
  }
  const run = {
    id: `m${Date.now().toString(36)}`, time: Date.now(), task,
    items: items.map(({ p, ...rest }) => rest),
  };
  save(ctx, [run, ...load(ctx)]);
  return { run };
}

/**
 * What is going on with the agent. A copy's tab gets a new number after the app restarts (revive),
 * so if there is no tab with that number we look at the first non-terminal tab of the copy: each agent has its own copy.
 * @param {any} item @param {any} tabs the terminals.projectTabs answer
 */
function stateOf(item, tabs) {
  if (item.taken) return 'taken';
  if (!fs.existsSync(item.path)) return 'removed';
  if (item.error) return 'error';
  if (!tabs || tabs.error) return 'unknown';
  const list = Array.isArray(tabs.tabs) ? tabs.tabs : [];
  const t = list.find((/** @type {any} */ x) => x.sid === item.sid) || list.find((/** @type {any} */ x) => x.kind !== 'shell');
  if (!t) return 'exited';
  return ['working', 'waiting', 'done', 'error', 'exited'].includes(t.state) ? t.state : 'started';
}

/** @param {any} ctx @param {any} id */
async function status(ctx, id) {
  const got = itemOf(load(ctx), id);
  if (got.error) return got;
  const terminals = require('../../dist/main/terminals');
  const items = [];
  for (const it of /** @type {any} */ (got.run).items) {
    const tabs = await terminals.projectTabs(it.copyId).catch(() => null);
    items.push({ state: stateOf(it, tabs) });
  }
  return { items };
}

/** Files and "+N -M" of one copy. A taken solution comes from the record: after the merge the branch base moved and there are no differences any more. @param {any} ctx @param {any} id @param {any} i */
async function files(ctx, id, i) {
  const got = itemOf(load(ctx), id, i);
  if (got.error) return got;
  const it = /** @type {any} */ (got.item);
  if (it.taken) return { files: it.taken.files, add: it.taken.add, del: it.taken.del };
  if (!fs.existsSync(it.path)) return { files: [], add: 0, del: 0, removed: true };
  return worktree.diffCopy(ctx.project.path, it, { stat: true });
}

/** The changes of one file of one copy; the file only from its list, since a path from the window does not go to git. @param {any} ctx @param {any} id @param {any} i @param {any} file */
async function diff(ctx, id, i, file) {
  const got = itemOf(load(ctx), id, i);
  if (got.error) return got;
  const it = /** @type {any} */ (got.item);
  if (it.taken) return { taken: true };
  if (!fs.existsSync(it.path)) return { none: true };
  const st = await worktree.diffCopy(ctx.project.path, it, { stat: true });
  if ('error' in st) return st;
  const f = /** @type {any[]} */ (st.files).find((x) => x.path === file);
  if (!f) return { none: true };
  const r = await worktree.diffCopy(ctx.project.path, it, { paths: String(f.path).split(' → ') });
  if ('error' in r) return r;
  return { ...parseDiff(/** @type {string} */ (r.patch), { maxLines: SHOW_LINES }), binary: f.binary, add: f.add, del: f.del };
}

/**
 * "Take the solution": unsaved work in the copy is committed on its branch, then merged into the project (t1173).
 * mergeCopy itself refuses with unsaved work: that is how it protects the kermach copy merge command. Its condition stays, and the commit is made here.
 * @param {any} ctx @param {any} id @param {any} i
 */
async function take(ctx, id, i) {
  const runs = load(ctx);
  const got = itemOf(runs, id, i);
  if (got.error) return got;
  const it = /** @type {any} */ (got.item);
  if (it.taken) return { error: i18n.t('git.multiAlready', 'This solution has already been taken') };
  const tabs = await require('../../dist/main/terminals').projectTabs(it.copyId).catch(() => null);
  if (stateOf(it, tabs) === 'working') return { error: i18n.t('git.multiStillWorking', 'The agent is still working. Wait until it finishes or stop it.') };
  const st = await worktree.diffCopy(ctx.project.path, it, { stat: true });
  if ('error' in st) return st;
  const saved = await worktree.saveCopy(it.path, `Kermach: решение ${it.label}`);
  if ('error' in saved) return saved;
  const r = await worktree.mergeCopy(ctx.project.path, it);
  ctx.log(`задача нескольким агентам: взять ${it.branch}: ${JSON.stringify(r).slice(0, 300)}`);
  if (/** @type {any} */ (r).merged) {
    it.taken = { time: Date.now(), commit: /** @type {any} */ (r).commit, files: st.files, add: st.add, del: st.del };
    save(ctx, runs);
  }
  return r;
}

/**
 * The window commands; a line in main.js passes here everything that starts with multi.
 * @param {any} ctx @param {string} cmd @param {any[]} args
 */
async function handle(ctx, cmd, args) {
  const dir = ctx.project.path;
  if (cmd === 'multiInfo') {
    const list = await ctx.agents();
    return {
      git: worktree.isGit(dir),
      agents: list.map((/** @type {any} */ a) => ({
        id: a.id, title: a.title, prompt: a.prompt,
        models: Object.hasOwn(tune.MODELS, a.id) ? /** @type {any} */ (tune.MODELS)[a.id] : [],
        canModel: a.prompt !== false && Object.hasOwn(tune.TUNE, a.id),
      })),
    };
  }
  if (cmd === 'multiRuns') return { runs: load(ctx) };
  if (cmd === 'multiStart') return start(ctx, args[0]);
  if (cmd === 'multiStatus') return status(ctx, args[0]);
  if (cmd === 'multiFiles') return files(ctx, args[0], args[1]);
  if (cmd === 'multiDiff') return diff(ctx, args[0], args[1], args[2]);
  if (cmd === 'multiTake') return take(ctx, args[0], args[1]);
  if (cmd === 'multiForget') { save(ctx, load(ctx).filter((r) => r.id !== args[0])); return { ok: true }; }
  return { error: `нет команды ${cmd}` };
}

module.exports = { handle, taskFor, writeTask };
