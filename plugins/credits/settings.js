// @ts-check
'use strict';
/**
 * The settings of Credits, one file per project in the data folder: <data>/credits/projects/<the beginning of the sha1 of the name>.json.
 * They are the choice of the person at this computer. The file .kermach/credits/settings.json of the project, where they were kept
 * before, is read only to say once what was on there.
 */
const fs = require('fs');
const path = require('path');
const projectKey = require('../roadmap/project-key.js');
const { held, isBusy, replace } = require('./origin.js');

/** The defaults of plan() in main.js are the same. */
const TOPUP_DAYS = 5;
const TOPUP_RESERVE = 5;
/** The batch price threshold (t1368): a more expensive batch is sent only with a confirmation number from main.js. */
const BATCH_THRESHOLD = 5;
/** What a copy of the project (a work tree) takes from the project. Not "topup": the copy has the same queue. */
const OF_MAIN = ['days', 'reserve', 'batchThreshold', 'batchAgents'];
const FORMER = path.join('.kermach', 'credits', 'settings.json');
const FORMER_MAX = 64 * 1024;

/**
 * topup is "Use up the remainder"; days is how many last days before a grant expires; reserve is the reserve in dollars;
 * notified is the grant (the expiry date) for which "reached the reserve" and "finished" were already announced;
 * batchAgents is the checkbox "Card agents may send batches" (t1369).
 * @typedef {{ topup: boolean, days: number, reserve: number, notified: Record<string, string[]>, batchThreshold: number, batchAgents: boolean }} Settings
 */

/** @param {string} dir @param {string} dataDir */
function fileOf(dir, dataDir) {
  if (!dir || !dataDir) throw new Error('credits settings: the project folder and the data folder are needed');
  return path.join(dataDir, 'credits', 'projects', `${projectKey.nameOf(dir)}.json`);
}

/** What is written for the project; {} if there is nothing, the file is damaged or it is of another project. change: a file that cannot be read now is an error, or it would be written over. @param {string} dir @param {string} dataDir @param {boolean} [change] @returns {Record<string, any>} */
function kept(dir, dataDir, change = false) {
  const file = fileOf(dir, dataDir);
  try {
    const s = JSON.parse(held(() => fs.readFileSync(file, 'utf8')));
    return s && s.project === projectKey.keyOf(dir) ? s : {};
  } catch (e) {
    if (change && isBusy(e)) throw e;
    return {};
  }
}

/**
 * The project this folder is a copy of, if git knows it as one; '' for none. A .git file with more than one such line is not made by git.
 * A network path there is not followed, the folder is no copy then: a server that is off holds the call for 21 seconds, and with it all the windows.
 * @param {string} dir
 */
function mainOf(dir) {
  const main = projectKey.mainOf(dir);
  if (!main) return '';
  try {
    const text = fs.readFileSync(path.join(dir, '.git'), 'utf8');
    if ((text.match(/gitdir:/g) || []).length !== 1) return '';
    // The path as linked() takes it: "//.git/worktrees/x" is a server too, though the project cut out of it is not.
    const [, to] = /^gitdir:\s*(.+?)\s*$/m.exec(text) || [];
    if (!to || path.resolve(dir, to).startsWith('\\\\')) return '';
  } catch { return ''; }
  return projectKey.linked(dir) ? main : '';
}

/** @param {string} dir @param {string} dataDir @returns {Settings} */
function read(dir, dataDir) {
  const s = { ...kept(dir, dataDir) };
  const main = mainOf(dir);
  if (main) {
    const from = kept(main, dataDir);
    for (const k of OF_MAIN) if (s[k] === undefined) s[k] = from[k];
  }
  const num = (/** @type {any} */ v, /** @type {number} */ d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return { topup: s.topup === true, days: num(s.days, TOPUP_DAYS), reserve: num(s.reserve, TOPUP_RESERVE), notified: s.notified && typeof s.notified === 'object' ? s.notified : {},
    batchThreshold: num(s.batchThreshold, BATCH_THRESHOLD), batchAgents: s.batchAgents === true };
}

/** Change some and keep the rest. @param {string} dir @param {string} dataDir @param {Partial<Settings> & { formerSeen?: boolean }} ch @returns {Settings} */
function save(dir, dataDir, ch) {
  const file = fileOf(dir, dataDir);
  replace(file, { ...kept(dir, dataDir, true), ...ch, project: projectKey.keyOf(dir) });
  return read(dir, dataDir);
}

/**
 * What was on in the project folder and is off now, until the person has seen the line about it (save with formerSeen).
 * A copy of the project says nothing: the line is in the window of the project.
 * @param {string} dir @param {string} dataDir @returns {('topup' | 'batchAgents')[]}
 */
function former(dir, dataDir) {
  if (kept(dir, dataDir).formerSeen === true || mainOf(dir)) return [];
  /** @type {any} */
  let was;
  try {
    const file = path.join(dir, FORMER);
    if (fs.statSync(file).size > FORMER_MAX) return [];
    was = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { return []; }
  const now = read(dir, dataDir);
  // What the program took for "on" there: any value for the first, only true for the second.
  const on = { topup: !!(was && was.topup), batchAgents: !!was && was.batchAgents === true };
  return /** @type {('topup' | 'batchAgents')[]} */ (['topup', 'batchAgents']).filter((k) => on[k] && !now[k]);
}

module.exports = { read, save, former };
