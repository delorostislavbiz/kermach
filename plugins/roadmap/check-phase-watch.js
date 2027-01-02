// @ts-check
'use strict';
/**
 * The window side of the check of the whole project (check-phase.js): it sees that all cards of a phase are done, waits until no agent
 * is at work, runs the command and tells the result. While it is not green, shut() keeps the phase from acceptance.
 * A phase with cards that were finished elsewhere, as after a pull, waits until the person presses "Check" (rule.starts).
 */
const board = require('./board.js');
const rule = require('./check-phase.js');
const { readable } = require('./first-sight.js');
const checkClose = require('./check-close.js');
const { mainOf } = require('./project-key.js');
const { isUntrusted } = require('../../dist/main/find-program');

/**
 * @param {{
 *   dataDir: string, project: string, retryMs: number, trustMs: number, tellMs: number,
 *   log: (m: string) => void, stopped: () => boolean, changed: () => void, read: () => Promise<any>, held: (c: any) => boolean,
 *   recs: () => Record<string, any>, terminals: () => Promise<any>, tell: (ids: string[], m: { text: string, human: string }) => void,
 * }} d
 */
function watch(d) {
  const { dataDir, project } = d;
  /** The check that goes now; met: an agent has been seen at work since its command started. @type {{ ctl: AbortController, st: 'look' | 'turn' | 'load' | 'run', met: boolean } | null} */
  let going = null;
  /** The phase the person wants checked once more. */
  let again = '';
  /** Who holds the check, as it was seen last. @type {string[]} */
  let busy = [];
  /** The daemon has not told which tabs are open: agents may be at work, so the check waits. */
  let blind = false;
  /** The folder is not trusted: the check waits for the answer of the person, and asks again and again. */
  let closed = false;
  /** After a failure of the program itself: not before this time. */
  let later = 0;
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  /** The board was read again while a check went on: it is to be looked at after it. */
  let more = false;
  const lang = () => board.boardLang(project);
  /** The window may be open on a copy of the project. */
  const verdict = () => rule.verdictOf(dataDir, project, mainOf(project));
  /** Asked for every phase of a board: the approvals are read once for it. @type {WeakMap<any, import('./check-allow.js').Verdict>} */
  const seen = new WeakMap();
  const verdictFor = (/** @type {any} */ b) => { let v = seen.get(b); if (!v) { v = verdict(); seen.set(b, v); } return v; };
  /** What the daemon has told of the tabs last. @type {import('./check-close.js').Told | null} */
  let told = null;
  /** The check of this phase may start by itself, as far as it is known; null: it is not. @param {any} b @param {any} f @param {string} line */
  const starts = (b, f, line) => rule.starts(dataDir, project, b, f, line, (id) => checkClose.tabHere(d.recs(), id, told));
  /** The same before the start: the tabs are asked for if the answer depends on them. @param {any} b @param {any} f @param {string} line */
  const startsNow = async (b, f, line) => {
    const may = rule.starts(dataDir, project, b, f, line, (id) => checkClose.tabHere(d.recs(), id, null));
    if (may !== null) return may;
    const asked = Date.now();
    const list = await d.terminals();
    if (list && Array.isArray(list.tabs)) told = { list, asked };
    return rule.starts(dataDir, project, b, f, line, (id) => checkClose.tabHere(d.recs(), id, { list, asked }));
  };
  const wake = (/** @type {number} */ ms) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; look(); }, ms);
    if (timer.unref) timer.unref();
  };
  const sign = () => self.sig().join('|');
  /**
   * Reads the board and looks at it. Not by the sync of the window: that one ends early while the daemon does not answer.
   * So the window is told here of what has changed; a check that has started tells it by itself. @param {string} [was] sign() before the change
   */
  const look = (was = sign()) => {
    if (d.stopped()) return;
    d.read().then((b) => { self.pass(b); if (!going && sign() !== was) d.changed(); }).catch((e) => { wake(d.retryMs); d.log(`общая проверка проекта: ${e.message}`); });
  };

  /** Who is at work; null if it is not known. @param {any} b @returns {Promise<string[] | null>} */
  const atWork = async (b) => {
    const tl = await d.terminals();
    const tabs = tl && Array.isArray(tl.tabs) ? tl.tabs : null;
    const ids = rule.busyOf(b, project, d.recs(), tabs || []);
    return tabs || ids.length ? ids : null;
  };

  const go = async () => {
    const g = { ctl: new AbortController(), st: /** @type {'look' | 'turn' | 'load' | 'run'} */ ('look'), met: false };
    const mine = again;
    going = g;
    try {
      const r = await rule.settle({
        dataDir, project, main: mainOf(project), read: d.read, held: d.held, again: mine, force: !!mine, starts: startsNow, signal: g.ctl.signal, met: () => g.met, log: d.log,
        busy: atWork,
        onRun: (line) => { g.st = 'run'; g.met = false; closed = false; d.log(`общая проверка проекта: запускаю ${line}`); d.changed(); },
        onWait: (what) => { g.st = what; d.log(`общая проверка проекта: ${checkClose.say(what, 'ru', { flag: '' }).trim()}`); d.changed(); },
      });
      if (d.stopped()) return;
      closed = false;
      const was = busy.join(), wasBlind = blind;
      busy = r.st === 'busy' ? r.ids : [];
      blind = r.st === 'blind';
      if (blind) { if (!wasBlind) d.log('общая проверка проекта ждёт: демон не сказал, какие вкладки открыты'); wake(d.retryMs); return; }
      if (r.st === 'busy') { if (busy.join() !== was) d.log(`общая проверка проекта ждёт, пока работают: ${busy.join(', ')}`); wake(d.retryMs); return; }
      if (r.st === 'stopped') { wake(d.tellMs); return; }
      if (again === mine) again = '';
      if (r.st === 'none') return;
      // One message for one piece of news, over a restart of the window too.
      const news = r.st === 'ask' ? `ask|${r.ids.join()}|${r.v.st}|${r.v.line}|${r.v.was || ''}` : `${r.st}|${r.ids.join()}|${'at' in r.view ? `${r.view.line}|${r.view.at}` : ''}`;
      if ((checkClose.read(dataDir, project, true).whole || {}).told === news) return;
      rule.change(dataDir, project, () => ({}), { told: news });
      const view = r.st === 'ask' ? /** @type {import('./check-phase.js').View} */ ({ st: 'ask', v: r.v }) : r.view;
      d.log(`общая проверка проекта, ${r.ids.join(', ')}: ${r.st === 'passed' ? 'прошла' : rule.whyOf(view, '')}`);
      d.tell(r.ids, rule.message(view, r.ids, lang()));
    } catch (e) {
      const ms = isUntrusted(e) ? d.trustMs : d.retryMs;
      later = Date.now() + ms;
      wake(ms);
      if (!closed || !isUntrusted(e)) d.log(`общая проверка проекта: ${/** @type {any} */ (e).message}`);
      closed = isUntrusted(e);
      if (closed) { busy = []; blind = false; }
    } finally {
      going = null;
      if (!d.stopped()) { d.changed(); if (more) { more = false; look(); } }
    }
  };

  const self = {
    /** The project has a command to check it: the board is watched for it. */
    any: () => verdict().st !== 'none',
    /** Looks at the board that was just read. @param {any} b @param {import('./check-close.js').Told | null} [now] what the daemon has just told of the tabs */
    pass(b, now = null) {
      if (now) told = now;
      // With a silent server the board is empty, and so is its passport: neither the check that goes nor the press of the person is given up for it.
      if (d.stopped() || !readable(b, board.DIR)) return;
      const v = verdict();
      if (v.st === 'none') { if (going) going.ctl.abort(); return; }
      for (const id of rule.mark(dataDir, project, b, d.held, v.line)) {
        rule.note(project, id, rule.skippedHead(lang()), d.log);
        d.log(`${id}: фаза принята без общей проверки проекта`);
      }
      const near = rule.busyOf(b, project, d.recs(), []);
      if (going) {
        if (near.length) going.met = true;
        // The consent was taken back, or the command is another one.
        if (v.st !== 'ok') going.ctl.abort();
        more = true;
        return;
      }
      const due = b.phases.some((/** @type {any} */ f) => {
        const w = rule.viewOf(dataDir, project, b, f, d.held, v);
        if (!w) return false;
        // The press holds over a restart of the window.
        if (w.st === 'due' && f.id === again && !starts(b, f, v.line)) rule.letRun(dataDir, project, b, [f], v.line);
        return w.st === 'ask' || f.id === again || (w.st === 'due' && starts(b, f, v.line) !== false);
      });
      if (!due) { busy = []; blind = closed = false; again = ''; return; }
      // The cards say it already: no need to ask for the tabs.
      if (near.length && v.st === 'ok') { busy = near; blind = false; return; }
      if (later <= Date.now()) void go();
    },
    /** The phase is over, but its check has not passed: it is not given to acceptance. The word of the person is above the check. @param {any} b @param {any} f */
    shut(b, f) {
      const w = rule.viewOf(dataDir, project, b, f, d.held, verdictFor(b));
      return !!w && w.st !== 'passed' && !rule.isSkipped(dataDir, project, b, f);
    },
    /** What the window shows of the phases that are over. @param {any} b @returns {Record<string, any>} */
    view(b) {
      const v = verdictFor(b);
      /** @type {Record<string, any>} */
      const out = {};
      if (v.st === 'none') return out;
      for (const f of b.phases) {
        const w = rule.viewOf(dataDir, project, b, f, d.held, v);
        if (!w) continue;
        const ask = w.st === 'ask' ? { st: 'ask', line: v.line, was: v.was || '', ...(rule.isBad(w) ? { bad: true } : {}) } : null;
        if (w.st === 'due' && f.id !== again && starts(b, f, v.line) === false) { out[f.id] = { st: 'press', line: v.line, ...(rule.isSkipped(dataDir, project, b, f) ? { skipped: true } : {}) }; continue; }
        const waits = w.st === 'due' || f.id === again;
        out[f.id] = ask || (waits && going && going.st !== 'look' ? { st: going.st, line: v.line } : waits && busy.length ? { st: 'busy', line: v.line, ids: busy } : waits && blind ? { st: 'blind', line: v.line } : waits && closed ? { st: 'trust', line: v.line } : w);
        // The person accepts the phase without it.
        if (w.st !== 'passed' && rule.isSkipped(dataDir, project, b, f)) out[f.id] = { ...out[f.id], skipped: true };
      }
      return out;
    },
    /** What of it changes without the board. */
    sig: () => [going && going.st, busy.join(), blind, closed, again],
    /** The person accepts the phase without the check. @param {any} b @param {string} id */
    without(b, id) {
      const f = b.phases.find((/** @type {any} */ x) => x.id === id);
      if (f && this.shut(b, f)) { rule.skip(dataDir, project, b, f); d.changed(); }
    },
    /** The line for the facts of acceptance; '' if there is nothing to check. @param {any} b @param {string} id */
    fact(b, id) {
      const f = b.phases.find((/** @type {any} */ x) => x.id === id);
      const w = f ? rule.viewOf(dataDir, project, b, f, d.held, verdictFor(b)) : null;
      return w ? rule.factOf(w, lang(), busy) : '';
    },
    /** The person wants the check once more; while another one goes, after it. @param {string} id */
    check(id) {
      const was = sign();
      again = id;
      later = 0;
      if (going) { more = true; d.changed(); } else look(was);
    },
    /** The person has approved the command of the passport: that is a press too, for the phases that are over now. @param {any} b */
    consented(b) {
      const v = verdict();
      const over = v.st === 'ok' ? b.phases.filter((/** @type {any} */ f) => (rule.viewOf(dataDir, project, b, f, d.held, v) || {}).st === 'due') : [];
      if (over.length) rule.letRun(dataDir, project, b, over, v.line);
      look();
    },
    stop() { if (timer) clearTimeout(timer); timer = null; if (going) going.ctl.abort(); },
  };
  return self;
}

module.exports = { watch };
