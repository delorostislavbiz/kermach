// @ts-check
// Ready-made automation templates (t1913, the automation functions spec, item 17; the list and the permissions are in the templates-by-patterns spec, section 2).
// "6 for everyone": a project memo, a draft message to a client, a link review, a website availability watcher, disk space and memory, what is new in Claude Code and Codex.
// A template creates an ordinary automation (automation.json and the task .md file), switched off: the person turns it on after reading the task and the permissions.
// The permissions come from the "Permissions" column of the source and are no wider: named commands (store.check), internet only for templates that need it.
// The texts are Russian in the code; the translations are the keys auto.tmpl.<id>.* in translate\<language>.json. File names inside the task are translated too:
// the English and German text must contain no Cyrillic (check t321-lang).

/**
 * @typedef {{ id: string, group?: 'wp', project: boolean, cfg: import('./store').Config, name: string, desc: string, task: string, script?: { file: string, text: string } }} Template
 * group — the template group (t1914): none means "for everyone", 'wp' is the "WordPress" group. On the screen the groups are a switch.
 * project — the template needs a project folder (it reads and writes it); without a project the button does not create it.
 * script — a script file that is placed in the description folder (t1911): it runs only after the person's "yes".
 */

/**
 * The website watcher script (t2102): the addresses come from the "Website addresses" field in the automation settings (the sites key); the run passes them in
 * the KERMACH_SITES variable, one address per line. The script text does not depend on the addresses: changing them needs no new "yes".
 * Exit code 0 means all respond (silent), 1 means one did not answer. The run itself refuses an empty list, before starting (run.js).
 */
const SITES_JS = `// Сторож доступности сайтов (шаблон Kermach).
// Адреса сайтов вписываются в поле «Адреса сайтов» в настройках этой автоматизации, сам файл править не нужно.
// Программа запускает только тот текст скрипта, который вы видели и разрешили; адреса — не часть текста, их можно менять без нового «да».
// Код выхода: 0 — все сайты ответили (тихо, без уведомления), 1 — какой-то не ответил (придёт уведомление).
const SITES = String(process.env.KERMACH_SITES || '').split(/\\r?\\n/).map((s) => s.trim()).filter(Boolean);
const TIMEOUT_MS = 20000;

async function check(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
    return r.status < 500 ? '' : 'код ' + r.status;
  } catch (e) {
    return ctl.signal.aborted ? 'нет ответа за ' + TIMEOUT_MS / 1000 + ' с' : String(e && e.cause && e.cause.code || e && e.message || e);
  } finally { clearTimeout(t); }
}

(async () => {
  if (!SITES.length) { console.log('Адресов нет: впишите адреса в поле «Адреса сайтов» в настройках автоматизации.'); process.exit(1); }
  const bad = [];
  for (const url of SITES) { const why = await check(url); if (why) bad.push(url + ' — ' + why); }
  if (!bad.length) { console.log('Все сайты отвечают: ' + SITES.length + '.'); process.exit(0); }
  console.log('Не отвечают:\\n' + bad.join('\\n'));
  process.exit(1);
})();
`;

/** @type {Template[]} */
const TEMPLATES = [
  {
    id: 'memo', project: true,
    cfg: { model: 'haiku', budget: 0.1, repeat: { kind: 'weekdays', time: '19:00' }, writeProject: true, internet: false, commands: [], memory: 1 },
    name: 'Памятка проекта',
    desc: 'Вечером в будни обновляет в папке проекта файл ПАМЯТКА.md: адреса, где лежат бэкапы, на чём остановились, открытые вопросы. Без интернета и команд.',
    task: `Веди в папке проекта файл ПАМЯТКА.md — короткую памятку, чтобы завтра быстро вспомнить, где мы.

Разделы памятки:
- Адреса: боевой сайт, тестовая копия, репозиторий — только если они есть в файлах проекта.
- Где лежат бэкапы и доступы: только место или имя записи в менеджере паролей. Сами пароли, ключи и токены не переписывай никогда.
- На чём остановились: что делали в последний раз, по свежим файлам и журналам проекта.
- Открытые вопросы к клиенту или к себе.

Файла нет — создай его. Файл есть — обнови разделы и сохрани то, что человек дописал руками.
Пиши коротко, простыми словами, на языке файлов проекта.
Если с прошлой памятки в проекте ничего не изменилось — файл не трогай.`,
  },
  {
    id: 'client', project: true,
    cfg: { model: 'haiku', budget: 0.1, repeat: { kind: 'weekdays', time: '18:30' }, writeProject: false, internet: false, commands: [], memory: 1 },
    name: 'Черновик сообщения клиенту',
    desc: 'Вечером в будни пишет короткий черновик для клиента: что сделано, что нужно от клиента, какие вопросы открыты. Отправляете вы сами.',
    task: `Напиши черновик короткого сообщения клиенту о работе в этом проекте за сегодня.

Что взять: свежие изменения файлов проекта, журналы и заметки в его папке.
В сообщении три части:
1. Что сделано — по пунктам, без технических подробностей.
2. Что нужно от клиента: доступы, тексты, решения.
3. Открытые вопросы.

Пиши вежливо и просто, 5–10 строк, на языке переписки с клиентом, если он виден в файлах проекта.
Сообщение никуда не отправляй: человек прочитает черновик и отправит сам.
Пароли, ключи и внутренние адреса в текст не вставляй.
Сегодня работы в проекте не было — так и скажи одной строкой.`,
  },
  {
    id: 'links', project: false,
    cfg: { model: 'sonnet', budget: 0.5, repeat: { kind: 'daily', time: '08:00' }, writeProject: false, internet: true, commands: [], memory: 1 },
    name: 'Разбор ссылок',
    desc: 'Каждое утро читает ссылки из файла Разобрать.md (репозитории, статьи, посты) и на каждую пишет до 10 строк: что это и стоит ли тратить время.',
    task: `Разбери ссылки из файла Разобрать.md. В проектной автоматизации файл лежит в папке проекта, в общей — в рабочей папке автоматизации.
Файла нет — создай пустой с одной строкой-подсказкой: «Вставляйте сюда ссылки, по одной в строке».

Возьми ссылки, которых нет в прошлом итоге. На каждую напиши до 10 строк:
- что это: программа, статья, видео, пост;
- чем может пригодиться и с чем из уже знакомого пересекается;
- вывод: стоит поставить или прочитать, отложить, не тратить время.

Страница не открылась — так и напиши, не выдумывай содержание.
Ничего не устанавливай и не запускай.
Новых ссылок нет — сообщать нечего.`,
  },
  {
    id: 'sites', project: false,
    // sites: [] — the form has a "Website addresses" field (t2102); while it is empty the run does not start and asks for the addresses.
    cfg: { model: 'haiku', budget: 0.05, repeat: { kind: 'hours', hours: 1, date: '', time: '00:00' }, internet: false, commands: [], memory: 1, script: { file: 'run.js' }, sites: [] },
    name: 'Сторож доступности сайтов',
    desc: 'Каждый час открывает главные страницы ваших сайтов. Все отвечают — молчит, какой-то не ответил — сообщает. Адреса вписываются в поле «Адреса сайтов». Работает скриптом, без модели и без денег.',
    task: `Как включить сторожа:
1. Нажмите «Настройки» и впишите адреса своих сайтов в поле «Адреса сайтов», по одному в строке, например https://example.com. Сохраните.
2. Нажмите «Посмотреть и разрешить» и разрешите скрипт. Адреса потом можно менять в том же поле: разрешать скрипт заново не нужно.
3. Включите автоматизацию.
Модель не нужна: сторож работает скриптом и денег не тратит.`,
    script: { file: 'run.js', text: SITES_JS },
  },
  {
    id: 'disk', project: false,
    cfg: { model: 'haiku', budget: 0.05, repeat: { kind: 'daily', time: '10:00' }, internet: false, commands: [
      'powershell -NoProfile -Command Get-PSDrive -PSProvider FileSystem',
      'powershell -NoProfile -Command Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory',
      'powershell -NoProfile -Command Get-CimInstance Win32_ComputerSystem',
    ], memory: 1 },
    name: 'Место на диске и память',
    desc: 'Раз в день смотрит свободное место на дисках и свободную память компьютера. Сообщает, только если чего-то мало. Папки не обходит.',
    task: `Проверь свободное место на дисках и свободную память компьютера. Выполни ровно эти команды, без изменений:
1. powershell -NoProfile -Command Get-PSDrive -PSProvider FileSystem
2. powershell -NoProfile -Command Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
3. powershell -NoProfile -Command Get-CimInstance Win32_ComputerSystem

Из ответа возьми: по каждому диску — свободно и всего в ГБ; память — свободно (AvailableMBytes) и всего (TotalPhysicalMemory) в ГБ.
Напиши короткую таблицу с этими цифрами.
Мало — это на каком-то диске свободно меньше 10 % или меньше 10 ГБ, либо свободной памяти меньше 15 %. Назови, где мало.
Папки не обходи и ничего не удаляй: только эти три команды.
Всё в норме — сообщать нечего.`,
  },
  {
    id: 'news', project: false,
    cfg: { model: 'sonnet', budget: 0.3, repeat: { kind: 'daily', time: '09:30' }, internet: true, commands: ['claude --version', 'codex --version'], memory: 1 },
    name: 'Что нового в Claude Code и Codex',
    desc: 'Раз в день сверяет версии Claude Code и Codex с прошлым прогоном. Версия сменилась — читает список изменений и выписывает главное и новые настройки.',
    task: `Узнай версии командами claude --version и codex --version. Команда не нашлась — эта программа не установлена, пропусти её.
Сравни версии с прошлым итогом.

Версия сменилась — найди в интернете официальный список изменений (changelog) этой программы и выпиши по новым версиям:
- что изменилось важного для работы, до 7 пунктов;
- новые настройки, флаги и команды — как включить.
Источник называй ссылкой. Не нашёл список изменений — так и напиши, не выдумывай.

В конце ответа — строка с текущими версиями, например: claude 2.1.3, codex 0.50.0. Её сравнит следующий прогон.
Версии не сменились — сообщать нечего.`,
  },
];

/*
 * The "WordPress" group (t1914, item 17): updates that respect the owner's own edits, a backup watcher, a comparison of the live site with staging.
 * All commands go over ssh (store.externalOf marks them red; each needs its own "yes" from the person, item 18) and only read: wp … list and ls.
 * The server is a name from ~/.ssh/config: the template has my-site and my-staging, the person writes their own. A different command text needs a new "yes".
 * The commands contain no commas: the "Commands" field in the form splits the list by comma (page.js, fCmds).
 */
/** @type {Template[]} */
const WP = [
  {
    id: 'wpUpdates', group: 'wp', project: true,
    cfg: { model: 'sonnet', budget: 0.3, repeat: { kind: 'weekly', day: 1, time: '09:00' }, writeProject: false, internet: true, commands: [
      'ssh my-site wp plugin list --update=available --format=csv',
      'ssh my-site wp theme list --update=available --format=csv',
    ], memory: 1 },
    name: 'Обновления WordPress с учётом своих правок',
    desc: 'Раз в неделю смотрит, какие плагины и темы на сайте устарели, и читает их списки изменений. Если вы правили плагин руками — предупреждает, что обновление сотрёт правку. Сам ничего не обновляет.',
    task: `Узнай, какие плагины и темы WordPress на сайте ждут обновления. Выполни ровно эти команды, без изменений:
1. ssh my-site wp plugin list --update=available --format=csv
2. ssh my-site wp theme list --update=available --format=csv

my-site — имя сервера из файла ~/.ssh/config. Человек меняет его на своё в настройках автоматизации и разрешает каждую команду отдельно.

Для каждого устаревшего плагина и темы найди официальный список изменений (changelog) между установленной и новой версией. Выпиши до 5 главных пунктов, исправления безопасности — первыми.
Прочитай в папке проекта файл МОИ-ПРАВКИ.md — список плагинов и тем, в которых человек правил код руками. Файла нет — так и напиши и предложи его завести: по строке на плагин, что и в каком файле правили.
Устаревший плагин есть в этом списке — предупреди: обновление сотрёт правку. Подскажи, если новая версия уже делает то же самое и правку можно снять.

Ничего не обновляй, не устанавливай и не включай: только эти две команды, они только читают.
Команда не прошла (нет доступа, нет wp-cli) — так и напиши, не выдумывай.
Обновлять нечего — сообщать нечего.`,
  },
  {
    id: 'wpBackups', group: 'wp', project: false,
    cfg: { model: 'haiku', budget: 0.05, repeat: { kind: 'weekly', day: 1, time: '08:30' }, internet: false, commands: [
      'ssh my-site ls -la --time-style=long-iso backups',
    ], memory: 1 },
    name: 'Сторож бэкапов сайтов',
    desc: 'Раз в неделю смотрит дату последнего бэкапа на сайте. Сообщает, если бэкапа нет или он старше 7 дней. Ничего не удаляет и не создаёт.',
    task: `Проверь, есть ли на сайте свежий бэкап. Выполни ровно эту команду, без изменений:
ssh my-site ls -la --time-style=long-iso backups

my-site — имя сервера из файла ~/.ssh/config, backups — папка бэкапов на сервере. Человек меняет их на свои в настройках автоматизации и разрешает команду.
Сайтов несколько — по такой команде на каждый сайт, каждую человек разрешает отдельно.

По каждому сайту найди самый новый файл бэкапа и его дату.
Сообщи, если бэкапа нет, он старше 7 дней или заметно меньше прошлых (возможно, бэкап оборвался).
Ничего не удаляй, не копируй и не создавай: только эта команда, она только читает.
Команда не прошла — так и напиши.
Всё в порядке — сообщать нечего.`,
  },
  {
    id: 'wpStaging', group: 'wp', project: false,
    cfg: { model: 'sonnet', budget: 0.5, repeat: { kind: 'once', date: '', time: '09:00' }, internet: false, commands: [
      'ssh my-site wp plugin list --format=csv',
      'ssh my-staging wp plugin list --format=csv',
      'ssh my-site wp post list --post_type=product --post_status=any --orderby=modified --order=DESC --posts_per_page=200 --format=csv',
      'ssh my-staging wp post list --post_type=product --post_status=any --orderby=modified --order=DESC --posts_per_page=200 --format=csv',
      'ssh my-site wp post list --post_type=shop_order --post_status=any --posts_per_page=100 --format=csv',
      'ssh my-staging wp post list --post_type=shop_order --post_status=any --posts_per_page=100 --format=csv',
      'ssh my-site wp user list --format=csv',
      'ssh my-staging wp user list --format=csv',
    ], memory: 0 },
    name: 'Сверка боевого сайта со стейджингом',
    desc: 'Запускайте кнопкой «Запустить сейчас» перед переносом стейджинга на боевой сайт. Показывает, что на боевом изменилось после снятия копии: товары, заказы, пользователи, плагины. Сайты не меняет.',
    task: `Сравни боевой сайт и стейджинг (тестовую копию) перед переносом стейджинга на боевой. Выполни ровно эти команды, без изменений:
1. ssh my-site wp plugin list --format=csv
2. ssh my-staging wp plugin list --format=csv
3. ssh my-site wp post list --post_type=product --post_status=any --orderby=modified --order=DESC --posts_per_page=200 --format=csv
4. ssh my-staging wp post list --post_type=product --post_status=any --orderby=modified --order=DESC --posts_per_page=200 --format=csv
5. ssh my-site wp post list --post_type=shop_order --post_status=any --posts_per_page=100 --format=csv
6. ssh my-staging wp post list --post_type=shop_order --post_status=any --posts_per_page=100 --format=csv
7. ssh my-site wp user list --format=csv
8. ssh my-staging wp user list --format=csv

my-site — боевой сервер, my-staging — стейджинг, имена из файла ~/.ssh/config. Человек меняет их на свои и разрешает каждую команду отдельно.

Напиши, что перенос сотрёт на боевом:
- товары, которых нет на стейджинге (клиент добавил после снятия копии) и которые есть только на стейджинге (клиент удалил на боевом);
- заказы и пользователей, появившихся на боевом после снятия копии;
- разницу в плагинах: какие есть только на одном сайте, разные версии, разный статус.
Заказы WooCommerce в новых таблицах (HPOS) команды 5 и 6 не видят: список пуст при живом магазине — так и скажи.

Ничего не переноси, не меняй и не удаляй: все восемь команд только читают.
Команда не прошла — так и напиши, не выдумывай.`,
  },
];

/** All templates: six for everyone and the WordPress group. */
const ALL = TEMPLATES.concat(WP);
/** Template groups on the screen (t1914): '' is for everyone, 'wp' is WordPress. */
const GROUPS = ['', 'wp'];

/**
 * Templates in the person's language. say is the window translator (i18n.t): key and Russian text give the translation.
 * group — '' (the default) is the six "for everyone", 'wp' is the WordPress group, '*' is all.
 * @param {(key: string, ru: string) => string} say @param {string} [group]
 */
function list(say, group = '') {
  return ALL.filter((x) => group === '*' || (x.group || '') === group).map((x) => ({
    id: x.id, group: x.group || '', project: x.project, cfg: x.cfg, script: x.script ? x.script.file : '',
    name: say(`auto.tmpl.${x.id}.name`, x.name), desc: say(`auto.tmpl.${x.id}.desc`, x.desc), task: say(`auto.tmpl.${x.id}.task`, x.task),
  }));
}

/** @param {string} id */
const byId = (id) => ALL.find((x) => x.id === id) || null;

module.exports = { TEMPLATES, WP, ALL, GROUPS, list, byId, SITES_JS };
