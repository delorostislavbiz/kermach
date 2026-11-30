// @ts-check
// Страница окна «Проекты»: рисует проекты по группам списком или плиткой, фильтрует поиском, добавляет папку.
// Данные — от главного процесса через window.kermach.projects (preload.cjs). Значки — window.Icons (icons.js), агентов — window.AgentLogos (agent-logos.js).
(function () {
  const t = /** @type {any} */ (window).kermach;
  const { svg, projectArt, DEFAULT_COLOR } = /** @type {any} */ (window).Icons;
  const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

  /**
   * counts — все терминалы проекта, agents — из них агенты (Claude, Codex, агенты из системы, t330), kinds — вид терминала → число
   * ({ claude: 2, 'agent:grok': 1, term: 1 }, t325); collapsed — ключи свёрнутых групп,
   * mode — вид «список» или «плитка» (оба — projects-view.json). states — сколько терминалов проекта в каком состоянии
   * (код демона → число, t13); старый главный процесс поля не шлёт — тогда состояний нет, строка как раньше.
   * bg — скрытые вкладки проекта (фоновые карты «Роадмапа», t1238): номер → число; в counts, agents, states их нет.
   * @type {{ groups: { id: string, name: string }[], projects: any[], counts: Record<string, number>, agents: Record<string, number>,
   *   kinds: Record<string, Record<string, number>>, states?: Record<string, Record<string, number>>, bg?: Record<string, number>,
   *   collapsed: string[], mode: 'list' | 'tiles' }}
   */
  let state = { groups: [], projects: [], counts: {}, agents: {}, kinds: {}, states: {}, collapsed: [], mode: 'list' };
  /** Снимок openedAt для порядка «недавние выше» (t2168); null — снять заново при следующей перерисовке. @type {Map<string, string> | null} */
  let sortAt = null;
  /** Ключ блока «Без группы» в списке свёрнутых; у «Закреплённых» ключа нет — они не сворачиваются. */
  const NO_GROUP = '_none';
  /** Номер проекта, добавленного последним, — его строка подсвечивается. */
  let fresh = '';
  /** Ключ группы, которую только что свернули или развернули щелчком, — её стрелка поворачивается анимацией (t664). */
  let turned = '';
  /** Список уже показывали — каскад появления только в первый раз (t664). */
  let shownOnce = false;
  /** Номер проекта, который сейчас перетаскивают (t774); пока жест идёт, новый список не рисуется — рисуется в конце жеста. */
  let dragId = '';
  let renderLater = false;
  /** Проект, выделенный стрелками (d116); класс kb ставят row() и tile(), так выделение переживает перерисовку списка. */
  let kbSel = '';
  /**
   * Раздел левой колонки (t2155): 'wait' — ждут ответа, 'run' — работают, 'all' — все проекты, 'pin' — закреплённые,
   * 'g:<номер группы>', 'g:_none' — «Без группы». Запоминается в projects-view.json; без сохранённого — «Все проекты».
   * Колонка есть только в видах Kermach и Termius Dark; в старых оформлениях список всегда «Все проекты», как раньше.
   * Окно уже 900 px (t2171) — колонка прячется за кнопку #secBtn и открывается поверх списка; выбранный раздел действует и там.
   */
  let sec = 'all';
  let secLoaded = false;
  const wideMq = window.matchMedia('(min-width: 900px)');
  const secOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');

  // Имена и пути — из файла пользователя, в разметку только через замену опасных знаков.
  const esc = (/** @type {string} */ s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  /** 1 проект, 2 проекта, 5 проектов; на en и de — 1 project, 2 projects (правило языка — I18n.form, t328). @param {number} n @param {[string, string, string]} w */
  const plural = (n, w) => w[I18n.form(n)];

  // Цвет значка по схеме плагина «Темы» (t185, renderer\theme.js); без темы — переменная окна --text или --muted (у Termius Dark текст зелёный, t753), её нет — base.
  const tc = (/** @type {string} */ name, /** @type {string} */ base) => { const T = /** @type {any} */ (window).Theme; return (T && T.color(name)) || getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim() || base; };
  const topIcons = () => {
    $('appIcon').innerHTML = svg('terminal', tc('accent', '#21B568'), 14);
    $('searchIcon').innerHTML = svg('search', tc('muted', '#8D91A5'), 15);
    $('plusIcon').innerHTML = svg('plus', tc('accent', '#21B568'), 14);
    $('groupIcon').innerHTML = svg('plus', tc('text', '#C9D0DC'), 12);
    $('stopIcon').innerHTML = svg('power', tc('danger', '#F24E50'), 14);
    $('autosIcon').innerHTML = svg('clock', tc('accent', '#21B568'), 14);
    $('dashIcon').innerHTML = svg('grid', tc('accent', '#21B568'), 14);
    // Значок «Настройки» виден только в новом виде (t663): там у кнопок справа нет подписей.
    $('setIcon').innerHTML = svg('gear', tc('text', '#C9D0DC'), 14);
  };
  topIcons();
  // Стрелка — один путь «вправо»; у раскрытой группы её поворачивает стиль (.group:not(.shut) .chev), в новом виде — с поворотом за .25 s (t664).
  const chevron = () => `<svg class="chev" width="12" height="12" viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="${tc('muted', '#8D91A5')}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  // Две стрелки вверх — «свернуть», вниз — «развернуть».
  const foldIcon = (/** @type {boolean} */ up) => `<svg width="12" height="12" viewBox="0 0 12 12"><path d="${up ? 'M3 6.5L6 3.5l3 3M3 9.5L6 6.5l3 3' : 'M3 2.5L6 5.5l3-3M3 5.5L6 8.5l3-3'}" fill="none" stroke="${tc('text', '#C9D0DC')}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  $('min').onclick = () => t.win.minimize();
  $('max').onclick = () => t.win.maximize();
  $('close').onclick = () => t.win.close();
  // macOS (t233): кнопки окна родные, слева; свои прячет стиль .mac (projects.html).
  document.documentElement.classList.toggle('mac', /** @type {any} */ (window).Keys.mac);

  // Значки агентов (t325, вариант А): значок и «×N» при N > 1, без текста; имя — в подсказке. Порядок — AgentLogos.order
  // (claude, codex, дальше как в CATALOG), агент не из списка значков — после них, обычный терминал — последним.
  // Подсказка — число и имя, «2 Claude», «1 терминал»: так же, как в окошке «Убрать из списка».
  const Logos = /** @type {any} */ (window).AgentLogos;
  /** Значок и имя агента по виду терминала ('claude', 'agent:grok'); нет в списке значков — undefined. @param {string} kind */
  const logoOf = (kind) => Logos.by[kind.replace(/^agent:/, '')];
  /** Виды терминалов проекта в порядке показа: [вид, число], 'term' — последним. @param {string} id */
  function kindsOf(id) {
    const k = state.kinds[id] || {};
    const pos = (/** @type {string} */ kind) => {
      if (kind === 'term') return 2e6;
      const i = Logos.order.indexOf(kind.replace(/^agent:/, ''));
      return i < 0 ? 1e6 : i;
    };
    return Object.keys(k).filter((kind) => k[kind] > 0).sort((a, b) => pos(a) - pos(b) || a.localeCompare(b)).map((kind) => /** @type {[string, number]} */ ([kind, k[kind]]));
  }
  /** Имя вида: агент — как в CATALOG (не переводится), агент без значка — его номер, обычный терминал — «терминал» на языке программы. @param {string} kind @param {number} n */
  function kindName(kind, n) {
    if (kind === 'term') return plural(n, [I18n.t('projects.terminal', 'терминал'), I18n.t('projects.terminala', 'терминала'), I18n.t('projects.terminalov', 'терминалов')]);
    const g = logoOf(kind);
    return g ? g.title : kind.replace(/^agent:/, '');
  }
  /** Кто запущен в проекте — значки. Обычный терминал — бледный значок >_ (.term): это не агент. Ничего — пусто. @param {string} id */
  function kindsLine(id) {
    const a = kindsOf(id).map(([kind, n]) => {
      const g = kind === 'term' ? null : logoOf(kind);
      const icon = kind === 'term' ? svg('terminal', tc('faint', '#5E6278'), 13) : g ? g.html : svg('bot', tc('muted', '#8D91A5'), 15);
      return `<span class="agi${kind === 'term' ? ' term' : ''}" data-kind="${esc(kind)}" title="${n} ${esc(kindName(kind, n))}"><span class="ag">${icon}</span>${n > 1 ? `<span class="x">×${n}</span>` : ''}</span>`;
    });
    return a.length ? `<div class="agents">${a.join('')}</div>` : '';
  }

  // Состояния терминала (коды демона, t13) — таблица в states.js (общая с окном проекта); здесь склонения слов.
  const { STATES, ORDER } = /** @type {any} */ (window).States;
  const glyph = (/** @type {string} */ k) => `<svg width="12" height="12" viewBox="0 0 12 12">${STATES[k].g}</svg>`;
  /** Состояния проекта: код → число. Незнакомые коды не рисуются — statesLine берёт только коды из STATES. @param {string} id */
  const statesOf = (id) => /** @type {Record<string, number>} */ ((state.states || {})[id] || {});
  /** Сколько терминалов проекта требуют ответа. @param {string} id */
  const needOf = (id) => statesOf(id).waiting || 0;
  /**
   * Состояния словами: «1 требует ответа  2 работают»; short — для плитки, только значок и число (подсказка — словами).
   * Слово — в .w: в узкой строке projects.html его прячет, остаётся значок и число, как на плитке.
   * Ни одного — пусто. @param {string} id @param {boolean} [short]
   */
  function statesLine(id, short) {
    const st = statesOf(id);
    const keys = /** @type {string[]} */ (ORDER).filter((k) => st[k] > 0);
    return keys.map((k) => `<span class="st ${k}" style="color:${STATES[k].color}" title="${st[k]} ${plural(st[k], STATES[k].words)}">${glyph(k)}${st[k]}${short ? '' : `<span class="w"> ${plural(st[k], STATES[k].words)}</span>`}</span>`).join('');
  }

  /** Разговоры проекта «ждут вас» (t1127, plugins/history/app.js): номер проекта → число; плагин «История» выключен или ошибка — пусто. @type {Record<string, number>} */
  let waits = {};
  /** Значок «ждут вас» — тот же вид, что у строки «История» в окне проекта (t1117); ноль — значка нет. @param {string} id */
  function waitBadge(id) {
    const n = waits[id] || 0;
    if (!n) return '';
    const title = I18n.n('history.badgeTitle', n, ['{n} разговор ждёт вашего ответа', '{n} разговора ждут вашего ответа', '{n} разговоров ждут вашего ответа']);
    return `<span class="wn" title="${esc(title)}" style="flex-shrink:0;min-width:16px;height:16px;padding:0 5px;box-sizing:border-box;border-radius:8px;background:#F59E0B;color:#111;`
      + `font-size:10.5px;font-weight:600;line-height:16px;text-align:center">${n > 99 ? '99+' : n}</span>`;
  }

  /** Агент проекта работает (t2155, раздел «Работают»): есть состояние «работает»; состояний ещё нет, а агент запущен — тоже. @param {string} id */
  const runOf = (id) => { const st = statesOf(id); return (st.working || 0) > 0 || (!Object.keys(st).length && (state.agents[id] || 0) > 0); };
  /** Проект в разделе s. Закреплённый проект — только в «Закреплённых», в своей группе его нет (как в ленте). @param {string} s @param {any} p @param {Set<string>} known */
  function secHas(s, p, known) {
    if (s === 'wait') return needOf(p.id) > 0;
    if (s === 'run') return runOf(p.id);
    if (s === 'pin') return !!p.pinned;
    if (s === 'g:' + NO_GROUP) return !p.pinned && !(p.group && known.has(p.group));
    if (s.startsWith('g:')) return !p.pinned && p.group === s.slice(2);
    return true;
  }
  /** Раздел, который виден сейчас: колонки нет или группу удалили — «Все проекты». */
  function secNow() {
    if (!secOn()) return 'all';
    if (/^(wait|run|all|pin)$/.test(sec) || sec === 'g:' + NO_GROUP) return sec;
    return sec.startsWith('g:') && state.groups.some((g) => g.id === sec.slice(2)) ? sec : 'all';
  }
  /** Имя раздела на языке программы. @param {string} s */
  function secLabel(s) {
    if (s === 'wait') return I18n.t('projects.secWait', 'Ждут ответа');
    if (s === 'run') return I18n.t('projects.secRun', 'Работают');
    if (s === 'pin') return I18n.t('projects.zakreplennye', 'Закреплённые');
    if (s === 'g:' + NO_GROUP) return I18n.t('projects.bezGruppy', 'Без группы');
    const g = s.startsWith('g:') ? state.groups.find((x) => x.id === s.slice(2)) : null;
    return g ? g.name : I18n.t('projects.secAll', 'Все проекты');
  }
  /** Фраза пустого раздела: что здесь будет и как это получить. @param {string} s */
  function secEmpty(s) {
    if (s === 'wait') return I18n.t('projects.emptyWait', 'Сейчас ни один агент не ждёт ответа.');
    if (s === 'run') return I18n.t('projects.emptyRun', 'Сейчас ни один агент не работает.');
    if (s === 'pin') return I18n.t('projects.emptyPin', 'Закреплённых проектов нет. Закрепить проект — правый щелчок по нему.');
    return I18n.t('projects.emptyGroup', 'В группе нет проектов. Перетащите сюда проект из «Все проекты».');
  }

  /** Скрытых вкладок проекта (t1238). @param {string} id */
  const bgOf = (id) => (state.bg || {})[id] || 0;
  /** «· 1 в фоне» — скрытые вкладки отдельно от видимых (t1238); нет — пусто. @param {number} b */
  const bgText = (b) => b ? ` · ${b} ${I18n.t('projects.vFone', 'в фоне')}` : '';

  /**
   * Таблица (t2164, экран 3, карта 3): строка проекта в одну линию с колонками «Проект», «Папка», «Ждёт», «Работают», «Готовы», «В фоне», «Агенты».
   * Только виды Kermach и Termius Dark и вид «Список»; в старых оформлениях — прежняя строка row().
   */
  const tableOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '') && state.mode !== 'tiles';
  /**
   * Путь двумя частями: начало (.ph) сжимается с «…», последняя папка (.pt) видна всегда — по ней проекты и различают.
   * Текст .p целиком — прежний путь (его читают пробы и подсказка). @param {string} path
   */
  function pathCell(path) {
    const s = String(path || '');
    const cut = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'), -1) + 1;
    return `<span class="ph">${esc(s.slice(0, cut))}</span><span class="pt">${esc(s.slice(cut))}</span>`;
  }
  /** Заголовки колонок над строками таблицы; порядок и ширины — те же, что у строки (ui-kermach-projects.css). */
  function tableHead() {
    // Слово (.hw) и знак (.hg): в узком списке (t2171) виден знак, слово — в подсказке. Текст ячейки — по-прежнему слово (знак — svg без текста).
    const G = /** @type {Record<string, string>} */ ({ cw: glyph('waiting'), cr: glyph('working'), cd: glyph('done'), cb: svg('eye', tc('muted', '#8D91A5'), 12), ca: svg('bot', tc('muted', '#8D91A5'), 13) });
    const c = (/** @type {string} */ cls, /** @type {string} */ key, /** @type {string} */ ru) => `<span class="c ${cls}" title="${esc(I18n.t(key, ru))}"><span class="hw">${esc(I18n.t(key, ru))}</span><span class="hg">${G[cls]}</span></span>`;
    return `<div class="thead" aria-hidden="true"><div class="tpic"></div><div class="text"><div class="nc">${esc(I18n.t('projects.colProject', 'Проект'))}</div><div class="p">${esc(I18n.t('projects.colFolder', 'Папка'))}</div></div>`
      + `<div class="right">${c('cw', 'projects.colWait', 'Ждёт')}${c('cr', 'projects.colRun', 'Работают')}${c('cd', 'projects.colDone', 'Готовы')}${c('cb', 'projects.colBg', 'В фоне')}${c('ca', 'projects.colAgents', 'Агенты')}</div></div>`;
  }
  /**
   * Строка таблицы. Классы внутри — прежние (.text .n, .p, .right, .states .st, .status, .bg, .agents .agi): по ним сверяют пробы, текст тот же.
   * .states и .status — display: contents, их дети разложены по ячейкам .c: «Ждёт» — требует ответа и ошибка, «Работают», «Готовы» — готов и завершён,
   * «В фоне», «Агенты». Порядок состояний в разметке — прежний ORDER. Пустая ячейка пустая; ничего не запущено — справа пустое место той же ширины (.cols0).
   * @param {any} p
   */
  function trow(p) {
    const n = state.counts[p.id] || 0;
    const st = statesOf(p.id);
    // Число — в своём .k (место одной ширины): числа колонки стоят ровно, какое бы слово ни шло за ними. Текст .st прежний.
    const one = (/** @type {string} */ k) => st[k] > 0 ? `<span class="st ${k}" style="color:${STATES[k].color}" title="${st[k]} ${esc(plural(st[k], STATES[k].words))}">${glyph(k)}<span class="k">${st[k]}</span><span class="w"> ${plural(st[k], STATES[k].words)}</span></span>` : '';
    const cell = (/** @type {string} */ cls, /** @type {string} */ inner, style = '') => inner ? `<span class="c ${cls}"${style ? ` style="${style}"` : ''}>${inner}</span>` : '';
    const b = bgOf(p.id);
    const sl = /** @type {string[]} */ (ORDER).some((k) => st[k] > 0);
    const bgCell = (/** @type {boolean} */ dot) => b ? `<span class="c cb" title="${b} ${esc(I18n.t('projects.vFone', 'в фоне'))}"><span class="bg">${dot ? '<span class="sep"> · </span>' : ''}<span class="k">${b}</span><span class="w"> ${I18n.t('projects.vFone', 'в фоне')}</span></span></span>` : '';
    // Терминалы без состояний — в «Работают» цветом состояния «работает», как соседние строки этой колонки.
    // Два состояния в одной ячейке — класс two (слова прячутся, иначе не влезут); «Работают» без состояний — класс cs.
    const two = (/** @type {string} */ a, /** @type {string} */ b) => st[a] > 0 && st[b] > 0 ? ' two' : '';
    const top = sl ? `<div class="states">${cell('cw' + two('waiting', 'error'), one('waiting') + one('error'))}${cell('cr', one('working'))}${cell('cd' + two('done', 'exited'), one('done') + one('exited'))}${bgCell(true)}</div>`
      : n ? `<div class="status">${cell('cr cs', `<i></i><span class="k">${n}</span><span class="w"> ${I18n.form(n) === 0 ? I18n.t('projects.rabotaet', 'работает') : I18n.t('projects.rabotayut', 'работают')}</span>`, `color:${STATES.working.color}`)}${bgCell(true)}</div>`
        : `<div class="status">${bgCell(false)}</div>`;
    const ag = kindsLine(p.id);
    const right = n || sl || b ? `<div class="right">${top}${ag ? `<span class="c ca">${ag}</span>` : ''}</div>` : '<div class="cols0"></div>';
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    const err = !needOf(p.id) && (st.error || 0) > 0;
    return `<div class="row trow${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${err ? ' err' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}">
      <div class="pic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 16)}</div>
      <div class="text"><div class="nc"><div class="n" title="${esc(p.name)}">${esc(p.name)}</div>${waitBadge(p.id)}</div><div class="p" title="${esc(p.path)}">${pathCell(p.path)}</div></div>${right}</div>`;
  }

  /** @param {any} p */
  function row(p) {
    if (tableOn()) return trow(p);
    const n = state.counts[p.id] || 0;
    // Справа две строчки, как имя и путь слева: сверху состояния, снизу кто запущен (образец t27).
    // Состояний ещё нет (у агента ответа пока не было, обычный терминал, старый главный процесс) — сверху прежнее «N работают».
    const sl = statesLine(p.id);
    const b = bgOf(p.id);
    const bgSpan = b ? `<span class="bg">${bgText(b)}</span>` : '';
    const top = sl ? `<div class="states">${sl}${bgSpan}</div>` : n ? `<div class="status"><i></i>${n} ${I18n.form(n) === 0 ? I18n.t('projects.rabotaet', 'работает') : I18n.t('projects.rabotayut', 'работают')}${bgSpan}</div>`
      : `<div class="status">${bgSpan.replace(' · ', '')}</div>`;
    const status = n || sl || b ? `<div class="right">${top}${kindsLine(p.id)}</div>` : '';
    // Цвет — только вида #rrggbb, иначе серый (так же делает svg()).
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    return `<div class="row${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}">
      <div class="pic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 18)}</div>
      <div class="text"><div class="n">${esc(p.name)}</div><div class="p">${esc(p.path)}</div></div>${waitBadge(p.id)}${status}</div>`;
  }

  /** Плитка: полоса цвета, значок, имя, под именем — кто запущен, внизу — состояния значками. Ничего не запущено — внизу пусто (образец t27). @param {any} p */
  function tile(p) {
    const color = /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : DEFAULT_COLOR;
    if (/^(kermach|termius)$/.test(document.documentElement.dataset.ui || '')) return ktile(p, color);
    return `<div class="tile${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}" style="--c:${color}">
      <div class="top">${projectArt(p, color, 20)}<div class="n">${esc(p.name)}</div>${waitBadge(p.id)}</div><div class="sub">${kindsLine(p.id)}</div>`
      + `<div class="bot">${statesLine(p.id, true)}${bgOf(p.id) ? `<span class="bg" title="${esc(bgText(bgOf(p.id)).slice(3))}">${bgText(bgOf(p.id))}</span>` : ''}</div></div>`;
  }

  /**
   * Плитка нового вида (t2171, экран 3, фрагмент p03 макета): значок проекта на месте цвета, имя, короткий путь (обрезка в середине, полный — в подсказке),
   * ниже одной строкой — кто запущен и состояния значком с числом. Ждёт ответа — рамка цвета «ждёт», ошибка — красная.
   * Классы прежние (.top .n, .sub .agents, .bot .st, .bg, need, kb, fresh, --c): по ним сверяют пробы. @param {any} p @param {string} color
   */
  function ktile(p, color) {
    const err = !needOf(p.id) && (statesOf(p.id).error || 0) > 0;
    const b = bgOf(p.id);
    return `<div class="tile ktile${p.id === fresh ? ' fresh' : ''}${needOf(p.id) ? ' need' : ''}${err ? ' err' : ''}${p.id === kbSel ? ' kb' : ''}" data-id="${esc(p.id)}" title="${esc(p.path)}" style="--c:${color}">
      <div class="top"><div class="tpic"><div class="strip" style="background:${color}"></div>${projectArt(p, color, 16)}</div><div class="n">${esc(p.name)}</div>${waitBadge(p.id)}</div>`
      + `<div class="tpath">${pathCell(p.path)}</div>`
      + `<div class="tline"><div class="sub">${kindsLine(p.id)}</div><div class="bot">${statesLine(p.id, true)}${b ? `<span class="bg" title="${esc(bgText(b).slice(3))}">${bgText(b)}</span>` : ''}</div></div></div>`;
  }

  /** Переключатель в новом виде — две кнопки словами (макет p06); в старых оформлениях — значки. */
  function viewsText() {
    if (!secOn()) return false;
    $('vList').innerHTML = `<span class="vw">${esc(I18n.t('projects.spisok', 'Список'))}</span>`;
    $('vTiles').innerHTML = `<span class="vw">${esc(I18n.t('projects.plitka', 'Плитка'))}</span>`;
    return true;
  }

  // Значки переключателя: три полосы — список, четыре квадрата — плитка. Выбранный — светлее.
  const listIcon = (/** @type {string} */ c) => `<svg width="14" height="14" viewBox="0 0 14 14"><path d="M2 3.5h10M2 7h10M2 10.5h10" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/></svg>`;

  function render() {
    const q = /** @type {HTMLInputElement} */ ($('q')).value.trim().toLowerCase();
    // Раздел левой колонки (t2155). Поиск ищет по всем проектам, какой бы раздел ни был выбран: показана общая лента с группами.
    const sNow = secNow();
    const known0 = new Set(state.groups.map((g) => g.id));
    const inSec = sNow !== 'all' && !q;
    const base = inSec ? state.projects.filter((p) => secHas(sNow, p, known0)) : state.projects;
    const shown = q ? state.projects.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)) : base;
    const total = state.projects.length;
    $('secName').textContent = q || !secOn() ? '' : secLabel(sNow);
    $('total').textContent = q ? I18n.t('projects.naydenoIz', 'найдено {length} из {total}', { length: shown.length, total: total }) : `${base.length} ${plural(base.length, [I18n.t('projects.proekt', 'проект'), I18n.t('projects.proekta', 'проекта'), I18n.t('projects.proektov', 'проектов')])}`;
    // Рядом — сколько всего агентов (образец t27: «32 проекта · 15 агентов»). Отдельным элементом: #total сверяют проверки.
    const ag = base.reduce((s, p) => s + (state.agents[p.id] || 0), 0);
    $('allAgents').textContent = q ? '' : `· ${ag} ${plural(ag, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}`
      + bgText(q ? 0 : base.reduce((s, p) => s + bgOf(p.id), 0));
    // И сколько всего требуют ответа (образец t27) — тоже отдельным элементом: #allAgents сверяют проверки.
    const need = base.reduce((s, p) => s + needOf(p.id), 0);
    $('allNeed').innerHTML = q || !need ? '' : `· ${glyph('waiting')}${need} ${plural(need, STATES.waiting.words)}`;
    // Сверху «Закреплённые» — закреплённый проект только здесь, в своей группе не повторяется.
    // Дальше группы заголовками в порядке файла (сначала порядок Орки, дальше его меняют «Выше» и «Ниже», t774); проекты без группы — в конце, под «Без группы».
    // Пустая группа видна: только что созданную надо видеть, чтобы перетащить в неё проект. При поиске пустых блоков нет; пустые «Закреплённые» и «Без группы» не видны никогда.
    // Внутри блока — недавно открытые выше; ни разу не открытые — после них, в порядке файла (ручной порядок Орки).
    // Свёрнутая группа — одна строка заголовка со сводкой. При поиске найденное видно и в свёрнутых группах:
    // искали — значит хотят увидеть; стрелки на время поиска не работают, свёрнутое запомнено как было.
    const known = new Set(state.groups.map((g) => g.id));
    const rest = shown.filter((p) => !p.pinned);
    // Порядок «недавние выше» — по снимку openedAt (t2168): открытие проекта не двигает строки, пока человек работает в окне.
    // Проект, которого в снимке нет (первый список, только что добавленный), входит в снимок с тем временем, с каким его увидели.
    const snap = sortAt || (sortAt = new Map());
    for (const p of state.projects) if (!snap.has(p.id)) snap.set(p.id, p.openedAt || '');
    const at = (/** @type {any} */ p) => /** @type {string} */ (snap.get(p.id));
    const recent = (/** @type {any[]} */ items) => [...items].sort((a, b) => at(b).localeCompare(at(a)));
    const shutKeys = new Set(state.collapsed);
    // Плитка — те же блоки, порядок, сворачивание и поиск, другая только карточка проекта.
    const tiles = state.mode === 'tiles';
    const parts = [{ key: '', name: I18n.t('projects.zakreplennye', 'Закреплённые'), items: shown.filter((p) => p.pinned) },
      ...state.groups.map((g) => ({ key: g.id, name: g.name, items: rest.filter((p) => p.group === g.id) })),
      { key: NO_GROUP, name: I18n.t('projects.bezGruppy', 'Без группы'), items: rest.filter((p) => !p.group || !known.has(p.group)) }]
      .filter((g) => g.items.length || (!q && g.key && g.key !== NO_GROUP));
    // Каскад появления блоков (k-in, шаг 40 мс) — только при первом показе и только в видном окне: render() идёт на каждый ответ агента,
    // список «вспыхивал» бы; в скрытом окне проверок анимация стоит, и блоки остались бы прозрачными на снимке (t664).
    // Окно показывается по ready-to-show (projects-window.js), первый список может прийти ещё в скрытое — тогда каскад у первого списка в видном окне.
    const cascade = !shownOnce && document.visibilityState === 'visible';
    if (cascade) shownOnce = true;
    // Раздел, кроме «Все проекты», — одна карточка строк без заголовка группы; пусто — фраза. Проектов нет совсем — первый запуск, как раньше.
    const secItems = inSec ? recent(shown) : [];
    const html = !total ? '' : inSec ? (secItems.length ? `<div class="gcard sec">${tiles ? `<div class="tiles">${secItems.map(tile).join('')}</div>` : secItems.map(row).join('')}</div>`
      : emptyBox(`<div class="secEmpty">${esc(secEmpty(sNow))}</div>`, `<button class="bbtn eact" data-go="all">${esc(secLabel('all'))}</button>`)) : parts.map((g, i) => {
      const shut = !q && !!g.key && shutKeys.has(g.key);
      // Свёрнутая группа, где кто-то требует ответа, выделена так же, как строка: проект внутри не видно, а ждать он не должен.
      const need = shut && g.items.some((p) => needOf(p.id));
      const head = `<div class="group${shut ? ' shut' : ''}${need ? ' need' : ''}${g.key && g.key === turned ? ' turn' : ''}"${g.key ? ` data-key="${esc(g.key)}"` : ''}${g.key && !q ? ` title="${shut ? I18n.t('common.maximize', 'Развернуть') : I18n.t('common.minimize', 'Свернуть')}"` : ''}>`
        + `${g.key ? chevron() : svg('pin', tc('muted', '#8D91A5'), 12)}<span class="gn">${esc(g.name)}</span>${shut ? summary(g.items) : `<span class="gc">${g.items.length}</span>`}</div>`;
      // Блок — обёртка .gcard: в новом виде карточка, в старых темах её нет (display: contents). Заголовок — первым в ней: t164-pin ищет блок строки через previousElementSibling.
      const open = `<div class="gcard${cascade ? ' k-in' : ''}"${cascade ? ` style="animation-delay:${i * 40}ms"` : ''}>`;
      if (shut) return `${open}${head}</div>`;
      if (!g.items.length) return `${open}${head}<div class="gempty">${I18n.t('projects.peretaschiteSyudaProekt', 'Перетащите сюда проект')}</div></div>`;
      const items = recent(g.items);
      return open + head + (tiles ? `<div class="tiles">${items.map(tile).join('')}</div>` : items.map(row).join('')) + '</div>';
    }).join('');
    turned = '';
    // Заголовки колонок таблицы (t2164) — над всеми строками, вне карточек групп: пробы ищут блок строки через previousElementSibling.
    const head = html && !tiles && tableOn() && /class="row /.test(html) ? tableHead() : '';
    // Класс, а не :has в стилях: :has заставляет перепроверять стили при каждой правке страницы (t2163).
    $('list').classList.toggle('tbl', !!head);
    // Поиск без находок (t2171): в новом виде — фраза и «Стереть поиск»; текст #empty прежний (его сверяет step3-6).
    const none = `<div id="empty">${I18n.t('projects.nichegoNeNaydeno', 'Ничего не найдено')}</div>`;
    $('list').innerHTML = html ? head + html : (total ? (secOn() ? emptyBox(none, `<button id="emptyClear" class="bbtn">${esc(I18n.t('projects.emptyClear', 'Стереть поиск'))}</button>`) : none) : firstRun());
    const ec = $('emptyClear');
    if (ec) ec.onclick = () => { /** @type {HTMLInputElement} */ ($('q')).value = ''; kbSel = ''; render(); $('q').focus(); };
    for (const b of /** @type {NodeListOf<HTMLElement>} */ ($('list').querySelectorAll('.eact[data-go]'))) b.onclick = () => choose(/** @type {string} */ (b.dataset.go));
    const ea = $('emptyAdd'), eo = $('emptyOrca');
    if (ea) ea.onclick = () => $('add').click();
    if (eo) eo.onclick = fromOrca;
    // Кнопка — по незакреплённым блокам, где есть проекты: свёрнуты все — «Развернуть все», иначе «Свернуть незакреплённые».
    const keys = parts.filter((g) => g.key).map((g) => g.key);
    const allShut = keys.length > 0 && keys.every((k) => shutKeys.has(k));
    const fold = /** @type {HTMLButtonElement} */ ($('fold'));
    fold.innerHTML = `${foldIcon(!allShut)}<span>${allShut ? I18n.t('projects.razvernutVse', 'Развернуть все') : I18n.t('projects.svernutNezakreplennye', 'Свернуть незакреплённые')}</span>`;
    // Что сделает щелчок — флагом на кнопке, а не по надписи: надпись на языке программы (t731).
    fold.dataset.allShut = allShut ? '1' : '';
    fold.disabled = !!q || !keys.length;
    fold.title = q ? I18n.t('projects.pokaIdetPoiskGruppy', 'Пока идёт поиск, группы не сворачиваются') : '';
    // Сворачивать есть что только в «Все проекты» (t2155).
    fold.hidden = sNow !== 'all';
    if (!viewsText()) {
      $('vList').innerHTML = listIcon(tiles ? tc('muted', '#8D91A5') : tc('text', '#C9D0DC'));
      $('vTiles').innerHTML = svg('grid', tiles ? tc('text', '#C9D0DC') : tc('muted', '#8D91A5'), 14);
    }
    $('list').classList.toggle('tl', tiles && secOn());
    $('secBtn').innerHTML = svg('sidebar', tc('text', '#C9D0DC'), 14);
    $('vList').classList.toggle('on', !tiles);
    $('vTiles').classList.toggle('on', tiles);
    renderSide();
  }

  /**
   * Левая колонка (t2155): «Ждут ответа», «Работают», черта, «Все проекты», «Закреплённые», группы по порядку, «Без группы»; у каждого число проектов.
   * Числа — по всем проектам, поиск их не меняет. Пока идёт поиск, выбранный раздел не подсвечен: лента показывает находки по всем проектам,
   * а подсветка сказала бы, что раздел сменился. Раздел запомнен и вернётся, когда поиск сотрут.
   * Пустые «Закреплённые» и «Без группы» не видны, как в ленте, — кроме выбранного. «+ Новая группа» (#newGroup) переезжает вниз колонки.
   */
  // Уже 900 px (t2171) колонка за кнопкой, а «Новая группа» — в строке счёта, на виду, как раньше.
  function placeNewGroup() {
    const ng = $('newGroup');
    if (!secOn() || !wideMq.matches) { if (ng.parentElement !== $('count')) $('fold').before(ng); }
    else if (ng.parentElement !== $('secs')) $('secs').appendChild(ng);
  }
  function renderSide() {
    placeNewGroup();
    if (!secOn()) return;
    const box = $('secList');
    const focused = /** @type {HTMLElement | null} */ (document.activeElement && box.contains(document.activeElement) ? document.activeElement.closest('.si') : null);
    const keepFocus = focused ? focused.dataset.sec : '';
    const q = searching();
    const cur = secNow();
    const known = new Set(state.groups.map((g) => g.id));
    const of = (/** @type {string} */ s) => state.projects.filter((p) => secHas(s, p, known));
    const agOf = (/** @type {any[]} */ items) => items.reduce((n, p) => n + (state.agents[p.id] || 0), 0);
    const agWord = (/** @type {number} */ n) => `${n} ${plural(n, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}`;
    const tabTo = q ? 'all' : cur;
    /** @param {string} key @param {string} icon @param {string} name @param {any[]} items @param {{ cls?: string, gid?: string, drop?: boolean, more?: boolean, dot?: boolean }} [o] */
    const item = (key, icon, name, items, o = {}) => {
      const on = !q && key === cur;
      const title = o.gid || key === 'g:' + NO_GROUP || key === 'pin' ? `${name} · ${agWord(agOf(items))}` : name;
      return `<div class="si${o.cls ? ' ' + o.cls : ''}${on ? ' on' : ''}" role="option" aria-selected="${on}" tabindex="${key === tabTo ? 0 : -1}" data-sec="${esc(key)}"`
        + `${o.gid ? ` data-gid="${esc(o.gid)}"` : ''}${o.drop ? ' data-drop="1"' : ''} title="${esc(title)}">`
        + `<span class="ic">${icon}</span><span class="nm">${esc(name)}</span>${o.dot ? '<i class="nd"></i>' : ''}<span class="cn">${items.length}</span>`
        + `${o.more ? `<span class="more" role="button" title="${esc(I18n.t('projects.secMore', 'Меню группы'))}">⋯</span>` : ''}</div>`;
    };
    const parts = [
      item('wait', glyph('waiting'), secLabel('wait'), of('wait'), { cls: 'wait' }),
      item('run', glyph('working'), secLabel('run'), of('run')),
      '<div class="sep" role="separator"></div>',
      item('all', svg('layers', tc('muted', '#8D91A5'), 14), secLabel('all'), state.projects),
    ];
    const pins = of('pin');
    if (pins.length || cur === 'pin') parts.push(item('pin', svg('pin', tc('muted', '#8D91A5'), 14), secLabel('pin'), pins));
    for (const g of state.groups) {
      const items = of('g:' + g.id);
      parts.push(item('g:' + g.id, svg('folder', tc('muted', '#8D91A5'), 14), g.name, items, { cls: 'grp', gid: g.id, drop: true, more: true, dot: items.some((p) => needOf(p.id)) }));
    }
    const none = of('g:' + NO_GROUP);
    if (none.length || cur === 'g:' + NO_GROUP) parts.push(item('g:' + NO_GROUP, svg('folder', tc('faint', '#5E6278'), 14), secLabel('g:' + NO_GROUP), none, { drop: true }));
    box.innerHTML = parts.join('');
    if (keepFocus) /** @type {HTMLElement | null} */ (box.querySelector(`.si[data-sec="${CSS.escape(keepFocus)}"]`))?.focus();
  }

  /** Добавили или создали проект — он должен быть виден (t2155): выбранный раздел, кроме «Все проекты», его может не показать. */
  function toAll() {
    if (sec === 'all') return;
    sec = 'all';
    t.projects.setSection('all').catch(() => null);
  }
  /** Выбрать раздел и запомнить. Выбор во время поиска стирает поиск: человек ушёл из находок в раздел. @param {string} s */
  async function choose(s) {
    const qi = /** @type {HTMLInputElement} */ ($('q'));
    if (s === sec && !qi.value) return;
    qi.value = '';
    sec = s;
    kbSel = '';
    render();
    $('list').scrollTop = 0;
    const r = await t.projects.setSection(s).catch(() => null);
    if (r && r.error) showError(r.error);
  }

  /** Сводка свёрнутой группы: «16 проектов · 4 агента», и если есть — «1 требует ответа». Агенты — живые Claude, Codex и агенты из системы (t330). @param {any[]} items */
  function summary(items) {
    const ag = items.reduce((s, p) => s + (state.agents[p.id] || 0), 0);
    const need = items.reduce((s, p) => s + needOf(p.id), 0);
    // Число требующих ответа — отдельным элементом .need: текст .sum сверяют проверки t28.
    return `<span class="sum">${items.length} ${plural(items.length, [I18n.t('projects.proekt', 'проект'), I18n.t('projects.proekta', 'проекта'), I18n.t('projects.proektov', 'проектов')])} · ${ag} ${plural(ag, [I18n.t('projects.agent', 'агент'), I18n.t('projects.agenta', 'агента'), I18n.t('projects.agentov', 'агентов')])}</span>`
      + (need ? `<span class="need">${glyph('waiting')}${need} ${plural(need, STATES.waiting.words)}</span>` : '');
  }

  /** Идёт поиск: в поле есть текст (как q в render). */
  const searching = () => !!(/** @type {HTMLInputElement} */ ($('q')).value.trim());
  /** Свернуть или развернуть группы и запомнить. @param {string[]} keys @param {boolean} shut */
  async function collapse(keys, shut) {
    const r = await t.projects.collapse(keys, shut);
    if (r.error) return showError(r.error);
    state.collapsed = r.collapsed;
    // Одна группа (щелчок по заголовку) — её стрелка поворачивается анимацией: список рисуется заново, transition не сыграет.
    turned = keys.length === 1 ? keys[0] : '';
    render();
  }

  /** Переключить вид и запомнить. @param {'list' | 'tiles'} mode */
  async function setMode(mode) {
    if (state.mode === mode) return;
    const r = await t.projects.setMode(mode);
    if (r.error) return showError(r.error);
    state.mode = r.mode;
    render();
  }

  // Номер запроса списка: ответ старее уже показанного не рисуется — прямой refresh() и отложенный могут вернуться не по порядку.
  let asked = 0, applied = 0;
  // Сменили схему (t185): значки и список — заново в её цветах; до первого списка рисовать нечего.
  if (/** @type {any} */ (window).Theme) /** @type {any} */ (window).Theme.onChange(() => { topIcons(); if (applied) render(); });
  // Пустой список — первый запуск (t1266): что такое проект, «Добавить папку», где руководство; есть Орка — перенос её проектов кнопкой.
  // Чистая папка данных Орку сама не читает (t1206), поэтому перенос только по просьбе.
  let orcaHas = false;
  t.projects.orcaHas().then((/** @type {boolean} */ v) => { orcaHas = v === true; if (!state.projects.length) render(); }, () => {});
  /** Пустое место по образцу EmptyState (t2171): знак пустого места, фраза, одна кнопка — что сделать. @param {string} text разметка фразы @param {string} action разметка кнопки */
  const emptyBox = (text, action) => `<div class="emptyBox"><div class="epic"></div>${text}${action}</div>`;
  const firstRun = () => `<div id="empty" class="first"><div class="epic"></div>`
    + `<div class="ask">${I18n.t('projects.firstTitle', 'Проектов пока нет')}</div>`
    + `<p>${I18n.t('projects.firstWhat', 'Проект — это папка на диске. В его окне терминалы и агенты (Claude Code, Codex) работают в этой папке, а вкладки сохраняются до следующего раза.')}</p>`
    + `<div class="btns"><button id="emptyAdd" class="bbtn">${I18n.t('projects.dobavitPapku', 'Добавить папку')}</button>`
    + (orcaHas ? `<button id="emptyOrca" class="bbtn">${I18n.t('projects.orcaImport', 'Перенести проекты из Орки')}</button>` : '') + `</div>`
    + `<p class="guide">${I18n.t('projects.firstGuide', 'Подробнее — в руководстве, глава «Проекты». Руководство лежит рядом с установщиком Kermach.')}</p></div>`;
  async function fromOrca() {
    showError('');
    const r = await t.projects.orcaImport();
    if (r.error) return showError(r.error);
    await refresh();
  }

  async function refresh() {
    const my = ++asked;
    const s = await t.projects.list();
    if (my < applied) return;
    applied = my;
    state = s;
    if (!secLoaded) { secLoaded = true; if (typeof s.section === 'string') sec = s.section; }
    if (dragId) renderLater = true; else render();
  }

  // События демона (смена темы терминала, открыт, закрыт) идут пачками — на каждое весь список не перерисовывается (t63).
  // Не чаще раза в GAP мс и не раньше, чем вернулся прошлый запрос. Первое событие после тишины — сразу, последнее в пачке
  // не теряется: запрос уходит после него и видит итог. Так Орка обновляет список проектов (runtime-project-refresh-scheduler, 250 мс).
  const GAP = 250;
  let busy = false, again = false, lastAt = 0;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let timer = 0;
  function refreshSoon() {
    if (busy) { again = true; return; }
    if (timer) return;
    timer = setTimeout(async () => {
      timer = 0;
      busy = true;
      lastAt = Date.now();
      try { await refresh(); } finally {
        busy = false;
        if (again) { again = false; refreshSoon(); }
      }
    }, Math.max(0, lastAt + GAP - Date.now()));
  }

  // Значки «ждут вас» (t1127): журнал дописан или отметка — history:changed; вкладка ждёт или работает — событие демона (refreshSoon).
  // Не чаще раза в WAITS_MS: главная часть пролистывает базу всех разговоров. Ответ пришёл — перерисовать, если числа изменились.
  const WAITS_MS = 1500;
  let waitsBusy = false, waitsAgain = false;
  /** @type {ReturnType<typeof setTimeout> | 0} */ let waitsTimer = 0;
  async function loadWaits(fresh = false) {
    if (waitsBusy) { waitsAgain = true; return; }
    waitsBusy = true;
    const r = await t.history.waits(fresh).catch(() => null);
    waitsBusy = false;
    const next = r && r.counts && typeof r.counts === 'object' ? r.counts : {};
    if (JSON.stringify(next) !== JSON.stringify(waits)) { waits = next; if (applied && !dragId) render(); }
    if (waitsAgain) { waitsAgain = false; waitsSoon(); }
  }
  function waitsSoon(fresh = false) {
    if (waitsTimer) return;
    waitsTimer = setTimeout(() => { waitsTimer = 0; loadWaits(fresh); }, WAITS_MS);
  }

  /** @param {string} msg */
  // В новом виде (t2171, образец Notice) — плашка со знаком ✕ и крестиком «Закрыть»; текст #error — само сообщение, крестик без текста (по тексту сверяют пробы).
  const showError = (msg) => {
    const e = $('error');
    e.textContent = msg;
    e.style.display = msg ? (secOn() ? 'flex' : 'block') : 'none';
    if (!msg) return;
    const x = document.createElement('button');
    x.id = 'errorX';
    x.title = I18n.t('common.close', 'Закрыть');
    x.innerHTML = svg('close', tc('muted', '#8D91A5'), 12);
    x.onclick = () => showError('');
    e.appendChild(x);
  };

  // Фокус в поиск сразу, кодом. Атрибут autofocus Chromium применяет только на ближайшем кадре: окошко, открытое раньше,
  // уже держит фокус, и в консоли «Autofocus processing was blocked» (t897).
  $('q').focus();
  $('q').addEventListener('input', () => { kbSel = ''; render(); });
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Escape') { /** @type {HTMLInputElement} */ ($('q')).value = ''; kbSel = ''; render(); } });
  // Стрелки и Enter (d116): фокус остаётся в поиске — можно дописывать запрос. Стрелка вниз из поиска — первый найденный проект,
  // вверх и вниз — соседняя строка (в плитке — плитка ниже или выше, ближайшая по горизонтали), в плитке ← → — соседняя плитка.
  // Вверх с первого — выделение снято, снова поиск. Enter — открыть выделенный. Открыто окошко (меню, настройки) — клавиши его.
  document.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.querySelector('.dlg, .dlg-menu') || drag) return;
    const tgt = /** @type {HTMLElement} */ (e.target);
    if (tgt !== document.body && tgt !== $('q') && !$('list').contains(tgt)) return;
    const items = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#list .row, #list .tile')]);
    const i = items.findIndex((el) => el.dataset.id === kbSel);
    if (e.key === 'Enter') {
      if (i < 0) return;
      e.preventDefault();
      t.projects.open(kbSel);
      return;
    }
    const tiles = state.mode === 'tiles';
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (!tiles || i < 0)) return;
    e.preventDefault();
    if (!items.length) return;
    /** @type {HTMLElement | null} */
    let next = null;
    if (i < 0) next = e.key === 'ArrowDown' ? items[0] : null;
    else if (e.key === 'ArrowLeft') next = items[i - 1] || items[i];
    else if (e.key === 'ArrowRight') next = items[i + 1] || items[i];
    else {
      // Ближайший ряд ниже или выше; в нём — элемент, ближайший по середине. Для списка это просто соседняя строка.
      const cur = items[i].getBoundingClientRect();
      const mid = cur.left + cur.width / 2;
      const down = e.key === 'ArrowDown';
      const rowOf = items.filter((el) => { const r = el.getBoundingClientRect(); return down ? r.top >= cur.bottom - 1 : r.bottom <= cur.top + 1; });
      if (rowOf.length) {
        const edge = down ? Math.min(...rowOf.map((el) => el.getBoundingClientRect().top)) : Math.max(...rowOf.map((el) => el.getBoundingClientRect().top));
        const line = rowOf.filter((el) => Math.abs(el.getBoundingClientRect().top - edge) < 2);
        next = line.reduce((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.abs(rb.left + rb.width / 2 - mid) < Math.abs(ra.left + ra.width / 2 - mid) ? b : a; });
      } else next = down ? items[i] : null;
    }
    for (const el of items) el.classList.remove('kb');
    kbSel = next ? /** @type {string} */ (next.dataset.id) : '';
    if (next) { next.classList.add('kb'); next.scrollIntoView({ block: 'nearest' }); }
    $('q').focus();
  });
  // Ctrl K (на macOS Cmd K) — в поиск, текст выделен (t679). Открыто окошко (настройки, меню, вопрос) — клавиша его, не поиска.
  const mac = /** @type {any} */ (window).Keys.mac;
  $('qKbd').textContent = mac ? '⌘K' : 'Ctrl K';
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyK' || e.shiftKey || !/** @type {any} */ (window).Keys.mod(e, mac) || document.querySelector('.dlg, .dlg-menu')) return;
    e.preventDefault();
    const q = /** @type {HTMLInputElement} */ ($('q'));
    q.focus();
    q.select();
  });
  // Кнопка «Автоматизации N» (t252): окно автоматизаций; число — свои автоматизации, зелёное — есть прогон, который не открывали.
  // Плагин выключен в «Настройках» — кнопки нет, задачи Планировщика остаются. Подпись — кодом: разметку, которую меняет JS, data-i18n не переводит (t287).
  $('autos').onclick = () => t.auto.open({});
  // Кнопка «Дашборд» (t1402): окно карты закреплённых проектов (main\dashboard-window.js). Моста нет — кнопки нет.
  $('dash').hidden = !(t.dashboard && t.dashboard.open);
  $('dash').onclick = () => t.dashboard.open();
  const autosText = () => {
    $('autosName').textContent = I18n.t('auto.name', 'Автоматизации');
    $('autos').title = I18n.t('auto.buttonTitle', 'Задания для агента по расписанию');
  };
  const autos = async () => {
    const s = await t.auto.summary('');
    $('autos').hidden = !s || !!s.error || !!s.off;
    if (!s || s.error || s.off) return void fitSoon();
    $('autosN').textContent = String(s.n);
    $('autosN').classList.toggle('new', !!s.unseen);
    fitSoon();
  };
  autosText();
  autos();
  // Шапка в одну строку (t2153, экран 3): только виды Kermach и Termius Dark; в старых оформлениях шапка прежняя.
  const frameOn = () => /^(kermach|termius)$/.test(document.documentElement.dataset.ui || '');
  // Что не поместилось, прячется по одному: «Kermach», «Проекты» (окно уже открыто), потом разделы — в меню «⋯», редкие первыми.
  // Поиск не уже 160 px (стиль), подсказка «Ctrl K» — пока поиску хватает места. Слова разной длины, поэтому ширина меряется, а не задана числом.
  const FOLD = ['autos', 'settings', 'navTasks', 'dash'];
  const bar = $('bar');
  function fit() {
    const all = ['navProjects', ...FOLD];
    document.body.classList.remove('nobrand');
    bar.classList.remove('nokbd');
    for (const id of all) $(id).classList.remove('away');
    $('navMore').hidden = true;
    if (!frameOn()) return;
    const over = () => bar.scrollWidth > bar.clientWidth;
    // Подсказка сжатию поиска не мешает, но текст в поле важнее: ей место от 240 px.
    if (over()) document.body.classList.add('nobrand');
    if (over()) $('navProjects').classList.add('away');
    for (const id of FOLD) {
      if (!over()) break;
      if ($(id).hidden) continue;
      $('navMore').hidden = false;
      $(id).classList.add('away');
    }
    $('navMore').classList.toggle('new', $('autos').classList.contains('away') && $('autosN').classList.contains('new'));
    bar.classList.toggle('nokbd', $('search').clientWidth < 240);
  }
  // Таймер, а не кадр: в скрытом окне кадров нет (d1052).
  /** @type {ReturnType<typeof setTimeout> | 0} */ let fitTimer = 0;
  const fitSoon = () => { if (!fitTimer) fitTimer = setTimeout(() => { fitTimer = 0; fit(); }, 0); };
  const headText = () => {
    /** @type {HTMLInputElement} */ ($('q')).placeholder = frameOn() ? I18n.t('projects.findHint', 'Найти проект или путь…') : I18n.t('projects.poiskPoImeniIli', 'Поиск по имени или пути');
    $('addMenuName').textContent = I18n.t('projects.addMenu', '+ Проект');
    $('navMore').title = I18n.t('projects.navMore', 'Остальные разделы');
    $('navTasks').title = I18n.t('projects.tasksTitle', 'Дела всех проектов: число — на сегодня и просроченные');
    fitSoon();
  };
  $('addMenu').onclick = async () => {
    const r = $('addMenu').getBoundingClientRect();
    const id = await D.menu(r.left, r.bottom + 4, [
      { id: 'new', label: I18n.t('projects.newProject', 'Новый проект'), icon: 'plus' },
      { id: 'add', label: I18n.t('projects.dobavitPapku', 'Добавить папку'), icon: 'folder' },
    ]);
    if (id === 'new') newBtn.click();
    if (id === 'add') $('add').click();
  };
  $('navMore').onclick = async () => {
    const r = $('navMore').getBoundingClientRect();
    const label = (/** @type {string} */ id) => {
      const n = id === 'autos' ? $('autosN').textContent : id === 'navTasks' ? ($('navTasksN').textContent || '').replace(/\D/g, '') : '';
      return ($(id).querySelector('.lbl')?.textContent || '') + (n ? ' · ' + n : '');
    };
    const ids = ['dash', 'navTasks', 'autos', 'settings'].filter((id) => !$(id).hidden && $(id).classList.contains('away'));
    const id = await D.menu(r.left, r.bottom + 4, ids.map((x) => ({ id: x, label: label(x) })));
    if (id) $(id).click();
  };
  // «Дела · N»: число — как у строки окна проекта, но по всем проектам. Главный процесс читает файлы дел, поэтому не чаще раза в 30 с и не в свёрнутом окне.
  $('navTasks').onclick = async () => {
    showError('');
    const r = await t.tasks.open();
    if (r && r.error) showError(r.error);
  };
  const tasks = async () => {
    if (!t.tasks) return;
    const s = await t.tasks.summary().catch(() => null);
    $('navTasks').hidden = !!(s && s.off);
    if (s && !s.off && !s.error) $('navTasksN').textContent = s.n ? ' · ' + s.n : '';
    fitSoon();
  };
  headText();
  tasks();
  setInterval(() => { if (!document.hidden) tasks(); }, 30000);
  window.addEventListener('focus', () => tasks());
  // Новый порядок «недавние выше» (t2168) — когда окно снова вышло вперёд после другого окна (клавишами, панелью задач),
  // и полсекунды после этого мышью в окне не нажимали. Окно вывели вперёд щелчком — порядок не меняется: щелчок шёл в строку,
  // и она не должна уехать из-под курсора. Окно скрыто или свёрнуто — порядок обновляется сразу: его никто не видит.
  const RESORT_QUIET = 500;
  let mouseDown = false, lastPress = 0;
  /** @type {ReturnType<typeof setTimeout> | 0} */
  let resortTimer = 0;
  const resortNow = () => {
    if (resortTimer) clearTimeout(resortTimer);
    resortTimer = 0;
    if (!sortAt) return;
    sortAt = null;
    if (dragId) renderLater = true; else render();
  };
  window.addEventListener('pointerdown', () => { mouseDown = true; lastPress = Date.now(); if (resortTimer) clearTimeout(resortTimer); resortTimer = 0; }, true);
  window.addEventListener('pointerup', () => { mouseDown = false; lastPress = Date.now(); }, true);
  window.addEventListener('focus', () => {
    if (!sortAt || mouseDown || Date.now() - lastPress < RESORT_QUIET) return;
    if (resortTimer) clearTimeout(resortTimer);
    resortTimer = setTimeout(() => { resortTimer = 0; if (!mouseDown && Date.now() - lastPress >= RESORT_QUIET) resortNow(); }, RESORT_QUIET);
  });
  window.addEventListener('blur', () => { mouseDown = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) resortNow(); });
  t.settings.onChanged(tasks);
  window.addEventListener('resize', fitSoon);
  new ResizeObserver(fitSoon).observe(bar);
  new MutationObserver(() => { headText(); if (applied) render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui'] });
  // Окно стало шире или уже 900 px — колонка появляется или прячется (t2155), список — по видимому разделу.
  // Событие change от matchMedia в скрытом окне приходит только с кадром (t2171: «Новая группа» оставалась в строке счёта), поэтому та же проверка — и по resize.
  let lastWide = wideMq.matches;
  const onWide = () => { if (wideMq.matches === lastWide) return; lastWide = wideMq.matches; secsOpen(false); if (applied) render(); else placeNewGroup(); };
  wideMq.addEventListener('change', onWide);
  window.addEventListener('resize', onWide);
  I18n.onChange(() => setTimeout(headText, 0));
  t.auto.onChanged(autos);
  t.settings.onChanged(autos);
  I18n.onChange(autosText);
  $('add').onclick = async () => {
    showError('');
    const dir = await t.projects.pickFolder();
    if (!dir) return;
    const r = await t.projects.add(dir);
    if (r.error) return showError(r.error);
    fresh = r.project.id;
    toAll();
    /** @type {HTMLInputElement} */ ($('q')).value = '';
    // Блок, куда встал проект, свёрнут — развернуть, иначе добавленного не видно.
    const known = state.groups.some((g) => g.id === r.project.group);
    const key = r.project.pinned ? '' : known ? r.project.group : NO_GROUP;
    if (key && state.collapsed.includes(key)) await t.projects.collapse([key], false);
    await refresh();
    document.querySelector(`#list [data-id="${fresh}"]`)?.scrollIntoView({ block: 'nearest' });
    // Только что добавленной папке — сразу «Цвет, значок и имя» (d150): раньше цвет и значок были спрятаны в правый щелчок, имя не менялось.
    // Отмена — проект остаётся с именем папки и серым цветом. Папка уже была в списке — окна нет.
    if (!r.added) return;
    const p = r.project;
    const look = await D.colorIcon({ name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image || '', rename: true });
    if (!look) return;
    const u = await t.projects.update(p.id, look);
    if (u.error) return showError(u.error);
    await refresh();
  };
  // «Новый проект» (t1174, ГИТ-устройство.md (г), макет spikes\t1165-git-design new-*.png): кнопка перед «Добавить папку».
  // Вариант плиткой, название, папка (по умолчанию <папка новых проектов>\<название>, пока её не правили руками), галочка истории.
  // Окно — своя разметка на классах dlg-back / dlg / .field / .btns: темы оформляют её, как окна dialogs.js.
  const newBtn = document.createElement('button');
  newBtn.id = 'newProj';
  newBtn.className = 'bbtn';
  newBtn.innerHTML = '<span id="newIcon"></span><span id="newName"></span>';
  $('add').before(newBtn);
  const newText = () => {
    $('newIcon').innerHTML = svg('plus', tc('accent', '#21B568'), 14);
    $('newName').textContent = I18n.t('projects.newProject', 'Новый проект');
  };
  newText();
  I18n.onChange(newText);
  const npStyle = document.createElement('style');
  npStyle.textContent = `
    .dlg.np .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .dlg.np .tl { display: flex; gap: 10px; padding: 10px 12px; border: 1px solid rgba(var(--muted-rgb),.22); border-radius: 8px; background: var(--hover); cursor: default; }
    .dlg.np .tl.on { border-color: var(--focus); box-shadow: 0 0 0 1px var(--focus); }
    .dlg.np .tl .ti { width: 30px; height: 30px; border-radius: 7px; display: grid; place-items: center; flex: none; }
    .dlg.np .tl b { display: block; font-weight: 600; }
    .dlg.np .tl span.d { font-size: 12px; color: var(--muted); }
    .dlg.np .lead { color: var(--muted); }
    .dlg.np .fl { display: flex; flex-direction: column; gap: 4px; }
    .dlg.np .fl .cap { font-size: 12px; color: var(--muted); }
    .dlg.np .field { flex: none; height: 34px; box-sizing: border-box; }
    .dlg.np .row2 { display: flex; gap: 6px; }
    .dlg.np .row2 .field { flex: 1; }
    .dlg.np .pick { width: 34px; display: grid; place-items: center; border: 1px solid rgba(var(--muted-rgb),.18); border-radius: 4px; background: var(--hover); cursor: default; }
    .dlg.np .err { color: var(--danger); font-size: 12px; min-height: 0; }
    .dlg.np .err:empty { display: none; }
    .dlg.np .chk { display: flex; gap: 9px; align-items: flex-start; }
    .dlg.np .chk input { width: 16px; height: 16px; margin: 1px 0 0; accent-color: var(--button, var(--accent)); flex: none; }
    .dlg.np .hint { font-size: 12px; color: var(--muted); }`;
  document.head.appendChild(npStyle);
  newBtn.onclick = async () => {
    showError('');
    if (document.querySelector('.dlg')) return;
    const r = await t.projects.presets();
    if (!r || r.error) return showError((r && r.error) || I18n.t('projects.noPresets', 'нет вариантов'));
    /** @type {{ name: string, desc: string, icon: string, color: string, git: boolean, files: number }[]} */
    const list = r.presets;
    const sep = /^[a-zA-Z]:\\|\\\\/.test(r.base) ? '\\' : '/';
    let sel = list[0];
    let dirTouched = false;
    const tl = (/** @type {typeof sel} */ p, /** @type {number} */ i) => `<div class="tl${p === sel ? ' on' : ''}" data-i="${i}"><div class="ti" style="background:${esc(p.color)}">${svg(p.icon, '#FFFFFF', 17)}</div><div><b>${esc(p.name)}</b><span class="d">${esc(p.desc)}</span></div></div>`;
    const back = document.createElement('div');
    back.className = 'dlg-back';
    back.innerHTML = `<div class="dlg np" tabindex="-1" style="--w:640px"><div class="dlg-title"><div class="t">${esc(I18n.t('projects.newProject', 'Новый проект'))}</div><div class="x" title="${esc(I18n.t('common.close', 'Закрыть'))}">${svg('close', tc('text', '#C9D0DC'), 12)}</div></div>
      <div class="dlg-body scroll">
        <div class="lead">${esc(r.fromFile ? I18n.t('projects.newLead', 'Kermach создаст папку и заготовку: CLAUDE.md, PLAN.md, SESSION.md и папки варианта.') : I18n.t('projects.newLeadBare', 'Файла заготовок project-setup.md нет — Kermach создаст только папку.'))}</div>
        <div class="tiles">${list.map(tl).join('')}</div>
        <label class="fl"><span class="cap">${esc(I18n.t('projects.newNameCap', 'Название'))}</span><input class="field nm" spellcheck="false" maxlength="120"><span class="err e-name"></span></label>
        <div class="fl"><span class="cap">${esc(I18n.t('projects.newDirCap', 'Папка'))}</span><div class="row2"><input class="field dir" spellcheck="false"><div class="pick" title="${esc(I18n.t('projects.newPick', 'Выбрать папку'))}">${svg('folder', tc('muted', '#8D91A5'), 15)}</div></div><span class="err e-dir"></span></div>
        <label class="chk"><input type="checkbox" class="git"><div>${esc(I18n.t('projects.newGit', 'Вести историю изменений (git)'))}<div class="hint">${esc(I18n.t('projects.newGitHint', 'Точки возврата после работы агентов: что поменяли и откат одной кнопкой. У Исследования по умолчанию выключено.'))}</div></div></label>
        <span class="err e-all"></span>
        <div class="btns"><button class="cancel">${esc(I18n.t('common.cancel', 'Отмена'))}</button><button class="ok">${esc(I18n.t('projects.newCreate', 'Создать'))}</button></div>
      </div></div>`;
    document.body.appendChild(back);
    const dlg = /** @type {HTMLElement} */ (back.firstElementChild);
    const q = (/** @type {string} */ s) => /** @type {HTMLInputElement} */ (dlg.querySelector(s));
    const nm = q('.nm'), dir = q('.dir'), git = q('.git'), okBtn = /** @type {HTMLButtonElement} */ (/** @type {unknown} */ (q('.btns .ok')));
    const err = (/** @type {string} */ field, /** @type {string} */ msg) => { for (const f of ['name', 'dir', 'all']) q(`.e-${f}`).textContent = f === field ? msg : ''; };
    const follow = () => { if (!dirTouched) dir.value = nm.value.trim() ? `${r.base}${r.base.endsWith(sep) ? '' : sep}${nm.value.trim()}` : ''; };
    const close = () => { back.remove(); document.removeEventListener('keydown', key, true); };
    let busy = false;
    const create = async () => {
      if (busy) return;
      busy = true;
      okBtn.disabled = true;
      err('', '');
      try {
        const res = await t.projects.create({ name: nm.value, dir: dir.value, preset: sel.name, git: git.checked });
        if (!res || res.error) return err(res && res.field ? res.field : 'all', (res && res.error) || I18n.t('projects.notCreated', 'не создан'));
        close();
        fresh = res.project.id;
        toAll();
        /** @type {HTMLInputElement} */ ($('q')).value = '';
        await refresh();
        document.querySelector(`#list [data-id="${fresh}"]`)?.scrollIntoView({ block: 'nearest' });
        if (res.warn) showError(res.warn);
      } finally { busy = false; okBtn.disabled = false; }
    };
    const key = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key === 'Enter' && /** @type {HTMLElement} */ (e.target).tagName === 'INPUT') { e.preventDefault(); e.stopPropagation(); create(); }
    };
    document.addEventListener('keydown', key, true);
    /** @type {HTMLElement} */ (dlg.querySelector('.dlg-title .x')).onclick = close;
    /** @type {HTMLElement} */ (dlg.querySelector('.btns .cancel')).onclick = close;
    okBtn.onclick = create;
    /** @type {HTMLElement} */ (dlg.querySelector('.tiles')).addEventListener('click', (e) => {
      const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.tl'));
      if (!el) return;
      sel = list[Number(el.dataset.i)];
      for (const x of dlg.querySelectorAll('.tl')) x.classList.toggle('on', x === el);
      git.checked = sel.git;
    });
    nm.addEventListener('input', () => { follow(); err('', ''); });
    dir.addEventListener('input', () => { dirTouched = !!dir.value.trim(); err('', ''); });
    /** @type {HTMLElement} */ (dlg.querySelector('.pick')).onclick = async () => {
      const p = await t.projects.pickFolder('new');
      if (!p) return;
      dir.value = p;
      dirTouched = true;
    };
    git.checked = sel.git;
    nm.focus();
  };
  // Группы (t774). Запись — в главном процессе (projects:group*), отказ (пустое имя, повтор) — строкой ошибки.
  /** Новая группа последней; projectId — сразу перенести в неё проект («Новая группа…» в меню проекта). @param {string} [projectId] */
  async function newGroup(projectId) {
    showError('');
    const name = await D.rename({ title: I18n.t('projects.novayaGruppa', 'Новая группа'), value: '' });
    if (!name) return;
    const r = await t.projects.groupAdd(name, projectId);
    if (r.error) return showError(r.error);
    await refresh();
  }
  /** Перенести проект в группу (null — «Без группы»). Блок, куда он встал, свёрнут — развернуть, как после «Добавить папку». @param {any} p @param {string | null} groupId */
  async function moveTo(p, groupId) {
    showError('');
    if ((p.group || null) === groupId) return;
    const r = await t.projects.setGroup(p.id, groupId);
    if (r.error) return showError(r.error);
    const key = p.pinned ? '' : groupId || NO_GROUP;
    if (key && state.collapsed.includes(key)) await t.projects.collapse([key], false);
    await refresh();
  }
  $('newGroup').onclick = () => newGroup();
  // «Свернуть незакреплённые» сворачивает все группы и «Без группы», даже пустые сейчас: видны остаются только закреплённые.
  $('fold').onclick = () => {
    const all = [...state.groups.map((g) => g.id), NO_GROUP];
    collapse(all, !$('fold').dataset.allShut);
  };
  // «Остановить всё» (t147): демон со всеми вкладками и программа. Вопрос, если агент работает или ждёт ответа, задаёт главный процесс.
  // true — остановка идёт, окно скоро закроется; false — человек отказался; { error } — вызов отклонён.
  $('stopAll').onclick = async () => {
    showError('');
    /** @type {HTMLButtonElement} */ ($('stopAll')).disabled = true;
    const r = await t.app.stopAll();
    if (r !== true) /** @type {HTMLButtonElement} */ ($('stopAll')).disabled = false;
    if (r && r.error) showError(r.error);
  };
  // Настройки (t181): окошко поверх списка; Ctrl+плюс / минус / 0 здесь меняют шрифт окон (терминалов на этой странице нет).
  const D = /** @type {any} */ (window).Dialogs;
  D.zoomKeys(t, () => false);
  D.watch(t);
  $('settings').onclick = () => D.settings(t);
  $('vList').onclick = () => setMode('list');
  $('vTiles').onclick = () => setMode('tiles');
  $('list').addEventListener('click', (e) => {
    const head = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.group[data-key]'));
    // При поиске ключ у заголовка есть (меню и перетаскивание, t791), а сворачивание стоит — как у кнопки «Свернуть незакреплённые».
    if (head) return void (searching() || collapse([/** @type {string} */ (head.dataset.key)], !head.classList.contains('shut')));
    const el = /** @type {HTMLElement} */ (e.target).closest('.row, .tile');
    if (!el) return;
    const id = /** @type {string} */ (/** @type {HTMLElement} */ (el).dataset.id);
    // Второй щелчок двойного (t2168) ничего не открывает: первый уже открыл проект, а строка под курсором могла смениться перерисовкой.
    if (e.detail >= 2) return;
    t.projects.open(id);
  });
  // Перетаскивание проекта на блок группы (t774): блок под курсором подсвечен (.drop на .gcard), отпустили — проект в этой группе.
  // Блок узнаётся по заголовку .group[data-key]; ключ есть и при поиске (t791). У «Закреплённых» ключа нет — закрепляет меню.
  // На событиях мыши, как вкладки в окне проекта (project-page.js, t211), а не HTML5 drag (t803): тот на Windows после dragstart
  // ведёт системный цикл, и проверка мышью (sendInputEvent) до drop не доходит. Сдвиг меньше DRAG_MIN — обычный щелчок, проект открывается.
  /** Блок группы в точке экрана: обёртка и ключ (номер группы или NO_GROUP); не блок группы — null. @param {number} x @param {number} y */
  const dropAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    // Вторая цель (t2155): группа или «Без группы» в левой колонке.
    const si = /** @type {HTMLElement | null} */ (el ? el.closest('#secList .si[data-drop]') : null);
    if (si) return { card: si, key: si.dataset.gid || NO_GROUP };
    const card = el ? el.closest('#list .gcard') : null;
    const head = card && /** @type {HTMLElement | null} */ (card.querySelector(':scope > .group[data-key]'));
    return card && head ? { card, key: /** @type {string} */ (head.dataset.key) } : null;
  };
  const unlight = () => { for (const c of document.querySelectorAll('#list .drop, #secList .drop')) c.classList.remove('drop'); };
  const DRAG_MIN = 4;
  /** Жест: номер проекта, точка нажатия, последняя точка, начался ли (сдвиг больше DRAG_MIN), «призрак» под курсором. */
  /** @type {{ id: string, x: number, y: number, lx: number, ly: number, on: boolean, ghost: HTMLElement | null } | null} */
  let drag = null;
  /** Щелчок, которым закончился жест, проект не открывает и группу не сворачивает. После отмены (Esc) — до отпускания кнопки; следующее нажатие сбрасывает. */
  let dragged = false;
  /** Подсветить блок под точкой; null — снять. @param {number} x @param {number} y */
  const light = (x, y) => {
    const d = dropAt(x, y);
    if (d && d.card.classList.contains('drop')) return d;
    unlight();
    if (d) d.card.classList.add('drop');
    return d;
  };
  /** Конец жеста. ev — отпускание: блок берётся по его точке; без него — отмена. @param {MouseEvent} [ev] */
  function endDrag(ev) {
    const d = drag;
    drag = null;
    if (!d || !d.on) return;
    dragId = '';
    dragged = true;
    if (ev) setTimeout(() => { dragged = false; }, 80);
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('drag-on');
    const to = ev ? dropAt(ev.clientX, ev.clientY) : null;
    unlight();
    for (const el of document.querySelectorAll('#list .dragging')) el.classList.remove('dragging');
    if (renderLater) { renderLater = false; render(); }
    const p = to && state.projects.find((x) => x.id === d.id);
    if (p && to) moveTo(p, to.key === NO_GROUP ? null : to.key);
  }
  $('list').addEventListener('mousedown', (e) => {
    if (drag && drag.on) endDrag();
    drag = null;
    dragged = false;
    if (e.button !== 0) return;
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.row, .tile'));
    if (el && el.dataset.id) drag = { id: el.dataset.id, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, on: false, ghost: null };
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    // Кнопку отпустили за окном и вернулись — жест снимается, проект никуда не переезжает.
    if (!(e.buttons & 1)) return void endDrag();
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_MIN) return;
      const el = /** @type {HTMLElement | null} */ (document.querySelector(`#list [data-id="${CSS.escape(drag.id)}"]`));
      const p = state.projects.find((x) => x.id === drag?.id);
      if (!el || !p) { drag = null; return; }
      drag.on = true;
      dragId = drag.id;
      el.classList.add('dragging');
      document.body.classList.add('drag-on');
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'dghost';
      drag.ghost.textContent = p.name;
      document.body.appendChild(drag.ghost);
    }
    drag.lx = e.clientX;
    drag.ly = e.clientY;
    if (drag.ghost) drag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    light(e.clientX, e.clientY);
  });
  // Колесо во время жеста двигает список под неподвижной мышью — блок под курсором другой, подсветка — по последней точке.
  $('list').addEventListener('scroll', () => { if (drag && drag.on) light(drag.lx, drag.ly); });
  document.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    if (drag) endDrag(drag.on ? e : undefined);
    else if (dragged) setTimeout(() => { dragged = false; }, 80);
  });
  window.addEventListener('blur', () => endDrag());
  // Esc во время жеста — отмена: проект остаётся в своей группе.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !drag || !drag.on) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag();
  }, true);
  document.addEventListener('click', (e) => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  // Правый щелчок по заголовку группы (t774): «Переименовать», «Выше», «Ниже», «Удалить группу». У «Без группы» и «Закреплённых» меню нет.
  /** Меню группы в точке x, y: правый щелчок по заголовку в ленте, по строке группы слева или «⋯» на ней (t2155). @param {number} x @param {number} y @param {string} id */
  async function groupMenu(x, y, id) {
    const i = state.groups.findIndex((g) => g.id === id);
    const g = state.groups[i];
    if (!g) return;
    showError('');
    const pick = await D.menu(x, y, [
      ...(secOn() ? [{ head: I18n.t('projects.menuGroup', 'Группа') }] : []),
      { id: 'rename', label: I18n.t('common.rename', 'Переименовать'), icon: 'pen' },
      ...(i > 0 ? [{ id: 'up', label: I18n.t('projects.vyshe', 'Выше'), icon: 'up' }] : []),
      ...(i < state.groups.length - 1 ? [{ id: 'down', label: I18n.t('projects.nizhe', 'Ниже'), icon: 'down' }] : []),
      '-',
      { id: 'remove', label: I18n.t('projects.udalitGruppu', 'Удалить группу'), icon: 'trash', danger: true },
    ]);
    /** @type {any} */
    let r = null;
    if (pick === 'rename') {
      const name = await D.rename({ title: I18n.t('projects.pereimenovatGruppu', 'Переименовать группу'), value: g.name, icon: 'layers' });
      if (!name) return;
      r = await t.projects.groupRename(g.id, name);
    } else if (pick === 'up' || pick === 'down') {
      r = await t.projects.groupMove(g.id, pick === 'up' ? -1 : 1);
    } else if (pick === 'remove') {
      // Проекты группы не удаляются: остаются в списке, «Без группы» (в Орке так по умолчанию).
      const n = state.projects.filter((p) => p.group === g.id).length;
      const ok = await D.confirm({
        title: I18n.t('projects.udalitGruppu', 'Удалить группу'),
        text: I18n.t('projects.udalitGruppuName', 'Удалить группу «{name}»?', { name: g.name }),
        note: n ? I18n.t('projects.proektyOstanutsya', 'Проекты останутся в списке, в «Без группы»: {n}.', { n }) : I18n.t('projects.vGruppeNetProektov', 'В группе нет проектов.'),
        ok: I18n.t('projects.udalit', 'Удалить'),
        danger: true,
      });
      if (!ok) return;
      r = await t.projects.groupRemove(g.id);
    } else return;
    if (r.error) return showError(r.error);
    await refresh();
  }
  // Правый щелчок по проекту (строке или плитке): «Закрепить» / «Открепить», «Цвет и значок», «В группу ▸», «Новая группа…», «Убрать из списка». Окошки — dialogs.js, внутри страницы.
  $('list').addEventListener('contextmenu', async (e) => {
    const head = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.group[data-key]'));
    if (head) {
      e.preventDefault();
      if (head.dataset.key !== NO_GROUP) groupMenu(e.clientX, e.clientY, /** @type {string} */ (head.dataset.key));
      return;
    }
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.row, .tile'));
    if (!el) return;
    e.preventDefault();
    const p = state.projects.find((x) => x.id === el.dataset.id);
    if (!p) return;
    showError('');
    // «Создать копию» — только у проектов под git (t916).
    const canCopy = (await t.projects.canCopy(p.id)) === true;
    // «Удалить копию» (t1071) — только у копии (папка в «<Проект>-копии»).
    const isCopy = (await t.projects.isCopy(p.id)) === true;
    // «Включить историю изменений» (t1171) — пока у проекта нет точек возврата; { git } — у проекта свой гит.
    const hist = await t.projects.canHistory(p.id);
    // Подписи групп пунктов (t2171, README «Меню: пункты в подписанных группах») — только в новом виде; в старых оформлениях меню прежнее.
    const hd = (/** @type {string} */ key, /** @type {string} */ ru) => (secOn() ? [{ head: I18n.t(key, ru) }] : []);
    const gitItems = [
      ...(canCopy ? [{ id: 'copy', label: I18n.t('projects.sozdatKopiyu', 'Создать копию (git worktree)'), icon: 'layers' }] : []),
      ...(hist ? [{ id: 'history', label: I18n.t('projects.history', 'Включить историю изменений'), icon: 'clock' }] : []),
    ];
    const pick = await D.menu(e.clientX, e.clientY, [
      ...hd('projects.menuProject', 'Проект'),
      { id: 'pin', label: p.pinned ? I18n.t('projects.otkrepit', 'Открепить') : I18n.t('projects.zakrepit', 'Закрепить'), icon: 'pin' },
      { id: 'look', label: I18n.t('projects.cvetIZnachok', 'Цвет и значок'), icon: 'palette' },
      // Настройка проекта (t851): все новые вкладки Claude — с --dangerously-skip-permissions. Включена — галочка.
      { id: 'bypass', label: I18n.t('projects.bypass', 'Claude без вопросов о разрешениях'), icon: p.bypass ? 'check' : 'bolt' },
      ...hd('projects.menuGroup', 'Группа'),
      { id: 'move', label: I18n.t('projects.vGruppu', 'В группу ▸'), icon: 'layers' },
      { id: 'newGroup', label: I18n.t('projects.novayaGruppaMenu', 'Новая группа…'), icon: 'plus' },
      ...(gitItems.length ? hd('projects.menuGit', 'Git') : []),
      ...gitItems,
      '-',
      ...(isCopy ? [{ id: 'removeCopy', label: I18n.t('projects.removeCopy', 'Удалить копию'), icon: 'trash', danger: true }] : []),
      { id: 'remove', label: I18n.t('projects.ubratIzSpiska', 'Убрать из списка'), icon: 'trash', danger: true },
    ]);
    if (pick === 'move') {
      // Подменю в dialogs.js нет — второе меню в той же точке: группы (текущая с галочкой), «Без группы», «Новая группа…».
      const cur = state.groups.some((g) => g.id === p.group) ? p.group : null;
      const to = await D.menu(e.clientX, e.clientY, [
        ...state.groups.map((g) => ({ id: `g:${g.id}`, label: g.name, icon: g.id === cur ? 'check' : 'folder' })),
        { id: 'g:', label: I18n.t('projects.bezGruppy', 'Без группы'), icon: cur ? 'folder' : 'check' },
        '-',
        { id: 'new', label: I18n.t('projects.novayaGruppaMenu', 'Новая группа…'), icon: 'plus' },
      ]);
      if (to === 'new') return newGroup(p.id);
      if (to) return moveTo(p, to.slice(2) || null);
    } else if (pick === 'newGroup') {
      return newGroup(p.id);
    } else if (pick === 'bypass') {
      // Включить — после вопроса: режим опасный. Выключить — сразу. Открытые вкладки не меняются, revive повторяет режим, с которым их открыли.
      if (!p.bypass) {
        const ok = await D.confirm({
          title: I18n.t('projects.bypass', 'Claude без вопросов о разрешениях'),
          text: I18n.t('projects.bypassAsk', 'Новые вкладки Claude в «{name}» будут работать без вопросов о разрешениях?', { name: p.name }),
          note: I18n.t('projects.bypassNote', 'Claude сам правит файлы и запускает команды, ничего не спрашивая. Открытые вкладки не меняются.'),
          ok: I18n.t('projects.bypassOk', 'Включить'),
          danger: true,
        });
        if (!ok) return;
      }
      const r = await t.projects.update(p.id, { bypass: !p.bypass });
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'pin') {
      const r = await t.projects.update(p.id, { pinned: !p.pinned });
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'look') {
      // Поле имени (t1761): переименовать проект можно здесь же. Имя не поменяли — его не шлём, иначе журнал пишет «имя» при каждой смене цвета.
      const look = await D.colorIcon({ name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image || '', rename: true });
      if (!look) return;
      if (look.name === p.name) delete look.name;
      const r = await t.projects.update(p.id, look);
      if (r.error) return showError(r.error);
      if (look.name) p.name = look.name;
      p.color = look.color;
      p.icon = look.icon;
      if (look.image) p.image = look.image; else delete p.image;
      render();
    } else if (pick === 'copy') {
      const r = await t.projects.copy(p.id);
      if (r.error) return showError(r.error);
      await refresh();
      t.projects.open(r.project.id);
    } else if (pick === 'history') {
      // Окно подтверждения по ТЗ (б), шаг 2; у проекта со своим гитом — что ветка и коммиты не меняются (ответ 1а).
      const ok = await D.confirm({
        title: I18n.t('projects.history', 'Включить историю изменений'),
        text: I18n.t('projects.historyAsk', 'Вести историю изменений в «{name}»? После работы агентов появятся точки возврата.', { name: p.name }),
        note: hist.git
          ? I18n.t('projects.historyNoteOwn', 'У проекта свой git. Точки возврата хранятся отдельно: ветка, коммиты и .gitignore не меняются.')
          : I18n.t('projects.historyNote', 'Будет создана папка .git. Видео, архивы, node_modules и дампы баз в историю не попадут. Список — в файле .gitignore.'),
        ok: I18n.t('projects.historyOk', 'Включить'),
      });
      if (!ok) return;
      const r = await t.projects.enableHistory(p.id);
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'removeCopy') {
      const ok = await D.confirm({
        title: I18n.t('projects.removeCopy', 'Удалить копию'),
        text: I18n.t('projects.removeCopyAsk', 'Удалить копию «{name}» с диска?', { name: p.name }),
        note: I18n.t('projects.removeCopyNote', 'Папка: {path}\nВкладки копии будут остановлены. Ветка git без слияния останется в основном проекте.', { path: p.path }),
        ok: I18n.t('projects.removeCopyOk', 'Удалить'),
        danger: true,
      });
      if (!ok) return;
      let r = await t.projects.removeCopy(p.id, false);
      if (r.error && r.dirty) {
        // Правки списком (первые 20): без force копия не удаляется, вкладки не остановлены.
        const list = r.dirty.slice(0, 20).join('\n') + (r.dirty.length > 20 ? `\n… ${r.dirty.length - 20}` : '');
        const force = await D.confirm({
          title: I18n.t('projects.removeCopy', 'Удалить копию'),
          text: I18n.t('projects.removeCopyDirty', 'В копии есть несохранённые правки'),
          note: list,
          ok: I18n.t('projects.removeCopyForce', 'Удалить всё равно'),
          danger: true,
        });
        if (!force) return;
        r = await t.projects.removeCopy(p.id, true);
      }
      if (r.error) return showError(r.error);
      await refresh();
    } else if (pick === 'remove') {
      // Кто продолжит работать — словами, в порядке значков строки: окошко показывает только текст, а здесь важно прочитать, кого не остановят.
      const who = kindsOf(p.id).map(([kind, n]) => `${n} ${kindName(kind, n)}`).join(' · ');
      const ok = await D.confirm({
        title: I18n.t('projects.ubratIzSpiska', 'Убрать из списка'),
        text: I18n.t('projects.ubratIzSpiskaProektov', 'Убрать «{name}» из списка проектов?', { name: p.name }),
        note: I18n.t('projects.papkaOstanetsyaNaDiske', 'Папка останется на диске: {path}{v2}', { path: p.path, v2: who ? I18n.t('projects.prodolzhatRabotat', '\nПродолжат работать: {who}.', { who: who }) : '' }),
        ok: I18n.t('projects.ubrat', 'Убрать'),
        danger: true,
      });
      if (!ok) return;
      const r = await t.projects.remove(p.id);
      if (r.error) return showError(r.error);
      await refresh();
    }
  });
  // Левая колонка (t2155): щелчок — раздел, «⋯» и правый щелчок по группе — её меню, клавиши — стрелки, Home, End, Enter, пробел, Shift+F10.
  const side = $('secList');
  side.addEventListener('click', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el) return;
    const more = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.more'));
    if (more && el.dataset.gid) {
      const r = more.getBoundingClientRect();
      return void groupMenu(r.left, r.bottom + 4, el.dataset.gid);
    }
    choose(/** @type {string} */ (el.dataset.sec));
    secsOpen(false);
    // Мышью выбрали раздел — фокус в поиск: стрелки ведут по проектам и ввод ищет, как до колонки. С клавиатуры (Enter, пробел) фокус остаётся в колонке.
    if (e.detail > 0) $('q').focus();
  });
  side.addEventListener('contextmenu', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el) return;
    e.preventDefault();
    if (el.dataset.gid) groupMenu(e.clientX, e.clientY, el.dataset.gid);
  });
  side.addEventListener('keydown', (e) => {
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si'));
    if (!el || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = /** @type {HTMLElement[]} */ ([...side.querySelectorAll('.si')]);
    const i = all.indexOf(el);
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      // Колонка поверх списка (узкое окно) закрывается выбором, фокус — в поиск: колонки, где он стоял, больше не видно.
      const was = document.body.classList.contains('secsOpen');
      choose(/** @type {string} */ (el.dataset.sec));
      if (was) { secsOpen(false); $('q').focus(); }
      return;
    }
    if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && el.dataset.gid) {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      return void groupMenu(r.left + 16, r.bottom, el.dataset.gid);
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const to = e.key === 'ArrowDown' ? all[i + 1] : e.key === 'ArrowUp' ? all[i - 1] : e.key === 'Home' ? all[0] : all[all.length - 1];
    if (!to) return;
    for (const x of all) x.tabIndex = -1;
    to.tabIndex = 0;
    to.focus();
  });
  // Узкое окно (t2171): колонка разделов за кнопкой #secBtn у заголовка раздела, открывается поверх списка.
  // Закрывают её выбор раздела, Esc (поиск при этом не стирается), щелчок мимо и окно шире 900 px.
  /** @param {boolean} on */
  function secsOpen(on) {
    const was = document.body.classList.contains('secsOpen');
    on = on && secOn() && !wideMq.matches;
    if (on === was) return;
    document.body.classList.toggle('secsOpen', on);
    $('secBtn').setAttribute('aria-expanded', String(on));
    if (on) /** @type {HTMLElement | null} */ (side.querySelector('.si[tabindex="0"]') || side.querySelector('.si'))?.focus();
  }
  $('secBtn').onclick = () => secsOpen(!document.body.classList.contains('secsOpen'));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !document.body.classList.contains('secsOpen') || document.querySelector('.dlg, .dlg-menu') || gdrag || drag) return;
    e.preventDefault();
    e.stopPropagation();
    secsOpen(false);
    $('q').focus();
  }, true);
  document.addEventListener('mousedown', (e) => {
    const tg = /** @type {HTMLElement} */ (e.target);
    if (document.body.classList.contains('secsOpen') && !tg.closest('#secs, #secBtn, .dlg-menu-back, .dlg-back')) secsOpen(false);
  }, true);
  // Порядок групп — перетаскиванием в колонке (t2155): группу кладут на место другой; на время жеста список не перерисовывается.
  /** @type {{ id: string, x: number, y: number, on: boolean, ghost: HTMLElement | null } | null} */
  let gdrag = null;
  const gunlight = () => { for (const c of side.querySelectorAll('.gdrop')) c.classList.remove('gdrop'); };
  /** Строка группы под точкой, кроме той, что несут. @param {number} x @param {number} y */
  const gAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    const si = /** @type {HTMLElement | null} */ (el ? el.closest('#secList .si[data-gid]') : null);
    return si && gdrag && si.dataset.gid !== gdrag.id ? si : null;
  };
  /** Конец жеста с группой. ev — отпускание; без него — отмена. @param {MouseEvent} [ev] */
  function gEnd(ev) {
    const d = gdrag;
    const to = d && d.on && ev ? gAt(ev.clientX, ev.clientY) : null;
    gdrag = null;
    if (!d || !d.on) return;
    dragId = '';
    dragged = true;
    setTimeout(() => { dragged = false; }, 80);
    if (d.ghost) d.ghost.remove();
    document.body.classList.remove('drag-on');
    gunlight();
    if (renderLater) { renderLater = false; render(); }
    if (!to) return;
    const index = state.groups.findIndex((g) => g.id === to.dataset.gid);
    showError('');
    t.projects.groupPlace(d.id, index).then((/** @type {any} */ r) => { if (r && r.error) showError(r.error); else refresh(); });
  }
  side.addEventListener('mousedown', (e) => {
    dragged = false;
    if (e.button !== 0 || /** @type {HTMLElement} */ (e.target).closest('.more')) return;
    const el = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.si[data-gid]'));
    if (el && el.dataset.gid) gdrag = { id: el.dataset.gid, x: e.clientX, y: e.clientY, on: false, ghost: null };
  });
  document.addEventListener('mousemove', (e) => {
    if (!gdrag) return;
    if (!(e.buttons & 1)) return void gEnd();
    if (!gdrag.on) {
      if (Math.hypot(e.clientX - gdrag.x, e.clientY - gdrag.y) < DRAG_MIN) return;
      const g = state.groups.find((x) => x.id === gdrag?.id);
      if (!g) { gdrag = null; return; }
      gdrag.on = true;
      dragId = 'g:' + g.id;
      document.body.classList.add('drag-on');
      gdrag.ghost = document.createElement('div');
      gdrag.ghost.className = 'dghost';
      gdrag.ghost.textContent = g.name;
      document.body.appendChild(gdrag.ghost);
    }
    if (gdrag.ghost) gdrag.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
    const to = gAt(e.clientX, e.clientY);
    if (to && to.classList.contains('gdrop')) return;
    gunlight();
    if (to) to.classList.add('gdrop');
  });
  document.addEventListener('mouseup', (e) => { if (e.button === 0 && gdrag) gEnd(gdrag.on ? e : undefined); });
  window.addEventListener('blur', () => gEnd());
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !gdrag || !gdrag.on) return;
    e.preventDefault();
    e.stopPropagation();
    gEnd();
  }, true);
  t.projects.onChanged(() => { refreshSoon(); waitsSoon(true); });
  t.history.onChanged(() => waitsSoon());
  t.settings.onChanged(() => waitsSoon());
  // Сменился язык (t184): надписи, которые рисует JS, — заново.
  I18n.onChange(() => render());
  // Свои svg-иконки изменились (t2117): значки проектов — заново.
  window.addEventListener('kermach-icons', () => render());
  refresh();
  loadWaits();
})();
