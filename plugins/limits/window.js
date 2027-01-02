// @ts-check
// The built-in "Limits" plugin (t44): the bottom row of the project window shows how much Claude and Codex have used over 5 hours and over a week.
// The data is the get command of the main part (main.js next to it, the shared bridge t256): the Claude (t42) and Codex (t43) limit files as they are. What to show is decided here.
// Authorship: built after the limits row of Orca (Orca, MIT license; ref\orca-out\renderer\assets\StatusBar-*.js):
//   the time to reset is like its Je ("2 h 14 min", "3 d 4 h"), the color by the used share is like its ht (below 60% is plain,
//   below 80% is yellow, beyond that red), and no data shows as "no data" (No data available), not zero;
//   old numbers are shown with the time they were written (Orca has "Updated 5m ago" and "showing cached data").
// A window whose reset has passed with no new numbers (t409): Orca shows the previous percentage and "Resets now"; we show "reset was at 12:40"
//   and where new numbers will come from. The previous percentage after a reset is wrong, and "no data" reads as a breakage.
// Our own: the words and look follow the mockup (design\TERMINALUS.dc.html, screen 2); "used" is as on claude.ai (t177), and the number is the used share;
// we do not show the Fable week and other Codex windows (the user's decision on t54).
// The row refreshes every 30 s: the Codex file is written every 5 minutes, and the Claude file after each model answer.

/** Older than this, numbers are shown with the time they were written: "(at 14:20)". */
const LIMITS_STALE_MS = 15 * 60 * 1000;
const LIMITS_POLL_MS = 30 * 1000;
const LIMITS_MONTHS = () => [I18n.t('limits.yanv', 'Jan'), I18n.t('limits.fev', 'Feb'), I18n.t('limits.mar', 'Mar'), I18n.t('limits.apr', 'Apr'), I18n.t('limits.maya', 'May'), I18n.t('limits.iyun', 'Jun'), I18n.t('limits.iyul', 'Jul'), I18n.t('limits.avg', 'Aug'), I18n.t('limits.sen', 'Sep'), I18n.t('limits.okt', 'Oct'), I18n.t('limits.noya', 'Nov'), I18n.t('limits.dek', 'Dec')];

/** How much is used, whole percents 0-100. @param {{ used_percentage: number }} w */
const limitsUsed = (w) => Math.max(0, Math.min(100, Math.round(w.used_percentage)));

/** The time to reset: "2 h 14 min", "45 min", "3 d 4 h", "less than a minute". @param {number} ms */
function limitsIn(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return I18n.t('limits.mensheMinuty', 'less than a minute');
  if (m < 60) return I18n.t('limits.min', '{m} min', { m: m });
  const h = Math.floor(m / 60);
  if (h >= 24) return h % 24 ? I18n.t('limits.dCh', '{v1} d {v2} h', { v1: Math.floor(h / 24), v2: h % 24 }) : I18n.t('limits.d', '{v1} d', { v1: Math.floor(h / 24) });
  return m % 60 ? I18n.t('limits.chMin', '{h} h {v2} min', { h: h, v2: m % 60 }) : I18n.t('limits.ch', '{h} h', { h: h });
}

/** The clock time: today is "14:20", another day is "3 Oct 14:20". @param {number} ts @param {number} now */
function limitsClock(ts, now) {
  const d = new Date(ts);
  const n = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === n.toDateString() ? hm : `${d.getDate()} ${LIMITS_MONTHS()[d.getMonth()]} ${hm}`;
}

/** The short time to the reset, for the line: "1h 40m", "25m", "3d 4h", "<1m". @param {number} ms */
function limitsShort(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return I18n.t('limits.shortNow', '<1m');
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  const min = (/** @type {number} */ n) => I18n.t('limits.shortMin', '{n}m', { n });
  const hour = (/** @type {number} */ n) => I18n.t('limits.shortHour', '{n}h', { n });
  if (d) return I18n.t('limits.shortDay', '{n}d', { n: d }) + (h % 24 ? ` ${hour(h % 24)}` : '');
  return h ? hour(h) + (m % 60 ? ` ${min(m % 60)}` : '') : min(m);
}

/**
 * @typedef {{ used_percentage: number, resets_at: number | null }} LimitsWindow  resets_at is Unix seconds
 * @typedef {{ status?: string, reason?: string | null, message?: string | null, ts?: number | null, label?: string, rate_limits?: { five_hour?: LimitsWindow, one_day?: LimitsWindow, seven_day?: LimitsWindow, month?: LimitsWindow } | null }} LimitsSource
 * @typedef {{ text: string, tip: string, reset?: boolean, level?: 'warn' | 'bad' }} LimitsSeg
 *   A piece of the words: `text` is what stands in the line, `tip` its full sentence; `reset` has the sign of the reset before it.
 * @typedef {{ key: string, label: string, used: number | null, segs: LimitsSeg[], tail: string[] }} LimitsPart
 *   One agent. `used` is the share of its first window, for the bar; null means there is no number, and that is not a zero.
 *   `tail` is what only the whole hint says: where the new figures come from, and why the last reading failed.
 */

/** The windows in the order of the line: the shortest first. The first one of an agent has the bar and the time to the reset. */
const LIMITS_WINDOWS = () => /** @type {const} */ ([
  ['five_hour', I18n.t('limits.short5h', '5h'), I18n.t('limits.name5h', '5-hour')],
  ['one_day', I18n.t('limits.short1d', '1d'), I18n.t('limits.name1d', '1-day')],
  ['seven_day', I18n.t('limits.short7d', '7d'), I18n.t('limits.name7d', '7-day')],
  ['month', I18n.t('limits.short30d', '30d'), I18n.t('limits.name30d', '30-day')],
]);

/** Yellow from 60 % on, red from 80 % on. @param {number} used @returns {'warn' | 'bad' | undefined} */
const limitsLevel = (used) => (used < 60 ? undefined : used < 80 ? 'warn' : 'bad');

/**
 * The parts of the line from the main part's get answer. A pure function: test/unit/limits-line.test.mts runs the same one.
 * "5h 72% · 1h 40m · 7d 38%"; a window whose reset time has passed says "was reset at 12:40" (t409): the previous share is wrong by
 * then, and there is no new one yet. Old figures say their time, "as of 11:20". No figures at all: "no data".
 * Other agents (t1734, data.agents) look the same.
 * @param {{ claude?: LimitsSource, codex?: LimitsSource, agents?: Record<string, LimitsSource>, credits?: any } | null | undefined} data
 * @param {number} now
 * @returns {LimitsPart[]}
 */
function limitsParts(data, now) {
  /** @type {LimitsPart[]} */
  const out = [];
  const agents = (data && data.agents) || {};
  /** @type {[string, string, any][]} */
  const rows = [['claude', 'Claude', data && data.claude], ['codex', 'Codex', data && data.codex],
    ...Object.keys(agents).map((id) => /** @type {[string, string, any]} */ ([id, String((agents[id] && agents[id].label) || id), agents[id]]))];
  for (const [key, label, d] of rows) {
    const rl = (d && d.rate_limits) || {};
    const wins = LIMITS_WINDOWS().filter(([field]) => rl[field]);
    // The "no data" reason by the reason code (t184); a code that is not in the dictionary has the text of the main process.
    const why = !d || !d.message ? '' : d.reason ? I18n.t(`limits.why.${key}.${d.reason}`, d.message) : d.message;
    if (!wins.length) {
      const tip = why || I18n.t('limits.dannyhOLimitahNet', '{label}: no limits data', { label });
      out.push({ key, label, used: null, segs: [{ text: I18n.t('limits.netDannyh', 'no data'), tip }], tail: [] });
      continue;
    }
    /** @type {LimitsSeg[]} */
    const segs = [];
    let used = null;
    let gone = false;
    wins.forEach(([field, short, name], i) => {
      const w = rl[field];
      const at = w.resets_at ? w.resets_at * 1000 : 0;
      const time = at ? limitsClock(at, now) : '';
      if (at && at <= now) {
        gone = true;
        segs.push({ text: i ? I18n.t('limits.goneShort', '{win} was reset at {time}', { win: short, time }) : I18n.t('limits.sbrosBylV', 'was reset at {v1}', { v1: time }),
          tip: I18n.t('limits.goneTip', 'The {win} limit of {label} was reset at {time}', { win: name, label, time }) });
        return;
      }
      const n = limitsUsed(w);
      if (!i) used = n;
      const says = I18n.t('limits.usedTip', '{label} has used {n} % of its {win} limit', { label, n, win: name });
      const left = at && I18n.t('limits.resetTip', 'The {win} limit of {label} resets in {left}, at {time}', { win: name, label, left: limitsIn(at - now), time });
      segs.push({ text: `${short} ${n}%`, tip: i && left ? `${says}\n${left}` : says, level: limitsLevel(n) });
      if (!i && left) segs.push({ text: limitsShort(at - now), tip: left, reset: true });
    });
    const known = typeof d.ts === 'number';
    const old = !(d.status === 'ok' && known && now - d.ts <= LIMITS_STALE_MS);
    /** @type {string[]} */
    const tail = [];
    if (old) {
      const tip = known ? I18n.t('limits.asOfTip', 'These figures are from {time}', { time: limitsClock(d.ts, now) }) : I18n.t('limits.noTimeTip', 'It is not known when these figures were read');
      segs.push({ text: known ? I18n.t('limits.asOf', 'as of {time}', { time: limitsClock(d.ts, now) }) : I18n.t('limits.noTime', 'time unknown'), tip });
      if (d.status !== 'ok' && why) tail.push(I18n.t('limits.failedTip', 'The last reading failed: {why}', { why }));
    }
    // Where the new figures come from. Claude writes them after an answer of the model: in a tab of the program the wrapper of the
    // status line (t42), in a terminal of its own the person's status line (t410). Codex is asked every 5 minutes (t43).
    if (old || gone)
      tail.push(key === 'claude' ? I18n.t('limits.nextClaude', 'New figures come with the next answer of Claude')
        : I18n.t('limits.nextPoll', 'New figures come with the next reading of {label}', { label }));
    out.push({ key, label, used, segs, tail });
  }
  // API credits (t1358): the sum from Claude's answers across tabs on credits for the month, not the Anthropic balance. Without a key there is no credits field either.
  const cr = data && data.credits;
  if (cr && typeof cr.month === 'number') {
    const text = I18n.t('limits.creditsMonth', 'spent {v1} this month in Kermach tabs', { v1: limitsUsd(cr.month) });
    const segs = [{ text, tip: I18n.t('limits.creditsTitle', 'Sum of turn prices in «Claude Agent · credits» tabs since {v1}: {v2} turns. This is not the Anthropic balance — the balance and spending of other programs are in Console', { v1: limitsClock(cr.from, now), v2: cr.turns }) }];
    // t1521: the remainder of the nearest grant is the same calculation as the "Credits" panel's.
    if (cr.nearest && typeof cr.nearest.left === 'number') {
      const left = I18n.t('limits.creditsLeft', '{v1} left until {v2}', { v1: limitsUsd(cr.nearest.left), v2: String(cr.nearest.expires || '').slice(5).split('-').reverse().join('.') });
      segs.push({ text: left, tip: left });
    }
    out.push({ key: 'credits', label: I18n.t('limits.credits', 'Credits'), used: null, segs, tail: [] });
  }
  return out;
}

/** The whole hint of a part: each sentence on its line; it is the name of the button too. @param {LimitsPart} p */
const limitsHint = (p) => [...new Set([...p.segs.map((s) => s.tip), ...p.tail].flatMap((x) => x.split('\n')))].join('\n');

/** The part as one line of text, for a check and the journal. @param {LimitsPart} p */
const limitsText = (p) => `${p.label} ${p.segs.map((s) => s.text).join(' · ')}`;

/**
 * The parts to show: all of them, or those of one agent (plan 1.5.0 §4.4, point 2). `open` is the agent of the open tab, or the one
 * that was open last; no agent was open yet: Claude. A tab on credits spends no subscription, so it has the part of the credits.
 * An agent whose limits the program does not read says so: the figures of another one would be taken for its own.
 * @param {LimitsPart[]} parts @param {{ kind: string, name: string }} open @param {boolean} all @returns {LimitsPart[]}
 */
function limitsShown(parts, open, all) {
  if (all) return parts;
  const key = (open.kind || 'claude').replace(/^agent:/, '');
  // OpenCode has two kinds of tabs and one reader (main/agent-limits/opencode.ts).
  const part = parts.find((p) => p.key === key) || parts.find((p) => p.key === key.replace(/\d+$/, ''));
  if (part) return [part];
  const label = open.name || key;
  return [{ key, label, used: null, segs: [{ text: I18n.t('limits.netDannyh', 'no data'), tip: I18n.t('limits.dannyhOLimitahNet', '{label}: no limits data', { label }) }], tail: [] }];
}

/** The Anthropic Console: credit spending and balance (the "API credits" guide, t1359). */
const LIMITS_CONSOLE = 'https://platform.claude.com/settings/billing';
/** An amount in dollars: "$1,18", and small change as "$0,004". @param {number} n */
const limitsUsd = (n) => `$${(n >= 0.1 || n === 0 ? n.toFixed(2) : n.toFixed(3)).replace('.', ',')}`;
/** The sign of the reset, `rotate-ccw` of Lucide (docs/design/README.md "Signs"). */
const LIMITS_RESET = '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
/** The icons of the two agents that have one of their own in the menu "New tab"; another agent keeps its name. */
const LIMITS_ICONS = /** @type {Readonly<Record<string, string>>} */ ({ claude: 'bot', codex: 'cpu' });

/** @param {any} host */
function limitsSetup(host) {
  const bar = document.createElement('span');
  bar.id = 'plugin-limits';
  host.bottom.appendChild(bar);
  host.bottom.hidden = false;
  const api = { get: () => host.call('get') };
  /** @type {any} */
  let data = null;
  // "Continue after the limit reset" (t1727). A separate element next to the row: the "Limits" row stays only about numbers.
  // An answer without the continue field (checks with a stub bridge) gives no element.
  /** @type {HTMLElement | null} */
  let cbar = null;
  /** @type {{ ov: HTMLElement, close: () => void, draw: () => void } | null} */
  let dlg = null;
  /** @param {any} c */
  const caseText = (c) => (c.at ? I18n.t('limits.continueCase', '{tab}: message at {time}', { tab: c.title, time: limitsClock(c.at, Date.now()) })
    : I18n.t('limits.continueNoTime', '{tab}: limit reached, reset time unknown, no message will be sent automatically', { tab: c.title }));
  /** @param {any} c */
  const cancelBtn = (c) => {
    const b = document.createElement('button');
    b.className = 'lcancel';
    b.dataset.key = c.key;
    b.textContent = I18n.t('limits.continueCancel', 'Cancel');
    b.dataset.tip = I18n.t('limits.cancelTip', 'Do not send the message to {tab}', { tab: c.title });
    b.setAttribute('aria-label', b.dataset.tip);
    b.onclick = (ev) => { ev.stopPropagation(); host.call('continueCancel', c.key).then(setCont).catch(() => {}); };
    return b;
  };
  /** @param {any} v */
  const setCont = (v) => {
    if (!v || v.error) return;
    if (data) data.continue = v;
    drawCont();
    if (dlg) dlg.draw();
  };
  const openDlg = () => {
    if (dlg) return;
    const ov = document.createElement('div');
    ov.id = 'plugin-limits-dlg';
    ov.className = 'k-parts';
    ov.style.cssText = 'position:fixed;inset:0;z-index:1000;background:var(--overlay);display:flex;align-items:center;justify-content:center;font-size:0.8125rem;line-height:1.25rem;color:var(--text)';
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.style.cssText = 'width:520px;max-width:calc(100vw - 32px);max-height:calc(100vh - 32px);overflow:auto;box-sizing:border-box;background:var(--menu);border:1px solid var(--line);border-radius:var(--corner, 12px);box-shadow:0 18px 50px rgba(0,0,0,.35);padding:18px 20px';
    ov.appendChild(box);
    const h = document.createElement('h2');
    h.style.cssText = 'margin:0 0 6px;font-size:1rem';
    const p = document.createElement('p');
    p.style.cssText = 'margin:4px 0 12px;color:var(--muted);line-height:1.25rem';
    const lab = document.createElement('label');
    lab.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:12px;font-weight:600';
    const on = document.createElement('input');
    on.type = 'checkbox';
    on.id = 'limitsContinueOn';
    const onText = document.createElement('span');
    lab.append(on, onText);
    const tl = document.createElement('label');
    tl.style.cssText = 'display:block;margin-bottom:4px;font-weight:600';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.id = 'limitsContinueText';
    inp.maxLength = 1000;
    inp.className = 'k-box';
    inp.style.width = '100%';
    const list = document.createElement('div');
    list.id = 'limitsContinueCases';
    list.style.cssText = 'margin-top:12px;line-height:1.8;max-height:40vh;overflow:auto';
    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;justify-content:flex-end;margin-top:14px';
    const close = document.createElement('button');
    close.id = 'limitsContinueClose';
    close.className = 'btn';
    acts.appendChild(close);
    // t1730: Claude has its own auto-continue on, so the app does not write into Claude tabs.
    const self = document.createElement('p');
    self.id = 'limitsContinueClaudeSelf';
    self.style.cssText = 'margin:0 0 12px;line-height:1.25rem';
    // t1880: each Claude and Codex tab has its own setting. "As shared" means the switch at the top, and an empty text means the shared text.
    const th = document.createElement('div');
    th.style.cssText = 'margin-top:14px;font-weight:600';
    const tp = document.createElement('p');
    tp.style.cssText = 'margin:2px 0 6px;color:var(--muted);line-height:1.25rem';
    const tabsBox = document.createElement('div');
    tabsBox.id = 'limitsContinueTabs';
    tabsBox.style.cssText = 'display:grid;grid-template-columns:minmax(80px,auto) auto 1fr;gap:6px 8px;align-items:center;max-height:30vh;overflow:auto';
    let tabsDrawn = '';
    // t1881: the tab timer warning is one line above the tab list.
    const tw = document.createElement('p');
    tw.id = 'limitsTimerWarn';
    tw.style.cssText = 'margin:0 0 6px;line-height:1.25rem';
    const warnSign = document.createElement('i');
    warnSign.className = 'k-sign';
    warnSign.dataset.k = 'warn';
    const twText = document.createTextNode('');
    tw.append(warnSign, twText);
    // The words of a warning have its colour, and in Light that of the text: there only the sign is coloured.
    const css = document.createElement('style');
    css.textContent = `
    #limitsTimerWarn { color: var(--warn); }
    html[data-mode="light"] #limitsTimerWarn { color: var(--text); }
    #limitsTimerWarn > .k-sign { margin-right: 6px; }`;
    ov.append(css);
    box.append(h, p, self, lab, tl, inp, th, tp, tw, tabsBox, list, acts);
    /** @param {any} t a tab from view().tabs @param {string} common the shared text or the default text */
    const tabRow = (t, common) => {
      const name = document.createElement('span');
      name.textContent = t.title || t.sid;
      name.title = t.kind;
      name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:160px';
      const sel = document.createElement('select');
      sel.dataset.sid = t.sid;
      sel.className = 'lctab-on';
      for (const [v, k, en] of [['', 'limits.continueTabCommon', 'Same as common'], ['on', 'limits.continueTabOn', 'On'], ['off', 'limits.continueTabOff', 'Off']]) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = I18n.t(k, en);
        sel.appendChild(o);
      }
      sel.value = t.on === true ? 'on' : t.on === false ? 'off' : '';
      sel.onchange = () => { host.call('continueTabSet', { sid: t.sid, on: sel.value === 'on' ? true : sel.value === 'off' ? false : null }).then(setCont).catch(() => {}); };
      const ti = document.createElement('input');
      ti.type = 'text';
      ti.dataset.sid = t.sid;
      ti.className = 'lctab-text k-box';
      ti.maxLength = 1000;
      ti.value = t.text || '';
      ti.placeholder = common;
      ti.style.width = '100%';
      const saveTab = () => host.call('continueTabSet', { sid: t.sid, text: ti.value }).then(setCont).catch(() => {});
      ti.onchange = saveTab;
      ti.dataset.saved = ti.value;
      tabsBox.append(name, sel, ti);
      // t1881: the tab timer is a switch, a period in hours and minutes, and its own text. A full-width row under the tab row.
      const tr = document.createElement('div');
      tr.className = 'lctimer';
      tr.dataset.sid = t.sid;
      tr.style.cssText = 'grid-column:1/-1;display:flex;gap:6px;align-items:center;margin:-2px 0 4px 12px;color:var(--muted)';
      const tOnL = document.createElement('label');
      tOnL.style.cssText = 'display:flex;gap:4px;align-items:center;white-space:nowrap';
      const tOn = document.createElement('input');
      tOn.type = 'checkbox';
      tOn.className = 'lctimer-on';
      tOn.dataset.sid = t.sid;
      const tOnT = document.createElement('span');
      tOnL.append(tOn, tOnT);
      const num = (/** @type {string} */ cls, /** @type {number} */ max) => {
        const n = document.createElement('input');
        n.type = 'number';
        n.className = `${cls} k-box`;
        n.dataset.sid = t.sid;
        n.min = '0';
        n.max = String(max);
        n.style.cssText = 'width:4rem;padding-right:4px';
        return n;
      };
      const tH = num('lctimer-h', 99);
      const tHT = document.createElement('span');
      const tM = num('lctimer-m', 59);
      const tMT = document.createElement('span');
      const tT = document.createElement('input');
      tT.type = 'text';
      tT.className = 'lctimer-text k-box';
      tT.dataset.sid = t.sid;
      tT.maxLength = 1000;
      tT.style.cssText = 'flex:1;width:0;min-width:80px';
      const tNext = document.createElement('span');
      tNext.className = 'lctimer-next';
      tNext.style.cssText = 'white-space:nowrap';
      tr.append(tOnL, tH, tHT, tM, tMT, tT, tNext);
      tabsBox.append(tr);
      const saveTimer = () => {
        const min = (Math.max(0, Number(tH.value) || 0)) * 60 + Math.max(0, Number(tM.value) || 0);
        return host.call('timerSet', { sid: t.sid, on: tOn.checked, min, text: tT.value }).then(setCont).catch(() => {});
      };
      tOn.onchange = saveTimer;
      tH.onchange = saveTimer;
      tM.onchange = saveTimer;
      tT.onchange = saveTimer;
      /** @param {any} x a tab from view().tabs @param {string} def the default timer text */
      const fillTimer = (x, def) => {
        const tm = x.timer || { on: false, min: 60, text: '' };
        tOnT.textContent = I18n.t('limits.timerOn', 'Timer: every');
        tHT.textContent = I18n.t('limits.timerHours', 'h');
        tMT.textContent = I18n.t('limits.timerMinutes', 'min');
        tT.placeholder = def;
        tOn.checked = !!tm.on;
        if (document.activeElement !== tH) tH.value = String(Math.floor(tm.min / 60));
        if (document.activeElement !== tM) tM.value = String(tm.min % 60);
        if (document.activeElement !== tT) { tT.value = tm.text || ''; tT.dataset.saved = tT.value; }
        tNext.textContent = tm.on && tm.next ? I18n.t('limits.timerNext', 'next at {time}', { time: limitsClock(tm.next, Date.now()) }) : '';
      };
      return { sel, ti, saveTab, tT, saveTimer, fillTimer };
    };
    /** @type {Map<string, { sel: HTMLSelectElement, ti: HTMLInputElement, saveTab: () => any, tT: HTMLInputElement, saveTimer: () => any, fillTimer: (x: any, def: string) => void }>} */
    const rows = new Map();
    const draw = () => {
      const c = (data && data.continue) || {};
      h.textContent = I18n.t('limits.continueDialog', 'Continue after the limit resets');
      p.textContent = I18n.t('limits.continueHint', 'When an agent hits the subscription limit, the program sends it this message once, 15 seconds after the reset. Works in Claude and Codex tabs while the project window is open. Nothing is sent if the agent is working, waiting for an answer, or there is text in the input field.');
      self.hidden = !c.claudeSelf;
      self.textContent = I18n.t('limits.continueClaudeSelf', 'Claude will continue on its own: continuing after the limit is turned on in its settings. The program writes only to Codex tabs.');
      onText.textContent = I18n.t('limits.continueOnLabel', 'Turn on');
      tl.textContent = I18n.t('limits.continueTextLabel', 'Message text');
      close.textContent = I18n.t('limits.continueClose', 'Close');
      on.checked = !!c.on;
      if (document.activeElement !== inp) inp.value = c.text || '';
      inp.placeholder = c.defaultText || '';
      list.textContent = '';
      th.textContent = I18n.t('limits.continueTabsTitle', 'Tabs');
      tp.textContent = I18n.t('limits.continueTabsHint', 'Each tab can have its own setting: on, off, or same as the common one. Empty text means the common text above.');
      const tabs = Array.isArray(c.tabs) ? c.tabs : [];
      th.hidden = tp.hidden = !tabs.length;
      const common = (c.text || '') || c.defaultText || '';
      // The rows are recreated only when the tab set changes: otherwise the answer to typing in one row would reset the focus and the typed text.
      const sig = tabs.map((/** @type {any} */ t) => `${t.sid}|${t.title}|${I18n.t('limits.continueTabCommon', 'Same as common')}`).join(',');
      if (sig !== tabsDrawn) {
        for (const r of rows.values()) { if (r.ti.value !== r.ti.dataset.saved) r.saveTab(); if (r.tT.value !== r.tT.dataset.saved) r.saveTimer(); }
        tabsDrawn = sig;
        tabsBox.textContent = '';
        rows.clear();
        for (const t of tabs) rows.set(t.sid, tabRow(t, common));
      } else for (const t of tabs) {
        const r = rows.get(t.sid);
        if (!r) continue;
        r.sel.value = t.on === true ? 'on' : t.on === false ? 'off' : '';
        r.ti.placeholder = common;
        if (document.activeElement !== r.ti) { r.ti.value = t.text || ''; r.ti.dataset.saved = r.ti.value; }
      }
      for (const t of tabs) { const r = rows.get(t.sid); if (r) r.fillTimer(t, c.timerDefault || ''); }
      tw.hidden = !tabs.length;
      twText.data = I18n.t('limits.timerWarn', 'The timer sends the agent its text after the set period, at most once every 5 minutes. Every message uses your subscription limit. Works while the project window is open; skips a turn if the agent is working, waiting for an answer, the input field has text, the tab is asleep or the load flag is set.');
      for (const x of c.cases || []) {
        const row = document.createElement('div');
        row.append(caseText(x));
        if (x.at) { const b = cancelBtn(x); b.classList.add('btn'); b.style.marginLeft = '8px'; row.appendChild(b); }
        list.appendChild(row);
      }
    };
    on.onchange = () => { host.call('continueSet', { on: on.checked }).then(setCont).catch(() => {}); };
    // A multi-line paste into a single-line field already has no line breaks; the main part cleans the text itself anyway.
    const saveText = () => host.call('continueSet', { text: inp.value }).then(setCont).catch(() => {});
    inp.onchange = saveText;
    const key = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    const shut = () => {
      document.removeEventListener('keydown', key, true);
      // Enter and closing without leaving the field: change has not fired yet, but the person has already typed the text.
      if (inp.value !== String(((data && data.continue) || {}).text || '')) saveText();
      for (const r of rows.values()) { if (r.ti.value !== r.ti.dataset.saved) r.saveTab(); if (r.tT.value !== r.tT.dataset.saved) r.saveTimer(); }
      ov.remove();
      dlg = null;
    };
    close.onclick = shut;
    ov.onclick = (e) => { if (e.target === ov) shut(); };
    document.addEventListener('keydown', key, true);
    document.body.appendChild(ov);
    dlg = { ov, close: shut, draw };
    draw();
    // The bottom row refreshes every 30 s. The language may have just changed, so we take the default text and the cases fresh.
    api.get().then((/** @type {any} */ d) => setCont(d && d.continue)).catch(() => {});
  };
  /** What the line says beside the limits, by its words: the same words are not drawn again, so the focus stays. */
  let contSig = '';
  /**
   * Beside the limits, only while there is something to say (plan 1.5.0 §4.4, point 3): the setting is on, a tab has a timer, or a
   * tab waits for the reset. Turned off, it is in the menu of the limits.
   */
  const drawCont = () => {
    const c = data && data.continue;
    if (!c) return;
    if (!cbar) {
      cbar = document.createElement('span');
      cbar.id = 'plugin-limits-continue';
      bar.after(cbar);
    }
    /** @type {{ id?: string, key?: string, text: string, tip?: string, press?: boolean, at?: any }[]} */
    const says = [];
    const title = I18n.t('limits.continueDialog', 'Continue after the limit resets');
    if (c.on || c.onTabs > 0)
      says.push({ id: 'limitsContinueOpen', press: true, tip: title,
        text: c.on ? I18n.t('limits.continueOn', 'Continue after reset: on') : I18n.t('limits.continueSome', 'Continue after reset: on in tabs: {n}', { n: c.onTabs }) });
    // t1881: how many tabs have the timer on; a press opens the same settings window.
    if (c.timerTabs > 0) says.push({ id: 'limitsTimerBar', press: true, tip: title, text: I18n.t('limits.timerBar', 'Timer in tabs: {n}', { n: c.timerTabs }) });
    if ((c.on || c.onTabs > 0) && c.claudeSelf)
      says.push({ id: 'limitsContinueClaudeSelfBar', text: I18n.t('limits.continueClaudeSelfShort', 'Claude will continue on its own'),
        tip: I18n.t('limits.continueClaudeSelf', 'Claude will continue on its own: continuing after the limit is turned on in its settings. The program writes only to Codex tabs.') });
    // t1880: the main part no longer returns the cases of turned-off tabs, so there is no check of the shared switch.
    const list = c.cases || [];
    // A limit usually hits all tabs at once: a long list would run past the window edge. Two or more show a counter, with the tabs and cancel in the settings window.
    if (list.length > 1) says.push({ id: 'limitsContinueMany', press: true, tip: title, text: I18n.t('limits.continueMany', 'Tabs waiting for reset: {n}', { n: list.length }) });
    else for (const x of list) says.push({ key: x.key, text: caseText(x), tip: x.line || caseText(x), at: x.at ? x : null });
    const sig = JSON.stringify([says, I18n.t('limits.continueCancel', 'Cancel')]);
    if (sig === contSig) return;
    contSig = sig;
    cbar.hidden = !says.length;
    cbar.replaceChildren(...says.flatMap((x) => {
      const el = document.createElement(x.press ? 'button' : 'span');
      if (x.id) el.id = x.id;
      if (x.key) el.dataset.case = x.key;
      el.textContent = x.text;
      el.dataset.tip = x.tip || x.text;
      if (x.press) el.onclick = openDlg;
      else { el.dataset.part = ''; el.setAttribute('role', 'note'); }
      return x.at ? [el, cancelBtn(x.at)] : [el];
    }));
  };
  const offCont = host.on ? host.on('continue', setCont) : null;
  /** The parts on the screen by the agent. They are changed where they stand: a part made anew would lose the focus and close its hint. */
  /** @type {Map<string, { el: HTMLElement, btn: HTMLButtonElement, sig: string }>} */
  const drawn = new Map();
  /** @param {LimitsPart} p */
  const make = (p) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lpart';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.onclick = () => openMenu(btn);
    if (p.key !== 'credits') { btn.dataset.key = p.key; return { el: btn, btn, sig: '' }; }
    // The link to the Console (t1358): the credit balance is there, which the app does not know. It opens the system browser, like a link from the terminal.
    const el = document.createElement('span');
    el.dataset.key = p.key;
    const a = document.createElement('a');
    a.href = '#';
    a.onclick = (e) => { e.preventDefault(); const k = /** @type {any} */ (window).kermach; if (k && k.openLink) Promise.resolve(k.openLink(LIMITS_CONSOLE)).catch(() => {}); };
    el.append(btn, a);
    return { el, btn, sig: '' };
  };
  /** @param {string} cls @param {string} text @param {string} [tip] */
  const piece = (cls, text, tip) => {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    if (tip) s.dataset.tip = tip;
    return s;
  };
  /** @param {HTMLButtonElement} btn @param {LimitsPart} p */
  const fill = (btn, p) => {
    const icon = LIMITS_ICONS[p.key];
    const who = piece(icon ? 'who' : 'who only', p.label);
    btn.replaceChildren(who);
    const Icons = /** @type {any} */ (window).Icons;
    if (icon && Icons) {
      const pic = piece('pic', '');
      pic.innerHTML = Icons.svg(icon, 'currentColor', 16);
      btn.append(pic);
    }
    if (p.used !== null) {
      const box = document.createElement('i');
      box.className = 'lbar';
      const full = document.createElement('b');
      full.style.width = `${p.used}%`;
      box.append(full);
      const level = limitsLevel(p.used);
      if (level) box.dataset.level = level;
      btn.append(box);
    }
    p.segs.forEach((x, i) => {
      if (i) btn.append(piece('dot', '·'));
      const s = piece('seg', x.text, x.tip);
      if (x.level) s.dataset.level = x.level;
      if (x.reset) s.insertAdjacentHTML('afterbegin', LIMITS_RESET);
      btn.append(s);
    });
    // The hint of the whole part, and the same words as its name (plan 1.5.0 §4.4, point 5): the page shows `data-tip`.
    btn.dataset.tip = limitsHint(p);
    btn.setAttribute('aria-label', btn.dataset.tip);
  };
  const draw = () => {
    const open = host.openAgent ? host.openAgent() : { kind: '', name: '' };
    const parts = limitsShown(limitsParts(data, Date.now()), open, !!(data && data.all));
    const word = I18n.t('limits.console', 'Console');
    for (const [key, x] of drawn) if (!parts.some((p) => p.key === key)) { x.el.remove(); drawn.delete(key); }
    parts.forEach((p, i) => {
      const x = drawn.get(p.key) || make(p);
      drawn.set(p.key, x);
      const sig = JSON.stringify([p, word]);
      if (x.sig !== sig) {
        x.sig = sig;
        fill(x.btn, p);
        const a = x.el.querySelector('a');
        if (a) a.textContent = word;
      }
      if (bar.children[i] !== x.el) bar.insertBefore(x.el, bar.children[i] || null);
    });
  };
  /** A press on the limits: whose limits the line shows, and "Continue after the limit resets…" (plan 1.5.0 §4.4, point 3). @param {HTMLElement} btn */
  const openMenu = async (btn) => {
    const D = /** @type {any} */ (window).Dialogs;
    if (!D || typeof D.menu !== 'function') return;
    const all = !!(data && data.all);
    /** @param {boolean} on */
    const mark = (on) => (on ? { icon: 'check' } : {});
    const items = [{ head: I18n.t('limits.menuHead', 'Limits in this line') },
      { id: 'one', label: I18n.t('limits.menuOne', 'This tab\'s agent'), ...mark(!all) },
      { id: 'all', label: I18n.t('limits.menuAll', 'All agents'), ...mark(all) },
      ...(data && data.continue ? ['-', { id: 'continue', label: I18n.t('limits.menuContinue', 'Continue after the limit resets…') }] : [])];
    const r = btn.getBoundingClientRect();
    btn.setAttribute('aria-expanded', 'true');
    const pick = await D.menu(r.left, r.top - 4, items);
    btn.removeAttribute('aria-expanded');
    if (pick === 'continue') openDlg();
    else if (pick === 'one' || pick === 'all') {
      host.call('lineSet', { all: pick === 'all' }).then((/** @type {any} */ v) => { if (v && !v.error && data) { data.all = v.all; draw(); } }).catch(() => {});
    }
  };
  // The open tab changed: the line is of its agent.
  if (host.onTerminals) host.onTerminals(() => draw());
  let said = '';
  const load = () => api.get().then((/** @type {any} */ d) => {
    if (d && d.error) throw new Error(d.error);
    data = d;
    draw();
    drawCont();
    if (dlg) dlg.draw();
  }).catch((/** @type {any} */ e) => {
    // One journal line per same error, not every 30 s.
    const m = String((e && e.message) || e);
    if (m !== said) { said = m; host.log(`лимиты не получены: ${m}`); }
    draw();
  });
  load();
  const timer = setInterval(load, LIMITS_POLL_MS);
  // The plugin was turned off in settings (t182): remove the row and the poll, and the window does not reload.
  // The language changed (t184): the row is rebuilt at once, not after 30 s.
  const offLang = /** @type {any} */ (window).I18n ? /** @type {any} */ (window).I18n.onChange(() => { draw(); drawCont(); if (dlg) dlg.draw(); }) : null;
  return () => { clearInterval(timer); if (offLang) offLang(); if (typeof offCont === 'function') offCont(); if (dlg) dlg.close(); if (cbar) cbar.remove(); bar.remove(); };
}

if (typeof module === 'object' && module.exports) module.exports = { limitsParts, limitsShown, limitsText, limitsHint, limitsIn, limitsShort, limitsClock, limitsLevel, limitsUsd, LIMITS_STALE_MS, LIMITS_CONSOLE };
if (typeof kermachPlugin === 'function') kermachPlugin(limitsSetup);
