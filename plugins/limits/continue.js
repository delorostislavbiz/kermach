// @ts-check
// The "Limits" plugin, t1727: after a subscription limit resets, the app itself writes "continue" to the agent, if the person turned the setting on.
// The model is Orca 1.4.253 (MIT): the text goes 15 s after the reset, a check every 10 s, 5 attempts with pauses of 1, 2, 4, 8 min, after a day only by hand, and a case can be canceled.
// In Orca this is only its own chat, while here the tabs are terminals, so the conditions are stricter: a foreign screen must not be hit with extra text or an extra Enter.
//
// Sending happens only when all conditions hold at once:
//   1) the limit line is in the bottom 15 non-empty lines of this very tab (grader.limitOf, the marks before the line are stripped, as in limitOfTab);
//   2) the tab has a state, and it is not working, not waiting, not exited;
//   3) the input field is recognized and empty (fieldOfAnsi from roadmap/main.js): null means there is no field or it is a menu, and a non-empty string means foreign text is there;
//   4) 15 s passed after the reset; 5) no more than a day passed; 6) the case is not canceled.
// A case is a project, a tab and a reset time. The time is computed once, when the line first appears: the line stays on the screen after the reset,
// and recomputing would move the reset to tomorrow. There is one case file per plugin, the per-project instances live in one process, and each edit is a synchronous read and write.
// The sent mark is written to the file BEFORE writing into the tab: if the file was not written, we do not send, otherwise after a restart a second message would go out.
// T1729_LIMIT_LINE substitutes only condition 1 for the real run t1729, since a limit cannot be triggered on purpose. It is read on every pass.
const fs = require('fs');
const path = require('path');
const i18n = (() => { try { return require('../../dist/main/i18n'); } catch { return null; } })();

const STEP_MS = 10000;
const AFTER_RESET_MS = 15000;
const DAY_MS = 24 * 3600 * 1000;
/** How long to keep cases whose line left the screen. While the line is on the screen, we do not delete the case: its mark "canceled", "expired" or "sent" stops a new one from being created. */
const KEEP_MS = 7 * DAY_MS;
/** The pauses between attempts after a write error, as in Orca: 5 attempts in total. */
const PAUSES_MS = [1, 2, 4, 8].map((m) => m * 60000);
const MAX_TRIES = PAUSES_MS.length + 1;
/** If the line is absent for this many passes in a row, it left the screen. A single miss happens during a screen redraw. */
const AWAY_PASSES = 3;
/** The same line in the same tab within this time after the reset is the previous case: a new limit with the same time of day comes no sooner than a day later. */
const RETURN_MS = 12 * 3600 * 1000;
const TEXT_MAX = 1000;
const FILE = 'continue-cases.json';
/** The pause before Enter by the line length, like tellEnterMs and TELL_DRAW_MS in roadmap/main.js (t1607, t1653). */
const enterPauseMs = (/** @type {string} */ text) => Math.min(3000, 150 + 3 * text.length);
const DRAW_MS = 1500;
const LIMIT_FILES = /** @type {Record<string, string>} */ ({ claude: 'claude-rate-limits.json', codex: 'codex-rate-limits.json' });

// t1881: the tab timer writes a given text to the agent every N minutes. It is stored in the same continueTabs record (the field timer: { on, min, text }),
// so moving to a new sid and deletion with a closed tab are shared with t1880. The countdown lives in the window's memory: if the deadline came but sending is not allowed,
// the next one is after a period, a missed one does not accumulate; after a window restart the countdown starts anew.
const TIMER_MIN = 5;
const TIMER_MAX = 99 * 60 + 59;
/** The length of a timer "minute". T1881_MINUTE_MS is for a probe only: a short period without waiting for minutes. It is read on every pass. */
const minuteMs = () => { const v = Number(process.env.T1881_MINUTE_MS); return v > 0 ? v : 60000; };
const LOAD_FLAG = 'СТОП-НАГРУЗКА.txt';
/** The period in minutes: at least 5, at most 99 h 59 min. @param {any} v */
const timerMinOf = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(TIMER_MAX, Math.max(TIMER_MIN, n)) : 60; };
/** The tab record's timer or null. @param {any} rec */
const timerOf = (rec) => {
  const t = rec && rec.timer;
  if (!t || typeof t !== 'object') return null;
  return { on: t.on === true, min: timerMinOf(t.min), text: cleanText(t.text) };
};

/**
 * t1730: Claude Code 2.1.319 itself continues 30-90 s after a limit reset (autoContinueAtUsageLimit, d723), while we write after 15-25 s, so there would be two "continue" messages.
 * The key true means Claude will continue by itself. The key false means it will not, and we write. If there is no key, whether it is on depends on a Claude flag not visible from outside:
 * then the screen decides, and the line "continuing automatically" means Claude will continue by itself. An unread file counts as "no key".
 * @param {string} [file] @returns {boolean | null} true is on, false is off, null is unknown
 */
function claudeAuto(file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(require('os').homedir(), '.claude'), 'settings.json')) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8')).autoContinueAtUsageLimit;
    return v === true ? true : v === false ? false : null;
  } catch { return null; }
}
/** The Claude line "Usage limit reached · continuing automatically ... · esc to cancel" or "Usage limit reset · Continuing automatically" in the bottom 15 non-empty lines. Matched without spaces, since a narrow tab breaks the line. @param {string} screen */
const selfLine = (screen) => /continuingautomatically/i.test(flat(String(screen || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-15).join('')));
/** Whether Claude will continue by itself in this tab. @param {boolean | null} auto @param {string} screen */
const claudeSelf = (auto, screen) => auto === true || (auto !== false && selfLine(screen));

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const txtOf = (/** @type {any} */ r) => (r && typeof r.text === 'string' ? r.text : null);
/** t1731: how many non-empty rows the block under the bottom marker ">", "❯", "›" of plain text has, up to an empty row or a frame. A menu has 2 or more, and a field with a hint has 1. @param {string} plain */
const menuRowsOf = (plain) => {
  const rows = String(plain || '').split(/\r?\n/).slice(-60);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!/^(\s*[│|]?\s*[>❯›])(\s|$)/.test(rows[i])) continue;
    let n = 1;
    for (let j = i + 1; j < rows.length; j++) {
      if (/^[\s─━╭╮╰╯┌┐└┘│|-]*$/.test(rows[j])) break;
      n++;
    }
    return n;
  }
  return 0;
};

/**
 * The setting text: one line. A line break in a terminal is Enter: it would send part of the text or confirm a foreign prompt. Control characters are removed for the same reason.
 * An empty text means the default text: there is no point in sending an empty line. @param {any} v
 */
const cleanText = (v) => String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, TEXT_MAX);
/** The default text in the program language. */
const defaultText = () => {
  const ru = 'Продолжай с того места, где остановился.';
  return i18n ? i18n.t('limits.continueDefault', 'Continue from where you left off.') : ru;
};
/** t1881: the default timer text. */
const defaultTimerText = () => {
  const ru = 'Как дела? Если работа не закончена — продолжай.';
  return i18n ? i18n.t('limits.timerDefault', ru) : ru;
};

/** Text without spaces: wrapping in a narrow tab breaks a line anywhere, even inside the time, and without spaces the break is not visible. @param {string} s */
const flat = (s) => String(s || '').replace(/\s+/g, '');
/** The reset time in text without spaces. Without minutes and without am/pm it is not a time: "resets 8 Nov" would give 8 hours. @param {string} s */
const timeIn = (s) => {
  const m = /(?:resets|tryagainat)(?:at)?(\d{1,2})(?::(\d{2}))?(am|pm)?/i.exec(s);
  return m && (m[2] || m[3]) ? m : null;
};

/**
 * The limit line identifier, one at any tab width: the text without spaces up to the end of the reset time. If there is no time, only its own row without spaces.
 * @param {string} line @param {string} row @returns {string}
 */
function idOf(line, row) {
  const s = flat(row);
  const m = timeIn(s);
  return (m ? s.slice(0, m.index + m[0].length) : flat(line)).toLowerCase();
}

/**
 * Whether this is the same limit line. If both have a time, only an exact match counts: another time means another limit. Otherwise one may be the start of the other, since a narrow tab cut the row.
 * @param {string} a @param {string} b
 */
function sameLimit(a, b) {
  if (a === b) return true;
  if (timeIn(a) && timeIn(b)) return false;
  return a.startsWith(b) || b.startsWith(a);
}

/** The time of day from a found reset time: minutes from midnight, -1 means not a time. @param {RegExpExecArray} m */
function minutesOf(m) {
  const hours = Number(m[1]);
  const minutes = Number(m[2] || 0);
  if (minutes > 59 || hours > (m[3] ? 12 : 23) || (m[3] && hours < 1)) return -1;
  let h = hours % (m[3] ? 12 : 24);
  if (m[3] && m[3].toLowerCase() === 'pm') h += 12;
  return h * 60 + minutes;
}

/**
 * Whether a line on the screen is the case's line. The line has a time while the case identifier has none (the line was first seen cut off, or the time was taken from the file):
 * we compare the time of day with the case's reset time, and for a case without a time it is another limit. Otherwise sameLimit compares the identifiers.
 * @param {any} c the case @param {{ id: string }} found
 */
function sameCase(c, found) {
  const own = c.id || idOf(c.line, c.line);
  const m = timeIn(found.id);
  if (m && !timeIn(own)) {
    if (!c.until) return false;
    const d = new Date(c.until);
    if (minutesOf(m) !== d.getHours() * 60 + d.getMinutes()) return false;
  }
  return sameLimit(own, found.id);
}

/**
 * The tab's limit line: the bottom 15 non-empty lines, with the marks before the line stripped. Bottom to top: a new line outranks an old one, while limitOf over the whole tail would return the upper one.
 * row also includes the following rows: in a narrow tab a 61-character line takes several rows. id is the identifier for comparison, see idOf. @param {string} screen @param {(t: string) => string} limitOf
 * @returns {{ line: string, row: string, id: string } | null}
 */
function lineOf(screen, limitOf) {
  const rows = String(screen || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-15);
  for (let i = rows.length - 1; i >= 0; i--) {
    const own = rows[i].replace(/^[^A-Za-z]+/, '');
    const line = limitOf(own);
    // We do not strip marks from the following rows: a wrapped time starts with digits, and a field mark before digits means it is not a time.
    if (line) {
      const row = [own, ...rows.slice(i + 1, i + 5)].join(' ');
      return { line, row, id: idOf(line, row) };
    }
  }
  return null;
}

/**
 * The reset time from a line: "resets 2:40am (Europe/Berlin)", "try again at 7:19 PM". We compare text without spaces, since the time may have been broken by wrapping.
 * If the time zone in parentheses right after the time does not match the computer's, we do not parse it, since the computed time would be wrong.
 * If the time of day has already passed: with first set, the screen is seen for the first time and "the reset already happened" cannot be told from "tomorrow", so the answer is 0; otherwise it is tomorrow.
 * @param {string} row @param {number} now @param {boolean} first @param {string} [zone] @returns {number} ms, 0 means the time was not parsed
 */
function resetAt(row, now, first, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const s = flat(row);
  const m = timeIn(s);
  if (!m) return 0;
  const z = /^\(([A-Za-z_]+(?:\/[A-Za-z_+-]+)+)\)/.exec(s.slice(m.index + m[0].length));
  if (z && z[1].toLowerCase() !== String(zone).toLowerCase()) return 0;
  const day = minutesOf(m);
  if (day < 0) return 0;
  const d = new Date(now);
  d.setHours(Math.floor(day / 60), day % 60, 0, 0);
  if (d.getTime() > now) return d.getTime();
  if (first) return 0;
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

/**
 * The reset from this agent's limits file: only a window at 100% with the reset ahead. The file is shared by all tabs, so without its own line on the screen it is no basis.
 * @param {string} dataDir @param {string} kind @param {number} now @returns {number} ms or 0
 */
function fileReset(dataDir, kind, now) {
  const name = LIMIT_FILES[kind];
  if (!name) return 0;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
    let best = 0;
    for (const w of Object.values((j && j.rate_limits) || {})) {
      const at = Number(/** @type {any} */ (w) && /** @type {any} */ (w).resets_at) * 1000;
      if (Number(/** @type {any} */ (w) && /** @type {any} */ (w).used_percentage) >= 100 && at > now && at > best) best = at;
    }
    return best;
  } catch { return 0; }
}

/**
 * @param {any} ctx the plugin context (plugin-bridge.js)
 * @param {{ now?: () => number, manual?: boolean }} [opts] now is the clock, manual means no timer: a check calls the pass
 */
function make(ctx, opts = {}) {
  const autoNow = () => claudeAuto(opts.claudeSettings);
  const clock = opts.now || (() => Date.now());
  const file = path.join(ctx.dataDir, FILE);
  const projectId = ctx.project.id;
  const limitsDir = path.resolve(ctx.dataDir, '..', '..');
  let stopped = false;
  let busy = false;
  /** @type {any} */
  let timer = null;
  /** Tabs whose screen was already seen with the setting on: a first look cannot tell an old line from a new one. */
  const seen = new Set();
  /** For how many passes in a row the case's line is absent from the screen. @type {Map<string, number>} */
  const missing = new Map();
  /** The tab's last known state and when it began to work: the person or the agent continued by themselves. @type {Map<string, string>} */
  const lastState = new Map();
  /** @type {Map<string, number>} */
  const startedAt = new Map();
  /** What is already written to the journal: one line per reason, not every 10 s. @type {Set<string>} */
  const said = new Set();
  const once = (/** @type {string} */ m) => { if (!said.has(m)) { said.add(m); ctx.log(m); } };

  /** The cases from the file. null means the file exists but was not read: marks may be in it, so "no cases" cannot be answered. @returns {Record<string, any> | null} */
  const read = () => {
    let s;
    try { s = fs.readFileSync(file, 'utf8'); } catch (e) {
      if (/** @type {any} */ (e).code === 'ENOENT') return {};
      once(`продолжение после лимита: файл случаев не читается: ${e}`);
      return null;
    }
    try {
      const j = JSON.parse(s);
      return j && typeof j.cases === 'object' && j.cases ? j.cases : {};
    } catch {
      // A corrupted file is set aside so the person can look at it. New lines with a past time will not be sent without a file anyway.
      try { fs.renameSync(file, `${file}.bad`); } catch (e) {
        // If it could not be set aside, we do not write over it: we will sort it out on the next pass.
        once(`продолжение после лимита: файл случаев битый, отложить не вышло: ${e}`);
        return null;
      }
      ctx.log(`продолжение после лимита: файл случаев битый, отложен как ${FILE}.bad`);
      return {};
    }
  };
  /** For display and search, where an unread file means "nothing found". @returns {Record<string, any>} */
  const load = () => read() || {};
  /** Read, fix, write. The write goes through a new file, so an interruption does not leave half. If the file was not read or fn returned false, there is nothing to write. @param {(all: Record<string, any>) => any} fn @returns {boolean} written */
  const change = (fn) => {
    const all = read();
    if (!all || fn(all) === false) return false;
    const now = clock();
    for (const [k, c] of Object.entries(all)) if (c.gone && now - Number(c.until || c.firstSeen || 0) > KEEP_MS) delete all[k];
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, cases: all }, null, 1));
      fs.renameSync(tmp, file);
      return true;
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch { /* nothing to remove */ }
      once(`продолжение после лимита: файл случаев не записан: ${e}`);
      return false;
    }
  };
  /** @param {string} key @param {Record<string, any>} fields */
  const patch = (key, fields) => change((all) => { if (!all[key]) return false; Object.assign(all[key], fields); return true; });

  const bag = () => { try { return ctx.settings.get() || {}; } catch { return {}; } };
  /**
   * t1880: a tab's own setting is continueTabs["project|tab"] = { on?: boolean, text?: string }. The plugin bag is shared by all projects, so the key includes the project.
   * Without the on field, the shared switch applies; an empty text means the shared text. Without a record, the tab is entirely on the shared setting.
   * @returns {Record<string, { on?: boolean, text?: string }>} records of this project only, the key is the tab
   */
  const ownTabs = () => {
    const all = bag().continueTabs;
    /** @type {Record<string, any>} */
    const out = {};
    if (all && typeof all === 'object') for (const [k, v] of Object.entries(all)) if (k.startsWith(`${projectId}|`) && v && typeof v === 'object') out[k.slice(projectId.length + 1)] = v;
    return out;
  };
  const settingsNow = () => {
    const s = bag();
    return { on: s.continueOn === true, text: typeof s.continueText === 'string' ? s.continueText : '', tabs: ownTabs() };
  };
  /** Whether it is on and which text the tab has: its own, otherwise the shared one, otherwise the default text. @param {ReturnType<typeof settingsNow>} set @param {string} sid */
  const tabSet = (set, sid) => {
    const own = set.tabs[sid] || {};
    return { on: typeof own.on === 'boolean' ? own.on : set.on, text: cleanText(own.text) || cleanText(set.text) || defaultText() };
  };
  /** The last list of this project's Claude and Codex tabs: the window gets rows for its own settings. @type {{ sid: string, kind: string, title: string, conv: string, ownTitle: string }[]} */
  let tabsKnown = [];
  /** For how many passes in a row a tab with its own setting is neither among the live ones nor among those awaiting restoration. @type {Map<string, number>} */
  const tabGone = new Map();
  /** t1881: the deadline of the timer's next message per tab; sig is the period, and when it changes the countdown restarts. @type {Map<string, { at: number, sig: string }>} */
  const timerNext = new Map();
  /** @param {any} r the ctx.terminals() answer */
  const remember = (r) => {
    if (!r || !Array.isArray(r.tabs)) return;
    tabsKnown = r.tabs.filter((/** @type {any} */ t) => LIMIT_FILES[t.kind] && t.alive !== false).map((/** @type {any} */ t) => ({ sid: String(t.sid), kind: t.kind, title: t.title || '', ...looks(t) }));
    for (const t of tabsKnown) seenLive.add(t.sid);
  };
  /** t1886: tabs this instance has seen alive; after an app restart it holds no old sids. @type {Set<string>} */
  const seenLive = new Set();
  /** t1886: tabs closed by hand: their record is deleted and does not move. @type {Set<string>} */
  const closedTabs = new Set();
  /**
   * The sids from the project's tabs file (src/main/tabs.js, read-only): closing by hand removes the record at once, and revive replaces it with a new sid.
   * If the file was not read or the module is absent, the result is null: we do not decide on closure by it. @returns {Set<string> | null}
   */
  const savedSids = () => {
    try {
      const tabsFile = require('../../dist/main/tabs');
      return new Set(tabsFile.load(limitsDir, projectId, ctx.log).tabs.map((/** @type {any} */ t) => String(t.sid)));
    } catch { return null; }
  };
  /**
   * The tab's permanent identifiers: the conversation number and the title given at opening. Raising tabs after a daemon restart (terminals.js revive)
   * gives the tab a new sid but carries these identifiers over: the record moves to the new sid by them. @param {any} t a tab from ctx.terminals()
   */
  const looks = (t) => ({ conv: String((t && (t.claudeSessionId || t.codexSessionId || t.resumeId)) || ''), ownTitle: String((t && t.ownTitle) || '') });
  /**
   * t1880, round 2: records whose tab is gone move to a live tab without its own record: the one that the core names (moved), or one with
   * the same conversation number, and without a number, the only tab of the same kind with the same opening title. It returns how many moved. @param {any} r
   */
  const moveRevived = (r) => {
    const was = bag();
    const all = { ...(was.continueTabs || {}) };
    const mine = ownTabs();
    const live = r.tabs.filter((/** @type {any} */ t) => LIMIT_FILES[t.kind] && t.alive !== false && !mine[String(t.sid)]);
    const have = new Set(r.tabs.map((/** @type {any} */ t) => String(t.sid)));
    const waiting = new Set(Array.isArray(r.waiting) ? r.waiting.map(String) : []);
    const saved = savedSids();
    /** The sid a tab has now, when the core has started it again. @param {string} sid */
    const nowOf = (sid) => (r.moved && typeof r.moved === 'object' && Object.hasOwn(r.moved, sid) ? String(r.moved[sid]) : '');
    const moved = [];
    const closed = [];
    for (const [sid, v] of Object.entries(mine)) {
      const now = nowOf(sid);
      if (have.has(sid) || !v || (!v.kind && !now)) continue;
      // A tab without a conversation number (a fresh Codex) has nothing else to be known by, and would be taken for a closed one below.
      let to = now ? live.filter((/** @type {any} */ t) => String(t.sid) === now) : [];
      // t1886: the same conversation number is the same conversation raised again (revive takes the previous number), so the move is always safe.
      if (!to.length && v.conv) to = live.filter((/** @type {any} */ t) => looks(t).conv === v.conv);
      // This instance saw the tab alive, and now it is neither among the live ones, nor in waiting, nor in the tabs file, so it was closed by hand
      // (term:close removes the record from the file at once, src/main/tabs.js remove). The record is deleted now and does not move anywhere:
      // a new tab of the same kind gets the same title (freeTitle) and would otherwise take someone else's "continue" and timer.
      // If the daemon crashed while the window was open, the record stays in the file until the restore, and such a tab does not count as closed.
      if (!to.length && seenLive.has(sid) && !waiting.has(sid) && saved && !saved.has(sid)) closedTabs.add(sid);
      if (closedTabs.has(sid)) { delete all[`${projectId}|${sid}`]; tabGone.delete(sid); timerNext.delete(sid); closed.push(sid); continue; }
      // If the number did not match or is absent (a fresh Codex; a Claude whose conversation was not found, which revive starts anew), match by title, and only from a tab
      // being raised again: it is in waiting or in the tabs file, or this instance did not see it alive (the window was opened after an app restart,
      // and revive already replaced it in the file).
      const revivable = waiting.has(sid) || (saved ? saved.has(sid) : false) || !seenLive.has(sid);
      if (!to.length && v.ownTitle && revivable) to = live.filter((/** @type {any} */ t) => t.kind === v.kind && looks(t).ownTitle === v.ownTitle);
      if (to.length !== 1) continue;
      const nsid = String(to[0].sid);
      delete all[`${projectId}|${sid}`];
      all[`${projectId}|${nsid}`] = { ...v, ...looks(to[0]) };
      live.splice(live.indexOf(to[0]), 1);
      tabGone.delete(sid);
      moved.push(`${sid} → ${nsid}`);
    }
    if (!moved.length && !closed.length) return 0;
    ctx.settings.set({ ...was, continueTabs: all });
    if (closed.length) ctx.log(`продолжение после лимита: вкладка закрыта, её своя настройка удалена: ${closed.join(', ')}`);
    if (moved.length) ctx.log(`продолжение после лимита: вкладка запущена заново с новым номером, своя настройка перенесена: ${moved.join(', ')}`);
    return moved.length + closed.length;
  };
  /**
   * A tab's own setting leaves together with the closed tab. If the tab is absent for 3 passes in a row from both the live ones and waiting (saved, not yet raised after an app restart), we delete the record.
   * Three passes is like AWAY_PASSES: one empty list happens while the daemon is starting. @param {any} r
   */
  const dropClosed = (r) => {
    if (!r || !Array.isArray(r.tabs)) return;
    moveRevived(r);
    const have = new Set([...r.tabs.map((/** @type {any} */ t) => String(t.sid)), ...(Array.isArray(r.waiting) ? r.waiting.map(String) : [])]);
    const drop = [];
    for (const sid of Object.keys(ownTabs())) {
      if (have.has(sid)) { tabGone.delete(sid); continue; }
      const n = (tabGone.get(sid) || 0) + 1;
      tabGone.set(sid, n);
      if (n >= AWAY_PASSES) drop.push(sid);
    }
    if (!drop.length) return;
    const was = bag();
    const tabs = { ...(was.continueTabs || {}) };
    for (const sid of drop) { delete tabs[`${projectId}|${sid}`]; tabGone.delete(sid); }
    ctx.settings.set({ ...was, continueTabs: tabs });
    ctx.log(`продолжение после лимита: вкладка закрыта, её своя настройка удалена: ${drop.join(', ')}`);
  };

  /** What to show the window: only this app and this project; if the line left the screen or the tab is off, we do not show the case. */
  const view = () => {
    const s = settingsNow();
    const anyOn = s.on || Object.values(s.tabs).some((t) => t.on === true);
    const all = anyOn ? load() : {};
    const cases = Object.entries(all)
      .filter(([, c]) => c.project === projectId && (c.status === 'wait' || c.status === 'noTime') && !c.away && tabSet(s, c.sid).on)
      .map(([key, c]) => ({ key, sid: c.sid, title: c.title || c.sid, at: c.until ? Math.max(c.until + AFTER_RESET_MS, Number(c.nextTry) || 0) : 0, tries: c.tries || 0, line: c.line, status: c.status }));
    const tabs = tabsKnown.map((t) => {
      const own = s.tabs[t.sid] || {};
      const tm = timerOf(own);
      const nx = timerNext.get(t.sid);
      return { ...t, on: typeof own.on === 'boolean' ? own.on : null, text: cleanText(own.text), timer: tm ? { ...tm, next: tm.on && nx ? nx.at : 0 } : null };
    });
    const onTabs = tabsKnown.filter((t) => tabSet(s, t.sid).on).length;
    const timerTabs = tabsKnown.filter((t) => { const tm = timerOf(s.tabs[t.sid]); return !!(tm && tm.on); }).length;
    return { on: s.on, text: s.text, defaultText: defaultText(), timerDefault: defaultTimerText(), timerMin: TIMER_MIN, cases, claudeSelf: autoNow() === true, tabs, onTabs, timerTabs };
  };
  const tell = () => { try { ctx.send('continue', view()); } catch { /* the window is closed */ } };

  /** A new case: the time is computed here once. If the file was not read or not written, the result is null and there is no case. @param {any} tab @param {{ line: string, row: string, id: string }} found @param {boolean} first @param {number} now */
  const openCase = (tab, found, first, now) => {
    const stored = read();
    if (!stored) return null;
    // The same line came back to the screen soon after the reset (a redraw, scrolling): this is the old case. Otherwise the elapsed time would move the message to tomorrow.
    // For a line without a time, the countdown is from the first look: its reset was even earlier. It is again "without a time" itself: the person sees it in the list, and the 100% file may still give a time.
    const recent = (/** @type {any} */ c) => (c.until ? now - c.until >= 0 && now - c.until < RETURN_MS : now - Number(c.firstSeen || 0) < RETURN_MS);
    const back = Object.values(stored).filter((c) => c.project === projectId && c.sid === tab.sid && c.gone && sameCase(c, found) && recent(c)).sort((a, b) => Number(b.firstSeen || 0) - Number(a.firstSeen || 0))[0];
    if (back) {
      const fields = { gone: false, away: false, ...(!back.until && back.status === 'gone' ? { status: 'noTime' } : {}) };
      patch(back.key, fields);
      missing.delete(back.key);
      if (fields.status) tell();
      return { ...back, ...fields };
    }
    const until = resetAt(found.row, now, first) || fileReset(limitsDir, tab.kind, now);
    const key = `${projectId}|${tab.sid}|${until || `?${found.line}`}`;
    const made = { key, project: projectId, sid: tab.sid, kind: tab.kind, title: tab.title || '', line: found.line, id: found.id, until, status: until ? 'wait' : 'noTime', tries: 0, nextTry: 0, firstSeen: now };
    /** @type {any} */
    let taken = null;
    const saved = change((all) => {
      // The same reset of this tab is already recorded: the previous case stays, and there will be no second message.
      if (all[key] && !all[key].gone) { Object.assign(all[key], { line: found.line, id: found.id, away: false }); taken = all[key]; return true; }
      all[key] = made;
      return true;
    });
    if (!saved) return null;
    if (taken) return taken;
    if (until) ctx.log(`продолжение после лимита: вкладка ${tab.sid}: лимит, сообщение после ${new Date(until + AFTER_RESET_MS).toISOString()}`);
    else ctx.log(`продолжение после лимита: вкладка ${tab.sid}: лимит без понятного времени сброса, сообщение само не уйдёт: ${found.line}`);
    tell();
    return made;
  };

  /** Write the text and, if allowed, Enter. @param {any} c @param {string} text */
  async function send(c, text) {
    const key = c.key;
    // The mark goes before the write. If the file was not written or the case is already canceled, we do not send.
    let allowed = false;
    const saved = change((all) => {
      const x = all[key];
      if (!x || x.status !== 'wait') return false;
      allowed = true;
      x.status = 'sending';
      x.tries = (x.tries || 0) + 1;
      x.sendAt = clock();
      return true;
    });
    if (!saved || !allowed) return;
    const tries = (c.tries || 0) + 1;
    /** @type {any} */
    let r;
    try { r = await ctx.writeTab(c.sid, text); }
    catch (e) {
      // It is unclear whether it arrived, so we do not repeat.
      patch(key, { status: 'sent', enter: 'no' });
      ctx.log(`продолжение после лимита: вкладка ${c.sid}: сбой при записи, дошло ли, неясно, повтора не будет: ${e}`);
      tell();
      return;
    }
    if (r && r.unsure) {
      // t2020: the daemon did not answer the write in time (t1999), and the text might have gone into the tab. As with the failure above: a repeat would give the agent the text a second time.
      patch(key, { status: 'sent', enter: 'no' });
      ctx.log(`продолжение после лимита: вкладка ${c.sid}: демон не ответил на запись, дошло ли, неясно, повтора не будет: ${r.error}`);
      tell();
      return;
    }
    if (!r || r.error) {
      const why = (r && r.error) || 'нет ответа';
      if (tries >= MAX_TRIES) {
        patch(key, { status: 'failed', nextTry: 0 });
        ctx.log(`продолжение после лимита: вкладка ${c.sid}: текст не записан, попытка ${tries} из ${MAX_TRIES}, больше не пробую: ${why}`);
      } else {
        const pause = PAUSES_MS[tries - 1];
        patch(key, { status: 'wait', nextTry: clock() + pause });
        ctx.log(`продолжение после лимита: вкладка ${c.sid}: текст не записан, попытка ${tries} из ${MAX_TRIES}, следующая через ${pause / 60000} мин: ${why}`);
      }
      tell();
      return;
    }
    patch(key, { status: 'sent', enter: 'wait', sentAt: clock() });
    tell();
    const why = await pressEnter(c.sid, text);
    patch(key, { enter: why ? 'no' : 'yes' });
    if (why) ctx.log(`продолжение после лимита: вкладка ${c.sid} (${c.title || 'без имени'}): текст в поле, Enter не нажат: ${why}`);
    else ctx.log(`продолжение после лимита: отправлено во вкладку ${c.sid} (${c.title || 'без имени'}): «${text}»`);
  }

  /** Enter only when the field holds exactly our text and no prompt opened during the pause. The answer is why it was not pressed, or ''. @param {string} sid @param {string} text */
  async function pressEnter(sid, text) {
    const { enterStateOf } = require('../roadmap/main');
    await sleep(enterPauseMs(text));
    const start = Date.now();
    for (;;) {
      if (stopped) return 'окно закрыто';
      /** @type {any} */
      let tabs;
      try { tabs = await ctx.terminals(); } catch { return 'список вкладок не получен'; }
      const tab = ((tabs && tabs.tabs) || []).find((/** @type {any} */ t) => t.sid === sid);
      if (!tab) return 'вкладки уже нет';
      if (tab.state === 'waiting') return 'за паузу открылся запрос разрешения';
      /** @type {any} */
      let screen = null;
      try { screen = txtOf(await ctx.readTab(sid, 'ansi')); } catch { /* handled below */ }
      if (screen === null) return 'экран не прочитан';
      const st = enterStateOf(screen, text);
      if (st === 'clean') {
        /** @type {any} */
        let r;
        try { r = await ctx.writeTab(sid, '\r'); } catch (e) { return `Enter не записан: ${e}`; }
        return r && r.error ? `Enter не записан: ${r.error}` : '';
      }
      if (st !== 'draw') return `поле показало не наш текст (${st})`;
      if (Date.now() - start >= DRAW_MS) return 'текст в поле так и не дорисовался';
      await sleep(100);
    }
  }

  /** The field is empty and recognized. On the screen with colors gray hints are cut off; plain text is needed for the menu: a colored "❯ 3. No" reads as empty with colors. @param {string} sid @param {string} plain */
  async function fieldIsEmpty(sid, plain) {
    const { fieldOfAnsi } = require('../roadmap/main');
    const ansi = txtOf(await ctx.readTab(sid, 'ansi'));
    if (ansi === null || !ansi.includes('\x1b[')) return 'экран с цветами не прочитан';
    const f = fieldOfAnsi(ansi);
    if (f === null) return 'поле ввода не распознано';
    if (f !== '') return 'в поле есть текст';
    if (fieldOfAnsi(plain) === null) return 'на экране меню выбора';
    // t1731: a menu without numbers, with all items colored or gray, reads as empty by colors but not as plain text.
    // The gray hint of an empty field is one row, while a menu has another row of items under the marker.
    if (fieldOfAnsi(plain) !== '' && menuRowsOf(plain) >= 2) return 'на экране меню выбора';
    return '';
  }

  /** One case of one tab. The answer true means a write to the tab happened. @param {any} tab @param {any} c @param {string} screen @param {number} now @param {string} text */
  async function step(tab, c, screen, now, text) {
    if (c.status === 'noTime') {
      const at = fileReset(limitsDir, tab.kind, now);
      if (!at) return false;
      const key = `${projectId}|${tab.sid}|${at}`;
      let exists = false;
      if (!change((all) => { exists = !!all[key]; delete all[c.key]; if (!exists) all[key] = { ...c, key, until: at, status: 'wait' }; return true; })) return false;
      tell();
      ctx.log(`продолжение после лимита: вкладка ${tab.sid}: время сброса взято из файла лимитов, сообщение после ${new Date(at + AFTER_RESET_MS).toISOString()}`);
      return false;
    }
    if (c.status !== 'wait' || now < c.until) return false;
    if (now - c.until > DAY_MS) {
      patch(c.key, { status: 'expired' });
      ctx.log(`продолжение после лимита: вкладка ${tab.sid}: с момента сброса прошло больше суток, сообщение само не уйдёт`);
      tell();
      return false;
    }
    if ((startedAt.get(tab.sid) || 0) >= c.until) {
      // The tab started to work after the reset: the person continued by themselves. The line is still on the screen, but a second message would be superfluous.
      patch(c.key, { status: 'skipped' });
      ctx.log(`продолжение после лимита: вкладка ${tab.sid}: агент снова работает после сброса, сообщение не нужно`);
      tell();
      return false;
    }
    if (now < c.until + AFTER_RESET_MS || (c.nextTry || 0) > now) return false;
    if (!tab.state || tab.state === 'working' || tab.state === 'waiting' || tab.state === 'exited') return false;
    const notReady = await fieldIsEmpty(tab.sid, screen);
    if (notReady) { once(`продолжение после лимита: вкладка ${tab.sid}: сообщение ждёт: ${notReady}`); return false; }
    // A fresh look right before the write: a prompt could have opened while the screen was being read.
    const again = await ctx.terminals();
    const t = ((again && again.tabs) || []).find((/** @type {any} */ x) => x.sid === tab.sid);
    if (!t || !t.state || t.state === 'working' || t.state === 'waiting' || t.state === 'exited') return false;
    await send(c, text);
    return true;
  }

  /**
   * t1881: why the timer is not writing to the tab now, or ''. The load flag in the project folder; the tab is asleep (the daemon gives pid 0, t1751);
   * the agent is working, waiting for an answer to a permission prompt, or asked a question as text (reply.ask, t1483); the field is not empty or a menu is on the screen.
   * @param {any} tab
   */
  async function timerBlock(tab) {
    const dir = ctx.project && ctx.project.path;
    if (dir && fs.existsSync(path.join(dir, LOAD_FLAG))) return `флаг нагрузки (${LOAD_FLAG})`;
    if (tab.pid === 0) return 'вкладка спит';
    if (!tab.state || tab.state === 'exited') return 'агент не запущен';
    if (tab.state === 'working') return 'агент работает';
    if (tab.state === 'waiting') return 'агент ждёт ответа на запрос';
    if (tab.reply && tab.reply.ask) return 'агент задал вопрос и ждёт ответа';
    const plain = txtOf(await ctx.readTab(tab.sid, 'text'));
    if (plain === null) return 'экран не прочитан';
    const field = await fieldIsEmpty(tab.sid, plain);
    if (field) return field;
    // A fresh look right before the write: the agent could have started work or opened a prompt while the screen was being read.
    const again = await ctx.terminals();
    const t = ((again && again.tabs) || []).find((/** @type {any} */ x) => x.sid === tab.sid);
    if (!t || t.pid === 0 || !t.state || t.state === 'working' || t.state === 'waiting' || t.state === 'exited' || (t.reply && t.reply.ask)) return 'состояние вкладки сменилось';
    return '';
  }

  /** A timer step of one tab. The answer true means a write to the tab happened. @param {any} tab @param {ReturnType<typeof timerOf>} tm @param {number} now */
  async function timerStep(tab, tm, now) {
    const sid = String(tab.sid);
    if (!tm || !tm.on) { timerNext.delete(sid); return false; }
    const period = tm.min * minuteMs();
    const sig = `${tm.min}|${period}`;
    const nx = timerNext.get(sid);
    if (!nx || nx.sig !== sig) { timerNext.set(sid, { at: now + period, sig }); return false; }
    if (now < nx.at) return false;
    // The deadline came: the next one is a period after this minute, whether we sent or not. A missed one does not accumulate.
    nx.at = now + period;
    const why = await timerBlock(tab);
    if (why) { ctx.log(`таймер вкладки ${sid}: сообщение пропущено, следующее через ${tm.min} мин: ${why}`); tell(); return false; }
    // t1886: the setting was taken at the start of the pass while the screen read waits. The person could have turned off the timer or closed the tab meanwhile, so we re-read before writing.
    const nowTm = stopped ? null : timerOf(settingsNow().tabs[sid]);
    if (!nowTm || !nowTm.on) { timerNext.delete(sid); ctx.log(`таймер вкладки ${sid}: выключен во время прохода, сообщение не отправлено`); return false; }
    const text = nowTm.text || defaultTimerText();
    /** @type {any} */
    let r;
    try { r = await ctx.writeTab(sid, text); } catch (e) { ctx.log(`таймер вкладки ${sid}: текст не записан: ${e}`); return true; }
    // t2021: the daemon did not answer the write in time (t1999), and the text might have gone. As in the catch above: a write happened, no other text goes into the tab in this pass, and we do not press Enter.
    if (r && r.unsure) { ctx.log(`таймер вкладки ${sid}: демон не ответил на запись, дошёл ли текст, неясно; Enter не нажат, следующее через ${nowTm.min} мин: ${r.error}`); tell(); return true; }
    if (!r || r.error) { ctx.log(`таймер вкладки ${sid}: текст не записан: ${(r && r.error) || 'нет ответа'}`); return false; }
    const enter = await pressEnter(sid, text);
    if (enter) ctx.log(`таймер вкладки ${sid} (${tab.title || 'без имени'}): текст в поле, Enter не нажат: ${enter}`);
    else ctx.log(`таймер вкладки ${sid} (${tab.title || 'без имени'}): отправлено «${text}»`);
    tell();
    return true;
  }

  /** The case's line is not on the screen, and the tab may be absent. If the reset has passed, the case is closed; if the reset is ahead, we wait but do not show it. @param {any} c @param {number} now */
  function absent(c, now) {
    const n = (missing.get(c.key) || 0) + 1;
    missing.set(c.key, n);
    if (n < AWAY_PASSES) return;
    const open = c.status === 'wait' || c.status === 'noTime';
    const over = !c.until || now >= c.until;
    if (over) { patch(c.key, { gone: true, away: true, ...(open ? { status: 'gone' } : {}) }); if (open) tell(); }
    else if (!c.away) { patch(c.key, { away: true }); tell(); }
  }

  async function passInner() {
    const set = settingsNow();
    // t1880: the shared switch is off and the project's tabs have no records of their own, so there is nothing to do, as before.
    if (!set.on && !Object.keys(set.tabs).length) { seen.clear(); missing.clear(); return; }
    const { limitOf } = require('../roadmap/grader');
    const r = await ctx.terminals();
    if (stopped || !r || !Array.isArray(r.tabs)) return;
    const known = tabsKnown.map((t) => `${t.sid}|${t.title}`).join(',');
    remember(r);
    dropClosed(r);
    if (known !== tabsKnown.map((t) => `${t.sid}|${t.title}`).join(',')) tell();
    const now = clock();
    // A "sending in progress" mark from the previous launch: it is unclear whether it arrived, and repeating is forbidden. Passes do not overlap in this instance, so there is no sending of its own here.
    change((all) => {
      let any = false;
      for (const c of Object.values(all)) if (c.project === projectId && c.status === 'sending') { c.status = 'sent'; c.enter = 'unknown'; any = true; ctx.log(`продолжение после лимита: вкладка ${c.sid}: отправка оборвалась, дошло ли, неясно, повтора не будет`); }
      return any;
    });
    const fake = process.env.T1729_LIMIT_LINE;
    let wrote = false;
    // The tab was closed or the agent exited: it will have no line any more, otherwise the case would hang in the list forever.
    const live = new Set(r.tabs.filter((/** @type {any} */ t) => t.alive !== false).map((/** @type {any} */ t) => t.sid));
    for (const c of Object.values(load())) if (c.project === projectId && !c.gone && !live.has(c.sid)) absent(c, now);
    for (const tab of r.tabs) {
      if (stopped) return;
      if (!LIMIT_FILES[tab.kind] || tab.alive === false) continue;
      // t1881: the timer goes before the "continue after reset" checks: it works even with the setting off. One message per pass:
      // if someone already wrote, the timer deadline stays and it fires on the next pass.
      if (!wrote) { if (await timerStep(tab, timerOf(set.tabs[String(tab.sid)]), now)) wrote = true; }
      else if (!timerOf(set.tabs[String(tab.sid)])) timerNext.delete(String(tab.sid));
      // t1880: the tab has its own setting. If it is off, it is like the shared one being off before: the first look after turning it on is a first look again.
      const own = tabSet(set, String(tab.sid));
      if (!own.on) { seen.delete(tab.sid); continue; }
      const text = own.text;
      if (tab.state) { if (tab.state === 'working' && lastState.get(tab.sid) && lastState.get(tab.sid) !== 'working') startedAt.set(tab.sid, Math.max(startedAt.get(tab.sid) || 0, now)); lastState.set(tab.sid, tab.state); }
      const screen = txtOf(await ctx.readTab(tab.sid, 'text'));
      if (screen === null || !screen.trim()) continue;
      // The case file was not read: the marks are not visible, so we skip the pass. Otherwise a sent case would be created anew.
      const stored = read();
      if (!stored) return;
      if (tab.kind === 'claude' && claudeSelf(autoNow(), screen)) {
        // Claude will continue by itself: we write nothing of our own, close the tab's open cases, and create no new ones.
        const open = Object.values(stored).filter((c) => c.project === projectId && c.sid === tab.sid && !c.gone && (c.status === 'wait' || c.status === 'noTime'));
        if (open.length && change((all) => { for (const c of open) if (all[c.key]) all[c.key].status = 'byClaude'; return true; })) {
          ctx.log(`продолжение после лимита: вкладка ${tab.sid}: Claude продолжит сам (autoContinueAtUsageLimit), своё сообщение не отправляем`);
          tell();
        }
        continue;
      }
      const first = !seen.has(tab.sid);
      seen.add(tab.sid);
      const found = fake ? { line: fake, row: fake, id: idOf(fake, fake) } : lineOf(screen, limitOf);
      const mine = Object.values(stored).filter((c) => c.project === projectId && c.sid === tab.sid && !c.gone);
      const isFound = (/** @type {any} */ c) => !!found && sameCase(c, found);
      // The line left the screen: if the reset has passed, the case is closed and the same line tomorrow will be a new limit; if the reset is ahead, we wait but do not show it.
      for (const c of mine) {
        if (isFound(c)) missing.delete(c.key);
        else absent(c, now);
      }
      if (!found) continue;
      let c = mine.filter(isFound).sort((a, b) => Number(b.firstSeen || 0) - Number(a.firstSeen || 0))[0];
      if (c && (c.away || (tab.title && c.title !== tab.title) || found.line.length > String(c.line).length)) {
        // The tab was widened: the person sees the whole line in the tooltip.
        const fields = { away: false, title: tab.title || c.title, ...(found.line.length > String(c.line).length ? { line: found.line } : {}) };
        const shown = c.away || c.title !== fields.title || !!fields.line;
        patch(c.key, fields);
        c = { ...c, ...fields };
        if (shown && (c.status === 'wait' || c.status === 'noTime')) tell();
      }
      if (!c) c = openCase(tab, found, first, now);
      // The case was not written: the time will be computed anew, and the first look must stay the first, otherwise a past time would move to tomorrow.
      if (!c && first) seen.delete(tab.sid);
      if (!c || wrote) continue;
      // Passes send no more than one message: the other tabs wait for the next pass.
      if (await step(tab, c, screen, now, text)) wrote = true;
    }
  }

  async function pass() {
    if (stopped || busy) return;
    busy = true;
    try { await passInner(); }
    catch (e) { once(`продолжение после лимита: проход не удался: ${/** @type {any} */ (e).stack || e}`); }
    finally { busy = false; }
  }

  const schedule = () => {
    if (stopped || opts.manual) return;
    timer = setTimeout(() => { pass().finally(schedule); }, STEP_MS);
    if (timer.unref) timer.unref();
  };
  schedule();
  /** @type {(() => void) | null} */
  let offState = null;
  try {
    // We catch the switch to "working" by an event: a short answer manages to start and end between passes.
    offState = ctx.onState((/** @type {any} */ m) => {
      if (!m || !m.sid) return;
      const prev = lastState.get(m.sid);
      if (m.state === 'working' && prev && prev !== 'working') startedAt.set(m.sid, clock());
      if (m.state) lastState.set(m.sid, m.state);
    });
  } catch { /* without events only the check on passes remains */ }

  return {
    pass,
    view,
    /** @param {{ on?: any, text?: any }} v */
    set(v) {
      const was = (() => { try { return ctx.settings.get() || {}; } catch { return {}; } })();
      const on = v && 'on' in v ? v.on === true : was.continueOn === true;
      const text = v && 'text' in v ? cleanText(v.text) : cleanText(was.continueText);
      ctx.settings.set({ ...was, continueOn: on, continueText: text });
      if (on !== (was.continueOn === true)) ctx.log(`продолжение после лимита: настройка ${on ? 'включена' : 'выключена'}`);
      return view();
    },
    /**
     * t1880: a tab's own setting. on: true or false is its own; null is like the shared one. text: its own, and empty means the shared one. If both fields are like the shared ones, the record is deleted.
     * @param {{ sid?: any, on?: any, text?: any }} v
     */
    async tabSet(v) {
      const sid = v && v.sid != null ? String(v.sid) : '';
      if (!sid) return { error: 'нет вкладки' };
      // A fresh tab list: without it the record would stay without a conversation number and would not move after a daemon restart (t1880, round 2).
      if (!tabsKnown.some((t) => t.sid === sid)) { try { remember(await ctx.terminals()); } catch { /* we will take the identifiers from the previous record */ } }
      const was = bag();
      const tabs = { ...(was.continueTabs && typeof was.continueTabs === 'object' ? was.continueTabs : {}) };
      const key = `${projectId}|${sid}`;
      const cur = tabs[key] || {};
      const on = 'on' in v ? (v.on === true || v.on === false ? v.on : null) : (typeof cur.on === 'boolean' ? cur.on : null);
      const text = 'text' in v ? cleanText(v.text) : cleanText(cur.text);
      /** @type {Record<string, any>} */
      const next = {};
      if (on !== null) next.on = on;
      if (text) next.text = text;
      // t1881: the timer lives in the same record, so editing the switch or text does not erase it.
      if (cur.timer) next.timer = cur.timer;
      // The tab identifiers are for moving the record to a new sid after a daemon restart.
      const known = tabsKnown.find((t) => t.sid === sid);
      if (Object.keys(next).length) tabs[key] = { ...next, ...(known ? { kind: known.kind, conv: known.conv, ownTitle: known.ownTitle } : { kind: cur.kind, conv: cur.conv, ownTitle: cur.ownTitle }) };
      else delete tabs[key];
      ctx.settings.set({ ...was, continueTabs: tabs });
      if (on !== (typeof cur.on === 'boolean' ? cur.on : null)) ctx.log(`продолжение после лимита: вкладка ${sid}: своя настройка ${on === null ? 'как общая' : on ? 'включена' : 'выключена'}`);
      return view();
    },
    /**
     * t1881: the tab timer. on is whether it is on, min is the period in minutes (less than 5 becomes 5), and text is the text, with empty meaning the default.
     * A turned-off timer with an empty text and the default period is not stored. @param {{ sid?: any, on?: any, min?: any, text?: any }} v
     */
    timerSet(v) {
      const sid = v && v.sid != null ? String(v.sid) : '';
      if (!sid) return { error: 'нет вкладки' };
      const was = bag();
      const tabs = { ...(was.continueTabs && typeof was.continueTabs === 'object' ? was.continueTabs : {}) };
      const key = `${projectId}|${sid}`;
      const cur = tabs[key] || {};
      const old = timerOf(cur) || { on: false, min: 60, text: '' };
      const tm = { on: 'on' in v ? v.on === true : old.on, min: 'min' in v ? timerMinOf(v.min) : old.min, text: 'text' in v ? cleanText(v.text) : old.text };
      const rest = { ...cur };
      delete rest.timer;
      const keep = tm.on || tm.text || tm.min !== 60;
      const known = tabsKnown.find((t) => t.sid === sid);
      const looksOf = known ? { kind: known.kind, conv: known.conv, ownTitle: known.ownTitle } : { kind: cur.kind, conv: cur.conv, ownTitle: cur.ownTitle };
      const ownLeft = typeof rest.on === 'boolean' || !!cleanText(rest.text);
      if (keep) tabs[key] = { ...rest, ...looksOf, timer: tm };
      else if (ownLeft) tabs[key] = rest;
      else delete tabs[key];
      ctx.settings.set({ ...was, continueTabs: tabs });
      // A new period or turning on starts the countdown from this minute.
      if (tm.on !== old.on || tm.min !== old.min) timerNext.delete(sid);
      if (tm.on !== old.on || (tm.on && tm.min !== old.min)) ctx.log(`таймер вкладки ${sid}: ${tm.on ? `включён, каждые ${tm.min} мин` : 'выключен'}`);
      return view();
    },
    /** A fresh tab list for the window: the pass runs only with the setting on. */
    async refresh() {
      try { const r = await ctx.terminals(); if (r && Array.isArray(r.tabs) && moveRevived(r)) tell(); remember(r); } catch { /* the previous list stays */ }
      return view();
    },
    /** @param {string} key */
    cancel(key) {
      let done = false;
      change((all) => {
        const c = all[String(key)];
        if (!c || c.project !== projectId || (c.status !== 'wait' && c.status !== 'noTime')) return false;
        c.status = 'cancelled';
        done = true;
        return true;
      });
      if (done) ctx.log(`продолжение после лимита: случай отменён человеком: ${key}`);
      return view();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (offState) { try { offState(); } catch { /* already removed */ } }
    },
  };
}

module.exports = Object.assign(make, { timerOf, timerMinOf, TIMER_MIN, menuRowsOf, claudeAuto, selfLine, claudeSelf, cleanText, lineOf, sameLimit, sameCase, resetAt, fileReset, FILE, STEP_MS, AFTER_RESET_MS, DAY_MS, PAUSES_MS, MAX_TRIES });
