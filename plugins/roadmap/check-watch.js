// @ts-check
'use strict';
/**
 * The window side of the rule "done only after the check command has passed" (check-close.js): it sees a "done" that came past
 * kermach roadmap close (an edit of the file, a job on credits, an older program), runs the command and returns the card if it is red:
 * to the agent with the end of the output, or to the person. The status "done" stays in the file meanwhile, held() says what it is worth.
 * A "done" of a card that was finished elsewhere, as after a pull, waits until the person presses "Check" (rule.waitsPress).
 */
const fs = require('fs');
const path = require('path');
const board = require('./board.js');
const checkAllow = require('./check-allow.js');
const rule = require('./check-close.js');
const { readable } = require('./first-sight.js');
const checkJob = require('./check-job.js');
const { same } = require('./project-key.js');
const { isUntrusted } = require('../../dist/main/find-program');

/** How long an agent has to go on before its tab decides the status again is for main.js; here is how long a stop written by close may be ahead of the status. */
const STOP_MS = 5000;

/**
 * @param {{
 *   dataDir: string, project: string, retryMs: number, trustMs: number, tellMs: number, typedMs: number,
 *   log: (m: string) => void, stopped: () => boolean, sync: () => void, changed: () => void,
 *   runs: () => Record<string, any>, solos: () => Record<string, any>, patchRuns: (ch: Record<string, any>) => boolean,
 *   card: (id: string) => any, writeStatus: (id: string, status: string, more?: Record<string, string>) => { own: { st: string, at: number } },
 *   ask: (id: string, run: any, q: string) => void, terminals: () => Promise<any>, tabOf: (tabs: any[], rec: any) => any,
 *   busy: (t: any) => Promise<boolean>, hold: (key: string, sid: string, what: string) => void, free: (key: string) => void, typed: (sid: string) => Promise<string>,
 *   type: (sid: string, text: string) => Promise<string>, sent: (sid: string, text: string, line: string) => void, leftClosed: string, file: (id: string, text: string) => string,
 *   jobPassed: (id: string, job: string, line: string) => boolean, jobCarry: () => void, fresh: (c: any) => boolean, came: (id: string) => boolean,
 * }} d
 *   jobPassed: the check has passed on the work of this job on credits: the job is written as passed; false if there is nothing to carry over to the card;
 *   jobCarry: a card in work gets the result of its job;
 *   fresh: this "done" has come after the first look at the board;
 *   came: the card was seen to come "done" from elsewhere (away of first-sight.js).
 */
function watch(d) {
  const { dataDir, project } = d;
  /** The checks that go now, with the "done" each is about; st: what the window says of it; root: the folder it goes in. @type {Map<string, { ctl: AbortController, key: string, st: 'run' | 'turn' | 'load' | 'trust', root: string }>} */
  const going = new Map();
  /** The copy of the project a repeated check goes in, until it is judged: a board read before the repeat takes it out of the record (look). @type {Map<string, string>} */
  const repeats = new Map();
  /** After a failure of the program itself: not before this time. @type {Map<string, number>} */
  const later = new Map();
  /** The "done" whose check waits until the folder is trusted: said once in the journal, it is tried again and again. @type {Map<string, string>} */
  const refused = new Map();
  /** Cards that stood closed by the person at the last look: an agent still at work may write its own "done" over it. @type {Set<string>} */
  const his = new Set();
  const lang = () => board.boardLang(project);
  const { keyOf } = rule;
  /** What the daemon has told of the tabs last: for what the window shows. A check starts only by an answer that has just come (pass). @type {import('./check-close.js').Told | null} */
  let told = null;
  /** @type {NodeJS.Timeout | null} */
  let asking = null;
  /** When this window has first seen each "done". @type {Map<string, { key: string, at: number, asked: boolean }>} */
  const doneSeen = new Map();
  const seenDone = (/** @type {any} */ c) => {
    let s = doneSeen.get(c.id);
    if (!s || s.key !== keyOf(c)) doneSeen.set(c.id, s = { key: keyOf(c), at: Date.now(), asked: false });
    return s;
  };
  /**
   * The tab of its agent is alive. A list of tabs from before this "done" was seen does not say it: the tab may have gone since, so the daemon is asked anew.
   * @param {any} c @param {import('./check-close.js').Told | null} by @returns {boolean | null}
   */
  const tabHere = (c, by) => {
    const s = seenDone(c);
    const here = rule.tabHere(d.runs(), c.id, by);
    if (!here || !by || s.at < by.asked) return here;
    if (!s.asked) { s.asked = true; d.sync(); }
    return null;
  };
  /** The card was finished here; null: it is not known yet. @param {any} c @param {import('./check-close.js').Told | null} by @returns {boolean | null} */
  const worked = (c, by) => rule.isHere(dataDir, project, c) || tabHere(c, by);
  /** Asks for the tabs until the daemon tells them, and then the board is looked at again. */
  const askTabs = () => {
    if (asking || d.stopped()) return;
    asking = setTimeout(async () => {
      let list = null;
      try { list = await d.terminals(); } catch { /* asked again */ }
      asking = null;
      if (list && !('error' in list)) { if (!d.stopped()) d.sync(); } else askTabs();
    }, d.retryMs);
    if (asking.unref) asking.unref();
  };
  /** @type {NodeJS.Timeout | null} */
  let listing = null;
  /** While the approvals cannot be read: the board is looked at again as soon as they can. */
  const awaitList = () => {
    if (listing || d.stopped()) return;
    listing = setTimeout(() => {
      listing = null;
      if (d.stopped()) return;
      try { checkAllow.once(dataDir, project)(); } catch { awaitList(); return; }
      d.changed();
      d.sync();
    }, d.trustMs);
    if (listing.unref) listing.unref();
  };
  const rest = (/** @type {number} */ ms) => new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref(); });
  const nearOf = (/** @type {string} */ id) => rule.nearOf(d.runs(), id, d.card);
  /** It is the same "done", and it is still for the command to judge. @param {any} c */
  const still = (c) => { const x = d.stopped() ? null : d.card(c.id); return !!x && x.status === 'готово' && keyOf(x) === keyOf(c) && !rule.byPerson(dataDir, project, x); };

  /** The status in place of "done"; false if the card has left "done" meanwhile. Only the write is repeated, not the check. @param {any} c @param {string} status @param {string} head @param {(own: any) => any} rec */
  const put = async (c, status, head, rec) => {
    for (; still(c); await rest(d.retryMs)) {
      try {
        const w = d.writeStatus(c.id, status, head ? { check_result: head } : {});
        const cur = d.runs()[c.id];
        if (cur) d.patchRuns({ [c.id]: { ...cur, ...w.own, ...rec(cur) } });
        // It is returned: the next "done" is another one.
        rule.patch(dataDir, project, c.id, ({ red: _r, go: _g, ...x }) => x);
        return true;
      } catch (e) { d.log(`${c.id}: статус «${status}» после команды проверки не записан: ${/** @type {any} */ (e).message}`); }
    }
    return false;
  };
  const roundOf = (/** @type {any} */ run) => Number(run && run.grade && run.grade.round) || 0;
  const waits = (/** @type {any} */ run, /** @type {string} */ wby) => ({ grade: { st: 'stop', round: roundOf(run), at: Date.now() }, waited: true, wby, told: 'ждёт ответа' });

  /** The card waits for the person. wby: whether it counts as a failed attempt of the agent (CALM_STOP of main.js). mine: it was finished here. @param {any} c @param {any} r @param {string} q @param {string} wby @param {boolean} mine */
  const toPerson = async (c, r, q, wby, mine) => {
    if (!await put(c, 'ждёт ответа', r.head, (cur) => waits(cur, wby))) return;
    rule.patch(dataDir, project, c.id, (x) => ({ ...x, fails: 0, ...(mine ? { mine } : {}), ...(r.why === 'consent' ? { consent: true } : {}) }));
    if (r.why !== 'consent') rule.asked(dataDir, project, c.id);
    d.log(`${c.id}: команда проверки — карта ждёт ответа: ${q.slice(0, 300)}`);
    d.ask(c.id, d.runs()[c.id] || d.solos()[c.id], q);
  };

  /** A red check goes to the agent into its tab, and the card is in work again. @param {any} c @param {any} r @param {boolean} mine */
  const toAgent = async (c, r, mine) => {
    const l = lang();
    const hold = `check ${c.id}`;
    let file = '';
    try { file = r.out ? d.file(c.id, `${r.line}\n${r.head}\n\n${r.out}\n`) : ''; } catch (e) { d.log(`${c.id}: вывод проверки не записан: ${/** @type {any} */ (e).message}`); }
    const text = [rule.say('tab', l, { id: c.id }) + rule.redText(r, l), r.out && `${rule.say('output', l)} ${rule.tail(r.out, 600)}`, file && rule.say('whole', l, { file })]
      .filter(Boolean).join(' ').replace(/\s+/g, ' ');
    let since = 0;
    for (; still(c); await rest(d.tellMs)) {
      const tl = await d.terminals();
      if (!tl || 'error' in tl) continue;
      const rec = d.runs()[c.id] || d.solos()[c.id];
      const t = rec && !rec.gone && rec.sid ? d.tabOf(tl.tabs, rec) : null;
      if (!t || t.alive === false) { d.free(hold); await toPerson(c, r, rule.question(r, l, 'noAgent'), 'notab', mine); return; }
      if (await d.busy(t)) { d.hold(hold, t.sid, `${c.id}: итог проверки`); since = 0; continue; }
      d.free(hold);
      if (await d.typed(t.sid)) {
        since = since || Date.now();
        if (Date.now() - since <= d.typedMs) continue;
        await toPerson(c, r, rule.question(r, l, 'noTab'), 'notab', mine);
        return;
      }
      if (!still(c)) return;
      const fail = await d.type(t.sid, text);
      if (fail === d.leftClosed) return;
      if (fail) { await toPerson(c, r, rule.question(r, l, 'noTab'), 'notab', mine); return; }
      const ok = await put(c, 'в работе', r.head, (cur) => ({ sid: t.sid, grade: { st: 'back', round: roundOf(cur), at: Date.now() }, told: '' }));
      d.sent(t.sid, text, `${c.id}: команда проверки не прошла, раз ${r.n} — строка во вкладку ${t.sid}${ok ? ', статус готово → в работе' : ''}`);
      return;
    }
    d.free(hold);
  };

  /** The folder of the work on this card, if it is not the project. @param {any} c @returns {string} */
  const placeOf = (c) => { const rec = d.runs()[c.id] || d.solos()[c.id]; return String(repeats.get(c.id) || (rule.read(dataDir, project).cards[c.id] || {}).root || (rec && rec.copy) || ''); };
  /** The "done" this window has written itself after a press of the person, by card: its time. @type {Map<string, string>} */
  const wrote = new Map();
  /** The card as its work is judged. @param {any} c */
  const judgedOf = (c) => checkJob.cardIn(dataDir, project, c, placeOf(c));
  /** Its command would go now, but only after a press of the person. @param {any} c @param {import('./check-close.js').Told | null} [by] */
  const waitsPress = (c, by = told) => waitsFor(c, by) === 'press';
  /** @template {string} W @param {W} w what a card waits for @returns {W} */
  const heard = (w) => { if (w === 'list') awaitList(); return w; };
  /** What a card that was finished elsewhere waits for; '' for nothing, or if it was finished here. @param {any} c @param {import('./check-close.js').Told | null} [by] @param {import('./check-close.js').Kept} [kept] */
  const waitsFor = (c, by = told, kept) => { const w = going.has(c.id) ? '' : rule.waitsFor(dataDir, project, judgedOf(c), placeOf(c), kept); return w && worked(c, by) === false ? heard(w) : ''; };
  /** What the wave alone waits for: a "done" that has come from elsewhere and is not in the records here (rule.loose). @param {any} c @param {import('./check-close.js').Kept} [kept] */
  const loose = (c, kept) => (going.has(c.id) || !d.fresh(c) || launched(c.id) ? '' : heard(rule.loose(dataDir, project, c, kept)));
  /** The word of the person at this "done"; from now on it is one of the records. @param {any} c */
  const letRun = (c) => rule.patch(dataDir, project, c.id, (x) => ({ ...x, open: x.open === undefined ? c.check_run : x.open, go: keyOf(judgedOf(c)) }));
  /**
   * The mark of the person at this "done": with the command its work is judged by, which a job on credits may have taken from the words of the card.
   * @param {any} c @param {string} [root] the folder of the work
   */
  const goOf = (c, root = '') => keyOf(checkJob.cardIn(dataDir, project, c, root));
  /** What the window gives back with the press: the card and the "done" it has shown. @param {any} c */
  const pressKey = (c) => `${c.id}|${keyOf(c)}`;

  /** @param {any} c @param {boolean} mine it was finished here */
  const one = async (c, mine) => {
    const g = { ctl: new AbortController(), key: keyOf(c), st: /** @type {'run' | 'turn' | 'load' | 'trust'} */ (refused.get(c.id) === keyOf(c) ? 'trust' : 'run'), root: '' };
    going.set(c.id, g);
    const now = (/** @type {'run' | 'turn' | 'load'} */ st) => { if (g.st !== st) { g.st = st; d.changed(); } };
    let pause = false, closed = false;
    try {
      const rec = d.runs()[c.id] || d.solos()[c.id];
      // The work of a job on credits is in its copy until the person takes it. The path came through a file of the project: only a copy of this project will do.
      const from = placeOf(c);
      const copy = from && fs.existsSync(from) && await rule.isCopy(project, from) ? from : '';
      g.root = copy || project;
      const shown = rule.shownOf(dataDir, project, c.id);
      const { job = '', root: jobAt = '' } = shown || {};
      if (job && same(from, jobAt) && !copy) {
        // The project itself does not have the work of the job: a check there would say nothing of it.
        const text = rule.say('copyGone', lang(), { line: checkJob.shownLine(shown, c) });
        const r = { st: /** @type {const} */ ('wait'), why: 'copy', text, head: rule.say('waits', lang(), { why: text, at: board.stamp() }) };
        await toPerson(c, r, rule.question(r, lang()), 'criteria', mine);
        return;
      }
      /** The card on the board stays as it is: only its work is judged by the command of the job. @param {any} x */
      const judged = (x) => checkJob.cardIn(dataDir, project, x, copy);
      const r = await rule.settle({
        dataDir, project, card: judged(c), root: copy || project, launched: Number(rec && rec.started) || 0, lang: lang(), near: () => (copy ? [] : nearOf(c.id)), signal: g.ctl.signal,
        now: () => { const x = d.card(c.id); return x ? judged(x) : { ...c, check_run: '' }; },
        onRun: (line) => { g.st = 'run'; d.log(`${c.id}: «готово» — запускаю команду проверки: ${line}`); d.changed(); },
        onStart: () => now('run'),
        onWait: (what) => { d.log(`${c.id}: ${rule.say(what, 'ru', { flag: '' }).trim()}`); now(what); },
      });
      if (!still(c)) return;
      if (r.st === 'stopped') { pause = true; return; }
      if (r.st === 'green') {
        if (r.by === 'kept') return;
        // The work is still in the copy: the job, not the card, says so to the checker and to "Accept".
        if (job && r.by === 'program' && same(copy, jobAt) && d.jobPassed(c.id, job, r.line)) {
          d.log(`${c.id}: команда проверки прошла в копии задания ${job} — задание «прошло»`);
          if (await put(c, 'в работе', r.head, () => ({}))) d.jobCarry();
          return;
        }
        rule.accept(dataDir, project, c, c.closed, r.by);
        d.log(r.by === 'none' ? `${c.id}: «готово» принято без проверки: команды проверки в карте нет` : `${c.id}: команда проверки прошла${r.same ? ' на этих же файлах, второй раз не запускаю' : ''}`);
        if (r.head) try { board.update(project, c.id, { check_result: r.head }); } catch (e) { d.log(`${c.id}: итог проверки в карту не записан: ${/** @type {any} */ (e).message}`); }
        return;
      }
      // Finished elsewhere: other people have its file too, so only the board says that a consent is needed.
      if (r.st === 'wait' && r.why === 'consent' && !mine && wrote.get(c.id) !== c.closed) {
        rule.patch(dataDir, project, c.id, ({ go: _g, ...x }) => x);
        d.log(`${c.id}: команда проверки ждёт согласия, файл карты не меняю`);
        return;
      }
      if (r.st === 'wait') { await toPerson(c, r, rule.question(r, lang()), 'criteria', mine); return; }
      if (r.near.length) { d.log(`${c.id}: команда проверки не прошла (${rule.whatOf(r, 'ru')}), рядом работают ${r.near.join(', ')} — повторю один раз после них`); return; }
      d.log(`${c.id}: команда проверки не прошла (${rule.whatOf(r, 'ru')}), раз ${r.n}${r.same ? ', файлы не менялись, второй раз не запускал' : ''}`);
      if (r.last) await toPerson(c, r, rule.question(r, lang()), 'rounds', mine);
      else await toAgent(c, r, mine);
    } catch (e) {
      pause = true;
      closed = isUntrusted(e);
      if (!closed || refused.get(c.id) !== g.key) d.log(`${c.id}: команда проверки: ${/** @type {any} */ (e).message}`);
    } finally {
      if (closed) refused.set(c.id, g.key); else refused.delete(c.id);
      // Of the folder it asks more often: the person has just answered and looks at the card.
      const ms = closed ? d.trustMs : d.retryMs;
      if (pause && !g.ctl.signal.aborted) { later.set(c.id, Date.now() + ms); void rest(ms).then(() => { if (!d.stopped()) d.sync(); }); }
      if (!pause || g.ctl.signal.aborted) repeats.delete(c.id);
      going.delete(c.id);
      if (!d.stopped()) { d.changed(); d.sync(); }
    }
  };

  /** The card is "done" again by the word of the person: it is one of this computer if its work was. @param {string} id @param {boolean} mine */
  const renewed = (id, mine) => { const c = mine ? d.card(id) : null; if (c && c.status === 'готово') rule.closedHere(dataDir, project, c); };

  /** Its agent was started here and the checker has not finished with it. @param {string} id */
  const launched = (id) => { const r = d.runs()[id] || d.solos()[id]; return !!r && !(r.grade && r.grade.st === 'done'); };
  return {
    held: (/** @type {any} */ c) => rule.held(dataDir, project, c),
    /** It has just come to the board, and the next pass will hold it. */
    coming: (/** @type {any} */ c, /** @type {import('./check-close.js').Kept | undefined} */ kept) => rule.coming(dataDir, project, c, launched, kept),
    any: () => rule.any(dataDir, project),
    /** What the window says of a check that goes now, or waits until its folder is trusted; '' if none does. */
    going: (/** @type {string} */ id) => { const g = going.get(id); return g ? g.st : refused.has(id) ? 'trust' : ''; },
    loose,
    /** Why a wave goes on without waiting for a card that has come done (rule.away). @param {any} c @param {import('./check-close.js').Kept} [kept] */
    away: (c, kept) => (going.has(c.id) || !d.fresh(c) || launched(c.id) ? '' : rule.away(dataDir, project, c, kept, d.came(c.id))),
    waitsPress: (/** @type {any} */ c) => waitsPress(c) || loose(c) === 'press',
    waitsFor: (/** @type {any} */ c, /** @type {import('./check-close.js').Kept | undefined} */ kept) => waitsFor(c, told, kept),
    /** The checker agent may start for this "done" by itself; null: it is not known yet, and the board is looked at again when it is. @param {any} c @returns {boolean | null} */
    mayJudge(c) {
      const may = rule.mayJudge(dataDir, project, c) || tabHere(c, told);
      if (may === null) askTabs();
      return may;
    },
    /** The cards that wait for the press. One that only a wave waits for is named by its own button, not by those of the others. @param {any[]} cards @param {string} [own] the card with the button @returns {string[]} */
    presses: (cards, own) => cards.filter((c) => waitsPress(c) || (c.id === own && loose(c) === 'press')).map(pressKey),
    /** The person lets the commands run for the "done" the window has shown; one that has come since then waits on. False if none of them waits any more. @param {any[]} cards @param {string[]} keys */
    press(cards, keys) {
      const now = cards.filter((c) => keys.includes(pressKey(c)) && (waitsPress(c) || loose(c) === 'press'));
      const done = now.filter((c) => { later.delete(c.id); return letRun(c); }).map((c) => c.id);
      if (done.length) { d.log(`${done.join(', ')}: человек велел запустить команду проверки`); d.sync(); }
      return !!done.length;
    },
    /** The folder that check goes in; '' if none goes, or it is not known yet. */
    rootOf: (/** @type {string} */ id) => { const g = going.get(id); return g ? g.root : ''; },
    /**
     * The person asks for the command once more, of a card that waits for them because of its answer: the card is "done" again
     * and is judged anew, whatever was answered on the same files. False if it cannot be done now.
     */
    again(/** @type {string} */ id) {
      const c = d.stopped() ? null : d.card(id);
      const shown = c ? rule.shownOf(dataDir, project, id) : undefined;
      if (!c || going.has(id) || !rule.repeatable(shown, c, checkJob.shownLine(shown, c))) return false;
      later.delete(id);
      const mine = !!(rule.read(dataDir, project, true).cards[id] || {}).mine;
      const closed = board.stamp();
      if (!rule.patch(dataDir, project, id, ({ last: _l, ok: _o, red: _r, near: _n, stop: _s, root: _c, ...x }) => ({ ...x, fails: 0, open: c.check_run, go: goOf({ ...c, closed }, shown && shown.root), ...(shown && shown.root ? { root: shown.root } : {}) }))) return false;
      try {
        const w = d.writeStatus(id, 'готово', { closed });
        wrote.set(id, closed);
        renewed(id, mine);
        const cur = d.runs()[id];
        if (cur) d.patchRuns({ [id]: { ...cur, ...w.own } });
      } catch (e) { d.log(`${id}: статус «готово» для повтора проверки не записан: ${/** @type {any} */ (e).message}`); return false; }
      if (shown && shown.root) repeats.set(id, shown.root); else repeats.delete(id);
      d.log(`${id}: человек велел повторить команду проверки`);
      d.sync();
      return true;
    },
    /**
     * Looks at the board that was just read: starts the checks that are due and stops those that are not.
     * @param {any} b @param {import('./check-close.js').Told | null} [now] what the daemon has just told of the tabs; without it a card known only by its launch record waits
     */
    pass(b, now = null) {
      if (now) told = now;
      // With a silent server the board is empty: that says nothing of the cards, and a check that goes is not broken off for it.
      if (d.stopped() || !readable(b, board.DIR)) return;
      const byId = new Map(b.cards.map((/** @type {any} */ c) => [c.id, c]));
      for (const [id, g] of going) { const c = byId.get(id); if (!c || c.status !== 'готово' || keyOf(c) !== g.key) g.ctl.abort(); }
      for (const [id, key] of refused) { const c = byId.get(id); if (!c || !still(c) || keyOf(c) !== key) refused.delete(id); }
      for (const c of b.cards) {
        if (c.status === 'готово') seenDone(c); else doneSeen.delete(c.id);
        const r = rule.read(dataDir, project).cards[c.id], ok = c.status === 'готово' ? rule.okOf(r, c) || (r && r.ok) : undefined;
        if (!ok || ok.by !== 'person') his.delete(c.id);
        else if (ok.closed === (c.closed || '')) his.add(c.id);
        else if (his.has(c.id)) rule.accept(dataDir, project, c, c.closed, 'person');
      }
      const kept = checkAllow.once(dataDir, project);
      const due = rule.look(dataDir, project, b, launched, kept);
      const sure = rule.sure(dataDir, project);
      const broken = rule.damage(dataDir, project);
      if (broken) d.log(`итоги проверок не читаются, программа ведёт их заново: ${broken}`);
      const { cards } = rule.read(dataDir, project);
      /** @type {any[]} */
      const waiting = [];
      let unsure = false;
      for (const c of due) {
        if (going.has(c.id) || (later.get(c.id) || 0) > Date.now()) continue;
        if ((cards[c.id] || {}).near === rule.markOf(c) && nearOf(c.id).length) continue;
        const mine = worked(c, now);
        if (mine === null && !rule.letGo(dataDir, project, judgedOf(c))) { unsure = true; continue; }
        // Without a consent its file is not written either: other people have it too.
        if (waitsFor(c, now, kept)) { waiting.push(c); continue; }
        void one(c, mine === true);
      }
      if (unsure) { if (!now) d.sync(); askTabs(); }
      // A "done" that was accepted here and has come back with a branch needs no press: no command is run for it, so nothing else looks at the board after git has answered.
      if (waiting.length) void sure.then(() => { if (!d.stopped() && waiting.some((c) => !rule.held(dataDir, project, c))) { d.changed(); d.sync(); } });
      this.stops(b);
    },
    /** Cards that close has given to the person: the launch record must know it, or the tab of the agent at work would put them "in work" again. @param {any} b */
    stops(b) {
      if (!readable(b, board.DIR)) return;
      for (const [id, r] of Object.entries(rule.read(dataDir, project).cards)) {
        if (!r.stop) continue;
        const { stop } = r;
        const c = b.cards.find((/** @type {any} */ x) => x.id === id);
        const waiting = !!c && c.status === 'ждёт ответа';
        if (!waiting && Date.now() - stop.at < STOP_MS) continue;
        rule.patch(dataDir, project, id, ({ stop: _s, ...x }) => x);
        if (!waiting) continue;
        const run = d.runs()[id];
        let at = 0;
        try { at = fs.statSync(path.join(board.root(project), c.file)).mtimeMs; } catch { /* it was deleted */ }
        if (run) d.patchRuns({ [id]: { ...run, st: 'ждёт ответа', at, ...waits(run, stop.by === 'red' ? 'rounds' : 'criteria') } });
        d.ask(id, run || d.solos()[id], stop.text);
      }
    },
    /** What the person writes with "done" in the window: the card says that nobody has checked it. @param {any} c */
    personHead: (c) => (c.check_run || rule.read(dataDir, project).cards[c.id] ? { check_result: rule.say('person', lang(), { at: board.stamp() }) } : {}),
    /** @param {any} c the card after the write */
    byPerson(c) {
      rule.accept(dataDir, project, c, c.closed, 'person');
      rule.closedHere(dataDir, project, c);
      his.add(c.id);
      const g = going.get(c.id);
      if (g) g.ctl.abort();
    },
    /** The person has approved a command: the cards that waited only for that are "done" again and are checked. @param {any} [seen] the card whose command they have read: finished elsewhere, it needs no other press */
    consented(seen) {
      const c0 = seen ? d.card(seen.id) : null;
      if (c0) {
        const w = waitsFor(c0) || loose(c0);
        if (w === 'press') letRun(c0);
        // They agree that it has no command any more.
        else if (w === 'ask' && !judgedOf(c0).check_run) rule.patch(dataDir, project, c0.id, (x) => ({ ...x, open: '' }));
      }
      for (const [id, r] of Object.entries(rule.read(dataDir, project, true).cards)) {
        const c = r.consent ? d.card(id) : null;
        if (!c || c.status !== 'ждёт ответа') continue;
        const v = checkAllow.verdict(dataDir, project, checkJob.cardIn(dataDir, project, c, r.root || ''), r.root || project);
        if (v.st !== 'ok' && !v.later) continue;
        const closed = board.stamp();
        try { d.writeStatus(id, 'готово', { closed }); } catch (e) { d.log(`${id}: статус «готово» после утверждения команды не записан: ${/** @type {any} */ (e).message}`); continue; }
        wrote.set(id, closed);
        renewed(id, !!r.mine);
        rule.patch(dataDir, project, id, ({ consent: _c, ...x }) => ({ ...x, go: goOf({ ...c, closed }, r.root) }));
        d.log(`${id}: команда проверки утверждена — карта снова «готово», проверяю`);
      }
      d.sync();
    },
    stop() { if (asking) clearTimeout(asking); if (listing) clearTimeout(listing); for (const g of going.values()) g.ctl.abort(); },
  };
}

module.exports = { watch };
