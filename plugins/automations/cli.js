// @ts-check
// kermach auto (t1915, ФУНКЦИИ-автоматизации.md п. 16): агент создаёт и правит автоматизации своего проекта без окна. Зовёт bin\lib\kermach.js.
// Решение Ростислава 13–14.11: «Да, может» — агент меняет, включает только человек в окне «Автоматизации».
// Созданная и поправленная командой автоматизация выключена, в реестре компьютера — пометка агента (store.agentEdit): прогон отказывает,
// пока человек не посмотрит «было — стало» и не нажмёт «Включить». Команды включить нет — на неё отказ с кодом 2.
// t2109 (слова Ростислава 21.11 «агент не только создавал автоматизации но и удалял их»): delete переносит в корзину на 30 дней
// (store.trash), restore возвращает выключенной, list --deleted показывает корзину.
// Кто зовёт, команда не выясняет: kermach auto — всегда путь агента.
// t2107 (разведка spikes\t2106-auto-chat\РАЗВЕДКА.md, слова Ростислава 21.11 «автоматизации должны создаваться прямо из чата»):
// guide — инструкция агенту, templates и new --template — шаблоны, --shared — общая, --sites и --pages — адреса,
// пересказ «что, когда, сколько стоит, где» после new, edit и в show, last — итог последнего прогона. Тексты — ключи auto.cli.* в translate\<язык>.json.
'use strict';
const fs = require('fs');
const path = require('path');
const store = require('./store');

const HELP = `kermach auto — автоматизации (окно «Автоматизации»): агент создаёт и правит их без окна.
Создаёшь из чата — сначала прочитай kermach auto guide: какие вопросы задать человеку и что решить самому.
Проект — первая папка от текущей вверх, где есть .kermach. Общие автоматизации (не для проекта) — с флагом --shared.
Созданная или поправленная командой автоматизация выключена. Включает её человек в окне: смотрит пересказ и нажимает «Разрешить и включить».
Включить автоматизацию команда не может — это делает только человек. Разрешить скрипт — тоже только человек.
Удалить может: kermach auto delete переносит в корзину на 30 дней, kermach auto restore возвращает выключенной.
Папку автоматизации, положенную в папку данных программы мимо команды, программа не запускает, пока человек не включит её в окне.

  kermach auto guide                   инструкция агенту: как создать автоматизацию из разговора с человеком
  kermach auto templates               готовые шаблоны простыми словами
  kermach auto list [--shared]         автоматизации проекта (с --shared — общие): номер, состояние, повтор, название
  kermach auto show a-1234abcd [--json]
                                       что делает, когда, сколько стоит, где и задание; --json — automation.json как есть
  kermach auto last a-1234abcd         итог последнего прогона и состояние: включена ли, разрешён ли скрипт
  kermach auto new --name "Название" --repeat "daily 09:00" --task файл.md [поля]
                                       новая автоматизация, выключенная. Печатает номер и пересказ
  kermach auto new --template sites --sites "https://a.com, https://b.com" [--shared] [поля]
                                       из шаблона; шаблон со скриптом кладёт файл скрипта рядом
  kermach auto edit a-1234abcd [поля] [--task файл.md]
                                       поправить: меняются только названные поля. После правки — выключена
  kermach auto delete a-1234abcd       удалить в корзину: включённая выключается, задача Планировщика снимается.
                                       Лежит 30 дней; номер — свой проект или общая
  kermach auto restore a-1234abcd      вернуть из корзины — выключенной
  kermach auto list --deleted [--shared]
                                       корзина: номер, до какого числа лежит, название
  kermach auto new --batch --name "Название" --repeat "weekly 1 09:00" --files "docs/*.md" --text "Указание" [поля пачки]
                                       вид «пачка»: много однотипных запросов к Claude вдвое дешевле, ответ до суток, оплата API-ключом
  kermach auto estimate --batch --files "docs/*.md" --text "Указание" [поля пачки]
  kermach auto estimate a-1234abcd     цена одной пачки до создания: обычно и в худшем случае. Считает по файлам, к серверу не обращается
  kermach auto --help                  эта справка

Поля:
  --name "…"                 название
  --repeat "…"               daily 09:00 | weekdays 09:00 | weekly 1 09:00 (день 0–6, 0 — воскресенье) |
                             hours 3 [ГГГГ-ММ-ДД] 09:00 | once ГГГГ-ММ-ДД 09:00 |
                             none — без повтора, только по событию (события — поле events в --config)
  --task файл.md | -         задание из файла или из ввода (-); --text "…" — задание строкой
  --agent claude|codex       --model auto|haiku|sonnet|opus (у codex — имя модели)
  --budget 0.5               лимит денег на прогон, доллары (больше 0, до 100)
  --memory 0–5               сколько прошлых итогов помнить
  --internet да|нет          --notify да|нет      --write-project да|нет
  --template id              шаблон из kermach auto templates; поля флагами — поверх шаблона
  --shared                   общая автоматизация: не для проекта, видна в окне в группе «Общие»
  --sites "https://a, …"     адреса для проверки «сайт отвечает» — только у сторожа сайтов (--template sites)
  --pages "https://a, …"     страницы, которые агент прогона прочитает во встроенном браузере (не для проверки доступности)
  --json                     показать automation.json как есть (show, new, edit)
  --config файл.json         поля automation.json из файла; поля флагами — поверх. "repeat": null — без повтора.
                             По событию (t1916): "events": { "on": ["commit", "merge", "tab-done", "tab-waiting"],
                             "after": ["a-1234abcd"], "perHour": 6 }. Цепочку «после» в круг сохранить нельзя.
                             События «Роадмапа» (t1917): card-done, phase-cards-done, phase-accepted, card-waiting,
                             card-error, board-note; "waitHours": 2 — через сколько часов ожидания ответа карта даёт card-waiting
                             Папка (t1918): "folder": { "path": "D:\\Входящие", "mask": "*.pdf", "each": false } — новые файлы
                             в папке; пачкой (через 30 с тишины — один прогон со списком) или "each": true — прогон на файл
Новая без --budget — 0.5, без --model — sonnet, без --agent — claude.

Поля пачки (new --batch, estimate --batch; у edit — только для автоматизации-пачки, без --batch). Нужны --repeat, указание и источник:
  --text "…" | --task файл.md | -   указание — общее для всех запросов
  --recipe summary|review|research|cards
                             встроенный рецепт «Пачек»: даёт указание, веб-поиск, длину ответа и усилие; файлов не даёт — нужны --files
                             или --lines-file. С --text указание берётся из --text. Чтение страниц из рецепта research не включается.
                             --recipe нет — убрать рецепт
  --files "docs/*.md, *.txt" маски файлов проекта через запятую: каждый файл — отдельный запрос
  --lines-file строки.txt    каждая строка файла — отдельный запрос; строки копируются в описание. --lines-file нет — убрать
  --model haiku|sonnet       --web да|нет (поиск $0.01 за штуку, без скидки). Модель без цены в таблице не принимается
  --max-tokens 8000          длина одного ответа вместе с размышлениями    --effort low|medium|high
  --config файл.json         поле batch: { "prompt" | "recipe", "files", "lines", "web", "maxTokens", "effort" }
У пачки нет --agent, --internet, --write-project, --pages, --sites, --template, --shared и --budget. Оплата — всегда API-ключ.
Месячный лимит денег обязателен, его записывает человек в окне «Автоматизации»; команды для него нет.
Пачка дороже $5 в худшем случае по расписанию не уйдёт. Созданная выключена и денег не тратит, пока человек не включит её.`;

/** Инструкция агенту (t2107): kermach auto guide. Русский текст; переводы — ключ auto.cli.guide. */
const GUIDE = `Создать автоматизацию из чата (Kermach)

Человек не помнит настройки — их выбираешь ты. Задай не больше пяти вопросов, по одному, простыми словами, и жди ответа на каждый:
1. Что она должна делать? Одной-двумя фразами. Похоже на готовый шаблон — предложи его (список: kermach auto templates).
2. Когда запускать? Предложи готовый вариант: «каждый день в 9:00», «по будням вечером», «каждый час», «раз в неделю».
3. Для этого проекта или для всех проектов? Поясни: «для проекта» — видна только в окне этого проекта; «для всех» — общая.
4. Только если нужно: какие сайты или страницы? Адреса целиком, с https://.
5. Только если неясно: сообщать каждый раз или только когда что-то не так?

Сам решаешь, не спрашивай:
- модель и лимит: скрипт без модели, если задачу решает шаблон со скриптом; иначе --model haiku и --budget 0.05–0.1; sonnet — только для разбора текста из интернета;
- адреса: проверить, что сайт отвечает, — шаблон sites и --sites; прочитать содержимое страницы — --pages. Не путай: --pages не проверяет доступность;
- интернет (--internet), запись в папку проекта (--write-project) — включай, только если без них задача не решается;
- название — короткое, по смыслу.

Перед созданием покажи человеку пересказ и спроси «создать?»:
  Что: …
  Когда: … (следующий запуск …)
  Сколько стоит: до $… за прогон, около $… в месяц
  Где: этот проект или все проекты
Создай: kermach auto new … (общая — с --shared; из шаблона — --template id). Команда напечатает тот же пересказ и путь до кнопки: окно «Автоматизации» → строка → «Посмотреть и включить» → «Разрешить и включить» — передай его человеку дословно.
Автоматизация создана выключенной: включает её только человек. Скрипт он разрешает той же кнопкой «Разрешить и включить» — одним нажатием.
Человек спросит «работает ли?» — выполни kermach auto last <номер> и перескажи итог одной фразой.

Пачка (--batch) — много запросов к Claude вдвое дешевле, ответ не сразу.
Предлагай, когда всё сразу: много однотипных запросов «текст → ответ» (выжимка или ревью каждого файла папки, разбор списка строк), ответ не нужен сразу, у человека есть API-ключ. Подпиской пачка не оплачивается.
Не предлагай: работа в проекте (правка файлов, команды), срочное, один-два запроса, шаги зависят друг от друга, человек хочет платить подпиской.
Вопросы пачки — вместо пяти вопросов и «сам решаешь» выше, по одному; что человек уже сказал, не переспрашивай:
- что разбирать: папка и маски файлов или список строк;
- что сделать с каждым файлом: указание;
- как часто: день и время;
- модель: предложи haiku для простого, sonnet для разбора; выбирает человек;
- нужен ли веб-поиск: он без скидки, $0.01 за поиск;
- месячный лимит денег: сначала выполни оценку — она скажет, задан ли он. Лимит записывает сам человек: окно «Автоматизации» → строка с расходом за месяц → «Изменить лимит» → сумма → «Сохранить». Ты лимит не ставишь и не поднимаешь: ни командой, ни правкой файлов. Не задан — попроси человека записать его и спроси, записал ли.
До создания покажи цену одной пачки: kermach auto estimate --batch с теми же полями. Назови «обычно», «в худшем случае» и порог: пачка дороже $5 в худшем случае не уйдёт, прогон откажет и скажет об этом. Выше порога — предложи меньше файлов, другую модель или ответ короче (--max-tokens).
Перескажи простыми словами и спроси «создать?»: что получится (ответ на каждый файл и общий итог.md в папке проекта .kermach/batch), когда отправится, когда придёт итог (обычно меньше часа, предел сутки; уведомление придёт и при закрытом окне программы), сколько стоит.
Создай: kermach auto new --batch --name "…" --repeat "weekly 1 09:00" --files "…" --text "…" --model … — всегда для проекта, без --shared и --budget. Отказ команды передай человеку, обход не ищи.
Общей (для всех проектов) пачка не бывает: она читает файлы одного проекта. Просят общую или автоматизация начата как общая — не создавай: объясни это простыми словами и предложи выбрать проект — этот (тогда создай без --shared) или другой (тогда пусть человек откроет «Автоматизации» из окна того проекта).
В конце скажи, где нажать «да»: окно «Автоматизации» → строка → «Посмотреть и включить» → «Разрешить и включить». До этого пачка не отправляется и денег не тратит. Сам пачку не отправляй: kermach batch new — не для этого.

Удалить по просьбе человека:
- перед удалением назови автоматизацию по имени и номеру и спроси «удалить?»; удаляй только после ответа «да»;
- просят удалить несколько — покажи список (имя и номер каждой) и спроси один раз про весь список;
- удали: kermach auto delete <номер>. Она уходит в корзину на 30 дней — передай человеку ответ команды: до какого числа и как вернуть;
- вернуть: kermach auto restore <номер> — вернётся выключенной; что в корзине — kermach auto list --deleted.
Включить и разрешить скрипт ты не можешь — не ищи обход, скажи человеку, где кнопка.`;

/** Команды, которые агенту запрещены: включить и разрешить — только человек в окне. Удалить можно (t2109) — DELETE. */
const REFUSED = ['on', 'enable', 'activate', 'включить', 'approve', 'review-ok'];
/** Слова удаления (t2109): все — одна команда delete, в корзину. */
const DELETE = ['delete', 'remove', 'rm', 'del', 'drop', 'удалить'];
/** Флаги без значения (t2107; deleted — t2109). */
const BARE = ['shared', 'json', 'deleted', 'batch'];
/** Флаги вида «пачка» (t2140): только вместе с --batch или у автоматизации-пачки. */
const BATCH_FLAGS = ['recipe', 'files', 'lines-file', 'web', 'max-tokens', 'effort'];
/** Порог и оценка пачки — из прогона (t2141): второго расчёта нет. */
const { BATCH_CAP, batchEstimate, pricedModels, skippedText } = require('./run');

/** @param {string} msg @param {number} code @returns {never} */
function die(msg, code) {
  process.stderr.write(`kermach: ${msg}\n`);
  process.exit(code);
}

/** Папка проекта: от текущей вверх до первой, где есть .kermach. @returns {string} */
function project() {
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    try { if (fs.statSync(path.join(d, '.kermach')).isDirectory()) return d; } catch { /* нет — выше */ }
    if (path.dirname(d) === d) return '';
  }
}

/** Папка данных программы: та же, что у окна и прогона (KERMACH_DATA или %APPDATA%\Kermach). */
const dataDir = () => require('../../daemon/protocol').DATA_DIR;

/** Флаги → поля; позиционные — отдельно. --on и подобные — отказ: включает только человек. @param {string[]} rest */
function flags(rest) {
  const allowed = ['name', 'repeat', 'task', 'text', 'agent', 'model', 'budget', 'memory', 'internet', 'notify', 'write-project', 'config', 'template', 'sites', 'pages', ...BATCH_FLAGS, ...BARE];
  /** @type {Record<string, string>} */
  const o = {};
  /** @type {string[]} */
  const pos = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!/^--\S+$/.test(a)) { pos.push(a); continue; }
    const k = a.slice(2);
    if (['on', 'enable', 'enabled'].includes(k)) die('включить автоматизацию может только человек в окне «Автоматизации» — команда kermach auto всегда оставляет её выключенной', 2);
    if (!allowed.includes(k)) die(`не понял аргумент ${a}. Справка — kermach auto --help`, 1);
    if (BARE.includes(k)) { o[k] = '1'; continue; }
    if (i + 1 >= rest.length) die(`${a}: нужно значение. Справка — kermach auto --help`, 1);
    o[k] = rest[++i];
  }
  return { o, pos };
}

/** Сегодня ГГГГ-ММ-ДД. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Повтор из строки: daily 09:00, weekdays 09:00, weekly 1 09:00, hours 3 [дата] 09:00, once дата 09:00. @param {string} s */
function repeatOf(s) {
  const w = s.trim().split(/\s+/);
  const k = w[0];
  if ((k === 'daily' || k === 'weekdays') && w.length === 2) return { kind: k, time: w[1] };
  if (k === 'weekly' && w.length === 3) return { kind: k, day: Number(w[1]), time: w[2] };
  if (k === 'hours' && (w.length === 3 || w.length === 4)) return { kind: k, hours: Number(w[1]), date: w.length === 4 ? w[2] : today(), time: w[w.length - 1] };
  if (k === 'once' && w.length === 3) return { kind: k, date: w[1], time: w[2] };
  if ((k === 'none' || k === 'нет') && w.length === 1) return null;
  return die(`повтор «${s}» не понят. Справка — kermach auto --help`, 1);
}

/** да/нет → true/false. @param {string} k @param {string} v */
function yes(k, v) {
  if (/^(да|yes|true|1|так|ja)$/i.test(v)) return true;
  if (/^(нет|no|false|0|ні|nein)$/i.test(v)) return false;
  return die(`--${k}: да или нет`, 1);
}

/** Список адресов из строки «a, b» (запятая, точка с запятой, пробел или перевод строки). @param {string} s */
const urlsOf = (s) => String(s).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/**
 * Поля флагов поверх cfg. --sites и --pages (t2107): адреса проверки доступности — только у автоматизации со скриптом
 * (сторож сайтов получает их переменной KERMACH_SITES); страницы — только у автоматизации с агентом: скрипт их не читает.
 * Ошибка Ростислава 21.11 — адрес сайта в поле страниц: у сторожа сайтов --pages — отказ с объяснением, куда класть адрес.
 * @param {any} cfg @param {Record<string, string>} o @param {store.Say} say
 */
function apply(cfg, o, say) {
  if (o.config !== undefined) {
    let extra;
    try { extra = JSON.parse(fs.readFileSync(path.resolve(o.config), 'utf8')); } catch (e) { die(`--config: ${e instanceof Error ? e.message : e}`, 1); }
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) die('--config: в файле нужен объект JSON', 1);
    Object.assign(cfg, extra);
  }
  if (o.name !== undefined) cfg.name = o.name;
  if (o.repeat !== undefined) cfg.repeat = repeatOf(o.repeat);
  // Без повтора (t1916): ключа нет совсем — так его пишет окно; проверка сохранения требует тогда событие.
  if (cfg.repeat === null) delete cfg.repeat;
  if (o.agent !== undefined) cfg.agent = o.agent;
  if (o.model !== undefined) cfg.model = o.model;
  if (o.budget !== undefined) cfg.budget = Number(o.budget);
  if (o.memory !== undefined) cfg.memory = Number(o.memory);
  if (o.internet !== undefined) cfg.internet = yes('internet', o.internet);
  if (o.notify !== undefined) cfg.notify = yes('notify', o.notify);
  if (o['write-project'] !== undefined) cfg.writeProject = yes('write-project', o['write-project']);
  if (cfg.batch !== undefined) return applyBatch(cfg, o, say);
  const alien = [...BATCH_FLAGS, 'batch'].find((k) => o[k] !== undefined);
  if (alien) die(say('auto.cli.batch.only', '--{k} — поле вида «пачка»: новая пачка — kermach auto new --batch. Обычную автоматизацию в пачку не переделать — создайте новую', { k: alien }), 1);
  const scriptOnly = !!cfg.script && !cfg.script.agent;
  if (o.sites !== undefined) {
    if (!cfg.script) die(say('auto.cli.sitesNoScript', '--sites — адреса для проверки «сайт отвечает»: их получает только скрипт сторожа сайтов. Создайте сторожа: kermach auto new --template sites --sites "…". Страницы, которые должен прочитать агент, — --pages'), 1);
    cfg.sites = urlsOf(o.sites).map(store.normSite);
  }
  if (o.pages !== undefined) {
    if (scriptOnly || Array.isArray(cfg.sites)) die(say('auto.cli.pagesSites', '--pages — страницы, которые прочитает агент прогона; эта автоматизация работает скриптом и страниц не читает. Адрес сайта для проверки «сайт отвечает» — в --sites'), 1);
    cfg.browser = { pages: urlsOf(o.pages) };
  }
  return cfg;
}

/**
 * Поля вида «пачка» (t2140) поверх cfg: указание (--text, --task), рецепт, маски файлов, строки, веб-поиск, длина, усилие.
 * --agent, --internet, --write-project и --sites, --pages в cfg остаются: отказ «у вида «пачка» нет ключа» даёт store.checkBatch — одно место правил.
 * @param {any} cfg @param {Record<string, string>} o @param {store.Say} say
 */
function applyBatch(cfg, o, say) {
  if (o.shared !== undefined) die(say('auto.cli.batch.noShared', 'у вида «пачка» нет --shared: общей (для всех проектов) пачка не бывает, она читает файлы одного проекта. Объясни это человеку и предложи выбрать проект: для этого проекта создай без --shared'), 1);
  const no = ['template', 'budget'].find((k) => o[k] !== undefined);
  if (no) die(say('auto.cli.batch.no', 'у вида «пачка» нет --{k}: пачка работает с файлами одного проекта, а деньги ограничивает месячный лимит, который записал человек', { k: no }), 1);
  if (o.sites !== undefined) cfg.sites = urlsOf(o.sites);
  if (o.pages !== undefined) cfg.browser = { pages: urlsOf(o.pages) };
  const b = cfg.batch;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return cfg; // форму поля назовёт store.check
  const off = (/** @type {string} */ v) => /^(нет|no|none|ні|nein|)$/i.test(v.trim());
  const text = taskOf(o);
  if (o.recipe !== undefined) {
    if (off(o.recipe)) delete b.recipe;
    // Указание прежнего описания перекрыло бы указание нового рецепта (run.js: prompt важнее recipe).
    else { b.recipe = o.recipe.trim(); if (text === undefined && o.config === undefined) delete b.prompt; }
  }
  if (text !== undefined) b.prompt = text.trim();
  if (o.files !== undefined) b.files = o.files.split(/[,;\r\n]+/).map((x) => x.trim()).filter(Boolean);
  if (o['lines-file'] !== undefined) {
    if (off(o['lines-file'])) delete b.lines;
    else {
      try { b.lines = fs.readFileSync(path.resolve(o['lines-file']), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean); } catch (e) { die(`--lines-file: ${e instanceof Error ? e.message : e}`, 1); }
    }
  }
  if (o.web !== undefined) b.web = yes('web', o.web);
  if (o['max-tokens'] !== undefined) b.maxTokens = Number(o['max-tokens']);
  if (o.effort !== undefined) b.effort = o.effort.trim().toLowerCase();
  return cfg;
}

/** задание.md пачки: её указание, без него — имя рецепта. Отправляет прогон поле batch, файл — для человека. @param {any} cfg @param {store.Say} say */
function batchTask(cfg, say) {
  const b = cfg.batch && typeof cfg.batch === 'object' ? cfg.batch : {};
  return (typeof b.prompt === 'string' && b.prompt.trim()) || say('auto.cli.batch.recipe', 'Рецепт «{r}»', { r: String(b.recipe || '') });
}

/** Модель пачки без цены в таблице (request.PRICE): прогон её не отправит никогда, поэтому описание не пишем. Текст отказа или ''. @param {any} cfg @param {store.Say} say */
function unpriced(cfg, say) {
  const request = require('../credits/request');
  const model = request.modelId(cfg.model);
  return Object.prototype.hasOwnProperty.call(request.PRICE, model) ? '' : say('auto.cli.batch.unpriced', 'цены модели {model} нет в таблице — оценить пачку нельзя, прогон её не отправит. Модели с известной ценой (--model): {models}', { model, models: pricedModels() });
}

/** Сумма оценки: от цента — до центов вверх, мельче — $0.0042. @param {number} n */
const cents = (n) => (n >= 0.01 ? `$${Math.ceil(n * 100 - 1e-6) / 100}` : `$${Number(n.toFixed(4))}`);

/**
 * Строки оценки для человека: запросы и цена, порог, месячный лимит, пропущенные файлы. Нечего отправлять или нет цены модели — bad.
 * @param {store.Say} say @param {string} data @param {any} cfg @param {ReturnType<typeof batchEstimate>} e
 */
function estimateLines(say, data, cfg, e) {
  const skipped = skippedText(e.skipped.slice(0, 10), say) + (e.skipped.length > 10 ? ` … +${e.skipped.length - 10}` : '');
  const lines = [];
  let bad = '';
  if (!e.count) bad = say('auto.cli.batch.empty', 'сейчас под маски не подходит ни один файл и нет ни одной строки — отправлять нечего, цены нет');
  else if (!e.priced) bad = say('auto.cli.batch.unpriced', 'цены модели {model} нет в таблице — оценить пачку нельзя, прогон её не отправит. Модели с известной ценой (--model): {models}', { model: e.model, models: pricedModels() });
  else {
    lines.push(say('auto.cli.batch.price', 'Одна пачка сейчас: запросов {n}, модель {model}; обычно около {typical}, в худшем случае {worst}. Оценка по файлам, к серверу не обращался.', { n: e.count, model: e.model, typical: cents(e.typical), worst: cents(e.worst) }));
    const n = cfg.repeat ? perMonth(cfg.repeat) : 0;
    if (n > 1) lines.push(say('auto.cli.batch.month', 'В месяц: пачек около {n}, обычно около {sum}.', { n, sum: cents(n * e.typical) }));
    lines.push(e.worst > e.cap ? say('auto.cli.batch.over', 'Порог одной пачки — {cap}: сейчас в худшем случае дороже, прогон её не отправит и сообщит об этом. Уменьшите число файлов, длину ответа (--max-tokens) или возьмите модель дешевле.', { cap: money(e.cap) })
      : say('auto.cli.batch.cap', 'Порог одной пачки — {cap} в худшем случае: дороже прогон не отправит и сообщит об этом.', { cap: money(e.cap) }));
  }
  if (skipped) lines.push(say('auto.cli.batch.skipped', 'Пропущены: {list}', { list: skipped }));
  const spend = require('./spend');
  if (spend.limitSet(data)) {
    const m = spend.month(data);
    lines.push(say('auto.cli.batch.limit', 'Месячный лимит человека: {limit}, уже занято {spent}.', { limit: money(m.limit), spent: cents(m.spent + (m.held || 0)) }));
  } else lines.push(say('auto.cli.batch.noLimit', 'Месячный лимит не задан — пачка не сохранится. Записывает его человек: окно «{win}» → строка с расходом за месяц → «{edit}».', { win: say('auto.name', 'Автоматизации'), edit: say('auto.spend.edit', 'Изменить лимит') }));
  return { lines, bad };
}

/** Текст задания из --task (файл или «-» — ввод) или --text; undefined — не задано. @param {Record<string, string>} o */
function taskOf(o) {
  if (o.text !== undefined) return o.text;
  if (o.task === undefined) return undefined;
  try { return (o.text = o.task === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(o.task), 'utf8')); } catch (e) { return die(`--task: ${e instanceof Error ? e.message : e}`, 1); }
}

/** Повтор словами для списка; без повтора — события (t1916). @param {any} r @param {any} [ev] */
function repeatShort(r, ev) {
  if (!r && ev && typeof ev === 'object') return `events ${[...(Array.isArray(ev.on) ? ev.on : []), ...(Array.isArray(ev.after) ? ev.after.map((a) => `after:${a}`) : []), ...(ev.folder && typeof ev.folder === 'object' ? [`folder:${ev.folder.path}`] : [])].join(',')}`;
  if (!r) return '—';
  if (r.kind === 'weekly') return `weekly ${r.day} ${r.time}`;
  if (r.kind === 'hours') return `hours ${r.hours} ${r.time}`;
  if (r.kind === 'once') return `once ${r.date} ${r.time}`;
  return `${r.kind} ${r.time}`;
}

/** Автоматизации проекта; proj '' — общие (t2107). @param {string} data @param {string} proj */
const itemsOf = (data, proj) => (proj
  ? store.list(data, [proj]).filter((i) => i.project && path.resolve(i.project).toLowerCase() === path.resolve(proj).toLowerCase())
  : store.list(data, []).filter((i) => !i.project));

/** Номер проверен и есть в проекте (или в общих, shared). @param {string} data @param {string} proj @param {string} id @param {boolean} [shared] */
function itemById(data, proj, id, shared = false) {
  if (!id || !store.ID_RE.test(id)) die(`нужен номер автоматизации вида a-1234abcd. Номера — kermach auto list`, 1);
  const i = (proj ? itemsOf(data, proj) : []).find((x) => x.id === id) || (shared ? itemsOf(data, '').find((x) => x.id === id) : undefined);
  if (!i) die(proj ? `автоматизации ${id} нет в проекте ${proj}${shared ? ' и среди общих' : ''}` : `общей автоматизации ${id} нет`, 1);
  return /** @type {store.Item} */ (i);
}

/** Выключить задачу Планировщика после правки включённой: иначе каждый срок даёт отказ в истории. Прогон откажет и без этого. @param {string} id */
async function disableTask(id) {
  const schedule = require('./schedule');
  const r = await schedule.schtasks(['/Change', '/TN', schedule.taskName(id), '/DISABLE']);
  return r.code === 0 ? '' : r.out || `schtasks: код ${r.code}`;
}

/** Дата и время ДД.ММ.ГГГГ ЧЧ:ММ. @param {Date} d */
const when = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Повтор словами на языке человека. @param {store.Say} say @param {any} r */
function repeatWords(say, r) {
  if (r.kind === 'daily') return say('auto.cli.rep.daily', 'каждый день в {time}', { time: r.time });
  if (r.kind === 'weekdays') return say('auto.cli.rep.weekdays', 'по будням (пн–пт) в {time}', { time: r.time });
  if (r.kind === 'weekly') return say('auto.cli.rep.weekly', 'раз в неделю, {day}, в {time}', { time: r.time, day: say(`auto.cli.day${r.day}`, ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][r.day] || String(r.day)) });
  if (r.kind === 'hours') return say('auto.cli.rep.hours', 'каждые {n} ч (отсчёт с {date} {time})', { n: r.hours, date: r.date, time: r.time });
  if (r.kind === 'once') return say('auto.cli.rep.once', 'один раз: {date} в {time}', { date: r.date, time: r.time });
  return String(r.kind);
}

/** Прогонов в месяц по повтору (оценка). @param {any} r */
function perMonth(r) {
  if (r.kind === 'daily') return 30;
  if (r.kind === 'weekdays') return 22;
  if (r.kind === 'weekly') return 4;
  if (r.kind === 'hours') return Math.round((30 * 24) / r.hours);
  return 1;
}

/** Деньги: $0.05, $1.2. @param {number} n */
const money = (n) => `$${Number(n.toFixed(2))}`;

/** «Что» у пачки: указание или рецепт, источник, модель, поиск, когда придёт итог. @param {store.Say} say @param {any} cfg @param {string} name */
function batchWhat(say, cfg, name) {
  const b = cfg.batch && typeof cfg.batch === 'object' ? cfg.batch : {};
  const first = batchTask(cfg, say).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const src = [
    ...(Array.isArray(b.files) && b.files.length ? [say('auto.cli.sum.batchFiles', 'файлы {list}', { list: b.files.slice(0, 5).join(', ') + (b.files.length > 5 ? '…' : '') })] : []),
    ...(Array.isArray(b.lines) && b.lines.length ? [say('auto.cli.sum.batchLines', 'строк {n}', { n: b.lines.length })] : []),
  ].join(', ');
  return say('auto.cli.sum.batchWhat', '{name}: пачка запросов к Claude ({model}{web}) — {src}; с каждым: {what}. Итог обычно меньше чем за час, предел сутки', {
    name, model: cfg.model, web: b.web ? say('auto.cli.sum.batchWeb', ', с веб-поиском') : '', src, what: first.length > 160 ? `${first.slice(0, 157)}…` : first.replace(/[.!]+$/, '') });
}

/**
 * Четыре строки пересказа (t2107, t2110): Что, Когда (следующий запуск), Сколько стоит, Где. Один источник текста
 * для kermach auto и экрана просмотра в окне «Автоматизации» (app.js, auto:review).
 * @param {store.Say} say @param {any} cfg @param {string} task @param {{ project: string, on?: boolean, id: string }} it
 * @returns {string[]}
 */
function summaryLines(say, cfg, task, it) {
  const name = cfg.name || it.id;
  const scriptOnly = !!cfg.script && !cfg.script.agent;
  const first = String(task || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const isBatch = cfg.batch !== undefined;
  let what = isBatch ? batchWhat(say, cfg, name) : scriptOnly
    ? say('auto.cli.sum.script', '{name}: работает скриптом {file}, без модели', { name, file: cfg.script.file || cfg.script.command })
    : `${name}: ${first.length > 160 ? `${first.slice(0, 157)}…` : first.replace(/[.!]+$/, '')}`;
  if (Array.isArray(cfg.sites)) what += say('auto.cli.sum.sites', '. Проверяет, отвечают ли сайты: {list}', { list: cfg.sites.length ? cfg.sites.join(', ') : say('auto.cli.sum.sitesNone', 'адреса не вписаны') });
  if (cfg.browser && Array.isArray(cfg.browser.pages)) what += say('auto.cli.sum.pages', '. Читает страницы: {list}', { list: cfg.browser.pages.join(', ') });
  const r = cfg.repeat;
  const ev = cfg.events;
  let whenText;
  if (r) {
    const next = store.nextRun(r, new Date());
    whenText = `${repeatWords(say, r)}${next ? say('auto.cli.sum.next', ' (следующий запуск — {at}{ifOn})', { at: when(next), ifOn: it.on ? '' : say('auto.cli.sum.ifOn', ', если к этому времени включат') }) : say('auto.cli.sum.noNext', ' (больше запусков не будет)')}`;
  } else if (ev) whenText = say('auto.cli.sum.events', 'по событию: {list}, не чаще {n} в час', { list: repeatShort(null, ev).replace(/^events /, ''), n: Number.isInteger(ev.perHour) ? ev.perHour : store.PER_HOUR });
  else whenText = say('auto.cli.sum.manual', 'только кнопкой «Запустить сейчас»');
  let cost;
  const runs = r ? perMonth(r) : 0;
  const month = isBatch ? '' : runs ? say('auto.cli.sum.month', ', около {sum} в месяц ({n} прогонов)', { sum: money(runs * cfg.budget), n: runs }) : say('auto.cli.sum.monthEv', ', в месяц — по числу событий');
  if (isBatch) cost = say('auto.cli.sum.batch', 'API-ключ, вдвое дешевле обычных запросов: в худшем случае не дороже {cap} за пачку и не больше месячного лимита', { cap: money(BATCH_CAP) });
  else if (scriptOnly) cost = say('auto.cli.sum.free', '$0 — скрипт без модели, денег не тратит');
  else if (cfg.agent === 'codex') cost = say('auto.cli.sum.codex', 'по подписке codex: лимита денег на прогон у codex нет');
  else if (cfg.script && cfg.script.agent) cost = say('auto.cli.sum.both', 'скрипт бесплатно; агент — только когда скрипт вернул 1: до {sum} за прогон', { sum: money(cfg.budget) }) + month;
  else cost = say('auto.cli.sum.budget', 'до {sum} за прогон', { sum: money(cfg.budget) }) + month;
  const where = it.project ? say('auto.cli.sum.project', 'этот проект — {path}', { path: it.project }) : say('auto.cli.sum.shared', 'все проекты — общая автоматизация, в окне в группе «Общие»');
  const lines = [
    say('auto.cli.sum.what', 'Что: {v}', { v: what }),
    say('auto.cli.sum.when', 'Когда: {v}', { v: whenText }),
    say('auto.cli.sum.cost', 'Сколько стоит: {v}', { v: cost }),
    say('auto.cli.sum.where', 'Где: {v}', { v: where }),
  ];
  return lines;
}

/**
 * Пересказ (t2107): четыре строки summaryLines и путь до кнопки. У правки агента (t2110) — одна кнопка «Разрешить и включить»:
 * она одобряет описание, разрешает скрипт и включает, поэтому отдельной строки про скрипт у неё нет.
 * @param {store.Say} say @param {any} cfg @param {string} task @param {{ project: string, agent?: string, on?: boolean, id: string, dir?: string }} it
 * @param {string} data папка данных — состояние скрипта
 */
function summary(say, cfg, task, it, data) {
  const lines = summaryLines(say, cfg, task, it);
  if (cfg.batch !== undefined && it.project) {
    try { const r = estimateLines(say, data, cfg, batchEstimate(it.project, cfg, say)); lines.push(...(r.bad ? [r.bad] : []), ...r.lines); } catch (e) { lines.push(say('auto.cli.batch.fail', 'Оценка не посчитана: {why}', { why: e instanceof Error ? e.message : String(e) })); }
  }
  const name = cfg.name || it.id;
  const win = say('auto.name', 'Автоматизации');
  // Пришедшая с папкой пачка (t2141) включается тем же экраном с ценой.
  const held = it.agent === 'new' || it.agent === 'edit' || it.agent === 'foreign' || (it.foreign && cfg.batch !== undefined);
  // Мимо окна (t1973) — прежний путь через «было — стало»: одна кнопка t2110 только для созданного и поправленного агентом.
  if (it.agent === 'outside') lines.push(say('auto.cli.sum.howOn', 'Включить (только человек): окно «{win}» → строка «{name}» → «{view}» → «{yes}».', { win, name, view: say('auto.rev.view', 'Посмотреть «было — стало»'), yes: say('auto.rev.yes', 'Включить') }));
  else if (held) lines.push(say('auto.cli.sum.howOn1', 'Включить (только человек): окно «{win}» → строка «{name}» → «{view}» → «{yes}».', { win, name, view: say('auto.rev.viewAll', 'Посмотреть и включить'), yes: say('auto.rev.yesAll', 'Разрешить и включить') }));
  else lines.push(it.on ? say('auto.cli.sum.isOn', 'Включена.') : say('auto.cli.sum.howOnPlain', 'Выключена. Включить (только человек): окно «{win}» → строка «{name}» → переключатель.', { win, name }));
  if (!held && cfg.script && it.dir) {
    const s = store.scriptState(data, /** @type {any} */ (store.find(data, it.id) || it));
    if (!s || s.code !== 'ok') lines.push(say('auto.cli.sum.scriptAsk', 'Скрипт разрешает тоже человек: там же «{view}» → «{yes}».', { view: say('auto.scriptView', 'Посмотреть и разрешить'), yes: say('auto.scriptYes', 'Да, включить') }));
  }
  if (Array.isArray(cfg.sites) && !cfg.sites.length) lines.push(say('auto.cli.sum.sitesAsk', 'Адресов сайтов нет — прогон не запустится. Впишите их: kermach auto edit {id} --sites "https://…" или в окне «{settings}» → «{field}».', { id: it.id, settings: say('auto.settings', 'Настройки'), field: say('auto.fSites', 'Адреса сайтов') }));
  return lines.join('\n');
}

/** Состояние словами: включена, выключена, ждёт человека. @param {store.Say} say @param {store.Item} i */
function stateWords(say, i) {
  if (i.error) return say('auto.cli.st.error', 'ошибка в описании: {why}', { why: i.error });
  if (i.agent === 'outside') return say('auto.cli.st.outside', 'не идёт: файлы изменены мимо окна, ждёт человека');
  if (i.agent === 'new') return say('auto.cli.st.new', 'выключена: создал агент, ждёт человека');
  if (i.agent === 'foreign') return say('auto.cli.st.foreignBatch', 'не идёт: пачка пришла с папкой проекта, ждёт человека');
  if (i.agent) return say('auto.cli.st.agent', 'выключена: правка агента ждёт человека');
  if (i.foreign) return say('auto.cli.st.foreign', 'не включена на этом компьютере');
  return i.on ? say('auto.cli.st.on', 'включена') : say('auto.cli.st.off', 'выключена');
}

/** Итог прогона словами (t2107, kermach auto last). @param {store.Say} say @param {any} r итог.json @param {string} md ответ */
function resultWords(say, r, md) {
  const s = r.status;
  // Одна-две первые строки ответа (t2107): у сторожа сайтов первая — «Не отвечают:», вторая — сам адрес.
  const line = String(r.error || md.split(/\r?\n/).map((l) => l.trim().replace(/^#+\s*/, '')).filter(Boolean).slice(0, 2).join(' ') || '');
  const cut = line.length > 240 ? `${line.slice(0, 237)}…` : line;
  const head = s === 'done' && r.batch && r.batch.state === 'sent' ? say('auto.cli.res.batchSent', 'пачка отправлена, итог ещё не пришёл (обычно меньше часа, предел сутки)')
    : s === 'done' ? (r.quiet ? say('auto.cli.res.quiet', 'прошёл, сообщать нечего') : say('auto.cli.res.done', 'прошёл'))
    : s === 'error' ? say('auto.cli.res.error', 'ошибка')
    : s === 'budget' ? say('auto.cli.res.budget', 'остановлен: кончился лимит денег на прогон')
    : s === 'stopped' ? say('auto.cli.res.stopped', 'остановлен: шёл слишком долго')
    : s === 'cancelled' ? say('auto.cli.res.cancelled', 'остановлен человеком')
    : s === 'refused' ? say('auto.cli.res.refused', 'не начался')
    : s === 'skipped' ? say('auto.cli.res.skipped', 'пропущен по условию')
    : say('auto.cli.res.cut', 'прерван или ещё идёт');
  const cost = typeof r.cost === 'number' ? say('auto.cli.res.cost', ', потрачено {sum}', { sum: money(r.cost) }) : '';
  return `${head}${cost}${cut ? `: ${cut}` : '.'}`;
}

/** Прогон из имени папки ГГГГ-ММ-ДД_ЧЧММСС. @param {string} stamp */
const stampDate = (stamp) => { const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/.exec(stamp); return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : stamp; };

/** Дата ДД.ММ.ГГГГ из ISO. @param {string} iso */
const day = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

/**
 * Снять задачу Планировщика тем же путём, что окно (app.js, auto:delete): папка Kermach, потом прежняя TERMINALUS (t1305).
 * Задачи нет (создал агент, «только по событию») — не сбой. Ответ — текст ошибки или ''. @param {string} id
 */
async function dropTask(id) {
  const schedule = require('./schedule');
  for (const f of [schedule.FOLDER, schedule.OLD_FOLDER]) {
    const q = await schedule.schtasks(['/Query', '/TN', schedule.taskName(id, f)]);
    if (q.code === -1) return q.out || 'schtasks не ответил';
    if (q.code !== 0) continue;
    const r = await schedule.drop(id, undefined, f);
    if (r.code !== 0) return r.out || `schtasks: код ${r.code}`;
  }
  return '';
}

/**
 * kermach auto delete a-… (t2109): в корзину. Номер — автоматизация своего проекта или общая (--shared не нужен).
 * Прогон идёт — отказ, код 4. Задачу Планировщика не снять — отказ до изменений на диске, код 4: в обход не удаляем.
 * @param {string[]} rest
 */
async function del(rest) {
  const data = dataDir();
  const say = store.sayOf(data);
  const { pos } = flags(rest);
  if (pos.length !== 1) die(say('auto.cli.del.oneId', 'нужен один номер: kermach auto delete a-1234abcd. Номера — kermach auto list'), 1);
  const proj = project();
  const i = itemById(data, proj, pos[0], true);
  const name = (i.cfg && i.cfg.name) || (i.raw && typeof i.raw.name === 'string' ? i.raw.name : '') || i.id;
  if (store.running(data, i.id)) die(say('auto.trash.running', 'у автоматизации {id} сейчас идёт прогон — удалить нельзя. Подождите, пока он закончится, или остановите его в окне «Автоматизации»', { id: i.id }), 4);
  const wasOn = i.on;
  if (!i.foreign) {
    const bad = await dropTask(i.id);
    if (bad) die(say('auto.cli.del.taskFail', 'задачу Планировщика для {id} снять не вышло ({why}) — автоматизацию не удаляю. Удалите её в окне «Автоматизации»: строка «{name}» → «Настройки» → «Удалить»', { id: i.id, why: bad, name }), 4);
  }
  let m;
  try { m = store.trash(data, i, 'agent'); } catch (e) { return die(e instanceof Error ? e.message : String(e), 4); }
  const out = [say('auto.cli.del.done', 'Удалена «{name}» ({id}). Она в корзине до {date}: описание и прогоны сохранены.', { name, id: i.id, date: day(m.until) })];
  if (wasOn) out.push(say('auto.cli.del.wasOn', 'Была включена — выключена, задача Планировщика снята.'));
  out.push(say('auto.cli.del.back', 'Вернуть: kermach auto restore {id} — вернётся выключенной, включит человек в окне. После {date} корзина очистится сама.', { id: i.id, date: day(m.until) }));
  process.stdout.write(`${out.join('\n')}\n`);
}

/** kermach auto restore a-… (t2109): из корзины, выключенной. Только своего проекта или общую. @param {string[]} rest */
async function restore(rest) {
  const data = dataDir();
  const say = store.sayOf(data);
  const { pos } = flags(rest);
  if (pos.length !== 1 || !store.ID_RE.test(pos[0])) die(say('auto.cli.del.oneIdBack', 'нужен один номер: kermach auto restore a-1234abcd. Что в корзине — kermach auto list --deleted'), 1);
  const proj = project();
  const m0 = store.trashMeta(data, pos[0]);
  if (m0 && m0.project && !(proj && path.resolve(m0.project).toLowerCase() === path.resolve(proj).toLowerCase())) die(say('auto.cli.del.otherProj', 'автоматизация {id} из другого проекта ({path}) — вернуть её можно из папки того проекта', { id: pos[0], path: m0.project }), 1);
  let m;
  try { m = store.restore(data, pos[0]); } catch (e) { return die(e instanceof Error ? e.message : String(e), 4); }
  process.stdout.write(`${say('auto.cli.del.restored', 'Возвращена «{name}» ({id}), выключена. Включит человек: окно «{win}» → строка «{name}».', { name: m.name, id: m.id, win: say('auto.name', 'Автоматизации') })}\n`);
}

/** Просят пачку: --batch или поле batch в --config. @param {Record<string, string>} o */
function batchAsked(o) {
  if (o.batch !== undefined) return true;
  if (o.config === undefined) return false;
  try { const c = JSON.parse(fs.readFileSync(path.resolve(o.config), 'utf8')); return !!c && typeof c === 'object' && c.batch !== undefined; } catch { return false; } // причину скажет apply
}

/**
 * kermach auto estimate (t2140): цена одной пачки по флагам или по номеру. Описаний не пишет, к серверу не обращается, ключ не читает.
 * Месячный лимит для оценки не нужен: она и говорит, задан ли он. Нечего отправлять или нет цены — код 1.
 * @param {string} data @param {string} proj @param {Record<string, string>} o @param {string[]} pos @param {store.Say} say
 */
function estimate(data, proj, o, pos, say) {
  if (pos.length > 1) die(`лишнее: ${pos.slice(1).join(' ')}. Справка — kermach auto --help`, 1);
  /** @type {any} */
  let base = { model: 'sonnet', pay: 'key', batch: {} };
  if (pos.length) {
    const i = itemById(data, proj, pos[0]);
    if (!i.cfg || /** @type {any} */ (i.cfg).batch === undefined) die(say('auto.cli.batch.notBatch', '{id} — не пачка: оценка считается только у вида «пачка»', { id: i.id }), 1);
    base = JSON.parse(JSON.stringify(i.cfg));
  } else if (!batchAsked(o)) die(say('auto.cli.batch.estHow', 'оценка считается для пачки: kermach auto estimate --batch --files "…" --text "…" или kermach auto estimate a-1234abcd'), 1);
  const cfg = apply(base, o, say);
  // Расписание для оценки не обязательно: без него проверяем с любым, а строки «в месяц» нет.
  const bad = store.check(cfg.repeat === undefined ? { ...cfg, repeat: { kind: 'daily', time: '09:00' } } : cfg, say);
  if (bad) die(bad, 1);
  let e;
  try { e = batchEstimate(proj, cfg, say); } catch (x) { return die(x instanceof Error ? x.message : String(x), 1); }
  const r = estimateLines(say, data, cfg, e);
  if (r.lines.length) process.stdout.write(`${r.lines.join('\n')}\n`);
  if (r.bad) die(r.bad, 1);
}

/** @param {string[]} argv */
async function main(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { process.stdout.write(`${HELP}\n`); return; }
  if (REFUSED.includes(cmd)) {
    die(/^(approve|review-ok)$/.test(cmd)
      ? 'разрешить скрипт или правку агента может только человек: в окне «Автоматизации» он смотрит и нажимает «Разрешить и включить»'
      : 'включить автоматизацию может только человек: в окне «Автоматизации» он смотрит пересказ и нажимает «Разрешить и включить»', 2);
  }
  if (DELETE.includes(cmd)) return del(argv.slice(1));
  if (cmd === 'restore') return restore(argv.slice(1));
  if (!['list', 'show', 'new', 'edit', 'last', 'guide', 'templates', 'estimate'].includes(cmd)) die(`не понял команду «${cmd}». Справка — kermach auto --help`, 1);
  const data = dataDir();
  const say = store.sayOf(data);
  const { o, pos } = flags(argv.slice(1));

  if (cmd === 'guide') { process.stdout.write(`${say('auto.cli.guide', GUIDE)}\n`); return; }
  if (cmd === 'templates') {
    const tpl = require('./templates');
    const t = (/** @type {string} */ k, /** @type {string} */ ru) => say(k, ru);
    for (const x of tpl.list(t, '*')) {
      const tags = [x.project ? say('auto.cli.tpl.project', 'только для проекта') : say('auto.cli.tpl.any', 'для проекта или общая'), x.script ? say('auto.cli.tpl.script', 'скрипт без модели') : `${x.cfg.model}, ${money(x.cfg.budget)}`];
      process.stdout.write(`${x.id}\t${x.name} (${tags.join('; ')})\n    ${x.desc}\n`);
    }
    process.stdout.write(`${say('auto.cli.tpl.how', 'Создать: kermach auto new --template id [--shared] [поля]. У sites адреса — --sites "https://…".')}\n`);
    return;
  }

  const shared = o.shared !== undefined;
  const proj = project();
  // Общая автоматизация (t2107) папки проекта не требует; list --shared, show и last общие тоже видят.
  if (!proj && !(shared && cmd !== 'edit')) die('нет папки .kermach ни в текущей папке, ни выше — kermach auto работает в папке проекта Kermach (общая автоматизация — с флагом --shared)', 1);
  if (cmd === 'estimate') return estimate(data, proj, o, pos, say);
  if (shared && cmd === 'edit') die(say('auto.cli.commonNo', 'общие автоматизации агент не меняет — только автоматизации своего проекта'), 1);

  if (cmd === 'list' && o.deleted !== undefined) {
    const box = store.trashList(data, shared ? '' : proj);
    if (!box.length) process.stdout.write(`${say('auto.cli.del.empty', 'корзина пуста')}\n`);
    for (const m of box) process.stdout.write(`${m.id}\t${say('auto.cli.del.until', 'лежит до {date}', { date: day(m.until) })}\t${m.name}${m.by === 'agent' ? `\t${say('auto.cli.del.byAgent', 'удалил агент')}` : ''}\n`);
    if (box.length) process.stdout.write(`${say('auto.cli.del.howBack', 'Вернуть: kermach auto restore <номер> — вернётся выключенной.')}\n`);
    return;
  }

  if (cmd === 'list') {
    const items = itemsOf(data, shared ? '' : proj);
    if (!items.length) process.stdout.write(shared ? `${say('auto.cli.noShared', 'общих автоматизаций нет')}\n` : 'автоматизаций в проекте нет\n');
    for (const i of items) {
      const st = i.error ? 'ошибка' : i.agent ? (i.agent === 'new' ? 'выключена: создал агент, ждёт человека' : i.agent === 'outside' ? 'не идёт: файлы изменены мимо окна, ждёт человека' : i.agent === 'foreign' ? 'не идёт: пачка пришла с папкой проекта, ждёт человека' : 'выключена: изменил агент, ждёт человека') : i.foreign ? 'не включена на этом компьютере' : i.on ? 'включена' : 'выключена';
      const name = i.cfg && i.cfg.name ? i.cfg.name : i.raw && typeof i.raw.name === 'string' ? i.raw.name : '';
      process.stdout.write(`${i.id}\t${st}\t${repeatShort(i.cfg && i.cfg.repeat, i.cfg && i.cfg.events)}\t${name}${i.error ? `\t${i.error}` : ''}\n`);
    }
    if (!shared) { const n = itemsOf(data, '').length; if (n) process.stdout.write(`${say('auto.cli.sharedCount', 'общих автоматизаций: {n} — kermach auto list --shared', { n })}\n`); }
    return;
  }

  if (cmd === 'show') {
    const i = itemById(data, proj, pos[0], true);
    const read = (/** @type {string} */ f) => { try { return fs.readFileSync(path.join(i.dir, f), 'utf8'); } catch (e) { return `(не прочитан: ${e instanceof Error ? e.message : e})`; } };
    const head = `${i.id} — ${i.agent === 'outside' ? 'не идёт: файлы изменены мимо окна, ждёт человека' : i.agent === 'foreign' ? 'не идёт: пачка пришла с папкой проекта, ждёт человека' : i.agent ? 'выключена: правка агента ждёт человека' : i.on ? 'включена' : 'выключена'}\nпапка: ${i.dir}\n${i.error ? `ошибка: ${i.error}\n` : ''}`;
    if (o.json !== undefined || !i.cfg) { process.stdout.write(`${head}\n--- automation.json\n${read('automation.json')}\n--- задание.md\n${read('задание.md')}\n`); return; }
    process.stdout.write(`${head}\n${summary(say, i.cfg, i.task, i, data)}\n\n--- задание.md\n${i.task}\n`);
    return;
  }

  if (cmd === 'last') {
    const i = itemById(data, proj, pos[0], true);
    const name = i.cfg && i.cfg.name ? i.cfg.name : i.id;
    const out = [say('auto.cli.last.state', '{name} ({id}): {state}', { name, id: i.id, state: stateWords(say, i) })];
    if (i.cfg && i.cfg.script) {
      const s = store.scriptState(data, i);
      const code = s ? s.code : 'none';
      out.push(code === 'ok' ? say('auto.cli.last.scriptOk', 'Скрипт разрешён человеком.')
        : code === 'changed' ? say('auto.cli.last.scriptChanged', 'Скрипт изменили после «да» — не запустится, пока человек не разрешит его снова.')
        : code === 'bad' ? say('auto.cli.last.scriptBad', 'Скрипт не прочитан: {why}', { why: s ? s.error : '' })
        : say('auto.cli.last.scriptNone', 'Скрипт ещё не разрешён — не запустится, пока человек не нажмёт «{view}» → «{yes}».', { view: say('auto.scriptView', 'Посмотреть и разрешить'), yes: say('auto.scriptYes', 'Да, включить') }));
    }
    const last = store.runs(data, i.id, 1)[0];
    if (!last) out.push(say('auto.cli.last.none', 'Прогонов ещё не было.'));
    else {
      const run = store.readRun(path.join(store.runsOf(data, i.id), last.stamp));
      out.push(say('auto.cli.last.run', 'Последний прогон {at}: {res}', { at: stampDate(last.stamp), res: resultWords(say, run.result, run.md) }));
    }
    process.stdout.write(`${out.join('\n')}\n`);
    return;
  }

  if (cmd === 'new') {
    if (pos.length) die(`лишнее: ${pos.join(' ')}. Справка — kermach auto --help`, 1);
    const where = shared ? '' : proj;
    /** @type {any} */
    let base = batchAsked(o) ? { model: 'sonnet', pay: 'key', catchUp: true, notify: true, batch: {} } : { agent: 'claude', model: 'sonnet', budget: 0.5, catchUp: true, notify: true, internet: false, writeProject: false, commands: [], memory: 1 };
    let task = taskOf(o);
    /** @type {{ file: string, text: string } | undefined} */
    let script;
    if (o.template !== undefined && !base.batch) {
      const tpl = require('./templates');
      const x = tpl.byId(o.template);
      if (!x) die(say('auto.cli.tplUnknown', 'шаблона «{id}» нет. Список — kermach auto templates', { id: o.template }), 1);
      if (x.project && !where) die(say('auto.cli.tplProject', 'шаблону «{id}» нужна папка проекта: создайте его без --shared, из папки проекта', { id: x.id }), 1);
      const one = tpl.list((k, ru) => say(k, ru), '*').find((t) => t.id === x.id);
      base = { ...base, ...JSON.parse(JSON.stringify(x.cfg)), name: one ? one.name : x.name };
      // Повтор с датой отсчёта (каждые N часов, один раз) — от сегодняшнего дня, как у кнопки шаблона в окне (app.js).
      if (base.repeat && (base.repeat.kind === 'hours' || base.repeat.kind === 'once') && !base.repeat.date) base.repeat.date = today();
      // Сторож сайтов из команды всегда с ключом sites (t2107): без него в окне нет поля «Адреса сайтов» (page.js, Array.isArray(c.sites)).
      if (x.id === 'sites' && !Array.isArray(base.sites)) base.sites = [];
      if (x.script) script = x.script;
      if (task === undefined) task = one ? one.task : x.task;
    }
    const cfg = apply(base, o, say);
    if (cfg.batch !== undefined) task = batchTask(cfg, say);
    if (cfg.agent === 'codex' && o.model === undefined) cfg.model = 'auto';
    if (task === undefined || !task.trim()) die('нужно задание: --task файл.md, --task - (из ввода) или --text "…"', 1);
    // Сначала правила store (checkBatch называет модель, ключи, источник), потом цена: отказ до записи.
    if (cfg.batch !== undefined && !store.check(cfg, say)) { const why = unpriced(cfg, say); if (why) die(why, 1); }
    let id;
    try { id = store.create(data, { project: where, cfg, task, agent: true }); } catch (e) { die(e instanceof Error ? e.message : String(e), 1); }
    const item = store.find(data, id);
    // Файл скрипта шаблона (t2107) — рядом с описанием, как у кнопки шаблона в окне. «Да» на скрипт даёт только человек.
    if (script && item) { const sp = store.scriptPath(item, script.file); if (!fs.existsSync(sp)) fs.writeFileSync(sp, script.text); }
    process.stdout.write(`${say('auto.cli.created', 'создана {id}, выключена. Включит человек в окне «Автоматизации» кнопкой «Разрешить и включить».', { id })}\n`);
    process.stdout.write(`${summary(say, cfg, task, { project: where, agent: 'new', on: false, id, dir: item ? item.dir : '' }, data)}\n`);
    if (o.json !== undefined) process.stdout.write(`${JSON.stringify(cfg, null, 2)}\n`);
    return;
  }

  // edit
  if (pos.length !== 1) die('нужен один номер: kermach auto edit a-1234abcd [поля]', 1);
  if (o.template !== undefined) die(say('auto.cli.tplEdit', '--template — только для new: шаблон создаёт новую автоматизацию'), 1);
  const i = itemById(data, proj, pos[0]);
  const base = i.cfg || i.raw;
  if (!base) die(`${i.id}: automation.json не прочитан (${i.error}) — поправьте файл или задайте все поля через --config`, 1);
  const cfg = apply(JSON.parse(JSON.stringify(base)), o, say);
  const t = cfg.batch !== undefined ? batchTask(cfg, say) : taskOf(o);
  const task = t === undefined ? i.task : t;
  if (!task.trim()) die('задание пустое', 1);
  if (cfg.batch !== undefined && !store.check(cfg, say)) { const why = unpriced(cfg, say); if (why) die(why, 1); }
  let res;
  try { res = store.agentEdit(data, i, cfg, task); } catch (e) { die(e instanceof Error ? e.message : String(e), 1); }
  let warn = '';
  // Задача Планировщика есть только у автоматизации с повтором (t1916: «только по событию» — без задачи).
  if (res.wasOn && base.repeat) warn = await disableTask(res.id);
  process.stdout.write(`${say('auto.cli.edited', 'изменена {id}, выключена. Человек увидит пересказ и «было — стало» в окне «Автоматизации» и включит сам кнопкой «Разрешить и включить».', { id: res.id })}\n`);
  if (warn) process.stdout.write(`${say('auto.cli.taskWarn', 'задачу Планировщика не выключить ({why}) — прогон всё равно откажет, пока человек не посмотрит правку', { why: warn })}\n`);
  process.stdout.write(`${summary(say, cfg, task, { project: i.project, agent: 'edit', on: false, id: res.id, dir: i.dir }, data)}\n`);
  if (o.json !== undefined) process.stdout.write(`${JSON.stringify(cfg, null, 2)}\n`);
}

module.exports = { main, HELP, GUIDE, repeatOf, summaryLines, batchEstimate, estimateLines, perMonth, BATCH_CAP };
