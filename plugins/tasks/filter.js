// @ts-check
// "Tasks" (t1161, stage 5): the filter query, like Todoist: "today & #Site", "p1 | @calls", "!@calls", and parentheses (the example project and label are Russian words).
// The words come in ru, uk, en, de (the Russian and Ukrainian forms are in the word table below): today, tomorrow, overdue,
// week (today and 6 days ahead), "no date", p1-p4 (p4 is no priority),
// #project (a name or its beginning, _ instead of a space), @label, "search: word"; any other word is a search in the title, description and comments.
// One file for the window (<script>, window.TaskFilter) and for node (require), parsing without dependencies. The caller selects only open tasks.
(function (root) {
  const WORDS = /** @type {Record<string, string>} */ ({
    today: 'today', 'сегодня': 'today', 'сьогодні': 'today', heute: 'today',
    tomorrow: 'tomorrow', 'завтра': 'tomorrow', morgen: 'tomorrow',
    overdue: 'overdue', 'просрочено': 'overdue', 'просроченные': 'overdue', 'прострочено': 'overdue', 'прострочені': 'overdue', 'überfällig': 'overdue',
    week: 'week', 'неделя': 'week', 'тиждень': 'week', woche: 'week', '7 days': 'week', '7 дней': 'week', '7 днів': 'week', '7 tage': 'week',
    'no date': 'nodate', 'без срока': 'nodate', 'без даты': 'nodate', 'без дати': 'nodate', 'без терміну': 'nodate', 'ohne datum': 'nodate',
  });

  /** "2026-10-20" plus n days. @param {string} day @param {number} n */
  function plus(day, n) {
    const [y, m, d] = day.split('-').map(Number);
    const x = new Date(y, m - 1, d + n);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  }

  /** A string becomes lexemes: ( ) & | ! and the words between them. @param {string} q */
  function lex(q) {
    /** @type {string[]} */
    const out = [];
    let word = '';
    const flush = () => { const w = word.trim(); if (w) out.push(w); word = ''; };
    for (const ch of String(q)) {
      if ('()&|!'.includes(ch)) { flush(); out.push(ch); } else word += ch;
    }
    flush();
    return out;
  }

  /**
   * Parsing into a tree. An error is an exception with a clear text: the window shows it as a line at the bottom.
   * @param {string} q
   * @returns {any}
   */
  function parse(q) {
    const tk = lex(q);
    if (!tk.length) throw new Error('пустой запрос');
    let i = 0;
    const or = () => { let a = and(); while (tk[i] === '|') { i++; a = { op: '|', a, b: and() }; } return a; };
    const and = () => { let a = not(); while (tk[i] === '&') { i++; a = { op: '&', a, b: not() }; } return a; };
    /** @returns {any} */
    const not = () => { if (tk[i] === '!') { i++; return { op: '!', a: not() }; } return atom(); };
    const atom = () => {
      const t = tk[i++];
      if (t === '(') { const e = or(); if (tk[i++] !== ')') throw new Error('нет закрывающей скобки'); return e; }
      if (t === undefined || '()&|'.includes(t)) throw new Error(t === undefined ? 'запрос оборван' : `лишнее «${t}»`);
      return term(t);
    };
    const e = or();
    if (i < tk.length) throw new Error(`лишнее «${tk[i]}»`);
    return e;
  }

  /** A query word becomes a condition. @param {string} raw */
  function term(raw) {
    const w = raw.toLowerCase().replace(/\s+/g, ' ');
    // Only own keys: otherwise "constructor" and "__proto__" are taken from Object.prototype (t1581).
    if (Object.prototype.hasOwnProperty.call(WORDS, w)) return { k: WORDS[w] };
    const p = /^p([1-4])$/.exec(w);
    if (p) return { k: 'prio', v: p[1] };
    if (w.startsWith('#') && w.length > 1) return { k: 'project', v: w.slice(1).replace(/_/g, ' ') };
    if (w.startsWith('@') && w.length > 1) return { k: 'label', v: w.slice(1) };
    const s = /^(?:search|поиск|пошук|suche)\s*:\s*(.+)$/.exec(w);
    return { k: 'text', v: s ? s[1] : w };
  }

  /**
   * Whether a task matches. t: title, body (description and comments), labels, priority, due, project (the name).
   * @param {any} e the tree from parse
   * @param {{ title?: string, body?: string, labels?: string[], priority?: string, due?: string, project?: string }} t
   * @param {string} today YYYY-MM-DD
   * @returns {boolean}
   */
  function test(e, t, today) {
    if (e.op === '|') return test(e.a, t, today) || test(e.b, t, today);
    if (e.op === '&') return test(e.a, t, today) && test(e.b, t, today);
    if (e.op === '!') return !test(e.a, t, today);
    const day = String(t.due || '').slice(0, 10);
    switch (e.k) {
      case 'today': return day === today;
      case 'tomorrow': return day === plus(today, 1);
      case 'overdue': return !!day && day < today;
      case 'week': return !!day && day >= today && day <= plus(today, 6);
      case 'nodate': return !day;
      case 'prio': return (/^[1-3]$/.test(String(t.priority || '')) ? String(t.priority) : '4') === e.v;
      case 'project': { const n = String(t.project || '').toLowerCase(); return n === e.v || n.startsWith(e.v); }
      case 'label': return (t.labels || []).some((l) => l.toLowerCase() === e.v);
      default: return `${t.title || ''}\n${t.body || ''}\n${(t.labels || []).join(' ')}`.toLowerCase().includes(e.v);
    }
  }

  const api = { parse, test, plus };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else /** @type {any} */ (root).TaskFilter = api;
})(typeof window === 'object' ? window : globalThis);
