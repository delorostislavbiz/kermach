// @ts-check
// Plugin "Roadmap", window part: the picture of the board. window.js loads this file, holds the data and the handlers, and calls html() from its draw().
// Wide (a tab across the window): on the left the phases, the materials and the launch settings, on the right the chosen phase.
// Narrow (the right panel): the same in one column, the current phase is expanded.
// The cards of a phase stand in groups by state, the order is always one: wait, work, ready, blocked, done (view.js of the main part counts them).
// The state is in the heading of the group; a row says only what tells its card from the others: "question · 6 min", "after t22".
// One main button: the ready cards, or the selected ones when there is a selection; the other ways to start are in its menu.

/** The narrowest panel with two columns, px. */
const RM_WIDE = 760;

/**
 * kit is what window.js lends: texts, icons, the rows it still draws itself, and its state through getters.
 * @param {any} kit
 */
function roadmapView(kit) {
  const { esc, got, chevron, lasted, when, crBadge, cardRow, phDone, phStatus, phaseWord, statusWord, st } = kit;
  const I18n = /** @type {any} */ (window).I18n;
  const T = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => I18n.t(`roadmap.${k}`, ru, v);

  // Drawings and not the characters U+25BE and U+22EF: Segoe UI has neither, and each made the system look for another font (D-066).
  const drawn = (/** @type {string} */ box, /** @type {number} */ size, /** @type {string} */ lines) => `<svg width="${size}" height="${size}" viewBox="${box}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle" aria-hidden="true">${lines}</svg>`;
  const DOWN = drawn('5 5 14 14', 10, '<path d="M6 9l6 6 6-6"/>');
  const MORE = drawn('0 0 24 24', 16, '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>');

  let wide = false;
  /** The phase the person chose; empty means the current one. */
  let picked = '';
  /** The current phase as it was when the board opened: it does not change under the eyes of the person while it is not done. */
  let held = '';
  /** The phase the last picture has shown as the chosen one. */
  let seen = '';
  /** The open menu of a phase header. @type {{ phase: string, kind: string } | null} */
  let menu = null;
  /** Expanded parts of the left column: the settings and the "In background" list; not here means by itself. @type {Map<string, boolean>} */
  const parts = new Map();
  /** Cards whose "Run" is on its way. @type {Set<string>} */
  const starting = new Set();

  const GROUPS = ['wait', 'work', 'ready', 'blocked'];
  const groupName = (/** @type {string} */ g) => (g === 'wait' ? T('grp.wait', 'Waiting for you') : g === 'work' ? T('grp.work', 'Working')
    : g === 'ready' ? T('grp.ready', 'Ready to start') : g === 'blocked' ? T('grp.blocked', 'Waiting for others') : T('grp.done', 'Done'));

  /** What tells the card from the others in its group; the time is a node of its own, the clock rewrites it. @param {string} group @param {any} r @param {any} c @param {Map<string, any>} byId */
  const note = (group, r, c, byId) => {
    const time = r.since ? `<span data-since="${Number(r.since)}">${esc(lasted(Number(r.since)))}</span>` : '';
    const withTime = (/** @type {string} */ text) => [text ? esc(text) : '', time].filter(Boolean).join(' · ');
    const badge = !!crBadge(c);
    switch (r.why) {
      case 'question': return withTime(T('grp.question', 'question'));
      case 'pause': return esc(statusWord('пауза'));
      case 'human': return esc(T('grp.human', 'for you to do'));
      case 'check': return withTime(T('grp.check', 'checking'));
      case 'review': return withTime(T('grp.review', 'review'));
      case 'askmain': return withTime(T('grp.askMain', 'asks the main session'));
      case 'stuck': return withTime(T('grp.stuck', 'stopped'));
      case 'closed': return esc(T('grp.closed', 'tab closed'));
      case 'manual': return withTime(T('grp.manual', 'by hand'));
      case 'credits': return badge ? '' : esc(T('grp.credits', 'on credits'));
      case 'fail': return esc(T('wave.fail', 'not started: {why}', { why: r.text || '?' }));
      case 'after': {
        const ids = r.ids.join(', ');
        if (r.gone && r.gone.length) return esc(T('grp.gone', 'no card {ids}', { ids: r.gone.join(', ') }));
        // What the person has to do there comes first, the rest is waited for without them.
        const { text, rest } = kit.standText(r.ids, byId);
        if (text) return esc([text, rest.length ? T('grp.after', 'after {ids}', { ids: rest.join(', ') }) : ''].filter(Boolean).join(' · '));
        if (r.check && r.check.length === r.ids.length) return esc(T('grp.afterCheck', 'after the check of {ids}', { ids }));
        return esc(T('grp.after', 'after {ids}', { ids }));
      }
      case 'slot': return esc(T('wave.slot', 'waits for a slot'));
      case 'limit': return esc(T('grp.limit', 'subscription limit'));
      case 'refused': return esc(T('grp.refused', 'state is not saved'));
      case 'file': return esc(kit.standText(r.ids || [], byId).text || T('wave.file', 'waits for file: {id}', { id: (r.ids || []).join(', ') }));
      case 'load': return esc(T('wave.load', 'waiting: load flag'));
      case 'trust': return esc(kit.trustText(r.text));
      case 'draft': return esc(T('draft', 'draft'));
      case 'main': return esc(T('grp.main', 'done by the main session'));
      case 'status': return esc(statusWord(r.text || ''));
      default: return group === 'work' ? withTime('') : '';
    }
  };
  /** The one action of a row. @param {string} group @param {any} r */
  const button = (group, r) => {
    if (!r.act) return '';
    const text = r.why === 'question' && r.act !== 'open' ? T('ans.btn', 'Answer') : r.act === 'go' ? T('grp.go', 'Go to') : r.act === 'run' ? T('grp.run', 'Start') : T('grp.open', 'Open');
    const tip = r.act === 'go' ? T('grp.goTitle', 'Show the tab of this card’s agent') : r.act === 'run' ? T('grp.runTitle', 'Start the agent of this card') : r.act === 'answer' ? T('grp.answerTitle', 'Open the card at the answer field') : text;
    // In a narrow panel "Run" is a sign: the words take the place of the title.
    const sign = r.act === 'run' ? '<span class="sg">▶</span>' : r.act === 'go' && group === 'work' ? '<span class="sg">→</span>' : '';
    return `<button type="button" class="ra ${group}${sign ? ' sgn' : ''}" data-ract="${r.act}" data-cid="${esc(r.id)}" title="${esc(tip)}" aria-label="${esc(`${text} ${r.id}`)}"${starting.has(r.id) ? ' disabled' : ''}>${sign}<span class="wd">${esc(text)}</span></button>`;
  };
  /** Who does the card: the person, the model of Claude, otherwise the agent. @param {any} c */
  const who = (c) => (c.human === 'нужен человек' ? T('grp.you', 'you') : c.agent && c.agent !== 'claude' ? c.agent : c.model || c.agent || '');
  /** What does not fit into the row: the hint of the row. @param {any} c @param {any} it its place in a wave */
  const tip = (c, it) => {
    const run = c.run && !c.run.gone ? when(c.run.started) : '';
    return [`${c.id} · ${c.title || ''}`, statusWord(c.status), [c.agent, c.model, c.effort].filter(Boolean).join(' '), run ? T('grp.since', 'started {t}', { t: run }) : '',
      it && it.manual && it.st === 'run' ? T('wave.manual', 'started manually') : '', it && it.st === 'closed' ? T('wave.closed', 'tab closed, card not done') : '',
      c.askScreen || ''].filter(Boolean).join('\n');
  };
  /** @param {string} group @param {any} r @param {any} c @param {Map<string, any>} byId */
  const row = (group, r, c, byId) => {
    const bad = r.why === 'stuck' || r.why === 'closed' || r.why === 'fail' || !!(r.gone && r.gone.length);
    // t1215: the line about this card reached no tab.
    const untold = c.untold ? `<span class="unt" title="${esc(kit.untoldHint(c.untold))}">⚠<span class="wd"> ${esc(T('untold', 'no one to tell'))}</span></span>` : '';
    const by = r.why === 'human' ? '' : who(c);
    // The words are often longer than their column: the hint has them whole, without the time, which the clock rewrites in the row alone.
    const own = note(group, r, c, byId);
    // It names a card and what to do in it: the words are not cut off.
    const says = (r.why === 'after' || r.why === 'file') && !(r.gone && r.gone.length) && !!kit.standText(r.ids || [], byId).text;
    // The mark of the check command. It takes the place of the words only when they say no more: the card waits because of the check, or there is
    // only a time. Else one that asks for attention stands before them, and a quiet one is in the hint.
    const mk = r.chk && kit.checkMark ? kit.checkMark(r.chk) : null;
    const loud = !!mk && mk.tone !== 'quiet';
    const marked = !!mk && (!own || (loud && ((r.why === 'question' && r.act === 'open') || own.startsWith('<span'))));
    const beside = loud && !marked ? `<span class="ckm ck-${mk.tone}" title="${esc(mk.text)}">${esc(mk.sign)}<span class="wd"> ${esc(mk.words)}</span></span>` : '';
    const since = r.since ? `<span data-since="${Number(r.since)}">${esc(lasted(Number(r.since)))}</span>` : '';
    const said = marked ? [esc(mk.text), since].filter(Boolean).join(' · ') : own;
    const whole = said.replace(/( · )?<span.*/, '');
    const hint = `${tip(c, st().wItems.get(c.id))}${mk && !marked ? `\n${mk.text}` : ''}`;
    return `<div class="card grow-row ${group}${st().sel.ids.has(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}" title="${esc(hint)}"><span class="num">${esc(c.id)}</span>`
      + `<span class="tt"><span class="tn">${esc(c.title || c.id)}</span>${c.askScreen && r.why === 'question' ? `<span class="qs">${esc(c.askScreen)}</span>` : ''}</span>`
      + `${untold}${crBadge(c)}${beside}<span class="by">${esc(by)}</span><span class="why2${marked ? ` ck-${mk.tone}` : bad ? ' bad' : says ? ' says' : ''}"${whole ? ` title="${whole}"` : ''}>${said}</span><span class="act">${button(group, r)}</span></div>`;
  };
  /** The groups of a phase. @param {any} f @param {any} g @param {Map<string, any>} byId */
  const groups = (f, g, byId) => {
    let html = '<div class="cards">';
    for (const name of GROUPS) {
      const rows = g[name].filter((/** @type {any} */ r) => byId.has(r.id));
      if (!rows.length) continue;
      html += `<div class="gh ${name}"><i></i>${esc(groupName(name))} · ${rows.length}</div>${rows.map((/** @type {any} */ r) => row(name, r, byId.get(r.id), byId)).join('')}`;
    }
    if (g.done.length && !st().hideDone) {
      const key = `${f.id}:done`;
      const on = !!st().folds.get(key);
      html += `<div class="gh done fold" data-fold="${esc(key)}">${chevron(on)}<span>${esc(groupName('done'))} · ${g.done.length}</span>${on ? '' : `<span class="ids">${esc(g.done.join(', '))}</span>`}</div>`;
      if (on) for (const id of g.done) html += byId.has(id) ? cardRow(byId.get(id), byId, true) : '';
    }
    if (!f.cards.length) html += `<div class="card"><span class="tt" style="color:var(--muted)">${esc(T('noCards', 'No cards in this phase yet'))}</span></div>`;
    return `${html}</div>`;
  };
  /** The progress by states; each part is as wide as its number of cards. @param {any} g */
  const bar = (g) => {
    const n = [['done', g.done.length], ...GROUPS.map((x) => [x, g[x].length])].filter(([, k]) => k);
    return n.length ? `<div class="pbar">${n.map(([x, k]) => `<i class="${x}" style="flex-grow:${k}"></i>`).join('')}</div>` : '';
  };

  /** One item of a menu: what it does and a line of explanation. @param {string} attrs @param {string} text @param {string} hint @param {boolean} [off] */
  const item = (attrs, text, hint, off = false) => `<button type="button" class="mi" ${attrs}${off ? ' disabled' : ''}><b>${esc(text)}</b>${hint ? `<span>${esc(hint)}</span>` : ''}</button>`;
  const menuBox = (/** @type {string} */ html) => `<div class="menu2">${html}</div>`;
  /** The main button of a phase and its menu. Nothing in the queue means no button. @param {any} f @param {any} g @param {any[]} cards @param {number} nsel */
  const startButtons = (f, g, cards, nsel) => {
    if (phDone(f) || !cards.some((c) => c.status === 'в очереди')) return '';
    const ph = esc(f.id);
    // The wave of the ready ones also takes the cards that wait for a check: they are counted apart, "2 + 1", and named in the hint.
    const ready = new Set(g.ready.map((/** @type {any} */ r) => r.id));
    /** @type {string[]} */
    const later = g.free.filter((/** @type {string} */ id) => !ready.has(id));
    const off = !g.free.length;
    const n = later.length ? `${ready.size} + ${later.length}` : String(ready.size);
    const freeText = later.length && !ready.size ? T('grp.goAfter', 'Start after the check · {n}', { n: later.length }) : T('grp.goReady', 'Start ready · {n}', { n });
    const freeHint = `${T('wave.freeTitle', 'Start ready cards: queued cards whose dependencies are all done')}${later.length ? `. ${T('grp.later', 'These join the wave and start by themselves when the check ends: {ids}', { ids: later.join(', ') })}` : ''}`;
    const open = !!menu && menu.phase === f.id && menu.kind === 'go';
    const main = nsel ? `<button type="button" class="gob" data-wave="sel" data-ph="${ph}" title="${esc(T('wave.selTitle', 'Run selected cards. Select: Ctrl+click, Shift+click, drag a frame; clear with Esc'))}">${esc(T('grp.goSel', 'Start selected · {n}', { n: nsel }))}</button>`
      : `<button type="button" class="gob" data-wave="free" data-ph="${ph}" title="${esc(freeHint)}"${off ? ' disabled' : ''}>${esc(freeText)}</button>`;
    const list = open ? menuBox(item(`data-wave="free" data-ph="${ph}"`, T('grp.mFree', 'Ready · {n}', { n }), freeHint, off)
      + item(`data-wave="all" data-ph="${ph}"`, T('grp.mAll', 'All cards of the phase'), T('wave.allTitle', 'Run all queued cards of the phase: cards with unfinished dependencies wait and start on their own'))
      + item(`data-wave="sel" data-ph="${ph}"`, nsel ? T('wave.selN', 'Selected · {n}', { n: nsel }) : T('wave.sel', 'Selected'), T('wave.selTitle', 'Run selected cards. Select: Ctrl+click, Shift+click, drag a frame; clear with Esc'), !nsel)
      + item(`data-wave="one" data-ph="${ph}"`, T('wave.one', 'One agent'), T('wave.oneTitle', "Run with one agent: one prompt and one tab for up to 5 queued cards in order — the selected ones, or the phase's cards if nothing is selected. A card the agent didn't take returns to the queue when the tab closes"))
      + (st().board.creditsBar ? item(`data-wave="credits" data-ph="${ph}"`, T('cr.phase', 'Phase on credits…'), T('cr.phaseTitle', "Put the phase's «queued» cards on credits: each is a separate «agent» task, in dependency order. First a window — what goes and what it costs")) : '')) : '';
    return `<span class="go">${main}<button type="button" class="gob arr" data-menu="go" data-ph="${ph}" aria-expanded="${open}" title="${esc(T('grp.more', 'Other ways to start'))}" aria-label="${esc(T('grp.more', 'Other ways to start'))}">${DOWN}</button>${list}</span>`;
  };
  /** The report of a phase whose cards are all done, and the page of the phase. @param {any} f */
  const moreButton = (f) => {
    const r = st().board.reports && st().board.reports[f.id];
    const ph = esc(f.id);
    const open = !!menu && menu.phase === f.id && menu.kind === 'more';
    const seen = r && phDone(f);
    const sumText = r && (r.sum ? T('report.sumAgain', 'Summary again') : T('report.sum', 'Agent summary'));
    const own = seen ? `<button type="button" class="gob dots" data-report="${ph}" title="${esc(T('report.openTitle', 'Phase report: what was done and the proof for each card, the phase notes — {file}', { file: r.file }))}">${esc(T('report.open', 'Report'))}</button><button type="button" class="gob dots" data-sum="${ph}" title="${esc(T('report.sumTitle', 'The agent adds a plain-words conclusion and the notes that may help in other projects to the report'))}">${esc(sumText)}</button>` : '';
    const list = open ? menuBox(item(`data-ophase="${ph}"`, T('grp.phasePage', 'Open the phase'), T('fz.openTitle', 'Open the phase: goal, readiness criteria, health'))
      + (r && !seen ? item(`data-report="${ph}"`, T('report.open', 'Report'), T('report.openTitle', 'Phase report: what was done and the proof for each card, the phase notes — {file}', { file: r.file }))
        + item(`data-sum="${ph}"`, sumText, T('report.sumTitle', 'The agent adds a plain-words conclusion and the notes that may help in other projects to the report')) : '')) : '';
    return `${own}<span class="go"><button type="button" class="gob dots" data-menu="more" data-ph="${ph}" aria-expanded="${open}" title="${esc(T('grp.phaseMenu', 'Phase page and report'))}" aria-label="${esc(T('grp.phaseMenu', 'Phase page and report'))}">${MORE}</button>${list}</span>`;
  };
  /** "Done 6 of 17 · signs 1 of 4", the health and the state of a phase that is not on. @param {any} f @param {any} g @param {number} nsel */
  const facts = (f, g, nsel) => {
    const out = [esc(T('grp.doneOf', 'Done {done} of {all}', { done: g.done.length, all: f.cards.length }))];
    if (f.criteria && f.criteria.length) out.push(esc(T('grp.signs', 'criteria {done} of {all}', { done: f.criteria.filter((/** @type {any} */ c) => c.done).length, all: f.criteria.length })));
    const hl = got(kit.HEALTH, f.health);
    if (hl) out.push(`<span class="h ${hl[0]}">${esc(kit.healthWord(hl))}</span>`);
    if (phStatus(f) !== 'идёт') out.push(esc(phaseWord(phStatus(f))));
    if (nsel) out.push(`<span class="seln">${esc(T('wave.selCount', '{n} selected', { n: nsel }))}</span>`);
    return out.join(' · ');
  };
  /** The rows under the header of a phase that ask for a decision: they are seen in a collapsed phase too. @param {any} f */
  const alarms = (f) => {
    const { board: b, waveNote } = st();
    let html = '';
    if (waveNote && waveNote.phase === f.id) html += `<div class="wnote">${esc(waveNote.text)}</div>`;
    else if (b.reports && b.reports[f.id] && b.reports[f.id].sumSt) html += `<div class="wnote">${esc(kit.sumWord(b.reports[f.id].sumSt))}</div>`;
    if (kit.phaseCheck) html += kit.phaseCheck(f);
    for (const w of Array.isArray(b.cut) ? b.cut : []) if (w.phase === f.id) html += kit.cutLine(w);
    for (const e of Array.isArray(b.checks) ? b.checks : []) if (e.phase === f.id) html += kit.checkLine(e);
    return html;
  };
  /** The inside of an open phase, without its name. @param {any} f @param {any} g @param {Map<string, any>} byId */
  const phaseBody = (f, g, byId) => {
    const { board: b } = st();
    const hl = got(kit.HEALTH, f.health);
    let html = bar(g);
    if (hl && hl[0] !== 'g' && f.healthWhy) html += `<div class="why">${esc([f.healthWhy, f.healthBy, f.healthAt].filter(Boolean).join(' · '))}</div>`;
    html += alarms(f);
    for (const w of Array.isArray(b.waves) ? b.waves : []) if (w.phase === f.id) html += kit.waveLine(w);
    return html + groups(f, g, byId);
  };
  const phaseName = (/** @type {any} */ f) => `${T('phase', 'Phase {n}', { n: f.num })} · ${f.title || f.id}`;
  const nselOf = (/** @type {any} */ f) => (st().sel.phase === f.id ? st().sel.ids.size : 0);

  /** The right side: the chosen phase. @param {any} f @param {any} g @param {Map<string, any>} byId */
  const phaseWide = (f, g, byId) => {
    const cards = f.cards.map((/** @type {string} */ id) => byId.get(id)).filter(Boolean);
    const nsel = nselOf(f);
    return `<div class="phase" data-phase="${esc(f.id)}"><div class="ph big"><div class="hh"><div class="n" data-ophase="${esc(f.id)}" title="${esc(T('fz.openTitle', 'Open the phase: goal, readiness criteria, health'))}">${esc(phaseName(f))}</div>`
      + `<div class="fx">${facts(f, g, nsel)}</div></div>${startButtons(f, g, cards, nsel)}${moreButton(f)}</div>${phaseBody(f, g, byId)}</div>`;
  };
  /** A phase in one column: the name row, and all the rest when it is expanded. @param {any} f @param {any} g @param {Map<string, any>} byId @param {boolean} on */
  const phaseNarrow = (f, g, byId, on) => {
    const cards = f.cards.map((/** @type {string} */ id) => byId.get(id)).filter(Boolean);
    const nsel = nselOf(f);
    // Without the buttons to start, the one button that is left stands beside the facts and not in a line of its own.
    const start = on ? startButtons(f, g, cards, nsel) : '';
    return `<div class="phase${on ? ' on' : ''}" data-phase="${esc(f.id)}"><div class="ph fold" data-fold="${esc(f.id)}">${chevron(on)}<span class="n" title="${esc(phaseName(f))}">${esc(phaseName(f))}</span>${marks(f, g, !on)}<span class="c">${count(f, g)}</span></div>`
      + `${on ? `<div class="ph sub${start ? '' : ' one'}"><div class="fx" data-ophase="${esc(f.id)}" title="${esc(T('fz.openTitle', 'Open the phase: goal, readiness criteria, health'))}">${facts(f, g, nsel)}</div><div class="gos">${start}${moreButton(f)}</div></div>${phaseBody(f, g, byId)}` : alarms(f)}</div>`;
  };
  const count = (/** @type {any} */ f, /** @type {any} */ g) => (phDone(f) && g.done.length === f.cards.length ? '✓' : `${g.done.length} / ${f.cards.length}`);
  /** Marks of a phase that is not open: somebody waits for the person, somebody works, a wave or a check asks for a decision. @param {any} f @param {any} g @param {boolean} on */
  const marks = (f, g, on) => {
    if (!on) return '';
    const { board: b } = st();
    const ask = (Array.isArray(b.cut) && b.cut.some((/** @type {any} */ w) => w.phase === f.id)) || (Array.isArray(b.checks) && b.checks.some((/** @type {any} */ e) => e.phase === f.id));
    return (ask ? `<span class="mk bad" title="${esc(T('grp.askMark', 'A wave of this phase needs your decision'))}">!</span>` : '')
      + (g.wait.length ? `<span class="mk wait" title="${esc(`${groupName('wait')} · ${g.wait.length}`)}"></span>` : '')
      + (g.work.length ? `<span class="mk work" title="${esc(`${groupName('work')} · ${g.work.length}`)}"></span>` : '');
  };

  /** The materials of the project: a row opens its page. @param {any} b */
  const materials = (b) => {
    const m = kit.materials();
    const mrow = (/** @type {string} */ what, /** @type {string} */ text, /** @type {string | number} */ n, cls = '', hint = '') =>
      `<button type="button" class="mr ${cls}" data-do="${what}"${hint ? ` title="${esc(hint)}"` : ''}><span class="mt">${esc(text)}</span><span class="mn">${esc(String(n))}</span></button>`;
    const ib = b.view.inbox;
    let html = `<div class="lh">${esc(T('grp.materials', 'Materials'))}</div>`;
    html += mrow('inbox', T('inbox', 'Inbox'), m.inbox, ib.wait.length ? 'ask' : '', ib.wait.length ? `${groupName('wait')} · ${ib.wait.length}` : '');
    if (m.notes) html += mrow('notes', T('nt.title', 'Notes'), m.notes.fresh);
    if (m.human) html += mrow('human', T('hm.title', 'For a human to check'), m.human.open);
    if (b.passport) html += mrow('passport', T('passport', 'Project passport'), m.passEmpty ? T('grp.passEmpty', 'empty: {n}', { n: m.passEmpty }) : '✓', m.passEmpty ? 'warn' : '', m.passEmpty ? I18n.n('roadmap.passEmpty', m.passEmpty, ['{n} section not filled in', '{n} sections not filled in', '{n} sections not filled in']) : T('passFull', 'filled in'));
    if (m.decs) html += mrow('decs', T('decs', 'Decisions, dead ends, agreements'), m.decs);
    if (m.wrong) html += mrow('decsWrong', T('wrongBox', 'To review: records marked “wrong”'), m.wrong, 'warn', T('wrongBoxTitle', 'An agent marked these records “wrong” and said why. Agents don’t get them until you decide: “correct” or “cancel”'));
    return html + kit.useRows();
  };
  /** The launch settings: how many at once is always seen, the others are behind one row with their values. @param {any} b */
  const settings = (b) => {
    if (!b.slots || !b.phases.length) return '';
    const s = kit.settings();
    const on = !!parts.get('set');
    const sum = [s.bg ? T('bg.cap', 'in background') : '', `${T('mainAgent.cap', 'main:')} ${s.mainAg}`, `${T('mainAsk.cap', 'question to me after:')} ${T('mainAsk.opt', '{n} min', { n: s.mainAsk })}`].filter(Boolean).join(' · ');
    return `<div class="lim"><div class="lm" title="${esc(T('lim.title', 'How many project cards run at once, both from a wave and from the Run button. Over the limit, wave cards wait for a slot'))}"><span class="mt">${esc(T('grp.agents', 'Agents at once'))}</span>`
      + `<span class="mn">${esc(T('grp.usedOf', '{used} of', { used: b.slots.used }))}</span>${s.limSelect}</div>`
      + `<button type="button" class="mr st" data-part="set" aria-expanded="${on}" title="${esc(sum)}">${chevron(on)}<span class="mt">${esc(on ? T('grp.settings', 'Launch settings') : sum)}</span></button>${on ? `<div class="sb">${s.rest}</div>` : ''}</div>`;
  };
  /** The "In background" list: collapsed while nobody in it needs the person. @param {any} b */
  const background = (b) => {
    if (!Array.isArray(b.bg) || !b.phases.length) return '';
    const revs = Array.isArray(b.reviews) ? b.reviews : [];
    const grades = Array.isArray(b.grades) ? b.grades : [];
    const n = b.bg.length + revs.length + grades.length;
    if (!n) return '';
    const need = b.bg.some((/** @type {any} */ r) => ['wait', 'ask', 'stuck', 'error', 'doneask'].includes(r.st));
    const on = parts.has('bg') ? !!parts.get('bg') : need;
    return `<div class="bgw"><button type="button" class="mr${need ? ' ask' : ''}" data-part="bg" aria-expanded="${on}" title="${esc(T('bgl.title', 'Agents in hidden tabs of the project. How many — see the “in background: N” button next to “+” above the tabs'))}">${chevron(on)}<span class="mt">${esc(T('bgl.cap', 'In background'))}</span><span class="mn">${n}</span></button>${on ? kit.bgHtml(b.bg, revs, grades) : ''}</div>`;
  };
  /** What the person must read before the board. @param {any} b */
  const messages = (b) => {
    const { ncNote } = st();
    let html = ncNote ? `<div class="ncnote${ncNote.bad ? ' bad' : ''}">${esc(ncNote.text)}</div>` : '';
    if (b.errors.length) html += `<div class="box errs"><div class="cap">${esc(T('errsCap', 'Files with errors — not shown: {n}', { n: b.errors.length }))}</div>${b.errors.map((/** @type {any} */ p) => `<div class="e"><b>${esc(p.file)}</b> — ${esc(p.reason)}</div>`).join('')}</div>`;
    return html + kit.warnings();
  };

  /** The phases that are shown: "hide done" takes away the finished ones, but not one where a card waits for the person or somebody works: the marks at the top lead there. @param {any} b */
  const shown = (b) => b.phases.filter((/** @type {any} */ f) => {
    const g = b.view.phases[f.id];
    return !(st().hideDone && phDone(f) && !g.wait.length && !g.work.length);
  });
  /** The phase to show: the chosen one, otherwise the current one, which stays until it is done. @param {any} b @param {any[]} list */
  const chosen = (b, list) => {
    const has = (/** @type {string} */ id) => list.some((f) => f.id === id);
    if (picked && has(picked)) return picked;
    const old = list.find((f) => f.id === held);
    if (!old || phDone(old)) held = has(b.view.current) ? b.view.current : list.length ? list[0].id : '';
    return held;
  };

  /** The whole board. @param {any} b */
  const html = (b) => {
    /** @type {Map<string, any>} */
    const byId = new Map(b.cards.map((/** @type {any} */ c) => [c.id, c]));
    const list = shown(b);
    const now = chosen(b, list);
    seen = now;
    const msg = messages(b);
    const none = list.length ? '' : `<div class="why" style="padding:8px 14px">${esc(b.phases.length ? T('grp.allHidden', 'All phases are done. They are hidden by the “hide done” box.') : T('noPhases', 'No phases yet: cards without a phase are in the Inbox.'))}</div>`;
    const done = b.phases.filter(phDone).length;
    if (wide) {
      const left = list.map((/** @type {any} */ f) => {
        const g = b.view.phases[f.id];
        return `<button type="button" class="mr pr${f.id === now ? ' on' : ''}${phDone(f) ? ' fin' : ''}" data-sphase="${esc(f.id)}" title="${esc(phaseName(f))}"><span class="mt">${esc(`${f.num} · ${f.title || f.id}`)}</span>${marks(f, g, true)}<span class="mn">${count(f, g)}</span></button>`;
      }).join('');
      const f = list.find((/** @type {any} */ x) => x.id === now);
      return `${msg ? `<div class="rmsg">${msg}</div>` : ''}<div class="rcols"><div class="rleft"><div class="lscroll">${b.phases.length ? `<div class="lh"><span>${esc(T('grp.phases', 'Phases'))}</span><span class="mn">${esc(T('count', '{done} of {all}', { done, all: b.phases.length }))}</span></div>${left}` : ''}`
        + `${materials(b)}${background(b)}</div>${settings(b)}</div><div class="rright">${f ? phaseWide(f, b.view.phases[f.id], byId) : none}</div></div>`;
    }
    const { wait, work } = b.view.totals;
    const chips = `<div class="chips">${wait ? `<button type="button" class="chip wait" data-jump="wait"><i></i>${esc(groupName('wait'))} ${wait}</button>` : ''}${work ? `<button type="button" class="chip work" data-jump="work"><i></i>${esc(groupName('work'))} ${work}</button>` : ''}`
      + `<span class="grow"></span><button type="button" class="chip" data-do="newcard"${st().ncBusy ? ' disabled' : ''} title="${esc(T('newcardTip', 'New card — opens a Claude tab: the agent asks what to do, studies the project and proposes a card'))}">+ ${esc(T('grp.newcard', 'Card'))}</button></div>`;
    const phases = list.map((/** @type {any} */ f) => phaseNarrow(f, b.view.phases[f.id], byId, st().folds.has(f.id) ? !!st().folds.get(f.id) : f.id === now)).join('');
    return `${msg}${chips}${phases}${none}<div class="tail">${materials(b)}${background(b)}${settings(b)}</div>`;
  };

  /** Chooses a phase in one column. The one that was open by itself stays open: only the person closes a phase. @param {string} id */
  const choose = (id) => {
    const { folds } = st();
    if (seen && seen !== id && !folds.has(seen)) folds.set(seen, true);
    picked = id;
  };
  /** Shows the group in the first phase that has it; the inbox when no phase has. @param {string} group */
  const jump = (group) => {
    const b = st().board;
    const f = b.phases.find((/** @type {any} */ x) => b.view.phases[x.id][group].length);
    if (!f) { kit.openInbox(); return; }
    choose(f.id);
    st().folds.set(f.id, true);
    kit.draw();
    const to = kit.body.querySelector(`.phase[data-phase="${f.id}"] .gh.${group}`);
    if (to) to.scrollIntoView({ block: 'start' });
  };
  /** The action of a row; a refusal is the line under the header of the phase. @param {HTMLElement} el */
  const act = async (el) => {
    const id = el.dataset.cid || '';
    const what = el.dataset.ract || '';
    if (what === 'open' || what === 'answer') { kit.openCard(id, what === 'answer'); return; }
    if (starting.has(id)) return;
    const box = /** @type {HTMLElement | null} */ (el.closest('.phase'));
    const phase = (box && box.dataset.phase) || '';
    starting.add(id);
    kit.note(phase, '');
    kit.draw();
    const r = await kit.api(what === 'go' ? 'show' : 'run', id);
    starting.delete(id);
    const bad = !r || r.error || (what === 'run' && !r.session);
    const why = (r && r.error) || '?';
    if (bad) kit.note(phase, `${id}: ${what === 'go' ? T('showFail', 'Not shown: {why}', { why }) : T('runFail', 'Not started: {why}', { why })}`);
    else if (what === 'run' && (r.skipped || r.warn)) kit.note(phase, `${id}: ${r.skipped ? T('runSkipped', 'Started, but {why}', { why: r.skipped }) : T('runNoStatus', 'The tab is open, but the status was not written: {why}', { why: r.warn })}`);
    if (bad) kit.log(`${id}: ${what === 'go' ? 'вкладка не показана' : 'не запущена'}: ${why}`);
    kit.draw();
  };
  /** A click on the board, before the handlers of window.js; true means it was here. @param {MouseEvent} ev */
  const click = (ev) => {
    const at = (/** @type {string} */ s) => /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest(s));
    const m = at('[data-menu]');
    if (m) {
      const [phase, kind] = [m.dataset.ph || '', m.dataset.menu || ''];
      menu = menu && menu.phase === phase && menu.kind === kind ? null : { phase, kind };
      kit.draw();
      return true;
    }
    if (menu) {
      // An item of the menu goes on to its handler, a click past the menu only closes it.
      const it = at('.mi');
      if (!it && at('.menu2')) return true;
      menu = null;
      if (!it) { kit.draw(); return true; }
      if (!it.dataset.ophase) setTimeout(kit.draw, 0);
      return false;
    }
    const a = at('[data-ract]');
    if (a) { void act(a); return true; }
    const p = at('[data-sphase]');
    if (p) {
      picked = p.dataset.sphase || '';
      kit.draw();
      const right = kit.body.querySelector('.rright');
      if (right) right.scrollTop = 0;
      return true;
    }
    const x = at('[data-part]');
    if (x) { parts.set(x.dataset.part || '', x.getAttribute('aria-expanded') !== 'true'); kit.draw(); return true; }
    const j = at('[data-jump]');
    if (j) { jump(j.dataset.jump || ''); return true; }
    const n = at('[data-do="newcard"]');
    if (n) { kit.newcard(); return true; }
    // A phase opened in one column is the chosen one in two columns too.
    const f = at('.ph.fold');
    if (f && f.getAttribute('data-fold')) choose(f.dataset.fold || '');
    return false;
  };
  /** Puts the board into the panel and keeps the scroll of its parts. @param {any} b */
  const paint = (b) => {
    const { body } = kit;
    const keep = ['.lscroll', '.rright'].map((s) => { const el = body.querySelector(s); return el ? el.scrollTop : 0; });
    body.classList.add('bv');
    body.classList.toggle('wide', wide);
    body.innerHTML = html(b);
    ['.lscroll', '.rright'].forEach((s, i) => { const el = body.querySelector(s); if (el && keep[i]) el.scrollTop = keep[i]; });
  };
  /** The width of the panel; true means the other layout has to be drawn. @param {number} w */
  const size = (w) => {
    if (!w || w >= RM_WIDE === wide) return false;
    wide = w >= RM_WIDE;
    return true;
  };
  return {
    paint, click, size,
    /** The board is not drawn: an empty project, an error. */
    off: () => kit.body.classList.remove('bv', 'wide'),
    /** Escape: true means a menu was open. */
    escape: () => { if (!menu) return false; menu = null; kit.draw(); return true; },
    /** The panel is opened anew: the current phase is looked for again. */
    fresh: () => { held = ''; menu = null; },
  };
}

roadmapView.css = `
  #plugin-roadmap-panel .rbody.bv { padding: 0; gap: 0; }
  #plugin-roadmap-panel .rbody.bv.wide { overflow: hidden; }
  #plugin-roadmap-panel .bv button { font: inherit; color: inherit; }
  #plugin-roadmap-panel .bv button:focus-visible { outline: 2px solid var(--focus, var(--rm-info)); outline-offset: -2px; }
  #plugin-roadmap-panel .bv > .ncnote, #plugin-roadmap-panel .bv > .box, #plugin-roadmap-panel .bv > .note { margin: 8px 12px 0; }
  #plugin-roadmap-panel .bv .rmsg { flex-shrink: 0; max-height: 40%; overflow: auto; padding: 8px 16px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
  #plugin-roadmap-panel .bv .rcols { flex: 1; min-height: 0; display: flex; }
  #plugin-roadmap-panel .bv .rleft { width: 290px; flex-shrink: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line, rgba(141,145,165,.14)); }
  #plugin-roadmap-panel .bv .lscroll { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; }
  #plugin-roadmap-panel .bv .rright { flex: 1; min-width: 0; overflow: auto; padding: 14px 20px 20px; }
  #plugin-roadmap-panel .bv .lh { display: flex; justify-content: space-between; padding: 14px 10px 6px; color: var(--muted); font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
  #plugin-roadmap-panel .bv .lh .mn { letter-spacing: 0; text-transform: none; }
  #plugin-roadmap-panel .bv .mr { width: 100%; min-height: 30px; box-sizing: border-box; display: flex; align-items: center; gap: 8px; padding: 4px 10px; border: 0; background: transparent; text-align: left; cursor: pointer; }
  #plugin-roadmap-panel .bv .mr:hover { background: var(--hover); }
  #plugin-roadmap-panel .bv .mt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #plugin-roadmap-panel .bv .mn { flex-shrink: 0; color: var(--muted); font-variant-numeric: tabular-nums; }
  #plugin-roadmap-panel .bv .mr.ask .mn, #plugin-roadmap-panel .bv .mr.warn .mn { color: var(--rm-warn); font-weight: 600; }
  #plugin-roadmap-panel .bv .pr { min-height: 34px; }
  #plugin-roadmap-panel .bv .pr.on { background: var(--raised, var(--hover)); font-weight: 600; }
  #plugin-roadmap-panel .bv .pr.fin .mt { color: var(--muted); }
  #plugin-roadmap-panel .bv .mk { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
  #plugin-roadmap-panel .bv .mk.wait, #plugin-roadmap-panel .bv .chip.wait i { background: var(--rm-warn); }
  #plugin-roadmap-panel .bv .mk.work, #plugin-roadmap-panel .bv .chip.work i { background: var(--rm-info); }
  #plugin-roadmap-panel .bv .mk.bad { width: auto; height: auto; color: var(--rm-warn); font-weight: 700; }
  #plugin-roadmap-panel .bv .use, #plugin-roadmap-panel .bv .asked { min-height: 0; border: 0; background: none; padding: 4px 10px; font-size: 11.5px; line-height: 16px; font-weight: 400; color: var(--muted); display: block; }
  #plugin-roadmap-panel .bv .use .uq { display: block; }
  #plugin-roadmap-panel .bv .lim { flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 0; padding: 6px 8px; border-top: 1px solid var(--line, rgba(141,145,165,.14)); font-size: 12px; }
  #plugin-roadmap-panel .bv .lim > .lm { display: flex; align-items: center; gap: 6px; padding: 4px 10px; margin: 0; }
  #plugin-roadmap-panel .bv .lim .lm .mn { color: var(--rm-ok); font-weight: 600; }
  #plugin-roadmap-panel .bv .lim .mr { font-size: 11.5px; }
  #plugin-roadmap-panel .bv .lim .sb { display: flex; flex-direction: column; gap: 6px; padding: 4px 10px 6px 28px; }
  #plugin-roadmap-panel .bv .bgw { margin-top: 10px; }
  #plugin-roadmap-panel .bv .bgw .bgl { padding: 2px 10px 6px 28px; }
  #plugin-roadmap-panel .bv .bgw .bgl-h { display: none; }

  #plugin-roadmap-panel .bv .ph { padding: 0; gap: 8px; flex-wrap: nowrap; white-space: normal; }
  #plugin-roadmap-panel .bv .ph.big { align-items: flex-start; padding-bottom: 10px; }
  #plugin-roadmap-panel .bv .ph .hh { flex: 1; min-width: 0; }
  #plugin-roadmap-panel .bv .ph.big .n { font-size: 16px; line-height: 22px; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
  #plugin-roadmap-panel .bv .ph.big .n:hover, #plugin-roadmap-panel .bv .fx[data-ophase]:hover { text-decoration: underline; }
  #plugin-roadmap-panel .bv .fx { color: var(--muted); font-size: 12px; line-height: 18px; }
  #plugin-roadmap-panel .bv .fx[data-ophase] { cursor: pointer; }
  #plugin-roadmap-panel .bv .go { position: relative; display: inline-flex; flex-shrink: 0; }
  #plugin-roadmap-panel .bv .gob { height: 30px; padding: 0 14px; border: 0; background: var(--button, var(--accent)); color: var(--button-fg, var(--on-accent, #fff)); font-weight: 600; white-space: nowrap; cursor: pointer; }
  #plugin-roadmap-panel .bv .gob:hover:not(:disabled) { filter: brightness(.9); }
  #plugin-roadmap-panel .bv .gob:disabled { background: var(--hover); color: var(--muted); cursor: default; }
  #plugin-roadmap-panel .bv .gob.arr { padding: 0 9px; border-left: 1px solid color-mix(in srgb, var(--button-fg, #000) 30%, transparent); }
  #plugin-roadmap-panel .bv .gob.dots { padding: 0 10px; background: transparent; color: var(--text); border: 1px solid var(--line, rgba(141,145,165,.2)); }
  #plugin-roadmap-panel .bv .gob.dots:hover:not(:disabled) { background: var(--hover); filter: none; }
  #plugin-roadmap-panel .bv .menu2 { position: absolute; z-index: 6; top: 34px; right: 0; width: 320px; padding: 4px; background: var(--menu, var(--bg)); border: 1px solid var(--line, rgba(141,145,165,.3)); box-shadow: 0 8px 24px rgba(0,0,0,.35); }
  #plugin-roadmap-panel .bv .mi { display: block; width: 100%; padding: 7px 10px; border: 0; background: transparent; text-align: left; white-space: normal; cursor: pointer; }
  #plugin-roadmap-panel .bv .mi b { display: block; font-weight: 600; }
  #plugin-roadmap-panel .bv .mi span { display: block; margin-top: 1px; color: var(--muted); font-size: 11.5px; line-height: 15px; font-weight: 400; }
  #plugin-roadmap-panel .bv .mi:hover:not(:disabled) { background: var(--hover); }
  #plugin-roadmap-panel .bv .mi:disabled { opacity: .5; cursor: default; }

  #plugin-roadmap-panel .bv .pbar { height: 6px; display: flex; gap: 2px; margin-bottom: 8px; }
  #plugin-roadmap-panel .bv .pbar i { flex: 1 1 0; min-width: 3px; background: var(--hover); }
  #plugin-roadmap-panel .bv .pbar i.done { background: var(--muted); }
  #plugin-roadmap-panel .bv .pbar i.wait { background: var(--rm-warn); }
  #plugin-roadmap-panel .bv .pbar i.work { background: var(--rm-info); }
  #plugin-roadmap-panel .bv .pbar i.ready { background: var(--rm-ok); }
  #plugin-roadmap-panel .bv .phase .why { padding: 0 0 6px; }
  #plugin-roadmap-panel .bv .phase .wnote { padding: 0 0 6px; }
  #plugin-roadmap-panel .bv .phase .wave { margin: 2px 0 6px; border-radius: 0; }

  #plugin-roadmap-panel .bv .gh { height: 28px; margin-top: 8px; display: flex; align-items: center; gap: 7px; padding: 0 12px; color: var(--muted); font-size: 11px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; white-space: nowrap; }
  #plugin-roadmap-panel .bv .gh i { width: 8px; height: 8px; box-sizing: border-box; border-radius: 50%; }
  #plugin-roadmap-panel .bv .gh.wait { color: var(--rm-warn); } #plugin-roadmap-panel .bv .gh.wait i { background: var(--rm-warn); }
  #plugin-roadmap-panel .bv .gh.work { color: var(--rm-info); } #plugin-roadmap-panel .bv .gh.work i { background: var(--rm-info); }
  #plugin-roadmap-panel .bv .gh.ready { color: var(--rm-ok); } #plugin-roadmap-panel .bv .gh.ready i { border: 2px solid var(--rm-ok); }
  #plugin-roadmap-panel .bv .gh.blocked i { display: none; }
  #plugin-roadmap-panel .bv .gh.done { cursor: pointer; }
  #plugin-roadmap-panel .bv .gh .ids { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 12px; font-weight: 400; letter-spacing: 0; text-transform: none; }

  #plugin-roadmap-panel .bv .grow-row { flex-wrap: nowrap; min-height: 34px; box-sizing: border-box; gap: 10px; padding: 0 12px 0 9px; border: 0; border-left: 3px solid transparent; border-bottom: 1px solid var(--line, rgba(141,145,165,.12)); cursor: default; }
  #plugin-roadmap-panel .bv .grow-row:hover { background: var(--hover); }
  #plugin-roadmap-panel .bv .grow-row.wait { border-left-color: var(--rm-warn); background: color-mix(in srgb, var(--rm-warn) 7%, transparent); }
  #plugin-roadmap-panel .bv .grow-row.work { border-left-color: var(--rm-info); }
  #plugin-roadmap-panel .bv .grow-row.ready { border-left-color: var(--rm-ok); }
  #plugin-roadmap-panel .bv .grow-row.blocked .tn { color: var(--muted); }
  #plugin-roadmap-panel .bv .grow-row.sel { background: color-mix(in srgb, var(--rm-info) 18%, transparent); box-shadow: none; }
  #plugin-roadmap-panel .bv .grow-row .num { min-width: 36px; }
  #plugin-roadmap-panel .bv .grow-row .tt { flex: 1; display: flex; gap: 10px; }
  #plugin-roadmap-panel .bv .grow-row .tn { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  #plugin-roadmap-panel .bv .grow-row .qs { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--rm-warn); }
  #plugin-roadmap-panel .bv .grow-row .unt { color: var(--rm-warn); font-size: 11.5px; flex-shrink: 0; }
  #plugin-roadmap-panel .bv .grow-row [data-crb] { flex: 0 1 auto; min-width: 48px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #plugin-roadmap-panel .bv .grow-row .by { width: 92px; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
  #plugin-roadmap-panel .bv .grow-row .why2 { width: 168px; flex-shrink: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
  #plugin-roadmap-panel .bv .grow-row.wait .why2, #plugin-roadmap-panel .bv .grow-row .why2.bad { color: var(--rm-warn); }
  #plugin-roadmap-panel .bv .grow-row.work .why2:not(.bad) { color: var(--rm-info); }
  #plugin-roadmap-panel .bv .grow-row .why2.why2.ck-bad { color: var(--rm-bad); }
  #plugin-roadmap-panel .bv .grow-row .why2.why2.ck-warn { color: var(--rm-warn); }
  #plugin-roadmap-panel .bv .grow-row .why2.why2.ck-quiet { color: var(--muted); }
  #plugin-roadmap-panel .bv .grow-row .ckm { flex-shrink: 0; font-size: 11.5px; color: var(--rm-warn); }
  #plugin-roadmap-panel .bv .grow-row .ckm.ck-bad { color: var(--rm-bad); }
  /* A mark is longer than the word "question": it gives up its end before the button leaves the panel. */
  #plugin-roadmap-panel .bv .grow-row .why2.ck-bad, #plugin-roadmap-panel .bv .grow-row .why2.ck-warn { flex-shrink: 1; min-width: 0; }
  #plugin-roadmap-panel .bv .grow-row .why2.says { width: auto; max-width: 40%; flex-shrink: 1; padding: 5px 0; white-space: normal; overflow-wrap: anywhere; line-height: 16px; color: var(--rm-warn); }
  #plugin-roadmap-panel .bv .grow-row .act { min-width: 88px; flex-shrink: 0; display: flex; justify-content: flex-end; }
  #plugin-roadmap-panel .bv .ra { height: 26px; padding: 0 10px; border: 1px solid var(--line, rgba(141,145,165,.25)); background: transparent; cursor: pointer; white-space: nowrap; }
  #plugin-roadmap-panel .bv .ra:hover:not(:disabled) { background: var(--raised, var(--hover)); }
  #plugin-roadmap-panel .bv .ra:disabled { opacity: .5; cursor: default; }
  #plugin-roadmap-panel .bv .ra.wait { border-color: var(--rm-warn); color: var(--rm-warn); font-weight: 600; }
  #plugin-roadmap-panel .bv .ra.work { border-color: transparent; color: var(--muted); }
  #plugin-roadmap-panel .bv .ra.ready { color: var(--rm-ok); }
  #plugin-roadmap-panel .bv .ra .sg { display: none; }

  #plugin-roadmap-panel .bv:not(.wide) .chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 12px; }
  #plugin-roadmap-panel .bv .chip { height: 26px; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; border: 1px solid var(--line, rgba(141,145,165,.25)); background: transparent; white-space: nowrap; cursor: pointer; }
  #plugin-roadmap-panel .bv .chip:hover { background: var(--hover); }
  #plugin-roadmap-panel .bv .chip i { width: 8px; height: 8px; border-radius: 50%; }
  #plugin-roadmap-panel .bv .chip.wait { border-color: var(--rm-warn); color: var(--rm-warn); font-weight: 600; }
  #plugin-roadmap-panel .bv .chip.work { color: var(--rm-info); }
  #plugin-roadmap-panel .bv:not(.wide) .phase { border-top: 1px solid var(--line, rgba(141,145,165,.14)); }
  #plugin-roadmap-panel .bv .ph.fold { min-height: 34px; padding: 0 12px; cursor: pointer; }
  #plugin-roadmap-panel .bv .ph.fold:hover { background: var(--hover); }
  #plugin-roadmap-panel .bv .ph.fold .n { font-weight: 400; white-space: nowrap; }
  #plugin-roadmap-panel .bv .phase.on > .ph.fold .n { font-weight: 600; }
  #plugin-roadmap-panel .bv .ph.sub { flex-direction: column; align-items: stretch; padding: 0 12px 8px; }
  #plugin-roadmap-panel .bv .ph.sub .gos { display: flex; justify-content: space-between; gap: 8px; }
  #plugin-roadmap-panel .bv .ph.sub .gos .go:first-child:not(:last-child) .menu2 { left: 0; right: auto; }
  #plugin-roadmap-panel .bv .ph.sub .gos .go:only-child { margin-left: auto; }
  #plugin-roadmap-panel .bv .ph.sub.one { flex-flow: row wrap; align-items: center; }
  #plugin-roadmap-panel .bv .ph.sub.one .fx { flex: 1 1 140px; }
  #plugin-roadmap-panel .bv .ph.sub.one .gos { margin-left: auto; }
  #plugin-roadmap-panel .bv:not(.wide) .pbar, #plugin-roadmap-panel .bv:not(.wide) .phase .why, #plugin-roadmap-panel .bv:not(.wide) .phase .wnote, #plugin-roadmap-panel .bv:not(.wide) .phase .wave { margin-left: 12px; margin-right: 12px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row { gap: 8px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .num { min-width: 30px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .tt { flex-direction: column; gap: 0; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .qs { flex: 0 0 auto; padding-bottom: 5px; font-size: 11.5px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .tn:not(:last-child) { padding-top: 5px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .by, #plugin-roadmap-panel .bv:not(.wide) .grow-row .why2 { width: auto; max-width: 128px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .why2.says { width: auto; max-width: 55%; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .by:empty, #plugin-roadmap-panel .bv:not(.wide) .grow-row .why2:empty { display: none; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row [data-crb] { max-width: 96px; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row.blocked .by { display: none; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .act { min-width: 0; }
  #plugin-roadmap-panel .bv:not(.wide) .grow-row .act:empty { display: none; }
  #plugin-roadmap-panel .bv:not(.wide) .ra.sgn .sg { display: inline; }
  #plugin-roadmap-panel .bv:not(.wide) .ra.sgn .wd, #plugin-roadmap-panel .bv:not(.wide) .grow-row .ckm .wd, #plugin-roadmap-panel .bv:not(.wide) .grow-row .unt .wd { display: none; }
  #plugin-roadmap-panel .bv .tail { border-top: 1px solid var(--line, rgba(141,145,165,.14)); padding: 0 2px; }
  #plugin-roadmap-panel:has(.bv:not(.wide):not([hidden])) .rh [data-act="newcard"] { display: none; }
  @container rmp (max-width: 399px) { #plugin-roadmap-panel .bv:not(.wide) .grow-row .by { display: none; } }
`;

/** @type {any} */ (window).kermachRoadmapView = roadmapView;
