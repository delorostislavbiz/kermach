// A question that the agent itself shows in its tab: trust of the folder, a permission, a menu at the start.
// Hooks do not tell of the questions before the first turn, the tab has no state then, so the question is read from the screen.
// The recorded screens are in test/fixtures/agent-screens. Antigravity has its own reader (agyAsks in main.js).
'use strict';

/** The hint of the keys, the last line of an open question. */
const HINT = /\b(enter|return)\b.{0,12}\b(confirm|continue|select|submit)\b|\besc\b.{0,4}\b(cancel|reject|exit|back)\b/i;
/** The last key named in a line: a narrow window breaks the hint after it. */
const LAST_KEY = /\b(?:enter|return|esc)\b(?!.*\b(?:enter|return|esc)\b).*$/i;
/** The option under the cursor. Claude numbers the options not in every question. */
const CURSOR = /^\s*[│|]?\s*[❯›]\s+\S/;
/** ">" is also the input field of other agents, so with a number only. */
const CURSOR_OLD = /^\s*[│|]?\s*>\s*\d+\.\s/;
/** A line of the frame: the input field lies between two of them, a question lies under one. */
const RULE = /^\s*[╭╰]?─{8,}/;
const TRUST = /(?:Do you )?trust (?:this folder|the (?:files|contents)[^?]{0,60})\?|Is this a project you (?:created|trust)[^?]{0,60}\?/i;
/** The options of the question about trust, of this and earlier versions. */
const TRUST_OPTION = /\b(trust|exit|quit)\b/i;
const PERM_START = /^\s*[│|]?\s*(Do you want to|Would you like to|Allow) /;
/** A command shown in the question. */
const COMMAND = /^\s*[│|]?\s*\$\s/;
/** A line that is a question in words. */
const ASKED = /^\s*[│|]?\s*\p{Lu}.*\?$/u;
/** The words of the question were not found: nothing else from the screen is shown instead. */
const UNREAD = '…';
/** How far above the options the question may begin. */
const ABOVE = 25;
/** An option may take two lines, a menu may have many options. */
const BELOW = 24;

const flat = (/** @type {string[]} */ ls) => ls.join(' ').replace(/[│|]/g, ' ').replace(/\s+/g, ' ').trim();

/** Whether the screen ends with the hint. Of two lines it is only when its last key is in one and the action in the other. @param {string[]} ls */
const hinted = (ls) => {
  const last = ls[ls.length - 1];
  if (HINT.test(last)) return true;
  const key = LAST_KEY.exec(ls[ls.length - 2]);
  return !!key && !HINT.test(key[0]) && HINT.test(`${key[0].trimEnd()} ${last.trimStart()}`);
};

/** Whether the tab is of an agent whose questions are known here. @param {any} kind */
const knows = (kind) => /^(agent:)?(claude|codex)$/.test(String(kind || ''));

/**
 * The open question at the bottom of the screen, or null. trust: only a person may answer; perm: a permission; menu: any other choice.
 * text is the question itself, without the command it is about: a command may hold a secret, and the text goes to other tabs and to Telegram.
 * @param {any} screen the plain text of the screen @param {any} kind the kind of the tab
 * @returns {{ kind: 'trust' | 'perm' | 'menu', text: string } | null}
 */
const askOnScreen = (screen, kind) => {
  if (!knows(kind)) return null;
  const ls = String(screen || '').split('\n').map((l) => l.trimEnd()).filter(Boolean);
  const end = ls.length - 1;
  // The hint is the last line. The same words higher are text of the conversation: the input field and the status line are under them.
  if (end < 1 || !hinted(ls)) return null;
  let at = -1;
  for (let i = end - 1; i >= Math.max(0, end - BELOW); i--) {
    if (RULE.test(ls[i])) break;
    if (CURSOR.test(ls[i]) || CURSOR_OLD.test(ls[i])) { at = i; break; }
  }
  if (at < 0) return null;
  let from = Math.max(0, at - ABOVE);
  let framed = false;
  for (let i = at - 1; i >= from; i--) if (RULE.test(ls[i])) { from = i + 1; framed = true; break; }
  const above = ls.slice(from, at);
  const trust = TRUST.exec(flat(above));
  if (trust && TRUST_OPTION.test(flat(ls.slice(at, end)))) return { kind: 'trust', text: trust[0] };
  for (let i = above.length - 1; i >= 0; i--) {
    if (!PERM_START.test(above[i])) continue;
    // The question may be wrapped by a narrow window, but it ends before the command.
    const cmd = above.findIndex((l, n) => n > i && COMMAND.test(l));
    const q = /^[^?]{4,200}\?/.exec(flat(above.slice(i, cmd < 0 ? undefined : cmd)));
    return { kind: 'perm', text: q ? q[0] : UNREAD };
  }
  const asked = above.filter((l) => ASKED.test(l)).pop();
  // The first line under the frame is the title. Without a frame it is any line of the conversation, so it is not taken.
  const title = framed && above[0] && !COMMAND.test(above[0]) ? above[0] : '';
  return { kind: 'menu', text: flat([asked || title]).slice(0, 200) || UNREAD };
};

/** The agent works right now: a screen that stands is a long step, not a stop. */
const BUSY = /esc to interrupt/i;

/**
 * The part of the poll of stuck cards that leads such a question. The mark askScr in the launch record: { kind, text, own };
 * own means that the status "waits for an answer" was written here and not by the state of the tab, so the check by the state
 * does not touch it until the question is gone from the screen. The mark is in the bag: it survives a reopened window.
 * @param {{ tr: (key: string, en: string, vars?: any) => string, log: (m: string) => void, runs: () => Record<string, any>,
 *   patchRuns: (ch: Record<string, any>) => any, writeStatus: (id: string, status: string) => { own: any }, asksOf: (c: any) => boolean,
 *   stalls: () => Record<string, any>, note: (id: string, sit: string, why: string, c: any, more: any) => boolean, clear: (id: string, how: string) => void,
 *   soon: () => void, show?: (sid: string) => Promise<any>, notify?: (o: any) => void,
 *   changed: () => void, again: () => void }} d soon: the lines about stuck cards go within seconds; again: the check by the states goes once more
 */
const watch = (d) => {
  /** A question seen in a tab that has a state: told only if the next poll sees it too, else the hook tells it. @type {Map<string, string>} */
  const seen = new Map();
  /** Tabs in "waiting" whose screen was read and has no known question: the check by the state tells of them. @type {Set<string>} */
  const looked = new Set();
  /** The hook tells what is asked for: the state is enough, the screen adds only the words. @param {any} t */
  const hooked = (t) => t.state === 'waiting' && !!t.hook && t.hook.event === 'PermissionRequest';
  /** The screen has nothing to say of this tab, or cannot be read. @param {any} t */
  const passed = (t) => {
    if (t.state !== 'waiting' || looked.has(t.sid)) return;
    looked.add(t.sid);
    d.again();
  };
  const cut = (/** @type {string} */ s) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);
  /** One notification to the person and one line to another tab. say: the line does not notify the person a second time, and the reminder says the same. */
  const say = (/** @type {string} */ id, /** @type {string} */ sit, /** @type {string} */ why, /** @type {any} */ c, /** @type {any} */ t) => {
    const now = Date.now();
    const text = sit === 'nostate' ? d.tr('roadmap.scrStands', '[Roadmap] {id} has stopped: {why}', { id, why })
      : d.tr('roadmap.askHuman', '[Roadmap] {id} is waiting for your answer: {why}', { id, why });
    if (!d.note(id, sit, why, c, { told: now, tgWarn: now, say: text })) return;
    d.soon();
    if (d.notify) d.notify({ sid: t.sid, state: 'waiting', text });
  };
  const whyOf = (/** @type {{ kind: string, text: string }} */ ask) => {
    const q = cut(ask.text);
    return ask.kind === 'trust' ? d.tr('roadmap.scrTrust', 'the agent asks about trust in the folder: «{q}» Only a person answers it, in the tab', { q })
      : ask.kind === 'perm' ? d.tr('roadmap.scrPerm', 'the agent asks for a permission: «{q}» The answer is given in its tab', { q })
        : d.tr('roadmap.scrMenu', 'the agent shows a choice: «{q}» The answer is given in its tab', { q });
  };
  /** The question is gone. @param {string} id @param {any} c @param {any} run */
  const gone = (id, c, run) => {
    const { askScr, ...rest } = run;
    try {
      const back = askScr.own && c.status === 'ждёт ответа' && !d.asksOf(c);
      d.patchRuns({ [id]: { ...rest, ...(askScr.own ? { told: '' } : {}), ...(back ? d.writeStatus(id, 'в работе').own : {}) } });
      if (back) d.log(`${id}: вопроса на экране больше нет — статус ждёт ответа → в работе`);
    } catch (e) { d.log(`${id}: статус «в работе» после вопроса на экране не записан: ${e instanceof Error ? e.message : e}`); return; }
    const s = d.stalls()[id];
    if (s && String(s.key).startsWith('scr:')) d.clear(id, 'на вопрос ответили');
    d.changed();
  };
  /**
   * One card, one poll. true: the tab stands on a question or has just left it, silence and errors are not judged.
   * @param {string} id @param {any} c @param {any} t @param {string} scr @param {boolean} limited the subscription limit is on the screen: its menu is not a question
   */
  const poll = (id, c, t, scr, limited) => {
    const run = d.runs()[id];
    if (!run) return false;
    const found = askOnScreen(scr, t.kind || run.kind);
    // A new menu in a tab that works or is done was opened by a person: not a question.
    const same = !!(found && run.askScr && run.askScr.text === found.text);
    const ask = found && (found.kind !== 'menu' || same || (!limited && (!t.state || t.state === 'waiting'))) ? found : null;
    if (!ask) {
      seen.delete(t.sid);
      passed(t);
      if (!run.askScr || !scr.trim()) return !!run.askScr;
      gone(id, c, run);
      return true;
    }
    if (same) return true;
    if (hooked(t) || (t.state === 'waiting' && c.status !== 'в работе' && !(run.askScr && run.askScr.own))) {
      // It is told of already; here only the words for the card.
      d.patchRuns({ [id]: { ...run, askScr: { ...ask, own: false } } });
      d.changed();
      return true;
    }
    if (t.state && t.state !== 'waiting' && seen.get(t.sid) !== ask.text) { seen.set(t.sid, ask.text); return false; }
    seen.delete(t.sid);
    const own = c.status === 'в работе' || !!(run.askScr && run.askScr.own);
    const rec = { ...run, askScr: { ...ask, own }, told: 'ждёт ответа' };
    // First the mark, then the status: without the mark the check by the state would take the status back.
    if (d.patchRuns({ [id]: rec }) === false) return true;
    if (c.status === 'в работе') {
      try { d.patchRuns({ [id]: { ...rec, ...d.writeStatus(id, 'ждёт ответа').own } }); } catch (e) {
        d.patchRuns({ [id]: run });
        d.log(`${id}: статус «ждёт ответа» по вопросу на экране не записан: ${e instanceof Error ? e.message : e}`);
        return true;
      }
      d.log(`${id}: статус в работе → ждёт ответа — вопрос на экране вкладки ${t.sid}: «${ask.text}»`);
    }
    say(id, `scr:${ask.kind}:${ask.text.slice(0, 80)}`, whyOf(ask), { ...c, status: 'ждёт ответа' }, t);
    // Without the focus: what a person types elsewhere must not get into the menu.
    if (ask.kind !== 'perm' && t.hidden && d.show) {
      d.show(t.sid).then((r) => {
        if (r && 'error' in r) { d.log(`${id}: вкладка ${t.sid} не показана: ${r.error}`); return; }
        const cur = d.runs()[id];
        if (cur && cur.sid === t.sid) d.patchRuns({ [id]: { ...cur, hidden: false } });
        d.changed();
      }, (e) => d.log(`${id}: вкладка ${t.sid} не показана: ${e instanceof Error ? e.message : e}`));
    }
    d.changed();
    return true;
  };
  /**
   * A tab without a state whose screen stands and is not a known question: the agent did not begin.
   * @param {string} id @param {any} c @param {any} t @param {string} scr @param {number} stands how long the screen is the same, ms
   * @param {{ start: number, quiet: number }} term start for agents that tell their state, quiet for the others
   */
  const still = (id, c, t, scr, stands, term) => {
    const limit = knows(t.kind) && !BUSY.test(scr) ? term.start : term.quiet;
    if (stands < limit) return;
    say(id, 'nostate', d.tr('roadmap.scrNoState', 'the agent gives no sign of work, and its screen does not change. Look at its tab', {}), c, t);
  };
  /**
   * The mark in the check of the statuses by the states of the tabs: { run, hold }. hold: the status is not touched.
   * @param {any} run @param {any} c @param {any} t
   */
  const check = (run, c, t) => {
    if (t && t.state !== 'waiting') looked.delete(t.sid);
    if (!run.askScr || !t) return { run, hold: false };
    if (run.askScr.own) {
      if (!hooked(t)) return { run, hold: c.status === 'ждёт ответа' };
      // A hook tells of a permission now: from here the state leads the status. Of another question nobody was told yet.
      const told = run.askScr.kind === 'perm' ? run.told : '';
      return { run: { ...run, told, askScr: { ...run.askScr, own: false } }, hold: false };
    }
    if (t.state !== 'working') return { run, hold: false };
    const { askScr: _a, ...rest } = run;
    return { run: rest, hold: false };
  };
  /**
   * A tab waits, and no hook said for what (Codex on its question about trust): the screen is read before anybody is told.
   * @param {any} c @param {any} t
   */
  const look = (c, t) => !!t && t.state === 'waiting' && !hooked(t) && knows(t.kind) && c.status === 'в работе' && !d.asksOf(c) && !looked.has(t.sid);
  return { poll, still, check, look, passed };
};

module.exports = { askOnScreen, knows, watch };
