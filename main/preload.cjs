// Мост окна к терминалу: странице доступны только эти вызовы, Node и файлы ей недоступны.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

// t1409: окно на схеме kermach-app — новый источник, localStorage пуст. Один раз переносим снимок из file:// (main\legacy-storage.js).
// Метка kermach.legacy — «уже переносили»: ключ, который окно сняло само, не вернётся. Существующие ключи не перезаписываем.
try {
  if (location.protocol === 'kermach-app:' && localStorage.getItem('kermach.legacy') === null) {
    const old = ipcRenderer.sendSync('storage:legacy');
    // null — снимка нет (не снят или уже перенесён раньше): метку не ставим, в следующий раз спросим снова.
    if (old) {
      for (const k of Object.keys(old)) if (localStorage.getItem(k) === null) localStorage.setItem(k, String(old[k]));
      localStorage.setItem('kermach.legacy', '1');
      ipcRenderer.send('storage:legacy-done');
    }
  }
} catch {}

const bridge = {
  // Кнопки своего заголовка.
  win: {
    minimize: () => ipcRenderer.send('win:min'),
    maximize: () => ipcRenderer.send('win:max'),
    close: () => ipcRenderer.send('win:close'),
    // Окно потеряло фокус — по главному процессу, а не по blur страницы (t154): тот же blur бывает при переходе в страницу сайта.
    onBlur: (cb) => ipcRenderer.on('win:blur', () => cb()),
    // Окно снова в фокусе — по главному процессу (t484): focus страницы не приходит, когда щёлкнули сразу во вкладку сайта.
    onFocus: (cb) => ipcRenderer.on('win:focus', () => cb()),
  },
  // Полная остановка (t147): демон со всеми вкладками и программа. Агент работает или ждёт ответа — сначала вопрос.
  // Ответ: true — остановка идёт, false — человек отказался.
  app: {
    stopAll: () => ipcRenderer.invoke('app:stop-all'),
    // Что пустое окно проекта открывает само (t360): '' — ничего, кнопки выбора; иначе claude, codex или shell (KERMACH_AUTOSTART).
    autostart: () => ipcRenderer.invoke('app:autostart'),
  },
  // Окно «Проекты».
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    pickFolder: (kind) => ipcRenderer.invoke('projects:pick', kind),
    presets: () => ipcRenderer.invoke('projects:presets'),
    create: (o) => ipcRenderer.invoke('projects:create', o),
    add: (dir) => ipcRenderer.invoke('projects:add', dir),
    orcaHas: () => ipcRenderer.invoke('projects:orcaHas'),
    orcaImport: () => ipcRenderer.invoke('projects:orcaImport'),
    open: (id) => ipcRenderer.send('projects:open', id),
    // Окно «Проекты» — раздел в шапке окна проекта (t2108, main.js).
    window: () => ipcRenderer.invoke('projects:window'),
    update: (id, look) => ipcRenderer.invoke('projects:update', id, look),
    remove: (id) => ipcRenderer.invoke('projects:remove', id),
    canCopy: (id) => ipcRenderer.invoke('projects:canCopy', id),
    copy: (id) => ipcRenderer.invoke('projects:copy', id),
    isCopy: (id) => ipcRenderer.invoke('projects:isCopy', id),
    removeCopy: (id, force) => ipcRenderer.invoke('projects:removeCopy', id, !!force),
    canHistory: (id) => ipcRenderer.invoke('projects:canHistory', id),
    enableHistory: (id) => ipcRenderer.invoke('projects:enableHistory', id),
    collapse: (keys, shut) => ipcRenderer.invoke('projects:collapse', keys, shut),
    setMode: (mode) => ipcRenderer.invoke('projects:mode', mode),
    setSection: (section) => ipcRenderer.invoke('projects:section', section),
    groupPlace: (id, index) => ipcRenderer.invoke('projects:groupPlace', id, index),
    groupAdd: (name, projectId) => ipcRenderer.invoke('projects:groupAdd', name, projectId),
    groupRename: (id, name) => ipcRenderer.invoke('projects:groupRename', id, name),
    groupMove: (id, step) => ipcRenderer.invoke('projects:groupMove', id, step),
    groupRemove: (id) => ipcRenderer.invoke('projects:groupRemove', id),
    setGroup: (id, groupId) => ipcRenderer.invoke('projects:setGroup', id, groupId),
    onChanged: (cb) => ipcRenderer.on('projects:changed', () => cb()),
  },
  // Окно проекта: какой у него проект и значок для панели задач. onChanged — у проекта сменились цвет или значок.
  project: {
    info: () => ipcRenderer.invoke('project:info'),
    setIcon: (dataUrl) => ipcRenderer.send('win:icon', dataUrl),
    onChanged: (cb) => ipcRenderer.on('project:changed', () => cb()),
  },
  // Раздел «Проекты» в левой панели окна проекта (t2073, main.js rail): все проекты с точкой состояния; open — вывести окно вперёд или открыть.
  rail: {
    list: () => ipcRenderer.invoke('projects:rail'),
    open: (id) => ipcRenderer.send('projects:railOpen', id),
    onChanged: (cb) => ipcRenderer.on('projects:railChanged', () => cb()),
  },
  // Раскладка окна проекта (t397, main\layout.js): get — при открытии окна, set — после смены. Проект — по окну.
  layout: {
    get: () => ipcRenderer.invoke('layout:get'),
    set: (data) => ipcRenderer.invoke('layout:set', data),
  },
  // Терминалы окна проекта (main\terminals.js). Каждый — по своему номеру sid.
  term: {
    // open — при открытии окна: вкладки без живого терминала запускаются заново (main\terminals.js).
    list: (open) => ipcRenderer.invoke('term:list', open || {}),
    // Демон не принял порог сна из «Настроек» (t1836): { refused }.
    sleepState: () => ipcRenderer.invoke('term:sleepState'),
    // opts — вкладка от плагина (t253): { args, cwd, env, title, prompt }, проверяет главный процесс (terminals.js, checkExtra).
    create: (kind, cols, rows, opts) => ipcRenderer.invoke('term:create', { kind, cols, rows, opts }),
    attach: (sid, cols, rows) => ipcRenderer.invoke('term:attach', { sid, cols, rows }),
    write: (sid, data) => ipcRenderer.send('term:write', { sid, data }),
    // Снимок и описание со страницы — в терминал агента (t38, t39); главный процесс проверяет агента и чистит текст. Ответ — вставлено ли.
    paste: (sid, text, mode) => ipcRenderer.invoke('term:paste', { sid, text, mode }),
    // Картинка «[Image #N]» разговора Claude этой вкладки (t1148): { url } или { missing: true }.
    image: (sid, n) => ipcRenderer.invoke('term:image', { sid, n }),
    resize: (sid, cols, rows) => ipcRenderer.send('term:resize', { sid, cols, rows }),
    update: (sid, fields) => ipcRenderer.invoke('term:update', { sid, fields }),
    close: (sid) => ipcRenderer.invoke('term:close', { sid }),
    reorder: (sids) => ipcRenderer.invoke('term:reorder', { sids }),
    // Скрытую вкладку (t1059) — на полосу: кнопка «в фоне» (t1061).
    unhide: (sid) => ipcRenderer.invoke('term:unhide', { sid }),
    // Вкладку открыли на экране (t1470): демон снимает «не смотрел».
    seen: (sid) => ipcRenderer.send('term:seen', { sid }),
    // И обратно — «Спрятать в фон» в меню вкладки (d307); onHide — вкладку спрятали (меню или плагин): окно снимает её с полосы.
    hide: (sid) => ipcRenderer.invoke('term:hide', { sid }),
    warm: (sid, on) => ipcRenderer.invoke('term:warm', { sid, on: !!on }),
    // Окно контекста вкладки Claude (t2081): value — число токенов строкой или '' («как у всех»); ctxDefault — общее из настроек Claude;
    // restart — перезапуск вкладки с тем же разговором, чтобы новое окно подействовало.
    ctxWin: (sid, value) => ipcRenderer.invoke('term:ctxWin', { sid, value }),
    ctxDefault: () => ipcRenderer.invoke('term:ctxDefault'),
    restart: (sid, cols, rows) => ipcRenderer.invoke('term:restart', { sid, cols, rows }),
    onHide: (cb) => ipcRenderer.on('term:hide', (_e, m) => cb(m.sid)),
    onData: (cb) => ipcRenderer.on('term:data', (_e, m) => cb(m.sid, m.data)),
    onExit: (cb) => ipcRenderer.on('term:exit', (_e, m) => cb(m.sid, m.code, m.state)),
    onChanged: (cb) => ipcRenderer.on('term:changed', () => cb()),
    onLost: (cb) => ipcRenderer.on('term:lost', () => cb()),
    // Вкладку открыла главная часть плагина (ctx.openTab, t253): окно её показывает.
    onShow: (cb) => ipcRenderer.on('term:show', (_e, m) => cb(m.sid)),
  },
  // Плагины окна проекта (main\plugins.js): { id, name, url } каждого.
  plugins: {
    list: () => ipcRenderer.invoke('plugins:list'),
  },
  // Главная часть плагина (main\plugin-bridge.js, t256): один канал на все плагины — новый плагин не правит этот файл.
  // call — ответ handle(cmd, ...args) плагина или { error }; on — событие ctx.send(event, payload), отвечает функцией снятия подписки.
  plugin: {
    call: (id, cmd, ...args) => ipcRenderer.invoke('plugin:call', id, cmd, args),
    on: (id, event, cb) => {
      const f = (_e, m) => { if (m && m.id === id && m.event === event) cb(m.payload); };
      ipcRenderer.on('plugin:event', f);
      return () => ipcRenderer.removeListener('plugin:event', f);
    },
  },
  // Плагин «Автоматизации» (plugins\automations\app.js, t252): число и точка нового результата для кнопки «Проектов» и строки окна проекта;
  // open — окно автоматизаций, { project } — с отбором по проекту. onChanged отвечает функцией снятия подписки.
  auto: {
    summary: (project) => ipcRenderer.invoke('auto:summary', project || ''),
    open: (o) => ipcRenderer.invoke('auto:open', o || {}),
    onChanged: (cb) => { const f = () => cb(); ipcRenderer.on('auto:changed', f); return () => ipcRenderer.removeListener('auto:changed', f); },
  },
  // «Дела» для шапки окна «Проекты» (plugins\tasks\app.js, t2153): summary — { n } на сегодня и просроченных по всем проектам, { off: true } — плагин выключен.
  tasks: { summary: () => ipcRenderer.invoke('tasks:summary'), open: () => ipcRenderer.invoke('tasks:open') },
  // Окно «Дашборд» (main\dashboard-window.js, t1402): кнопка окна «Проекты».
  dashboard: { open: () => ipcRenderer.invoke('dashboard:open') },
  // Плагин «История» для окна «Проекты» (plugins\history\app.js, t1127): waits — { counts: { номер проекта: N } } разговоров «ждут вас»,
  // { off: true } — плагин выключен. fresh — перечитать пометки «идёт». onChanged отвечает функцией снятия подписки.
  history: {
    waits: (fresh) => ipcRenderer.invoke('history:waits', !!fresh),
    onChanged: (cb) => { const f = () => cb(); ipcRenderer.on('history:changed', f); return () => ipcRenderer.removeListener('history:changed', f); },
  },
  // Плагин «Markdown» (plugins\markdown\main.js, t220): документы .md проекта. Главный процесс отвечает, только пока плагин включён, и только про файлы,
  // которые окно получило от него же (resolve, pick, list, create, tabs) — читать и писать что угодно по пути нельзя.
  markdown: {
    resolve: (target) => ipcRenderer.invoke('markdown:resolve', target),
    has: (name) => ipcRenderer.invoke('markdown:has', name),
    read: (file) => ipcRenderer.invoke('markdown:read', file),
    save: (file, text, eol, bom) => ipcRenderer.invoke('markdown:save', file, text, eol, bom),
    watch: (file, on) => ipcRenderer.send('markdown:watch', file, !!on),
    list: () => ipcRenderer.invoke('markdown:list'),
    create: (name) => ipcRenderer.invoke('markdown:create', name),
    pick: () => ipcRenderer.invoke('markdown:pick'),
    image: (file, src) => ipcRenderer.invoke('markdown:image', file, src),
    tabs: () => ipcRenderer.invoke('markdown:tabs'),
    saveTabs: (list) => ipcRenderer.send('markdown:save-tabs', list),
    onChanged: (cb) => { const f = (_e, file) => cb(file); ipcRenderer.on('markdown:changed', f); return () => ipcRenderer.removeListener('markdown:changed', f); },
  },
  // Вкладки сайта (plugins\browser\main.js): хранилище проекта и сохранённые вкладки; весь список — после каждой перемены.
  // onOpen — сайт открыл ссылку в новом окне: { guest, url, activate }.
  // onOpen и onViews отвечают функцией снятия подписки: выключение «Браузера» снимает их (t195), иначе каждое включение добавляет ещё одну.
  browser: {
    list: () => ipcRenderer.invoke('browser:list'),
    // blank — сколько в окне пустых вкладок сайта (без адреса): в файл они не пишутся, но вопрос при выключении их считает (t196).
    save: (tabs, blank) => ipcRenderer.send('browser:save', tabs, blank),
    onOpen: (cb) => { const f = (_e, m) => cb(m); ipcRenderer.on('browser:open', f); return () => ipcRenderer.removeListener('browser:open', f); },
    // Снимок видимой части страницы (t38): номер гостя — webview.getWebContentsId(); ответ { path } или { error }.
    shot: (guest) => ipcRenderer.invoke('browser:shot', guest),
    // Выбор элемента (t39): on — включить подсветку и ждать щелчка, ответ { text } | { cancelled } | { error }; false — выключить.
    pick: (guest, on) => ipcRenderer.invoke('browser:pick', guest, on),
    // Ответ человека на вопрос «Сохранить файл?» (t2096): id — номер загрузки из строки вкладки, yes — сохранить; ответ {} или { error }.
    downloadAnswer: (id, yes) => ipcRenderer.invoke('browser:download-answer', id, yes),
    // Выключить «Браузер» (t188): с вкладками сайта главный процесс сначала спрашивает; { ok: true } — выключен, { ok: false } — отказ.
    disable: () => ipcRenderer.invoke('browser:disable'),
    // Вид вкладки (t207): kind — 'desktop' | 'mobile' | 'tablet'; ответ { kind, size, zoom, changed } или { error }.
    view: (guest, kind) => ipcRenderer.invoke('browser:view', guest, kind),
    // Размеры видов (t207): { mobile: { width, height }, tablet: { width, height } }; setViews принимает часть и отвечает всеми.
    views: () => ipcRenderer.invoke('browser:views'),
    setViews: (patch) => ipcRenderer.invoke('browser:views-set', patch),
    onViews: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:views', f); return () => ipcRenderer.removeListener('browser:views', f); },
    // Закладки проекта (t881): [{ url, title }] по порядку; setMarks пишет весь список и отвечает записанным, onMarks — список от другого окна проекта.
    marks: () => ipcRenderer.invoke('browser:marks'),
    setMarks: (list) => ipcRenderer.invoke('browser:marks-set', list),
    onMarks: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:marks', f); return () => ipcRenderer.removeListener('browser:marks', f); },
    // Разрешения агенту на проект (t1953): { open, any }; setPerms принимает часть и отвечает всеми, onPerms — перемена из другого окна проекта.
    perms: () => ipcRenderer.invoke('browser:perms'),
    setPerms: (patch) => ipcRenderer.invoke('browser:perms-set', patch),
    onPerms: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:perms', f); return () => ipcRenderer.removeListener('browser:perms', f); },
    // Общий вход с другими проектами (t1995): { on, partition }; setShared(true | false) отвечает новым хранилищем, onShared — перемена из другого окна проекта.
    shared: () => ipcRenderer.invoke('browser:shared'),
    setShared: (on) => ipcRenderer.invoke('browser:shared-set', on),
    onShared: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('browser:shared', f); return () => ipcRenderer.removeListener('browser:shared', f); },
  },
  // Настройки программы (main\settings.js, t181): { uiZoom, termFont, sound, lang }. set принимает часть полей и отвечает всеми.
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch),
    // Папка новых проектов и «Входящих» (t1286): pickDir — системный выбор, '' — отмена; dir — записать, ответ — настройки или { error }.
    pickDir: (key) => ipcRenderer.invoke('settings:pickDir', key),
    dir: (key, value) => ipcRenderer.invoke('settings:dir', key, value),
    // Тема окна (t257): { id, kind, window, terminal } или null — схема не выбрана, плагина «Темы» нет. Синхронно: renderer\theme.js ставит цвета до отрисовки.
    look: () => ipcRenderer.sendSync('settings:look'),
    // Схемы плагина «Темы» для списка «Тема» в «Настройках» (t723): [{ id, name, kind }], синхронно.
    schemes: () => ipcRenderer.sendSync('settings:schemes'),
    // Словарь языка для окна (t258): { lang, dict } или null — синхронно, до отрисовки. Читает renderer\i18n.js.
    dict: () => ipcRenderer.sendSync('settings:dict'),
    // Номер версии из package.json (t1264), синхронно: «Настройки» пишут его внизу.
    version: () => ipcRenderer.sendSync('settings:version'),
    // Отвечает функцией снятия подписки (t218): «Браузер» подписывается при каждом включении и снимает подписку при выключении.
    onChanged: (cb) => { const f = (_e, s) => cb(s); ipcRenderer.on('settings:changed', f); return () => ipcRenderer.removeListener('settings:changed', f); },
  },
  // Проверка обновлений по нажатию (main\update.js, t1623): адресов и путей окно не передаёт. onProgress отвечает функцией снятия подписки.
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    cancel: () => ipcRenderer.invoke('update:cancel'),
    install: () => ipcRenderer.invoke('update:install'),
    open: () => ipcRenderer.invoke('update:open'),
    onProgress: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('update:progress', f); return () => ipcRenderer.removeListener('update:progress', f); },
  },
  // Ключ API Anthropic для вкладки на кредитах (main\api-key.js, t1356): get — { mode, has, masked, cmd, budget, model }, без ключа;
  // save — { key } | { cmd } | { budget, model } | { clear: true }, ответ — то же или { error }; check — { ok, error?, cost? }.
  apiKey: {
    get: () => ipcRenderer.invoke('apikey:get'),
    save: (patch) => ipcRenderer.invoke('apikey:save', patch),
    check: () => ipcRenderer.invoke('apikey:check'),
    // Начисления кредитов (t1521): op list | add | remove; ответ — { grants, nearest, suggest } или { error }.
    grants: (op, arg) => ipcRenderer.invoke('credits:grants', op, arg),
  },
  // Агенты из системы (main\agents.js, t183): [{ id, title, found, enabled, builtin }] — весь каталог, поиск при каждом вызове.
  // В меню «+» — found && enabled && !builtin; запуск — term.create('agent:<id>'). Включили или выключили — settings.onChanged (поле agents).
  // Именованные агенты Claude (t251): [{ name, description, mode, source }] из ~/.claude/agents и .claude\agents проекта окна;
  // запуск — term.create('claude', cols, rows, { agent: name }).
  agents: {
    list: () => ipcRenderer.invoke('agents:list'),
    named: () => ipcRenderer.invoke('agents:named'),
  },
  // Хук Codex (main\terminals.js, t797): итог проверки у самого Codex — { state: 'ok' | 'fixed' | 'off', version, why, at } или null, пока
  // не проверяли (проверка — при первой вкладке Codex); recheck — проверить снова, ответ тот же или { error }.
  codexHook: {
    status: () => ipcRenderer.invoke('codexHook:status'),
    recheck: () => ipcRenderer.invoke('codexHook:recheck'),
  },
  // Свои svg-иконки вкладок (main\tab-look.js, t2117): list — синхронно [{ id, name, vb, body }]; add(текст файла, имя) — { id, list } или { error };
  // remove(id) — { list }; onChanged — список после правки в любом окне.
  tabIcons: {
    list: () => ipcRenderer.sendSync('tabIcons:list'),
    add: (text, name) => ipcRenderer.invoke('tabIcons:add', text, name),
    remove: (id) => ipcRenderer.invoke('tabIcons:remove', id),
    onChanged: (cb) => { const f = (_e, v) => cb(v); ipcRenderer.on('tabIcons:changed', f); return () => ipcRenderer.removeListener('tabIcons:changed', f); },
  },
  log: (msg) => ipcRenderer.send('term:log', msg),
  // Путь брошенного файла (t62): у File в Electron нет поля path, путь даёт только webUtils — и только здесь.
  filePath: (file) => webUtils.getPathForFile(file),
  // Ссылка из терминала (t58): адрес http(s) или полный путь к файлу. Ответ {} или { error }.
  // from — кто открыл, только для журнала (t895): 'browser' — кнопка вкладки сайта, 'agents' — окно «Агенты», 'markdown' — просмотр markdown (t902); без него — терминал.
  openLink: (target, from) => ipcRenderer.invoke('link:open', target, from),
  linkHas: (target) => ipcRenderer.invoke('link:has', target),
  linkProject: (target) => ipcRenderer.invoke('link:project', target),
  linkTerminal: (target) => ipcRenderer.invoke('link:terminal', target),
  clipRead: () => ipcRenderer.invoke('clip:read'),
  clipWrite: (text) => ipcRenderer.send('clip:write', text),
};
contextBridge.exposeInMainWorld('kermach', bridge);
// Старое имя моста до t1307: плагины человека (%APPDATA%\Kermach\plugins, t855) могут звать window.terminalus. До 1.0.
contextBridge.exposeInMainWorld('terminalus', bridge);
