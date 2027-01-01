// @ts-check
// The automations window (t252): the list, the settings, an automation with its runs, and a single run; screens 02–06 of the sample in spikes\t252-auto\mockup\.
// The data comes from the main process (plugins\automations\app.js) through window.auto; the window reads no files. The agent's answer is shown as plain text:
// we do not parse markup, so that text from the network cannot become page code.
(function () {
  const w = /** @type {any} */ (window);
  const A = w.auto;
  const I18n = w.I18n;
  const Icons = w.Icons;
  const t = (/** @type {string} */ k, /** @type {string} */ ru, /** @type {any} */ v) => I18n.t(`auto.${k}`, ru, v);
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const esc = (/** @type {any} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** @type {Record<string, string>} */
  const ICONS = {
    plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="M7 4l13 8-13 8z"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="M5 12l5 5 9-10"/>', folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
    bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
    sidebar: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
    back: '<path d="M15 5l-7 7 7 7"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const ic = (/** @type {string} */ n, s = 14, c = '') => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${c ? ` style="color:${c}"` : ''}>${ICONS[n]}</svg>`;
  const DAYS = () => [t('d0', 'вс'), t('d1', 'пн'), t('d2', 'вт'), t('d3', 'ср'), t('d4', 'чт'), t('d5', 'пт'), t('d6', 'сб')];
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');

  /** agents, codexModels, codexDefault are for the "Agent" and "Model" lists (t1908); keySet tells whether the "Credits" API key is set (t1909, the "Payment" list); spend is the month's spending (t1910). @type {{ projects: { path: string, name: string, color: string }[], filter: string, items: any[], agents?: { id: string, title: string }[], codexModels?: string[], codexDefault?: string, keySet?: boolean, spend?: any }} */
  let data = { projects: [], filter: '', items: [] };
  /** The screen: list | edit | auto | run. */
  let view = { name: 'list', dir: '', stamp: '', chip: '', fresh: false, show: '', back: 'list', sec: 'main' };
  /** @type {any} */
  let runCache = null;

  // ---- Words ----
  /** Time as: today 09:00, yesterday 09:00, tomorrow 09:00, 15.10 18:00. @param {Date} d */
  function when(d) {
    if (!d || isNaN(d.getTime())) return '—';
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const day = (/** @type {number} */ k) => { const x = new Date(); x.setDate(x.getDate() + k); return x.toDateString(); };
    if (d.toDateString() === day(0)) return t('today', 'сегодня {hm}', { hm });
    if (d.toDateString() === day(-1)) return t('yesterday', 'вчера {hm}', { hm });
    if (d.toDateString() === day(1)) return t('tomorrow', 'завтра {hm}', { hm });
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hm}`;
  }
  /** A run's time from its name YYYY-MM-DD_HHMMSS. @param {string} s */
  const stampDate = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : new Date(NaN); };
  const money = (/** @type {any} */ n) => (typeof n === 'number' ? `$${n.toFixed(2).replace('.', ',')}` : '—');
  // A run's price: under $0.10, or when rounding would hide an excess over the limit ($0.0128 at $0.01 would show as "$0.01"), it is shown to the thousandth.
  // A trailing zero in the thousandths is dropped ($0.050 shows as "$0.05"), except when without it the excess would not be visible.
  const cost = (/** @type {any} */ n, /** @type {any} */ budget, unknown = false) => {
    // Stopped before an event with a price (t1903): the price is "unknown", not zero and not a dash.
    if (typeof n !== 'number' && unknown) return t('costUnknown', 'цена неизвестна');
    if (typeof n !== 'number') return money(n);
    const over = typeof budget === 'number' && n > budget && n.toFixed(2) === budget.toFixed(2);
    if (!over && !(n < 0.1)) return money(n);
    if (n > 0 && n < 0.0005) return '<$0,001';
    const s = n.toFixed(3);
    return `$${(over || !s.endsWith('0') ? s : s.slice(0, -1)).replace('.', ',')}`;
  };
  // A run's price from its result. If there is no price but the run on a key entered the limit by budget (t1947, costEstimate), it shows "≈$0.30" with an "estimate" note:
  // this is not a real price. long is the run card: the note is in words; in the list and the history it is a tooltip.
  const runCost = (/** @type {any} */ r, /** @type {any} */ budget, long = false) => {
    const e = r && typeof r.costEstimate === 'number' && r.costEstimate > 0 && typeof r.cost !== 'number' ? r.costEstimate : null;
    if (e === null) return cost(r && r.cost, budget, r && r.costUnknown);
    // A batch (t2139): the price has not arrived yet or is unknown; it has its own explanation, and nobody stopped the run.
    if (r.batch) return `<span class="est" title="${esc(r.batch.state === 'sent' ? t('bt.costWait', 'Оценка «в худшем случае». Настоящая цена придёт с итогом пачки') : t('bt.costLost', 'Настоящая цена неизвестна. В лимите месяца стоит оценка «в худшем случае»'))}">≈${bMoney(e)}${long ? ` <span class="faint">${esc(t('bt.costEst', 'оценка «в худшем случае»'))}</span>` : ''}</span>`;
    const hint = esc(t('costEstimateHint', 'Цена не пришла: прогон остановлен до итога. В лимит месяца вошёл его бюджет — это оценка, а не настоящая цена'));
    return `<span class="est" title="${hint}">≈${money(e)}${long ? ` <span class="faint">${esc(t('costEstimate', 'оценка по бюджету'))}</span>` : ''}</span>`;
  };
  // Something is not in order: bwarn asks to look, bbad stops the work. The class has the colour (window.html), the sign says it without one: in Light the words are plain.
  const toned = (/** @type {string} */ tone) => (tone ? `<i class="k-sign" data-k="${tone === 'bbad' ? 'stopped' : 'warn'}"></i> ` : '');
  /** A card that warns. @param {string} tone @param {string} html already escaped @param {string} [id] */
  const toneCard = (tone, html, id = '') => `<div class="card ${tone}"${id ? ` id="${id}"` : ''}><div class="bnote">${toned(tone)}${html}</div></div>`;
  const MODELS = ['auto', 'haiku', 'sonnet', 'opus'];
  /** The limit from the file: for a description with an error, only if it is written as a number. @param {any} a */
  const budgetOf = (a) => (a.cfg ? a.cfg.budget : a.raw && typeof a.raw.budget === 'number' ? a.raw.budget : undefined);
  /** @param {any} r */
  function repeatText(r) {
    if (!r) return '—';
    if (r.kind === 'daily') return t('rep.daily', 'каждый день {time}', r);
    if (r.kind === 'weekdays') return t('rep.weekdays', 'по будням {time}', r);
    if (r.kind === 'weekly') return t('rep.weekly', 'раз в неделю, {day} {time}', { ...r, day: DAYS()[r.day] });
    if (r.kind === 'once') { const [y, m, d] = String(r.date).split('-'); return t('rep.once', 'один раз, {d}.{m}.{y} {time}', { ...r, y, m, d }); }
    return I18n.n('auto.rep.hours', r.hours, ['каждый {n} час', 'каждые {n} часа', 'каждые {n} часов']);
  }
  // The run's agent (t1908, the automation functions spec, item 1): with no agent key it is claude, as before t1908.
  const agentOf = (/** @type {any} */ c) => (c && typeof c.agent === 'string' && c.agent ? c.agent : 'claude');
  /** The agent's models for the "Model" list: auto goes first (for claude "Auto (sonnet)", for codex "as in codex settings"). @param {string} agent */
  const modelsOf = (agent) => (agent === 'codex' ? ['auto', ...(Array.isArray(data.codexModels) ? data.codexModels : [])] : MODELS);
  const modelText = (/** @type {string} */ m, agent = 'claude') => (m !== 'auto' ? m : agent === 'codex'
    ? t('model.codexAuto', 'как в настройках codex ({m})', { m: data.codexDefault || t('model.codexDefault', 'по умолчанию') }) : t('model.auto', 'Авто (sonnet)'));
  // The form's list shows the name and how the model differs (d156): a person cannot choose by the single word "haiku".
  /** @type {Record<string, () => string>} */
  const MODEL_NOTE = { haiku: () => t('model.haikuNote', 'быстрая и дешёвая'), sonnet: () => t('model.sonnetNote', 'обычная работа'), opus: () => t('model.opusNote', 'самая умная, дороже всех') };
  const modelLong = (/** @type {string} */ m, agent = 'claude') => (agent !== 'codex' && MODEL_NOTE[m] ? `${m} — ${MODEL_NOTE[m]()}` : modelText(m, agent));
  /** The run's agent and model for the history (t1908): "codex · gpt-6-luna"; runs before t1908 have no agent in the result, only a model. @param {any} r */
  // A script (t1911): "script · node"; in a combination where an agent followed the script, the agent and model with an "after the script" note.
  const runModel = (r) => (r.batch ? `${t('bt.tag', 'пачка')}${r.model ? ` · ${r.model}` : ''}` : r.agent ? `${r.script ? `${t('afterScript', 'после скрипта')}: ` : ''}${r.agent} · ${r.model || t('model.codexDefault', 'по умолчанию')}`
    : r.script ? `${t('script', 'скрипт')} · ${r.script.runner || '—'}` : r.model || '—');
  /** The script's state in words (t1911): allowed, waiting for a "yes", changed, or file not read. @param {any} s */
  const scriptStateText = (s) => (!s ? '' : s.code === 'ok' ? t('sc.ok', 'разрешён') : s.code === 'changed' ? t('sc.changed', 'изменился после вашего «да» — автоматизация стоит, посмотрите и разрешите заново')
    : s.code === 'bad' ? t('sc.bad', 'не прочитан: {e}', { e: s.error || '—' })
    // Network commands (t2034): the ordinary "yes" is there but the red one is not, so it is held.
    : s.code === 'net' ? t('sc.net', 'ходит в сеть ({list}) — нужно отдельное красное «да», без него не запустится', { list: (s.net || []).join(', ') })
    : t('sc.none', 'ждёт вашего «да» — без него не запустится'));
  /** The skill's state in words (t1912): allowed, waiting for a "yes", changed, or not found. @param {any} s */
  const skillStateText = (s) => (!s ? '' : s.code === 'ok' ? t('skl.ok', 'разрешён') : s.code === 'changed' ? t('skl.changed', 'изменился после вашего «да» — автоматизация стоит, посмотрите и разрешите заново')
    : s.code === 'bad' ? t('skl.bad', 'не найден: {e}', { e: s.error || '—' }) : t('skl.none', 'ждёт вашего «да» — без него агент не запустится'));
  /**
   * A command outside the computer (t1912, item 18; the whitelist is t1978): a copy of store.externalOf for the live hint in the form and the template labels;
   * the main process decides, and this is only a hint. The body is identical to the letter (the window loads page.js with a script tag, and there is no module shared with store.js):
   * edit store.js first, then run node spikes\t1978-whitelist\sync-page.js; the t1978 probe compares the text and the answers.
   * @param {string} cmd
   */
  function externalOf(cmd) {
    const s = String(cmd || '').trim();
    if (!s) return '';
    const words = s.split(/\s+/).map((w) => w.replace(/^["']+|["']+$/g, ''));
    const prog = (words[0].split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
    if (prog === 'ssh' || prog === 'scp' || prog === 'curl') return prog;
    const rest = words.slice(1).map((w) => w.toLowerCase());
    if (prog === 'git' && rest.includes('push')) return 'git push';
    if (prog === 'npm' && (rest.includes('publish') || rest.includes('pub'))) return 'npm publish';
    // The whitelist (t1978): commands known to be local and read-only, which start no other programs and do not go to the network themselves.
    const LOCAL = ['dir', 'ls', 'tree', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'findstr', 'diff', 'cmp', 'cut', 'uniq', 'stat', 'file', 'du', 'df',
      'pwd', 'date', 'echo', 'ver', 'whoami', 'hostname', 'uname', 'where', 'which', 'md5sum', 'sha256sum'];
    const GIT_READ = ['status', 'log', 'diff', 'show', 'blame', 'shortlog', 'describe', 'rev-parse', 'ls-files'];
    const EXACT = ['claude --version', 'codex --version', 'git --version'];
    const WRAPPERS = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh', 'wsl', 'env', 'npx', 'node', 'deno', 'bun',
      'python', 'python3', 'py', 'pythonw', 'perl', 'ruby', 'php', 'cscript', 'wscript', 'mshta', 'rundll32', 'start', 'call', 'xargs', 'busybox'];
    const bare = s.replace(/["']/g, '');
    const norm = (/** @type {string} */ w) => w.replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com)$/, '');
    const base = (/** @type {string} */ w) => (w.replace(/["']/g, '').split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
    if (bare.split(/[\s=,]+/).some((w) => WRAPPERS.includes(base(w)) || WRAPPERS.includes(norm(w)))) return 'wrapper';
    // A network path is two slashes in a row in any combination (\\, //, \/, /\) and the \??\ prefix (\??\UNC\server): Windows and Git Bash treat them as an address.
    if (/[\\/]{2}|[\\/]\?\?[\\/]|@|\b(https?|s?ftps?|ssh|smb|file|git):/i.test(bare)) return 'address';
    // A line break, control characters and a comma are red: two commands in one line, and gluing to a neighbouring permission in --allowedTools.
    if (/[\u0000-\u001f\u007f\u0085\u2028\u2029,]/.test(s)) return 'other';
    if (EXACT.includes(bare.split(/\s+/).join(' ').toLowerCase())) return '';
    const first = norm(words[0]);
    if (LOCAL.includes(first)) return '';
    if (first === 'git' && words.length > 1 && GIT_READ.includes(norm(words[1]))) return '';
    return 'other';
  }
  /**
   * A copy of store.externalFor (t2057, d930): with "Write to the project folder", git with any subcommand is red, because the agent can write a program into .git/config.
   * @param {string} cmd @param {boolean} write
   */
  function extOf(cmd, write) {
    const k = externalOf(cmd);
    if (k || !write) return k;
    const first = (String(cmd || '').trim().split(/\s+/)[0] || '').replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
    return first === 'git' ? 'git' : '';
  }
  /** The agent's label in the "Agent" list: the name from the program's catalogue; a saved one that is not found gets a note. @param {string} id */
  const agentTitle = (id) => { const a = (Array.isArray(data.agents) ? data.agents : []).find((x) => x.id === id); return a ? a.title || id : t('agentMissing', '{a} — не установлен', { a: id }); };
  /** @param {number} ms */
  function lasted(ms) {
    if (!(ms >= 0)) return '—';
    const s = Math.round(ms / 1000);
    return s < 60 ? t('sec', '{s} с', { s }) : t('min', '{m} мин {s} с', { m: Math.floor(s / 60), s: pad(s % 60) });
  }
  // ---- The "batch" kind (t2139) ----
  /** A run's batch state in words; '' means the run is not a batch or the batch never went (a refusal or a skip uses ordinary words). @param {any} r */
  function batchStatus(r) {
    const b = r && r.batch;
    if (!b || typeof b !== 'object') return '';
    const ok = Number(b.ok) || 0, failed = Number(b.failed) || 0;
    const st = (/** @type {string} */ cls, /** @type {string} */ icon, /** @type {string} */ words) => `<span class="st ${cls}">${ic(icon, 13)}${esc(words)}</span>`;
    if (b.state === 'sent') return st('run', 'clock', t('bt.sent', 'Отправлено, ждём итог'));
    if (b.state === 'done') return !failed ? st('ok', 'check', t('bt.done', 'Готово: удачных {ok}', { ok }))
      : ok ? st('lim', 'check', t('bt.partly', 'Готово: удачных {ok}, неудачных {failed}', { ok, failed })) : st('err', 'x', t('bt.none', 'Все запросы неудачны: {failed}', { failed }));
    if (b.state === 'expired') return st('err', 'x', t('bt.expired', 'Истекла: удачных {ok}, неудачных {failed}', { ok, failed }));
    if (b.state === 'canceled') return st('lim', 'stop', t('bt.canceled', 'Отменена: удачных {ok}, неудачных {failed}', { ok, failed }));
    if (b.state === 'lost') return st('err', 'x', t('bt.lost', 'Потеряна: итог не забран'));
    if (b.state === 'removed') return st('lim', 'x', t('bt.removed', 'Убрана из списка'));
    if (b.state === 'unknown') return st('err', 'x', t('bt.unknown', 'Неизвестно, ушла ли пачка'));
    return '';
  }
  /** What the state means, in one phrase on the run screen. @param {any} b */
  function batchMeans(b) {
    return b.state === 'sent' ? t('bt.sentLong', 'Пачка у сервера. Итог придёт сам, обычно меньше чем за час, самое большее за сутки. Уведомление придёт и при закрытом окне.')
      : b.state === 'done' ? (!Number(b.failed) ? t('bt.doneLong', 'Сервер ответил на все запросы.') : t('bt.partlyLong', 'Часть запросов не удалась. Какие и почему — в итоге пачки.'))
      : b.state === 'expired' ? t('bt.expiredLong', 'Сервер не успел за 24 часа. За невыполненные запросы деньги не берутся.')
      : b.state === 'canceled' ? t('bt.canceledLong', 'Пачку отменили. Деньги взяты только за то, что сервер успел сделать.')
      : b.state === 'lost' ? t('bt.lostLong', 'Ответы уже удалены с сервера: он хранит их 29 дней. Настоящая цена неизвестна, в лимите месяца осталась оценка.')
      : b.state === 'removed' ? t('bt.removedLong', 'Пачку убрали из списка до того, как пришёл итог. Настоящая цена неизвестна, в лимите месяца осталась оценка.')
      : b.state === 'unknown' ? t('bt.unknownLong', 'Связь оборвалась во время отправки. Посмотрите список пачек проекта: программа в этот срок повторно не отправит.') : '';
  }
  /** Whether there is something to open: the result is written when the batch is closed and not removed from the list. @param {any} r */
  const batchHasFile = (r) => !!(r && r.batch && r.batch.pack && r.batch.folder && ['done', 'expired', 'canceled', 'lost'].includes(r.batch.state));
  /** A batch's money: shown to a tenth of a cent, because a small batch costs a fraction of a cent. @param {any} n */
  const bMoney = (n) => (typeof n !== 'number' ? '—' : n > 0 && n < 0.1 ? cost(n, undefined) : money(n));
  /** An approximate price: below a tenth of a cent it shows "<$0.001" without the second sign. @param {any} n */
  const approx = (n) => { const s = bMoney(n); return s.startsWith('<') ? s : `≈${s}`; };
  /** "What it does" in plain words: the recipe or the start of the instruction, the files, the model, the web search. @param {any} a */
  function batchWhat(a) {
    const c = a.cfg || {}, b = c.batch || {}, x = a.batch || {};
    const one = String(b.prompt || '').replace(/\s+/g, ' ').trim();
    const what = one ? `«${one.length > 70 ? `${one.slice(0, 69)}…` : one}»` : t('bt.recipe', 'рецепт «{name}»', { name: x.recipeName || b.recipe || '—' });
    const src = [];
    if (typeof x.files === 'number') src.push(t('bt.files', 'файлов сейчас: {n}', { n: x.files }));
    else if ((b.files || []).length) src.push(t('bt.filesNo', 'файлы не посчитаны: {why}', { why: x.error || '—' }));
    if (x.lines) src.push(t('bt.lines', 'строк: {n}', { n: x.lines }));
    return [...src, t('bt.model', 'модель {m}', { m: c.model }), x.web ? t('bt.webYes', 'с веб-поиском') : t('bt.webNo', 'без веб-поиска'), what].join(' · ');
  }
  /**
   * What the person pays for (t2139), the confirmation screen: the whole instruction, the source, the price, the threshold, the limit and how many batches per month.
   * If no limit is recorded, the field for it is right here and the "yes" button is locked. @param {any} a @param {any} b the auto:review answer (batch)
   */
  function batchPanel(a, b) {
    const cell = (/** @type {string} */ id, /** @type {string} */ k, /** @type {string} */ v, /** @type {string} */ tone = '') => `<div id="${id}">${esc(k)}<b${tone ? ` class="${tone}"` : ''}>${toned(tone)}${esc(v)}</b></div>`;
    const note = (/** @type {string} */ id, /** @type {string} */ tone, /** @type {string} */ s) => `<div id="${id}" class="bnote${tone ? ` ${tone}` : ''}">${toned(tone)}${esc(s)}</div>`;
    const num = (/** @type {number} */ n) => Number(n || 0).toLocaleString(I18n.lang() || 'ru');
    const c = a.cfg || {};
    let h = `<div class="lab" style="padding:4px 20px 4px">${b.recipeName && !(c.batch && c.batch.prompt) ? esc(t('bt.instrRecipe', 'Указание для каждого запроса — рецепт «{name}»', { name: b.recipeName })) : esc(t('bt.instr', 'Указание для каждого запроса'))}</div>
      <div class="panel" id="batchText" style="flex:none;max-height:220px">${esc(b.instruction || '—')}</div>
      ${b.lines.length ? `<div class="lab" style="padding:12px 20px 4px">${esc(t('bt.lineList', 'Строки'))} (${b.lines.length})</div><div class="panel" id="batchLines" style="flex:none;max-height:160px">${esc(b.lines.join('\n'))}</div>` : ''}
      <div class="card" style="margin-top:10px">`;
    if (b.files.length) h += cell('batchFiles', t('bt.masks', 'Маски файлов'), b.files.join(', ')) + cell('batchCount', t('bt.nowFiles', 'Подходит файлов сейчас'), b.fileCount === undefined ? '—' : b.fileTotal > b.fileCount ? t('bt.goFiles', '{n}, из них уйдёт {go}', { n: b.fileTotal, go: b.fileCount }) : String(b.fileCount));
    h += cell('batchChars', t('bt.volume', 'Объём'), b.chars === undefined ? '—' : t('bt.volumeN', 'запросов: {n}, знаков: {c}', { n: num(b.count), c: num(b.chars) }))
      + cell('batchModel', t('fModel', 'Модель'), b.modelId || b.model) + cell('batchWeb', t('bt.web', 'Веб-поиск'), b.web ? t('bt.yes', 'да') : t('bt.no', 'нет'));
    if (b.skipped && b.skipped.length) h += note('batchSkipped', 'bwarn', t('bt.skipped', 'Не уйдут: {list}', { list: b.skipped.map((/** @type {any} */ s) => `${s.file} (${s.why})`).join(', ') + (b.skippedMore ? ` … +${b.skippedMore}` : '') }));
    h += `</div><div class="card" id="batchCost">`;
    h += cell('batchTypical', t('bt.typical', 'Одна пачка обычно'), b.priced ? approx(b.typical) : '—')
      + cell('batchWorst', t('bt.worst', 'В худшем случае'), b.priced ? bMoney(b.worst) : '—', b.priced && b.worst > b.cap ? 'bbad' : '')
      + cell('batchCap', t('bt.cap', 'Порог одной пачки'), money(b.cap))
      + cell('batchMonth', t('bt.perMonth', 'По расписанию'), `${repeatText(c.repeat)} — ${b.once ? t('bt.onceN', 'одна пачка') : t('bt.perMonthN', 'пачек в месяц: {n}', { n: b.perMonth })}`)
      + cell('batchMonthCost', t('bt.monthCost', 'За месяц, обычно и в худшем случае'), b.priced ? `${approx(b.typical * b.perMonth)} / ${bMoney(b.worst * b.perMonth)}` : '—')
      + cell('batchLimit', t('bt.limit', 'Месячный лимит на API-ключе'), b.limitSet ? t('bt.limitN', '{limit}, уже занято {busy}', { limit: money(b.limit), busy: money(b.busy) }) : t('bt.limitNo', 'не записан; уже занято {busy}', { busy: money(b.busy) }), b.limitSet ? '' : 'bbad');
    h += note('batchHow', '', t('bt.how', 'Это оценка по длине текста, без обращения к серверу. Число файлов и цена считаются заново перед каждой отправкой. Дороже порога или остатка лимита — пачка не уйдёт, и вы получите уведомление.'));
    if (b.web && b.searchUsd) h += note('batchWebNote', 'bwarn', t('bt.webNote', 'Веб-поиск платный и без скидки: {usd} за поиск. В цену «обычно» поиски не входят, в худший случай — входят.', { usd: bMoney(b.searchUsd) }));
    if (b.error) h += note('batchErr', 'bbad', b.error);
    else if (!b.count) h += note('batchErr', 'bbad', t('bt.empty', 'Сейчас под маски не подходит ни один файл: отправлять нечего.'));
    else if (!b.priced) h += note('batchErr', 'bbad', t('bt.unpriced', 'Цены модели {model} нет в таблице «Пачек»: оценить пачку нельзя, она не уйдёт. Попросите агента сменить модель: {models}.', { model: b.modelId, models: b.pricedModels }));
    else if (b.worst > b.cap) h += note('batchErr', 'bbad', t('bt.overCap', 'В худшем случае дороже порога: с такими файлами пачка не уйдёт.'));
    else if (b.limitSet && b.worst > b.limit - b.busy) h += note('batchErr', 'bbad', t('bt.overLimit', 'Остатка месячного лимита на такую пачку не хватит: она не уйдёт.'));
    if (!b.keySet) h += note('batchKey', 'bwarn', t('payNoKey', 'Ключ не задан: «Настройки» → «Кредиты API». Без него прогон не начнётся'));
    h += '</div>';
    if (!b.limitSet) h += `<div class="card" id="batchNoLimit"><div class="bnote bbad">${toned('bbad')}${esc(t('bt.noLimit', 'Включить нельзя: не записан месячный лимит денег на API-ключе. Запишите его здесь или в списке автоматизаций — «Изменить лимит».'))}</div>
      <div class="rowf"><label for="revLimitIn">${esc(t('spend.limitLabel', 'Лимит в месяц, $'))}</label><input class="k-box" type="number" id="revLimitIn" min="0.01" step="0.5" style="width:90px"><button class="bbtn btn small" id="revLimitSave" style="width:auto">${esc(t('bt.limitSave', 'Записать лимит'))}</button><span class="msg" id="revLimitMsg"></span></div></div>`;
    return h;
  }
  /** The batch card on the run screen. @param {any} r */
  function batchRunCard(r) {
    const b = r.batch || {};
    const cell = (/** @type {string} */ k, /** @type {string} */ v) => `<div>${esc(k)}<b>${v}</b></div>`;
    const ended = b.ok !== undefined;
    return `<div class="card" id="batchRun">${batchMeans(b) ? `<div style="flex-basis:100%" id="batchMeans">${esc(batchMeans(b))}</div>` : ''}
      ${b.pack ? cell(t('bt.pack', 'Пачка'), esc(b.pack)) : ''}${b.count !== undefined ? cell(t('bt.requests', 'Запросов'), esc(b.count)) : ''}
      ${ended && b.state !== 'removed' ? cell(t('bt.okN', 'Удачных'), esc(b.ok)) + cell(t('bt.failedN', 'Неудачных'), esc(b.failed)) : ''}
      ${typeof b.worst === 'number' ? cell(t('bt.estWas', 'Оценка: обычно / в худшем случае'), `${bMoney(b.typical)} / ${bMoney(b.worst)}`) : ''}
      ${typeof b.cap === 'number' ? cell(t('bt.cap', 'Порог одной пачки'), money(b.cap)) : ''}
      ${b.finished ? cell(t('bt.finished', 'Итог пришёл'), esc(when(new Date(b.finished)))) : ''}</div>`;
  }

  /** A run's result in words and colour. @param {any} r */
  function status(r) {
    const s = r ? r.status : '';
    // A batch (t2139) is checked before "quiet": a successful send is quiet, but the person needs to see "sent".
    const bs = batchStatus(r);
    if (bs) return bs;
    // Permission refusals (run.js writes denials into the result .json): a plain "Done" without them hid that part of the task was not done (d141).
    if (s === 'done' && r.denials > 0) return `<span class="st lim">${ic('check', 13)}${t('st.doneDenied', 'Готово, отказов: {n}', { n: r.denials })}</span>`;
    if (s === 'done' && r.quiet) return `<span class="st off">${ic('check', 13)}${t('st.quiet', 'Тихо — сообщить нечего')}</span>`;
    // A script without an agent (t1911): code 1 means "something to report"; code 0 means "quiet", handled by the line above; any other code is "Error".
    if (s === 'done' && r.script && !r.agent) return `<span class="st ok">${ic('check', 13)}${t('st.news', 'Есть что сообщить')}</span>`;
    if (s === 'done') return `<span class="st ok">${ic('check', 13)}${t('st.done', 'Готово')}</span>`;
    if (s === 'budget') return `<span class="st lim">${ic('stop', 12)}${t('st.budget', 'Остановлен лимитом')}</span>`;
    if (s === 'skipped') return `<span class="st lim">${ic('stop', 12)}${t('st.skipped', 'Пропущен: {why}', { why: (Array.isArray(r.reasons) ? r.reasons : []).join('; ') || '—' })}</span>`;
    if (s === 'cancelled') return `<span class="st lim">${ic('stop', 12)}${t('st.cancelled', 'Остановлен вами')}</span>`;
    if (s === 'stopped') return `<span class="st lim">${ic('stop', 12)}${t('st.stopped', 'Остановлен по времени')}</span>`;
    if (s === 'refused' && r.scriptState === 'changed') return `<span class="st err">${ic('x', 13)}${t('st.scriptChanged', 'Стоит: скрипт изменился')}</span>`;
    if (s === 'refused' && r.scriptState === 'net') return `<span class="st err">${ic('x', 13)}${t('st.scriptNet', 'Стоит: скрипт ходит в сеть, нет красного «да»')}</span>`;
    if (s === 'refused' && r.scriptState === 'sites') return `<span class="st err">${ic('x', 13)}${t('st.sitesEmpty', 'Стоит: нет адресов сайтов')}</span>`;
    if (s === 'refused' && r.scriptState === 'none') return `<span class="st err">${ic('x', 13)}${t('st.scriptNone', 'Стоит: скрипт не разрешён')}</span>`;
    // Permissions (t1912): a skill or a command outside the computer without a "yes".
    if (s === 'refused' && r.permState === 'skill-changed') return `<span class="st err">${ic('x', 13)}${t('st.skillChanged', 'Стоит: скилл изменился')}</span>`;
    if (s === 'refused' && (r.permState === 'skill-none' || r.permState === 'skill-bad')) return `<span class="st err">${ic('x', 13)}${t('st.skillNone', 'Стоит: скилл не разрешён')}</span>`;
    if (s === 'refused' && r.permState === 'ext-none') return `<span class="st err">${ic('x', 13)}${t('st.extNone', 'Стоит: команда не разрешена')}</span>`;
    if (s === 'refused') return `<span class="st err">${ic('x', 13)}${t('st.refused', 'Отказ до запуска')}</span>`;
    if (s === 'error') return `<span class="st err">${ic('x', 13)}${t('st.error', 'Ошибка')}</span>`;
    return `<span class="st err">${ic('x', 13)}${t('st.broken', 'Прерван')}</span>`;
  }
  const running = () => `<span class="st run"><span class="dot"></span>${t('st.running', 'Идёт сейчас')}</span>`;
  const projectOf = (/** @type {string} */ p) => data.projects.find((x) => x.path.toLowerCase() === String(p).toLowerCase());
  const projectName = (/** @type {string} */ p) => (p ? (projectOf(p) || { name: p.split(/[\\/]/).pop() }).name : t('common', 'Общая'));
  const itemOf = (/** @type {string} */ dir) => data.items.find((i) => i.dir === dir);
  // A description with an error has no cfg, so the name comes from the file as written (raw), at most 200 characters, as in the form.
  const rawName = (/** @type {any} */ i) => { const s = i.raw && typeof i.raw.name === 'string' ? i.raw.name.trim() : ''; return s.length > 200 ? `${s.slice(0, 200)}…` : s; };
  const nameOf = (/** @type {any} */ i) => (i.cfg && i.cfg.name) || rawName(i) || i.id;

  // ---- Screen 02–03: the list ----
  /** @param {any} a */
  function row(a) {
    const color = a.project ? (projectOf(a.project) || {}).color || '' : '';
    const p = rowLine(a);
    const last = a.running ? `${running()}<div class="w">${when(new Date(a.running.start))}</div>`
      : a.last ? `${status(a.last)}<div class="w">${when(stampDate(a.last.stamp))}</div>` : `<span class="st off">—</span><div class="w">${t('never', 'ещё не было')}</div>`;
    const next = !a.on ? `<span class="faint">${t('off', 'выключена')}</span>` : a.next ? `${t('next', 'Следующий:')}<br>${when(new Date(a.next))}` : '—';
    const right = a.foreign ? `<button class="bbtn btn small" data-on="${esc(a.dir)}">${isBatch(a) ? t('rev.viewAll', 'Посмотреть и включить') : t('enable', 'Включить')}</button>`
      : `<button class="sw${a.on ? ' on' : ''}" data-toggle="${esc(a.dir)}" title="${a.on ? t('turnOff', 'Выключить') : t('turnOn', 'Включить')}"></button>`;
    // The row is a grid of the header's columns (D-21, t671): a 30×30 tile in the project's colour (grey for shared ones), and the new-result mark is a capsule.
    return `<div class="row${a.foreign ? ' foreign' : ''}${a.on ? '' : ' disabled'}${a.error ? ' broken' : ''}" data-open="${esc(a.dir)}">
      <div class="who"><span class="tile"${color ? ` style="--tc:${esc(color)}"` : ''}>${ic('clock', 15)}</span>
      <div class="text"><span class="n"><span class="nm">${esc(nameOf(a))}</span>${a.batch ? `<span class="tag" data-batchtag>${esc(t('bt.tag', 'пачка'))}</span>` : ''}${a.unseen ? `<span class="dot new">${t('unseen', 'Новый результат')}</span>` : ''}</span><span class="p">${esc(p)}</span>${a.batch ? `<span class="p" data-batchwhat title="${esc(batchWhat(a))}">${esc(batchWhat(a))}</span>` : ''}</div></div>
      <div class="col">${last}</div><div class="col2">${next}</div><div class="col3">${a.last ? runCost(a.last, budgetOf(a)) : '—'}</div><div class="col4">${right}</div></div>`;
  }

  /** The second line under the name, by importance (N9): an error, came with the folder, an agent's edit, switched itself off, a script or permissions waiting for a "yes", events, a repeat. @param {any} a */
  function rowLine(a) {
    // An error outranks "came with the folder": the button on the right says that it needs to be switched on.
    return a.error ? t('broken', 'описание не читается: {e}', { e: a.error })
      : a.foreign ? t('foreign', 'пришла с папкой проекта — включите на этом компьютере')
      : a.agent === 'foreign' ? t('foreign', 'пришла с папкой проекта — включите на этом компьютере')
      : a.agent ? (a.agent === 'new' ? t('rev.rowNew', 'создал агент — посмотрите и включите') : a.agent === 'outside' ? t('rev.rowOutside', 'изменено мимо окна — посмотрите «было — стало» и включите') : t('rev.rowEdit', 'изменил агент — посмотрите «было — стало» и включите'))
      // Switched itself off after failures in a row (t2035): the reason for the last failure and how to switch it on.
      : a.selfOff ? t('stop.row', 'выключена сама: сбоев подряд — {n}, последний: {why}. Включите переключателем, когда причина устранена', { n: a.selfOff.n, why: a.selfOff.error })
      : a.script && a.script.code !== 'ok' ? `${t('fScriptShort', 'Скрипт')}: ${scriptStateText(a.script)}`
      : a.perms && !a.perms.ok ? t('permsWait', 'Права ждут вашего «да» — без него агент не запустится')
      : a.cfg && !a.cfg.repeat && a.cfg.events ? eventsText(a.cfg.events) : repeatText(a.cfg && a.cfg.repeat);
  }

  // ---- Screen 5, card 2 (t2162): the filter column on the left and a table, only in the Kermach and Termius Dark appearances ----
  // No theme draws the old list (listScreen, row) any more.
  const newUi = () => { const de = document.documentElement; const u = (de && de.dataset && de.dataset.ui) || 'termius'; return u === 'kermach' || u === 'termius'; };
  /** Search by name and task (question 6; the field is in the column while the window has no shared header). */
  let query = '';
  /** The "Agent deleted..." banners whose "How to restore" is expanded. @type {Set<string>} */
  const trashOpen = new Set();
  /** The remembered filter: the "Show" and "Where it works" columns survive closing the window. */
  const KEEP = 'kermach.auto.listFilter';
  /** The last run ended badly: an error, a refusal before start, or interrupted. Stops by a limit or by the person, and skips, are not a failure. @param {any} a */
  const lastBad = (a) => !!a.last && !a.running && !['done', 'budget', 'skipped', 'cancelled', 'stopped'].includes(a.last.status);
  /** Red: broken and will not pass by itself: a description with an error, switched itself off, or the last run ended with an error. @param {any} a */
  const badOf = (a) => !!a.error || !!a.selfOff || lastBad(a);
  /** "Need attention" (question 2, A): will not run or will not switch on without the person. @param {any} a */
  const needsOf = (a) => badOf(a) || !!a.foreign || !!a.agent || !!(a.script && a.script.code !== 'ok') || !!(a.perms && !a.perms.ok);
  /** @type {Record<string, (a: any) => boolean>} */
  const SHOWS = { attn: needsOf, running: (a) => !!a.running, off: (a) => !a.on, foreign: (a) => !!a.foreign };
  /** @param {any} a @param {string} chip */
  const placeOk = (a, chip) => !chip || (chip === '_common' ? !a.project : String(a.project).toLowerCase() === chip.toLowerCase());
  /** @param {any} a */
  const queryOk = (a) => { const q = query.trim().toLowerCase(); return !q || `${nameOf(a)}\n${a.task || ''}`.toLowerCase().includes(q); };
  /** @param {any} a */
  const showOk = (a) => (view.fresh ? !!a.unseen : !view.show || !SHOWS[view.show] || SHOWS[view.show](a));
  function keepFilter() {
    try { localStorage.setItem(KEEP, JSON.stringify({ chip: view.chip, show: view.show, fresh: view.fresh })); } catch { /* storage unavailable: the filter is simply not remembered */ }
  }
  /** The filter from last time; if the project no longer exists, "Everywhere". */
  function keptFilter() {
    let k = null;
    try { k = JSON.parse(localStorage.getItem(KEEP) || 'null'); } catch { k = null; }
    if (!k || typeof k !== 'object') return;
    const chip = typeof k.chip === 'string' ? k.chip : '';
    view.chip = !chip || chip === '_common' || projectOf(chip) ? chip : '';
    view.show = typeof k.show === 'string' && (k.show === '' || SHOWS[k.show]) ? k.show : '';
    view.fresh = k.fresh === true;
  }

  /** What stands for a project everywhere: its picture if it has one, otherwise the tile in its colour with its icon (.ptile in ui-kermach.css; the place gives the size). @param {any} p */
  const pTile = (p) => (Icons.isImage(p.image) ? Icons.projectArt({ icon: p.icon || 'folder', image: p.image }, p.color, 20)
    : `<span class="ptile" style="--p:${esc(p.color || 'var(--muted)')}">${Icons.svg(p.icon || 'folder', p.color || '', 14)}</span>`);
  /** A table row: the switch on the left, the name and the importance line, "Where", last, next, price (mockup a13; N7–N13). @param {any} a */
  function rowNew(a) {
    const p = rowLine(a);
    const bad = badOf(a), need = needsOf(a);
    // Important things get a colour and a sign (N9): red means broken, orange means waiting for the person. A repeat is grey.
    const tone = bad ? ' bad' : need ? ' wait' : '';
    // The sign before the reason, unless the row has it already: in the switch's cell (foreign) or beside the last run (it ended badly).
    const sign = !need || a.foreign || (bad && !a.error && !a.selfOff) ? '' : `<i class="k-sign" data-k="${bad ? 'stopped' : 'needs'}"></i> `;
    const last = a.running ? `${glyphed(running(), 'working')}<div class="w">${when(new Date(a.running.start))}</div>`
      : a.last ? `${glyphed(status(a.last), glyphOf(a.last))}<div class="w">${when(stampDate(a.last.stamp))}</div>` : `<span class="st off">—</span><div class="w">${t('never', 'ещё не было')}</div>`;
    const next = !a.on ? `<span class="faint">${t('off', 'выключена')}</span>` : a.next ? when(new Date(a.next)) : '—';
    // Came with the folder (N13): instead of the switch there is a button, wider than the cell and placed to the right of the name; the switch's cell holds the sign "needs you".
    const sw = a.foreign ? `<span class="fmark" title="${esc(t('foreign', 'пришла с папкой проекта — включите на этом компьютере'))}"><i class="k-sign" data-k="needs"></i></span>`
      : `<button class="sw${a.on ? ' on' : ''}" data-toggle="${esc(a.dir)}" title="${a.on ? t('turnOff', 'Выключить') : t('turnOn', 'Включить')}"></button>`;
    const on = a.foreign ? `<button class="bbtn btn small" data-on="${esc(a.dir)}">${isBatch(a) ? t('rev.viewAll', 'Посмотреть и включить') : t('enable', 'Включить')}</button>` : '';
    const where = `<div class="where" title="${esc(projectName(a.project))}">${a.project ? pTile(projectOf(a.project) || {}) : ''}<span class="wn">${esc(projectName(a.project))}</span></div>`;
    return `<div class="row${a.foreign ? ' foreign' : ''}${a.on ? '' : ' disabled'}${a.error ? ' broken' : ''}${need ? ' att' : ''}${tone}" data-open="${esc(a.dir)}">
      <div class="csw">${sw}</div>
      <div class="who"><div class="text"><span class="n">${a.unseen ? `<span class="dot new" title="${esc(t('unseen', 'Новый результат'))}" aria-label="${esc(t('unseen', 'Новый результат'))}"></span>` : ''}<span class="nm">${esc(nameOf(a))}</span>${a.batch ? `<span class="tag" data-batchtag>${esc(t('bt.tag', 'пачка'))}</span>` : ''}</span><span class="p">${sign}${esc(p)}</span>${a.batch ? `<span class="p" data-batchwhat title="${esc(batchWhat(a))}">${esc(batchWhat(a))}</span>` : ''}</div>${on}</div>
      ${where}<div class="col">${last}</div><div class="col2">${next}</div><div class="col3">${a.last ? runCost(a.last, budgetOf(a)) : '—'}</div></div>`;
  }

  /** The spending at the bottom of the column (N6): the month, the key against the limit, the subscription; orange from 80 %, red at 100 %. "Change limit" opens a small dialog. */
  function spendBlock() {
    const s = data.spend;
    if (!s) return '';
    const lang = I18n.lang() || 'ru';
    let mon = '';
    try { mon = new Date(s.from).toLocaleString(lang, { month: 'long' }); } catch { mon = new Date(s.from).toLocaleString('ru', { month: 'long' }); }
    if (lang === 'en' || lang === 'de') mon = mon.charAt(0).toUpperCase() + mon.slice(1);
    const cls = s.over ? ' over' : s.warn ? ' warn' : '';
    const subs = esc(I18n.n('auto.spend.subRuns', s.subRuns, ['по подписке {n} прогон', 'по подписке {n} прогона', 'по подписке {n} прогонов']));
    const pct = s.warn && !s.over ? ` · ${esc(t('spend.warn', '{pct} % лимита', { pct: Math.floor(s.share * 100) }))}` : '';
    const over = s.over ? `<div class="sw2">${t('spend.over', 'лимит исчерпан — прогоны на ключе стоят до 1-го числа')}</div>` : '';
    const unpriced = s.unpriced ? `<span title="${esc(t('spend.unpricedHint', 'Прогон остановлен или оборвался до итога — цена не пришла. Модель успела ответить — в сумму вошла оценка по бюджету; claude вышел без ответа модели — 0 $'))}">${esc(t('spend.unpriced', 'без цены: {n}', { n: s.unpriced }))}</span>` : '';
    const estimated = s.estimated > 0 ? `<span title="${esc(t('costEstimateHint', 'Цена не пришла: прогон остановлен до итога. В лимит месяца вошёл его бюджет — это оценка, а не настоящая цена'))}">${esc(t('spend.estimated', '(из них оценка {sum})', { sum: money(s.estimated) }))}</span>` : '';
    return `<div class="aspend${cls}" id="spendLine"><div class="sh">${esc(t('spend.title', 'Расход за {month}', { month: mon }))}</div>
      <div class="k">${esc(t('spend.keyLine', 'Ключ: {spent} из {limit}', { spent: money(s.spent), limit: money(s.limit) }))}${pct}</div>${over}
      <div>${subs}</div>${unpriced || estimated ? `<div class="faint">${unpriced}${unpriced && estimated ? ' ' : ''}${estimated}</div>` : ''}
      <button class="bbtn btn plain" id="spendEdit" title="${esc(t('spend.editHint', 'Лимит денег в месяц на прогоны с API-ключом. Прогоны по подписке он не касается'))}">${t('spend.edit', 'Изменить лимит')}</button></div>`;
  }

  /** The limit dialog (N6, the 460 "dialog" sample): a field, "Cancel" and "Save", with the same ids as the old field in the row. */
  function limitModal() {
    const s = data.spend;
    if (!view.spendEdit || !s) return '';
    return `<div class="amodal"><div class="abox" role="dialog" aria-label="${esc(t('spend.limitLabel', 'Лимит в месяц, $'))}">
      <div class="bt">${t('spend.limitTitle', 'Лимит денег на прогоны с ключом')}</div>
      <div class="hint">${esc(t('spend.editHint', 'Лимит денег в месяц на прогоны с API-ключом. Прогоны по подписке он не касается'))}</div>
      <label class="lab" for="spendIn">${t('spend.limitLabel', 'Лимит в месяц, $')}</label>
      <input class="k-box" type="number" id="spendIn" min="0.01" step="0.5" value="${esc(String(s.limit))}">
      <span class="msg" id="spendMsg"></span>
      <div class="bb"><span class="sp"></span><button class="bbtn btn plain" id="spendCancel">${t('cancel', 'Отмена')}</button><button class="bbtn btn pri" id="spendSave">${t('save', 'Сохранить')}</button></div></div></div>`;
  }

  /** A column item: a label with "…" and a number on the right. @param {string} attr @param {string} label @param {number} n @param {boolean} on @param {string} [extra] */
  const navItem = (attr, label, n, on, extra = '') => `<button class="ai${on ? ' on' : ''}${extra}" ${attr} title="${esc(label)}"><span class="al">${esc(label)}</span><span class="ac">${n}</span></button>`;

  /**
   * The filter column (t2162). On the card and the run screen (t2165, N31–N32) it is the same column: the screen is to its right, and the filter item leads to the list.
   * mark (t2169): '' means the filter choice is highlighted; 'none' means the "yes" screens and "New", with no item highlighted (N16, N31); 'tpl' means "Templates" is highlighted (a53).
   * When narrower than 1000 pixels (question 7, A) the column hides: a narrow strip with a button stays on the left and the column slides out over the screen (body.navOpen).
   * @param {string} [mark]
   */
  function navNew(mark = '') {
    const chip = view.chip;
    const placed = data.items.filter((a) => placeOk(a, chip) && queryOk(a));
    const cnt = (/** @type {(a: any) => boolean} */ f) => placed.filter(f).length;
    const attn = cnt(needsOf);
    const all = !view.fresh && !view.show && !mark;
    // "Where it works": the projects with automations and the selected one (the window was opened from a project that has none yet).
    const projs = data.projects.filter((p) => data.items.some((a) => a.project.toLowerCase() === p.path.toLowerCase()) || (chip && p.path.toLowerCase() === chip.toLowerCase()));
    const byPlace = (/** @type {string} */ k) => data.items.filter((a) => placeOk(a, k) && queryOk(a)).length;
    const on = (/** @type {boolean} */ b) => !mark && b;
    const tgl = esc(t('navToggle', 'Показать колонку: отбор, расход, шаблоны'));
    let nav = `<div class="arail"><button class="k-ib" id="navTgl" title="${tgl}" aria-label="${tgl}" aria-controls="anav">${ic('sidebar', 16)}</button></div>
      <nav id="anav" class="anav"><button class="bbtn btn pri" id="new">${ic('plus')}<span class="al">${t('new', 'Новая автоматизация')}</span></button>
      <input class="k-box" type="text" id="aSearch" placeholder="${esc(t('search', 'Найти автоматизацию…'))}" aria-label="${esc(t('search', 'Найти автоматизацию…'))}" value="${esc(query)}" spellcheck="false">
      <div class="ascroll"><div class="ah k-head">${t('showGroup', 'Показать')}</div>`;
    nav += navItem('data-show=""', t('chipAll', 'Все'), placed.length, all);
    nav += navItem('data-show="attn"', t('showAttn', 'Требуют внимания'), attn, on(view.show === 'attn'), attn ? ' wait' : '');
    nav += navItem('id="fresh"', t('showFresh', 'С новым результатом'), cnt((a) => !!a.unseen), on(view.fresh));
    nav += navItem('data-show="running"', t('showRunning', 'Работают сейчас'), cnt((a) => !!a.running), on(view.show === 'running'));
    nav += navItem('data-show="off"', t('showOff', 'Выключены'), cnt((a) => !a.on), on(view.show === 'off'));
    nav += `<div class="ah k-head">${t('whereGroup', 'Где работает')}</div>`;
    nav += navItem('data-chip=""', t('whereAll', 'Везде'), byPlace(''), on(!chip));
    nav += navItem('data-chip="_common"', t('commonGroup', 'Общие'), byPlace('_common'), on(chip === '_common'));
    for (const p of projs) {
      nav += `<button class="ai${on(!!chip && chip.toLowerCase() === p.path.toLowerCase()) ? ' on' : ''}" data-chip="${esc(p.path)}" title="${esc(p.name)}">${pTile(p)}<span class="al">${esc(p.name)}</span><span class="ac">${byPlace(p.path)}</span></button>`;
    }
    nav += `</div><div class="afoot">${spendBlock()}<button class="ai tplbtn${mark === 'tpl' ? ' on' : ''}" id="toTpl" title="${esc(t('tmpl.hint', 'Готовые автоматизации: одна кнопка создаёт автоматизацию выключенной'))}">${ic('file')}<span class="al">${t('tmpl.btn', 'Шаблоны')}</span></button></div></nav>`;
    return nav;
  }

  function listScreenNew() {
    const chip = view.chip;
    const one = chip && chip !== '_common' ? projectOf(chip) : null;
    const placed = data.items.filter((a) => placeOk(a, chip) && queryOk(a));
    const shown = placed.filter(showOk);
    const nav = navNew();
    let h =`<div class="amain"><div class="head big"><div class="ht"><h1>${one ? esc(t('projectTitle', 'Автоматизации проекта {name}', { name: one.name })) : t('allTitle', 'Все автоматизации')}</h1>
      <span class="hs">${t('allSub', 'Агент сам выполняет задачи по расписанию')}</span></div></div>`;
    // Came with the project folder (memo 17, item 2; question 3, A): one strip above the table and "Show only them". There is no "Enable all...":
    // a batch needs its price, a script needs its text read, and a command needs its own "yes".
    const foreign = data.items.filter((a) => placeOk(a, chip) && a.foreign).length;
    if (foreign) {
      h += `<div class="fbar" id="foreignBar"><div class="ft"><b>${esc(I18n.n('auto.foreignSum', foreign, ['{n} пришла с папкой проекта', '{n} пришли с папкой проекта', '{n} пришли с папкой проекта']))}</b>
        <span>${esc(t('foreignHint', 'Они выключены на этом компьютере. Включите нужные по одной: у каждой своя кнопка в строке.'))}</span></div>
        <button class="bbtn btn plain${view.show === 'foreign' ? ' on' : ''}" data-show="foreign">${t('foreignOnly', 'Показать только их')}</button></div>`;
    }
    // "Registry too big" (t527) and "Agent deleted..." (t2109) are banners above the table, as before.
    if (data.warn) h += toneCard('bbad', esc(data.warn), 'regWarn');
    const dd = (/** @type {string} */ iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };
    // "Agent deleted..." (N14): what lies in the trash and until which date, as a line; the restore command appears on the "How to restore" button, not as text in the line.
    for (const m of data.trashed || []) {
      const open = trashOpen.has(m.id);
      h += `<div class="card agentDeleted" data-trashed="${esc(m.id)}"><div class="trow"><span class="tt">${esc(t('trash.line', 'Агент удалил «{name}» ({date}). Лежит в корзине до {until}.', { name: m.name, date: dd(m.at), until: dd(m.until) }))}</span>
        <button class="bbtn btn plain small" data-howback="${esc(m.id)}" aria-expanded="${open}">${t('trash.how', 'Как вернуть')}</button></div>${open ? `<div class="thow">${esc(t('trash.howText', 'Вернуть можно до {until}: попросите агента в чате или выполните команду kermach auto restore {id}', { until: dd(m.until), id: m.id }))}</div>` : ''}</div>`;
    }
    // If one project or "Shared" is selected, the "Where" column hides (N7): every row would show the same thing.
    h += `<div class="alist${chip ? ' nw' : ''}"><div class="thead k-head"><span class="csw"></span><span class="who">${t('colName', 'Название и повтор')}</span><span class="where">${t('colWhere', 'Где')}</span><span class="col">${t('colLast', 'Последний прогон')}</span><span class="col2">${t('colNext', 'Следующий')}</span><span class="col3" title="${esc(t('costHint', 'Сколько стоил последний прогон, в долларах'))}">${t('colCost', 'Цена')}</span></div>`;
    // Empty states (N15): there are no automations; the filter is empty; the search found nothing.
    if (!data.items.length) h += `<div class="empty"><div class="et">${t('emptyTitle', 'Автоматизаций пока нет')}</div><button class="bbtn btn pri" id="newEmpty">${ic('plus')}${t('new', 'Новая автоматизация')}</button></div>`;
    else if (!shown.length && query.trim()) h += `<div class="empty"><div class="et">${t('notFound', 'Ничего не найдено')}</div><button class="bbtn btn plain" id="clearSearch">${t('clearSearch', 'Стереть поиск')}</button></div>`;
    else if (!shown.length) h += `<div class="empty"><div class="et">${t('emptyFilter', 'Здесь пусто')}</div><button class="bbtn btn plain" id="showAll">${t('showAll', 'Показать все')}</button></div>`;
    h += shown.map(rowNew).join('');
    return `<div class="alay">${nav}${h}</div></div>${limitModal()}</div>`;
  }

  /**
   * The month's spending line (t1910, the automation functions spec, item 19): "November: on the key $3.40 of $10.00 · by subscription 41 runs".
   * From 80 % it is yellow, at 100 % red with a note that runs on the key are halted. "Change" opens the limit field in the same line.
   */
  function spendLine() {
    const s = data.spend;
    if (!s) return '';
    const lang = I18n.lang() || 'ru';
    let mon = '';
    try { mon = new Date(s.from).toLocaleString(lang, { month: 'long' }); } catch { mon = new Date(s.from).toLocaleString('ru', { month: 'long' }); }
    mon = mon.charAt(0).toUpperCase() + mon.slice(1);
    const cls = s.over ? ' over' : s.warn ? ' warn' : '';
    const subs = esc(I18n.n('auto.spend.subRuns', s.subRuns, ['по подписке {n} прогон', 'по подписке {n} прогона', 'по подписке {n} прогонов']));
    const tail = s.over ? `<span class="sw2">${t('spend.over', 'лимит исчерпан — прогоны на ключе стоят до 1-го числа')}</span>`
      : s.warn ? `<span class="sw2">${t('spend.warn', '{pct} % лимита', { pct: Math.floor(s.share * 100) })}</span>` : '';
    const unpriced = s.unpriced ? `<span class="faint" title="${esc(t('spend.unpricedHint', 'Прогон остановлен или оборвался до итога — цена не пришла. Модель успела ответить — в сумму вошла оценка по бюджету; claude вышел без ответа модели — 0 $'))}">${esc(t('spend.unpriced', 'без цены: {n}', { n: s.unpriced }))}</span>` : '';
    // The share of estimates in the total (t1947): runs on a key that were cut off entered by budget, so the sum is not exact.
    const estimated = s.estimated > 0 ? ` <span class="faint" title="${esc(t('costEstimateHint', 'Цена не пришла: прогон остановлен до итога. В лимит месяца вошёл его бюджет — это оценка, а не настоящая цена'))}">${esc(t('spend.estimated', '(из них оценка {sum})', { sum: money(s.estimated) }))}</span>` : '';
    const edit = view.spendEdit
      ? `<input class="k-box" type="number" id="spendIn" min="0.01" step="0.5" value="${esc(String(s.limit))}" aria-label="${esc(t('spend.limitLabel', 'Лимит в месяц, $'))}"><button class="bbtn btn small" id="spendSave">${t('save', 'Сохранить')}</button><button class="bbtn btn small" id="spendCancel">${t('cancel', 'Отмена')}</button><span class="msg" id="spendMsg"></span>`
      : `<button class="bbtn btn small" id="spendEdit" title="${esc(t('spend.editHint', 'Лимит денег в месяц на прогоны с API-ключом. Прогоны по подписке он не касается'))}">${t('spend.edit', 'Изменить лимит')}</button>`;
    return `<div class="spend${cls}" id="spendLine"><span>${esc(mon)}: ${t('spend.key', 'на ключе')} <b class="k">${money(s.spent)}</b> ${t('spend.of', 'из')} <b>${money(s.limit)}</b>${estimated} · ${subs}</span>${tail}${unpriced}${edit}</div>`;
  }

  function listScreen() {
    const chip = view.chip;
    const shown = data.items.filter((a) => (!chip || (chip === '_common' ? !a.project : a.project.toLowerCase() === chip.toLowerCase())) && (!view.fresh || a.unseen));
    const groups = [{ key: '', name: t('commonGroup', 'Общие'), note: t('commonNote', 'не привязаны к проекту') }]
      .concat(data.projects.filter((p) => data.items.some((a) => a.project.toLowerCase() === p.path.toLowerCase())).map((p) => ({ key: p.path, name: p.name, note: t('inProject', 'в папке проекта') })));
    const one = chip && chip !== '_common' ? projectOf(chip) : null;
    let h = `<div class="head big"><div class="ht"><h1>${one ? esc(t('projectTitle', 'Автоматизации проекта {name}', { name: one.name })) : t('allTitle', 'Все автоматизации')}</h1>
      <span class="hs">${t('allSub', 'Агент сам выполняет задачи по расписанию')}</span></div>
      <button class="bbtn btn plain" id="toTpl" title="${esc(t('tmpl.hint', 'Готовые автоматизации: одна кнопка создаёт автоматизацию выключенной'))}">${ic('file')}${t('tmpl.btn', 'Шаблоны')}</button>
      <button class="bbtn btn pri" id="new">${ic('plus')}${t('new', 'Новая автоматизация')}</button></div>`;
    // The filter is our own chips per project, shown as segments (D-21: more precise than the mockup's three segments "All / Shared / Project").
    const chips = [['', t('chipAll', 'Все')], ['_common', t('commonGroup', 'Общие')]].concat(groups.slice(1).map((g) => [g.key, g.name]));
    h += `<div class="filter"><div class="segs k-tabs">${chips.map(([k, n]) => `<button class="chip${chip === k ? ' on' : ''}" data-chip="${esc(k)}">${esc(n)}</button>`).join('')}</div>
      <button class="chip right${view.fresh ? ' on' : ''}" id="fresh"><span class="dot"></span>${t('onlyNew', 'Только с новым результатом')}</button></div>`;
    h += spendLine();
    h += `<div class="count thead"><span>${t('colName', 'Название и повтор')}</span><span>${t('colLast', 'Последний прогон')}</span><span>${t('colNext', 'Следующий')}</span><span class="r" title="${esc(t('costHint', 'Сколько стоил последний прогон, в долларах'))}">${t('colCost', 'Цена')}</span><span></span></div><div class="list"><div class="tbl">`;
    // The registry is too big (t527): the main process read it as empty, and the reason is visible above the list.
    if (data.warn) h += toneCard('bbad', esc(data.warn), 'regWarn');
    // Deleted by an agent (t2109): one line for each within 7 days: what, when, and which command restores it before the trash is cleared.
    const dd = (/** @type {string} */ iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };
    for (const m of data.trashed || []) h += `<div class="card agentDeleted" data-trashed="${esc(m.id)}">${esc(t('agentDeleted', 'Агент удалил «{name}» ({date}). Лежит в корзине до {until}; вернуть — попросите агента или выполните kermach auto restore {id}', { name: m.name, date: dd(m.at), until: dd(m.until), id: m.id }))}</div>`;
    if (!data.items.length) h += `<div class="empty">${t('empty', 'Автоматизаций пока нет. Нажмите «Новая автоматизация».')}</div>`;
    for (const g of groups) {
      const items = shown.filter((a) => a.project.toLowerCase() === g.key.toLowerCase());
      if (!items.length) continue;
      const foreign = items.filter((a) => a.foreign).length;
      h += `<div class="group"><span>${esc(g.name)}</span><span class="gc">${items.length} · ${esc(g.note)}</span><span class="sum">${foreign ? esc(I18n.n('auto.foreignSum', foreign, ['{n} пришла с папкой проекта', '{n} пришли с папкой проекта', '{n} пришли с папкой проекта'])) : ''}</span></div>`;
      h += items.map(row).join('');
    }
    return h + '</div></div>';
  }

  // ---- Ready-made templates (t1913, item 17) ----
  /** @type {any[] | null} */
  let tplCache = null;
  /** Where to create: the project from the list filter, otherwise the first project; '' means shared. */
  let tplWhere = '';
  /** The group on the templates screen (t1914): '' means for all, 'wp' means WordPress. */
  let tplGroup = '';
  function tplScreen() {
    const list = (Array.isArray(tplCache) ? tplCache : []).filter((/** @type {any} */ x) => (x.group || '') === tplGroup);
    const where = tplWhere;
    const o = (/** @type {string} */ v, /** @type {string} */ n) => `<option value="${esc(v)}"${v.toLowerCase() === where.toLowerCase() ? ' selected' : ''}>${esc(n)}</option>`;
    let h = `<div class="back" id="toBack">${ic('back', 13)}${t('allTitle', 'Все автоматизации')}</div>
      <div class="head big"><div class="ht"><h1>${t('tmpl.title', 'Готовые шаблоны')}</h1><span class="hs">${t('tmpl.sub', 'Кнопка создаёт автоматизацию выключенной: посмотрите задание и права, потом включите')}</span></div></div>
      <div class="tplwhere"><label for="tplWhere">${t('tmpl.where', 'Куда добавить')}</label><select id="tplWhere">${o('', t('commonLong', 'Общая (не для проекта)'))}${data.projects.map((p) => o(p.path, p.name)).join('')}</select></div>
      <div class="tplwhere"><div class="segs k-tabs">${[['', t('tmpl.grpAll', 'Для всех')], ['wp', 'WordPress']].map(([g, n]) => `<button class="chip${g === tplGroup ? ' on' : ''}" data-tplgroup="${g || 'all'}">${esc(n)}</button>`).join('')}</div></div>
      <div class="list"><div class="tpls">`;
    return h + tplCards(list, where) + '</div></div>';
  }
  /** The template cards, the same in the old and the new look (t2169). @param {any[]} list @param {string} where */
  function tplCards(list, where) {
    let h = '';
    for (const x of list) {
      const c = x.cfg || {};
      const tags = [];
      if (x.script) tags.push(t('tmpl.tagScript', 'скрипт, без модели'));
      else tags.push(`${c.agent || 'claude'} · ${c.model}`);
      if (x.project) tags.push(t('tmpl.tagProject', 'нужен проект'));
      if (c.writeProject) tags.push(t('tmpl.tagWrite', 'пишет в папку проекта'));
      if (c.internet) tags.push(t('tmpl.tagNet', 'интернет'));
      if (c.commands && c.commands.length) tags.push(I18n.n('auto.tmpl.tagCmds', c.commands.length, ['{n} команда только для чтения', '{n} команды только для чтения', '{n} команд только для чтения']));
      // Commands outside the computer (ssh and others, t1914) get a red label: each needs its own "yes" (item 18).
      // If it is not ssh (t1978: with the whitelist, powershell, node and anything else not on the list are red too), the label has no word "ssh".
      const extList = (c.commands || []).filter((/** @type {string} */ s) => extOf(s, !!c.writeProject));
      const ext = extList.length;
      const extSsh = extList.every((/** @type {string} */ s) => externalOf(s) === 'ssh');
      if (!x.script) tags.push(t('tmpl.tagBudget', 'до {sum} за прогон', { sum: money(c.budget) }));
      const off = x.project && !where;
      h += `<div class="tpl" data-tplcard="${esc(x.id)}"><div class="tn">${esc(x.name)}</div><div class="td">${esc(x.desc)}</div>
        <div class="tt">${tags.map((g) => `<span>${esc(g)}</span>`).join('')}${ext ? `<span class="red" data-tplext="${ext}">${esc(extSsh ? I18n.n('auto.tmpl.tagExt', ext, ['{n} команда ssh — нужно ваше «да»', '{n} команды ssh — нужно ваше «да»', '{n} команд ssh — нужно ваше «да»'])
          : I18n.n('auto.tmpl.tagExtAny', ext, ['{n} команда может выйти за пределы компьютера — нужно ваше «да»', '{n} команды могут выйти за пределы компьютера — нужно ваше «да»', '{n} команд могут выйти за пределы компьютера — нужно ваше «да»']))}</span>` : ''}</div>
        <div class="ta"><span class="faint">${off ? esc(t('tmpl.needProjectShort', 'выберите проект в поле «Куда добавить»')) : ''}</span><button class="bbtn btn" data-tpl="${esc(x.id)}"${off ? ' disabled' : ''}>${ic('plus')}${t('tmpl.add', 'Добавить')}</button></div></div>`;
    }
    return h;
  }
  /**
   * Templates in the new look (t2169, mockup a53): to the right of the column, with "Templates" highlighted in the column. "Where to add" is on the left and the groups with numbers on the right
   * ("For all · 6"). A risk is a red label with a "!" sign (CSS draws the sign, and the label text is as before). Without a project, "+ Add" is grey with the reason next to it (N17).
   */
  function tplScreenNew() {
    const all = Array.isArray(tplCache) ? tplCache : [];
    const list = all.filter((/** @type {any} */ x) => (x.group || '') === tplGroup);
    const where = tplWhere;
    const o = (/** @type {string} */ v, /** @type {string} */ n) => `<option value="${esc(v)}"${v.toLowerCase() === where.toLowerCase() ? ' selected' : ''}>${esc(n)}</option>`;
    const n = (/** @type {string} */ g) => all.filter((/** @type {any} */ x) => (x.group || '') === g).length;
    const top = `<div class="back" id="toBack">${ic('back', 13)}${t('allTitle', 'Все автоматизации')}</div>
      <div class="head big"><div class="ht"><h1>${t('tmpl.title', 'Готовые шаблоны')}</h1><span class="hs">${t('tmpl.sub', 'Кнопка создаёт автоматизацию выключенной: посмотрите задание и права, потом включите')}</span></div></div>`;
    const bar = `<div class="tplbar"><label for="tplWhere">${t('tmpl.where', 'Куда добавить')}</label><select id="tplWhere">${o('', t('commonLong', 'Общая (не для проекта)'))}${data.projects.map((p) => o(p.path, p.name)).join('')}</select>
      <span class="sp"></span><div class="segs k-tabs">${[['', t('tmpl.grpAll', 'Для всех')], ['wp', 'WordPress']].map(([g, s]) => `<button class="chip${g === tplGroup ? ' on' : ''}" data-tplgroup="${g || 'all'}">${esc(`${s} · ${n(g)}`)}</button>`).join('')}</div></div>`;
    return yesLay('atpl', top, `${bar}<div class="tpls">${tplCards(list, where)}</div>`, '', 'tpl');
  }

  // ---- The "New" screen (t2115): one field, and the agent does the rest ----
  // The owner's words of 22.11: the window for creating a new automation is just an input field for a prompt to the model, and that is all; the same skill works there.
  // The field's text lives in composeText: a redraw (a language change) does not erase what was typed. Templates and examples put a phrase into the field and do not create anything.
  let composeText = '';
  /** Where it works: '' means shared, otherwise the project folder; it is set from the list filter on entering the screen. */
  let composeWhere = '';
  const examples = () => [
    t('compose.ex1', 'Каждое утро в 9:00 проверяй, открываются ли мои сайты, и пиши мне только если какой-то упал'),
    t('compose.ex2', 'По пятницам в 18:00 собирай, что сделано в проекте за неделю, коротким списком'),
    t('compose.ex3', 'Когда в папке «Входящие» появляется PDF-счёт, выписывай из него сумму и дату в таблицу'),
  ];
  function composeScreen() {
    const o = (/** @type {string} */ v, /** @type {string} */ n) => `<option value="${esc(v)}"${v.toLowerCase() === composeWhere.toLowerCase() ? ' selected' : ''}>${esc(n)}</option>`;
    const tpls = Array.isArray(tplCache) ? tplCache : [];
    return `<div class="back" id="toBack">${ic('back', 13)}${t('allTitle', 'Все автоматизации')}</div>
      <div class="head big"><div class="ht"><h1>${t('newTitle', 'Новая автоматизация')}</h1><span class="hs">${t('compose.sub', 'Напишите своими словами. Агент задаст вопросы, перескажет, что создаст, и создаст её выключенной — включаете вы.')}</span></div></div>
      <div class="compose">
        <label for="cText" class="lab">${t('compose.label', 'Что должна делать автоматизация и когда?')}</label>
        <textarea class="k-box" id="cText" placeholder="${esc(examples()[0])}">${esc(composeText)}</textarea>
        <div class="lab">${t('compose.examples', 'Например — щелчок подставит фразу в поле:')}</div>
        <div class="cex">${examples().map((x, i) => `<button class="chip btn" data-ex="${i}">${esc(x)}</button>`).join('')}</div>
        ${tpls.length ? `<div class="lab">${t('compose.tpls', 'Готовые шаблоны — щелчок подставит фразу:')}</div>
        <div class="cex">${tpls.map((x) => `<button class="chip btn" data-tplfill="${esc(x.id)}" title="${esc(x.desc)}">${esc(x.name)}</button>`).join('')}</div>` : ''}
        <div class="crow"><label for="cWhere" class="lab">${t('fWhere', 'Где работает')}</label><select id="cWhere">${o('', t('commonLong', 'Общая (не для проекта)'))}${data.projects.map((p) => o(p.path, p.name)).join('')}</select>
          <span class="sp"></span><button class="bbtn btn pri" id="cGo">${ic('plus')}${t('compose.go', 'Создать с агентом')}</button></div>
        <div class="hint">${t('compose.how', 'Откроется вкладка Claude в окне проекта, ему уйдут ваши слова и инструкция kermach auto guide. Дальше — обычный разговор.')}</div>
        <div class="msg" id="fMsg"></div>
      </div>`;
  }
  /**
   * Screen 5, card 5 (t2169): the "yes" screens, "New" and the templates are to the right of the same filter column (N16, N31, a53). Only Kermach and Termius Dark;
   * no theme draws these screens without the column any more. The body scrolls, and the bottom with "Cancel" and the main button on the right stays pinned. The limit dialog is here too:
   * "Change limit" in the column opens it on any screen that has the column.
   * @param {string} cls @param {string} top "←" and the title @param {string} body @param {string} [foot] @param {string} [mark] the column item (navNew)
   */
  const yesLay = (cls, top, body, foot = '', mark = 'none') => `<div class="alay">${navNew(mark)}<div class="amain ayes ${cls}">${top}<div class="ybody">${body}</div>${foot}</div></div>${limitModal()}`;
  /** "New" in the new look (N16): the same screen with a field, examples, templates as chips, "Where it works", and "Create with an agent" at the bottom right; the result is shown as a banner. */
  const composeScreenNew = () => yesLay('acompose', '', composeScreen());
  /** A template's phrase for the field: the name and what it does; the agent will ask the rest from it. @param {any} x */
  const tplPhrase = (x) => `${x.name}: ${String(x.desc || '').replace(/\s+/g, ' ').trim()}`;
  /** Put a phrase into the field and place the cursor at the end. @param {string} s */
  function fillCompose(s) {
    composeText = s;
    const el = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('cText'));
    if (el) { el.value = s; el.focus(); el.setSelectionRange(s.length, s.length); }
  }

  // ---- Screen 04: creation and settings ----
  /**
   * A description with an error: the form gets what is written in the file and passes the type check. A wrong field, or a needed one that is missing, is left empty and goes into bad.
   * We do not fill in default values: "Save" will write untouched fields as they were, and an empty required field will not pass (store.check).
   * @param {any} raw @param {Record<string, any>} bad
   */
  function fromRaw(raw, bad) {
    /** @type {any} */
    const c = {};
    const take = (/** @type {any} */ o, /** @type {string} */ k, /** @type {(v: any) => boolean} */ good, need = false, to = c) => {
      if (o[k] === undefined) { if (need) bad[k] = undefined; } else if (good(o[k])) to[k] = o[k]; else bad[k] = o[k];
    };
    take(raw, 'name', (v) => typeof v === 'string' && v.length <= 200);
    take(raw, 'agent', (v) => ['claude', 'codex'].includes(v));
    take(raw, 'model', (v) => (raw.agent === 'codex' ? typeof v === 'string' && (v === 'auto' || /^[A-Za-z0-9][\w.:-]{0,63}$/.test(v)) : MODELS.includes(v)), true);
    take(raw, 'budget', (v) => typeof v === 'number' && v > 0 && v <= 100, true);
    for (const k of ['catchUp', 'notify', 'internet', 'writeProject']) take(raw, k, (v) => typeof v === 'boolean');
    take(raw, 'telegram', (v) => ['text', 'status', 'off'].includes(v));
    take(raw, 'pay', (v) => ['sub', 'key'].includes(v));
    take(raw, 'memory', (v) => Number.isInteger(v) && v >= 0 && v <= 5);
    take(raw, 'commands', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'));
    take(raw, 'skills', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string'));
    take(raw, 'sites', (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')); // the site addresses (t2102)
    // A script (t1911): an object with file or command goes into the form; anything else gets a note at the "What to run" field.
    take(raw, 'script', (v) => !!v && typeof v === 'object' && !Array.isArray(v) && (typeof v.file === 'string' || typeof v.command === 'string'));
    // Events (t1916): an object goes into the form as it is (wrong values will be shown by the store.check refusal on saving).
    take(raw, 'events', (v) => !!v && typeof v === 'object' && !Array.isArray(v));
    // Only on an event: there is no repeat in the file, so the form shows "No, only on an event", without the "no repeat" note.
    if (raw.repeat === undefined && c.events) return c;
    const r = raw.repeat && typeof raw.repeat === 'object' ? raw.repeat : {};
    if (raw.repeat !== undefined && r !== raw.repeat) bad.kind = raw.repeat;
    c.repeat = {};
    take(r, 'kind', (v) => ['once', 'daily', 'weekdays', 'weekly', 'hours'].includes(v), !('kind' in bad), c.repeat);
    take(r, 'time', (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v), true, c.repeat);
    take(r, 'date', (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), r.kind === 'once' || r.kind === 'hours', c.repeat);
    take(r, 'day', (v) => Number.isInteger(v) && v >= 0 && v <= 6, r.kind === 'weekly', c.repeat);
    take(r, 'hours', (v) => Number.isInteger(v) && v >= 1 && v <= 24, r.kind === 'hours', c.repeat);
    return c;
  }

  /** The "batch" kind, including one with an error in its description. @param {any} a */
  const isBatch = (a) => !!((a.cfg && a.cfg.batch !== undefined) || (!a.cfg && a.raw && typeof a.raw === 'object' && a.raw.batch !== undefined));
  /**
   * A batch's "Settings" (t2139): the name, the schedule, the notifications, the conditions, the deletion. What to send and how to pay is changed by the agent from the chat; here it is read-only.
   * @param {any} a
   */
  function batchEdit(a) {
    const c = a.cfg || a.raw || {};
    const r = c.repeat && typeof c.repeat === 'object' ? c.repeat : {};
    const opt = (/** @type {string} */ v, /** @type {string} */ n, /** @type {any} */ cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(n)}</option>`;
    const cb = (/** @type {string} */ id, /** @type {string} */ n, /** @type {boolean} */ on) => `<label class="cb"><input type="checkbox" id="${id}"${on ? ' checked' : ''}>${n}</label>`;
    const today = new Date();
    const date = typeof r.date === 'string' ? r.date : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const day = Number.isInteger(r.day) ? r.day : 1;
    const s = data.spend;
    return `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>
      <div class="head"><h1>${t('editTitle', 'Настройки автоматизации')}</h1><span class="tag">${esc(t('bt.tag', 'пачка'))}</span><span class="sp"></span>
      <span class="muted" id="onText">${a.on ? t('on', 'включена') : t('off', 'выключена')}</span><button class="sw${a.on ? ' on' : ''}" id="fOn"></button></div>
      <div class="form" id="form" data-batch="1">
      <div class="fld"><label for="fName">${t('fName', 'Название')}</label><input class="k-box" type="text" id="fName" value="${esc(typeof c.name === 'string' ? c.name : '')}" maxlength="200" spellcheck="false"></div>
      <div class="fld"><label>${esc(t('bt.whatTitle', 'Что отправляет'))}</label><span class="hint">${a.cfg ? esc(batchWhat(a)) : esc(a.error || '')}</span><span class="hint">${esc(t('bt.editByAgent', 'Указание, файлы и модель меняет агент из чата: попросите его, и правка придёт сюда на подтверждение'))}</span></div>
      <div class="fld"><label for="fKind">${t('fRepeat', 'Повтор')}</label><select id="fKind">${r.kind ? '' : '<option value="" selected>—</option>'}${opt('once', t('k.once', 'Один раз'), r.kind)}${opt('daily', t('k.daily', 'Каждый день'), r.kind)}${opt('weekdays', t('k.weekdays', 'По будням'), r.kind)}${opt('weekly', t('k.weekly', 'Раз в неделю'), r.kind)}${opt('hours', t('k.hours', 'Каждые N часов'), r.kind)}</select></div>
      <div class="fld" id="fTimeBox"><label>${t('fTime', 'Время')}</label><div class="rowf"><input class="k-box" type="time" id="fTime" value="${esc(typeof r.time === 'string' ? r.time : '')}" style="width:110px">
        <input class="k-box" type="date" id="fDate" value="${esc(date)}" style="width:150px"><select id="fDay" style="width:80px">${DAYS().map((d, i) => opt(String(i), d, day)).join('')}</select>
        <span id="fHoursBox" class="rowf"><span class="muted">N</span><input class="k-box" type="number" id="fHours" min="1" max="24" value="${esc(Number.isInteger(r.hours) ? r.hours : 6)}" style="width:70px"></span></div>
        <span class="hint" id="kindHint"></span></div>
      <div class="fld wide">${cb('fCatch', t('fCatch', 'Компьютер был выключен в это время — запустить один раз после включения'), c.catchUp !== false)}</div>
      <div class="fld wide">${cb('fNotify', t('fNotify', 'Показать уведомление Windows, когда прогон закончится'), c.notify !== false)}</div>
      <div class="fld"><label for="fTg">${t('fTg', 'Сообщение в Telegram')}</label><select id="fTg">${opt('text', t('tg.text', 'С текстом итога'), c.telegram || 'text')}${opt('status', t('tg.status', 'Только статус'), c.telegram || 'text')}${opt('off', t('tg.off', 'Не отправлять'), c.telegram || 'text')}</select></div>
      <div class="fld"><label>${esc(t('bt.limit', 'Месячный лимит на API-ключе'))}</label><span class="hint">${s ? esc(t('bt.limitWhere', 'Общий для всех автоматизаций на ключе. Меняется в списке автоматизаций — «Изменить лимит»')) : ''}</span></div>
      <div class="sec">${t('condTitle', 'Когда не запускать')}</div>
      <div class="fld wide" style="gap:8px">${['load', 'gate', 'cards', 'busy'].map((k) => cb(`fCond_${k}`, condText(k), !!(c.conditions && c.conditions[k]))).join('')}</div>
      </div>
      <div class="foot"><button class="bbtn btn danger" id="fDel">${t('delete', 'Удалить')}</button><span class="msg" id="fMsg"></span><span class="sp"></span>
        <button class="bbtn btn plain" id="fCancel">${t('cancel', 'Отмена')}</button><button class="bbtn btn pri" id="fSave">${t('save', 'Сохранить')}</button></div>`;
  }
  /** The batch form to auto:save: the main process takes the rest from disk. */
  function batchForm() {
    const v = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id)).value;
    const on = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id)).checked;
    const kind = v('fKind');
    /** @type {any} */
    const repeat = { kind, time: v('fTime') };
    if (kind === 'once' || kind === 'hours') repeat.date = v('fDate');
    if (kind === 'weekly') repeat.day = Number(v('fDay'));
    if (kind === 'hours') repeat.hours = Number(v('fHours'));
    return { dir: view.dir, batch: true, name: v('fName'), repeat, catchUp: on('fCatch'), notify: on('fNotify'), telegram: v('fTg'), on: $('fOn').classList.contains('on'),
      conditions: Object.fromEntries(['load', 'gate', 'cards', 'busy'].map((k) => [k, on(`fCond_${k}`)])) };
  }
  /** The time fields of the selected repeat. */
  function whenFields() {
    const k = /** @type {HTMLSelectElement} */ ($('fKind')).value;
    $('fDate').style.display = k === 'once' || k === 'hours' ? '' : 'none';
    $('fDay').style.display = k === 'weekly' ? '' : 'none';
    $('fHoursBox').style.display = k === 'hours' ? '' : 'none';
    $('kindHint').textContent = k === 'hours' ? t('hintHours', 'Первый запуск — в эту дату и время, дальше каждые N часов') : k === 'once' ? t('hintOnce', 'Дата и время одного запуска') : '';
  }

  /** The settings form's data: shared by the old look (editScreen) and the edit by sections (editScreenNew, t2170). @param {any} a */
  function editCtx(a) {
    /** @type {Record<string, any>} */
    const bad = {};
    const c = a && !a.cfg ? fromRaw(a.raw || {}, bad) : (a && a.cfg) || { name: '', model: 'auto', budget: 0.5, repeat: { kind: 'daily', time: '09:00' }, catchUp: true, notify: true, internet: true };
    // Only on an event (t1916): there is no repeat but there are events, so the "Repeat" list has "No, only on an event" selected.
    const r = c.repeat || (c.events ? { kind: 'event', time: '09:00' } : { kind: 'daily', time: '09:00' });
    /** @type {any} */
    const ev = c.events && typeof c.events === 'object' ? c.events : {};
    const evOn = Array.isArray(ev.on) ? ev.on : [];
    const evAfter = Array.isArray(ev.after) ? ev.after : [];
    // Folder watching (t1918): { path, mask, each }, or none.
    const evFolder = ev.folder && typeof ev.folder === 'object' ? ev.folder : null;
    // "Run after" (t1916): the person's other automations; one already selected that is not in the list stays, shown with its number.
    const others = data.items.filter((/** @type {any} */ x) => !x.foreign && (!a || x.id !== a.id));
    const afterIds = [...others.map((/** @type {any} */ x) => x.id), ...evAfter.filter((/** @type {string} */ id) => !others.some((/** @type {any} */ x) => x.id === id))];
    // The agent of a new automation is claude if it is installed, otherwise the first installed one (t1908).
    const installed = (Array.isArray(data.agents) ? data.agents : []).map((x) => x.id);
    const agent = c.agent || (!installed.length || installed.includes('claude') ? 'claude' : installed[0]);
    const today = new Date();
    const date = r.date || ('date' in bad ? '' : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`);
    // A note at a wrong field: what is written in the file, or that it is missing.
    // The note shows the field's label, not the file key (model becomes "Model").
    /** @type {Record<string, () => string>} */
    const label = { name: () => t('fName', 'Название'), agent: () => t('fAgent', 'Агент'), model: () => t('fModel', 'Модель'), budget: () => t('budget', 'Лимит на прогон'),
      kind: () => t('fRepeat', 'Повтор'), time: () => t('fTime', 'Время'), date: () => t('fDate', 'Дата'), day: () => t('fDay', 'День недели'),
      hours: () => t('k.hours', 'Каждые N часов'), catchUp: () => t('fCatchShort', 'Запуск после включения'), notify: () => t('fNotifyShort', 'Уведомление'),
      internet: () => t('fNet', 'Выходить в интернет'), writeProject: () => t('fWrite', 'Писать в папку проекта'), commands: () => t('fCmds', 'Команды без вопроса'), memory: () => t('fMemoryShort', 'Прошлых итогов'), telegram: () => t('fTgShort', 'Telegram'), pay: () => t('fPay', 'Оплата'), script: () => t('fMode', 'Что запускать'), skills: () => t('fSkills', 'Скиллы'), browser: () => t('brPages', 'Страницы, которые прогон прочитает'), sites: () => t('fSites', 'Адреса сайтов'), events: () => t('evTitle', 'Когда запускать по событию') };
    const mark = (/** @type {string[]} */ ...ks) => ks.filter((k) => k in bad).map((k0) => { const k = label[k0] ? label[k0]() : k0; return `<span class="hint warn" data-bad="${k0}">${esc(bad[k0] === undefined ? t('fieldMissing', '{k}: в файле нет — заполните', { k })
      : t('fieldBad', '{k}: в файле «{v}» — не подходит, выберите заново', { k, v: (typeof bad[k0] === 'string' ? bad[k0] : JSON.stringify(bad[k0])).slice(0, 60) }))}</span>`; }).join('');
    const none = (/** @type {boolean} */ need) => (need ? '<option value="" selected>—</option>' : '');
    const project = a ? a.project : view.chip && view.chip !== '_common' ? view.chip : '';
    const opt = (/** @type {string} */ v, /** @type {string} */ n, /** @type {any} */ cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(n)}</option>`;
    const cb = (/** @type {string} */ id, /** @type {string} */ n, /** @type {boolean} */ on, dis = false) => `<label class="cb${dis ? ' dis' : ''}"><input type="checkbox" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}>${n}</label>`;
    const cmds = (c.commands || []).join(', ');
    // A script (t1911): the form's mode comes from the script key; for a description with an error, from what is written in the file.
    /** @type {any} */
    const sc = c.script && typeof c.script === 'object' ? c.script : {};
    const mode = c.script ? (sc.agent ? 'both' : 'script') : 'agent';
    return { bad, c, r, ev, evOn, evAfter, evFolder, others, afterIds, agent, date, mark, none, project, opt, cb, cmds, sc, mode };
  }

  function editScreen() {
    const a = view.dir ? itemOf(view.dir) : null;
    if (a && isBatch(a)) return batchEdit(a);
    const { bad, c, r, ev, evOn, evAfter, evFolder, others, afterIds, agent, date, mark, none, project, opt, cb, cmds, sc, mode } = editCtx(a);
    let h = `<div class="back" id="toBack">${ic('back', 13)}${a ? esc(nameOf(a)) : t('backList', 'Назад к списку')}</div>
      <div class="head"><h1>${a ? t('editTitle', 'Настройки автоматизации') : t('newTitle', 'Новая автоматизация')}</h1><span class="sp"></span>
      <span class="muted" id="onText">${!a || a.on ? t('on', 'включена') : t('off', 'выключена')}</span><button class="sw${!a || a.on ? ' on' : ''}" id="fOn"></button></div>
      <div class="form" id="form">
      <div class="fld"><label for="fName">${t('fName', 'Название')}</label><input class="k-box" type="text" id="fName" value="${esc(c.name || '')}" maxlength="200" spellcheck="false">${mark('name')}</div>
      <div class="fld"><label for="fWhere">${t('fWhere', 'Где работает')}</label><select id="fWhere"${a ? ' disabled' : ''}>${opt('', t('commonLong', 'Общая (не для проекта)'), project)}${data.projects.map((p) => opt(p.path, p.name, project)).join('')}</select>
        <span class="hint">${a ? t('whereFixed', 'Место нельзя поменять: создайте новую автоматизацию') : t('whereHint', 'Проектная работает в папке проекта и лежит в нём, в .kermach\\automations')}</span></div>
      <div class="fld wide"><label for="fTask">${t('fTask', 'Задание для агента')}</label><textarea class="k-box" id="fTask" spellcheck="false">${esc(a ? a.task : '')}</textarea></div>
      <div class="fld"><label for="fMode">${t('fMode', 'Что запускать')}</label><select id="fMode">${opt('agent', t('mode.agent', 'Агента'), mode)}${opt('script', t('mode.script', 'Скрипт'), mode)}${opt('both', t('mode.both', 'Скрипт, а если он вернул 1 — агента'), mode)}</select>
        <span class="hint" id="modeHint"></span>${mark('script')}</div>
      <div class="fld" id="fScriptBox"><label for="fScriptKind">${t('fScriptShort', 'Скрипт')}</label><div class="rowf"><select id="fScriptKind" style="width:120px">${opt('file', t('sk.file', 'Файл'), sc.command !== undefined ? 'command' : 'file')}${opt('command', t('sk.command', 'Команда'), sc.command !== undefined ? 'command' : 'file')}</select>
        <input class="k-box" type="text" id="fScriptFile" value="${esc(sc.file || '')}" maxlength="500" spellcheck="false" placeholder="run.js"><input class="k-box" type="text" id="fScriptCmd" value="${esc(sc.command || '')}" maxlength="2000" spellcheck="false" placeholder="npm test"></div>
        <span class="hint">${t('scriptHint', 'run.js, run.ps1 или run.sh. Имя без папки — файл в папке автоматизации (его заготовку Kermach создаст сам); путь — от папки проекта. Код выхода: 0 — сообщать нечего, 1 — есть что сообщить, другой — сбой')}</span>
        <span class="hint warn">${t('scriptWarn', 'Скрипт работает с полными правами Windows. Запустится только после того, как вы посмотрите его и нажмёте «Да, включить». Изменится файл — автоматизация встанет до нового «да»')}</span></div>
      ${Array.isArray(c.sites) ? `<div class="fld wide" id="fSitesBox" style="gap:8px"><label for="fSites">${t('fSites', 'Адреса сайтов')}</label><textarea class="k-box" id="fSites" spellcheck="false" style="min-height:70px" placeholder="https://example.com">${esc(c.sites.join('\n'))}</textarea>
        <span class="hint">${t('sitesHint', 'По одному адресу в строке, например https://example.com. Адрес без https:// программа дополнит сама. Адреса можно менять когда угодно: разрешать скрипт заново не нужно')}</span>
        <span class="hint warn" id="sitesWarn"></span>${mark('sites')}</div>` : ''}
      <div class="fld"><label for="fKind">${t('fRepeat', 'Повтор')}</label><select id="fKind">${none(!r.kind)}${opt('once', t('k.once', 'Один раз'), r.kind)}${opt('daily', t('k.daily', 'Каждый день'), r.kind)}${opt('weekdays', t('k.weekdays', 'По будням'), r.kind)}${opt('weekly', t('k.weekly', 'Раз в неделю'), r.kind)}${opt('hours', t('k.hours', 'Каждые N часов'), r.kind)}${opt('event', t('k.event', 'Нет — только по событию'), r.kind)}</select>${mark('kind')}</div>
      <div class="fld" id="fTimeBox"><label>${t('fTime', 'Время')}</label><div class="rowf"><input class="k-box" type="time" id="fTime" value="${esc(r.time || '')}" style="width:110px">
        <input class="k-box" type="date" id="fDate" value="${esc(date)}" style="width:150px"><select id="fDay" style="width:80px">${none('day' in bad)}${DAYS().map((d, i) => opt(String(i), d, r.day === undefined ? ('day' in bad ? '' : 1) : r.day)).join('')}</select>
        <span id="fHoursBox" class="rowf"><span class="muted">N</span><input class="k-box" type="number" id="fHours" min="1" max="24" value="${esc(r.hours || ('hours' in bad ? '' : 6))}" style="width:70px"></span></div>
        <span class="hint" id="kindHint"></span>${mark('time', 'date', 'day', 'hours')}</div>
      <div class="fld" data-ag><label for="fAgent">${t('fAgent', 'Агент')}</label><select id="fAgent">${agentOptions(agent)}</select>
        <span class="hint">${t('agentHint', 'Только установленные агенты, которых Kermach умеет запускать без человека')}</span>${mark('agent')}</div>
      <div class="fld" data-ag><label for="fModel">${t('fModel', 'Модель')}</label><select id="fModel">${modelOptions(agent, c.model)}</select>${mark('model')}</div>
      <div class="fld" data-ag><label for="fBudget">${t('fBudget', 'Лимит денег на прогон, $')}</label><div class="rowf"><input class="k-box" type="number" id="fBudget" min="0.01" max="100" step="0.01" value="${esc(c.budget === undefined ? '' : c.budget)}" style="width:90px"><span class="muted" id="budgetHint">${t('budgetHint', 'дошёл до лимита — прогон остановится')}</span></div>${mark('budget')}</div>
      <div class="fld" data-ag><label for="fPay">${t('fPay', 'Оплата')}</label><select id="fPay">${opt('sub', t('pay.sub', 'Подписка'), c.pay || 'sub')}${opt('key', t('pay.key', 'API-ключ («Кредиты»)'), c.pay || 'sub')}</select>
        <span class="hint" id="payHint"></span>${mark('pay')}</div>
      <div class="fld wide">${cb('fCatch', t('fCatch', 'Компьютер был выключен в это время — запустить один раз после включения'), c.catchUp !== false && !('catchUp' in bad))}${mark('catchUp')}</div>
      <div class="fld wide">${cb('fNotify', t('fNotify', 'Показать уведомление Windows, когда прогон закончится'), c.notify !== false && !('notify' in bad))}${mark('notify')}</div>
      <div class="fld"><label for="fTg">${t('fTg', 'Сообщение в Telegram')}</label><select id="fTg">${opt('text', t('tg.text', 'С текстом итога'), c.telegram || 'text')}${opt('status', t('tg.status', 'Только статус'), c.telegram || 'text')}${opt('off', t('tg.off', 'Не отправлять'), c.telegram || 'text')}</select>
        <span class="hint">${t('tgHint', 'Бот из «Настроек». «Только статус» — для заданий с личными данными клиентов: текст итога не уйдёт через Telegram')}</span>${mark('telegram')}</div>
      <div class="fld"><label for="fMemory">${t('fMemory', 'Сколько прошлых итогов помнить')}</label><div class="rowf"><input class="k-box" type="number" id="fMemory" min="0" max="5" step="1" value="${esc(c.memory === undefined ? 1 : c.memory)}" style="width:60px"><span class="muted">${t('memoryHint', 'агент видит ответы прошлых прогонов, каждый до 4000 знаков; 0 — не помнить')}</span></div>${mark('memory')}</div>
      <div class="sec">${t('evTitle', 'Когда запускать по событию')}</div>
      <div class="fld wide" style="gap:8px" id="fEvBox">${EVENT_NAMES.map((k) => cb(`fEv_${k}`, eventText(k), evOn.includes(k))).join('')}
        <span class="hint">${t('evHint', 'Проектная слушает только свой проект, общая — все проекты. События видит открытая программа Kermach: пока она закрыта, по событию ничего не запускается. Коммиты самих автоматизаций событием не считаются')}</span></div>
      <div class="fld wide" style="gap:8px" id="fEvBoardBox"><label>${t('evBoard', 'События «Роадмапа»')}</label>${BOARD_EVENT_NAMES.map((k) => cb(`fEv_${k}`, eventText(k), evOn.includes(k)) + (k === 'phase-cards-done' ? `<span class="hint" id="evPull">${pullText()}</span>` : '')).join('')}
        <span class="rowf"><span class="muted">${t('evWait', 'Карта ждёт ответа дольше, ч')}</span><input class="k-box" type="number" id="fEvWait" min="1" max="168" step="1" value="${esc(Number.isInteger(ev.waitHours) ? ev.waitHours : 2)}" style="width:70px"></span>
        <span class="hint">${t('evBoardHint', 'Есть только у проекта с «Роадмапом». Правки доски, которые сделал прогон автоматизации (закрыл карту, завёл заметку), событием не считаются')}</span></div>
      <div class="fld wide" style="gap:8px" id="fFolderBox"><label>${t('evFolder', 'Новые файлы в папке')}</label>${cb('fFolderOn', t('evFolderOn', 'Запускать, когда в папке появились или изменились файлы'), !!evFolder)}
        <span class="rowf"><span class="muted">${t('evFolderPath', 'Папка')}</span><input class="k-box" type="text" id="fFolderPath" value="${esc(evFolder && typeof evFolder.path === 'string' ? evFolder.path : '')}" placeholder="${esc(t('evFolderPathHint', 'D:\\Входящие'))}" style="flex:1;min-width:260px"></span>
        <span class="rowf"><span class="muted">${t('evFolderMask', 'Маска имён')}</span><input class="k-box" type="text" id="fFolderMask" value="${esc(evFolder && typeof evFolder.mask === 'string' ? evFolder.mask : '')}" placeholder="*.pdf, *.docx" style="width:200px"><span class="muted">${t('evFolderMaskHint', 'пусто — все файлы')}</span></span>
        ${cb('fFolderEach', t('evFolderEach', 'Отдельный прогон на каждый файл'), !!(evFolder && evFolder.each === true))}
        <span class="hint">${t('evFolderHint', 'По умолчанию — пачкой: программа ждёт 30 с после последнего нового файла и запускает один прогон со списком всех файлов. Вложенные папки не смотрятся. Файл, который ещё пишется, ждут. Файлы, которые записал прогон автоматизации, событием не считаются — и файл, положенный в папку во время такого прогона, тоже')}</span></div>
      <div class="fld wide" style="gap:8px" id="fAfterBox"><label>${t('evAfter', 'Запускать после автоматизации')}</label>
        ${afterIds.length ? afterIds.map((/** @type {string} */ id) => { const x = others.find((/** @type {any} */ y) => y.id === id); return cb(`fAfter_${id}`, esc(x ? nameOf(x) : id), evAfter.includes(id)); }).join('') : `<span class="muted">${t('evAfterNone', 'других автоматизаций пока нет')}</span>`}
        <span class="hint">${t('evAfterHint', 'Запустится, когда выбранная закончит прогон: готово, ошибка или остановлена лимитом. Цепочку, которая замыкается в круг, сохранить нельзя')}</span></div>
      <div class="fld"><label for="fEvPer">${t('evPer', 'Не чаще, раз в час')}</label><div class="rowf"><input class="k-box" type="number" id="fEvPer" min="1" max="60" step="1" value="${esc(Number.isInteger(ev.perHour) ? ev.perHour : 6)}" style="width:70px"><span class="muted">${t('evPerHint', 'запусков по событию; лишние за этот час пропускаются')}</span></div>${mark('events')}</div>
      <div class="sec">${t('brTitle', 'Встроенный браузер')}</div>
      <div class="fld wide" style="gap:8px"><label for="fBrowser">${t('brPages', 'Страницы, которые прогон прочитает')}</label><textarea class="k-box" id="fBrowser" spellcheck="false" style="min-height:60px" placeholder="https://example.com/admin/orders">${esc(c.browser && Array.isArray(c.browser.pages) ? c.browser.pages.join('\n') : '')}</textarea>
        <div class="rowf"><button class="bbtn btn" id="loginSites" type="button">${t('brLogin', 'Войти на сайты')}</button><span class="muted">${esc(project ? t('brPart', 'вход для проекта «{name}»', { name: projectName(project) }) : t('brPartCommon', 'вход в общем разделе «Автоматизации»'))}</span></div>
        <span class="hint">${t('brHint', 'Адрес на строку, до 10. Перед скриптом и агентом прогон откроет их в скрытом окне и только прочитает: текст и снимок, без кликов и ввода. Текст получит агент, файлы — скрипт (папка в KERMACH_BROWSER). Входы у автоматизаций свои, отдельно от браузера проекта: нажмите «Войти на сайты», войдите и закройте окно. Браузерные прогоны идут по одному')}</span>${mark('browser')}</div>
      <div class="sec">${t('condTitle', 'Когда не запускать')}</div>
      <div class="fld wide" style="gap:8px">${['load', 'gate', 'cards', 'busy'].map((k) => cb(`fCond_${k}`, condText(k), !!(c.conditions && c.conditions[k]))).join('')}
        <span class="hint">${t('condHint', 'Пропущенный прогон запустится один раз, когда условие снимется. Пропуск старше следующего планового не догоняется')}</span></div>
      <div class="sec" data-ag>${t('rights', 'Что агенту можно')}</div>
      <div class="fld" data-ag style="gap:8px">${cb('fRead', t('fRead', 'Читать файлы'), true, true)}${cb('fOwn', t('fOwn', 'Писать в свою папку автоматизации'), true, true)}${cb('fNet', t('fNet', 'Выходить в интернет'), c.internet !== false && !('internet' in bad))}
        <span id="fWriteBox">${cb('fWrite', t('fWrite', 'Писать в папку проекта'), !!c.writeProject)}</span><span class="hint" id="writeHint">${t('writeHint', 'Только у проектной')}</span>
        <span class="hint warn" id="netCodex" style="display:none">${t('netCodex', 'У codex интернета нет: в его песочнице на Windows сеть не работает')}</span>${mark('internet', 'writeProject')}</div>
      <div class="fld" data-ag style="gap:8px">${cb('fCmd', t('fCmd', 'Запускать команды'), !!cmds)}${cb('fMcp', t('fMcp', 'Использовать MCP'), false, true)}
        <label for="fCmds" style="margin-top:2px">${t('fCmds', 'Команды без вопроса')}</label><input class="k-box" type="text" id="fCmds" value="${esc(cmds)}" spellcheck="false" placeholder="git status, hostname">
        <span class="hint">${t('cmdHint', 'Через запятую, каждая целиком, без * и цепочек. Без этого команды не запускаются. MCP у автоматизаций выключены')}</span>
        <span class="hint warn" id="cmdCodex" style="display:none">${t('cmdCodex', 'У codex список не действует: он запускает любые команды сам, но в песочнице — писать только в свою папку (или в папку проекта, если разрешено), без сети')}</span>
        <span class="hint warn" id="cmdWarn">${t('cmdWarn', 'Эти команды могут менять файлы в любой папке. Ограничение «писать только в…» действует на правку файлов, не на команды')}</span>
        <div id="cmdExt" class="ext" style="display:none"></div>
        <span class="hint">${t('keep', 'Хранятся последние 50 прогонов')}</span>${mark('commands')}</div>
      <div class="fld" data-ag style="gap:8px"><label for="fSkills">${t('fSkills', 'Скиллы')}</label><input class="k-box" type="text" id="fSkills" value="${esc((c.skills || []).join(', '))}" spellcheck="false" placeholder="wp-backup">
        <span class="hint">${t('skillsHint', 'Имена скиллов через запятую — имя папки в .claude\\skills (вашей или проекта). Агент получит текст SKILL.md только после того, как вы его посмотрите и нажмёте «Да, разрешить». Изменится текст — автоматизация встанет до нового «да». Соседние файлы скилла агент не получает')}</span>
        <span class="hint warn" id="skillsCodex" style="display:none">${t('skillsCodex', 'Скиллы — только для claude: codex их не получает')}</span>${mark('skills')}</div>
      </div>
      <div class="foot">${a ? `<button class="bbtn btn danger" id="fDel">${t('delete', 'Удалить')}</button>` : ''}<span class="msg" id="fMsg"></span><span class="sp"></span>
        <button class="bbtn btn plain" id="fCancel">${t('cancel', 'Отмена')}</button><button class="bbtn btn pri" id="fSave">${t('save', 'Сохранить')}</button></div>`;
    return h;
  }

  // ---- Editing by sections (t2170, screen 5, card 4; question 1, A), only Kermach and Termius Dark ----
  // The sections show and hide parts of ONE form #form (the data-sec attribute and CSS), and are not separate forms: "Save" reads all the fields at once through formOf(),
  // and an edit in two sections goes out in one save. The fields, their ids and keys are as before; there are no new fields.
  /** The edit sections: a key and a label. */
  const SECS = () => [['main', t('ed.main', 'Основное')], ['when', t('ed.when', 'Когда запускать')], ['agent', t('ed.agent', 'Агент и оплата')],
    ['out', t('ed.out', 'Итоги и уведомления')], ['rights', t('ed.rights', 'Права агента')], ['skills', t('ed.skills', 'Скиллы')]];
  /** A batch (N10): only "Main", "When to run" and "Results and notifications". */
  const BATCH_SECS = ['main', 'when', 'out'];
  /** A snapshot of the form at the moment of opening: "There are unsaved changes" is checked against it. */
  let editSnap = '';
  /**
   * A settings row (memo 17, item 5): the name and the hints on the left, the control on the right; wide puts the control under the name at full width.
   * The .fld class stays: the probes rely on it (closest('.fld')). @param {string} s @param {string} left @param {string} ctl @param {string} [attrs] @param {boolean} [wide]
   */
  const erow = (s, left, ctl, attrs = '', wide = false) => `<div class="fld er${wide ? ' ew' : ''}" data-s="${s}"${attrs}><div class="el">${left}</div><div class="ec">${ctl}</div></div>`;
  /** The row's name and the hints under it. @param {string} id @param {string} name @param {string} [hints] */
  const elab = (id, name, hints = '') => `<label${id ? ` for="${id}"` : ''} class="en">${name}</label>${hints}`;
  /** A switch instead of a checkbox: the same input type=checkbox with the same id, so formOf and the probes read .checked; the look is CSS. @param {string} id @param {boolean} on */
  const esw = (id, on, dis = false) => `<label class="cb${dis ? ' dis' : ''}"><input class="k-switch" type="checkbox" id="${id}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}></label>`;
  /** A group heading, with the hint as a line under it (memo 17, item 6). @param {string} s @param {string} name */
  const egrp = (s, name, hint = '', attrs = '') => `<div class="eg k-head" data-s="${s}"${attrs}>${name}${hint ? `<span class="egh">${hint}</span>` : ''}</div>`;
  /** A hint as a line. @param {string} text */
  const ehint = (text, id = '', warn = false, hidden = false) => `<span class="hint${warn ? ' warn' : ''}"${id ? ` id="${id}"` : ''}${hidden ? ' style="display:none"' : ''}>${text}</span>`;
  /** The selected section: the previous one if this form has it, otherwise "Main". @param {string[]} keys */
  const secOf = (keys) => (view.sec && keys.includes(view.sec) ? view.sec : 'main');

  /** The sections column (PartAutoEditNav): "← Name", the sections, and "Delete automation..." at the bottom, away from "Save" (memo 17, item 7). @param {any} a @param {string[]} keys @param {string} cur @param {Record<string, string>} [marks] */
  function editNav(a, keys, cur, marks = {}) {
    const items = SECS().filter(([k]) => keys.includes(k)).map(([k, n]) => `<button class="ai${k === cur ? ' on' : ''}" data-sec="${k}" title="${esc(n)}"><span class="al">${esc(n)}</span><span class="ac${marks[k] ? ' wait' : ''}" data-secmark="${k}">${marks[k] || ''}</span></button>`).join('');
    return `<nav id="enav" class="anav enav"><div class="back" id="toBack" title="${esc(a ? nameOf(a) : t('backList', 'Назад к списку'))}">${ic('back', 13)}<span class="al">${a ? esc(nameOf(a)) : t('backList', 'Назад к списку')}</span></div>
      <div class="ascroll">${items}</div>${a ? `<div class="afoot"><button class="bbtn btn danger" id="fDel">${t('ed.delete', 'Удалить автоматизацию…')}</button></div>` : ''}</nav>`;
  }
  /** The section heading and the "enabled" switch on the right. @param {string[]} keys @param {string} cur @param {boolean} on */
  const editHead = (keys, cur, on, tag = '') => `<div class="head"><h1 id="secTitle">${esc((SECS().find(([k]) => k === cur) || SECS()[0])[1])}</h1>${tag}<span class="sp"></span>
      <span class="muted onw" id="onText">${on ? t('on', 'включена') : t('off', 'выключена')}</span><button class="sw${on ? ' on' : ''}" id="fOn"></button></div>`;
  /** The bottom strip: on the left "There are unsaved changes" or a save error (N29), on the right "Cancel" and "Save". */
  const editFoot = () => `<div class="foot"><span class="msg" id="fMsg"></span><span class="dirty" id="fDirty"></span><span class="sp"></span>
      <button class="bbtn btn plain" id="fCancel">${t('cancel', 'Отмена')}</button><button class="bbtn btn pri" id="fSave">${t('save', 'Сохранить')}</button></div>`;

  function editScreenNew() {
    const a = view.dir ? itemOf(view.dir) : null;
    if (a && isBatch(a)) return batchEditNew(a);
    const { bad, c, r, ev, evOn, evAfter, evFolder, others, afterIds, agent, date, mark, none, project, opt, cmds, sc, mode } = editCtx(a);
    const keys = SECS().map(([k]) => k);
    const cur = secOf(keys);
    // Permissions waiting for a "yes" (N27, answer 4A): a command gets "Yes, allow" right in the frame of the "Agent permissions" section, and a skill gets it on its own screen from the card.
    const pm = a && !a.foreign ? a.perms : null;
    const extWait = pm ? (pm.external || []).filter((/** @type {any} */ x) => x.code !== 'ok') : [];
    const skWait = pm ? (pm.skills || []).filter((/** @type {any} */ k) => k.code !== 'ok') : [];
    const wait = `<i class="k-sign" data-k="needs"></i> ${t('ed.waitYes', 'ждёт «да»')}`;
    const AG = ' data-ag';
    const scriptOnly = `<div class="enote" data-s="{s}">${t('ed.scriptOnly', 'Агент не запускается: в разделе «Основное» в «Что запускать» выбран скрипт')}</div>`;
    let f = '';
    // Main: the name, the place, what to run, the script and the site addresses (N25), the task.
    f += erow('main', elab('fName', t('fName', 'Название'), mark('name')), `<input class="k-box" type="text" id="fName" value="${esc(c.name || '')}" maxlength="200" spellcheck="false">`);
    f += erow('main', elab('fWhere', t('fWhere', 'Где работает'), ehint(a ? t('whereFixed', 'Место нельзя поменять: создайте новую автоматизацию') : t('whereHint', 'Проектная работает в папке проекта и лежит в нём, в .kermach\\automations'))),
      `<select id="fWhere"${a ? ' disabled' : ''}>${opt('', t('commonLong', 'Общая (не для проекта)'), project)}${data.projects.map((p) => opt(p.path, p.name, project)).join('')}</select>`);
    f += erow('main', elab('fMode', t('fMode', 'Что запускать'), `${ehint('', 'modeHint')}${mark('script')}`),
      `<select id="fMode">${opt('agent', t('mode.agent', 'Агента'), mode)}${opt('script', t('mode.script', 'Скрипт'), mode)}${opt('both', t('mode.both', 'Скрипт, а если он вернул 1 — агента'), mode)}</select>`);
    f += erow('main', elab('fScriptKind', t('fScriptShort', 'Скрипт'), ehint(t('scriptHint', 'run.js, run.ps1 или run.sh. Имя без папки — файл в папке автоматизации (его заготовку Kermach создаст сам); путь — от папки проекта. Код выхода: 0 — сообщать нечего, 1 — есть что сообщить, другой — сбой'))
      + ehint(t('scriptWarn', 'Скрипт работает с полными правами Windows. Запустится только после того, как вы посмотрите его и нажмёте «Да, включить». Изменится файл — автоматизация встанет до нового «да»'), '', true)),
      `<div class="rowf"><select id="fScriptKind">${opt('file', t('sk.file', 'Файл'), sc.command !== undefined ? 'command' : 'file')}${opt('command', t('sk.command', 'Команда'), sc.command !== undefined ? 'command' : 'file')}</select>
        <input class="k-box" type="text" id="fScriptFile" value="${esc(sc.file || '')}" maxlength="500" spellcheck="false" placeholder="run.js"><input class="k-box" type="text" id="fScriptCmd" value="${esc(sc.command || '')}" maxlength="2000" spellcheck="false" placeholder="npm test"></div>`, ' id="fScriptBox"');
    if (Array.isArray(c.sites)) {
      f += erow('main', elab('fSites', t('fSites', 'Адреса сайтов'), ehint(t('sitesHint', 'По одному адресу в строке, например https://example.com. Адрес без https:// программа дополнит сама. Адреса можно менять когда угодно: разрешать скрипт заново не нужно'))
        + `${ehint('', 'sitesWarn', true)}${mark('sites')}`), `<textarea class="k-box" id="fSites" spellcheck="false" placeholder="https://example.com">${esc(c.sites.join('\n'))}</textarea>`, ' id="fSitesBox"', true);
    }
    f += erow('main', elab('fTask', t('fTask', 'Задание для агента')), `<textarea class="k-box" id="fTask" spellcheck="false">${esc(a ? a.task : '')}</textarea>`, ' id="fTaskBox"', true);
    // When to run (N26, N28): the schedule, events, the board, the folder, after others; several at once, as now (flaw 6 of the mockup), the per-hour limit, and "When not to run".
    f += egrp('when', t('ed.schedule', 'По расписанию'));
    f += erow('when', elab('fKind', t('fRepeat', 'Повтор'), mark('kind')),
      `<select id="fKind">${none(!r.kind)}${opt('once', t('k.once', 'Один раз'), r.kind)}${opt('daily', t('k.daily', 'Каждый день'), r.kind)}${opt('weekdays', t('k.weekdays', 'По будням'), r.kind)}${opt('weekly', t('k.weekly', 'Раз в неделю'), r.kind)}${opt('hours', t('k.hours', 'Каждые N часов'), r.kind)}${opt('event', t('k.event', 'Нет — только по событию'), r.kind)}</select>`);
    f += erow('when', elab('fTime', t('fTime', 'Время'), `${ehint('', 'kindHint')}${mark('time', 'date', 'day', 'hours')}`),
      `<div class="rowf"><input class="k-box" type="time" id="fTime" value="${esc(r.time || '')}"><input class="k-box" type="date" id="fDate" value="${esc(date)}">
        <select id="fDay">${none('day' in bad)}${DAYS().map((d, i) => opt(String(i), d, r.day === undefined ? ('day' in bad ? '' : 1) : r.day)).join('')}</select>
        <span id="fHoursBox" class="rowf"><span class="muted">N</span><input class="k-box" type="number" id="fHours" min="1" max="24" value="${esc(r.hours || ('hours' in bad ? '' : 6))}"></span></div>`, ' id="fTimeBox"');
    f += erow('when', elab('fCatch', t('fCatch', 'Компьютер был выключен в это время — запустить один раз после включения'), mark('catchUp')), esw('fCatch', c.catchUp !== false && !('catchUp' in bad)));
    f += egrp('when', t('evTitle', 'Когда запускать по событию'), t('evHint', 'Проектная слушает только свой проект, общая — все проекты. События видит открытая программа Kermach: пока она закрыта, по событию ничего не запускается. Коммиты самих автоматизаций событием не считаются'));
    f += `<div data-s="when" id="fEvBox">${EVENT_NAMES.map((k) => erow('when', elab(`fEv_${k}`, eventText(k)), esw(`fEv_${k}`, evOn.includes(k)))).join('')}</div>`;
    f += `<div data-s="when" id="fEvBoardBox">${egrp('when', t('evBoard', 'События «Роадмапа»'), t('evBoardHint', 'Есть только у проекта с «Роадмапом». Правки доски, которые сделал прогон автоматизации (закрыл карту, завёл заметку), событием не считаются'))}
      ${BOARD_EVENT_NAMES.map((k) => erow('when', elab(`fEv_${k}`, eventText(k)), esw(`fEv_${k}`, evOn.includes(k))) + (k === 'phase-cards-done' ? `<div class="enone muted" data-s="when" id="evPull">${pullText()}</div>` : '')).join('')}
      ${erow('when', elab('fEvWait', t('evWait', 'Карта ждёт ответа дольше, ч')), `<input class="k-box" type="number" id="fEvWait" min="1" max="168" step="1" value="${esc(Number.isInteger(ev.waitHours) ? ev.waitHours : 2)}">`)}</div>`;
    f += `<div data-s="when" id="fFolderBox">${egrp('when', t('evFolder', 'Новые файлы в папке'), t('evFolderHint', 'По умолчанию — пачкой: программа ждёт 30 с после последнего нового файла и запускает один прогон со списком всех файлов. Вложенные папки не смотрятся. Файл, который ещё пишется, ждут. Файлы, которые записал прогон автоматизации, событием не считаются — и файл, положенный в папку во время такого прогона, тоже'))}
      ${erow('when', elab('fFolderOn', t('evFolderOn', 'Запускать, когда в папке появились или изменились файлы')), esw('fFolderOn', !!evFolder))}
      ${erow('when', elab('fFolderPath', t('evFolderPath', 'Папка')), `<input class="k-box" type="text" id="fFolderPath" value="${esc(evFolder && typeof evFolder.path === 'string' ? evFolder.path : '')}" placeholder="${esc(t('evFolderPathHint', 'D:\\Входящие'))}">`)}
      ${erow('when', elab('fFolderMask', t('evFolderMask', 'Маска имён'), ehint(t('evFolderMaskHint', 'пусто — все файлы'))), `<input class="k-box" type="text" id="fFolderMask" value="${esc(evFolder && typeof evFolder.mask === 'string' ? evFolder.mask : '')}" placeholder="*.pdf, *.docx">`)}
      ${erow('when', elab('fFolderEach', t('evFolderEach', 'Отдельный прогон на каждый файл')), esw('fFolderEach', !!(evFolder && evFolder.each === true)))}</div>`;
    f += `<div data-s="when" id="fAfterBox">${egrp('when', t('evAfter', 'Запускать после автоматизации'), t('evAfterHint', 'Запустится, когда выбранная закончит прогон: готово, ошибка или остановлена лимитом. Цепочку, которая замыкается в круг, сохранить нельзя'))}
      ${afterIds.length ? afterIds.map((/** @type {string} */ id) => { const x = others.find((/** @type {any} */ y) => y.id === id); return erow('when', elab(`fAfter_${id}`, esc(x ? nameOf(x) : id)), esw(`fAfter_${id}`, evAfter.includes(id))); }).join('')
        : `<div class="enone muted" data-s="when">${t('evAfterNone', 'других автоматизаций пока нет')}</div>`}</div>`;
    f += erow('when', elab('fEvPer', t('evPer', 'Не чаще, раз в час'), `${ehint(t('evPerHint', 'запусков по событию; лишние за этот час пропускаются'))}${mark('events')}`),
      `<input class="k-box" type="number" id="fEvPer" min="1" max="60" step="1" value="${esc(Number.isInteger(ev.perHour) ? ev.perHour : 6)}">`);
    f += egrp('when', t('condTitle', 'Когда не запускать'), t('condHint', 'Пропущенный прогон запустится один раз, когда условие снимется. Пропуск старше следующего планового не догоняется'));
    f += ['load', 'gate', 'cards', 'busy'].map((k) => erow('when', elab(`fCond_${k}`, condText(k)), esw(`fCond_${k}`, !!(c.conditions && c.conditions[k])))).join('');
    // The agent and payment (N27): for codex the rows are grey and the hint under the row is orange, as now (agentFields, payFields).
    f += erow('agent', elab('fAgent', t('fAgent', 'Агент'), `${ehint(t('agentHint', 'Только установленные агенты, которых Kermach умеет запускать без человека'))}${mark('agent')}`), `<select id="fAgent">${agentOptions(agent)}</select>`, AG);
    f += erow('agent', elab('fModel', t('fModel', 'Модель'), mark('model')), `<select id="fModel">${modelOptions(agent, c.model)}</select>`, AG);
    f += erow('agent', elab('fPay', t('fPay', 'Оплата'), `${ehint('', 'payHint')}${mark('pay')}`), `<select id="fPay">${opt('sub', t('pay.sub', 'Подписка'), c.pay || 'sub')}${opt('key', t('pay.key', 'API-ключ («Кредиты»)'), c.pay || 'sub')}</select>`, AG);
    f += erow('agent', elab('fBudget', t('fBudget', 'Лимит денег на прогон, $'), `${ehint(t('budgetHint', 'дошёл до лимита — прогон остановится'), 'budgetHint')}${mark('budget')}`),
      `<input class="k-box" type="number" id="fBudget" min="0.01" max="100" step="0.01" value="${esc(c.budget === undefined ? '' : c.budget)}"><span class="muted">$</span>`, AG);
    f += scriptOnly.replace('{s}', 'agent');
    // Results and notifications.
    f += erow('out', elab('fNotify', t('fNotify', 'Показать уведомление Windows, когда прогон закончится'), mark('notify')), esw('fNotify', c.notify !== false && !('notify' in bad)));
    f += erow('out', elab('fTg', t('fTg', 'Сообщение в Telegram'), `${ehint(t('tgHint', 'Бот из «Настроек». «Только статус» — для заданий с личными данными клиентов: текст итога не уйдёт через Telegram'))}${mark('telegram')}`),
      `<select id="fTg">${opt('text', t('tg.text', 'С текстом итога'), c.telegram || 'text')}${opt('status', t('tg.status', 'Только статус'), c.telegram || 'text')}${opt('off', t('tg.off', 'Не отправлять'), c.telegram || 'text')}</select>`);
    f += erow('out', elab('fMemory', t('fMemory', 'Сколько прошлых итогов помнить'), `${ehint(t('memoryHint', 'агент видит ответы прошлых прогонов, каждый до 4000 знаков; 0 — не помнить'))}${ehint(t('keep', 'Хранятся последние 50 прогонов'))}${mark('memory')}`),
      `<input class="k-box" type="number" id="fMemory" min="0" max="5" step="1" value="${esc(c.memory === undefined ? 1 : c.memory)}">`);
    // Agent permissions: the frame of a command waiting for a "yes"; "Files", "Network and commands"; the "Built-in browser" is a group here (N25), and it works for a script too.
    if (extWait.length) {
      f += `<div data-s="rights"${AG}>${riskBox('permsEdit', t('ed.extWait', 'Команда за пределами компьютера ждёт вашего «да»'), extWait.map((/** @type {any} */ x) => `<div class="permrow pext"><span class="extLine">${esc(x.cmd)}</span>
        <span class="pst">${t('extWarnShort', 'действует за пределами этого компьютера: отправляет данные, заходит на серверы или публикует код. Агент сможет запускать её без вопроса каждый прогон')}</span>
        <span class="pb"><button class="bbtn btn small danger" data-permyes="ext" data-name="${esc(x.cmd)}">${t('permYes', 'Да, разрешить')}</button></span></div>`).join(''), '')}</div>`;
    }
    f += egrp('rights', t('ed.files', 'Файлы'), '', AG);
    f += erow('rights', elab('fRead', t('fRead', 'Читать файлы'), ehint(t('ed.always', 'Всегда'))), esw('fRead', true, true), AG);
    f += erow('rights', elab('fOwn', t('fOwn', 'Писать в свою папку автоматизации'), ehint(t('ed.always', 'Всегда'))), esw('fOwn', true, true), AG);
    f += erow('rights', elab('fWrite', t('fWrite', 'Писать в папку проекта'), ehint(t('writeHint', 'Только у проектной'), 'writeHint')), `<span id="fWriteBox">${esw('fWrite', !!c.writeProject)}</span>`, AG);
    f += egrp('rights', t('ed.net', 'Сеть и команды'), '', AG);
    f += erow('rights', elab('fNet', t('fNet', 'Выходить в интернет'), `${ehint(t('netCodex', 'У codex интернета нет: в его песочнице на Windows сеть не работает'), 'netCodex', true, true)}${mark('internet', 'writeProject')}`), esw('fNet', c.internet !== false && !('internet' in bad)), AG);
    f += erow('rights', elab('fCmd', t('fCmd', 'Запускать команды'), ehint(t('cmdWarn', 'Эти команды могут менять файлы в любой папке. Ограничение «писать только в…» действует на правку файлов, не на команды'), 'cmdWarn', true)), esw('fCmd', !!cmds), AG);
    f += erow('rights', elab('fCmds', t('fCmds', 'Команды без вопроса'), `${ehint(t('cmdHint', 'Через запятую, каждая целиком, без * и цепочек. Без этого команды не запускаются. MCP у автоматизаций выключены'))}
      ${ehint(t('cmdCodex', 'У codex список не действует: он запускает любые команды сам, но в песочнице — писать только в свою папку (или в папку проекта, если разрешено), без сети'), 'cmdCodex', true, true)}<div id="cmdExt" class="ext" style="display:none"></div>${mark('commands')}`),
      `<input class="k-box" type="text" id="fCmds" value="${esc(cmds)}" spellcheck="false" placeholder="git status, hostname">`, AG);
    f += erow('rights', elab('fMcp', t('fMcp', 'Использовать MCP'), ehint(t('ed.mcpOff', 'У автоматизаций MCP выключены'))), esw('fMcp', false, true), AG);
    f += egrp('rights', t('brTitle', 'Встроенный браузер'), t('brHint', 'Адрес на строку, до 10. Перед скриптом и агентом прогон откроет их в скрытом окне и только прочитает: текст и снимок, без кликов и ввода. Текст получит агент, файлы — скрипт (папка в KERMACH_BROWSER). Входы у автоматизаций свои, отдельно от браузера проекта: нажмите «Войти на сайты», войдите и закройте окно. Браузерные прогоны идут по одному'));
    f += erow('rights', elab('fBrowser', t('brPages', 'Страницы, которые прогон прочитает'), mark('browser')),
      `<textarea class="k-box" id="fBrowser" spellcheck="false" placeholder="https://example.com/admin/orders">${esc(c.browser && Array.isArray(c.browser.pages) ? c.browser.pages.join('\n') : '')}</textarea>
      <div class="rowf"><button class="bbtn btn plain" id="loginSites" type="button">${t('brLogin', 'Войти на сайты')}</button><span class="muted">${esc(project ? t('brPart', 'вход для проекта «{name}»', { name: projectName(project) }) : t('brPartCommon', 'вход в общем разделе «Автоматизации»'))}</span></div>`, '', true);
    // Skills: a field and a hint; a skill waiting for a "yes" is a line (look and allow in the card, whose screen does not lose the form's edit).
    if (skWait.length) f += `<div data-s="skills"${AG}>${riskBox('skillsEdit', t('ed.skillWait', 'Ждёт вашего «да»: {names}. Посмотреть и разрешить — в карточке автоматизации', { names: skWait.map((/** @type {any} */ k) => k.name).join(', ') }), '', '')}</div>`;
    f += erow('skills', elab('fSkills', t('fSkills', 'Скиллы'), `${ehint(t('skillsHint', 'Имена скиллов через запятую — имя папки в .claude\\skills (вашей или проекта). Агент получит текст SKILL.md только после того, как вы его посмотрите и нажмёте «Да, разрешить». Изменится текст — автоматизация встанет до нового «да». Соседние файлы скилла агент не получает'))}
      ${ehint(t('skillsCodex', 'Скиллы — только для claude: codex их не получает'), 'skillsCodex', true, true)}${mark('skills')}`), `<input class="k-box" type="text" id="fSkills" value="${esc((c.skills || []).join(', '))}" spellcheck="false" placeholder="wp-backup">`, AG);
    f += scriptOnly.replace('{s}', 'skills');
    /** @type {Record<string, string>} */
    const marks = {};
    if (extWait.length) marks.rights = wait;
    if (skWait.length) marks.skills = wait;
    return `<div class="alay aedit">${editNav(a, keys, cur, marks)}<div class="amain aform">${editHead(keys, cur, !a || a.on)}
      <div class="form" id="form" data-sec="${cur}">${f}</div>${editFoot()}</div></div>`;
  }

  /** A batch (N10): the same sections, but only "Main", "When to run" and "Results and notifications"; "What it sends" is read-only. @param {any} a */
  function batchEditNew(a) {
    const c = a.cfg || a.raw || {};
    const r = c.repeat && typeof c.repeat === 'object' ? c.repeat : {};
    const opt = (/** @type {string} */ v, /** @type {string} */ n, /** @type {any} */ cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(n)}</option>`;
    const today = new Date();
    const date = typeof r.date === 'string' ? r.date : `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const day = Number.isInteger(r.day) ? r.day : 1;
    const s = data.spend;
    const cur = secOf(BATCH_SECS);
    let f = '';
    f += erow('main', elab('fName', t('fName', 'Название')), `<input class="k-box" type="text" id="fName" value="${esc(typeof c.name === 'string' ? c.name : '')}" maxlength="200" spellcheck="false">`);
    f += erow('main', elab('', esc(t('bt.whatTitle', 'Что отправляет')), `<span class="hint ev">${a.cfg ? esc(batchWhat(a)) : esc(a.error || '')}</span>${ehint(esc(t('bt.editByAgent', 'Указание, файлы и модель меняет агент из чата: попросите его, и правка придёт сюда на подтверждение')))}`), '', ' id="batchWhatRow"', true);
    f += egrp('when', t('ed.schedule', 'По расписанию'));
    f += erow('when', elab('fKind', t('fRepeat', 'Повтор')),
      `<select id="fKind">${r.kind ? '' : '<option value="" selected>—</option>'}${opt('once', t('k.once', 'Один раз'), r.kind)}${opt('daily', t('k.daily', 'Каждый день'), r.kind)}${opt('weekdays', t('k.weekdays', 'По будням'), r.kind)}${opt('weekly', t('k.weekly', 'Раз в неделю'), r.kind)}${opt('hours', t('k.hours', 'Каждые N часов'), r.kind)}</select>`);
    f += erow('when', elab('fTime', t('fTime', 'Время'), ehint('', 'kindHint')),
      `<div class="rowf"><input class="k-box" type="time" id="fTime" value="${esc(typeof r.time === 'string' ? r.time : '')}"><input class="k-box" type="date" id="fDate" value="${esc(date)}"><select id="fDay">${DAYS().map((d, i) => opt(String(i), d, day)).join('')}</select>
        <span id="fHoursBox" class="rowf"><span class="muted">N</span><input class="k-box" type="number" id="fHours" min="1" max="24" value="${esc(Number.isInteger(r.hours) ? r.hours : 6)}"></span></div>`, ' id="fTimeBox"');
    f += erow('when', elab('fCatch', t('fCatch', 'Компьютер был выключен в это время — запустить один раз после включения')), esw('fCatch', c.catchUp !== false));
    f += egrp('when', t('condTitle', 'Когда не запускать'));
    f += ['load', 'gate', 'cards', 'busy'].map((k) => erow('when', elab(`fCond_${k}`, condText(k)), esw(`fCond_${k}`, !!(c.conditions && c.conditions[k])))).join('');
    f += erow('out', elab('fNotify', t('fNotify', 'Показать уведомление Windows, когда прогон закончится')), esw('fNotify', c.notify !== false));
    f += erow('out', elab('fTg', t('fTg', 'Сообщение в Telegram')), `<select id="fTg">${opt('text', t('tg.text', 'С текстом итога'), c.telegram || 'text')}${opt('status', t('tg.status', 'Только статус'), c.telegram || 'text')}${opt('off', t('tg.off', 'Не отправлять'), c.telegram || 'text')}</select>`);
    f += erow('out', elab('', esc(t('bt.limit', 'Месячный лимит на API-ключе')), s ? ehint(esc(t('bt.limitWhere', 'Общий для всех автоматизаций на ключе. Меняется в списке автоматизаций — «Изменить лимит»'))) : ''), '');
    return `<div class="alay aedit">${editNav(a, BATCH_SECS, cur)}<div class="amain aform">${editHead(BATCH_SECS, cur, a.on, `<span class="tag">${esc(t('bt.tag', 'пачка'))}</span>`)}
      <div class="form" id="form" data-batch="1" data-sec="${cur}">${f}</div>${editFoot()}</div></div>`;
  }

  /** A snapshot of what will go to auto:save. */
  const editNow = () => { const f = document.getElementById('form'); return f ? JSON.stringify(f.dataset.batch ? batchForm() : formOf()) : ''; };
  /** "There are unsaved changes" (g, item 6): the form differs from the snapshot taken at opening. A save error takes this place (N29, CSS). */
  function dirtyCheck() {
    const d = document.getElementById('fDirty');
    if (!d || view.name !== 'edit') return;
    d.textContent = editNow() !== editSnap ? t('ed.dirty', 'Есть несохранённые изменения') : '';
  }
  /** Section marks: the sign "stopped" at a section with a wrong field (N29); editNav sets the mark "waiting for a yes". */
  function secMarks() {
    for (const m of /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#enav [data-secmark]')])) {
      const k = m.dataset.secmark || '';
      if (m.innerHTML) continue;
      if (document.querySelector(`#form [data-s="${k}"] [data-bad]`)) { m.innerHTML = '<i class="k-sign" data-k="stopped"></i>'; m.classList.add('bad'); m.title = t('ed.bad', 'Здесь поле с ошибкой'); }
    }
  }
  /** A switch between sections without a redraw: what was typed into the form stays. @param {string} k */
  function setSec(k) {
    view.sec = k;
    const f = document.getElementById('form');
    if (!f) return;
    f.dataset.sec = k;
    f.scrollTop = 0;
    for (const b of /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#enav [data-sec]')])) b.classList.toggle('on', b.dataset.sec === k);
    const n = SECS().find(([x]) => x === k);
    if (n) $('secTitle').textContent = n[1];
  }

  const option = (/** @type {string} */ v, /** @type {string} */ n, /** @type {any} */ cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(n)}</option>`;
  /**
   * The "Agent" list (t1908): only installed and enabled agents (auto:list, agents). A saved agent that is not here stays selected
   * with a "not installed" note, and is not silently replaced by claude. @param {string} cur
   */
  function agentOptions(cur) {
    const ids = (Array.isArray(data.agents) ? data.agents : []).map((x) => x.id);
    if (cur && !ids.includes(cur)) ids.push(cur);
    return ids.map((id) => option(id, agentTitle(id), cur)).join('');
  }
  /** The "Model" list of the selected agent; a saved model that is not in the list (codex changed its list) stays selected. @param {string} agent @param {string} [cur] */
  function modelOptions(agent, cur) {
    const list = modelsOf(agent).slice();
    if (cur && !list.includes(cur)) list.push(cur);
    return (cur ? '' : '<option value="" selected>—</option>') + list.map((m) => option(m, modelLong(m, agent), cur)).join('');
  }
  /** An agent change (t1908): the model list becomes the new agent's models, with "as in the agent's settings" first. */
  function agentChanged() {
    const agent = /** @type {HTMLSelectElement} */ ($('fAgent')).value;
    $('fModel').innerHTML = modelOptions(agent, 'auto');
    kindFields();
  }

  /**
   * The fields that codex does not have (t1908, the automation functions spec, item 1): the money limit per run (codex does not stop by money),
   * the internet (in codex's sandbox on Windows the network does not work), and the command list (codex runs commands in its sandbox itself). They are grey, with a hint;
   * the checkbox values are remembered and come back when the agent is switched back to claude.
   */
  function agentFields() {
    const codex = /** @type {HTMLSelectElement} */ ($('fAgent')).value === 'codex';
    const budget = /** @type {HTMLInputElement} */ ($('fBudget'));
    budget.disabled = codex;
    $('budgetHint').textContent = codex ? t('budgetCodex', 'У codex лимита на прогон нет: он не сообщает цену и не останавливается по деньгам. Поле работает только у claude')
      : t('budgetHint', 'дошёл до лимита — прогон остановится');
    $('budgetHint').classList.toggle('warn', codex);
    // The checkboxes show what codex actually does: no internet (unchecked), commands are run (checked). Both are grey.
    for (const [id, codexOn] of /** @type {[string, boolean][]} */ ([['fNet', false], ['fCmd', true]])) {
      const box = /** @type {HTMLInputElement} */ ($(id));
      if (codex && !box.disabled) { box.dataset.was = box.checked ? '1' : ''; box.checked = codexOn; }
      if (!codex && box.disabled && box.dataset.was !== undefined) { box.checked = box.dataset.was === '1'; delete box.dataset.was; }
      box.disabled = codex;
      /** @type {HTMLElement} */ (box.parentElement).classList.toggle('dis', codex);
    }
    $('netCodex').style.display = codex ? '' : 'none';
    $('cmdCodex').style.display = codex ? '' : 'none';
    payFields(codex);
    return codex;
  }

  /**
   * The "Payment" list (t1909, the automation functions spec, item 2): a new automation uses a subscription. For codex there is only a subscription: the "Credits" key is an Anthropic key,
   * the list is grey, and the key choice is remembered and comes back when the agent is switched back to claude. If no key is set, there is a warning.
   * @param {boolean} codex
   */
  function payFields(codex) {
    const sel = /** @type {HTMLSelectElement} */ ($('fPay'));
    if (codex && !sel.disabled) { sel.dataset.was = sel.value; sel.value = 'sub'; }
    if (!codex && sel.disabled && sel.dataset.was !== undefined) { sel.value = sel.dataset.was; delete sel.dataset.was; }
    sel.disabled = codex;
    const key = sel.value === 'key';
    const warn = codex || (key && !data.keySet);
    $('payHint').textContent = codex ? t('payCodex', 'У codex только подписка: ключ из «Кредитов» — для claude')
      : key ? (data.keySet ? t('payKey', 'Платит ключ из «Настройки» → «Кредиты API», расход — в журнале «Кредитов»') : t('payNoKey', 'Ключ не задан: «Настройки» → «Кредиты API». Без него прогон не начнётся'))
      : t('paySub', 'Лимит подписки кончился — прогон пропускается и сам на ключ не переходит');
    $('payHint').classList.toggle('warn', warn);
  }

  /** Shows the fields the selected repeat needs. */
  function kindFields() {
    const codex = agentFields();
    const k = /** @type {HTMLSelectElement} */ ($('fKind')).value;
    $('fTimeBox').style.display = k === 'event' ? 'none' : '';
    $('fEvBoardBox').style.display = boardShown() ? '' : 'none';
    $('fDate').style.display = k === 'once' || k === 'hours' ? '' : 'none';
    $('fDay').style.display = k === 'weekly' ? '' : 'none';
    $('fHoursBox').style.display = k === 'hours' ? '' : 'none';
    $('kindHint').textContent = k === 'hours' ? t('hintHours', 'Первый запуск — в эту дату и время, дальше каждые N часов') : k === 'once' ? t('hintOnce', 'Дата и время одного запуска') : '';
    const proj = !!(/** @type {HTMLSelectElement} */ ($('fWhere')).value);
    /** @type {HTMLInputElement} */ ($('fWrite')).disabled = !proj;
    $('writeHint').style.display = proj ? 'none' : '';
    /** @type {HTMLElement} */ ($('fWrite').parentElement).classList.toggle('dis', !proj);
    const cmdOn = /** @type {HTMLInputElement} */ ($('fCmd')).checked;
    /** @type {HTMLInputElement} */ ($('fCmds')).disabled = !cmdOn || codex;
    // The warning about commands appears only when they are enabled (d156): without commands it frightens for nothing. Codex has its own hint, cmdCodex.
    $('cmdWarn').style.display = cmdOn && !codex ? '' : 'none';
    /** @type {HTMLInputElement} */ ($('fSkills')).disabled = codex;
    $('skillsCodex').style.display = codex ? '' : 'none';
    extHint();
    scriptFields();
  }

  /**
   * A live red hint under the commands (t1912, item 18): commands that are not on the whitelist of known-local ones (externalOf, t1978) may act
   * outside the computer, and each will need its own "yes" in the automation's card. For codex, and when the checkbox is off, the list has no effect, so there is no hint.
   */
  function extHint() {
    const box = $('cmdExt');
    const codex = /** @type {HTMLSelectElement} */ ($('fAgent')).value === 'codex';
    const on = /** @type {HTMLInputElement} */ ($('fCmd')).checked;
    const fw = /** @type {HTMLInputElement} */ ($('fWrite'));
    const write = fw.checked && !fw.disabled;
    const ext = on && !codex ? /** @type {HTMLInputElement} */ ($('fCmds')).value.split(',').map((s) => s.trim()).filter((s) => extOf(s, write)) : [];
    box.style.display = ext.length ? '' : 'none';
    box.innerHTML = ext.length ? `<div class="extHead bbad">${toned('bbad')}${t('extHead', 'За пределами компьютера — после сохранения каждой нужно отдельное «да» в карточке автоматизации:')}</div>${ext.map((x) => `<div class="extLine">${esc(x)}</div>`).join('')}` : '';
  }

  /** The script fields (t1911): in the "script only" mode the agent's fields are hidden because no agent runs; a file or a command is one field out of two. */
  function scriptFields() {
    const mode = /** @type {HTMLSelectElement} */ ($('fMode')).value;
    const cmd = /** @type {HTMLSelectElement} */ ($('fScriptKind')).value === 'command';
    $('fScriptBox').style.display = mode === 'agent' ? 'none' : '';
    $('fScriptFile').style.display = cmd ? 'none' : '';
    $('fScriptCmd').style.display = cmd ? '' : 'none';
    $('form').classList.toggle('script-only', mode === 'script');
    $('modeHint').textContent = mode === 'script' ? t('modeScript', 'Агент не запускается: итог — код выхода и вывод скрипта')
      : mode === 'both' ? t('modeBoth', 'Агент запускается, только когда скрипт вернул 1, и получает его вывод') : '';
    sitesHint();
  }

  /**
   * An address from the "Site addresses" field (t2102): a copy of store.normSite and store.siteOk; the window hints at once, and store.check decides on saving.
   * The answer is the address with https://, or '' if it is not a site address. @param {string} raw
   */
  function siteOf(raw) {
    const x = String(raw || '').trim();
    const s = !x || /^[a-z][a-z0-9+.-]*:\/\//i.test(x) ? x : `https://${x}`;
    if (!s || s.length > 500 || /\s/.test(s)) return '';
    let u;
    try { u = new URL(s); } catch { return ''; }
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return '';
    const h = u.hostname;
    return h === 'localhost' || h.startsWith('[') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h) ? s : '';
  }

  /** A live hint under the "Site addresses" field (t2102): if empty, where to enter them; if there is junk, which line and what is right. */
  function sitesHint() {
    const box = $('sitesWarn');
    if (!box) return;
    const lines = /** @type {HTMLTextAreaElement} */ ($('fSites')).value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const bad = lines.find((s) => !siteOf(s));
    box.textContent = !lines.length ? t('sitesEmpty', 'Адресов пока нет — сторож не запустится. Впишите адреса в поле «Адреса сайтов», по одному в строке')
      : bad ? t('sitesBad', '«{s}» — не адрес сайта. Пишите так: https://example.com', { s: bad.slice(0, 80) }) : '';
    box.style.display = box.textContent ? '' : 'none';
  }

  /** The form turned into a description for auto:save. */
  function formOf() {
    const v = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id)).value;
    const on = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ ($(id)).checked;
    const kind = v('fKind');
    /** @type {any} */
    const repeat = kind === 'event' ? null : { kind, time: v('fTime') };
    if (repeat && (kind === 'once' || kind === 'hours')) repeat.date = v('fDate');
    // An empty day (a description with an error) is null: store.check will refuse instead of saving Sunday (Number('') is 0).
    if (repeat && kind === 'weekly') repeat.day = v('fDay') === '' ? null : Number(v('fDay'));
    if (repeat && kind === 'hours') repeat.hours = Number(v('fHours'));
    // Events (t1916): the event checkboxes, "run after", the per-hour limit. store.check does the validation and store.chainLoop detects a loop in the chain.
    const events = {
      // A hidden block of board events (a project without a Roadmap): its checkboxes are not taken (t1917).
      on: [...EVENT_NAMES, ...($('fEvBoardBox').style.display === 'none' ? [] : BOARD_EVENT_NAMES)].filter((k) => on(`fEv_${k}`)),
      after: [...document.querySelectorAll('#fAfterBox input[type=checkbox]')].filter((x) => /** @type {HTMLInputElement} */ (x).checked).map((x) => x.id.replace(/^fAfter_/, '')),
      perHour: v('fEvPer') === '' ? '' : Number(v('fEvPer')),
      waitHours: v('fEvWait') === '' ? '' : Number(v('fEvWait')),
      // Folder watching (t1918): if the checkbox is off, there is no key; an empty folder is a store.check refusal with a clear text.
      folder: on('fFolderOn') ? { path: v('fFolderPath').trim(), mask: v('fFolderMask').trim(), each: on('fFolderEach') } : null,
    };
    return {
      dir: view.dir, project: v('fWhere'), name: v('fName'), task: v('fTask'), agent: v('fAgent'), model: v('fModel'), budget: Number(v('fBudget')), memory: Number(v('fMemory')), telegram: v('fTg'), pay: v('fPay'), repeat,
      catchUp: on('fCatch'), notify: on('fNotify'), internet: on('fNet'), writeProject: on('fWrite'), on: $('fOn').classList.contains('on'),
      commands: on('fCmd') ? v('fCmds').split(',').map((s) => s.trim()).filter(Boolean) : [],
      skills: v('fSkills').split(',').map((s) => s.trim()).filter(Boolean),
      conditions: Object.fromEntries(['load', 'gate', 'cards', 'busy'].map((k) => [k, on(`fCond_${k}`)])),
      mode: v('fMode'), scriptKind: v('fScriptKind'), scriptFile: v('fScriptFile'), scriptCommand: v('fScriptCmd'), events,
      browser: v('fBrowser').split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
      // Site addresses (t2102): if there is no field, the key is not touched; if there is, it is a list of lines, even an empty one.
      ...($('fSites') ? { sites: v('fSites').split(/\r?\n/).map((s) => s.trim()).filter(Boolean) } : {}),
    };
  }

  /** The start events (t1916): the names are the same as in store.EVENTS. */
  const EVENT_NAMES = ['commit', 'merge', 'tab-done', 'tab-waiting'];
  /** The Roadmap events (t1917): the names are the same as in store.BOARD_EVENTS. */
  const BOARD_EVENT_NAMES = ['card-done', 'phase-cards-done', 'phase-accepted', 'card-waiting', 'card-error', 'board-note'];
  /** A start event's label (t1916, t1917). @param {string} k */
  function eventText(k) {
    return k === 'commit' ? t('ev.commit', 'Коммит в git')
      : k === 'merge' ? t('ev.merge', 'Слияние в git')
      : k === 'tab-done' ? t('ev.tabDone', 'Агент во вкладке закончил')
      : k === 'tab-waiting' ? t('ev.tabWaiting', 'Агент во вкладке ждёт ответа')
      : k === 'card-done' ? t('ev.cardDone', 'Карта закрылась')
      : k === 'phase-cards-done' ? t('ev.phaseCardsDone', 'Все карты фазы готовы')
      : k === 'phase-accepted' ? t('ev.phaseAccepted', 'Фаза принята')
      : k === 'card-waiting' ? t('ev.cardWaiting', 'Карта ждёт ответа')
      : k === 'card-error' ? t('ev.cardError', 'Карта встала с ошибкой')
      : k === 'board-note' ? t('ev.boardNote', 'Новая заметка на доске')
      : k;
  }
  /**
   * Whether to show the board events (t1917): for a project automation, when its project has a Roadmap; for a shared one, when at least one project has it.
   * If a board event is already selected (a description from a file), the block is always visible: otherwise the checkbox could not be cleared.
   */
  function boardShown() {
    const where = /** @type {HTMLSelectElement} */ ($('fWhere')).value;
    const ps = data.projects || [];
    const has = where ? ps.some((/** @type {any} */ p) => p.path === where && p.board) : ps.some((/** @type {any} */ p) => p.board);
    return has || BOARD_EVENT_NAMES.some((k) => { const x = /** @type {HTMLInputElement | null} */ ($(`fEv_${k}`)); return !!(x && x.checked); });
  }
  /** What the two events of cards that are done count too: the line stands right under them. */
  const pullText = () => t('evPull', 'Для событий «Карта закрылась» и «Все карты фазы готовы» считается и «готово», которое пришло с git pull');
  /** The events in one line, such as "Commit in git; after Report". @param {any} e */
  function eventsText(e) {
    if (!e || typeof e !== 'object') return '—';
    const on = Array.isArray(e.on) ? e.on.filter((/** @type {any} */ k) => EVENT_NAMES.includes(k) || BOARD_EVENT_NAMES.includes(k)).map((/** @type {string} */ k) => (k === 'card-waiting' ? t('ev.cardWaitingH', 'Карта ждёт ответа дольше {n} ч', { n: Number.isInteger(e.waitHours) ? e.waitHours : 2 }) : eventText(k))) : [];
    const after = Array.isArray(e.after) ? e.after.map((/** @type {any} */ id) => { const x = data.items.find((/** @type {any} */ y) => y.id === id); return t('ev.after', 'после «{name}»', { name: x ? nameOf(x) : String(id) }); }) : [];
    // Folder watching (t1918): "New files in D:\Incoming (*.pdf), as a batch".
    const f = e.folder && typeof e.folder === 'object' && typeof e.folder.path === 'string' ? e.folder : null;
    const folder = f ? [t('ev.folder', 'Новые файлы в {path}', { path: f.path }) + (f.mask ? ` (${f.mask})` : '') + (f.each === true ? t('ev.folderEach', ', по одному') : t('ev.folderBatch', ', пачкой'))] : [];
    const all = [...on, ...folder, ...after];
    return all.length ? all.join('; ') : '—';
  }

  /** A run condition's label (t1907). @param {string} k */
  function condText(k) {
    return k === 'load' ? t('cond.load', 'Компьютер перегружен (есть файл СТОП-НАГРУЗКА.txt)')
      : k === 'gate' ? t('cond.gate', 'Идёт гейт (для TERMINALUS)')
      : k === 'cards' ? t('cond.cards', 'Работают агенты карт')
      : t('cond.busy', 'Идёт другой прогон этой автоматизации');
  }

  // ---- Screen 05: an automation and its runs ----
  /** @param {any[]} runs */
  function autoScreen(runs) {
    const a = itemOf(view.dir);
    if (!a) return `<div class="empty">${t('gone', 'Автоматизации больше нет.')}</div>`;
    const c = a.cfg || {};
    // For a description with an error, what is written in the file, otherwise "—"; we do not fill in default values.
    const raw = a.cfg ? null : a.raw || {};
    const agent = raw ? (typeof raw.agent === 'string' ? raw.agent : 'claude') : agentOf(c);
    const model = raw ? (typeof raw.model === 'string' ? raw.model : '—') : modelText(c.model || '', agent);
    const codexA = agent === 'codex';
    const catchUp = raw ? (typeof raw.catchUp === 'boolean' ? raw.catchUp : null) : c.catchUp !== false;
    const r0 = raw && raw.repeat && typeof raw.repeat === 'object' ? raw.repeat : {};
    // day from a foreign file can be anything ({"toString": null} used to break DAYS()[day]), so only an integer 0–6 is used as the key.
    const repOk = typeof r0.time === 'string' && (['daily', 'weekdays'].includes(r0.kind) || (r0.kind === 'weekly' && Number.isInteger(r0.day) && r0.day >= 0 && r0.day <= 6)
      || (r0.kind === 'once' && typeof r0.date === 'string') || (r0.kind === 'hours' && Number.isInteger(r0.hours) && r0.hours >= 1 && r0.hours <= 24));
    const rep = raw ? (repOk ? r0 : null) : c.repeat;
    let h =`<div class="back" id="toBack">${ic('back', 13)}${view.back === 'list' ? t('allTitle', 'Все автоматизации') : ''}</div>
      <div class="head"><h1>${esc(nameOf(a))}</h1><span class="tag">${esc(projectName(a.project))}</span>${isBatch(a) ? `<span class="tag">${esc(t('bt.tag', 'пачка'))}</span>` : ''}<span class="sp"></span>
      ${a.foreign ? `<button class="bbtn btn" data-on="${esc(a.dir)}">${isBatch(a) ? t('rev.viewAll', 'Посмотреть и включить') : t('enable', 'Включить')}</button>` : `<span class="muted">${a.on ? t('on', 'включена') : t('off', 'выключена')}</span><button class="sw${a.on ? ' on' : ''}" data-toggle="${esc(a.dir)}"></button>`}
      <button class="bbtn btn plain" id="toEdit">${ic('gear')}${t('settings', 'Настройки')}</button>
      ${a.running && !a.foreign ? `<button class="bbtn btn" id="stopRun">${ic('stop', 12)}${t('stop', 'Стоп')}</button>` : `<button class="bbtn btn" id="runNow"${a.foreign || a.error ? ' disabled' : ''}>${ic('play', 13)}${t('runNow', 'Запустить сейчас')}</button>`}</div>`;
    if (a.error) h += toneCard('bbad', esc(a.error));
    // An edit by an agent (t1915, item 16): it stays off until "Enable" on the "was, now" screen.
    // Bypassing the window (t1973): the description files were edited directly, and the same card is shown with its own words.
    if (a.agent && !a.foreign) h += `<div class="card bwarn" id="agentCard"><div class="bnote">${toned('bwarn')}${a.agent === 'new'
      ? t('rev.cardNew', 'Эту автоматизацию создал агент. Она выключена и не запустится, пока вы её не посмотрите и не включите.')
      : a.agent === 'outside' ? t('rev.cardOutside', 'Файлы этой автоматизации изменили мимо окна — прямой записью в automation.json или задание.md. Она не запустится, пока вы не посмотрите «было — стало» и не включите её.')
      : a.agent === 'foreign' ? t('rev.cardForeign', 'Эта пачка пришла с папкой проекта. Она не запустится, пока вы не посмотрите, что она отправит и сколько стоит, и не включите её.')
      : t('rev.cardEdit', 'Эту автоматизацию изменил агент. Она выключена и не запустится, пока вы не посмотрите «было — стало» и не включите её.')}</div>
      <div><button class="bbtn btn" id="reviewView">${a.agent === 'outside' ? t('rev.view', 'Посмотреть «было — стало»') : t('rev.viewAll', 'Посмотреть и включить')}</button></div></div>`;
    h += `<div class="card"><div>${t('fRepeat', 'Повтор')}<b>${esc(!rep && c.events ? t('k.event', 'Нет — только по событию') : repeatText(rep))}</b></div><div>${t('nextRun', 'Следующий прогон')}<b>${a.on && a.next ? when(new Date(a.next)) : '—'}</b></div>
      ${isBatch(a) ? `<div style="flex-basis:100%" id="batchWhat">${esc(t('bt.whatTitle', 'Что отправляет'))}<b>${a.cfg ? esc(batchWhat(a)) : '—'}</b></div>` : `<div>${t('fAgent', 'Агент')}<b>${c.script && !c.script.agent ? t('noAgent', 'не запускается — только скрипт') : esc(agent)}</b></div><div>${t('fModel', 'Модель')}<b>${esc(model)}</b></div><div>${t('budget', 'Лимит на прогон')}<b>${codexA ? t('budgetNone', 'нет у codex') : money(raw ? raw.budget : c.budget)}</b></div><div>${t('fMemoryShort', 'Прошлых итогов')}<b>${c.memory === undefined ? 1 : c.memory}</b></div>`}
      <div>${t('fPay', 'Оплата')}<b>${!codexA && (raw ? raw.pay : c.pay) === 'key' ? t('pay.key', 'API-ключ («Кредиты»)') : t('pay.sub', 'Подписка')}</b></div>
      <div>${t('ifOff', 'Если был выключен')}<b>${catchUp === null ? '—' : catchUp ? t('catchYes', 'один раз после включения') : t('catchNo', 'пропустить')}</b></div>
      <div>${t('condTitle', 'Когда не запускать')}<b>${esc(['load', 'gate', 'cards', 'busy'].filter((k) => c.conditions && c.conditions[k]).map(condText).join('; ') || '—')}</b></div>
      ${isBatch(a) ? '</div>' : `<div>${t('evShort', 'По событию')}<b id="evCard">${esc(eventsText(c.events))}${c.events ? esc(t('evPerCard', ', не чаще {n} в час', { n: Number.isInteger(c.events.perHour) ? c.events.perHour : 6 })) : ''}</b></div></div>`}`;
    // A script (t1911): what runs and whether it is allowed; "Look and allow" shows the script's text and the "Yes, enable" button.
    const s = a.script;
    if (s) h += `<div class="card" id="scriptCard"><div>${t('fScriptShort', 'Скрипт')}<b>${esc(s.kind === 'command' ? s.command : s.path)}</b></div>
      <div>${t('fMode', 'Что запускать')}<b>${s.agent ? t('mode.both', 'Скрипт, а если он вернул 1 — агента') : t('mode.script', 'Скрипт')}</b></div>
      <div>${t('scState', 'Состояние')}<b${s.code === 'ok' ? '' : ' class="bbad"'} id="scriptState">${toned(s.code === 'ok' ? '' : 'bbad')}${esc(scriptStateText(s))}</b></div>
      ${Array.isArray(c.sites) ? `<div id="scriptSitesRow">${t('fSites', 'Адреса сайтов')}<b${c.sites.length ? '' : ' class="bbad"'}>${toned(c.sites.length ? '' : 'bbad')}${c.sites.length ? esc(c.sites.join(', ')) : esc(t('sitesNone', 'не вписаны — нажмите «Настройки» и впишите их в поле «Адреса сайтов»'))}</b></div>` : ''}
      ${s.net && s.net.length ? `<div id="scriptNetRow">${t('scNet', 'Ходит в сеть')}<b class="bbad">${toned('bbad')}${esc(s.net.join(', '))}</b></div>` : ''}
      ${a.foreign ? '' : `<div><button class="bbtn btn${s.code === 'ok' ? ' plain' : ''}" id="scriptView">${s.code === 'ok' ? t('scriptLook', 'Посмотреть скрипт') : t('scriptView', 'Посмотреть и разрешить')}</button></div>`}</div>`;
    // Permissions (t1912, item 18): skills by name and commands outside the computer, each with its own "yes".
    const pm = a.perms;
    if (pm) {
      const skillRows = (pm.skills || []).map((/** @type {any} */ k) => `<div class="permrow"><span>${t('skill', 'Скилл')} <b>${esc(k.name)}</b></span>
        <span class="pst${k.code === 'ok' ? '' : ' bbad'}">${toned(k.code === 'ok' ? '' : 'bbad')}${esc(skillStateText(k))}</span>
        ${a.foreign || k.code === 'bad' ? '' : `<button class="bbtn btn small${k.code === 'ok' ? ' plain' : ''}" data-perm="skill" data-name="${esc(k.name)}">${k.code === 'ok' ? t('skillLook', 'Посмотреть') : t('scriptView', 'Посмотреть и разрешить')}</button>`}</div>`).join('');
      const extRows = (pm.external || []).map((/** @type {any} */ x) => `<div class="permrow"><span class="extLine">${esc(x.cmd)}</span>
        <span class="pst${x.code === 'ok' ? '' : ' bbad'}">${toned(x.code === 'ok' ? '' : 'bbad')}${x.code === 'ok' ? t('extOk', 'разрешена') : t('extNone', 'ждёт отдельного «да» — без него агент не запустится')}</span>
        ${a.foreign || x.code === 'ok' ? '' : `<button class="bbtn btn small" data-perm="ext" data-name="${esc(x.cmd)}">${t('extView', 'Разрешить…')}</button>`}</div>`).join('');
      h += `<div class="card perms" id="permsCard"><div style="grid-column:1/-1">${t('perms', 'Права с вашим «да»')}${pm.error ? `<b class="bbad">${toned('bbad')}${esc(pm.error)}</b>` : ''}</div>${skillRows}${extRows}</div>`;
    }
    h += pendingCard(a);
    h += `<div class="count k-head"><span style="width:150px">${t('colWhen', 'Когда')}</span><span style="flex:1">${t('colResult', 'Итог')}</span><span style="width:150px">${t('colAgentModel', 'Агент · модель')}</span><span style="width:90px">${t('colLasted', 'Длилось')}</span><span style="width:80px;text-align:right">${t('colCost', 'Цена')}</span></div><div class="list">`;
    if (a.running) h += `<div class="runrow" data-run="${esc(a.running.stamp)}"><span style="width:150px">${when(new Date(a.running.start))}</span><span style="flex:1">${running()}</span></div>`;
    const done = runs.filter((r) => !a.running || r.stamp !== a.running.stamp);
    h += done.map((r) => `<div class="runrow" data-run="${esc(r.stamp)}"><span style="width:150px">${when(stampDate(r.stamp))}</span><span style="flex:1">${status(r)}${batchHasFile(r) && !a.foreign ? ` <button class="bbtn btn small plain" style="width:auto" data-batchopen="${esc(r.stamp)}">${esc(t('bt.open', 'Открыть итог'))}</button>` : ''}</span>
      <span class="muted" style="width:150px">${esc(runModel(r))}</span><span class="muted" style="width:90px">${lasted(Date.parse(r.end) - Date.parse(r.start))}</span><span class="muted" style="width:80px;text-align:right">${runCost(r, budgetOf(a))}</span></div>`).join('');
    if (!done.length && !a.running) h += `<div class="empty">${t('noRuns', 'Прогонов ещё не было.')}</div>`;
    else h += `<div class="faint" style="padding:10px;font-size:0.8125rem">${esc(t('shown', 'Показаны {n} из {n}. Хранятся последние 50.', { n: done.length }))}</div>`;
    return h + '</div>';
  }

  // ---- Screen 5, card 3 (t2165): the card and the run, only in the Kermach and Termius Dark appearances ----
  // No theme draws the old autoScreen and runScreen any more. The screen stands to the right of the filter column (N31, N32).
  // The ids and classes the probes rely on are the same: .card, #agentCard, #scriptCard, #permsCard, #evCard, #scriptState, .runrow, #answer.
  /**
   * The result sign as a shape (N23) follows the meaning of the result, while the colour is the old state class: done is a tick (both "done, with refusals" and "quiet"), stopped by
   * a limit or by the person is the square, an error or a refusal is the octagon, and a batch waiting for its result is the ring, as a running one. @param {any} r
   */
  function glyphOf(r) {
    const b = r && r.batch && typeof r.batch === 'object' ? r.batch : null;
    if (b && b.state === 'sent') return 'working';
    if (b && (['expired', 'lost', 'unknown'].includes(b.state) || (b.state === 'done' && !Number(b.ok) && Number(b.failed)))) return 'stopped';
    if (b && ['canceled', 'removed'].includes(b.state)) return 'stop';
    if (b && b.state === 'done') return 'ready';
    return !r ? 'stopped' : r.status === 'done' ? 'ready' : ['budget', 'skipped', 'cancelled', 'stopped'].includes(r.status) ? 'stop' : 'stopped';
  }
  /** The result in words with a sign instead of an icon. @param {string} html the answer of status() or running() @param {string} g the sign */
  const glyphed = (html, g) => html.replace(/^(<span class="st \w+">)(?:<svg[\s\S]*?<\/svg>|<span class="dot"><\/span>)/, (m, open) => `${open}<span class="gl" aria-hidden="true"><i class="k-sign" data-k="${g}"></i></span>`);
  /** A summary line "name — value" (memo 17, item 4). @param {string} k @param {string} v already escaped @param {string} [attrs] on the value @param {string} [tone] bwarn or bbad */
  const sumRow = (k, v, attrs = '', tone = '') => `<div><span class="rk">${k}</span><b class="rv${tone ? ` ${tone}` : ''}"${attrs}>${toned(tone)}${v}</b></div>`;
  /** A risk frame with "!" (N19, N21; README: a risk is shown by a dark frame and a sign, not by colour alone). @param {string} id @param {string} title @param {string} body @param {string} btns @param {string} [cls] */
  const riskBox = (id, title, body, btns, cls = ' risk') => `<div class="card abox2${cls}" id="${id}">${cls.includes('risk') ? `<span class="rmark" aria-hidden="true"><i class="k-sign" data-k="${cls.includes('bad') ? 'stopped' : 'needs'}"></i></span>` : ''}<div class="rb"><div class="rt">${title}</div>${body}</div>${btns ? `<div class="rbtn">${btns}</div>` : ''}</div>`;

  /** The automation card (mockup a14). @param {any[]} runs */
  function autoScreenNew(runs) {
    const a = itemOf(view.dir);
    if (!a) return `<div class="alay">${navNew()}<div class="amain"><div class="empty">${t('gone', 'Автоматизации больше нет.')}</div></div></div>`;
    const c = a.cfg || {};
    const raw = a.cfg ? null : a.raw || {};
    const agent = raw ? (typeof raw.agent === 'string' ? raw.agent : 'claude') : agentOf(c);
    const model = raw ? (typeof raw.model === 'string' ? raw.model : '—') : modelText(c.model || '', agent);
    const codexA = agent === 'codex';
    const catchUp = raw ? (typeof raw.catchUp === 'boolean' ? raw.catchUp : null) : c.catchUp !== false;
    const r0 = raw && raw.repeat && typeof raw.repeat === 'object' ? raw.repeat : {};
    const repOk = typeof r0.time === 'string' && (['daily', 'weekdays'].includes(r0.kind) || (r0.kind === 'weekly' && Number.isInteger(r0.day) && r0.day >= 0 && r0.day <= 6)
      || (r0.kind === 'once' && typeof r0.date === 'string') || (r0.kind === 'hours' && Number.isInteger(r0.hours) && r0.hours >= 1 && r0.hours <= 24));
    const rep = raw ? (repOk ? r0 : null) : c.repeat;
    // The heading (memo 17, item 4): the switch, "Edit", and "▶ Run now" as the main button. While a run is going, "Stop" is an ordinary button (N18).
    let h = `<div class="back" id="toBack">${ic('back', 13)}${view.back === 'list' ? t('allTitle', 'Все автоматизации') : ''}</div>
      <div class="head"><h1 title="${esc(nameOf(a))}">${esc(nameOf(a))}</h1><span class="tag">${esc(projectName(a.project))}</span>${isBatch(a) ? `<span class="tag">${esc(t('bt.tag', 'пачка'))}</span>` : ''}<span class="sp"></span>
      ${a.foreign ? `<button class="bbtn btn" data-on="${esc(a.dir)}">${isBatch(a) ? t('rev.viewAll', 'Посмотреть и включить') : t('enable', 'Включить')}</button>` : `<span class="muted onw">${a.on ? t('on', 'включена') : t('off', 'выключена')}</span><button class="sw${a.on ? ' on' : ''}" data-toggle="${esc(a.dir)}" title="${a.on ? t('turnOff', 'Выключить') : t('turnOn', 'Включить')}"></button>`}
      <button class="bbtn btn plain" id="toEdit">${t('edit', 'Изменить')}</button>
      ${a.running && !a.foreign ? `<button class="bbtn btn plain" id="stopRun">${ic('stop', 12)}${t('stop', 'Стоп')}</button>` : `<button class="bbtn btn pri" id="runNow"${a.foreign || a.error ? ' disabled' : ''}>${ic('play', 13)}${t('runNow', 'Запустить сейчас')}</button>`}</div>`;
    // A description error is a red frame, as it used to be a red banner (N4).
    if (a.error) h += riskBox('errCard', t('errTitle', 'Описание не читается — автоматизация не запустится'), `<div class="rd">${esc(a.error)}</div>`, '', ' risk bad');
    // Created or changed by an agent, changed bypassing the window, or a batch that came with the folder: a risk frame with "!" above the summary (N19).
    if (a.agent && !a.foreign) h += riskBox('agentCard', a.agent === 'new' ? t('rev.rowNew', 'создал агент — посмотрите и включите') : a.agent === 'outside' ? t('rev.rowOutside', 'изменено мимо окна — посмотрите «было — стало» и включите') : a.agent === 'foreign' ? t('foreign', 'пришла с папкой проекта — включите на этом компьютере') : t('rev.rowEdit', 'изменил агент — посмотрите «было — стало» и включите'),
      `<div class="rd">${a.agent === 'new'
        ? t('rev.cardNew', 'Эту автоматизацию создал агент. Она выключена и не запустится, пока вы её не посмотрите и не включите.')
        : a.agent === 'outside' ? t('rev.cardOutside', 'Файлы этой автоматизации изменили мимо окна — прямой записью в automation.json или задание.md. Она не запустится, пока вы не посмотрите «было — стало» и не включите её.')
        : a.agent === 'foreign' ? t('rev.cardForeign', 'Эта пачка пришла с папкой проекта. Она не запустится, пока вы не посмотрите, что она отправит и сколько стоит, и не включите её.')
        : t('rev.cardEdit', 'Эту автоматизацию изменил агент. Она выключена и не запустится, пока вы не посмотрите «было — стало» и не включите её.')}</div>`,
      `<button class="bbtn btn" id="reviewView">${a.agent === 'outside' ? t('rev.view', 'Посмотреть «было — стало»') : t('rev.viewAll', 'Посмотреть и включить')}</button>`);
    // A script gets a frame above the summary (N21); if it is not allowed, a risk frame with "!".
    const s = a.script;
    if (s) {
      const rows = sumRow(t('fScriptShort', 'Скрипт'), esc(s.kind === 'command' ? s.command : s.path))
        + sumRow(t('fMode', 'Что запускать'), s.agent ? t('mode.both', 'Скрипт, а если он вернул 1 — агента') : t('mode.script', 'Скрипт'))
        + sumRow(t('scState', 'Состояние'), esc(scriptStateText(s)), ' id="scriptState"', s.code === 'ok' ? '' : 'bbad')
        + (Array.isArray(c.sites) ? `<div id="scriptSitesRow"><span class="rk">${t('fSites', 'Адреса сайтов')}</span><b class="rv${c.sites.length ? '' : ' bbad'}">${toned(c.sites.length ? '' : 'bbad')}${c.sites.length ? esc(c.sites.join(', ')) : esc(t('sitesNoneEdit', 'не вписаны — нажмите «Изменить» и впишите их в поле «Адреса сайтов»'))}</b></div>` : '')
        + (s.net && s.net.length ? `<div id="scriptNetRow"><span class="rk">${t('scNet', 'Ходит в сеть')}</span><b class="rv bbad">${toned('bbad')}${esc(s.net.join(', '))}</b></div>` : '');
      h += riskBox('scriptCard', s.code === 'ok' ? t('fScriptShort', 'Скрипт') : `${t('fScriptShort', 'Скрипт')}: ${esc(scriptStateText(s))}`, `<div class="sum2">${rows}</div>`,
        a.foreign ? '' : `<button class="bbtn btn${s.code === 'ok' ? ' plain' : ''}" id="scriptView">${s.code === 'ok' ? t('scriptLook', 'Посмотреть скрипт') : t('scriptView', 'Посмотреть и разрешить')}</button>`, s.code === 'ok' ? ' plainbox' : ' risk');
    }
    // Permissions with a "yes" (answer 4A): a command gets "Yes, allow" right in the frame, with the whole command visible; a skill gets "Look and allow" on its own screen.
    const pm = a.perms;
    if (pm) {
      const wait = !pm.ok || (pm.skills || []).some((/** @type {any} */ k) => k.code !== 'ok') || (pm.external || []).some((/** @type {any} */ x) => x.code !== 'ok');
      const skillRows = (pm.skills || []).map((/** @type {any} */ k) => `<div class="permrow"><span>${t('skill', 'Скилл')} <b>${esc(k.name)}</b></span>
        <span class="pst${k.code === 'ok' ? '' : ' bbad'}">${toned(k.code === 'ok' ? '' : 'bbad')}${esc(skillStateText(k))}</span>
        ${a.foreign || k.code === 'bad' ? '' : `<button class="bbtn btn small${k.code === 'ok' ? ' plain' : ''}" data-perm="skill" data-name="${esc(k.name)}">${k.code === 'ok' ? t('skillLook', 'Посмотреть') : t('scriptView', 'Посмотреть и разрешить')}</button>`}</div>`).join('');
      const extRows = (pm.external || []).map((/** @type {any} */ x) => `<div class="permrow pext"><span class="extLine">${esc(x.cmd)}</span>
        <span class="pst${x.code === 'ok' ? '' : ' bbad'}">${toned(x.code === 'ok' ? '' : 'bbad')}${x.code === 'ok' ? t('extOk', 'разрешена') : t('extWarnShort', 'действует за пределами этого компьютера: отправляет данные, заходит на серверы или публикует код. Агент сможет запускать её без вопроса каждый прогон')}</span>
        ${a.foreign || x.code === 'ok' ? '' : `<span class="pb"><button class="bbtn btn small plain" data-perm="ext" data-name="${esc(x.cmd)}">${t('skillLook', 'Посмотреть')}</button><button class="bbtn btn small danger" data-permyes="ext" data-name="${esc(x.cmd)}">${t('permYes', 'Да, разрешить')}</button></span>`}</div>`).join('');
      h += riskBox('permsCard', wait ? t('permsWaitTitle', 'Ждёт вашего «да» — без него агент не запустится') : t('perms', 'Права с вашим «да»'),
        `${pm.error ? `<div class="rd bbad">${toned('bbad')}${esc(pm.error)}</div>` : ''}${skillRows}${extRows}`, '', wait ? ' risk perms' : ' plainbox perms');
    }
    // The summary is two columns of "name — value" lines (memo 17, item 4); "Past results" is a summary line (N20).
    h += `<div class="card sum" id="sumCard">${sumRow(t('fRepeat', 'Повтор'), esc(!rep && c.events ? t('k.event', 'Нет — только по событию') : repeatText(rep)))}${sumRow(t('nextRun', 'Следующий прогон'), a.on && a.next ? when(new Date(a.next)) : '—')}
      ${isBatch(a) ? `<div id="batchWhat" class="wide"><span class="rk">${esc(t('bt.whatTitle', 'Что отправляет'))}</span><b class="rv">${a.cfg ? esc(batchWhat(a)) : '—'}</b></div>` : `${sumRow(t('fAgent', 'Агент'), c.script && !c.script.agent ? t('noAgent', 'не запускается — только скрипт') : esc(agent))}${sumRow(t('fModel', 'Модель'), esc(model))}${sumRow(t('budget', 'Лимит на прогон'), codexA ? t('budgetNone', 'нет у codex') : money(raw ? raw.budget : c.budget))}${sumRow(t('fMemoryShort', 'Прошлых итогов'), String(c.memory === undefined ? 1 : c.memory))}`}
      ${sumRow(t('fPay', 'Оплата'), !codexA && (raw ? raw.pay : c.pay) === 'key' ? t('pay.key', 'API-ключ («Кредиты»)') : t('pay.sub', 'Подписка'))}
      ${sumRow(t('ifOff', 'Если был выключен'), catchUp === null ? '—' : catchUp ? t('catchYes', 'один раз после включения') : t('catchNo', 'пропустить'))}
      ${sumRow(t('condTitle', 'Когда не запускать'), esc(['load', 'gate', 'cards', 'busy'].filter((k) => c.conditions && c.conditions[k]).map(condText).join('; ') || '—'))}
      ${isBatch(a) ? '' : sumRow(t('evShort', 'По событию'), `${esc(eventsText(c.events))}${c.events ? esc(t('evPerCard', ', не чаще {n} в час', { n: Number.isInteger(c.events.perHour) ? c.events.perHour : 6 })) : ''}`, ' id="evCard"')}</div>`;
    // Edits in a copy that wait for a decision (N22) form a block above "Runs".
    h += pendingCard(a);
    // "Runs" (N23): a running one is the first line, "Running now"; results get a sign and a colour. If empty, a phrase without a second main button (flaw 1).
    h += `<div class="rhead k-head" id="runsTitle">${t('runsTitle', 'Прогоны')}</div>
      <div class="count k-head"><span class="c1">${t('colWhen', 'Когда')}</span><span class="c2">${t('colResult', 'Итог')}</span><span class="c3">${t('colAgentModel', 'Агент · модель')}</span><span class="c4">${t('colLasted', 'Длилось')}</span><span class="c5">${t('colCost', 'Цена')}</span></div><div class="list">`;
    if (a.running) h += `<div class="runrow" data-run="${esc(a.running.stamp)}"><span class="c1">${when(new Date(a.running.start))}</span><span class="c2">${glyphed(running(), 'working')}</span></div>`;
    const done = runs.filter((r) => !a.running || r.stamp !== a.running.stamp);
    h += done.map((r) => `<div class="runrow" data-run="${esc(r.stamp)}"><span class="c1">${when(stampDate(r.stamp))}</span><span class="c2">${glyphed(status(r), glyphOf(r))}${batchHasFile(r) && !a.foreign ? ` <button class="bbtn btn small plain" style="width:auto" data-batchopen="${esc(r.stamp)}">${esc(t('bt.open', 'Открыть итог'))}</button>` : ''}</span>
      <span class="muted c3">${esc(runModel(r))}</span><span class="muted c4">${lasted(Date.parse(r.end) - Date.parse(r.start))}</span><span class="muted c5">${runCost(r, budgetOf(a))}</span></div>`).join('');
    if (!done.length && !a.running) h += `<div class="empty">${t('noRuns', 'Прогонов ещё не было.')}</div>`;
    else h += `<div class="faint shown">${esc(t('shown', 'Показаны {n} из {n}. Хранятся последние 50.', { n: done.length }))}</div>`;
    return `<div class="alay">${navNew()}<div class="amain acard">${h}</div></div></div>`;
  }

  /** The run screen (N32): "← Name", "Run ..." and the result sign; the buttons are in the heading line with no main one; a summary in lines, the answer in a panel, the files as a list. */
  function runScreenNew() {
    const a = itemOf(view.dir);
    const x = runCache;
    if (!a || !x || x.error) return `<div class="alay">${navNew()}<div class="amain"><div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div></div></div>`;
    const r = x.result;
    const md = String(x.md || '').trim();
    const files = x.files || [];
    const more = Number(x.more) || 0;
    const size = (/** @type {number} */ b) => (b < 0 ? t('noFile', 'файла уже нет') : b < 1024 ? t('sizeB', '{n} Б', { n: b }) : t('sizeKB', '{n} КБ', { n: (b / 1024).toFixed(1).replace('.', I18n.lang() === 'en' ? '.' : ',') }));
    const short = (/** @type {string} */ f) => (f.toLowerCase().startsWith(x.work.toLowerCase()) ? f.slice(x.work.length + 1) : f);
    const live = !!(a.running && a.running.stamp === r.stamp);
    const start = new Date(live ? a.running.start : r.start);
    const h = `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>
      <div class="head"><h1>${esc(t('runTitle', 'Прогон {when}', { when: when(stampDate(r.stamp)) }))}</h1>${glyphed(live ? running() : status(r), live ? 'working' : glyphOf(r))}<span class="sp"></span>
      ${live ? `<button class="bbtn btn plain" id="stopRun">${ic('stop', 12)}${t('stop', 'Стоп')}</button>` : ''}
      ${!live && r.session && !a.foreign ? `<button class="bbtn btn plain" id="resumeRun" title="${esc(a.project ? t('resumeHint', 'Открыть разговор во вкладке проекта; агент будет спрашивать разрешение на действия')
        : t('resumeHintCommon', 'Открыть разговор во вкладке окна проекта, из которого открыты «Автоматизации», в папке этой автоматизации; агент будет спрашивать разрешение на действия'))}">${ic('play', 13)}${t('resume', 'Продолжить')}</button>` : ''}
      ${!live && batchHasFile(r) && !a.foreign ? `<button class="bbtn btn plain" data-batchopen="${esc(r.stamp)}">${ic('file')}${esc(t('bt.open', 'Открыть итог'))}</button>` : ''}
      <button class="bbtn btn plain" id="openRun">${ic('folder')}${t('openFolder', 'Открыть папку')}</button></div>
      ${r.batch ? batchRunCard(r) : ''}
      <div class="card sum">${r.batch ? '' : sumRow(t('fAgent', 'Агент'), esc(r.agent || (r.script ? `${t('script', 'скрипт')} · ${r.script.runner || '—'}` : 'claude')))}${r.script ? sumRow(t('scExit', 'Код выхода скрипта'), esc(r.script.exit === null || r.script.exit === undefined ? '—' : String(r.script.exit))) : ''}${sumRow(t('fModel', 'Модель'), esc(r.model || (r.agent ? t('model.codexDefault', 'по умолчанию') : '—')))}
      ${sumRow(t('start', 'Начало'), isNaN(start.getTime()) ? '—' : `${pad(start.getDate())}.${pad(start.getMonth() + 1)} ${pad(start.getHours())}:${pad(start.getMinutes())}:${pad(start.getSeconds())}`)}
      ${sumRow(t('colLasted', 'Длилось'), lasted(Date.parse(r.end) - Date.parse(r.start)))}
      ${sumRow(t('colCost', 'Цена'), `${runCost(r, budgetOf(a), true)}${!r.batch && typeof budgetOf(a) === 'number' && !r.costUnknown && typeof r.costEstimate !== 'number' && r.agent !== 'codex' ? ` ${t('of', 'из')} ${money(budgetOf(a))}` : ''}`)}${r.batch ? '' : sumRow(t('files', 'Файлов'), String(files.length + more))}</div>
      ${copyCard(r, x.copyState, a)}
      ${r.denials > 0 ? riskBox('denials', esc(t('denied', 'Агенту отказали в правах {n} раз — часть задания могла остаться невыполненной. Посмотрите ответ агента и добавьте нужное в «Команды без вопроса» или права', { n: r.denials })), '', '') : ''}
      <div class="lab">${r.batch ? t('bt.answer', 'Что записано в итоге прогона') : r.script && !r.agent ? t('answerScript', 'Вывод скрипта') : t('answer', 'Ответ агента')}</div>
      <div class="panel" id="answer">${md || r.error ? esc(md || r.error) : `<span class="faint">${esc(live ? t('liveWait', 'Агент ещё ничего не написал') : noAnswer(r, a))}</span>`}</div>
      ${r.batch ? '' : `<div class="lab">${t('made', 'Созданные и изменённые файлы')}</div>
      <div class="files">${files.length ? files.map((/** @type {any} */ f) => `<div class="file">${ic('file', 14)}${esc(short(f.path))}<span class="muted">· ${size(f.size)}</span></div>`).join('') : `<span class="faint">${t('noFiles', 'нет')}</span>`}${more ? `<div class="faint" id="moreFiles">${esc(t('moreFiles', 'и ещё {n} — весь список в итог.json прогона', { n: more }))}</div>` : ''}</div>`}`;
    return `<div class="alay">${navNew()}<div class="amain arun">${h}</div></div>`;
  }

  /**
   * An "are you sure?" dialog (N30, the 460 "dialog" sample): the question, "Cancel", and the action on the right; a dangerous action gets a danger button. Esc and a click outside mean "Cancel".
   * In the old appearances it is the system confirm, as before. @param {string} text @param {string} yes @param {boolean} danger @returns {Promise<boolean>}
   */
  function ask(text, yes, danger) {
    if (!newUi()) return Promise.resolve(confirm(text));
    return new Promise((res) => {
      const old = document.getElementById('askBox');
      if (old) old.remove();
      const box = document.createElement('div');
      box.id = 'askBox';
      box.className = 'amodal';
      box.innerHTML = `<div class="abox" role="alertdialog" aria-modal="true" aria-label="${esc(text)}"><div class="bt">${esc(text)}</div>
        <div class="bb"><span class="sp"></span><button class="bbtn btn plain" id="askNo">${esc(t('cancel', 'Отмена'))}</button><button class="bbtn btn fill${danger ? ' red' : ' pri'}" id="askYes">${esc(yes)}</button></div></div>`;
      /** @param {KeyboardEvent} e */
      const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } };
      /** @param {boolean} v */
      const end = (v) => { document.removeEventListener('keydown', key, true); box.remove(); res(v); };
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        const b = /** @type {HTMLElement} */ (e.target).closest('button');
        if (b && b.id === 'askYes') end(true);
        else if ((b && b.id === 'askNo') || e.target === box) end(false);
      });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(box);
      $('askNo').focus();
    });
  }

  // ---- "Do you trust this folder?" (docs/divergence-register.md D-106): the same question as in the project window ----
  /**
   * Turning on and "Run now" in a folder that is not trusted: main refuses with a question, the person answers, and after "Trust"
   * the same call is made again. After "Not now" the refusal is the answer. @param {() => Promise<any>} run @returns {Promise<any>}
   */
  async function withTrust(run) {
    let r = await run();
    while (r && r.code === 'UNTRUSTED' && r.trust && r.trust.ask && await askTrust(r.trust, !!r.script)) r = await run();
    return r;
  }
  /**
   * The question. "Not now" has the focus; Esc and a press outside mean it. "Trust" is off for the first second of each question and
   * takes only a press that has begun on it after that, and so does the place outside (trust-press.js). When the folder is not what was shown, main writes nothing
   * and gives the new question, which is shown here. Main gives the folder as it is to be seen (main/shown-path.ts).
   * @param {any} first @param {boolean} script it is the folder of the script, asked about after the project @returns {Promise<boolean>} trusted by the person
   */
  function askTrust(first, script) {
    return new Promise((res) => {
      const old = document.getElementById('trustBox');
      if (old) old.remove();
      const box = document.createElement('div');
      box.id = 'trustBox';
      box.className = 'amodal';
      let trust = first, busy = false, unhear = () => {};
      const folder = (/** @type {string} */ dir) => `<div class="tx mono fpath">${esc(dir)}</div>`;
      /** @param {string} why @param {string} error */
      const draw = (why, error) => {
        const title = I18n.t('trust.title', 'Доверяете ли вы этой папке?');
        box.innerHTML = `<div class="abox" role="alertdialog" aria-modal="true" aria-label="${esc(title)}" aria-describedby="trustText"><div class="bt">${esc(title)}</div>
        <div id="trustText">${why ? `<div class="tx">${esc(why)}</div>` : ''}${folder(trust.project)}
        ${script ? `<div class="tx" id="trustScript">${esc(I18n.t('trust.script', 'В этой папке лежит скрипт автоматизации. Он может запускать и другие файлы из неё.'))}</div>` : ''}
        ${trust.top ? `<div class="tx">${esc(I18n.t('trust.top', 'Git берёт настройки из папки выше:'))}</div>${folder(trust.top)}` : ''}
        <div class="tx">${esc(I18n.t('trust.text', 'Kermach может запускать в ней git, команды проверки и агентов. Настройки в самой папке могут запустить другие программы.'))}</div>
        ${trust.auto ? `<div class="tx" id="trustAuto">${esc(I18n.t('trust.auto', 'В этой папке может работать автоматизация. После «Не сейчас» она здесь тоже не запустится.'))}</div>` : ''}
        <div class="tx">${esc(I18n.t('trust.stranger', 'Если папка пришла от незнакомого человека, сначала посмотрите файлы.'))}</div>
        <div class="tx muted">${esc(I18n.t('trust.own', 'Это вопрос самого Kermach. Агент может задать свой.'))}</div>
        ${error ? `<div class="tx bad" role="alert">${esc(error)}</div>` : ''}</div>
        <div class="bb"><span class="sp"></span><button class="bbtn btn plain" id="trustNo">${esc(I18n.t('trust.no', 'Не сейчас'))}</button><button class="bbtn btn fill" id="trustYes">${esc(I18n.t('trust.yes', 'Доверять'))}</button></div></div>`;
        unhear();
        const offs = [trustPress(/** @type {HTMLButtonElement} */ ($('trustYes')), () => say(true)), besidePress(box, () => say(false))];
        unhear = () => offs.forEach((off) => off());
        $('trustNo').focus();
      };
      /** @param {boolean} yes */
      const end = (yes) => { unhear(); document.removeEventListener('keydown', key, true); box.remove(); res(yes); };
      /** @param {boolean} yes */
      const say = async (yes) => {
        if (busy) return;
        busy = true;
        const r = await A.trust(trust.ask, yes).catch((/** @type {any} */ e) => ({ error: String((e && e.message) || e) }));
        busy = false;
        if (r.st === 'yes') return end(yes);
        if (!yes && (r.error || r.st === 'no' || !r.ask)) return end(false);
        if (r.error) return draw('', r.error);
        if (!r.ask) return draw('', r.why === 'offline'
          ? I18n.t('trust.barOffline', 'Сервер этой папки не отвечает: агенты и git в ней не запускаются')
          : I18n.t('trust.barList', 'Kermach не может прочитать или записать список доверенных папок: агенты и git не запускаются. Проверьте, не заполнен ли диск, и перезапустите Kermach'));
        trust = r;
        draw(I18n.t('trust.changed', 'Папка уже не та, что была показана, поэтому ответ не записан. Посмотрите ещё раз.'), '');
      };
      /** @param {KeyboardEvent} e */
      const key = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); say(false); }
        // Tab goes between the two buttons: the window under the question is not reached.
        if (e.key === 'Tab') { e.preventDefault(); $(document.activeElement === $('trustNo') ? 'trustYes' : 'trustNo').focus(); }
      };
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        const b = /** @type {HTMLElement} */ (e.target).closest('button');
        if (b && b.id === 'trustNo') say(false);
      });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(box);
      draw(trust.why === 'damaged' ? I18n.t('trust.damaged', 'Прежний ответ об этой папке не читается, поэтому Kermach спрашивает снова.') : '', '');
    });
  }

  // ---- Script: look and allow (t1911, the automation functions spec, item 4) ----
  /** The script's text and hash at the moment the screen was opened: "Yes, enable" sends this hash, and the main process refuses if the file has changed since. @type {any} */
  let scriptCache = null;
  function scriptScreen() {
    const a = itemOf(view.dir);
    const x = scriptCache;
    if (!a || !x || (x.error && !x.path && !x.text)) return `<div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div>`;
    const can = !x.error && !x.foreign && x.code !== 'ok';
    // Network commands in the text (t2034): the screen is red and the button is red, as for a command outside the computer; the "yes" goes out with the list of commands.
    const net = Array.isArray(x.net) ? x.net : [];
    return `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>
      <div class="head"><h1>${t('scriptTitle', 'Скрипт автоматизации')}</h1><span class="sp"></span></div>
      ${net.length ? `<div class="card bbad" id="scriptNetWarn"><div class="bnote">${toned('bbad')}${esc(t('scNetWarn', 'В скрипте есть команды, которые ходят в сеть: {list}. Такой скрипт может отправить данные с этого компьютера наружу. Разрешайте, только если вы знаете, куда и что он отправляет. Изменится текст — понадобится новое красное «да»', { list: net.join(', ') }))}</div></div>` : ''}
      <div class="card"><div>${x.kind === 'command' ? t('sk.command', 'Команда') : t('sk.file', 'Файл')}<b>${esc(x.kind === 'command' ? x.text : x.path)}</b></div>
      <div>${t('scRunner', 'Чем запускается')}<b>${esc(x.kind === 'command' ? 'cmd.exe' : x.runner)}</b></div>
      <div>${t('scState', 'Состояние')}<b${x.code === 'ok' ? '' : ' class="bbad"'}>${toned(x.code === 'ok' ? '' : 'bbad')}${esc(scriptStateText(x))}</b></div>
      ${x.outside ? `<div id="scriptOutside" class="bnote bwarn">${toned('bwarn')}${t('scOutside', 'Файл вне проекта: он лежит не в папке проекта и не в папке автоматизации')}</div>` : ''}</div>
      ${toneCard('bwarn', t('scriptWarn', 'Скрипт работает с полными правами Windows. Запустится только после того, как вы посмотрите его и нажмёте «Да, включить». Изменится файл — автоматизация встанет до нового «да»'))}
      ${x.kind === 'command' ? '' : `<div class="lab" style="padding:4px 20px 4px">${t('scriptText', 'Текст скрипта')}</div><div class="panel" id="scriptText">${x.text ? esc(x.text) : `<span class="faint">${esc(x.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>`}
      <div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="scriptBack">${t('cancel', 'Отмена')}</button>
      ${can ? `<button class="bbtn btn fill${net.length ? ' red' : ' pri'}" id="scriptYes">${net.length ? t('scriptYesNet', 'Да, разрешить сеть и включить') : t('scriptYes', 'Да, включить')}</button>` : ''}</div>`;
  }

  // ---- An agent's edit: was, now (t1915, the automation functions spec, item 16) ----
  /** The "was, now" and the hash at the moment the screen was opened: "Enable" sends this hash, and if the agent has edited it again, the main process refuses. @type {any} */
  let reviewCache = null;
  /**
   * A line-by-line difference: [sign, line], where the sign ' ' means unchanged, '-' means was and '+' means now. It uses the longest common subsequence;
   * for very long texts (more than 4 million line pairs) it shows all of "was" and then all of "now", because the window must not freeze.
   * @param {string} a @param {string} b @returns {[string, string][]}
   */
  function diffLines(a, b) {
    const x = a ? a.replace(/\r\n/g, '\n').split('\n') : [];
    const y = b ? b.replace(/\r\n/g, '\n').split('\n') : [];
    if (x.length * y.length > 4e6) return [...x.map((l) => /** @type {[string, string]} */ (['-', l])), ...y.map((l) => /** @type {[string, string]} */ (['+', l]))];
    const n = x.length, m = y.length;
    const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    /** @type {[string, string][]} */
    const out = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { out.push([' ', x[i]]); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', x[i++]]);
      else out.push(['+', y[j++]]);
    }
    while (i < n) out.push(['-', x[i++]]);
    while (j < m) out.push(['+', y[j++]]);
    return out;
  }
  /** One file's difference as a panel; if unchanged, a "not changed" line. @param {string} title @param {string} was @param {string} now @param {string} id */
  function diffPanel(title, was, now, id) {
    const d = diffLines(was, now);
    const changed = d.some((r) => r[0] !== ' ');
    const body = !changed ? `<span class="faint">${t('rev.same', 'не менялся')}</span>`
      : d.map((r) => `<div class="dl${r[0] === '+' ? ' add' : r[0] === '-' ? ' del' : ''}"><span class="dm">${r[0] === ' ' ? '' : r[0]}</span>${esc(r[1]) || ' '}</div>`).join('');
    return `<div class="lab" style="padding:4px 20px 4px">${esc(title)}</div><div class="panel diff" id="${id}">${body}</div>`;
  }
  function reviewScreen() {
    const a = itemOf(view.dir);
    const x = reviewCache;
    if (!a || !x || x.error) return `<div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div>`;
    const at = x.last ? when(new Date(x.last)) : '';
    return `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>
      <div class="head"><h1>${x.kind === 'new' ? t('rev.titleNew', 'Создал агент') : x.kind === 'foreign' ? t('rev.titleForeign', 'Пришла с папкой проекта') : x.kind === 'outside' ? t('rev.titleOutside', 'Изменено мимо окна: было — стало') : t('rev.titleEdit', 'Изменил агент: было — стало')}</h1><span class="sp"></span></div>
      <div class="card bwarn"><div class="bnote">${toned('bwarn')}${x.kind === 'new'
        ? t('rev.warnNew1', 'Агент создал эту автоматизацию. Ниже — что она будет делать. После «Разрешить и включить» она пойдёт по расписанию.')
        : x.kind === 'foreign' ? t('rev.warnForeign', 'Эта пачка пришла с папкой проекта, на этом компьютере её никто не подтверждал. Она платит по вашему API-ключу. Ниже — что она отправит и сколько стоит. После «Разрешить и включить» она пойдёт по расписанию.')
        : x.kind === 'outside' ? t('rev.warnOutside', 'Файлы автоматизации изменили не через это окно и не командой kermach auto. Красным — версия, которую вы одобрили ({at}), зелёным — что стало. После «Включить» она пойдёт по расписанию.', { at: x.at ? when(new Date(x.at)) : '—' })
        : t('rev.warnEdit1', 'Агент изменил эту автоматизацию (правок: {n}, последняя — {at}). Ниже — что она будет делать; что именно поменялось, видно в «Показать подробно». После «Разрешить и включить» она пойдёт по расписанию.', { n: x.edits, at })}</div></div>
      ${x.kind === 'outside' ? `${x.batch ? batchPanel(a, x.batch) : ''}${diffPanel(t('rev.cfg', 'Настройки (automation.json)'), x.was.cfg, x.now.cfg, 'revCfg')}
      ${diffPanel(t('rev.task', 'Задание (задание.md)'), x.was.task, x.now.task, 'revTask')}
      <div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="reviewBack">${t('cancel', 'Отмена')}</button>
      ${a.error ? '' : `<button class="bbtn btn${x.batch && !x.batch.limitSet ? '' : ' pri'}" id="reviewYes"${x.batch && !x.batch.limitSet ? ' disabled' : ''}>${t('rev.yes', 'Включить')}</button>`}</div>` : reviewOne(a, x)}`;
  }
  /**
   * One button (t2110, the owner's answer of 21.11 on the dashboard): a four-line retelling, the same text as in kermach auto, and "Allow and enable".
   * The settings, the "was, now" and the template script's text are under "Show details" and collapsed by default; the text of a non-template script (t2111) is expanded. A network script gets a red warning and a red button outside the details.
   * @param {any} a @param {any} x the auto:review answer
   */
  function reviewOne(a, x) {
    const sc = x.script;
    const net = sc && Array.isArray(sc.net) ? sc.net : [];
    const lines = Array.isArray(x.sum) ? x.sum : [];
    const scName = sc ? (sc.kind === 'command' ? sc.text : String(sc.path || '').split(/[\\/]/).pop()) : '';
    // The script was not read (no file, a link, too big), so there is nothing to allow: no button, and the reason is shown in red.
    const can = !a.error && !(sc && sc.error);
    // A non-template script without a "yes" (t2111): the program does not know what it does, so the text is expanded and the button has a warning colour.
    const risky = !!sc && sc.code !== 'ok' && !sc.tpl;
    const open = risky && sc.kind !== 'command';
    const yesCls = net.length && sc.code !== 'ok' ? ' red' : risky ? ' wait' : ' pri';
    const bt = x.batch;
    return `${bt ? `<div style="overflow-y:auto;flex:1;min-height:0" id="batchReview">${batchPanel(a, bt)}` : `<div class="card" id="revSum"><div style="grid-column:1/-1">${lines.map((l) => `<div class="sumLine">${esc(l)}</div>`).join('')}</div></div>`}
      ${sc ? `<div class="card${sc.code === 'ok' ? '' : ' bwarn'}" id="revScript"><div class="bnote">${toned(sc.code === 'ok' ? '' : 'bwarn')}${esc(sc.code === 'ok'
        ? t('rev.scriptOk', 'Скрипт {file} вы уже разрешили раньше.', { file: scName })
        : sc.tpl
          ? t('rev.scriptTpl', 'Вместе с автоматизацией вы разрешаете скрипт {file}. Это готовый скрипт шаблона «{tpl}» из Kermach, его текст не менялся. Он получает доступ к этому компьютеру: запускается с вашими правами Windows и может читать и менять файлы.', { file: scName, tpl: sc.tpl })
          : t('rev.scriptAgent', 'Вместе с автоматизацией вы разрешаете скрипт {file}. Этот скрипт написал агент. Kermach не проверяет, что он делает: строка «Что» взята из описания, а не из скрипта. Скрипт получит доступ к этому компьютеру: запустится с вашими правами Windows и сможет читать и менять файлы. Прочитайте его текст ниже, прежде чем разрешать.', { file: scName }))}</div></div>` : ''}
      ${open ? `<div class="lab" style="padding:4px 20px 4px">${t('scriptText', 'Текст скрипта')}</div><div class="panel" id="revScriptText">${sc.text ? esc(sc.text) : `<span class="faint">${esc(sc.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>` : ''}
      ${sc && sc.error ? `<div class="card bbad"><div class="bnote">${toned('bbad')}${esc(sc.error)}</div></div>` : ''}
      ${net.length && sc.code !== 'ok' ? `<div class="card bbad" id="scriptNetWarn"><div class="bnote">${toned('bbad')}${esc(t('scNetWarn', 'В скрипте есть команды, которые ходят в сеть: {list}. Такой скрипт может отправить данные с этого компьютера наружу. Разрешайте, только если вы знаете, куда и что он отправляет. Изменится текст — понадобится новое красное «да»', { list: net.join(', ') }))}</div></div>` : ''}
      <details id="revMore" style="padding:4px 20px"><summary>${t('rev.more', 'Показать подробно')}</summary>
      ${diffPanel(t('rev.cfg', 'Настройки (automation.json)'), x.was.cfg, x.now.cfg, 'revCfg')}
      ${diffPanel(t('rev.task', 'Задание (задание.md)'), x.was.task, x.now.task, 'revTask')}
      ${sc && sc.kind !== 'command' && !open ? `<div class="lab" style="padding:4px 20px 4px">${t('scriptText', 'Текст скрипта')}</div><div class="panel" id="revScriptText">${sc.text ? esc(sc.text) : `<span class="faint">${esc(sc.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>` : ''}
      </details>${bt ? '</div>' : ''}
      <div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span>
      ${bt ? `<span class="muted" id="revCost" style="margin-right:10px">${esc(bt.priced ? t('bt.costShort', 'одна пачка обычно {typ}, в худшем случае {worst}', { typ: approx(bt.typical), worst: bMoney(bt.worst) }) : '')}</span>` : x.paid && lines[2] ? `<span class="muted" id="revCost" style="margin-right:10px">${esc(lines[2])}</span>` : ''}
      <button class="bbtn btn plain" id="reviewBack">${t('cancel', 'Отмена')}</button>
      ${can ? `<button class="bbtn btn${bt && !bt.limitSet ? '' : yesCls}" id="reviewYes"${bt && !bt.limitSet ? ' disabled' : ''}>${t('rev.yesAll', 'Разрешить и включить')}</button>` : ''}</div>`;
  }

  // ---- A permission: look and allow (t1912, item 18) ----
  /** A skill (path, text, hash) or a command at the moment the screen was opened: "Yes, allow" sends this hash or text. @type {any} */
  let permCache = null;
  /**
   * The command's name on the separate "yes" screen (t1978): the former five answers of externalOf (ssh, scp, curl, git push, npm publish) are used as they are,
   * and instead of the service values other, wrapper and address, the command's first word without quotes and path.
   * @param {string} what @param {string} cmd
   */
  function extWhatOf(what, cmd) {
    if (['ssh', 'scp', 'curl', 'git push', 'npm publish'].includes(what)) return what;
    const first = (String(cmd || '').trim().split(/\s+/)[0] || '').replace(/["']/g, '');
    return first.split(/[\\/]/).pop() || first || String(cmd || '').trim() || what;
  }

  function permScreen() {
    const a = itemOf(view.dir);
    const x = permCache;
    if (!a || !x || (x.error && !x.path && !x.cmd)) return `<div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div>`;
    const can = !x.error && !x.foreign && x.code !== 'ok';
    const foot = (/** @type {string} */ yes) => `<div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="permBack">${t('cancel', 'Отмена')}</button>
      ${can ? `<button class="bbtn btn fill${x.kind === 'ext' ? ' red' : ' pri'}" id="permYes">${yes}</button>` : ''}</div>`;
    const back = `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>`;
    if (x.kind === 'ext') return `${back}
      <div class="head"><h1>${t('extTitle', 'Команда за пределами компьютера')}</h1><span class="sp"></span></div>
      <div class="card"><div style="grid-column:1/-1">${t('extCmd', 'Команда')}<b class="extLine" id="extCmd">${esc(x.cmd)}</b></div>
      <div>${t('scState', 'Состояние')}<b${x.code === 'ok' ? '' : ' class="bbad"'}>${toned(x.code === 'ok' ? '' : 'bbad')}${x.code === 'ok' ? t('extOk', 'разрешена') : t('extNone', 'ждёт отдельного «да» — без него агент не запустится')}</b></div></div>
      ${toneCard('bbad', esc(t('extWarn', '«{what}» действует за пределами этого компьютера: отправляет данные, заходит на серверы или публикует код. Агент сможет запускать её без вопроса каждый прогон. Разрешайте, только если задание без неё не обойтись. Изменится текст команды — понадобится новое «да»', { what: extWhatOf(x.what, x.cmd) })), 'extWarn')}
      ${foot(t('permYes', 'Да, разрешить'))}`;
    return `${back}
      <div class="head"><h1>${esc(t('skillTitle', 'Скилл «{name}»', { name: x.name }))}</h1><span class="sp"></span></div>
      <div class="card"><div style="grid-column:1/-1">${t('sk.file', 'Файл')}<b id="skillPath">${esc(x.path || '—')}</b></div>
      <div style="grid-column:1/-1">${t('skillHash', 'Хэш SHA-256')}<b id="skillHash" style="font-family:var(--mono, monospace);font-size:0.8125rem">${esc(x.hash || '—')}</b></div>
      <div>${t('scState', 'Состояние')}<b${x.code === 'ok' ? '' : ' class="bbad"'}>${toned(x.code === 'ok' ? '' : 'bbad')}${esc(skillStateText(x))}</b></div></div>
      ${toneCard('bwarn', t('skillWarn', 'Текст скилла уйдёт агенту как часть задания, каждый прогон. Агент получит только SKILL.md — соседние файлы скилла нет. Изменится текст — автоматизация встанет до нового «да»'))}
      <div class="lab" style="padding:4px 20px 4px">${t('skillText', 'Текст скилла')}</div><div class="panel" id="skillText">${x.text ? esc(x.text) : `<span class="faint">${esc(x.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>
      ${foot(t('permYes', 'Да, разрешить'))}`;
  }

  // ---- The "yes" screens in the new look (t2169, N31) ----
  // The content and ids are as before: the "yes" goes through the same caches and hashes (scriptCache, reviewCache, permCache). A risk gets a frame with "!" (riskBox),
  // a dangerous "yes" (the network, a command outside the computer) gets a danger button; there is one main button, at the bottom right, with "Cancel" to its left.
  /** The automation does not exist or the screen was not read: a phrase to the right of the column. @param {any} x */
  const yesGone = (x) => yesLay('', '', `<div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div>`);
  /** "← Name" and the screen's title. We do not put project labels into the title: a project name is not a translation, and the language probes read .head whole. @param {any} a @param {string} title */
  const yesTop = (a, title) => `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div><div class="head"><h1>${title}</h1></div>`;

  function scriptScreenNew() {
    const a = itemOf(view.dir);
    const x = scriptCache;
    if (!a || !x || (x.error && !x.path && !x.text)) return yesGone(x);
    const can = !x.error && !x.foreign && x.code !== 'ok';
    const net = Array.isArray(x.net) ? x.net : [];
    // The details are the first frame (the probes look for the path in the first .card), and the network commands are a red frame above them.
    let b = net.length ? riskBox('scriptNetWarn', esc(t('scNetWarn', 'В скрипте есть команды, которые ходят в сеть: {list}. Такой скрипт может отправить данные с этого компьютера наружу. Разрешайте, только если вы знаете, куда и что он отправляет. Изменится текст — понадобится новое красное «да»', { list: net.join(', ') })), '', '', ' risk bad') : '';
    b += `<div class="card sum" id="scriptInfo">${sumRow(x.kind === 'command' ? t('sk.command', 'Команда') : t('sk.file', 'Файл'), esc(x.kind === 'command' ? x.text : x.path))}
      ${sumRow(t('scRunner', 'Чем запускается'), esc(x.kind === 'command' ? 'cmd.exe' : x.runner))}
      ${sumRow(t('scState', 'Состояние'), esc(scriptStateText(x)), '', x.code === 'ok' ? '' : 'bbad')}
      ${x.outside ? `<div id="scriptOutside" class="wide bwarn">${toned('bwarn')}${t('scOutside', 'Файл вне проекта: он лежит не в папке проекта и не в папке автоматизации')}</div>` : ''}</div>`;
    b += riskBox('scriptWarnBox', t('scriptWarn', 'Скрипт работает с полными правами Windows. Запустится только после того, как вы посмотрите его и нажмёте «Да, включить». Изменится файл — автоматизация встанет до нового «да»'), '', '', x.code === 'ok' ? ' plainbox' : ' risk');
    if (x.kind !== 'command') b += `<div class="lab">${t('scriptText', 'Текст скрипта')}</div><div class="panel" id="scriptText">${x.text ? esc(x.text) : `<span class="faint">${esc(x.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>`;
    const foot = `<div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="scriptBack">${t('cancel', 'Отмена')}</button>
      ${can ? `<button class="bbtn btn fill${net.length ? ' red' : ' pri'}" id="scriptYes">${net.length ? t('scriptYesNet', 'Да, разрешить сеть и включить') : t('scriptYes', 'Да, включить')}</button>` : ''}</div>`;
    return yesLay('ascript', yesTop(a, t('scriptTitle', 'Скрипт автоматизации')), b, foot);
  }

  /**
   * "Look and enable" in the new look: created or changed by an agent, changed bypassing the window, or a batch with a price and a limit (N31).
   * The warning is the first frame (the language probes read the first .card). The body and the bottom are the same as on the old screen: reviewOne is cut at its own bottom.
   */
  function reviewScreenNew() {
    const a = itemOf(view.dir);
    const x = reviewCache;
    if (!a || !x || x.error) return yesGone(x);
    const at = x.last ? when(new Date(x.last)) : '';
    const title = x.kind === 'new' ? t('rev.titleNew', 'Создал агент') : x.kind === 'foreign' ? t('rev.titleForeign', 'Пришла с папкой проекта') : x.kind === 'outside' ? t('rev.titleOutside', 'Изменено мимо окна: было — стало') : t('rev.titleEdit', 'Изменил агент: было — стало');
    const warn = x.kind === 'new'
      ? t('rev.warnNew1', 'Агент создал эту автоматизацию. Ниже — что она будет делать. После «Разрешить и включить» она пойдёт по расписанию.')
      : x.kind === 'foreign' ? t('rev.warnForeign', 'Эта пачка пришла с папкой проекта, на этом компьютере её никто не подтверждал. Она платит по вашему API-ключу. Ниже — что она отправит и сколько стоит. После «Разрешить и включить» она пойдёт по расписанию.')
      : x.kind === 'outside' ? t('rev.warnOutside', 'Файлы автоматизации изменили не через это окно и не командой kermach auto. Красным — версия, которую вы одобрили ({at}), зелёным — что стало. После «Включить» она пойдёт по расписанию.', { at: x.at ? when(new Date(x.at)) : '—' })
      : t('rev.warnEdit1', 'Агент изменил эту автоматизацию (правок: {n}, последняя — {at}). Ниже — что она будет делать; что именно поменялось, видно в «Показать подробно». После «Разрешить и включить» она пойдёт по расписанию.', { n: x.edits, at });
    let b = riskBox('revWarn', warn, '', '');
    let foot = '';
    if (x.kind === 'outside') {
      b += `${x.batch ? batchPanel(a, x.batch) : ''}${diffPanel(t('rev.cfg', 'Настройки (automation.json)'), x.was.cfg, x.now.cfg, 'revCfg')}${diffPanel(t('rev.task', 'Задание (задание.md)'), x.was.task, x.now.task, 'revTask')}`;
      foot = `<div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="reviewBack">${t('cancel', 'Отмена')}</button>
      ${a.error ? '' : `<button class="bbtn btn${x.batch && !x.batch.limitSet ? '' : ' pri'}" id="reviewYes"${x.batch && !x.batch.limitSet ? ' disabled' : ''}>${t('rev.yes', 'Включить')}</button>`}</div>`;
    } else {
      // Text from files reaches the screen only through esc, so a "<div class="foot">" string cannot be in it, and the last such piece is the bottom.
      const one = reviewOne(a, x);
      const cut = one.lastIndexOf('<div class="foot">');
      b += one.slice(0, cut);
      foot = one.slice(cut);
    }
    return yesLay(`areview${x.batch ? ' abatch' : ''}`, yesTop(a, title), b, foot);
  }

  /** A skill and a command outside the computer in the new look (N31): the details in a frame, the warning in a risk frame, the skill's text in a panel. */
  function permScreenNew() {
    const a = itemOf(view.dir);
    const x = permCache;
    if (!a || !x || (x.error && !x.path && !x.cmd)) return yesGone(x);
    const can = !x.error && !x.foreign && x.code !== 'ok';
    const foot = `<div class="foot"><span class="msg" id="fMsg"></span><span class="sp"></span><button class="bbtn btn plain" id="permBack">${t('cancel', 'Отмена')}</button>
      ${can ? `<button class="bbtn btn fill${x.kind === 'ext' ? ' red' : ' pri'}" id="permYes">${t('permYes', 'Да, разрешить')}</button>` : ''}</div>`;
    const state = (/** @type {string} */ s) => sumRow(t('scState', 'Состояние'), s, '', x.code === 'ok' ? '' : 'bbad');
    if (x.kind === 'ext') {
      const b = `<div class="card sum" id="extInfo"><div class="wide"><span class="rk">${t('extCmd', 'Команда')}</span><b class="rv extLine" id="extCmd">${esc(x.cmd)}</b></div>
        ${state(x.code === 'ok' ? t('extOk', 'разрешена') : t('extNone', 'ждёт отдельного «да» — без него агент не запустится'))}</div>
        ${riskBox('extWarn', esc(t('extWarn', '«{what}» действует за пределами этого компьютера: отправляет данные, заходит на серверы или публикует код. Агент сможет запускать её без вопроса каждый прогон. Разрешайте, только если задание без неё не обойтись. Изменится текст команды — понадобится новое «да»', { what: extWhatOf(x.what, x.cmd) })), '', '', x.code === 'ok' ? ' plainbox' : ' risk bad')}`;
      return yesLay('aperm', yesTop(a, t('extTitle', 'Команда за пределами компьютера')), b, foot);
    }
    const b = `<div class="card sum" id="skillInfo"><div class="wide"><span class="rk">${t('sk.file', 'Файл')}</span><b class="rv" id="skillPath">${esc(x.path || '—')}</b></div>
      <div class="wide"><span class="rk">${t('skillHash', 'Хэш SHA-256')}</span><b class="rv" id="skillHash" style="font-family:var(--mono, monospace);font-size:0.8125rem">${esc(x.hash || '—')}</b></div>
      ${state(esc(skillStateText(x)))}</div>
      ${riskBox('skillWarnBox', t('skillWarn', 'Текст скилла уйдёт агенту как часть задания, каждый прогон. Агент получит только SKILL.md — соседние файлы скилла нет. Изменится текст — автоматизация встанет до нового «да»'), '', '', x.code === 'ok' ? ' plainbox' : ' risk')}
      <div class="lab">${t('skillText', 'Текст скилла')}</div><div class="panel" id="skillText">${x.text ? esc(x.text) : `<span class="faint">${esc(x.error || t('scriptEmpty', 'файл пустой'))}</span>`}</div>`;
    return yesLay('aperm', yesTop(a, esc(t('skillTitle', 'Скилл «{name}»', { name: x.name }))), b, foot);
  }

  // ---- Screen 06: one run ----
  // There is no answer: the limit hit before the model's answer or the run was cut off.
  function noAnswer(/** @type {any} */ r, /** @type {any} */ a) {
    if (r.status !== 'budget') return t('noAnswer', 'Ответа нет');
    const budget = budgetOf(a);
    return t('noAnswerBudget', 'Остановлен лимитом до ответа: потрачено {cost} из {budget}', { cost: cost(r.cost, budget), budget: money(budget) });
  }

  function runScreen() {
    const a = itemOf(view.dir);
    const x = runCache;
    if (!a || !x || x.error) return `<div class="empty">${esc((x && x.error) || t('gone', 'Автоматизации больше нет.'))}</div>`;
    const r = x.result;
    // run.js writes the answer with a line break: an empty model answer is a single line break, not text.
    const md = String(x.md || '').trim();
    const files = x.files || [];
    // The window gets at most 200 paths (store.readRun, t527); more is how many more there are in the result.
    const more = Number(x.more) || 0;
    const size = (/** @type {number} */ b) => (b < 0 ? t('noFile', 'файла уже нет') : b < 1024 ? t('sizeB', '{n} Б', { n: b }) : t('sizeKB', '{n} КБ', { n: (b / 1024).toFixed(1).replace('.', I18n.lang() === 'en' ? '.' : ',') }));
    const short = (/** @type {string} */ f) => (f.toLowerCase().startsWith(x.work.toLowerCase()) ? f.slice(x.work.length + 1) : f);
    const live = !!(a.running && a.running.stamp === r.stamp);
    const start = new Date(live ? a.running.start : r.start);
    return `<div class="back" id="toBack">${ic('back', 13)}${esc(nameOf(a))}</div>
      <div class="head"><h1>${esc(t('runTitle', 'Прогон {when}', { when: when(stampDate(r.stamp)) }))}</h1>${live ? running() : status(r)}<span class="sp"></span>
      ${live ? `<button class="bbtn btn" id="stopRun">${ic('stop', 12)}${t('stop', 'Стоп')}</button>` : ''}
      ${!live && r.session && !a.foreign ? `<button class="bbtn btn" id="resumeRun" title="${esc(a.project ? t('resumeHint', 'Открыть разговор во вкладке проекта; агент будет спрашивать разрешение на действия')
        : t('resumeHintCommon', 'Открыть разговор во вкладке окна проекта, из которого открыты «Автоматизации», в папке этой автоматизации; агент будет спрашивать разрешение на действия'))}">${ic('play', 13)}${t('resume', 'Продолжить')}</button>` : ''}
      ${!live && batchHasFile(r) && !a.foreign ? `<button class="bbtn btn" data-batchopen="${esc(r.stamp)}">${ic('file')}${esc(t('bt.open', 'Открыть итог'))}</button>` : ''}
      <button class="bbtn btn plain" id="openRun">${ic('folder')}${t('openFolder', 'Открыть папку')}</button></div>
      ${r.batch ? batchRunCard(r) : ''}
      <div class="card">${r.batch ? '' : `<div>${t('fAgent', 'Агент')}<b>${esc(r.agent || (r.script ? `${t('script', 'скрипт')} · ${r.script.runner || '—'}` : 'claude'))}</b></div>`}${r.script ? `<div>${t('scExit', 'Код выхода скрипта')}<b>${esc(r.script.exit === null || r.script.exit === undefined ? '—' : String(r.script.exit))}</b></div>` : ''}<div>${t('fModel', 'Модель')}<b>${esc(r.model || (r.agent ? t('model.codexDefault', 'по умолчанию') : '—'))}</b></div>
      <div>${t('start', 'Начало')}<b>${isNaN(start.getTime()) ? '—' : `${pad(start.getDate())}.${pad(start.getMonth() + 1)} ${pad(start.getHours())}:${pad(start.getMinutes())}:${pad(start.getSeconds())}`}</b></div>
      <div>${t('colLasted', 'Длилось')}<b>${lasted(Date.parse(r.end) - Date.parse(r.start))}</b></div>
      <div>${t('colCost', 'Цена')}<b>${runCost(r, budgetOf(a), true)}${!r.batch && typeof budgetOf(a) === 'number' && !r.costUnknown && typeof r.costEstimate !== 'number' && r.agent !== 'codex' ? ` ${t('of', 'из')} ${money(budgetOf(a))}` : ''}</b></div>${r.batch ? '' : `<div>${t('files', 'Файлов')}<b>${files.length + more}</b></div>`}</div>
      ${copyCard(r, x.copyState, a)}
      ${r.denials > 0 ? toneCard('bbad', esc(t('denied', 'Агенту отказали в правах {n} раз — часть задания могла остаться невыполненной. Посмотрите ответ агента и добавьте нужное в «Команды без вопроса» или права', { n: r.denials })), 'denials') : ''}
      <div class="lab" style="padding:4px 20px 4px">${r.batch ? t('bt.answer', 'Что записано в итоге прогона') : r.script && !r.agent ? t('answerScript', 'Вывод скрипта') : t('answer', 'Ответ агента')}</div>
      <div class="panel" id="answer">${md || r.error ? esc(md || r.error) : `<span class="faint">${esc(live ? t('liveWait', 'Агент ещё ничего не написал') : noAnswer(r, a))}</span>`}</div>
      ${r.batch ? '' : `<div class="lab" style="padding:12px 20px 4px">${t('made', 'Созданные и изменённые файлы')}</div>
      <div class="files">${files.length ? files.map((/** @type {any} */ f) => `<div class="file">${ic('file', 14)}${esc(short(f.path))}<span class="muted">· ${size(f.size)}</span></div>`).join('') : `<span class="faint">${t('noFiles', 'нет')}</span>`}${more ? `<div class="faint" id="moreFiles">${esc(t('moreFiles', 'и ещё {n} — весь список в итог.json прогона', { n: more }))}</div>` : ''}</div>`}`;
  }

  /** A copy's diff on the run screen (t1920): stamp is whose it is, text is the text, cut means it was truncated. */
  let copyDiff = { stamp: '', text: '', cut: false };
  /** The automation's unmerged copies on its screen (t1920): { name, stamp, files, dirty }. @type {any[]} */
  let pendingCopies = [];
  /**
   * The automation's screen (t1920): the edits waiting for a decision, with the same three buttons, so the pause can be lifted
   * even when the run has no result with buttons. @param {any} a
   */
  function pendingCard(a) {
    if (!pendingCopies.length) return '';
    const max = 3;
    const rows = pendingCopies.map((/** @type {any} */ p) => `<div class="permrow" data-copyrow="${esc(p.stamp)}"><span>${esc(when(stampDate(p.stamp)))}</span>
      <span class="pst">${p.files < 0 ? '—' : esc(t('copyFiles', 'файлов: {n}', { n: p.files }))}</span>
      ${a.foreign ? '' : `<button class="bbtn btn small plain" data-copy="diff" data-stamp="${esc(p.stamp)}">${t('copyView', 'Посмотреть изменения')}</button>
      <button class="bbtn btn small" data-copy="merge" data-stamp="${esc(p.stamp)}">${t('copyMerge', 'Влить')}</button>
      <button class="bbtn btn small plain danger" data-copy="drop" data-stamp="${esc(p.stamp)}">${t('copyDrop', 'Выбросить')}</button>`}</div>`).join('');
    const shown = pendingCopies.some((/** @type {any} */ p) => p.stamp === copyDiff.stamp);
    return `<div class="card perms" id="pendingCopies"><div style="grid-column:1/-1">${t('copyPending', 'Правки ждут решения')}<b${pendingCopies.length >= max ? ' class="bwarn"' : ''}>${toned(pendingCopies.length >= max ? 'bwarn' : '')}${esc(pendingCopies.length >= max ? t('copyPendingPaused', '{n} из {max} — автоматизация на паузе', { n: pendingCopies.length, max }) : t('copyPendingN', '{n} из {max}', { n: pendingCopies.length, max }))}</b></div>${rows}</div>
      ${shown ? `<div class="panel" id="copyDiff" style="font-family:var(--mono, monospace);font-size:0.8125rem;white-space:pre">${esc(copyDiff.text || t('copyNoDiff', 'отличий нет'))}${copyDiff.cut ? `\n${esc(t('copyCut', '… дифф обрезан'))}` : ''}</div>` : ''}`;
  }
  /**
   * A run's edit in a project copy (t1920, item 20): it is not merged into the project by itself; the buttons are "View changes", "Merge" and "Discard".
   * A pause because of unmerged copies is a line with the reason. @param {any} r @param {string} state @param {any} a
   */
  function copyCard(r, state, a) {
    if (r.paused && r.paused.length) return toneCard('bwarn', esc(t('copyPaused', 'Автоматизация на паузе: {n} подготовленных правок ждут решения. Откройте прошлые прогоны и нажмите «Влить» или «Выбросить» — после этого прогоны пойдут снова', { n: r.paused.length })), 'copyPaused');
    const c = r.copy;
    if (!c || !c.files) return c && c.error ? toneCard('bbad', esc(t('copyErr', 'Правки копии не сохранены: {msg}', { msg: c.error })), 'copyErr') : '';
    const list = (c.list || []).map((/** @type {string} */ f) => `<div class="file">${ic('file', 14)}${esc(f)}</div>`).join('');
    const head = `<div style="grid-column:1/-1">${t('copyTitle', 'Правка в копии проекта')}<b id="copyFiles">${esc(t('copyFiles', 'файлов: {n}', { n: c.files }))}</b></div>`;
    if (state !== 'pending') {
      return `<div class="card" id="copyBox">${head}<div style="grid-column:1/-1">${t('scState', 'Состояние')}<b id="copyState">${esc(state === 'gone' ? t('copyGone', 'решено: копию влили или выбросили') : t('copyUnknown', 'неизвестно: git не ответил'))}</b></div></div>`;
    }
    const shown = copyDiff.stamp === r.stamp;
    return `<div class="card" id="copyBox">${head}
      <div style="grid-column:1/-1">${t('scState', 'Состояние')}<b id="copyState">${esc(t('copyWait', 'ждёт решения: сама в проект правка не вливается'))}</b></div></div>
      <div class="files">${list}</div>
      ${a.foreign ? '' : `<div class="foot" style="justify-content:flex-start;gap:8px;padding:4px 20px 8px">
        <button class="bbtn btn" id="copyView">${t('copyView', 'Посмотреть изменения')}</button>
        <button class="bbtn btn pri" id="copyMerge">${t('copyMerge', 'Влить')}</button>
        <button class="bbtn btn plain danger" id="copyDrop">${t('copyDrop', 'Выбросить')}</button></div>`}
      ${shown ? `<div class="panel" id="copyDiff" style="font-family:var(--mono, monospace);font-size:0.8125rem;white-space:pre">${esc(copyDiff.text || t('copyNoDiff', 'отличий нет'))}${copyDiff.cut ? `\n${esc(t('copyCut', '… дифф обрезан'))}` : ''}</div>` : ''}`;
  }

  // ---- Drawing and events ----
  let busy = 0;
  async function render() {
    const my = ++busy;
    data = await A.list();
    if (my !== busy || !data || data.error) return;
    let html = '';
    let sub = '';
    const a = view.dir ? itemOf(view.dir) : null;
    if (view.name === 'auto' && !a) view = { ...view, name: 'list', dir: '' };
    if (view.name === 'list') { html = newUi() ? listScreenNew() : listScreen(); const one = view.chip && view.chip !== '_common' ? projectOf(view.chip) : null; sub = one ? ` · ${one.name}` : ''; }
    else if (view.name === 'edit') { html = newUi() ? editScreenNew() : editScreen(); sub = ` — ${t('settingsSub', 'настройки')}`; }
    else if (view.name === 'auto') {
      const runs = await A.runs(view.dir);
      // Unmerged edits in copies (t1920) are looked up for a project automation with "Write to the project folder"; they come from git, not from the run history.
      const pc = a && a.project && a.cfg && a.cfg.writeProject && !a.foreign ? await A.copies(view.dir) : null;
      if (my !== busy) return;
      pendingCopies = pc && Array.isArray(pc.list) ? pc.list : [];
      html = (newUi() ? autoScreenNew : autoScreen)(Array.isArray(runs) ? runs : []); sub = ` — ${nameOf(a)}`;
    }
    else if (view.name === 'run') { html = newUi() ? runScreenNew() : runScreen(); sub = a ? ` — ${nameOf(a)}` : ''; }
    else if (view.name === 'script') { html = newUi() ? scriptScreenNew() : scriptScreen(); sub = a ? ` — ${nameOf(a)}` : ''; }
    else if (view.name === 'perm') { html = newUi() ? permScreenNew() : permScreen(); sub = a ? ` — ${nameOf(a)}` : ''; }
    else if (view.name === 'review') { html = newUi() ? reviewScreenNew() : reviewScreen(); sub = a ? ` — ${nameOf(a)}` : ''; }
    else if (view.name === 'tpl') { html = newUi() ? tplScreenNew() : tplScreen(); sub = ` — ${t('tmpl.title', 'Готовые шаблоны')}`; }
    else if (view.name === 'create') { html = newUi() ? composeScreenNew() : composeScreen(); sub = ` — ${t('newTitle', 'Новая автоматизация')}`; }
    // We do not redraw the form on auto:changed: the person is typing in it.
    // Search (t2162): a redraw on auto:changed does not disturb the text and the cursor in the field.
    const fe = /** @type {HTMLInputElement | null} */ (document.activeElement && document.activeElement.id === 'aSearch' ? document.activeElement : null);
    const sel = fe ? [fe.selectionStart, fe.selectionEnd] : null;
    $('screen').innerHTML = html;
    const se = /** @type {HTMLInputElement | null} */ (document.getElementById('aSearch'));
    if (se && sel) { se.focus(); se.setSelectionRange(sel[0], sel[1]); }
    $('sub').textContent = `${t('name', 'Автоматизации')}${sub}`;
    document.title = `Kermach — ${t('name', 'Автоматизации')}${sub}`;
    if (view.name === 'edit' && $('form').dataset.batch) { $('fKind').addEventListener('change', whenFields); whenFields(); }
    else if (view.name === 'edit') {
      for (const id of ['fKind', 'fWhere', 'fCmd', 'fMode', 'fScriptKind']) $(id).addEventListener('change', kindFields);
      $('fAgent').addEventListener('change', agentChanged);
      if ($('fSites')) $('fSites').addEventListener('input', sitesHint); // the site addresses (t2102)
      $('fPay').addEventListener('change', () => payFields(/** @type {HTMLSelectElement} */ ($('fAgent')).value === 'codex'));
      $('fCmds').addEventListener('input', extHint);
      $('fWrite').addEventListener('change', extHint);
      kindFields();
    }
    // Editing by sections (t2170): the snapshot for "There are unsaved changes" is taken after kindFields, which itself changes the fields for codex; then the section marks.
    // The fake document of probe t1208 has no querySelectorAll, so we do not take the snapshot (like newUi without documentElement, t2162).
    if (view.name === 'edit' && newUi() && typeof document.querySelectorAll === 'function') { editSnap = editNow(); secMarks(); }
    if (view.name === 'create') {
      $('cText').addEventListener('input', (ev) => { composeText = /** @type {HTMLTextAreaElement} */ (ev.target).value; });
      $('cWhere').addEventListener('change', (ev) => { composeWhere = /** @type {HTMLSelectElement} */ (ev.target).value; });
    }
    if (view.name === 'tpl') $('tplWhere').addEventListener('change', (ev) => { tplWhere = /** @type {HTMLSelectElement} */ (ev.target).value; render(); });
  }
  /** @param {any} next */
  const go = (next) => { view = { ...view, ...next }; render(); };
  // The person's choice in the column (t2162) is remembered; a filter set by opening from a project or a notification is not, because it is not the person's choice.
  /** @param {any} next */
  const pick = (next) => { view = { ...view, ...(view.name !== 'list' ? { name: 'list', dir: '' } : {}), ...next }; if (newUi()) keepFilter(); render(); };
  /** @param {any} r @param {string} [okText] */
  const said = (r) => { if (r && r.error) alertLine(r.error); else if (r && r.warn) alertLine(t('schedWarn', 'Сохранено, но Планировщик Windows не принял задачу: {e}', { e: r.warn }), true); };
  /** The error line: on the form it is at the bottom of the form, on other screens in the window's heading. @param {string} m @param {boolean} [warn] */
  function alertLine(m, warn = false) {
    const el = document.getElementById('fMsg');
    if (el) { el.textContent = m; el.className = warn ? 'msg warn' : 'msg'; return; }
    $('sub').textContent = `${t('name', 'Автоматизации')} — ${m}`;
  }

  document.addEventListener('click', async (e) => {
    // A narrow window (t2169, question 7, A): a button opens the column over the screen; a click outside the column or on its button closes it.
    // The flag is a class on body and not markup of #screen, so a redraw does not erase it.
    const tg = /** @type {HTMLElement} */ (e.target);
    // The fake document of probe t1208 has no body, so the column has nothing to do here.
    const bd = document.body;
    if (bd && tg.closest && tg.closest('#navTgl')) { bd.classList.toggle('navOpen'); return; }
    if (bd && bd.classList.contains('navOpen') && tg.closest && (!tg.closest('#anav') || tg.closest('button'))) bd.classList.remove('navOpen');
    const el = /** @type {HTMLElement} */ (e.target).closest('[data-toggle],[data-on],[data-open],[data-chip],[data-show],[data-howback],[data-run],[data-tpl],[data-permyes],button,#toBack,#min,#max,#close');
    if (!el) return;
    const d = /** @type {HTMLElement} */ (el).dataset;
    if (el.id === 'min' || el.id === 'max' || el.id === 'close') return A.win(el.id);
    if (d.toggle) { e.stopPropagation(); const a = itemOf(d.toggle); if (a && a.agent && !a.on) { reviewCache = await A.review(a.dir); return go({ name: 'review', dir: a.dir }); } if (a) { const r = await withTrust(() => A.toggle(a.dir, !a.on)); if (r && r.dir) view.dir = view.dir === a.dir ? r.dir : view.dir; await render(); said(r); } return; }
    if (d.on) { e.stopPropagation(); const a = itemOf(d.on); if (a && isBatch(a)) { reviewCache = await A.review(a.dir); return go({ name: 'review', dir: a.dir }); } const r = await withTrust(() => A.toggle(d.on, true)); if (r && r.dir && view.dir === d.on) view.dir = r.dir; await render(); said(r); return; }
    if (d.batchopen) { e.stopPropagation(); const r = await A.batchOpen(view.dir, d.batchopen); return said(r); }
    if (el.id === 'revLimitSave') {
      const typed = /** @type {HTMLInputElement} */ ($('revLimitIn')).value;
      const r = await A.spendLimit(typed);
      if (!r || r.error) { $('revLimitMsg').textContent = (r && r.error) || ''; return; }
      // The description may have changed while the person was writing the limit: the screen is reread whole, and the "yes" refers to what is on it.
      reviewCache = await A.review(view.dir);
      return render();
    }
    // An edit section (t2170): no redraw, so what was typed stays.
    if (d.sec && view.name === 'edit') return setSec(d.sec);
    if (d.chip !== undefined) return pick({ chip: d.chip });
    // The "Show" column (t2162): a second click on the selected item goes back to "All".
    if (d.show !== undefined) return pick({ show: d.show && d.show === view.show ? '' : d.show, fresh: false });
    if (el.id === 'showAll') return pick({ chip: '', show: '', fresh: false });
    if (el.id === 'clearSearch') { query = ''; return render(); }
    if (d.howback) { if (trashOpen.has(d.howback)) trashOpen.delete(d.howback); else trashOpen.add(d.howback); return render(); }
    if (d.run) { runCache = await A.run(view.dir, d.run); return go({ name: 'run', stamp: d.run }); }
    // An unmerged edit on the automation's screen (t1920): the same three actions as on the run screen.
    if (d.copy && d.stamp) {
      if (d.copy === 'diff') {
        const r = await A.copy(view.dir, d.stamp, 'diff');
        if (r && r.error) return alertLine(r.error);
        copyDiff = { stamp: d.stamp, text: r.patch, cut: !!r.cut };
        return render();
      }
      const merge = d.copy === 'merge';
      if (!(await ask(merge ? t('askCopyMerge', 'Влить правку этого прогона в проект? Будет коммит слияния в текущую ветку проекта.') : t('askCopyDrop', 'Выбросить правку этого прогона? Копия и её ветка удалятся.'), merge ? t('copyMerge', 'Влить') : t('copyDrop', 'Выбросить'), !merge))) return;
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const r = await A.copy(view.dir, d.stamp, merge ? 'merge' : 'drop');
      await render();
      if (r && r.error) return alertLine(r.error);
      if (r && r.warn) alertLine(r.warn, true);
      return;
    }
    if (d.open) return go({ name: 'auto', dir: d.open, back: 'list' });
    if (el.id === 'fresh') return pick({ fresh: !view.fresh, show: '' });
    if (el.id === 'spendEdit') { view = { ...view, spendEdit: true }; await render(); const i = document.getElementById('spendIn'); if (i) i.focus(); return; }
    if (el.id === 'spendCancel') return go({ spendEdit: false });
    if (el.id === 'spendSave') {
      const r = await A.spendLimit(/** @type {HTMLInputElement} */ ($('spendIn')).value);
      if (r && r.error) { $('spendMsg').textContent = r.error; return; }
      if (r && r.spend) data.spend = r.spend;
      return go({ spendEdit: false });
    }
    // "New" (t2115) is one field and "Create with an agent"; the old form remains only for the "Settings" of an existing one (toEdit).
    if (el.id === 'new' || el.id === 'newEmpty') {
      const one = view.chip && view.chip !== '_common' ? projectOf(view.chip) : null;
      composeWhere = one ? one.path : '';
      // The templates are reread on every entry (t2169): the template names are in the program's language, which may have changed since the last entry.
      { const got = await A.templates(); tplCache = Array.isArray(got) ? got : []; }
      return go({ name: 'create', dir: '' });
    }
    if (d.ex !== undefined) return fillCompose(examples()[Number(d.ex)] || '');
    if (d.tplfill) { const x = (Array.isArray(tplCache) ? tplCache : []).find((y) => y.id === d.tplfill); if (x) fillCompose(tplPhrase(x)); return; }
    if (el.id === 'cGo') {
      const words = /** @type {HTMLTextAreaElement} */ ($('cText')).value;
      composeText = words;
      composeWhere = /** @type {HTMLSelectElement} */ ($('cWhere')).value;
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const r = await A.compose(words, composeWhere);
      /** @type {HTMLButtonElement} */ (el).disabled = false;
      if (!r || r.error) return alertLine((r && r.error) || t('compose.fail', 'Вкладка агента не открылась'));
      composeText = '';
      /** @type {HTMLTextAreaElement} */ ($('cText')).value = '';
      const m = $('fMsg');
      m.textContent = t('compose.sent', 'Готово: вкладка Claude открыта в окне проекта. Ответьте агенту там — созданная автоматизация появится здесь с кнопкой «Разрешить и включить».');
      m.className = 'msg ok';
      return;
    }
    if (el.id === 'toTpl') {
      tplCache = await A.templates();
      const one = view.chip && view.chip !== '_common' ? projectOf(view.chip) : null;
      tplGroup = '';
      // With no project filter it is "Shared" (t2105): it used to take the first project of the list, and the "Site watcher" template silently went into a foreign project.
      tplWhere = one ? one.path : '';
      return go({ name: 'tpl', dir: '' });
    }
    if (d.tplgroup) { tplGroup = d.tplgroup === 'all' ? '' : d.tplgroup; return render(); }
    if (d.tpl) {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const r = await A.fromTemplate(d.tpl, tplWhere);
      if (r && r.error) { /** @type {HTMLButtonElement} */ (el).disabled = false; return alertLine(r.error); }
      return go({ name: 'auto', dir: r.dir, back: 'list' });
    }
    if (el.id === 'toEdit') return go({ name: 'edit', sec: 'main' });
    if (el.id === 'toBack' || el.id === 'fCancel' || el.id === 'scriptBack' || el.id === 'permBack' || el.id === 'reviewBack') return go(view.name === 'run' || view.name === 'script' || view.name === 'perm' || view.name === 'review' || (view.name === 'edit' && view.dir) ? { name: 'auto' } : { name: 'list', dir: '' });
    if (d.perm) { permCache = await A.perm(view.dir, d.perm, d.name || ''); return go({ name: 'perm' }); }
    // "Yes, allow" for a command right in the card's frame (t2165, answer 4A): the command is fully visible in the frame, and the "yes" goes by its text, as from the command's screen.
    if (d.permyes === 'ext' && d.name) {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const r = await A.permOk(view.dir, 'ext', d.name, '');
      // In the frame of the "Agent permissions" section (t2170): the form is not redrawn, so an unsaved edit is not lost; the command's line becomes "allowed".
      if (view.name === 'edit') {
        if (r && r.error) { /** @type {HTMLButtonElement} */ (el).disabled = false; return alertLine(r.error); }
        const row = el.closest('.permrow');
        const st = row ? row.querySelector('.pst') : null;
        if (st) st.textContent = t('extOk', 'разрешена');
        const pb = el.closest('.pb');
        if (pb) pb.remove(); else el.remove();
        if (!document.querySelector('#permsEdit [data-permyes]')) {
          const box = $('permsEdit'); box.classList.remove('risk'); box.classList.add('plainbox');
          const mk = box.querySelector('.rmark'); if (mk) mk.remove();
          const tt = box.querySelector('.rt'); if (tt) tt.textContent = t('perms', 'Права с вашим «да»');
          const m = document.querySelector('#enav [data-secmark="rights"]'); if (m) { m.textContent = ''; m.classList.remove('wait'); }
        }
        return;
      }
      await render();
      if (r && r.error) alertLine(r.error);
      return;
    }
    if (el.id === 'permYes' && permCache) {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const x = permCache;
      const r = await A.permOk(view.dir, x.kind, x.kind === 'ext' ? x.cmd : x.name, x.kind === 'ext' ? '' : x.hash);
      // The skill changed while the person was reading, so it is a refusal: show the new text, and the "yes" for it is separate.
      if (r && r.error) { permCache = await A.perm(view.dir, x.kind, x.kind === 'ext' ? x.cmd : x.name); await render(); return alertLine(r.error); }
      return go({ name: 'auto' });
    }
    if (el.id === 'reviewView') { reviewCache = await A.review(view.dir); return go({ name: 'review' }); }
    if (el.id === 'reviewYes' && reviewCache) {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      // One button (t2110): both hashes, of what the person saw, are taken before the first wait. First the "yes" for the script, then for the description:
      // a failure of the second leaves an allowed, seen script on a switched-off automation, not a switched-on one with an unallowed script.
      const seen = reviewCache;
      const sc = seen.kind !== 'outside' ? seen.script : null;
      // A script allowed earlier is also checked by hash: if it was swapped after being shown, it is a refusal, not an enabling with foreign text.
      if (sc) {
        const s1 = await withTrust(() => A.scriptOk(view.dir, sc.hash, Array.isArray(sc.net) ? sc.net : []));
        // The script changed after being shown, so it is a refusal: show it again, and enabling needs a new click.
        if (s1 && s1.error) { reviewCache = await A.review(view.dir); await render(); return alertLine(s1.error); }
      }
      const r = await withTrust(() => A.reviewOk(view.dir, seen.hash));
      // The agent edited it again while the person was reading, so it is a refusal: show the new difference, and enabling needs a new click.
      if (r && r.error) { reviewCache = await A.review(view.dir); await render(); return alertLine(r.error); }
      view = { ...view, name: 'auto', dir: r.dir || view.dir };
      await render();
      if (r.warn) said(r);
      return;
    }
    if (el.id === 'scriptView') { scriptCache = await A.script(view.dir); return go({ name: 'script' }); }
    if (el.id === 'scriptYes') {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      // The network commands the person saw on the red screen (t2034): the main process will compare them with the text itself.
      const r = await withTrust(() => A.scriptOk(view.dir, scriptCache && scriptCache.hash, scriptCache && Array.isArray(scriptCache.net) ? scriptCache.net : []));
      // The file changed while the person was reading, so it is a refusal: show the new text, and the "yes" for it is separate.
      if (r && r.error) { scriptCache = await A.script(view.dir); await render(); return alertLine(r.error); }
      return go({ name: 'auto' });
    }
    if (el.id === 'fOn') { el.classList.toggle('on'); $('onText').textContent = el.classList.contains('on') ? t('on', 'включена') : t('off', 'выключена'); setTimeout(dirtyCheck, 0); return; }
    if (el.id === 'fSave') {
      const form = $('form').dataset.batch ? batchForm() : formOf();
      const r = await withTrust(() => A.save(form));
      if (r && r.error) return alertLine(r.error);
      view = { ...view, name: 'auto', dir: r.dir };
      await render();
      if (r.warn) said(r);
      return;
    }
    if (el.id === 'fDel') {
      const a = itemOf(view.dir);
      if (!a || !(await ask(t('askDelete', 'Удалить автоматизацию «{name}»? Описание, задача в Планировщике и все прогоны удалятся.', { name: nameOf(a) }), t('delete', 'Удалить'), true))) return;
      const r = await A.remove(a.dir);
      if (r && r.error) return alertLine(r.error);
      return go({ name: 'list', dir: '' });
    }
    if (el.id === 'runNow') { const dir = view.dir; const r = await withTrust(() => A.runNow(dir)); await render(); return said(r); }
    // "Sign in to sites" (t1922): a sign-in window for the automations storage, using the project's section from "Where it works" or the shared one; the address is the first page.
    if (el.id === 'loginSites') {
      const url = String(/** @type {HTMLTextAreaElement} */ ($('fBrowser')).value || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
      if (!url) return alertLine(t('brNoUrl', 'Впишите адрес страницы, на которую нужно войти, первой строкой'));
      return said(await A.login(/** @type {HTMLSelectElement} */ ($('fWhere')).value, url));
    }
    if (el.id === 'stopRun') { /** @type {HTMLButtonElement} */ (el).disabled = true; const r = await A.stop(view.dir); said(r); return render(); }
    if (el.id === 'resumeRun') { /** @type {HTMLButtonElement} */ (el).disabled = true; const r = await A.resume(view.dir, view.stamp); said(r); /** @type {HTMLButtonElement} */ (el).disabled = false; return; }
    if (el.id === 'openRun') { said(await A.folder(view.dir, view.stamp)); }
    // An edit in a copy (t1920): the diff goes to the run screen; "Merge" and "Discard" ask for confirmation, and the outcome is a line.
    if (el.id === 'copyView') {
      const r = await A.copy(view.dir, view.stamp, 'diff');
      if (r && r.error) return alertLine(r.error);
      copyDiff = { stamp: view.stamp, text: r.patch, cut: !!r.cut };
      return render();
    }
    if (el.id === 'copyMerge' || el.id === 'copyDrop') {
      const merge = el.id === 'copyMerge';
      if (!(await ask(merge ? t('askCopyMerge', 'Влить правку этого прогона в проект? Будет коммит слияния в текущую ветку проекта.') : t('askCopyDrop', 'Выбросить правку этого прогона? Копия и её ветка удалятся.'), merge ? t('copyMerge', 'Влить') : t('copyDrop', 'Выбросить'), !merge))) return;
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      const r = await A.copy(view.dir, view.stamp, merge ? 'merge' : 'drop');
      runCache = await A.run(view.dir, view.stamp);
      await render();
      if (r && r.error) return alertLine(r.error);
      if (r && r.warn) alertLine(r.warn, true);
      return;
    }
  });

  A.onChanged(async () => {
    // If the limit field is open (t1910), do not redraw: the person is typing in it.
    // The script screen (t1911) too: the person is reading the text, and the "yes" refers to what they see.
    // The "was, now" screen (t1915) too: "Enable" refers to the difference that is on the screen.
    // The "New" screen (t2115) too: the person is writing in the field.
    if (view.name === 'edit' || view.name === 'create' || view.name === 'script' || view.name === 'perm' || view.name === 'review' || (view.name === 'list' && view.spendEdit)) return;
    // The run screen (t1903): the answer as it goes and the result after "Stop" mean the run is reread.
    if (view.name === 'run' && view.stamp) runCache = await A.run(view.dir, view.stamp);
    render();
  });
  A.onFilter((/** @type {string} */ p) => { if (view.name !== 'edit' && view.name !== 'create') go(newUi() ? { name: 'list', dir: '', chip: p, show: '', fresh: false } : { name: 'list', dir: '', chip: p }); });
  // The language was changed on "New" or on the templates (t2169): the template names come from the main process in the program's language, so they are reread.
  I18n.onChange(async () => { if (view.name === 'create' || view.name === 'tpl') { const got = await A.templates(); if (Array.isArray(got)) tplCache = got; } render(); });
  // The appearance was changed on the fly: the list, the card and the run change their look (with the filter column or the old one).
  // The "yes" screens, "New" and the templates (t2169) too: the redraw takes what is stored (the screen caches, the text typed into "New") and does not read again. The edit screen does not: people type in it.
  if (w.Theme && typeof w.Theme.onChange === 'function') w.Theme.onChange(() => { if (['list', 'auto', 'run', 'script', 'perm', 'review', 'tpl', 'create'].includes(view.name)) render(); });
  // An own icon was added or removed: the tiles of the projects stand in the list and at the left.
  window.addEventListener('kermach-icons', () => { if (view.name === 'list') render(); });
  document.addEventListener('input', (e) => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    // Search from the card or a run (t2165) leads to the list: there is nowhere else to search.
    if (el && el.id === 'aSearch') { query = el.value; if (view.name !== 'list') view = { ...view, name: 'list', dir: '' }; render(); }
    // "There are unsaved changes" (t2170): the comparison runs after the form's handlers have adjusted the neighbouring fields.
    if (el && el.closest && el.closest('#form')) setTimeout(dirtyCheck, 0);
  });
  document.addEventListener('change', (e) => { const el = /** @type {HTMLElement} */ (e.target); if (el && el.closest && el.closest('#form')) setTimeout(dirtyCheck, 0); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body && document.body.classList.contains('navOpen')) { document.body.classList.remove('navOpen'); const b = document.getElementById('navTgl'); if (b) b.focus(); } });
  (async () => {
    data = await A.list();
    view.chip = (data && data.filter) || '';
    // The new look (t2162): if the window is opened without a project, the filter from last time; from a project or a notification, this project and "All" (N2).
    if (newUi() && !view.chip && data && Array.isArray(data.items)) keptFilter();
    render();
  })();
})();
