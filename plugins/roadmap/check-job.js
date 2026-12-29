// @ts-check
'use strict';
/**
 * A card whose work is done by a job on credits, and its check. Without the key check_run the job takes the command from the
 * words "How to check" of the card, so the card itself does not name it. The work lies in the copy of the job.
 */
const board = require('./board.js');
const checkAllow = require('./check-allow.js');
const projectKey = require('./project-key.js');
const rule = require('./check-close.js');

/** The command that checks the work on a card: its own, else the one of its job; '' if there is none. @param {any} c @param {any} [job] the last job of the card */
const lineOf = (c, job) => c.check_run || (job && job.head.check) || '';

/** The command the last answer of a job is about, for a card that does not name one. @param {any} shown @param {any} c */
const shownLine = (shown, c) => c.check_run || (shown && shown.job && shown.line) || '';

/**
 * The card as the work in this folder is judged. The command from the words counts only for the copy of the job: done
 * anywhere else, the card is one without a command.
 * @param {string} dataDir @param {string} project @param {any} c @param {string} root
 */
function cardIn(dataDir, project, c, root) {
  const shown = c.check_run || !root ? undefined : rule.shownOf(dataDir, project, c.id);
  return shown && projectKey.same(shown.root, root) ? { ...c, ...checkAllow.ofJob(c, shownLine(shown, c)) } : c;
}

/** The "done" of the card is the one its job has brought, and the command has passed there. Such a "done" without check_run is judged by nobody else. @param {any} c @param {any} shown @param {any} job */
const passedBy = (c, shown, job) => !!job && job.head.status === 'прошло' && !!c.run && !!c.run.credits && !!shown && shown.st === 'passed' && shown.line === lineOf(c, job);

/**
 * The check of a job was repeated by the person and has passed: the job is written as passed, so that it can be accepted. The
 * answer is false if there is nothing to carry over to the card.
 * @param {{ jobs: () => Record<string, any>, runs: () => Record<string, any>, seen: (j: any) => boolean, ran: (id: string) => string, patchHead: (file: string, ch: Record<string, string>) => void }} d
 *   seen: the result of this job is in the card already; ran: the job is kept as passed on this computer (../credits/origin.js), the answer is why it is not
 */
const passer = (d) => (/** @type {string} */ id, /** @type {string} */ job, /** @type {string} */ line) => {
  const j = d.jobs()[id], r = d.runs()[id];
  if (!j || j.id !== job || j.head.decision || (r && r.credits === job && !r.redo)) return false;
  // It was written before, and the window was closed before the card got it.
  if (j.head.status === 'прошло') return !d.seen(j);
  if (j.head.status !== 'не прошло') return false;
  // Before the file: the card takes over only a job that is kept as passed here.
  const lost = d.ran(j.id);
  if (lost) throw new Error(lost);
  d.patchHead(j.file, { status: 'прошло', result: `прошло: проверка прошла (${line})`.replace(/\s+/g, ' ').slice(0, 600), need: '', closed: board.stamp() });
  return true;
};

module.exports = { lineOf, shownLine, cardIn, passedBy, passer };
