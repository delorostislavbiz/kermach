// @ts-check
// Plugin "Roadmap": the groups of the board for the window. A pure function over the board that main.js has already read:
// no disk, no settings, the board itself does not change. Each card of a phase stands in exactly one group:
//   wait     the person has to do something: a question, a pause, a card for the person whose turn has come;
//   work     somebody is at it: an agent, the checker, the main session with a question, a job that goes on credits;
//   ready    can be started now;
//   blocked  waits for something that comes without the person, and why says for what; a job in the queue of credits is here, whatever the status of its card;
//   done     done and checked; only the numbers, a board has thousands of them.
// The window has the words for why; the order of the cards is that of the phase.
// Beside the groups stands free: what the wave of the ready ones (waveStart of main.js, mode free) takes. These are the ready cards and those that wait
// only for the check of a finished card: the wave takes them too, holds them and starts them by itself.

/** What stops a card of a running wave from starting (the st of an item, main.js). */
const HELD = new Set(['slot', 'file', 'load', 'trust']);
/** The st slot stands for more than a place: the why that main.js writes beside it. */
const SLOT = new Map([['лимит подписки', 'limit'], ['запись отклонена', 'refused']]);
/** The st of an item that its wave leads no more (WAVE_END of main.js): another wave may take the card. */
const LEFT = new Set(['done', 'fail', 'closed', 'off']);

/** @typedef {{ id: string, why?: string, act?: 'answer' | 'go' | 'run' | 'open', since?: number, ids?: string[], gone?: string[], check?: string[], text?: string, chk?: string }} Row */
/** @typedef {{ wait: Row[], work: Row[], ready: Row[], blocked: Row[], done: string[], free: string[] }} Groups */
/**
 * depDone: the main part counts a dependency as finished (the wave asks the same); launches: the program opens tabs for the cards of the phase;
 * starting: the tab of the card is opening; stalls: where a card stands and since when.
 * @typedef {{ depDone: (c: any) => boolean, launches?: (f: any) => boolean, starting?: (id: string) => boolean, stalls?: Record<string, any> }} Opt
 */

/** The board has read the word of the key in any of its languages. */
const draft = (/** @type {any} */ c) => !!c.draft;

/**
 * A phase is done as the window counts it (phDone): with signs when all are checked and the check of the whole project, if there is one, has passed or the person
 * accepts the phase without it; without them by the status in the file. @param {any} f @param {any} b
 */
const phaseDone = (f, b) => {
  const check = b.phaseChecks && b.phaseChecks[f.id];
  return f.criteria && f.criteria.length ? !!f.ready && !(check && check.st !== 'passed' && !check.skipped) : f.status === 'готова';
};

/** A job on credits that still holds its card; one whose runner has died does not. @param {any} j */
const held = (j) => !!j && (j.status === 'в очереди' || (j.status === 'идёт' && j.running !== false));

/**
 * The record of a card that has stopped is about its status and its launch at that minute; the poll of main.js removes an old one within half a minute.
 * A record without them is taken as it is. @param {any} c @param {any} s
 */
const about = (c, s) => (!s.st || s.st === c.status) && !(s.run !== undefined && c.run && !c.run.gone && Number(c.run.started) > Number(s.run));

/** What a "done" card waits for before its check goes (stand and chk of main.js): the person has to do something in or with the card. */
const BY_PERSON = new Set(['press', 'ask', 'list', 'bad']);
/** The marks of a check (check-show.js of the main part) by which a card waits for the person. */
const BY_CHECK = new Set(['ask', 'failed', 'timeout', 'start']);
/** The row with the mark of its check. Where the card waits for that, its button opens the card: there is no question to answer. @param {Row} row @param {string} chk @returns {Row} */
const marked = (row, chk) => ({ ...row, chk, ...(row.act === 'answer' && BY_CHECK.has(chk) ? { act: /** @type {const} */ ('open') } : {}) });

/** items: the place of a card in a wave, run is whether that wave goes on; needed: the cards that something waits for, a card in the queue or a wave. @typedef {{ byId: Map<string, any>, needed: Set<string>, items: Map<string, any>, jobs: Record<string, any>, grades: Map<string, any>, opt: Opt }} X */
/**
 * Whether the wave of the ready ones takes the card: the rules of waveStart, in its order. A dependency is asked only for "done" in its file: what the checker still holds the wave waits for.
 * @param {any} c @param {boolean} opens @param {X} x
 */
function taken(c, opens, { byId, items, jobs, opt }) {
  const it = items.get(c.id);
  return opens && c.status === 'в очереди' && !(c.run && !c.run.gone) && !(opt.starting && opt.starting(c.id)) && !(it && it.run && !LEFT.has(it.st))
    && !(Object.hasOwn(jobs, c.id) && held(jobs[c.id])) && c.human !== 'нужен человек' && !draft(c) && c.depends.every((/** @type {string} */ d) => byId.has(d) && byId.get(d).status === 'готово');
}

/**
 * The group of one card and its row. The first rule that fits decides, so a card cannot be in two groups; the last one takes all the rest, so none is lost.
 * @param {any} c @param {boolean} opens the program opens tabs for the cards of this phase
 * @param {X} x
 * @returns {['wait' | 'work' | 'ready' | 'blocked' | 'done', Row]}
 */
function place(c, opens, x) {
  const { byId, items, jobs, grades, opt } = x;
  const live = !!c.run && !c.run.gone;
  // A card made on credits has a launch record for its checker, but no tab to show.
  const tab = live && !c.run.credits;
  const at = (/** @type {any} */ v) => (Number(v) > 0 ? { since: Number(v) } : {});
  const stall = opt.stalls && Object.hasOwn(opt.stalls, c.id) && about(c, opt.stalls[c.id]) ? opt.stalls[c.id] : null;
  const started = live ? at(c.run.started) : {};
  const go = tab ? /** @type {const} */ ({ act: 'go' }) : {};
  // Sent to credits, a card is "in work" at once, though its job only stands in the queue. A tab says more than a job.
  const starts = !!(opt.starting && opt.starting(c.id));
  const job = !tab && !starts && Object.hasOwn(jobs, c.id) && held(jobs[c.id]) ? jobs[c.id].status : '';
  const it = items.get(c.id);
  const stands = it && it.run ? it.st : '';

  // Its check waits for the button in the card or for the consent, and so does what comes after it. If nothing does, it stays with the done ones: the check may be left out.
  if (c.status === 'готово' && !c.grading && BY_PERSON.has(c.stand) && x.needed.has(c.id)) return ['wait', { id: c.id, why: c.stand, act: 'open', chk: c.stand }];
  if (c.status === 'готово' && !c.grading) return ['done', { id: c.id }];
  // It was finished elsewhere: its command goes only when the person says so.
  if (c.status === 'готово' && BY_PERSON.has(c.chk)) return ['wait', { id: c.id, why: c.chk, act: 'open' }];
  if (c.status === 'готово' || c.status === 'на проверке') return ['work', { id: c.id, why: 'check', ...go, ...(grades.has(c.id) ? at(grades.get(c.id).since) : started) }];
  if (c.status === 'на ревью') return ['work', { id: c.id, why: 'review', ...go, ...started }];
  if (c.status === 'ждёт ответа') {
    const since = stall ? at(stall.human || stall.at) : started;
    if (c.askMain) return ['work', { id: c.id, why: 'askmain', ...go, ...since }];
    // The question that the agent shows in its tab is answered there, a question in the card is answered in the card.
    return ['wait', { id: c.id, why: 'question', act: c.askScreen && tab ? 'go' : 'answer', ...since }];
  }
  if (c.status === 'пауза') return ['wait', { id: c.id, why: 'pause', act: opens && !job ? 'run' : 'open' }];
  if (c.status === 'в работе') {
    if (job) return [job === 'идёт' ? 'work' : 'blocked', { id: c.id, why: 'credits' }];
    if (stall && stall.key !== 'ask') return ['work', { id: c.id, why: 'stuck', ...go, ...at(stall.at) }];
    // What the wave knows of it: the tab is closed and the card is not done (a new tab after that counts); a hand started the card, and the stop of the wave leaves its tab.
    const why = it && it.st === 'closed' && !live ? 'closed' : it && it.manual && it.st === 'run' ? 'manual' : '';
    return ['work', { id: c.id, ...(why ? { why } : {}), ...go, ...started }];
  }
  if (c.status !== 'в очереди') return ['blocked', { id: c.id, why: 'status', text: String(c.status || '') }];

  if (live || starts) return ['work', { id: c.id, ...go, ...started }];
  if (job === 'идёт') return ['work', { id: c.id, why: 'credits' }];
  const ids = c.depends.filter((/** @type {string} */ d) => !byId.has(d) || !opt.depDone(byId.get(d)));
  if (ids.length) {
    const gone = ids.filter((/** @type {string} */ d) => !byId.has(d));
    const check = ids.filter((/** @type {string} */ d) => byId.has(d) && byId.get(d).status === 'готово');
    return ['blocked', { id: c.id, why: 'after', ids, ...(gone.length ? { gone } : {}), ...(check.length ? { check } : {}) }];
  }
  if (job) return ['blocked', { id: c.id, why: 'credits' }];
  if (HELD.has(stands)) return ['blocked', { id: c.id, why: (stands === 'slot' && SLOT.get(it.why)) || stands, ...(stands === 'file' && it.why ? { ids: [String(it.why)] } : {}), ...(stands === 'trust' && it.why ? { text: String(it.why) } : {}) }];
  // Its last dependency has just finished: the wave starts it at the next step.
  if (stands === 'wait') return ['blocked', { id: c.id, why: 'slot' }];
  if (draft(c)) return ['blocked', { id: c.id, why: 'draft' }];
  if (!opens) return ['blocked', { id: c.id, why: 'main' }];
  if (c.human === 'нужен человек') return ['wait', { id: c.id, why: 'human', act: 'open' }];
  return ['ready', { id: c.id, act: 'run', ...(it && it.st === 'fail' ? { why: 'fail', text: String(it.why || '') } : {}) }];
}

/**
 * phases: the groups of each phase; inbox: the groups of the cards without a phase; current: the phase to show first; totals: who waits and who works on the whole board.
 * @param {any} b the board after snapshot() of main.js @param {Opt} opt
 */
function build(b, opt) {
  const byId = new Map(b.cards.map((/** @type {any} */ c) => [c.id, c]));
  // The running wave of a card counts, without one the last wave it was in: the same choice as in the window.
  /** @type {Map<string, any>} */
  const items = new Map();
  for (const w of b.waves || []) {
    const run = w.state === 'run';
    for (const it of w.items) if (run || !(items.has(it.id) && items.get(it.id).run)) items.set(it.id, { ...it, run });
  }
  const grades = new Map((b.grades || []).map((/** @type {any} */ g) => [g.card, g]));
  const needed = new Set(b.cards.flatMap((/** @type {any} */ c) => (c.status === 'в очереди' ? c.depends : [])));
  for (const w of [...(b.waves || []), ...(b.cut || [])]) for (const s of w.stands || []) needed.add(s.id);
  const x = { byId, needed, items, jobs: b.creditJobs || {}, grades, opt };
  const totals = { wait: 0, work: 0 };
  /** @param {string[]} ids @param {any} [f] */
  const groups = (ids, f) => {
    /** @type {Groups} */
    const g = { wait: [], work: [], ready: [], blocked: [], done: [], free: [] };
    const opens = !f || !opt.launches || opt.launches(f);
    for (const id of ids) {
      const c = byId.get(id);
      if (!c) continue;
      const [name, row] = place(c, opens, x);
      if (name === 'done') g.done.push(id); else g[name].push(c.chk && !row.chk ? marked(row, c.chk) : row);
      // The cards without a phase are in no wave.
      if (f && taken(c, opens, x)) g.free.push(id);
    }
    totals.wait += g.wait.length;
    totals.work += g.work.length;
    return g;
  };
  /** @type {Record<string, Groups>} */
  const phases = {};
  for (const f of b.phases) phases[f.id] = groups(f.cards, f);
  const inbox = groups(b.inbox || []);
  // The current phase: where somebody works or has asked; then the first that is on; then the first that is not done; then the last.
  const busy = (/** @type {any} */ f) => phases[f.id].work.length || phases[f.id].wait.some((r) => r.why === 'question');
  const cur = b.phases.find(busy) || b.phases.find((/** @type {any} */ f) => f.status === 'идёт' && !phaseDone(f, b))
    || b.phases.find((/** @type {any} */ f) => !phaseDone(f, b)) || b.phases.at(-1);
  return { phases, inbox, current: cur ? cur.id : '', totals };
}

module.exports = { build };
