// @ts-check
'use strict';
/**
 * What the window shows of the check command of a card: in the open card how it went last, and in a row of a list one short
 * mark. It reads what check-close.js keeps and changes nothing there.
 */
const fs = require('fs');
const rule = require('./check-close.js');
const checkJob = require('./check-job.js');
const checkRun = require('./check-run.js');

/** A card without a command is marked where the board asks who checks it, or checks others by commands: an old board has neither. @param {any} c @param {boolean} uses */
const unchecked = (c, uses) => !c.check_run && (!!c.check_by || uses);

/**
 * The folder the check of a card was made in, or waits for the consent for: a copy of the project, while it is there. Its files are
 * the ones the command names, and the reason of a red answer lies among them.
 * @param {string} dataDir @param {string} project @param {any} c @param {string} line its command
 */
function rootOf(dataDir, project, c, line) {
  const r = rule.read(dataDir, project, true).cards[c.id] || {};
  const shown = rule.shownOf(dataDir, project, c.id);
  const root = (r.consent && r.root) || (shown && shown.line === line && shown.root) || '';
  return root && fs.existsSync(root) ? root : project;
}

/**
 * The part of the open card that is added to the verdict on its command (check-allow.js).
 * going: the check the window runs now; uses: some card of the board has a command.
 * @param {string} dataDir @param {string} project @param {any} c @param {{ st: string, line: string, later?: boolean }} v @param {string} going @param {() => boolean} uses
 */
function card(dataDir, project, c, v, going, uses) {
  const r = rule.read(dataDir, project, true).cards[c.id];
  const shown = rule.shownOf(dataDir, project, c.id);
  /** @type {Record<string, unknown>} */
  const out = {};
  if (going) out.going = going;
  // An answer to another command says nothing of this one.
  else if (shown && v.line && shown.line === v.line) out.result = { st: shown.st, why: shown.why, code: shown.code, out: shown.out, at: shown.at, min: checkRun.LIMIT_MS / 60000 };
  if (!going && (v.st === 'ok' || v.later) && rule.repeatable(shown, c, v.line)) out.again = true;
  const ok = c.status === 'готово' ? rule.okOf(r, c) : undefined;
  if (ok && ok.by === 'person') out.person = ok.at;
  if (v.st === 'none' && !c.check_run && unchecked(c, uses())) Object.assign(out, { noCheck: true, by: c.check_by, byWhy: c.check_by_why });
  return out;
}

/**
 * The mark of one card (press and ask, from marks(): a card finished elsewhere waits for the person to start its command or to approve it): ask (waits for the consent), failed, timeout, start (did not start), passed, person (closed without
 * the check), none (no command); '' means nothing to say.
 * @param {any} c @param {any} r its record @param {any} shown its last answer @param {boolean} uses @param {any} [job] its last job on credits
 */
function markOf(c, r, shown, uses, job) {
  const waits = c.status === 'ждёт ответа';
  const line = checkJob.lineOf(c, job);
  if (waits && r && r.consent) return 'ask';
  if (!line) return unchecked(c, uses && c.status !== 'готово') ? 'none' : '';
  if (c.status === 'готово') {
    // Nobody has seen the card at work here, and it has no check_run: its "done" is not judged.
    if (!c.check_run && (!r || r.open === undefined)) return checkJob.passedBy(c, shown, job) ? 'passed' : '';
    const ok = rule.okOf(r, c);
    return !ok ? '' : ok.by === 'person' ? 'person' : ok.by === 'program' ? 'passed' : '';
  }
  if (!shown || shown.line !== line || shown.st === 'passed') return '';
  // A question of the agent is not about the check.
  return waits && !shown.asks ? '' : shown.st;
}

/** Puts the mark on every card of a board that was just read. @param {string} dataDir @param {string} project @param {any[]} cards @param {(id: string) => string} going @param {Record<string, any>} jobs the last job on credits of each card @param {(c: any) => string} [waits] what a card finished elsewhere waits for */
function marks(dataDir, project, cards, going, jobs, waits) {
  const s = rule.read(dataDir, project);
  const uses = cards.some((c) => !!c.check_run);
  for (const c of cards) {
    const m = going(c.id) ? '' : (waits && waits(c)) || markOf(c, s.cards[c.id], (s.shown || {})[c.id], uses, jobs[c.id]);
    if (m) c.chk = m; else delete c.chk;
  }
}

module.exports = { card, rootOf, marks, markOf };
