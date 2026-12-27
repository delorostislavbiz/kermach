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
const LIMITS_COLOR = { normal: '#C9D0DC', warn: '#ECA855', bad: '#F24E50' };
const LIMITS_MONTHS = () => [I18n.t('limits.yanv', 'Jan'), I18n.t('limits.fev', 'Feb'), I18n.t('limits.mar', 'Mar'), I18n.t('limits.apr', 'Apr'), I18n.t('limits.maya', 'May'), I18n.t('limits.iyun', 'Jun'), I18n.t('limits.iyul', 'Jul'), I18n.t('limits.avg', 'Aug'), I18n.t('limits.sen', 'Sep'), I18n.t('limits.okt', 'Oct'), I18n.t('limits.noya', 'Nov'), I18n.t('limits.dek', 'Dec')];

/** How much is used, whole percents 0-100. @param {{ used_percentage: number }} w */
const limitsUsed = (w) => Math.max(0, Math.min(100, Math.round(w.used_percentage)));

/** The number color: as in Orca by the used share, plain up to 60%, yellow up to 80%, red beyond. @param {number} used */
const limitsColor = (used) => {
  const k = used < 60 ? 'normal' : used < 80 ? 'warn' : 'bad';
  // In Light and Dark their text, yellow and red; in Termius Dark a window variable (--text is the terminal green there, t753);
  // in checks under node, LIMITS_COLOR.
  if (typeof window !== 'object') return LIMITS_COLOR[k];
  const T = /** @type {any} */ (window).Theme;
  const v = k === 'normal' ? getComputedStyle(document.documentElement).getPropertyValue('--text').trim() : '';
  return (T && T.color({ normal: 'text', warn: 'warn', bad: 'danger' }[k])) || v || LIMITS_COLOR[k];
};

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

/**
 * @typedef {{ used_percentage: number, resets_at: number | null }} LimitsWindow  resets_at is Unix seconds
 * @typedef {{ status?: string, message?: string | null, ts?: number | null, rate_limits?: { five_hour?: LimitsWindow, seven_day?: LimitsWindow, month?: LimitsWindow } | null }} LimitsSource
 * @typedef {{ key: string, label: string, used: number | null, note?: string, tail: string, title: string }} LimitsPart
 *   used null means "no data", and with note, note replaces the percentage ("reset was at 12:40"); tail is the text after the percentage; title is the hover tooltip.
 */

/**
 * The row pieces from the main part's get answer. A pure function: the check spikes\t44-line runs the same one.
 * Claude shows "Claude: used 38% · reset in 2 h 14 min" and "Week: used 60%"; Codex shows "Codex: used 15% · week 30%".
 * A window whose reset time has passed shows "reset was at 12:40" (t409): the previous percentage is already wrong, and there are no new numbers yet.
 * The tooltip then says where new ones will come from: for Claude, after an answer in an app tab; for Codex, at the next poll.
 * Other agents (t1734, data.agents) look the same as Codex: "Grok: used 12% · week 40%" or "Grok: no data".
 * @param {{ claude?: LimitsSource, codex?: LimitsSource, agents?: Record<string, LimitsSource & { label?: string }> } | null | undefined} data
 * @param {number} now
 * @returns {LimitsPart[]}
 */
function limitsParts(data, now) {
  /** The "no data" reason by the reason code (t184); if the code is not in the dictionary, the main process text. @param {string} key @param {any} d */
  const reasonText = (key, d) => (d.reason ? I18n.t(`limits.why.${key}.${d.reason}`, d.message) : d.message);
  /** @type {LimitsPart[]} */
  const out = [];
  /** @param {LimitsWindow | undefined} w */
  const live = (w) => (w && !(w.resets_at && w.resets_at * 1000 <= now) ? w : null);
  /** @param {LimitsWindow | undefined} w */
  const resetText = (w) => (!w || !w.resets_at ? I18n.t('limits.vremyaSbrosaNeizvestno', 'reset time unknown')
    : I18n.t('limits.v', '{v1} at {v2}', { v1: w.resets_at * 1000 <= now ? I18n.t('limits.sbrosByl', 'was reset') : I18n.t('limits.sbros', 'resets'), v2: limitsClock(w.resets_at * 1000, now) }));
  // t1734: other agents (main\agent-limits) come after Claude and Codex, looking the same as Codex. The main part returns only agents
  // with a live tab in the project; the key is the provider id ('grok'), and the caption is label.
  const agents = (data && /** @type {any} */ (data).agents) || {};
  /** @type {[string, string, any][]} */
  const rows = [['claude', 'Claude', data && data.claude], ['codex', 'Codex', data && data.codex],
    ...Object.keys(agents).map((id) => /** @type {[string, string, any]} */ ([id, String((agents[id] && agents[id].label) || id), agents[id]]))];
  for (const [key, label, d] of rows) {
    const agent = key !== 'claude' && key !== 'codex';
    const rl = d && d.rate_limits;
    const five = rl && rl.five_hour;
    const week = rl && rl.seven_day;
    const mon = rl && rl.month;
    const day = agent ? rl && rl.one_day : null;
    if (!five && !week && !mon && !day) {
      out.push({ key, label, used: null, tail: '', title: (d && d.message && reasonText(key, d)) || I18n.t('limits.dannyhOLimitahNet', '{label}: no limits data', { label: label }) });
      continue;
    }
    const old = !(d.status === 'ok' && typeof d.ts === 'number' && now - d.ts <= LIMITS_STALE_MS);
    const at = typeof d.ts === 'number' ? I18n.t('limits.na', ' (as of {v1})', { v1: limitsClock(d.ts, now) }) : I18n.t('limits.vremyaNeizvestno', ' (time unknown)');
    const stale = old ? at : '';
    const why = old && d.status !== 'ok' && d.message ? I18n.t('limits.posledniyOprosNeUdalsya', '\nlast poll failed: {message}', { message: agent ? reasonText(key, d) : d.message }) : '';
    const f = live(five);
    const w = live(week);
    const m = live(mon);
    /** The reset has passed and there are no new numbers: "reset was at 12:40". @param {LimitsWindow | undefined} win */
    const gone = (win) => (win && win.resets_at && win.resets_at * 1000 <= now
      ? I18n.t('limits.sbrosBylV', 'was reset at {v1}', { v1: limitsClock(win.resets_at * 1000, now) }) : '');
    // Where new numbers will come from. Claude writes them after a model answer: in an app tab, the status line wrapper (t42),
    // in a separate terminal, the user's status line (t410). Codex is polled every 5 minutes (t43).
    const where = key === 'claude'
      ? I18n.t('limits.otkudaClaude', '\nnew figures will come after Claude\'s next reply')
      : !agent ? I18n.t('limits.otkudaCodex', '\nnew figures will come with the next Codex poll')
        : I18n.t('limits.otkudaAgent', '\nnew figures will come with the next {label} poll', { label: label });
    const titleOf = (/** @type {string} */ name, /** @type {LimitsWindow | undefined} */ win) =>
      `${label}, ${name}: ${!win ? I18n.t('limits.netDannyh', 'no data')
        : gone(win) ? I18n.t('limits.doSbrosa', '{v1}, {v2} % used before it', { v1: gone(win), v2: Math.round(win.used_percentage) })
          : I18n.t('limits.izrashodovano', '{v1} % used, {v2}', { v1: Math.round(win.used_percentage), v2: resetText(win) })}` +
      (typeof d.ts === 'number' ? I18n.t('limits.cifryNa', '\nfigures as of {v1}', { v1: limitsClock(d.ts, now) }) : '') + why;
    if (key === 'claude') {
      out.push({ key: 'claude', label, used: f ? limitsUsed(f) : null, note: gone(five),
        tail: (f && f.resets_at ? I18n.t('limits.sbrosCherez', ' · resets in {v1}', { v1: limitsIn(f.resets_at * 1000 - now) }) : '')
          + (gone(five) ? I18n.t('limits.cifryPosleOtveta', ' · figures after Claude replies') : stale),
        title: titleOf(I18n.t('limits.5Chasov', '5 hours'), five) + (old || gone(five) ? where : '') });
      out.push({ key: 'claude-week', label: I18n.t('limits.nedelya', 'Week'), used: w ? limitsUsed(w) : null, note: gone(week), tail: stale,
        title: titleOf(I18n.t('limits.nedelya2', 'week'), week) + (old || gone(week) ? where : '') });
    } else if (agent && day && !five && !week && !mon) {
      // t1735: an agent with a daily window (Gemini has daily quotas of the main model): the daily percentage is the main number.
      const dd = live(day);
      out.push({ key, label, used: dd ? limitsUsed(dd) : null, note: gone(day),
        tail: (dd ? I18n.t('limits.zaSutki', ' today') + (dd.resets_at ? I18n.t('limits.sbrosCherez', ' · resets in {v1}', { v1: limitsIn(dd.resets_at * 1000 - now) }) : '') : '') + stale,
        title: titleOf(I18n.t('limits.sutki', 'day'), day) + (old || gone(day) ? where : '') });
    } else if (agent && !five && !mon) {
      // An agent with a single weekly window (Grok has a shared weekly pool): the weekly percentage is the main number, and there is no 5-hour window.
      out.push({ key, label, used: w ? limitsUsed(w) : null, note: gone(week),
        tail: (w ? I18n.t('limits.zaNedelyu', ' this week') + (w.resets_at ? I18n.t('limits.sbrosCherez', ' · resets in {v1}', { v1: limitsIn(w.resets_at * 1000 - now) }) : '') : '') + stale,
        title: titleOf(I18n.t('limits.nedelya2', 'week'), week) + (old || gone(week) ? where : '') });
    } else {
      out.push({ key, label, used: f ? limitsUsed(f) : m && !five ? limitsUsed(m) : null, note: gone(five) || (!five ? gone(mon) : ''),
        tail: (m && !five ? I18n.t('limits.mesyac', ' · 30 days') : '') + (w ? I18n.t('limits.nedelya3', ' · week {v1} %', { v1: limitsUsed(w) })
          : gone(week) ? I18n.t('limits.nedelyaNote', ' · week: {v1}', { v1: gone(week) }) : week ? I18n.t('limits.nedelyaNetDannyh', ' · week: no data') : '') + stale,
        title: `${titleOf(I18n.t('limits.5Chasov', '5 hours'), five)}\n${titleOf(I18n.t('limits.nedelya2', 'week'), week)}` + (mon ? `\n${titleOf(I18n.t('limits.30Dney', '30 days'), mon)}` : '') + (gone(five) || gone(week) || gone(mon) ? where : '') });
    }
  }
  // API credits (t1358): the sum from Claude's answers across tabs on credits for the month, not the Anthropic balance. Without a key there is no credits field either.
  const cr = data && /** @type {any} */ (data).credits;
  if (cr && typeof cr.month === 'number') {
    out.push({ key: 'credits', label: I18n.t('limits.credits', 'Credits'), used: null,
      note: I18n.t('limits.creditsMonth', 'spent {v1} this month in Kermach tabs', { v1: limitsUsd(cr.month) }),
      // t1521: the remainder of the nearest grant is the same calculation as the "Credits" panel's.
      tail: cr.nearest && typeof cr.nearest.left === 'number' ? I18n.t('limits.creditsLeft', '{v1} left until {v2}', { v1: limitsUsd(cr.nearest.left), v2: String(cr.nearest.expires || '').slice(5).split('-').reverse().join('.') }) : '',
      title: I18n.t('limits.creditsTitle', 'Sum of turn prices in «Claude Agent · credits» tabs since {v1}: {v2} turns. This is not the Anthropic balance — the balance and spending of other programs are in Console', { v1: limitsClock(cr.from, now), v2: cr.turns }) });
  }
  return out;
}

/** The Anthropic Console: credit spending and balance (the "API credits" guide, t1359). */
const LIMITS_CONSOLE = 'https://platform.claude.com/settings/billing';
/** An amount in dollars: "$1,18", and small change as "$0,004". @param {number} n */
const limitsUsd = (n) => `$${(n >= 0.1 || n === 0 ? n.toFixed(2) : n.toFixed(3)).replace('.', ',')}`;

/** The piece text without color, for a check and the journal. @param {LimitsPart} p */
const limitsText = (p) => (p.used === null && p.note ? I18n.t('limits.note', '{label}: {note}{tail}', { label: p.label, note: p.note, tail: p.tail })
  : p.used === null ? I18n.t('limits.netDannyh2', '{label}: no data{tail}', { label: p.label, tail: p.tail }) : I18n.t('limits.ispolzovano', '{label}: {used} % used{tail}', { label: p.label, used: p.used, tail: p.tail }));

/** @param {any} host */
function limitsSetup(host) {
  const bar = document.createElement('span');
  bar.id = 'plugin-limits';
  bar.style.cssText = 'display:flex;gap:24px;white-space:nowrap';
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
    b.style.cssText = 'margin-left:6px;padding:0 6px;border:1px solid var(--line);border-radius:var(--corner, 4px);background:transparent;color:inherit;font:inherit;cursor:pointer';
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
    ov.style.cssText = 'position:fixed;inset:0;z-index:1000;background:var(--overlay);display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--text)';
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.style.cssText = 'width:520px;max-width:calc(100vw - 32px);box-sizing:border-box;background:var(--menu);border:1px solid var(--line);border-radius:var(--corner, 10px);box-shadow:0 18px 50px rgba(0,0,0,.35);padding:18px 20px';
    ov.appendChild(box);
    const h = document.createElement('h2');
    h.style.cssText = 'margin:0 0 6px;font-size:16px';
    const p = document.createElement('p');
    p.style.cssText = 'margin:4px 0 12px;color:var(--muted);line-height:1.5';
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
    inp.style.cssText = 'width:100%;box-sizing:border-box;background:var(--input);color:var(--text);border:1px solid var(--line);border-radius:var(--corner, 6px);font:inherit;padding:5px 8px';
    const list = document.createElement('div');
    list.id = 'limitsContinueCases';
    list.style.cssText = 'margin-top:12px;line-height:1.8;max-height:40vh;overflow:auto';
    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;justify-content:flex-end;margin-top:14px';
    const close = document.createElement('button');
    close.id = 'limitsContinueClose';
    close.style.cssText = 'border:1px solid var(--line);border-radius:var(--corner, 6px);padding:5px 12px;color:var(--text);background:var(--raised);font:inherit;cursor:pointer';
    acts.appendChild(close);
    // t1730: Claude has its own auto-continue on, so the app does not write into Claude tabs.
    const self = document.createElement('p');
    self.id = 'limitsContinueClaudeSelf';
    self.style.cssText = 'margin:0 0 12px;line-height:1.5';
    // t1880: each Claude and Codex tab has its own setting. "As shared" means the switch at the top, and an empty text means the shared text.
    const th = document.createElement('div');
    th.style.cssText = 'margin-top:14px;font-weight:600';
    const tp = document.createElement('p');
    tp.style.cssText = 'margin:2px 0 6px;color:var(--muted);line-height:1.5';
    const tabsBox = document.createElement('div');
    tabsBox.id = 'limitsContinueTabs';
    tabsBox.style.cssText = 'display:grid;grid-template-columns:minmax(80px,auto) auto 1fr;gap:6px 8px;align-items:center;max-height:30vh;overflow:auto';
    let tabsDrawn = '';
    // t1881: the tab timer warning is one line above the tab list.
    const tw = document.createElement('p');
    tw.id = 'limitsTimerWarn';
    tw.style.cssText = 'margin:0 0 6px;line-height:1.5;color:var(--warn, var(--text))';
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
      sel.style.cssText = 'background:var(--input);color:var(--text);border:1px solid var(--line);border-radius:var(--corner, 6px);font:inherit;padding:3px 4px';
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
      ti.className = 'lctab-text';
      ti.maxLength = 1000;
      ti.value = t.text || '';
      ti.placeholder = common;
      ti.style.cssText = inp.style.cssText;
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
        n.className = cls;
        n.dataset.sid = t.sid;
        n.min = '0';
        n.max = String(max);
        n.style.cssText = 'width:52px;box-sizing:border-box;background:var(--input);color:var(--text);border:1px solid var(--line);border-radius:var(--corner, 6px);font:inherit;padding:3px 4px';
        return n;
      };
      const tH = num('lctimer-h', 99);
      const tHT = document.createElement('span');
      const tM = num('lctimer-m', 59);
      const tMT = document.createElement('span');
      const tT = document.createElement('input');
      tT.type = 'text';
      tT.className = 'lctimer-text';
      tT.dataset.sid = t.sid;
      tT.maxLength = 1000;
      tT.style.cssText = `${inp.style.cssText};flex:1;min-width:80px`;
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
      tw.textContent = I18n.t('limits.timerWarn', 'The timer sends the agent its text after the set period, at most once every 5 minutes. Every message uses your subscription limit. Works while the project window is open; skips a turn if the agent is working, waiting for an answer, the input field has text, the tab is asleep or the load flag is set.');
      for (const x of c.cases || []) {
        const row = document.createElement('div');
        row.append(caseText(x));
        if (x.at) row.appendChild(cancelBtn(x));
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
  /** Next to the "Limits" row: whether the setting is on and which tabs have a message set. */
  const drawCont = () => {
    const c = data && data.continue;
    if (!c) return;
    if (!cbar) {
      cbar = document.createElement('span');
      cbar.id = 'plugin-limits-continue';
      cbar.style.cssText = 'display:flex;gap:12px;white-space:nowrap;margin-left:24px;align-items:center';
      bar.after(cbar);
    }
    cbar.textContent = '';
    const b = document.createElement('button');
    b.id = 'limitsContinueOpen';
    b.style.cssText = 'padding:0;border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;text-decoration:underline dotted';
    b.textContent = c.on ? I18n.t('limits.continueOn', 'Continue after reset: on')
      : c.onTabs > 0 ? I18n.t('limits.continueSome', 'Continue after reset: on in tabs: {n}', { n: c.onTabs }) : I18n.t('limits.continueOff', 'Continue after reset: off');
    b.title = I18n.t('limits.continueDialog', 'Continue after the limit resets');
    b.onclick = openDlg;
    cbar.appendChild(b);
    // t1881: how many tabs have the timer on; a press opens the same settings window.
    if (c.timerTabs > 0) {
      const tb = document.createElement('button');
      tb.id = 'limitsTimerBar';
      tb.style.cssText = b.style.cssText;
      tb.textContent = I18n.t('limits.timerBar', 'Timer in tabs: {n}', { n: c.timerTabs });
      tb.onclick = openDlg;
      cbar.appendChild(tb);
    }
    if ((c.on || c.onTabs > 0) && c.claudeSelf) {
      const s = document.createElement('span');
      s.id = 'limitsContinueClaudeSelfBar';
      s.title = I18n.t('limits.continueClaudeSelf', 'Claude will continue on its own: continuing after the limit is turned on in its settings. The program writes only to Codex tabs.');
      s.textContent = I18n.t('limits.continueClaudeSelfShort', 'Claude will continue on its own');
      cbar.appendChild(s);
    }
    // t1880: the main part no longer returns the cases of turned-off tabs, so there is no check of the shared switch.
    const list = c.cases || [];
    // A limit usually hits all tabs at once: a long list would run past the window edge. Two or more show a counter, with the tabs and cancel in the settings window.
    if (list.length > 1) {
      const many = document.createElement('button');
      many.id = 'limitsContinueMany';
      many.style.cssText = b.style.cssText;
      many.textContent = I18n.t('limits.continueMany', 'Tabs waiting for reset: {n}', { n: list.length });
      many.onclick = openDlg;
      cbar.appendChild(many);
    } else for (const x of list) {
      const s = document.createElement('span');
      s.dataset.case = x.key;
      s.title = x.line || '';
      s.append(caseText(x));
      if (x.at) s.appendChild(cancelBtn(x));
      cbar.appendChild(s);
    }
  };
  const offCont = host.on ? host.on('continue', setCont) : null;
  /** @param {LimitsPart[]} parts */
  const draw = (parts) => {
    bar.textContent = '';
    for (const p of parts) {
      const s = document.createElement('span');
      s.dataset.key = p.key;
      s.title = p.title;
      if (p.used === null) s.textContent = limitsText(p);
      else {
        const v = document.createElement('span');
        v.style.color = limitsColor(p.used);
        v.textContent = `${p.used} %`;
        // A 44x5 bar of the new look (D-11): the fill is the used percentage. Visible only in Kermach and Termius Dark (renderer\ui-kermach-project.css); it adds no text.
        const bar = document.createElement('i');
        bar.className = 'lbar';
        const fill = document.createElement('b');
        fill.style.width = `${Math.max(0, Math.min(100, p.used))}%`;
        // As in the mockup: the plain bar is --ok, and the yellow and red ones are the same as the number's.
        fill.style.background = p.used < 60 ? 'var(--ok, #41D68A)' : limitsColor(p.used);
        bar.appendChild(fill);
        s.append(bar,I18n.t('limits.ispolzovano2', '{label}: used ', { label: p.label }), v, p.tail);
      }
      // The link to the Console (t1358): the credit balance is there, which the app does not know. It opens the system browser, like a link from the terminal.
      if (p.key === 'credits') {
        const a = document.createElement('a');
        a.href = '#';
        a.textContent = I18n.t('limits.console', 'Console');
        a.style.cssText = 'margin-left:6px;color:inherit;text-decoration:underline';
        a.onclick = (e) => { e.preventDefault(); const k = /** @type {any} */ (window).kermach; if (k && k.openLink) Promise.resolve(k.openLink(LIMITS_CONSOLE)).catch(() => {}); };
        s.append(' · ', a);
      }
      bar.appendChild(s);
    }
  };
  let said = '';
  const load = () => api.get().then((/** @type {any} */ d) => {
    if (d && d.error) throw new Error(d.error);
    data = d;
    draw(limitsParts(data, Date.now()));
    drawCont();
    if (dlg) dlg.draw();
  }).catch((/** @type {any} */ e) => {
    // One journal line per same error, not every 30 s.
    const m = String((e && e.message) || e);
    if (m !== said) { said = m; host.log(`лимиты не получены: ${m}`); }
    draw(limitsParts(data, Date.now()));
  });
  load();
  const timer = setInterval(load, LIMITS_POLL_MS);
  // The plugin was turned off in settings (t182): remove the row and the poll, and the window does not reload.
  // The scheme changed (t185): the numbers appear in its colors at once, not after 30 s.
  const offTheme = /** @type {any} */ (window).Theme ? /** @type {any} */ (window).Theme.onChange(() => draw(limitsParts(data, Date.now()))) : null;
  // The language changed (t184): the row is rebuilt at once, not after 30 s.
  const offLang = /** @type {any} */ (window).I18n ? /** @type {any} */ (window).I18n.onChange(() => { draw(limitsParts(data, Date.now())); drawCont(); if (dlg) dlg.draw(); }) : null;
  return () => { clearInterval(timer); if (offTheme) offTheme(); if (offLang) offLang(); if (typeof offCont === 'function') offCont(); if (dlg) dlg.close(); if (cbar) cbar.remove(); bar.remove(); };
}

if (typeof module === 'object' && module.exports) module.exports = { limitsParts, limitsText, limitsIn, limitsClock, limitsColor, limitsUsd, LIMITS_STALE_MS, LIMITS_CONSOLE };
if (typeof kermachPlugin === 'function') kermachPlugin(limitsSetup);
