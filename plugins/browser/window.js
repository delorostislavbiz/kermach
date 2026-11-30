// @ts-check
// Встроенный плагин «Браузер», часть окна проекта. Вкладка сайта — в общей полосе вкладок рядом с Claude и терминалом, как в Орке:
// адресная строка, назад, вперёд, обновить и тег webview во всё место вкладки. Вкладок сайта может быть несколько.
// Подключается тегом <script> в index.html до project-page.js; та вызывает KermachBrowser(host) и даёт место в полосе.
// Защиту гостя ставит главный процесс (main.js рядом): здесь только адрес и хранилище проекта (partition), остальное он перезапишет.
// Ссылка в новом окне (target=_blank, window.open) приходит от главного процесса через onOpen и становится новой вкладкой сайта;
// отметки «только для меня» и «открыл агент» она наследует от вкладки-родителя (t1975).
// Адрес, по которому щёлкнули в терминале (t58), — тоже новая вкладка сайта: terminal.js зовёт window.KermachBrowserOpen.
// Вкладки и адреса сохраняются на проект: страница шлёт весь список после каждой перемены (browser:save).
// «Скриншот» (t38) — снимок видимой части страницы, путь к картинке — в терминал агента (host.agentTarget()), Enter не нажимается.
// «Выбрать элемент» (t39) — подсветка под мышью на странице, щелчок — описание элемента в терминал агента, тоже без Enter.
// Выключатель (t188): KermachBrowser возвращает функцию остановки, project-page.js зовёт её по настройке «Браузер» в «Плагинах».
// «Агенту» (t382) — переключатель на панели вкладки: агент может действовать только в отмеченных вкладках (cli.js); отметка хранится с вкладкой.
// Клавиши вкладок (t131): фокус внутри страницы — Ctrl+Tab, Ctrl+PgUp / PgDn ловит главный процесс и присылает сюда, вкладки переключает host.tabKey.
// Виды (t207): «Компьютер / Мобильный / Планшет». В узком виде тег шириной и высотой из настроек стоит по середине вкладки, не влез — прокрутка;
// userAgent и мобильный экран гостю ставит главный процесс (browser:view). Вид хранится у вкладки (поле view), как viewportPresetId в Орке.
// Панель разработчика (t208) — страницы сайта, отдельным окном; повторный щелчок закрывает, закрыли вкладку — гость уничтожен, панель уходит с ним.
(function () {
  const w = /** @type {any} */ (window);
  /** Пауза перед сохранением: сайт при загрузке меняет адрес и заголовок по нескольку раз. */
  const SAVE_MS = 300;
  const COLOR = '#62B0FA';
  /** Значки панели, viewBox 24, только линии — как icons.js. */
  const GLYPH = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    fwd: '<path d="M9 5l7 7-7 7"/>',
    reload: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
    shot: '<path d="M4 8h4l2-3h4l2 3h4v12H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
    pick: '<path d="M4 4l6.5 16 2.3-6.7L19.5 11z"/><path d="M13.5 13.5l6 6"/>',
    notes: '<path d="M4 5h16v11H10l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    mobile: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    tablet: '<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M11 18h2"/>',
    more: '<rect x="2.5" y="8" width="19" height="8" rx="1"/><path d="M6.5 8v3M10.5 8v4M14.5 8v3M18.5 8v4"/>',
    dev: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    agent: '<rect x="5" y="8" width="14" height="11" rx="2"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"/>',
    mark: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  };
  /**
   * Закладки проекта (t881): полоса под адресом, звёздочка, список в пустой вкладке. Стили — здесь, а не в index.html: они только у «Браузера».
   * Цвета — переменные темы окна, как у панели вкладки.
   */
  const MARK_CSS = `.bmarks { height: 28px; flex-shrink: 0; display: flex; align-items: center; gap: 2px; padding: 0 8px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
      border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    .bmarks[hidden] { display: none; }
    .bmark { height: 22px; max-width: 180px; flex-shrink: 0; display: flex; align-items: center; gap: 5px; padding: 0 8px; border-radius: 4px; color: var(--text); font-size: 12px; cursor: default; }
    .bmark span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bmark svg { flex-shrink: 0; color: var(--muted); }
    .bmark:hover, .bmrow:hover { background: var(--hover); }
    .bmark.drag, .bmrow.drag { opacity: .45; }
    .bmark.dropb { box-shadow: inset 2px 0 0 var(--accent); } .bmark.dropa { box-shadow: inset -2px 0 0 var(--accent); }
    .bmrow.dropb { box-shadow: inset 0 2px 0 var(--accent); } .bmrow.dropa { box-shadow: inset 0 -2px 0 var(--accent); }
    .bbar .bb[data-b="mark"].on svg { fill: currentColor; }
    .bmark.bfold.open { background: var(--accent-bg, var(--hover)); } .bmark.bfold.dropin, .bmrow.bmfold.dropin, .bmarks.dropin { box-shadow: inset 0 0 0 1px var(--accent); }
    .bfoldbox { position: absolute; z-index: 6; min-width: 220px; max-width: 360px; max-height: 60%; overflow-y: auto; padding: 4px; border-radius: 6px; background: var(--panel, var(--bg));
      border: 1px solid var(--line, rgba(141,145,165,.14)); box-shadow: 0 6px 20px rgba(0,0,0,.25); }
    .bfoldbox[hidden] { display: none; }
    .bfoldbox .bfrow { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 10px; border-radius: 4px; color: var(--text); font-size: 12px; cursor: default; }
    .bfoldbox .bfrow span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bfoldbox .bfrow svg { flex-shrink: 0; color: var(--muted); }
    .bfoldbox .bfrow:hover { background: var(--hover); } .bfoldbox .bfrow.drag { opacity: .45; }
    .bfoldbox .bfrow.dropb { box-shadow: inset 0 2px 0 var(--accent); } .bfoldbox .bfrow.dropa { box-shadow: inset 0 -2px 0 var(--accent); }
    .bfoldbox .bfempty { padding: 6px 10px; color: var(--muted); font-size: 12px; }
    .bmrow.bmfold { align-items: center; gap: 8px; color: var(--muted); } .bmrow.bmfold svg { flex-shrink: 0; }
    .bmrow.bmfold span:last-child { margin-left: 0; max-width: none; color: var(--text); } /* имя папки — у значка, цветом названий; не как адрес закладки (.bmrow span:last-child ниже) */
    .bmrow.bmin { padding-left: 34px; }
    .bview .bmsg .bmlist { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: min(420px, 90%); max-height: 100%; overflow-y: auto; }
    .bview .bmsg .bmhead { margin-bottom: 10px; text-align: center; }
    .bmrow { display: flex; gap: 12px; padding: 6px 10px; border-radius: 4px; color: var(--text); text-align: left; cursor: default; }
    .bmrow span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bmrow span:last-child { margin-left: auto; max-width: 50%; color: var(--muted); }
    .bbar { position: relative; }
    .bvmenu { position: absolute; top: 32px; z-index: 5; min-width: 200px; max-width: 320px; padding: 4px; border-radius: 6px; background: var(--panel, var(--bg));
      border: 1px solid var(--line, rgba(141,145,165,.14)); box-shadow: 0 6px 20px rgba(0,0,0,.25); }
    .bvmenu[hidden] { display: none; }
    .bvitem { display: flex; gap: 12px; padding: 5px 10px; border-radius: 4px; color: var(--text); font-size: 12px; cursor: default; white-space: nowrap; }
    .bvitem span:first-child { overflow: hidden; text-overflow: ellipsis; }
    .bvitem span:last-child { margin-left: auto; color: var(--muted); }
    .bvitem:hover { background: var(--hover); }
    .bvitem.on { color: var(--accent); background: var(--accent-bg); }
    .bvsep { height: 1px; margin: 4px 6px; background: var(--line, rgba(141,145,165,.14)); }
    .bvcap { padding: 4px 10px 2px; color: var(--muted); font-size: 11px; }
    .bvperm, .bvshare { display: flex; gap: 8px; align-items: flex-start; padding: 5px 10px; border-radius: 4px; color: var(--text); font-size: 12px; cursor: default; white-space: normal; }
    .bvperm:hover, .bvshare:hover { background: var(--hover); }
    .bvperm .bvbox, .bvshare .bvbox { flex: none; width: 12px; height: 12px; margin-top: 1px; border: 1px solid var(--muted); border-radius: 3px; box-sizing: border-box; }
    .bvperm.on .bvbox, .bvshare.on .bvbox { background: var(--accent); border-color: var(--accent); }
    .bvperm.off, .bvshare.off { opacity: .45; }
    .bpermask { position: fixed; z-index: 40; top: 46px; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 32px)); box-sizing: border-box;
      display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 8px; background: var(--panel, var(--bg)); color: var(--text); font-size: 13px;
      border: 1px solid var(--accent); box-shadow: 0 8px 24px rgba(0,0,0,.35); }
    .bpermask[hidden] { display: none; }
    .bpermask .t { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .bpermask .bnbtn { flex-shrink: 0; height: 26px; }
    .bnotes { flex-shrink: 0; display: flex; flex-direction: column; gap: 2px; max-height: 30%; overflow-y: auto; padding: 4px 8px; font-size: 12px; color: var(--text);
      border-bottom: 1px solid var(--line, rgba(141,145,165,.14)); }
    .bnotes[hidden] { display: none; }
    .bnhead { display: flex; align-items: center; gap: 6px; }
    .bnhead .t { color: var(--muted); margin-right: auto; }
    .bnbtn { height: 22px; padding: 0 8px; border-radius: 4px; border: 1px solid var(--line, rgba(141,145,165,.3)); background: transparent; color: var(--text); font: inherit; cursor: default; }
    .bnbtn:hover { background: var(--hover); }
    .bnbtn.main { border-color: var(--accent); color: var(--accent); }
    .bnbtn[disabled] { opacity: .5; }
    .bnitem { display: flex; align-items: center; gap: 8px; padding: 2px 4px; border-radius: 4px; }
    .bnitem:hover { background: var(--hover); }
    .bnitem .n { flex-shrink: 0; min-width: 18px; height: 18px; border-radius: 9px; background: #21B568; color: #fff; text-align: center; font-weight: bold; font-size: 11px; line-height: 18px; }
    .bnitem .el { flex-shrink: 0; max-width: 40%; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bnitem .tx { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bnitem .x { flex-shrink: 0; padding: 0 5px; color: var(--muted); cursor: default; }
    .bnitem .x:hover { color: var(--text); }
    .bnask { position: fixed; z-index: 20; display: flex; gap: 4px; padding: 6px; border-radius: 6px; background: var(--panel, var(--bg)); color: var(--text);
      border: 1px solid var(--line, rgba(141,145,165,.3)); box-shadow: 0 6px 20px rgba(0,0,0,.3); font-size: 12px; }
    .bnask input { width: 240px; height: 22px; padding: 0 6px; border-radius: 4px; border: 1px solid var(--line, rgba(141,145,165,.3)); background: var(--bg); color: var(--text); font: inherit; }`;
  /** Пометок на вкладке сайта не больше (t1474): текст уходит агенту одним сообщением. */
  const NOTES_MAX = 50;
  /** Управляющие знаки, кроме табуляции и перевода строки, — как CONTROL в grab.js. */
  const CONTROL = /[\x00-\x08\x0B-\x1F\x7F-\x9F]/g;
  /** Подпись человека: одной строкой, без управляющих, не длиннее 1000 знаков. @param {unknown} v */
  const noteClean = (v) => String(typeof v === 'string' ? v : '').replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  /**
   * Один текст для агента из пометок (t1474): описание каждой — как у «Выбрать элемент» (grab.js format, главный процесс уже вычистил),
   * под ним строка «Что поменять» с подписью человека. В описании каждое поле одной строкой, поэтому строку «Что поменять:» страница начать не может.
   * Пустая подпись — строки нет. Надписи «Пометка N» и «Что поменять:» — на языке окна (переводы плагина translate).
   * @param {{ text: string, note: string }[]} list
   */
  const notesText = (list) => `${list.map((m, i) => {
    const n = noteClean(m.note);
    const head = I18n.t('browser.noteHead', 'Пометка {n}', { n: i + 1 });
    const what = I18n.t('browser.noteWhatLine', 'Что поменять:');
    return `${head}\n${String(m.text || '').replace(CONTROL, '').trimEnd()}${n ? `\n${what} ${n}` : ''}`;
  }).join('\n\n')}\n`;
  /** Виды вкладки сайта (t207): кнопка — подпись. Считается при каждом показе — язык меняется на лету (t287). @param {'desktop' | 'mobile' | 'tablet'} k */
  const viewTitle = (k) => (k === 'mobile' ? I18n.t('browser.mobilnyy', 'Мобильный') : k === 'tablet' ? I18n.t('browser.planshet', 'Планшет') : I18n.t('browser.kompyuter', 'Компьютер'));
  /** Вид «свой размер» (t1146): 'c:' и номер размера из «Настроек». */
  const isCustom = (/** @type {string} */ k) => /^c:/.test(k);
  /** Сколько держится строка о неудаче рядом с адресом. */
  const NOTE_MS = 5000;
  /** Клавиши вкладок, которые страница окна понимает в host.tabKey (t131): как у терминала, плюс конец выбора, отмена и закрытие вкладки (Ctrl+Shift+W, t1198). */
  const TAB_KEYS = new Set(['recent', 'prev', 'next', 'up', 'cancel', 'close']);
  /**
   * Кому можно отдать снимок и выбранный элемент (t438): агенты каталога с признаком pics (main\agents.js, t416), новый с pics попадёт сам.
   * Каталог ищет программы на диске (agents:list, поиск асинхронный — listAsync, t204; главный процесс не стоит), но запрос тяжёлый для диска, поэтому список читается не на открытии окна:
   * через 2 с после открытия вкладки сайта (t443), при наведении на кнопку или строке «некуда вставить». До этого — общее «агента, понимающего картинки».
   * @type {string[] | null}
   */
  let picTitles = null;
  /** @type {Promise<void> | null} */
  let picLoad = null;
  const PICS_EARLY_MS = 2000;
  // Не прочитался (сбой, отказ, пустой список) — не запоминаем: следующее наведение спросит снова (t443).
  const loadPics = () => picLoad || (picLoad = Promise.resolve().then(() => w.kermach.agents.list())
    .then((/** @type {any} */ all) => {
      const t = Array.isArray(all) ? all.filter((a) => a && a.pics).map((a) => String(a.title)) : [];
      if (t.length) picTitles = t; else picLoad = null;
    })
    .catch(() => { picLoad = null; }));
  /** «Claude, Codex или Grok» на языке окна. Считается при каждом показе — язык меняется на лету (t287). */
  const picNames = () => {
    const n = picTitles || [];
    if (!n.length) return I18n.t('browser.agentaPonimayuschegoKartinki', 'агента, понимающего картинки');
    return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} ${I18n.t('browser.ili', 'или')} ${n[n.length - 1]}`;
  };
  const glyph = (/** @type {keyof GLYPH} */ k, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GLYPH[k]}</svg>`;

  /**
   * Что набрали в адресной строке → адрес. Без схемы — https://, для localhost и IP — http://. Другие схемы не пускаем.
   * @param {string} text @returns {string} адрес или '' — не адрес сайта
   */
  function toUrl(text) {
    let s = text.trim();
    if (!s || /\s/.test(s)) return '';
    if (!/^https?:\/\//i.test(s)) {
      const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?([/?#]|$)/i.test(s);
      // «что-то:» без точки перед двоеточием — чужая схема (file:, javascript:, mailto:): не пускаем.
      if (!local && /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:/]*\.[^:/]*:\d+([/?#]|$)/.test(s)) return '';
      if (!local && !/^[^/?#]*\.[^/?#]+/.test(s)) return '';
      s = (local ? 'http://' : 'https://') + s;
    }
    try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
  }

  /**
   * @typedef {{ sid: string, url: string, title: string, pane: HTMLElement, input: HTMLInputElement, view: any, msg: HTMLElement,
   *   note: HTMLElement, btn: Record<'back' | 'fwd' | 'reload' | 'mark' | 'out' | 'shot' | 'pick' | 'notes' | 'desktop' | 'mobile' | 'tablet' | 'more' | 'dev' | 'human' | 'agent' | 'any', HTMLElement>, picking: boolean,
   *   tab: { pos: number }, savedPos: number, kind: string, box: HTMLElement, untitled: boolean, badUrl: boolean, agent: boolean, human: boolean, site: string, any: boolean, byAgent: boolean,
   *   bar: HTMLElement, menu: HTMLElement, acts: { at: number, text: string }[], agentLine: boolean, actsBox: HTMLElement,
   *   pickKind?: string, notesBox: HTMLElement, notes: { text: string, short: string, selector: string, note: string }[], asking?: (() => void) | null, sending?: boolean,
   *   fold?: string, foldBox?: HTMLElement, busyN?: number, busyTimer?: ReturnType<typeof setTimeout> | 0, dlAsk?: any }} BTab
   * Пометки (t1474): pickKind 'note' — идёт выбор для пометки, notes — список панели, asking — открыто поле «Что поменять» (вызов закрывает его).
   * kind — 'desktop', 'mobile', 'tablet' или свой размер 'c:<id>' (t1146).
   * Папки закладок (t1959): fold — номер раскрытой на полосе папки ('' — ни одной), foldBox — её список под полосой.
   * Агент работает во вкладке (t1961): busyN — сколько команд идёт сейчас, busyTimer — разовый таймер гашения значка.
   * @typedef {{ url: string, title: string, folder?: string }} Mark
   * @typedef {{ id: string, name: string }} Folder
   */

  /** @param {any} host место в окне от project-page.js */
  w.KermachBrowser = (host) => {
    const b = host.bridge.browser;
    let partition = '';
    /** Вкладки сайта по порядку открытия. @type {BTab[]} */
    const list = [];
    /** @type {ReturnType<typeof setTimeout> | 0} */
    let timer = 0;
    /** «Браузер» выключен (t188): ответы главного процесса, пришедшие позже, ничего не открывают и не пишут. */
    let dead = false;
    /** Снятие подписок onOpen, onViews (t195) и settings.onChanged (t218): выключение «Браузера» снимает их, повторное включение подписывается заново. @type {(() => void)[]} */
    const offs = [];
    /** Размеры видов (t207) из «Настроек» и масштаб окна: тег меряется в CSS-пикселях окна, страница — в точках экрана. */
    /** @type {{ mobile: { width: number, height: number }, tablet: { width: number, height: number }, custom: { id: string, name: string, width: number, height: number }[] }} */
    let views = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, custom: [] };
    /** Размер вида вкладки; «Компьютер» или удалённый свой размер — null. @param {string} k */
    const sizeOf = (k) => {
      if (k === 'mobile' || k === 'tablet') return views[k];
      const c = isCustom(k) ? views.custom.find((x) => `c:${x.id}` === k) : null;
      return c || null;
    };
    let zoom = 1;
    /** Последняя показанная вкладка сайта (t381): агент зовёт kermach browser из своего терминала, и на виду тогда терминал, а не сайт. */
    let shown = '';
    /** Снимки команды kermach browser, которые сейчас показывают вкладку (t387): номер гостя → сколько. @type {Map<number, number>} */
    const reveals = new Map();
    /** Мигание значка (t1961): гаснет через 4 с после последней команды; команда без конца — через 60 с. */
    const BUSY_MS = 4000, BUSY_MAX = 60000;
    /** Агент начал (on) или закончил команду во вкладке: значок мигает, пока идут команды и BUSY_MS после последней. @param {BTab} s @param {boolean} on */
    const busy = (s, on) => {
      if (dead || !list.includes(s)) return;
      s.busyN = Math.max(0, (s.busyN || 0) + (on ? 1 : -1));
      if (s.busyTimer) clearTimeout(s.busyTimer);
      s.busyTimer = setTimeout(() => {
        s.busyTimer = 0;
        s.busyN = 0;
        if (!dead && list.includes(s)) host.setTab(s.sid, { busy: false });
      }, s.busyN ? BUSY_MAX : BUSY_MS);
      host.setTab(s.sid, { busy: true });
    };
    /** Закладки проекта (t881) по порядку — от главного процесса (marks.js); пишет весь список setMarks. @type {Mark[]} */
    let marks = [];
    /** Папки закладок (t1959) по порядку; на полосе — до закладок вне папок. У закладки в папке поле folder — номер папки. @type {Folder[]} */
    let folders = [];
    /** Номер папки, которую сейчас тянут мышью (порядок папок). */
    let dragFold = '';
    /** Разрешение агенту на этот проект (t1953, perms.js): сам открывает вкладки (с t2036 — сразу на все сайты). До ответа главного процесса — выключено. */
    let perms = { open: false };
    /**
     * Вопрос человеку (t2112): агенту отказано в kermach browser open — строка поверх окна «Агент хочет открыть сайт …».
     * Видна и без вкладок браузера: до t2112 выключатель жил только в меню «⋯» панели вкладки. Одна строка на окно: новый отказ меняет адрес.
     * «Разрешить» включает то же разрешение, что пункт меню (setPerms → browser:perms-set, perms.js), и только по настоящему щелчку (isTrusted):
     * cli.js зовёт сюда лишь показ строки, а адрес агента идёт в текст через textContent.
     */
    const ask = document.createElement('div');
    ask.className = 'bpermask';
    ask.hidden = true;
    const askText = document.createElement('span');
    askText.className = 't';
    const askYes = document.createElement('button');
    askYes.className = 'bnbtn main';
    askYes.dataset.a = 'allow';
    const askNo = document.createElement('button');
    askNo.className = 'bnbtn';
    askNo.dataset.a = 'later';
    ask.append(askText, askYes, askNo);
    let askUrl = '';
    const askLabel = () => {
      askText.textContent = I18n.t('browser.askOpenText', 'Агент хочет открыть сайт {url}. Разрешить агенту самому открывать вкладки браузера в этом проекте?', { url: askUrl });
      askYes.textContent = I18n.t('browser.askOpenAllow', 'Разрешить');
      askNo.textContent = I18n.t('browser.askOpenLater', 'Не сейчас');
    };
    const askHide = () => { ask.hidden = true; askUrl = ''; };
    /** Разрешение пришло (меню, другое окно, строка) — включённое прячет строку. @param {any} r */
    const takePerms = (r) => { perms = { open: r.open === true }; if (perms.open) askHide(); };
    askYes.onclick = (e) => {
      if (!e.isTrusted || dead) return;
      askYes.disabled = true;
      b.setPerms({ open: true }).then((/** @type {any} */ r) => { if (r && !r.error) takePerms(r); else host.log(`разрешения агенту: ${r && r.error}`); })
        .catch((/** @type {any} */ e2) => host.log(`разрешения агенту: ${e2}`)).finally(() => { askYes.disabled = false; });
    };
    askNo.onclick = (e) => { if (e.isTrusted) askHide(); };
    document.body.appendChild(ask);
    offs.push(() => ask.remove());
    offs.push(I18n.onChange(() => { if (askUrl) askLabel(); }));
    // Показ строки для cli.js (openTab при отказе). Ответ shown — строка на виду; адрес уже проверен там, здесь — ещё раз.
    w.KermachBrowserAskOpen = (/** @type {unknown} */ url) => {
      let href = '';
      if (typeof url === 'string' && url.length <= 4096) {
        try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
      }
      if (dead || !href) return { shown: false };
      askUrl = href.length > 200 ? `${href.slice(0, 200)}…` : href;
      askLabel();
      ask.hidden = false;
      return { shown: true };
    };
    offs.push(() => { if (w.KermachBrowserAskOpen) delete w.KermachBrowserAskOpen; });
    /** Общий вход с другими проектами (t1995, shared.js). До ответа главного процесса — выключено; busy — идёт перенос входов. */
    let shared = { on: false, busy: false };
    /** Адрес закладки, которую сейчас тянут мышью (порядок закладок). */
    let dragUrl = '';
    if (!document.getElementById('bmarksCss')) {
      const st = document.createElement('style');
      st.id = 'bmarksCss';
      st.textContent = MARK_CSS;
      document.head.appendChild(st);
    }

    /**
     * Стили показа на панели вкладки по счёту снимков (t387). Скрытую вкладку (visibility: hidden) Chromium не рисует, и снимок ждёт кадра вечно:
     * на время снимка вкладка видима для Chromium, но прозрачна и под остальными — человек её не видит и не нажмёт.
     * Вкладку выбрали во время снимка (класс on) — стили снимаются сразу (host.onChange), иначе до конца снимка она пустая и не нажимается.
     * @param {BTab} x @returns {boolean} есть ли панель
     */
    function reveal(x) {
      const pane = x.view ? /** @type {HTMLElement | null} */ (x.view.closest('.pane')) : null;
      if (!pane) return false;
      let guest = 0;
      try { guest = x.view.getWebContentsId(); } catch {}
      const on = !!reveals.get(guest) && !pane.classList.contains('on');
      for (const [k, v] of [['visibility', 'visible'], ['opacity', '0'], ['pointer-events', 'none'], ['z-index', '-1']]) {
        if (on) pane.style.setProperty(k, v); else pane.style.removeProperty(k);
      }
      return true;
    }

    /**
     * Место в полосе (t133) — tab.pos от страницы окна. Пустые вкладки (без адреса) не сохраняются: после открытия окна их не будет,
     * поэтому место считается без них. Нет места (вкладка из файла до t133) — поле не пишется, вкладка остаётся после терминалов.
     * @param {BTab} x
     */
    function posOf(x) {
      const p = x.tab.pos;
      if (!Number.isFinite(p)) return undefined;
      return p - list.filter((y) => !y.url && y.tab.pos < p).length;
    }

    /** Сайт адреса для отметки «Агенту»: имя хоста без www., как в cli.js. @param {string} u */
    const siteOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
    function persist() {
      if (timer || dead) return;
      timer = setTimeout(() => {
        timer = 0;
        for (const x of list) x.savedPos = x.tab.pos;
        b.save(list.filter((x) => x.url).map((x) => ({ id: x.sid, url: x.url, title: x.title, pos: posOf(x), view: x.kind === 'desktop' ? undefined : x.kind, agent: x.agent || undefined, human: x.human || undefined, site: x.agent && x.site || undefined, any: x.agent && x.any || undefined, byAgent: x.agent && x.byAgent || undefined })),
          list.filter((x) => !x.url).length);
      }, SAVE_MS);
    }

    /** Назад и вперёд доступны — по тегу. @param {BTab} s */
    function buttons(s) {
      const v = s.view;
      let back = false, fwd = false;
      try { if (v) { back = v.canGoBack(); fwd = v.canGoForward(); } } catch {}
      s.btn.back.classList.toggle('off', !back);
      s.btn.fwd.classList.toggle('off', !fwd);
      s.btn.reload.classList.toggle('off', !v);
      // Звёздочка (t881): залита — адрес вкладки в закладках проекта; у пустой вкладки добавлять нечего.
      const on = marked(s.url);
      s.btn.mark.classList.toggle('on', on);
      s.btn.mark.classList.toggle('off', !s.url);
      s.btn.mark.title = on ? I18n.t('browser.markOff', 'Убрать из закладок проекта') : I18n.t('browser.markOn', 'Добавить в закладки проекта');
      // «Открыть в браузере Windows» (t884): там работают расширения (Bitwarden), а пароль не проходит через Kermach. Только http(s).
      s.btn.out.classList.toggle('off', !/^https?:\/\//i.test(s.url));
      s.btn.out.title = I18n.t('browser.openOut', 'Открыть в обычном браузере (Chrome) — там работают ваши расширения, например Bitwarden');
      // «Скриншот» — только когда есть страница и агент, куда вставить путь.
      const to = host.agentTarget();
      s.btn.shot.classList.toggle('off', !v || !to);
      s.btn.shot.title = to ? I18n.t('browser.skrinshotStranicyPutK', 'Скриншот страницы — путь к картинке в терминал агента') : I18n.t('browser.skrinshotVOkneNet', 'Скриншот: в окне нет {names}', { names: picNames() });
      // «Выбрать элемент» — то же условие; пока выбор идёт, кнопка подсвечена и выключает его.
      // «Пометить элемент» (t1474): агент нужен только при отправке — там его и выбирают, поэтому кнопка нужна только страница.
      const noting = s.picking && s.pickKind === 'note';
      s.btn.notes.classList.toggle('off', !s.picking && !v);
      s.btn.notes.classList.toggle('on', noting);
      s.btn.notes.title = noting ? I18n.t('browser.notePicking', 'Пометка: щёлкните элемент на странице; Esc или эта кнопка — отмена')
        : I18n.t('browser.noteBtn', 'Пометить элемент — подпись «что поменять», пометки копятся и уходят агенту одним сообщением');
      s.btn.pick.classList.toggle('off', !s.picking && (!v || !to));
      s.btn.pick.classList.toggle('on', s.picking && !noting);
      s.btn.pick.title = s.picking && !noting ? I18n.t('browser.vyborElementaIdetSchelknite', 'Выбор элемента идёт — щёлкните элемент на странице; Esc или эта кнопка — отмена')
        : to ? I18n.t('browser.vybratElementOpisanieV', 'Выбрать элемент — описание в терминал агента') : I18n.t('browser.vybratElementVOkne', 'Выбрать элемент: в окне нет {names}', { names: picNames() });
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].classList.toggle('on', s.kind === k);
      // «Свои размеры» (t1146): видна, когда в «Настройках» есть свои; горит, когда вкладка в одном из них, подпись — его имя.
      const mine = sizeOf(s.kind);
      // t1953: кнопка видна всегда — в её меню ещё и разрешения агенту на проект.
      s.btn.more.classList.toggle('on', isCustom(s.kind));
      s.btn.more.title = isCustom(s.kind) && mine ? I18n.t('browser.vid', 'Вид: {v1}', { v1: `${/** @type {any} */ (mine).name} ${mine.width} × ${mine.height}` })
        : views.custom.length ? I18n.t('browser.svoiRazmeryIPrava', 'Свои размеры и разрешения агенту') : I18n.t('browser.pravaAgentu', 'Разрешения агенту для этого проекта');
      let dev = false;
      try { dev = !!v && v.isDevToolsOpened(); } catch {}
      s.btn.dev.classList.toggle('off', !v);
      s.btn.dev.classList.toggle('on', dev);
      s.btn.dev.title = dev ? I18n.t('browser.zakrytPanelRazrabotchika', 'Закрыть панель разработчика') : I18n.t('browser.panelRazrabotchikaStranicy', 'Панель разработчика страницы');
      // «Агенту» (t382): вкладка отдана агенту — подсвечена; действовать (kermach browser click, fill…) агент может только в такой.
      // «Только для меня» (t885): своё хранилище, агент в вкладке ничего не читает и не делает; «Агенту» тогда скрыта.
      s.btn.human.classList.toggle('on', s.human);
      s.btn.human.title = s.human ? I18n.t('browser.humanOn', 'Вкладка только для вас: отдельное хранилище, агент её не видит. Щёлкните, чтобы вернуть в общее (страница откроется заново).')
        : I18n.t('browser.humanOff', 'Сделать вкладку только для вас: отдельное хранилище, агент её не увидит и ничего в ней не сделает (страница откроется заново).');
      s.btn.agent.style.display = s.human ? 'none' : '';
      s.btn.agent.classList.toggle('on', s.agent);
      s.btn.agent.title = s.agent ? I18n.t('browser.agentuOn', 'Вкладка отдана агенту: Claude может нажимать, заполнять поля и открывать адреса в ней. Щёлкните, чтобы забрать.')
        : I18n.t('browser.agentuOff', 'Отдать вкладку агенту: Claude сможет нажимать, заполнять поля и открывать адреса в ней. Читать страницу он может и без этого.');
      // Вкладку открыл агент (t1954, kermach browser open): он же может её закрыть — человек видит это в подсказке кнопки.
      if (s.agent && s.byAgent) s.btn.agent.title += ' ' + I18n.t('browser.otkrylAgent', 'Эту вкладку открыл агент: он может закрыть её сам (kermach browser close).');
      // «Все сайты» (решение пользователя 09.10): видна при включённом «Агенту». Выключена — агент действует только на сайте, открытом при включении.
      s.btn.any.style.display = s.agent ? '' : 'none';
      s.btn.any.classList.toggle('on', s.any);
      s.btn.any.title = s.any ? I18n.t('browser.vseSaytyOn', 'Агент может уходить на другие сайты. Щёлкните, чтобы оставить только {v1}.', { v1: s.site || '?' })
        : I18n.t('browser.vseSaytyOff', 'Агент действует только на {v1}. Щёлкните, чтобы разрешить другие сайты.', { v1: s.site || '?' });
    }

    /**
     * Размер тега по виду (t207). «Компьютер» — тег во всё место вкладки, как до t207 (стили index.html). Узкий вид — тег шириной и высотой
     * из настроек по середине вкладки, сверху; не влез — прокрутка вкладки, а не уменьшение: снимок t201 — страница в своём размере.
     * @param {BTab} s
     */
    function layout(s) {
      const box = s.box.style;
      const v = s.view;
      const size = sizeOf(s.kind);
      if (!size) {
        box.display = box.justifyContent = box.alignItems = box.overflow = box.background = '';
        if (v) v.style.position = v.style.flex = v.style.width = v.style.height = '';
        return;
      }
      box.display = 'flex';
      box.justifyContent = 'safe center';
      box.alignItems = 'flex-start';
      box.overflow = 'auto';
      box.background = 'var(--view-back)';
      if (!v) return;
      v.style.position = 'static';
      v.style.flex = 'none';
      v.style.width = `${size.width / zoom}px`;
      v.style.height = `${size.height / zoom}px`;
    }

    /**
     * Вид гостю: userAgent и мобильный экран (главный процесс). userAgent сменился — перезагрузка: он действует со следующей загрузки.
     * Гостя ещё нет (страница не загрузилась) — вид применится по dom-ready.
     * @param {BTab} s
     */
    async function applyView(s) {
      layout(s);
      let id = 0;
      try { if (s.view) id = s.view.getWebContentsId(); } catch {}
      if (!id) return;
      const kind = s.kind;
      const r = await b.view(id, kind);
      if (dead || s.kind !== kind) return;
      if (!r || r.error) { note(s, I18n.t('browser.vidNePrimenen', 'Вид не применён: {v1}', { v1: r ? r.error : I18n.t('browser.netOtveta', 'нет ответа') })); return; }
      if (Number(r.zoom) > 0 && r.zoom !== zoom) { zoom = r.zoom; for (const x of list) layout(x); }
      if (r.changed) s.view.reload();
    }

    /**
     * Меню «Свои размеры» (t1146): пункт — имя и ширина × высота, щелчок — вид вкладки. Открыто — повторный щелчок по кнопке закрывает.
     * @param {BTab} s
     */
    function toggleMenu(s) {
      const m = s.menu;
      if (!m.hidden) { m.hidden = true; return; }
      m.innerHTML = '';
      for (const c of views.custom) {
        const it = document.createElement('div');
        it.className = 'bvitem';
        it.dataset.v = `c:${c.id}`;
        it.classList.toggle('on', s.kind === it.dataset.v);
        const a = document.createElement('span');
        a.textContent = c.name;
        const z = document.createElement('span');
        z.textContent = `${c.width} × ${c.height}`;
        it.append(a, z);
        it.onclick = () => { m.hidden = true; setView(s, `c:${c.id}`); };
        m.appendChild(it);
      }
      // Разрешения агенту на проект (t1953): свой класс, а не .bvitem — пункты своих размеров считает проверка t1146.
      if (views.custom.length) { const sep = document.createElement('div'); sep.className = 'bvsep'; m.appendChild(sep); }
      const cap = document.createElement('div');
      cap.className = 'bvcap';
      cap.textContent = I18n.t('browser.dlyaProekta', 'Для этого проекта:');
      m.appendChild(cap);
      // Один выключатель (t2036, Ростислав 17.11): вкладка, которую агент открыл сам, сразу с «Агенту» и «Все сайты».
      // Пункта «Агенту можно все сайты» больше нет; «Все сайты» на своей вкладке человек по-прежнему снимает кнопкой на панели.
      const it = document.createElement('div');
      it.className = 'bvperm';
      it.dataset.p = 'open';
      it.classList.toggle('on', perms.open);
      const box = document.createElement('span');
      box.className = 'bvbox';
      const t = document.createElement('span');
      t.textContent = I18n.t('browser.agentMozhetOtkryvat', 'Агент может сам открывать вкладки');
      it.title = I18n.t('browser.agentMozhetOtkryvatHint', 'Команда kermach browser open: агент открывает вкладку без вашего щелчка, сразу с «Агенту» и «Все сайты»');
      it.append(box, t);
      it.onclick = () => {
        b.setPerms({ open: !perms.open }).then((/** @type {any} */ r) => { if (r && !r.error) takePerms(r); m.hidden = true; })
          .catch((/** @type {any} */ e) => host.log(`разрешения агенту: ${e}`));
      };
      m.appendChild(it);
      // Общий вход с другими проектами (t1995): свой класс .bvshare — проверка t1953 считает пункты .bvperm.
      const sh = document.createElement('div');
      sh.className = 'bvshare';
      sh.classList.toggle('on', shared.on);
      sh.classList.toggle('off', shared.busy);
      const sbox = document.createElement('span');
      sbox.className = 'bvbox';
      const st = document.createElement('span');
      st.textContent = I18n.t('browser.obshchiyVhod', 'Общий вход с другими проектами');
      sh.title = I18n.t('browser.obshchiyVhodHint', 'Вошли на сайт в одном отмеченном проекте — вход есть во всех отмеченных. Вход во вкладке «только для вас» виден только во вкладках «только для вас». При включении входы этого проекта переносятся к отмеченным, если этого сайта у них ещё нет (страницы откроются заново)');
      sh.append(sbox, st);
      sh.onclick = () => {
        if (shared.busy) return;
        shared.busy = true;
        m.hidden = true;
        b.setShared(!shared.on).then((/** @type {any} */ r) => { shared.busy = false; if (r && !r.error) takeShared(r); else host.log(`общий вход: ${r ? r.error : 'нет ответа'}`); })
          .catch((/** @type {any} */ e) => { shared.busy = false; host.log(`общий вход: ${e}`); });
      };
      m.appendChild(sh);
      m.style.left = `${s.btn.more.offsetLeft}px`;
      m.hidden = false;
    }

    /**
     * Ответ «Общего входа» (t1995): { on, partition }. Хранилище сменилось — теги открытых вкладок сайта пересоздаются на новом:
     * хранилище тега после вставки не меняется (как «только для меня», t885). Страница при этом открывается заново.
     * @param {any} r
     */
    function takeShared(r) {
      if (!r || typeof r.partition !== 'string' || !r.partition) return;
      shared.on = r.on === true;
      if (r.partition === partition) return;
      partition = r.partition;
      for (const x of list) {
        if (!x.view) continue;
        const url = x.url;
        x.view.remove();
        x.view = null;
        if (url) attach(x, url);
        buttons(x);
      }
    }

    /** Переключить вид вкладки (t207). @param {BTab} s @param {string} kind 'desktop', 'mobile', 'tablet' или 'c:<id>' (t1146) */
    function setView(s, kind) {
      if (s.kind === kind) return;
      s.kind = kind;
      buttons(s);
      persist();
      applyView(s).catch((e) => host.log(`вид вкладки сайта: ${e}`));
    }

    /** Панель разработчика страницы сайта (t208): открыта — закрыть, нет — открыть отдельным окном. @param {BTab} s */
    function devtools(s) {
      const v = s.view;
      if (!v) return;
      try { if (v.isDevToolsOpened()) v.closeDevTools(); else v.openDevTools(); } catch (e) { note(s, I18n.t('browser.panelRazrabotchikaNeOtkrylas', 'Панель разработчика не открылась: {e}', { e: e })); }
    }

    /** Строка о неудаче рядом с адресом, на несколько секунд. @param {BTab} s @param {string} text */
    function note(s, text) {
      s.note.textContent = text;
      s.note.hidden = false;
      s.note.title = '';
      s.note.style.cursor = '';
      clearTimeout(Number(s.note.dataset.timer));
      s.note.dataset.timer = String(setTimeout(() => { if (s.dlAsk) { downloadAsk(s, s.dlAsk); return; } if (s.acts && s.acts.length && s.agentLine) showAgent(s); else s.note.hidden = true; }, NOTE_MS));
    }

    /** Строка «Агент: …» (t1236): последнее действие, остаётся до щелчка человека в странице. Щелчок по ней — список действий. @param {BTab} s */
    function showAgent(s) {
      const last = s.acts[s.acts.length - 1];
      clearTimeout(Number(s.note.dataset.timer));
      s.note.textContent = I18n.t('browser.agentDeystvuet', 'Агент: {v1}', { v1: last.text });
      s.note.title = I18n.t('browser.agentSpisok', 'Щелчок — последние действия агента');
      s.note.classList.add('agentline');
      s.note.style.cursor = 'pointer';
      s.note.hidden = false;
      if (s.actsBox && !s.actsBox.hidden) drawActs(s);
    }

    /** Гасит строку агента после щелчка человека в странице. @param {BTab} s */
    function hideAgent(s) {
      if (!s.agentLine) return;
      s.agentLine = false;
      s.note.hidden = true;
      s.note.classList.remove('agentline');
      s.note.style.cursor = '';
      s.note.title = '';
      if (s.actsBox) s.actsBox.hidden = true;
    }

    /** Список последних действий агента со временем. @param {BTab} s */
    function drawActs(s) {
      if (!s.actsBox) {
        s.actsBox = document.createElement('div');
        s.actsBox.className = 'bvmenu bacts';
        s.actsBox.hidden = true;
        s.actsBox.style.cssText = 'right:8px;left:auto;max-width:480px;max-height:320px;overflow-y:auto';
        /** @type {HTMLElement} */ (s.pane.querySelector('.bbar')).appendChild(s.actsBox);
      }
      s.actsBox.textContent = '';
      for (const a of [...s.acts].reverse()) {
        const row = document.createElement('div');
        row.className = 'bvitem';
        const t = document.createElement('span');
        t.textContent = a.text;
        const when = document.createElement('span');
        when.textContent = new Date(a.at).toLocaleTimeString();
        row.append(t, when);
        s.actsBox.appendChild(row);
      }
    }

    /** Размер для строки загрузки: КБ или МБ. @param {number} n */
    const size = (n) => (n >= 1048576 ? I18n.t('browser.mb', '{v1} МБ', { v1: (n / 1048576).toFixed(1) }) : I18n.t('browser.kb', '{v1} КБ', { v1: Math.max(1, Math.round(n / 1024)) }));
    /**
     * Строка о загрузке файла с сайта (t132; файл кладёт главный процесс в папку «Загрузки», plugins\browser\main.js).
     * @param {BTab} s @param {{ state?: unknown, name?: unknown, received?: unknown, total?: unknown }} m
     */
    /**
     * Вопрос «Сохранить файл?» (t2096): сайт начал загрузку, файл ждёт во временной папке. Строка у адреса остаётся до ответа,
     * кнопки «Сохранить» и «Не сохранять» отвечают главному процессу (browser:download-answer). Без ответа главный процесс отменит загрузку через 5 минут.
     * @param {BTab} s @param {any} m
     */
    function downloadAsk(s, m) {
      const id = String(m.id || '');
      if (!id) return;
      const name = String(m.name || '').slice(0, 200);
      const from = String(m.from || '').slice(0, 200);
      const total = Number(m.total) || 0;
      s.dlAsk = m;
      clearTimeout(Number(s.note.dataset.timer));
      s.note.classList.remove('agentline');
      s.note.title = '';
      s.note.style.cursor = '';
      s.note.style.maxWidth = '75%';
      const text = document.createElement('span');
      text.textContent = I18n.t('browser.dlAsk', 'Сайт {from} хочет сохранить файл {name}{size}. Сохранить в «Загрузки»?', { from: from, name: name, size: total ? ` (${size(total)})` : '' });
      /** @param {boolean} yes @param {string} label */
      const btn = (yes, label) => {
        const el = document.createElement('button');
        el.className = yes ? 'bnbtn main' : 'bnbtn';
        el.dataset.dl = yes ? 'yes' : 'no';
        el.style.marginLeft = '6px';
        el.textContent = label;
        el.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (s.dlAsk !== m) return;
          s.dlAsk = null;
          s.note.style.maxWidth = '';
          const r = await b.downloadAnswer(id, yes);
          if (r && r.error) note(s, I18n.t('browser.dlGone', 'Загрузки {name} уже нет: {error}', { name: name, error: r.error }));
          else if (!yes) note(s, I18n.t('browser.zagruzkaOtmenena', 'Загрузка отменена: {name}', { name: name }));
        });
        return el;
      };
      s.note.replaceChildren(text, btn(true, I18n.t('browser.dlSave', 'Сохранить')), btn(false, I18n.t('browser.dlNo', 'Не сохранять')));
      s.note.hidden = false;
    }

    function downloadNote(s, m) {
      if (m.state === 'ask') { downloadAsk(s, m); return; }
      // Ответа не было, а загрузка кончилась сама (вкладка ушла, 5 минут) — вопрос снимается.
      if (s.dlAsk && m.state !== 'start' && m.state !== 'progress') { s.dlAsk = null; s.note.style.maxWidth = ''; }
      const name = String(m.name || '').slice(0, 200);
      const got = Number(m.received) || 0;
      const total = Number(m.total) || 0;
      const text = m.state === 'start' ? I18n.t('browser.zagruzhaetsya', 'Загружается {name}…', { name: name })
        : m.state === 'progress' ? I18n.t('browser.zagruzhaetsya2', 'Загружается {name}… {v2}{v3}', { name: name, v2: size(got), v3: total ? I18n.t('browser.iz', ' из {v1}', { v1: size(total) }) : '' })
          : m.state === 'completed' ? I18n.t('browser.zagruzhenoVPapkuZagruzki', 'Загружено в папку «Загрузки»: {name}', { name: name })
            : m.state === 'cancelled' ? I18n.t('browser.zagruzkaOtmenena', 'Загрузка отменена: {name}', { name: name })
              : m.state === 'failed' ? I18n.t('browser.faylNeZagruzhenNe', 'Файл не загружен: {name} — не удалось выбрать место в папке «Загрузки».', { name: name })
                : I18n.t('browser.faylNeZagruzhenZagruzka', 'Файл не загружен: {name} — загрузка прервалась.', { name: name });
      note(s, text);
    }

    /**
     * «Скриншот» (t38): видимая часть страницы → PNG во временной папке (главный процесс) → путь в терминал агента, Enter не нажимается.
     * Получатель — host.agentTarget(): выбранная вкладка агента, иначе последняя выбранная. После вставки открывается вкладка агента:
     * там дописывают вопрос к картинке.
     * @param {BTab} s
     */
    async function shot(s) {
      const to = host.agentTarget();
      if (!to) { await loadPics(); note(s, I18n.t('browser.vOkneNetClaude', 'В окне нет {names} — снимок некуда вставить.', { names: picNames() })); return; }
      if (!s.view || s.view.hidden) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Сначала откройте страницу.')); return; }
      let id = 0;
      try { id = s.view.getWebContentsId(); } catch {}
      const r = id ? await b.shot(id) : { error: I18n.t('browser.stranicaEscheNeZagruzilas', 'страница ещё не загрузилась') };
      // Отмена в окне правки снимка (t201) — решение человека, не неудача: строки нет.
      if (r && r.error === 'отменено') return;
      if (!r || r.error) { note(s, I18n.t('browser.snimokNeSdelan', 'Снимок не сделан: {v1}', { v1: r ? r.error : I18n.t('browser.netOtveta', 'нет ответа') })); return; }
      // Получатель — заново: пока правили снимок, агент мог выйти или выбрали другую вкладку (t406, ревью). Есть ли агент сейчас, проверяет главный процесс.
      const now = host.agentTarget();
      if (!now || !(await host.pastePath(now, r.path))) { note(s, I18n.t('browser.vkladkaAgentaZakrylasSnimok', 'Вкладка агента закрылась — снимок не вставлен.')); return; }
      host.show(now);
    }

    /**
     * «Выбрать элемент» (t39): главный процесс включает подсветку в странице и ждёт щелчка. Описание элемента он чистит и собирает в текст
     * (grab.js), здесь текст уходит в терминал агента без Enter. Получатель — host.agentTarget() в момент щелчка: та же вкладка агента,
     * что для снимка. Повторное нажатие кнопки — отмена.
     * @param {BTab} s
     */
    async function pick(s) {
      let id = 0;
      try { if (s.view && !s.view.hidden) id = s.view.getWebContentsId(); } catch {}
      if (s.picking) { if (id) await b.pick(id, false); return; }
      if (!host.agentTarget()) { await loadPics(); note(s, I18n.t('browser.vOkneNetClaude2', 'В окне нет {names} — описание некуда вставить.', { names: picNames() })); return; }
      if (!id) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Сначала откройте страницу.')); return; }
      s.picking = true;
      s.pickKind = 'pick';
      buttons(s);
      // Фокус — в страницу: там ловится Esc.
      s.view.focus();
      /** @type {any} */
      let r;
      try { r = await b.pick(id, true); } finally { s.picking = false; buttons(s); }
      if (!r || r.cancelled) return;
      if (r.error) { note(s, I18n.t('browser.elementNeVybran', 'Элемент не выбран: {error}', { error: r.error })); return; }
      const to = host.agentTarget();
      if (!to || !(await host.pasteText(to, r.text))) { note(s, I18n.t('browser.vkladkaAgentaZakrylasOpisanie', 'Вкладка агента закрылась — описание не вставлено.')); return; }
      host.show(to);
    }

    /**
     * «Пометить элемент» (t1474): тот же выбор, что у «Выбрать элемент» (описание чистит главный процесс, grab.js), но описание не уходит сразу:
     * рядом с элементом — поле «Что поменять», «Добавить» кладёт пометку в список панели. Список уходит агенту кнопкой «Отправить агенту».
     * Подпись набирает человек в окне программы: страница до поля не достаёт. Повторное нажатие кнопки — отмена.
     * @param {BTab} s
     */
    async function notePick(s) {
      let id = 0;
      try { if (s.view && !s.view.hidden) id = s.view.getWebContentsId(); } catch {}
      if (s.picking) { if (id) await b.pick(id, false); return; }
      if (s.asking) { s.asking(); return; }
      if (!id) { note(s, I18n.t('browser.snachalaOtkroyteStranicu', 'Сначала откройте страницу.')); return; }
      if (s.notes.length >= NOTES_MAX) { note(s, I18n.t('browser.notesFull', 'Пометок уже {n} — отправьте или очистите список.', { n: NOTES_MAX })); return; }
      s.picking = true;
      s.pickKind = 'note';
      buttons(s);
      s.view.focus();
      /** @type {any} */
      let r;
      try { r = await b.pick(id, true); } finally { s.picking = false; s.pickKind = ''; buttons(s); }
      if (!r || r.cancelled) return;
      if (r.error || typeof r.text !== 'string') { note(s, I18n.t('browser.elementNeVybran', 'Элемент не выбран: {error}', { error: r.error || '?' })); return; }
      const text = await askNote(s, r.rect);
      if (text === null) return;
      s.notes.push({ text: r.text, short: String(r.short || ''), selector: String(r.selector || ''), note: noteClean(text) });
      drawNotes(s);
      badgesOut(s);
    }

    /**
     * Поле «Что поменять» у выбранного элемента. Ответ — подпись («» — без подписи) или null — «Отмена», Esc.
     * Место — под элементом по его месту в странице (rect от гостя), не влезает — над ним; поле всегда внутри окна.
     * @param {BTab} s @param {any} rect @returns {Promise<string | null>}
     */
    function askNote(s, rect) {
      return new Promise((resolve) => {
        const box = document.createElement('div');
        box.className = 'bnask';
        box.innerHTML = '<input spellcheck="false"><button class="bnbtn main" data-a="add"></button><button class="bnbtn" data-a="cancel"></button>';
        const input = /** @type {HTMLInputElement} */ (box.querySelector('input'));
        const add = /** @type {HTMLElement} */ (box.querySelector('[data-a="add"]'));
        const cancel = /** @type {HTMLElement} */ (box.querySelector('[data-a="cancel"]'));
        input.placeholder = I18n.t('browser.noteWhat', 'Что поменять');
        add.textContent = I18n.t('browser.noteAdd', 'Добавить');
        cancel.textContent = I18n.t('common.cancel', 'Отмена');
        s.pane.appendChild(box);
        const vr = s.view ? s.view.getBoundingClientRect() : s.box.getBoundingClientRect();
        const r = rect && typeof rect === 'object' ? rect : { x: 0, y: 0, width: 0, height: 0 };
        const bw = box.offsetWidth, bh = box.offsetHeight;
        let x = vr.left + (Number(r.x) || 0), y = vr.top + (Number(r.y) || 0) + (Number(r.height) || 0) + 6;
        if (y + bh > Math.min(innerHeight, vr.bottom)) y = vr.top + (Number(r.y) || 0) - bh - 6;
        x = Math.max(vr.left + 4, Math.min(x, innerWidth - bw - 8));
        y = Math.max(vr.top + 4, Math.min(y, innerHeight - bh - 8));
        box.style.left = `${Math.round(x)}px`;
        box.style.top = `${Math.round(y)}px`;
        const done = (/** @type {string | null} */ v) => { if (!box.isConnected) return; box.remove(); s.asking = null; resolve(v); };
        s.asking = () => done(null);
        add.onclick = () => done(input.value);
        cancel.onclick = () => done(null);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); done(input.value); } else if (e.key === 'Escape') { e.preventDefault(); done(null); }
          e.stopPropagation();
        });
        input.focus();
      });
    }

    /** Номера пометок на странице (t1474): весь список гостю через тег webview, preload гостя рисует их в своём закрытом слое. @param {BTab} s */
    function badgesOut(s) {
      try { if (s.view && s.notes) s.view.send('browser:marks-show', s.notes.map((m, i) => ({ n: i + 1, selector: m.selector }))); } catch {}
    }

    /** Список пометок на панели вкладки (t1474): номер, коротко элемент, подпись, «×»; сверху — «Отправить агенту» и «Очистить». @param {BTab} s */
    function drawNotes(s) {
      const box = s.notesBox;
      if (!box || !s.notes) return;
      box.hidden = !s.notes.length;
      box.textContent = '';
      if (!s.notes.length) return;
      const head = document.createElement('div');
      head.className = 'bnhead';
      const t = document.createElement('span');
      t.className = 't';
      t.textContent = s.sending ? I18n.t('browser.notesStarting', 'Запускаю агента — пометки уйдут, когда он будет готов…') : I18n.t('browser.notesCount', 'Пометки: {n}', { n: s.notes.length });
      const send = document.createElement('button');
      send.className = 'bnbtn main';
      send.dataset.a = 'send';
      send.textContent = `${I18n.t('browser.notesSend', 'Отправить агенту')} ▾`;
      send.disabled = !!s.sending;
      send.onclick = () => { sendNotes(s, send).catch((e) => host.log(`пометки: ${e}`)); };
      const clear = document.createElement('button');
      clear.className = 'bnbtn';
      clear.dataset.a = 'clear';
      clear.textContent = I18n.t('browser.notesClear', 'Очистить');
      clear.disabled = !!s.sending;
      clear.onclick = () => { s.notes = []; drawNotes(s); badgesOut(s); };
      head.append(t, send, clear);
      box.appendChild(head);
      for (const [i, m] of s.notes.entries()) {
        const row = document.createElement('div');
        row.className = 'bnitem';
        const n = document.createElement('span'); n.className = 'n'; n.textContent = String(i + 1);
        const el = document.createElement('span'); el.className = 'el'; el.textContent = m.short; el.title = m.selector;
        const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = m.note || I18n.t('browser.noteEmpty', '(без подписи)'); tx.title = m.note;
        const x = document.createElement('span'); x.className = 'x'; x.dataset.a = 'del'; x.textContent = '×'; x.title = I18n.t('browser.noteDel', 'Убрать пометку');
        x.onclick = () => { if (s.sending) return; s.notes.splice(i, 1); drawNotes(s); badgesOut(s); };
        row.append(n, el, tx, x);
        box.appendChild(row);
      }
    }

    /**
     * «Отправить агенту» (t1474): меню — открытые в окне агенты, понимающие картинки (pics), и «Новый Claude Code», «Новый Codex».
     * Все пометки одним текстом в терминал агента без Enter (как t39). Новый агент запускается только по выбору в меню — запуск тратит лимит;
     * текст уходит, когда агент готов принять ввод (host.newAgent ждёт строку ввода): во время запуска вставка теряется.
     * Список остаётся и после отправки, и после сбоя — убирает его только «Очистить».
     * @param {BTab} s @param {HTMLElement} at
     */
    async function sendNotes(s, at) {
      if (!s.notes.length || s.sending) return;
      const r = at.getBoundingClientRect();
      const agents = typeof host.agents === 'function' ? host.agents() : [];
      /** @type {any[]} */
      const items = agents.map((/** @type {{ sid: string, title: string }} */ a) => ({ id: `a:${a.sid}`, label: a.title }));
      if (items.length) items.push('-');
      items.push({ id: 'new:claude', label: I18n.t('browser.notesNewClaude', 'Новый Claude Code') }, { id: 'new:codex', label: I18n.t('browser.notesNewCodex', 'Новый Codex') });
      const choice = await w.Dialogs.menu(r.left, r.bottom + 4, items);
      if (typeof choice !== 'string' || !choice) return;
      const text = notesText(s.notes);
      let sid = '';
      if (choice.startsWith('a:')) sid = choice.slice(2);
      else if (choice.startsWith('new:') && typeof host.newAgent === 'function') {
        s.sending = true;
        drawNotes(s);
        try { sid = await host.newAgent(choice.slice(4)); } catch (e) { host.log(`пометки: агент не запущен: ${e}`); } finally { s.sending = false; drawNotes(s); }
        if (!sid) { note(s, I18n.t('browser.notesNoAgent', 'Агент не запустился или не дождался ввода — пометки не отправлены, список на месте.')); return; }
      }
      if (!sid || !(await host.pasteText(sid, text))) { note(s, I18n.t('browser.notesFailed', 'Вкладка агента закрылась — пометки не отправлены, список на месте.')); return; }
      host.log(`пометки: отправлено ${s.notes.length} одним текстом во вкладку ${sid}`);
      host.show(sid);
    }

    /** Адрес в закладках проекта. @param {string} url */
    const marked = (url) => !!url && marks.some((m) => m.url === url);
    /** Адрес коротко для списка в пустой вкладке: без схемы и www. @param {string} url */
    const shortUrl = (url) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

    /** Закладки поменялись — полоса, список в пустой вкладке и звёздочка у всех вкладок окна. */
    function redrawMarks() {
      for (const x of list) { drawMarks(x); msgText(x); buttons(x); }
    }

    /**
     * Ответ главного процесса о закладках: { marks, folders } (t1959) или прежний список закладок. Чужое — false, ничего не меняется.
     * @param {any} v
     */
    function takeMarks(v) {
      if (Array.isArray(v)) { marks = v; folders = []; return true; }
      if (!v || !Array.isArray(v.marks)) return false;
      marks = v.marks;
      folders = Array.isArray(v.folders) ? v.folders : [];
      return true;
    }

    /**
     * Все закладки и папки → главный процесс; он отвечает записанным (после своей проверки) и рассылает другим окнам проекта.
     * Полоса перерисовывается сразу, не дожидаясь ответа. @param {Mark[]} next @param {Folder[]} [nextFolders] без него — папки прежние
     */
    function saveMarks(next, nextFolders = folders) {
      marks = next;
      folders = nextFolders;
      redrawMarks();
      Promise.resolve().then(() => b.setMarks({ marks: next, folders: nextFolders })).then((/** @type {any} */ r) => {
        if (dead) return;
        if (!takeMarks(r)) { host.log(`закладки не сохранены: ${r && r.error || 'нет ответа'}`); return; }
        redrawMarks();
      }).catch((/** @type {any} */ e) => host.log(`закладки не сохранены: ${e}`));
    }

    /** Звёздочка: адреса нет в закладках — добавить в конец с заголовком страницы, есть — убрать. @param {BTab} s */
    function toggleMark(s) {
      if (!s.url) return;
      if (marked(s.url)) saveMarks(marks.filter((m) => m.url !== s.url));
      else saveMarks([...marks, { url: s.url, title: s.untitled ? shortUrl(s.url) : s.title }]);
    }

    /**
     * Открыть закладку. Пустая вкладка — сайт в ней. Вкладка с сайтом — новая вкладка рядом, а не в этой:
     * эта может быть отдана агенту («Агенту»), и админка в ней стала бы доступна агенту.
     * @param {BTab} s @param {string} url
     */
    function openMark(s, url) {
      closeFold(s);
      if (!s.url) { s.input.value = url; go(s); } else open({ url, select: true });
    }

    /** Закладка с другой папкой: '' — вне папок, поля folder тогда нет совсем (как в файле). @param {Mark} m @param {string} fid */
    const inFolder = (m, fid) => { const { folder, ...rest } = m; return fid ? { ...rest, folder: fid } : rest; };
    /** Папка закладки, если она есть в списке папок. @param {Mark} m */
    const folderOf = (m) => (m.folder && folders.some((f) => f.id === m.folder) ? m.folder : '');

    /**
     * Новая папка (t1959): окошко имени, папка — в конец списка папок. into — адрес закладки, которая сразу уходит в новую папку.
     * @param {string} [into]
     */
    async function newFolder(into) {
      const name = await w.Dialogs.rename({ value: '', title: I18n.t('browser.folderName', 'Имя папки'), max: 100 });
      if (dead || !name) return;
      const id = `f${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const next = [...folders, { id, name }];
      saveMarks(into ? marks.map((k) => (k.url === into ? inFolder(k, id) : k)) : marks, next);
    }

    /**
     * Правый щелчок по закладке: «Переименовать» — окошко имени, как у терминала; «Убрать из папки» у закладки в папке (t1959);
     * «Новая папка» — с этой закладкой внутри; «Удалить». @param {string} url @param {number} x @param {number} y
     */
    async function markMenu(url, x, y) {
      const D = w.Dialogs;
      const was = marks.find((k) => k.url === url);
      const items = [{ id: 'rename', label: I18n.t('common.rename', 'Переименовать'), icon: 'pen' }];
      if (was && folderOf(was)) items.push({ id: 'out', label: I18n.t('browser.folderOut', 'Убрать из папки'), icon: 'folder' });
      items.push({ id: 'folder', label: I18n.t('browser.folderNew', 'Новая папка'), icon: 'folder' });
      const pick = await D.menu(x, y, [...items, '-', { id: 'delete', label: I18n.t('common.delete', 'Удалить'), icon: 'trash', danger: true }]);
      const m = marks.find((k) => k.url === url);
      if (dead || !m) return;
      if (pick === 'delete') saveMarks(marks.filter((k) => k !== m));
      else if (pick === 'out') outOfFolder(url);
      else if (pick === 'folder') await newFolder(url);
      else if (pick === 'rename') {
        const title = await D.rename({ value: m.title, title: I18n.t('browser.markRename', 'Имя закладки'), max: 300 });
        const now = marks.find((k) => k.url === url);
        if (!dead && title && now) saveMarks(marks.map((k) => (k === now ? { ...k, title } : k)));
      }
    }

    /**
     * Правый щелчок по папке (t1959): «Переименовать»; «Удалить» — только у пустой папки, чтобы закладки не пропали вместе с ней; «Новая папка».
     * @param {string} fid @param {number} x @param {number} y
     */
    async function folderMenu(fid, x, y) {
      const D = w.Dialogs;
      const empty = !marks.some((k) => k.folder === fid);
      const items = [{ id: 'rename', label: I18n.t('common.rename', 'Переименовать'), icon: 'pen' }, { id: 'folder', label: I18n.t('browser.folderNew', 'Новая папка'), icon: 'folder' }];
      const pick = await D.menu(x, y, empty ? [...items, '-', { id: 'delete', label: I18n.t('common.delete', 'Удалить'), icon: 'trash', danger: true }] : items);
      const f = folders.find((k) => k.id === fid);
      if (dead || !f) return;
      if (pick === 'folder') await newFolder();
      else if (pick === 'delete') {
        // Пока меню было открыто, закладку могли перетащить в папку из другого окна: удаляется только всё ещё пустая.
        if (!marks.some((k) => k.folder === fid)) saveMarks(marks, folders.filter((k) => k.id !== fid));
      } else if (pick === 'rename') {
        const name = await D.rename({ value: f.name, title: I18n.t('browser.folderName', 'Имя папки'), max: 100 });
        if (!dead && name && folders.some((k) => k.id === fid)) saveMarks(marks, folders.map((k) => (k.id === fid ? { ...k, name } : k)));
      }
    }

    /**
     * Перенести закладку from перед to или после неё (порядок мышью). Закладка встаёт туда же, где to: в его папку или вне папок (t1959).
     * @param {string} from @param {string} to @param {boolean} after
     */
    function moveMark(from, to, after) {
      const m = marks.find((k) => k.url === from);
      if (!m || from === to) return;
      const next = marks.filter((k) => k !== m);
      const i = next.findIndex((k) => k.url === to);
      if (i < 0) return;
      next.splice(after ? i + 1 : i, 0, inFolder(m, folderOf(next[i])));
      saveMarks(next);
    }

    /** Закладку — в папку fid (t1959), последней в ней. @param {string} url @param {string} fid */
    function intoFolder(url, fid) {
      const m = marks.find((k) => k.url === url);
      if (!m || !folders.some((f) => f.id === fid) || m.folder === fid) return;
      saveMarks([...marks.filter((k) => k !== m), inFolder(m, fid)]);
    }

    /** Закладку — из папки на полосу, последней среди закладок вне папок (t1959). @param {string} url */
    function outOfFolder(url) {
      const m = marks.find((k) => k.url === url);
      if (!m || !folderOf(m)) return;
      saveMarks([...marks.filter((k) => k !== m), inFolder(m, '')]);
    }

    /** Перенести папку from перед to или после неё (порядок папок мышью). @param {string} from @param {string} to @param {boolean} after */
    function moveFolder(from, to, after) {
      const f = folders.find((k) => k.id === from);
      if (!f || from === to) return;
      const next = folders.filter((k) => k !== f);
      const i = next.findIndex((k) => k.id === to);
      if (i < 0) return;
      next.splice(after ? i + 1 : i, 0, f);
      saveMarks(marks, next);
    }

    /**
     * Элемент закладки: в полосе ('bar'), строкой в пустой вкладке ('row') или строкой раскрытой папки ('fold', t1959).
     * Щелчок — открыть, правый щелчок — меню, перетащить — порядок; бросили на закладку в папке — в эту папку, на закладку вне папок — из папки.
     * @param {BTab} s @param {Mark} m @param {'bar' | 'row' | 'fold'} kind
     */
    function markEl(s, m, kind) {
      const row = kind !== 'bar';
      const el = document.createElement('div');
      el.className = kind === 'bar' ? 'bmark' : kind === 'fold' ? 'bfrow' : folderOf(m) ? 'bmrow bmin' : 'bmrow';
      el.title = `${m.title}\n${m.url}`;
      el.draggable = true;
      if (kind !== 'row') el.innerHTML = glyph('globe', 12);
      for (const text of kind === 'row' ? [m.title, shortUrl(m.url)] : [m.title]) {
        const span = document.createElement('span');
        span.textContent = text;
        el.appendChild(span);
      }
      el.onclick = () => openMark(s, m.url);
      el.oncontextmenu = (ev) => { ev.preventDefault(); markMenu(m.url, ev.clientX, ev.clientY).catch((e) => host.log(`меню закладки: ${e}`)); };
      const side = (/** @type {DragEvent} */ ev) => {
        const r = el.getBoundingClientRect();
        return row ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
      };
      const unmark = () => el.classList.remove('dropa', 'dropb');
      el.addEventListener('dragstart', (ev) => {
        dragUrl = m.url;
        el.classList.add('drag');
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-kermach-mark', m.url); }
      });
      el.addEventListener('dragend', () => { dragUrl = ''; el.classList.remove('drag'); });
      el.addEventListener('dragover', (ev) => {
        if (!dragUrl || dragUrl === m.url) return;
        ev.preventDefault();
        ev.stopPropagation();
        const after = side(ev);
        el.classList.toggle('dropa', after);
        el.classList.toggle('dropb', !after);
      });
      el.addEventListener('dragleave', unmark);
      el.addEventListener('drop', (ev) => {
        if (!dragUrl) return;
        ev.preventDefault();
        ev.stopPropagation();
        unmark();
        const from = dragUrl;
        dragUrl = '';
        moveMark(from, m.url, side(ev));
      });
      return el;
    }

    /**
     * Папка (t1959): на полосе ('bar') — щелчок раскрывает список под полосой; в пустой вкладке ('row') — заголовок над её закладками.
     * Правый щелчок — меню папки. Бросили закладку — она уходит в папку; папку тянут на другую папку — порядок папок.
     * @param {BTab} s @param {Folder} f @param {'bar' | 'row'} kind
     */
    function folderEl(s, f, kind) {
      const el = document.createElement('div');
      el.className = kind === 'bar' ? `bmark bfold${s.fold === f.id ? ' open' : ''}` : 'bmrow bmfold';
      el.dataset.fold = f.id;
      el.title = f.name;
      el.innerHTML = glyph('folder', kind === 'bar' ? 12 : 14);
      const span = document.createElement('span');
      span.textContent = f.name;
      el.appendChild(span);
      if (kind === 'bar') el.onclick = () => { if (s.fold === f.id) closeFold(s); else { s.fold = f.id; drawMarks(s); } };
      el.oncontextmenu = (ev) => { ev.preventDefault(); ev.stopPropagation(); folderMenu(f.id, ev.clientX, ev.clientY).catch((e) => host.log(`меню папки: ${e}`)); };
      const side = (/** @type {DragEvent} */ ev) => {
        const r = el.getBoundingClientRect();
        return kind === 'row' ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
      };
      const unmark = () => el.classList.remove('dropa', 'dropb', 'dropin');
      el.draggable = kind === 'bar';
      el.addEventListener('dragstart', (ev) => {
        dragFold = f.id;
        el.classList.add('drag');
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/x-kermach-folder', f.id); }
      });
      el.addEventListener('dragend', () => { dragFold = ''; el.classList.remove('drag'); });
      el.addEventListener('dragover', (ev) => {
        if (dragUrl) { ev.preventDefault(); ev.stopPropagation(); el.classList.add('dropin'); return; }
        if (!dragFold || dragFold === f.id) return;
        ev.preventDefault();
        ev.stopPropagation();
        const after = side(ev);
        el.classList.toggle('dropa', after);
        el.classList.toggle('dropb', !after);
      });
      el.addEventListener('dragleave', unmark);
      el.addEventListener('drop', (ev) => {
        if (!dragUrl && !dragFold) return;
        ev.preventDefault();
        ev.stopPropagation();
        unmark();
        const url = dragUrl, fold = dragFold;
        dragUrl = dragFold = '';
        if (url) intoFolder(url, f.id); else moveFolder(fold, f.id, side(ev));
      });
      return el;
    }

    /**
     * Свернуть раскрытую папку вкладки (t1959). Полоса не перерисовывается: сворачивание идёт и по mousedown,
     * и замена кнопок под мышью съела бы щелчок по закладке на полосе. @param {BTab} s
     */
    function closeFold(s) {
      s.fold = '';
      if (s.foldBox) { s.foldBox.hidden = true; s.foldBox.replaceChildren(); }
      for (const el of s.bar.querySelectorAll('.bfold.open')) el.classList.remove('open');
    }

    /**
     * Список раскрытой папки под её кнопкой на полосе (t1959). Список — в панели вкладки, а не в полосе: у полосы overflow hidden, внутри он обрезался бы.
     * Папки больше нет (удалили в другом окне) — список закрыт. @param {BTab} s
     */
    function drawFold(s) {
      if (!s.foldBox) {
        const box = document.createElement('div');
        box.className = 'bfoldbox';
        box.hidden = true;
        s.pane.appendChild(box);
        s.foldBox = box;
      }
      const box = s.foldBox;
      const btn = s.fold && !s.bar.hidden ? /** @type {HTMLElement | null} */ (s.bar.querySelector(`.bfold[data-fold="${s.fold}"]`)) : null;
      if (!btn) { s.fold = ''; box.hidden = true; box.replaceChildren(); return; }
      const inside = marks.filter((m) => m.folder === s.fold);
      if (inside.length) box.replaceChildren(...inside.map((m) => markEl(s, m, 'fold')));
      else {
        const empty = document.createElement('div');
        empty.className = 'bfempty';
        empty.textContent = I18n.t('browser.folderEmpty', 'Папка пуста — перетащите сюда закладку');
        box.replaceChildren(empty);
      }
      box.hidden = false;
      box.style.top = `${s.bar.offsetTop + s.bar.offsetHeight}px`;
      box.style.left = `${Math.max(0, Math.min(s.bar.offsetLeft + btn.offsetLeft - s.bar.scrollLeft, s.pane.clientWidth - box.offsetWidth - 4))}px`;
    }

    /**
     * Полоса закладок под адресом: сначала папки (t1959), потом закладки вне папок. Нет ни закладок, ни папок — полосы нет, место не занимает.
     * Раскрытая папка остаётся раскрытой и после записи закладок: список рисуется заново.
     * @param {BTab} s
     */
    function drawMarks(s) {
      s.bar.replaceChildren(...folders.map((f) => folderEl(s, f, 'bar')), ...marks.filter((m) => !folderOf(m)).map((m) => markEl(s, m, 'bar')));
      s.bar.hidden = !marks.length && !folders.length;
      drawFold(s);
    }

    /** Тег webview — только когда есть адрес: пустая вкладка ждёт ввода. @param {BTab} s @param {string} url */
    function attach(s, url) {
      const v = document.createElement('webview');
      // Хранилище и разрешение новых окон — до вставки в окно: потом тег их не меняет.
      // allowpopups нужен, чтобы главный процесс узнал о новом окне (setWindowOpenHandler); окно он всё равно не открывает.
      v.setAttribute('partition', s.human ? `${partition}-human` : partition);
      v.setAttribute('allowpopups', '');
      v.setAttribute('src', url);
      const nav = (/** @type {string} */ u) => {
        if (!u || u === s.url) { buttons(s); return; }
        s.url = u;
        host.setTab(s.sid, { url: u });
        if (document.activeElement !== s.input) s.input.value = u;
        buttons(s);
        persist();
      };
      v.addEventListener('did-navigate', (/** @type {any} */ e) => nav(e.url));
      v.addEventListener('did-navigate-in-page', (/** @type {any} */ e) => { if (e.isMainFrame) nav(e.url); });
      v.addEventListener('page-title-updated', (/** @type {any} */ e) => {
        const title = String(e.title || '').slice(0, 300);
        if (!title || title === s.title) return;
        s.title = title;
        s.untitled = false;
        host.setTab(s.sid, { title });
        persist();
      });
      v.addEventListener('did-stop-loading', () => buttons(s));
      // Вид (t207) — на каждой новой странице: после перезагрузки гость тот же, после краха — новый.
      v.addEventListener('dom-ready', () => { if (s.kind !== 'desktop') applyView(s).catch((e) => host.log(`вид вкладки сайта: ${e}`)); });
      // Номера пометок (t1474) — заново на каждой странице: новая страница слоя с номерами не имеет.
      v.addEventListener('dom-ready', () => badgesOut(s));
      v.addEventListener('devtools-opened', () => buttons(s));
      v.addEventListener('devtools-closed', () => buttons(s));
      // Клавиши вкладок из страницы (t131): Ctrl+Tab, Ctrl+PgUp / PgDn, конец выбора и отмена. Страница окна (host.tabKey) переключает вкладки
      // так же, как по клавишам терминала (t59).
      v.addEventListener('ipc-message', (/** @type {any} */ e) => {
        const [kind, shift] = e.args || [];
        if (e.channel === 'browser:tab-key' && TAB_KEYS.has(kind) && typeof host.tabKey === 'function') host.tabKey(kind, !!shift, s.sid);
        if (e.channel === 'browser:download' && kind && typeof kind === 'object') downloadNote(s, kind);
        if (e.channel === 'browser:human') hideAgent(s);
      });
      v.addEventListener('did-fail-load', (/** @type {any} */ e) => {
        // -3 — загрузку прервал новый переход, это не ошибка.
        if (e.isMainFrame && e.errorCode !== -3) host.log(`страница не открылась (${e.errorCode} ${e.errorDescription}): ${String(e.validatedURL).slice(0, 200)}`);
      });
      s.msg.hidden = true;
      s.view = v;
      layout(s);
      s.box.appendChild(v);
      buttons(s);
    }

    /** Строка посреди пустой вкладки: приглашение ввести адрес или «это не адрес»; под ней — закладки проекта (t881). @param {BTab} s */
    function msgText(s) {
      const text = s.badUrl ? I18n.t('browser.etoNeAdresSayta', 'Это не адрес сайта. Откроются только адреса http и https.')
        : marks.length ? I18n.t('browser.markEmpty', 'Введите адрес сайта или откройте закладку проекта.')
          : I18n.t('browser.vvediteAdresSaytaI', 'Введите адрес сайта и нажмите Enter.');
      if (!marks.length) { s.msg.textContent = text; return; }
      const box = document.createElement('div');
      box.className = 'bmlist';
      const head = document.createElement('div');
      head.className = 'bmhead';
      head.textContent = text;
      // Папки (t1959): заголовок папки и под ним её закладки с отступом, потом закладки вне папок — как на полосе.
      const rows = folders.flatMap((f) => [folderEl(s, f, 'row'), ...marks.filter((m) => m.folder === f.id).map((m) => markEl(s, m, 'row'))]);
      box.append(head, ...rows, ...marks.filter((m) => !folderOf(m)).map((m) => markEl(s, m, 'row')));
      s.msg.replaceChildren(box);
    }

    /**
     * Надписи панели вкладки на текущем языке (t287): при открытии и после смены языка, без переоткрытия вкладки.
     * Вкладка, которой сайт ещё не дал заголовка, — и имя «Новая вкладка»: это подпись, а не заголовок сайта.
     * @param {BTab} s
     */
    function label(s) {
      s.btn.back.title = I18n.t('browser.nazad', 'Назад');
      s.btn.fwd.title = I18n.t('browser.vpered', 'Вперёд');
      s.btn.reload.title = I18n.t('browser.obnovit', 'Обновить');
      s.input.placeholder = I18n.t('browser.adresSayta', 'Адрес сайта');
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].title = I18n.t('browser.vid', 'Вид: {v1}', { v1: viewTitle(k) });
      /** @type {HTMLElement} */ (s.btn.agent.querySelector('span')).textContent = I18n.t('browser.agentu', 'Агенту');
      /** @type {HTMLElement} */ (s.btn.any.querySelector('span')).textContent = I18n.t('browser.vseSayty', 'Все сайты');
      msgText(s);
      drawNotes(s);
      if (s.untitled) {
        s.title = I18n.t('browser.novayaVkladka', 'Новая вкладка');
        host.setTab(s.sid, { title: s.title });
      }
      buttons(s);
    }

    /** Перейти по тому, что набрали в строке. @param {BTab} s */
    function go(s) {
      const url = toUrl(s.input.value);
      if (!url) { s.msg.hidden = false; s.badUrl = true; msgText(s); if (s.view) s.view.hidden = true; return; }
      s.msg.hidden = true;
      if (s.view) { s.view.hidden = false; s.view.loadURL(url); } else attach(s, url);
      s.url = url;
      host.setTab(s.sid, { url });
      s.input.value = url;
      s.input.blur();
      s.view.focus();
      persist();
    }

    /**
     * Новая вкладка сайта. Без адреса — пустая, курсор в адресной строке.
     * pos — место в полосе из файла (t133). Вкладка из файла без места — после терминалов (Infinity); новая (без id) — в конец полосы.
     * view — вид из файла (t207), нет — «Компьютер». agent — отметка «Агенту» из файла (t382); новая вкладка не отдана.
     * byAgent (t1954) — вкладку открыл агент командой kermach browser open: только такую он может закрыть сам. Держится, пока вкладка отдана агенту.
     * @param {{ id?: string, url?: string, title?: string, pos?: number, view?: string, agent?: boolean, human?: boolean, site?: string, any?: boolean, byAgent?: boolean, select: boolean }} o
     */
    function open(o) {
      const sid = o.id || `b:${crypto.randomUUID()}`;
      /** @type {BTab} */
      const s = /** @type {any} */ ({ sid, url: '', title: o.title || I18n.t('browser.novayaVkladka', 'Новая вкладка'), untitled: !o.title, badUrl: false, view: null, picking: false,
        kind: o.view && sizeOf(o.view) ? o.view : 'desktop', agent: o.agent === true, site: typeof o.site === 'string' ? o.site : '', any: o.agent === true && o.any === true, byAgent: o.agent === true && o.byAgent === true });
      s.human = o.human === true;
      if (s.human) { s.agent = false; s.any = false; s.site = ''; s.byAgent = false; }
      // Окно может попросить фокус ещё внутри addTab (раскладка восстанавливает часть с фокусом, t419), когда поля ввода и страницы ещё нет:
      // тогда фокус ставится в конце open(), если вкладка всё ещё выбрана.
      let focusLater = false;
      const focus = () => {
        if (!s.input) { focusLater = true; return; }
        if (s.view && !s.view.hidden) s.view.focus(); else s.input.focus();
      };
      const tab = host.addTab({
        sid, kind: 'browser', title: s.title, icon: 'globe', color: COLOR,
        pos: o.id ? (Number.isInteger(o.pos) ? o.pos : Infinity) : undefined,
        focus,
        close: () => {
          if (s.busyTimer) { clearTimeout(s.busyTimer); s.busyTimer = 0; }
          const i = list.indexOf(s);
          if (i >= 0) list.splice(i, 1);
          persist();
        },
      });
      s.tab = tab;
      s.savedPos = tab.pos;
      s.pane = tab.pane;
      // Надписи панели ставит label(s): при открытии и после смены языка (t287).
      s.pane.innerHTML = `<div class="bbar"><div class="bb" data-b="back">${glyph('back')}</div>`
        + `<div class="bb" data-b="fwd">${glyph('fwd')}</div><div class="bb" data-b="reload">${glyph('reload')}</div>`
        + `<input spellcheck="false"><span class="bnote" hidden></span><div class="bb" data-b="mark" style="margin-left:2px">${glyph('mark')}</div>`
        + `<div class="bb" data-b="out">${glyph('out')}</div>`
        + `<div class="bb" data-b="desktop" style="margin-left:6px">${glyph('desktop')}</div>`
        + `<div class="bb" data-b="mobile">${glyph('mobile')}</div>`
        + `<div class="bb" data-b="tablet">${glyph('tablet')}</div>`
        + `<div class="bb" data-b="more">${glyph('more')}</div><div class="bvmenu" hidden></div>`
        + `<div class="bb" data-b="human" style="margin-left:6px">${glyph('lock')}</div>`
        + `<div class="bb" data-b="agent" style="width:auto;padding:0 7px 0 5px;gap:4px;margin-left:6px">${glyph('agent')}<span></span></div>`
        + `<div class="bb" data-b="any" style="width:auto;padding:0 7px;margin-left:2px;display:none"><span></span></div>`
        + `<div class="bb" data-b="dev" style="margin-left:6px">${glyph('dev')}</div>`
        + `<div class="bb" data-b="pick">${glyph('pick')}</div><div class="bb" data-b="notes">${glyph('notes')}</div><div class="bb" data-b="shot">${glyph('shot')}</div></div>`
        + `<div class="bmarks" hidden></div><div class="bnotes" hidden></div><div class="bview"><div class="bmsg"></div></div>`;
      s.input = /** @type {HTMLInputElement} */ (s.pane.querySelector('input'));
      s.bar = /** @type {HTMLElement} */ (s.pane.querySelector('.bmarks'));
      s.msg = /** @type {HTMLElement} */ (s.pane.querySelector('.bmsg'));
      s.box = /** @type {HTMLElement} */ (s.pane.querySelector('.bview'));
      s.note = /** @type {HTMLElement} */ (s.pane.querySelector('.bnote'));
      s.menu = /** @type {HTMLElement} */ (s.pane.querySelector('.bvmenu'));
      s.acts = [];
      s.agentLine = false;
      s.note.addEventListener('click', () => {
        if (!s.agentLine) return;
        drawActs(s);
        s.actsBox.hidden = !s.actsBox.hidden;
      });
      s.btn = /** @type {any} */ ({});
      for (const el of s.pane.querySelectorAll('.bb')) s.btn[/** @type {'back'} */ (/** @type {HTMLElement} */ (el).dataset.b)] = /** @type {HTMLElement} */ (el);
      label(s);
      drawMarks(s);
      // Полоса прокрутки у закладок скрыта, а обычное колесо (deltaY) сам Chromium вбок не крутит (t890). Тачпад и колесо вбок (deltaX) — как есть.
      s.bar.addEventListener('wheel', (e) => {
        if (e.deltaX || !e.deltaY || s.bar.scrollWidth <= s.bar.clientWidth) return;
        s.bar.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
      // Папки (t1959): закладку из папки бросили на пустое место полосы — она уходит из папки в конец полосы.
      // Правый щелчок по пустому месту полосы — «Новая папка». Прокрутили полосу — раскрытый список встаёт под свою кнопку.
      s.bar.addEventListener('dragover', (e) => {
        const m = dragUrl ? marks.find((k) => k.url === dragUrl) : null;
        if (!m || !folderOf(m)) return;
        e.preventDefault();
        s.bar.classList.add('dropin');
      });
      s.bar.addEventListener('dragleave', (e) => { if (e.target === s.bar) s.bar.classList.remove('dropin'); });
      s.bar.addEventListener('drop', (e) => {
        s.bar.classList.remove('dropin');
        if (!dragUrl) return;
        e.preventDefault();
        const url = dragUrl;
        dragUrl = '';
        outOfFolder(url);
      });
      s.bar.addEventListener('contextmenu', (e) => {
        if (e.target !== s.bar) return;
        e.preventDefault();
        w.Dialogs.menu(e.clientX, e.clientY, [{ id: 'folder', label: I18n.t('browser.folderNew', 'Новая папка'), icon: 'folder' }])
          .then((/** @type {string | null} */ pick) => (pick === 'folder' ? newFolder() : undefined)).catch((/** @type {any} */ err) => host.log(`новая папка: ${err}`));
      });
      s.bar.addEventListener('scroll', () => { if (s.fold) drawFold(s); });
      // Щелчок мимо раскрытой папки и её кнопки — папка сворачивается, как меню. Esc — тоже.
      s.pane.addEventListener('mousedown', (e) => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (s.fold && !(s.foldBox && s.foldBox.contains(t)) && !t.closest('.bfold')) closeFold(s);
      });
      s.pane.addEventListener('keydown', (e) => { if (e.key === 'Escape' && s.fold) closeFold(s); });
      s.btn.mark.onclick = () => toggleMark(s);
      // Адрес открывает главный процесс (link:open, main.js): только http(s), в браузере Windows по умолчанию.
      s.btn.out.onclick = () => {
        if (!/^https?:\/\//i.test(s.url)) return;
        host.bridge.openLink(s.url, 'browser').then((/** @type {any} */ r) => { if (r && r.error) host.log(`открыть в браузере: ${r.error}`); }, (/** @type {any} */ e) => host.log(`открыть в браузере: ${e}`));
      };
      s.btn.back.onclick =() => { try { if (s.view && s.view.canGoBack()) s.view.goBack(); } catch {} };
      s.btn.fwd.onclick = () => { try { if (s.view && s.view.canGoForward()) s.view.goForward(); } catch {} };
      s.btn.reload.onclick = () => { if (s.view) s.view.reload(); };
      s.btn.shot.onclick = () => { shot(s).catch((e) => host.log(`снимок: ${e}`)); };
      s.btn.pick.onclick = () => { pick(s).catch((e) => host.log(`выбор элемента: ${e}`)); };
      s.notesBox = /** @type {HTMLElement} */ (s.pane.querySelector('.bnotes'));
      s.notes = [];
      s.btn.notes.onclick = () => { notePick(s).catch((e) => host.log(`пометка: ${e}`)); };
      // Подсказка без получателя называет агентов из каталога (t438): список — при первом наведении, потом подсказка перерисуется.
      for (const k of /** @type {const} */ (['shot', 'pick'])) s.btn[k].addEventListener('mouseenter', () => { if (!picTitles) loadPics().then(() => buttons(s)); });
      // Подсказка появляется раньше, чем приходит список, — первое наведение показало бы общую фразу (t443). Поэтому список читается
      // заранее, через PICS_EARLY_MS после открытия вкладки сайта: не на открытии окна и только в окне, где есть вкладка сайта.
      setTimeout(() => { if (!picTitles) loadPics().then(() => { if (picTitles) buttons(s); }); }, PICS_EARLY_MS);
      for (const k of /** @type {const} */ (['desktop', 'mobile', 'tablet'])) s.btn[k].onclick = () => setView(s, k);
      s.btn.more.onclick = () => toggleMenu(s);
      // Щелчок мимо меню своих размеров закрывает его.
      s.pane.addEventListener('mousedown', (e) => { if (s.actsBox && !s.actsBox.hidden && !s.actsBox.contains(/** @type {Node} */ (e.target)) && !s.note.contains(/** @type {Node} */ (e.target))) s.actsBox.hidden = true; if (!s.menu.hidden && !s.menu.contains(/** @type {Node} */ (e.target)) && !s.btn.more.contains(/** @type {Node} */ (e.target))) s.menu.hidden = true; });
      s.btn.dev.onclick = () => devtools(s);
      // Включили «Агенту» — вкладка привязана к сайту, открытому сейчас; выключили — «Все сайты» тоже выключается.
      // Человек забрал вкладку («Агенту» выключил) — она больше не агентская: закрыть её агент уже не может, даже если включат снова (t1954).
      s.btn.agent.onclick = () => { s.agent = !s.agent; s.site = s.agent ? siteOf(s.url) : ''; if (!s.agent) { s.any = false; s.byAgent = false; } buttons(s); persist(); };
      // «Только для меня» (t885): хранилище гостя задаётся до вставки тега, поэтому тег пересоздаётся — страница открывается заново.
      s.btn.human.onclick = () => {
        s.human = !s.human;
        if (s.human) { s.agent = false; s.any = false; s.site = ''; s.byAgent = false; }
        if (s.view) { const url = s.url; s.view.remove(); s.view = null; if (url) attach(s, url); }
        buttons(s); persist();
      };
      s.btn.any.onclick = () => { s.any = !s.any; buttons(s); persist(); };
      s.input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); go(s); }
        // Esc — вернуть в строку текущий адрес.
        else if (ev.key === 'Escape') { ev.preventDefault(); s.input.value = s.url; s.input.select(); }
      });
      s.input.addEventListener('focus', () => s.input.select());
      list.push(s);
      const url = o.url ? toUrl(o.url) : '';
      layout(s);
      if (url) { s.input.value = url; s.url = url; host.setTab(sid, { url }); attach(s, url); } else buttons(s);
      if (focusLater && host.isActive(sid)) focus();
      if (o.select) host.show(sid);
      persist();
      return s;
    }

    // Пункт «Браузер» в «+» — после списка вкладок; до того пустая функция. Повторный addButton с тем же id меняет надпись на месте (t304).
    let plus = () => {};
    // Сменили язык (t287) — надписи панелей открытых вкладок и пункт «+» (t323) на новом языке, вкладки не переоткрываются.
    offs.push(I18n.onChange(() => { for (const x of list) label(x); plus(); }));

    // Размеры видов и масштаб окна (t207) — до вкладок из файла: тег узкого вида сразу получает свою ширину.
    // Закладки (t881) — тоже до вкладок: полоса и список в пустой вкладке рисуются при открытии.
    Promise.all([b.list(), b.views().catch(() => null), host.bridge.settings.get().catch(() => null), b.marks().catch(() => null), b.perms ? b.perms().catch(() => null) : null, b.shared ? b.shared().catch(() => null) : null]).then(([/** @type {any} */ r, /** @type {any} */ v, /** @type {any} */ st, /** @type {any} */ mk, /** @type {any} */ pm, /** @type {any} */ sd]) => {
      if (v && v.mobile && v.tablet) views = { ...v, custom: Array.isArray(v.custom) ? v.custom : [] };
      takeMarks(mk);
      if (pm && !pm.error) takePerms(pm);
      if (sd && !sd.error) shared.on = sd.on === true;
      if (st && Number(st.uiZoom) > 0) zoom = Number(st.uiZoom) / 100;
      if (dead) return;
      if (!r || r.error) { host.log(`вкладки сайта не получены: ${r ? r.error : 'нет ответа'}`); return; }
      partition = String(r.partition);
      for (const x of r.tabs) open({ id: x.id, url: x.url, title: x.title, pos: x.pos, view: x.view, agent: x.agent, human: x.human, site: x.site, any: x.any, byAgent: x.byAgent, select: false });
      plus = () => host.addButton('addBrowser', I18n.t('browser.brauzer', 'Браузер'), () => open({ select: true }), { icon: 'globe', color: COLOR });
      plus();
      // Агент открылся или закрылся — «Скриншот» и «Выбрать элемент» становятся доступными или нет.
      // Закрыли вкладку левее — страница сдвинула места вкладок сайта (t133): файл переписывается.
      // Размеры видов поменяли в «Настройках» (t207) — вкладки в узком виде меняют размер сразу, без перезапуска.
      offs.push(b.onViews((/** @type {any} */ v) => {
        if (dead || !v || !v.mobile || !v.tablet) return;
        views = { ...v, custom: Array.isArray(v.custom) ? v.custom : [] };
        for (const x of list) {
          x.menu.hidden = true;
          // Свой размер вкладки удалили в «Настройках» (t1146) — вкладка возвращается в «Компьютер».
          if (isCustom(x.kind) && !sizeOf(x.kind)) { setView(x, 'desktop'); continue; }
          buttons(x);
          if (x.kind !== 'desktop') applyView(x).catch((e) => host.log(`вид вкладки сайта: ${e}`));
        }
      }));
      // Закладки записало другое окно этого проекта (t881) — полоса здесь та же.
      offs.push(b.onMarks((/** @type {any} */ v) => { if (!dead && takeMarks(v)) redrawMarks(); }));
      // Разрешения агенту поменяли в другом окне этого проекта (t1953) — меню здесь покажет новые.
      if (b.onPerms) offs.push(b.onPerms((/** @type {any} */ v) => { if (!dead && v && !v.error) takePerms(v); }));
      // «Общий вход» (t1995) переключили в другом окне этого проекта — вкладки здесь переходят на новое хранилище.
      if (b.onShared) offs.push(b.onShared((/** @type {any} */ v) => { if (!dead && v && !v.error) takeShared(v); }));
      // Шрифт окон (масштаб окна) поменяли — тег узкого вида пересчитывается, чтобы страница осталась своей ширины.
      offs.push(host.bridge.settings.onChanged((/** @type {any} */ st) => {
        const z = Number(st && st.uiZoom) / 100;
        if (dead || !(z > 0) || z === zoom) return;
        zoom = z;
        for (const x of list) layout(x);
      }));
      host.onChange(() => {
        for (const x of list) { buttons(x); reveal(x); }
        if (list.some((x) => x.tab.pos !== x.savedPos)) persist();
        const on = list.find((x) => host.isActive(x.sid));
        if (on) shown = on.sid;
      });
      // Сайт открыл ссылку в новом окне: новая вкладка сайта; фоновая (Ctrl+щелчок) — без перехода на неё.
      // Новая вкладка наследует от вкладки-родителя (t1975, решение главной сессии 16.11):
      // - родитель «только для меня» — новая тоже: адрес с одноразовым ключом агенту не виден. Главный процесс шлёт human по хранилищу гостя,
      //   окно добавляет свою отметку родителя — хватает любой;
      // - родителя открыл агент (byAgent) — новую тоже «открыл агент»: он может её закрыть и убрать за собой. «Агенту» и «Все сайты» — от родителя,
      //   не шире: сайт родителя, а не сайта нового адреса;
      // - родитель — вкладка человека (даже с «Агенту») — новая обычная вкладка человека, без отметок.
      offs.push(b.onOpen((/** @type {{ url: string, activate: boolean, guest?: number, human?: boolean }} */ m) => {
        if (dead) return;
        const from = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === m.guest; } catch { return false; } });
        if (m.human === true || (from && from.human)) { open({ url: m.url, human: true, select: !!m.activate }); return; }
        if (from && from.agent && from.byAgent) {
          const s = open({ url: m.url, agent: true, site: from.site, any: from.any, byAgent: true, select: !!m.activate });
          buttons(s);
          return;
        }
        open({ url: m.url, select: !!m.activate });
      }));
      // Адрес из терминала (t58, договор spikes\t58-links\browser-api.md) — новой вкладкой сайта в конце полосы, как в Орке.
      // Только http и https целиком: текст без схемы не дописывается, как в адресной строке, — из вывода адрес приходит целиком.
      // Функции нет, пока список вкладок не пришёл: terminal.js тогда открывает адрес обычным браузером.
      w.KermachBrowserOpen = (/** @type {unknown} */ url, /** @type {{ select?: boolean }} */ o) => {
        let href = '';
        if (typeof url === 'string' && url.length <= 4096) {
          try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
        }
        if (!href) return { ok: false, error: I18n.t('browser.nuzhenAdresHttpIli', 'нужен адрес http или https, до 4096 знаков') };
        const s = open({ url: href, select: !o || o.select !== false });
        return { ok: true, sid: s.sid };
      };
      // kermach browser open (t1953): новая вкладка сайта сразу отдана агенту — «Агенту» на сайте адреса, any — ещё и «Все сайты»
      // (с t2036 cli.js всегда передаёт any = true: вкладка агента сразу со всеми разрешениями).
      // Разрешения проверяет главный процесс (cli.js, perms.js) до вызова. Вкладка открывается в фоне: на виду у человека остаётся его вкладка.
      // Ответ — когда у тега есть гость (номер нужен команде для поиска вкладки); не дождались за 10 с — guest 0.
      w.KermachBrowserAgentOpen = async (/** @type {unknown} */ url, /** @type {unknown} */ any) => {
        let href = '';
        if (typeof url === 'string' && url.length <= 4096) {
          try { const u = new URL(url); if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href; } catch {}
        }
        if (!href) return { ok: false, error: 'bad-url' }; // текст для агента пишет cli.js: он проверяет адрес раньше окна
        const s = open({ url: href, agent: true, site: siteOf(href), any: any === true, byAgent: true, select: false });
        buttons(s);
        busy(s, true); busy(s, false); // новая вкладка агента мигает, как после команды (t1961)
        for (let i = 0; i < 100 && !dead; i++) {
          try { if (s.view) { const guest = s.view.getWebContentsId(); if (guest) return { ok: true, sid: s.sid, guest }; } } catch {}
          await new Promise((r) => setTimeout(r, 100));
        }
        return { ok: true, sid: s.sid, guest: 0 };
      };
      // Вкладки сайта для команды kermach browser (t381): главный процесс берёт их отсюда (plugins\browser\cli.js, tabsOf) —
      // порядок в полосе и какая на виду знает только окно. guest — номер гостя тега; 0 — пустая вкладка без адреса.
      // Активная — показанная сейчас, иначе показанная последней; закрыли её — первая вкладка с адресом станет ей у команды.
      w.KermachBrowserTabs = () => {
        const live = list.some((x) => x.sid === shown) ? shown : '';
        return [...list].sort((x, y) => (Number(x.tab.pos) || 0) - (Number(y.tab.pos) || 0)).map((x) => {
          let guest = 0;
          try { if (x.view) guest = x.view.getWebContentsId(); } catch {}
          return { guest, url: x.url, title: x.untitled ? '' : x.title, active: x.sid === live, agent: x.agent, human: x.human, site: x.site, any: x.any, byAgent: x.agent && x.byAgent && !x.human };
        });
      };
      // kermach browser close (t1954): закрыть вкладку, которую открыл агент. Проверяем здесь ещё раз: человек мог забрать вкладку,
      // пока шла команда. Закрытие — как кнопкой на вкладке (removeTab → close из addTab: вкладка уходит из списка и из файла).
      w.KermachBrowserAgentClose = (/** @type {number} */ guest) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return { ok: false, error: 'gone' };
        if (x.human || !x.agent || !x.byAgent) return { ok: false, error: 'not-agent' };
        const url = x.url;
        host.removeTab(x.sid);
        return { ok: true, url };
      };
      // Агент действует во вкладке (t382): строка рядом с адресом — пользователь видит, что сделал агент, если вкладка на виду.
      w.KermachBrowserAct = (/** @type {number} */ guest, /** @type {unknown} */ what) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return false;
        if (!x.acts) x.acts = [];
        x.acts.push({ at: Date.now(), text: String(what).slice(0, 200) });
        if (x.acts.length > 20) x.acts.splice(0, x.acts.length - 20);
        x.agentLine = true;
        showAgent(x);
        return true;
      };
      // Агент работает во вкладке (t1961): значок вкладки мигает. Главный процесс (cli.js, work) зовёт on=true перед командой и on=false после неё;
      // команды идут и параллельно — считаем их, как показы. Последняя закончилась — через BUSY_MS без новых команд значок гаснет.
      // Таймер один и разовый: мигание — CSS-анимация (ui-kermach-project.css), перерисовок по таймеру нет. Начало без конца (главный процесс
      // оборвался посреди команды) гаснет само через BUSY_MAX.
      w.KermachBrowserBusy = (/** @type {number} */ guest, /** @type {boolean} */ on) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x) return false;
        busy(x, on);
        return true;
      };
      // Снимок для команды (t381): вкладка на время снимка видима для Chromium, но не человеку (reveal выше).
      // Показы считаются по гостю (t387): два снимка одной вкладки сразу — стили снимает последний, а не первый.
      w.KermachBrowserReveal = (/** @type {number} */ guest, /** @type {boolean} */ on) => {
        const x = list.find((s) => { try { return !!s.view && s.view.getWebContentsId() === guest; } catch { return false; } });
        if (!x || !x.view) return false;
        const n = Math.max(0, (reveals.get(guest) || 0) + (on ? 1 : -1));
        if (n) reveals.set(guest, n); else reveals.delete(guest);
        return reveal(x);
      };
    }).catch((/** @type {any} */ e) => host.log(`вкладки сайта не получены: ${e}`));

    // Остановка (t188): вкладки сайта закрываются во всех смыслах (страница, тег, место в полосе), кнопки «+ Браузер» и адреса для
    // ссылок из терминала нет — terminal.js тогда открывает адрес обычным браузером. Главный процесс файл уже очистил и пишет не принимает.
    return () => {
      dead = true;
      for (const off of offs.splice(0)) off();
      if (timer) { clearTimeout(timer); timer = 0; }
      if (w.KermachBrowserOpen) delete w.KermachBrowserOpen;
      if (w.KermachBrowserTabs) delete w.KermachBrowserTabs;
      if (w.KermachBrowserAgentOpen) delete w.KermachBrowserAgentOpen;
      if (w.KermachBrowserAgentClose) delete w.KermachBrowserAgentClose;
      if (w.KermachBrowserReveal) delete w.KermachBrowserReveal;
      if (w.KermachBrowserAct) delete w.KermachBrowserAct;
      if (w.KermachBrowserBusy) delete w.KermachBrowserBusy;
      host.removeButton('addBrowser');
      for (const s of list) if (s.busyTimer) { clearTimeout(s.busyTimer); s.busyTimer = 0; }
      for (const s of [...list]) host.removeTab(s.sid);
      list.length = 0;
    };
  };
})();
