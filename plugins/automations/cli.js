// @ts-check
// kermach auto (t1915, the automation functions spec, item 16): an agent creates and edits the automations of its own project without the window. It calls bin\lib\kermach.js.
// The owner's decision of 13–14.11: "yes, it may": the agent changes, only the person enables, in the "Automations" window.
// An automation created or edited by the command is switched off, and the computer registry holds an agent mark (store.agentEdit): a run refuses
// until the person reviews the "was and now" view and presses "Enable". There is no enable command; it is refused with code 2.
// t2109 (the owner's words of 21.11: the agent should not only create automations but also delete them): delete moves to the trash for 30 days
// (store.trash), restore brings it back switched off, list --deleted shows the trash.
// The command does not find out who calls it: kermach auto is always the agent's path.
// t2107 (the scouting notes in spikes\t2106-auto-chat, the owner's words of 21.11: automations should be created right from the chat):
// guide is the instruction for the agent, templates and new --template are the templates, --shared is a shared automation, --sites and --pages are addresses,
// the retelling "what, when, how much it costs, where" after new, edit and in show, last is the result of the last run. The texts are the auto.cli.* keys in translate\<language>.json.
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

/** The instruction for the agent (t2107): kermach auto guide. The text is Russian; the translations are under the key auto.cli.guide. */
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

/** Commands forbidden to the agent: enable and approve are for the person in the window only. Deleting is allowed (t2109): see DELETE. */
const REFUSED = ['on', 'enable', 'activate', 'включить', 'approve', 'review-ok'];
/** The delete words (t2109): all of them are one delete command, into the trash. */
const DELETE = ['delete', 'remove', 'rm', 'del', 'drop', 'удалить'];
/** Flags without a value (t2107; deleted is t2109). */
const BARE = ['shared', 'json', 'deleted', 'batch'];
/** Flags of the "batch" kind (t2140): only together with --batch or on a batch automation. */
const BATCH_FLAGS = ['recipe', 'files', 'lines-file', 'web', 'max-tokens', 'effort'];
/** The batch cap and estimate come from the run (t2141): there is no second calculation. */
const { BATCH_CAP, batchEstimate, pricedModels, skippedText } = require('./run');

/** @param {string} msg @param {number} code @returns {never} */
function die(msg, code) {
  process.stderr.write(`kermach: ${msg}\n`);
  process.exit(code);
}

/** The project folder: from the current one upward to the first that has .kermach. @returns {string} */
function project() {
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    try { if (fs.statSync(path.join(d, '.kermach')).isDirectory()) return d; } catch { /* not here, so go up */ }
    if (path.dirname(d) === d) return '';
  }
}

/** The program data folder: the same as for the window and the run (KERMACH_DATA or %APPDATA%\Kermach). */
const dataDir = () => require('../../daemon/protocol').DATA_DIR;

/** Flags become fields; positional arguments are kept apart. --on and the like are refused: only a person enables. @param {string[]} rest */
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

/** Today as YYYY-MM-DD. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** A repeat from a string: daily 09:00, weekdays 09:00, weekly 1 09:00, hours 3 [date] 09:00, once date 09:00. @param {string} s */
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

/** yes/no (in several languages) becomes true/false. @param {string} k @param {string} v */
function yes(k, v) {
  if (/^(да|yes|true|1|так|ja)$/i.test(v)) return true;
  if (/^(нет|no|false|0|ні|nein)$/i.test(v)) return false;
  return die(`--${k}: да или нет`, 1);
}

/** A list of addresses from a string "a, b" (comma, semicolon, space or line break). @param {string} s */
const urlsOf = (s) => String(s).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

/**
 * The flag fields applied over cfg. --sites and --pages (t2107): availability-check addresses are only for an automation with a script
 * (the site watcher gets them in the KERMACH_SITES variable); pages are only for an automation with an agent: a script does not read them.
 * The owner's mistake of 21.11 was a site address in the pages field: for a site watcher --pages is refused with an explanation of where the address goes.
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
  // No repeat (t1916): the key is absent altogether, as the window writes it; the save check then requires an event.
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
  if (alien) die(say('auto.cli.batch.only', '--{k} is a field of the batch kind: a new batch is kermach auto new --batch. An ordinary automation cannot be turned into a batch — create a new one', { k: alien }), 1);
  const scriptOnly = !!cfg.script && !cfg.script.agent;
  if (o.sites !== undefined) {
    if (!cfg.script) die(say('auto.cli.sitesNoScript', '--sites are addresses for the "site responds" check: only the site watcher script receives them. Create the watcher: kermach auto new --template sites --sites "…". Pages the agent should read go in --pages'), 1);
    cfg.sites = urlsOf(o.sites).map(store.normSite);
  }
  if (o.pages !== undefined) {
    if (scriptOnly || Array.isArray(cfg.sites)) die(say('auto.cli.pagesSites', '--pages are pages the run\'s agent will read; this automation works as a script and reads no pages. A site address for the "site responds" check goes in --sites'), 1);
    cfg.browser = { pages: urlsOf(o.pages) };
  }
  return cfg;
}

/**
 * The "batch" kind fields (t2140) applied over cfg: the instruction (--text, --task), the recipe, file masks, lines, web search, length, effort.
 * --agent, --internet, --write-project and --sites, --pages stay in cfg: the refusal "the batch kind has no such key" comes from store.checkBatch, the one place for the rules.
 * @param {any} cfg @param {Record<string, string>} o @param {store.Say} say
 */
function applyBatch(cfg, o, say) {
  if (o.shared !== undefined) die(say('auto.cli.batch.noShared', 'the batch kind has no --shared: a batch cannot be shared (for all projects), it reads the files of one project. Explain this to the person and suggest they choose a project: for this project create it without --shared'), 1);
  const no = ['template', 'budget'].find((k) => o[k] !== undefined);
  if (no) die(say('auto.cli.batch.no', 'the batch kind has no --{k}: a batch works with the files of one project, and money is capped by the monthly limit set by the person', { k: no }), 1);
  if (o.sites !== undefined) cfg.sites = urlsOf(o.sites);
  if (o.pages !== undefined) cfg.browser = { pages: urlsOf(o.pages) };
  const b = cfg.batch;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return cfg; // store.check will name the shape of the field
  const off = (/** @type {string} */ v) => /^(нет|no|none|ні|nein|)$/i.test(v.trim());
  const text = taskOf(o);
  if (o.recipe !== undefined) {
    if (off(o.recipe)) delete b.recipe;
    // The instruction of the old description would override the new recipe's instruction (run.js: prompt wins over recipe).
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

/** The batch's task .md file: its instruction, or the recipe name without one. The run sends the batch field; the file is for the person. @param {any} cfg @param {store.Say} say */
function batchTask(cfg, say) {
  const b = cfg.batch && typeof cfg.batch === 'object' ? cfg.batch : {};
  return (typeof b.prompt === 'string' && b.prompt.trim()) || say('auto.cli.batch.recipe', 'Recipe "{r}"', { r: String(b.recipe || '') });
}

/** A batch model with no price in the table (request.PRICE): the run will never send it, so no description is written. Returns the refusal text or ''. @param {any} cfg @param {store.Say} say */
function unpriced(cfg, say) {
  const request = require('../credits/request');
  const model = request.modelId(cfg.model);
  return Object.prototype.hasOwnProperty.call(request.PRICE, model) ? '' : say('auto.cli.batch.unpriced', 'the price of model {model} is not in the table — the batch cannot be estimated, the run will not send it. Models with a known price (--model): {models}', { model, models: pricedModels() });
}

/** An estimate sum: from one cent up, rounded up to cents; smaller is shown as $0.0042. @param {number} n */
const cents = (n) => (n >= 0.01 ? `$${Math.ceil(n * 100 - 1e-6) / 100}` : `$${Number(n.toFixed(4))}`);

/**
 * The estimate lines for the person: requests and price, the cap, the monthly limit, skipped files. If there is nothing to send or the model has no price, bad is set.
 * @param {store.Say} say @param {string} data @param {any} cfg @param {ReturnType<typeof batchEstimate>} e
 */
function estimateLines(say, data, cfg, e) {
  const skipped = skippedText(e.skipped.slice(0, 10), say) + (e.skipped.length > 10 ? ` … +${e.skipped.length - 10}` : '');
  const lines = [];
  let bad = '';
  if (!e.count) bad = say('auto.cli.batch.empty', 'no file matches the masks now and there are no lines — nothing to send, no price');
  else if (!e.priced) bad = say('auto.cli.batch.unpriced', 'the price of model {model} is not in the table — the batch cannot be estimated, the run will not send it. Models with a known price (--model): {models}', { model: e.model, models: pricedModels() });
  else {
    lines.push(say('auto.cli.batch.price', 'One batch now: {n} requests, model {model}; usually about {typical}, worst case {worst}. Estimated from the files, the server was not contacted.', { n: e.count, model: e.model, typical: cents(e.typical), worst: cents(e.worst) }));
    const n = cfg.repeat ? perMonth(cfg.repeat) : 0;
    if (n > 1) lines.push(say('auto.cli.batch.month', 'Per month: about {n} batches, usually about {sum}.', { n, sum: cents(n * e.typical) }));
    lines.push(e.worst > e.cap ? say('auto.cli.batch.over', 'The threshold for one batch is {cap}: now the worst case is higher, the run will not send it and will say so. Reduce the number of files, the answer length (--max-tokens) or take a cheaper model.', { cap: money(e.cap) })
      : say('auto.cli.batch.cap', 'The threshold for one batch is {cap} in the worst case: the run does not send anything more expensive and says so.', { cap: money(e.cap) }));
  }
  if (skipped) lines.push(say('auto.cli.batch.skipped', 'Skipped: {list}', { list: skipped }));
  const spend = require('./spend');
  if (spend.limitSet(data)) {
    const m = spend.month(data);
    lines.push(say('auto.cli.batch.limit', 'Monthly limit set by the person: {limit}, already taken {spent}.', { limit: money(m.limit), spent: cents(m.spent + (m.held || 0)) }));
  } else lines.push(say('auto.cli.batch.noLimit', 'The monthly limit is not set — the batch will not be saved. The person sets it: the "{win}" window → the line with this month\'s spending → "{edit}".', { win: say('auto.name', 'Automations'), edit: say('auto.spend.edit', 'Change limit') }));
  return { lines, bad };
}

/** The task text from --task (a file, or "-" for standard input) or --text; undefined if not given. @param {Record<string, string>} o */
function taskOf(o) {
  if (o.text !== undefined) return o.text;
  if (o.task === undefined) return undefined;
  try { return (o.text = o.task === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(o.task), 'utf8')); } catch (e) { return die(`--task: ${e instanceof Error ? e.message : e}`, 1); }
}

/** The repeat as a short phrase for the list; with no repeat, the events (t1916). @param {any} r @param {any} [ev] */
function repeatShort(r, ev) {
  if (!r && ev && typeof ev === 'object') return `events ${[...(Array.isArray(ev.on) ? ev.on : []), ...(Array.isArray(ev.after) ? ev.after.map((a) => `after:${a}`) : []), ...(ev.folder && typeof ev.folder === 'object' ? [`folder:${ev.folder.path}`] : [])].join(',')}`;
  if (!r) return '—';
  if (r.kind === 'weekly') return `weekly ${r.day} ${r.time}`;
  if (r.kind === 'hours') return `hours ${r.hours} ${r.time}`;
  if (r.kind === 'once') return `once ${r.date} ${r.time}`;
  return `${r.kind} ${r.time}`;
}

/** The project's automations; proj '' means the shared ones (t2107). @param {string} data @param {string} proj */
const itemsOf = (data, proj) => (proj
  ? store.list(data, [proj]).filter((i) => i.project && path.resolve(i.project).toLowerCase() === path.resolve(proj).toLowerCase())
  : store.list(data, []).filter((i) => !i.project));

/** The number is validated and exists in the project (or among the shared ones, with shared). @param {string} data @param {string} proj @param {string} id @param {boolean} [shared] */
function itemById(data, proj, id, shared = false) {
  if (!id || !store.ID_RE.test(id)) die(`нужен номер автоматизации вида a-1234abcd. Номера — kermach auto list`, 1);
  const i = (proj ? itemsOf(data, proj) : []).find((x) => x.id === id) || (shared ? itemsOf(data, '').find((x) => x.id === id) : undefined);
  if (!i) die(proj ? `автоматизации ${id} нет в проекте ${proj}${shared ? ' и среди общих' : ''}` : `общей автоматизации ${id} нет`, 1);
  return /** @type {store.Item} */ (i);
}

/** Disables the Scheduler task after an enabled automation is edited: otherwise every due time adds a refusal to the history. The run would refuse anyway. @param {string} id */
async function disableTask(id) {
  const schedule = require('./schedule');
  const r = await schedule.schtasks(['/Change', '/TN', schedule.taskName(id), '/DISABLE']);
  return r.code === 0 ? '' : r.out || `schtasks: код ${r.code}`;
}

/** Date and time as DD.MM.YYYY HH:MM. @param {Date} d */
const when = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** The repeat in words, in the person's language. @param {store.Say} say @param {any} r */
function repeatWords(say, r) {
  if (r.kind === 'daily') return say('auto.cli.rep.daily', 'every day at {time}', { time: r.time });
  if (r.kind === 'weekdays') return say('auto.cli.rep.weekdays', 'on weekdays (Mon–Fri) at {time}', { time: r.time });
  if (r.kind === 'weekly') return say('auto.cli.rep.weekly', 'once a week, {day}, at {time}', { time: r.time, day: say(`auto.cli.day${r.day}`, ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][r.day] || String(r.day)) });
  if (r.kind === 'hours') return say('auto.cli.rep.hours', 'every {n} h (counting from {date} {time})', { n: r.hours, date: r.date, time: r.time });
  if (r.kind === 'once') return say('auto.cli.rep.once', 'once: {date} at {time}', { date: r.date, time: r.time });
  return String(r.kind);
}

/** Runs per month for a repeat (an estimate). @param {any} r */
function perMonth(r) {
  if (r.kind === 'daily') return 30;
  if (r.kind === 'weekdays') return 22;
  if (r.kind === 'weekly') return 4;
  if (r.kind === 'hours') return Math.round((30 * 24) / r.hours);
  return 1;
}

/** Money: $0.05, $1.2. @param {number} n */
const money = (n) => `$${Number(n.toFixed(2))}`;

/** The "What" line of a batch: the instruction or recipe, the source, the model, the search, when the result arrives. @param {store.Say} say @param {any} cfg @param {string} name */
function batchWhat(say, cfg, name) {
  const b = cfg.batch && typeof cfg.batch === 'object' ? cfg.batch : {};
  const first = batchTask(cfg, say).split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const src = [
    ...(Array.isArray(b.files) && b.files.length ? [say('auto.cli.sum.batchFiles', 'files {list}', { list: b.files.slice(0, 5).join(', ') + (b.files.length > 5 ? '…' : '') })] : []),
    ...(Array.isArray(b.lines) && b.lines.length ? [say('auto.cli.sum.batchLines', 'lines: {n}', { n: b.lines.length })] : []),
  ].join(', ');
  return say('auto.cli.sum.batchWhat', '{name}: a batch of requests to Claude ({model}{web}) — {src}; with each: {what}. The result usually comes in under an hour, a day at most', {
    name, model: cfg.model, web: b.web ? say('auto.cli.sum.batchWeb', ', with web search') : '', src, what: first.length > 160 ? `${first.slice(0, 157)}…` : first.replace(/[.!]+$/, '') });
}

/**
 * The four lines of the retelling (t2107, t2110): What, When (the next start), How much it costs, Where. One source of text
 * for kermach auto and for the review screen in the "Automations" window (app.js, auto:review).
 * @param {store.Say} say @param {any} cfg @param {string} task @param {{ project: string, on?: boolean, id: string }} it
 * @returns {string[]}
 */
function summaryLines(say, cfg, task, it) {
  const name = cfg.name || it.id;
  const scriptOnly = !!cfg.script && !cfg.script.agent;
  const first = String(task || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  const isBatch = cfg.batch !== undefined;
  let what = isBatch ? batchWhat(say, cfg, name) : scriptOnly
    ? say('auto.cli.sum.script', '{name}: works as the script {file}, without a model', { name, file: cfg.script.file || cfg.script.command })
    : `${name}: ${first.length > 160 ? `${first.slice(0, 157)}…` : first.replace(/[.!]+$/, '')}`;
  if (Array.isArray(cfg.sites)) what += say('auto.cli.sum.sites', '. Checks whether the sites respond: {list}', { list: cfg.sites.length ? cfg.sites.join(', ') : say('auto.cli.sum.sitesNone', 'no addresses entered') });
  if (cfg.browser && Array.isArray(cfg.browser.pages)) what += say('auto.cli.sum.pages', '. Reads pages: {list}', { list: cfg.browser.pages.join(', ') });
  const r = cfg.repeat;
  const ev = cfg.events;
  let whenText;
  if (r) {
    const next = store.nextRun(r, new Date());
    whenText = `${repeatWords(say, r)}${next ? say('auto.cli.sum.next', ' (next run — {at}{ifOn})', { at: when(next), ifOn: it.on ? '' : say('auto.cli.sum.ifOn', ', if it is turned on by then') }) : say('auto.cli.sum.noNext', ' (no more runs)')}`;
  } else if (ev) whenText = say('auto.cli.sum.events', 'on an event: {list}, at most {n} per hour', { list: repeatShort(null, ev).replace(/^events /, ''), n: Number.isInteger(ev.perHour) ? ev.perHour : store.PER_HOUR });
  else whenText = say('auto.cli.sum.manual', 'only with the "Run now" button');
  let cost;
  const runs = r ? perMonth(r) : 0;
  const month = isBatch ? '' : runs ? say('auto.cli.sum.month', ', about {sum} per month ({n} runs)', { sum: money(runs * cfg.budget), n: runs }) : say('auto.cli.sum.monthEv', ', per month — depends on the number of events');
  if (isBatch) cost = say('auto.cli.sum.batch', 'API key, half the price of ordinary requests: at most {cap} per batch in the worst case and no more than the monthly limit', { cap: money(BATCH_CAP) });
  else if (scriptOnly) cost = say('auto.cli.sum.free', '$0 — a script without a model, spends no money');
  else if (cfg.agent === 'codex') cost = say('auto.cli.sum.codex', 'by codex subscription: codex has no money limit per run');
  else if (cfg.script && cfg.script.agent) cost = say('auto.cli.sum.both', 'the script is free; the agent runs only when the script returned 1: up to {sum} per run', { sum: money(cfg.budget) }) + month;
  else cost = say('auto.cli.sum.budget', 'up to {sum} per run', { sum: money(cfg.budget) }) + month;
  const where = it.project ? say('auto.cli.sum.project', 'this project — {path}', { path: it.project }) : say('auto.cli.sum.shared', 'all projects — a shared automation, in the window under "Global"');
  const lines = [
    say('auto.cli.sum.what', 'What: {v}', { v: what }),
    say('auto.cli.sum.when', 'When: {v}', { v: whenText }),
    say('auto.cli.sum.cost', 'Cost: {v}', { v: cost }),
    say('auto.cli.sum.where', 'Where: {v}', { v: where }),
  ];
  return lines;
}

/**
 * The retelling (t2107): the four summaryLines lines and the way to the button. An agent's edit (t2110) has one button, "Allow and enable":
 * it approves the description, allows the script and enables, so it has no separate line about the script.
 * @param {store.Say} say @param {any} cfg @param {string} task @param {{ project: string, agent?: string, on?: boolean, id: string, dir?: string }} it
 * @param {string} data the data folder, which holds the script state
 */
function summary(say, cfg, task, it, data) {
  const lines = summaryLines(say, cfg, task, it);
  if (cfg.batch !== undefined && it.project) {
    try { const r = estimateLines(say, data, cfg, batchEstimate(it.project, data, cfg, say)); lines.push(...(r.bad ? [r.bad] : []), ...r.lines); } catch (e) { lines.push(say('auto.cli.batch.fail', 'The estimate was not calculated: {why}', { why: e instanceof Error ? e.message : String(e) })); }
  }
  const name = cfg.name || it.id;
  const win = say('auto.name', 'Automations');
  // A batch that arrived with the folder (t2141) is enabled through the same screen, with the price.
  const held = it.agent === 'new' || it.agent === 'edit' || it.agent === 'foreign' || (it.foreign && cfg.batch !== undefined);
  // Changed outside the window (t1973): the old path through "was and now"; the single t2110 button is only for what the agent created or edited.
  if (it.agent === 'outside') lines.push(say('auto.cli.sum.howOn', 'To turn on (only a person): the "{win}" window → the "{name}" row → "{view}" → "{yes}".', { win, name, view: say('auto.rev.view', 'Review "before — after"'), yes: say('auto.rev.yes', 'Enable') }));
  else if (held) lines.push(say('auto.cli.sum.howOn1', 'To turn on (only a person): the "{win}" window → the "{name}" row → "{view}" → "{yes}".', { win, name, view: say('auto.rev.viewAll', 'Review and turn on'), yes: say('auto.rev.yesAll', 'Allow and turn on') }));
  else lines.push(it.on ? say('auto.cli.sum.isOn', 'Turned on.') : say('auto.cli.sum.howOnPlain', 'Turned off. To turn on (only a person): the "{win}" window → the "{name}" row → the switch.', { win, name }));
  if (!held && cfg.script && it.dir) {
    const s = store.scriptState(data, /** @type {any} */ (store.find(data, it.id) || it));
    if (!s || s.code !== 'ok') lines.push(say('auto.cli.sum.scriptAsk', 'The script is also allowed by a person: in the same place "{view}" → "{yes}".', { view: say('auto.scriptView', 'Review and allow'), yes: say('auto.scriptYes', 'Yes, enable') }));
  }
  if (Array.isArray(cfg.sites) && !cfg.sites.length) lines.push(say('auto.cli.sum.sitesAsk', 'No site addresses — the run will not start. Enter them: kermach auto edit {id} --sites "https://…" or in the window "{settings}" → "{field}".', { id: it.id, settings: say('auto.settings', 'Settings'), field: say('auto.fSites', 'Site addresses') }));
  return lines.join('\n');
}

/** The state in words: enabled, disabled, waiting for the person. @param {store.Say} say @param {store.Item} i */
function stateWords(say, i) {
  if (i.error) return say('auto.cli.st.error', 'error in the description: {why}', { why: i.error });
  if (i.agent === 'outside') return say('auto.cli.st.outside', 'not running: files changed outside the window, waiting for a person');
  if (i.agent === 'new') return say('auto.cli.st.new', 'turned off: created by an agent, waiting for a person');
  if (i.agent === 'foreign') return say('auto.cli.st.foreignBatch', 'not running: the batch came with the project folder, waiting for a person');
  if (i.agent) return say('auto.cli.st.agent', 'turned off: the agent\'s change is waiting for a person');
  if (i.foreign) return say('auto.cli.st.foreign', 'not turned on on this computer');
  return i.on ? say('auto.cli.st.on', 'turned on') : say('auto.cli.st.off', 'turned off');
}

/** A run result in words (t2107, kermach auto last). @param {store.Say} say @param {any} r the result .json of the run @param {string} md the answer */
function resultWords(say, r, md) {
  const s = r.status;
  // The first one or two lines of the answer (t2107): for a site watcher the first is the "not responding" header and the second is the address itself.
  const line = String(r.error || md.split(/\r?\n/).map((l) => l.trim().replace(/^#+\s*/, '')).filter(Boolean).slice(0, 2).join(' ') || '');
  const cut = line.length > 240 ? `${line.slice(0, 237)}…` : line;
  const head = s === 'done' && r.batch && r.batch.state === 'sent' ? say('auto.cli.res.batchSent', 'the batch is sent, the result has not come yet (usually under an hour, a day at most)')
    : s === 'done' ? (r.quiet ? say('auto.cli.res.quiet', 'passed, nothing to report') : say('auto.cli.res.done', 'passed'))
    : s === 'error' ? say('auto.cli.res.error', 'error')
    : s === 'budget' ? say('auto.cli.res.budget', 'stopped: the money limit per run ran out')
    : s === 'stopped' ? say('auto.cli.res.stopped', 'stopped: it ran too long')
    : s === 'cancelled' ? say('auto.cli.res.cancelled', 'stopped by a person')
    : s === 'refused' ? say('auto.cli.res.refused', 'did not start')
    : s === 'skipped' ? say('auto.cli.res.skipped', 'skipped by a condition')
    : say('auto.cli.res.cut', 'interrupted or still running');
  const cost = typeof r.cost === 'number' ? say('auto.cli.res.cost', ', spent {sum}', { sum: money(r.cost) }) : '';
  return `${head}${cost}${cut ? `: ${cut}` : '.'}`;
}

/** The run date from the folder name YYYY-MM-DD_HHMMSS. @param {string} stamp */
const stampDate = (stamp) => { const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/.exec(stamp); return m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}` : stamp; };

/** A DD.MM.YYYY date from an ISO string. @param {string} iso */
const day = (iso) => { const d = new Date(iso); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

/**
 * Removes the Scheduler task the same way as the window (app.js, auto:delete): the Kermach folder, then the old TERMINALUS one (t1305).
 * No task (created by the agent, "by event only") is not a failure. Returns the error text or ''. @param {string} id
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
 * kermach auto delete a-… (t2109): into the trash. The number is an automation of this project or a shared one (--shared is not needed).
 * A run in progress is refused, code 4. If the Scheduler task cannot be removed, it is refused before any change on disk, code 4: we do not delete around it.
 * @param {string[]} rest
 */
async function del(rest) {
  const data = dataDir();
  const say = store.sayOf(data);
  const { pos } = flags(rest);
  if (pos.length !== 1) die(say('auto.cli.del.oneId', 'one number is needed: kermach auto delete a-1234abcd. Numbers — kermach auto list'), 1);
  const proj = project();
  const i = itemById(data, proj, pos[0], true);
  const name = (i.cfg && i.cfg.name) || (i.raw && typeof i.raw.name === 'string' ? i.raw.name : '') || i.id;
  if (store.running(data, i.id)) die(say('auto.trash.running', 'automation {id} has a run in progress — it cannot be deleted. Wait until it finishes, or stop it in the “Automations” window', { id: i.id }), 4);
  const wasOn = i.on;
  if (!i.foreign) {
    const bad = await dropTask(i.id);
    if (bad) die(say('auto.cli.del.taskFail', 'could not remove the Task Scheduler task for {id} ({why}) — the automation is not deleted. Delete it in the “Automations” window: row “{name}” → “Settings” → “Delete”', { id: i.id, why: bad, name }), 4);
  }
  let m;
  try { m = store.trash(data, i, 'agent'); } catch (e) { return die(e instanceof Error ? e.message : String(e), 4); }
  const out = [say('auto.cli.del.done', 'Deleted “{name}” ({id}). It is in the trash until {date}: the description and runs are kept.', { name, id: i.id, date: day(m.until) })];
  if (wasOn) out.push(say('auto.cli.del.wasOn', 'It was turned on — now turned off, the Task Scheduler task is removed.'));
  out.push(say('auto.cli.del.back', 'Bring back: kermach auto restore {id} — it comes back turned off, a person turns it on in the window. After {date} the trash is emptied automatically.', { id: i.id, date: day(m.until) }));
  process.stdout.write(`${out.join('\n')}\n`);
}

/** kermach auto restore a-… (t2109): out of the trash, switched off. Only for this project or a shared one. @param {string[]} rest */
async function restore(rest) {
  const data = dataDir();
  const say = store.sayOf(data);
  const { pos } = flags(rest);
  if (pos.length !== 1 || !store.ID_RE.test(pos[0])) die(say('auto.cli.del.oneIdBack', 'one number is needed: kermach auto restore a-1234abcd. What is in the trash — kermach auto list --deleted'), 1);
  const proj = project();
  const m0 = store.trashMeta(data, pos[0]);
  if (m0 && m0.project && !(proj && path.resolve(m0.project).toLowerCase() === path.resolve(proj).toLowerCase())) die(say('auto.cli.del.otherProj', 'automation {id} is from another project ({path}) — it can be brought back from that project\'s folder', { id: pos[0], path: m0.project }), 1);
  let m;
  try { m = store.restore(data, pos[0]); } catch (e) { return die(e instanceof Error ? e.message : String(e), 4); }
  process.stdout.write(`${say('auto.cli.del.restored', 'Brought back “{name}” ({id}), turned off. A person turns it on: “{win}” window → row “{name}”.', { name: m.name, id: m.id, win: say('auto.name', 'Automations') })}\n`);
}

/** A batch is requested: --batch or a batch field in --config. @param {Record<string, string>} o */
function batchAsked(o) {
  if (o.batch !== undefined) return true;
  if (o.config === undefined) return false;
  try { const c = JSON.parse(fs.readFileSync(path.resolve(o.config), 'utf8')); return !!c && typeof c === 'object' && c.batch !== undefined; } catch { return false; } // apply will give the reason
}

/**
 * kermach auto estimate (t2140): the price of one batch from flags or by number. It writes no descriptions, does not contact the server and does not read the key.
 * The monthly limit is not needed for an estimate: the estimate itself reports whether it is set. If there is nothing to send or no price, code 1.
 * @param {string} data @param {string} proj @param {Record<string, string>} o @param {string[]} pos @param {store.Say} say
 */
function estimate(data, proj, o, pos, say) {
  if (pos.length > 1) die(`лишнее: ${pos.slice(1).join(' ')}. Справка — kermach auto --help`, 1);
  /** @type {any} */
  let base = { model: 'sonnet', pay: 'key', batch: {} };
  if (pos.length) {
    const i = itemById(data, proj, pos[0]);
    if (!i.cfg || /** @type {any} */ (i.cfg).batch === undefined) die(say('auto.cli.batch.notBatch', '{id} is not a batch: the estimate works only for the batch kind', { id: i.id }), 1);
    base = JSON.parse(JSON.stringify(i.cfg));
  } else if (!batchAsked(o)) die(say('auto.cli.batch.estHow', 'the estimate is for a batch: kermach auto estimate --batch --files "…" --text "…" or kermach auto estimate a-1234abcd'), 1);
  const cfg = apply(base, o, say);
  // A schedule is not required for an estimate: without one we validate with an arbitrary one, and the "per month" line is not shown.
  const bad = store.check(cfg.repeat === undefined ? { ...cfg, repeat: { kind: 'daily', time: '09:00' } } : cfg, say);
  if (bad) die(bad, 1);
  let e;
  try { e = batchEstimate(proj, data, cfg, say); } catch (x) { return die(x instanceof Error ? x.message : String(x), 1); }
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
      const tags = [x.project ? say('auto.cli.tpl.project', 'project only') : say('auto.cli.tpl.any', 'for a project or shared'), x.script ? say('auto.cli.tpl.script', 'script without a model') : `${x.cfg.model}, ${money(x.cfg.budget)}`];
      process.stdout.write(`${x.id}\t${x.name} (${tags.join('; ')})\n    ${x.desc}\n`);
    }
    process.stdout.write(`${say('auto.cli.tpl.how', 'Create: kermach auto new --template id [--shared] [fields]. For sites, the addresses go in --sites "https://…".')}\n`);
    return;
  }

  const shared = o.shared !== undefined;
  const proj = project();
  // A shared automation (t2107) does not need a project folder; list --shared, show and last see shared ones too.
  if (!proj && !(shared && cmd !== 'edit')) die('нет папки .kermach ни в текущей папке, ни выше — kermach auto работает в папке проекта Kermach (общая автоматизация — с флагом --shared)', 1);
  if (cmd === 'estimate') return estimate(data, proj, o, pos, say);
  if (shared && cmd === 'edit') die(say('auto.cli.commonNo', 'an agent does not change shared automations — only automations of its own project'), 1);

  if (cmd === 'list' && o.deleted !== undefined) {
    const box = store.trashList(data, shared ? '' : proj);
    if (!box.length) process.stdout.write(`${say('auto.cli.del.empty', 'the trash is empty')}\n`);
    for (const m of box) process.stdout.write(`${m.id}\t${say('auto.cli.del.until', 'kept until {date}', { date: day(m.until) })}\t${m.name}${m.by === 'agent' ? `\t${say('auto.cli.del.byAgent', 'deleted by an agent')}` : ''}\n`);
    if (box.length) process.stdout.write(`${say('auto.cli.del.howBack', 'Bring back: kermach auto restore <number> — it comes back turned off.')}\n`);
    return;
  }

  if (cmd === 'list') {
    const items = itemsOf(data, shared ? '' : proj);
    if (!items.length) process.stdout.write(shared ? `${say('auto.cli.noShared', 'there are no shared automations')}\n` : 'автоматизаций в проекте нет\n');
    for (const i of items) {
      const st = i.error ? 'ошибка' : i.agent ? (i.agent === 'new' ? 'выключена: создал агент, ждёт человека' : i.agent === 'outside' ? 'не идёт: файлы изменены мимо окна, ждёт человека' : i.agent === 'foreign' ? 'не идёт: пачка пришла с папкой проекта, ждёт человека' : 'выключена: изменил агент, ждёт человека') : i.foreign ? 'не включена на этом компьютере' : i.on ? 'включена' : 'выключена';
      const name = i.cfg && i.cfg.name ? i.cfg.name : i.raw && typeof i.raw.name === 'string' ? i.raw.name : '';
      process.stdout.write(`${i.id}\t${st}\t${repeatShort(i.cfg && i.cfg.repeat, i.cfg && i.cfg.events)}\t${name}${i.error ? `\t${i.error}` : ''}\n`);
    }
    if (!shared) { const n = itemsOf(data, '').length; if (n) process.stdout.write(`${say('auto.cli.sharedCount', 'shared automations: {n} — kermach auto list --shared', { n })}\n`); }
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
      out.push(code === 'ok' ? say('auto.cli.last.scriptOk', 'The script is allowed by a person.')
        : code === 'changed' ? say('auto.cli.last.scriptChanged', 'The script was changed after the "yes" — it will not run until a person allows it again.')
        : code === 'bad' ? say('auto.cli.last.scriptBad', 'The script was not read: {why}', { why: s ? s.error : '' })
        : say('auto.cli.last.scriptNone', 'The script is not allowed yet — it will not run until a person clicks "{view}" → "{yes}".', { view: say('auto.scriptView', 'Review and allow'), yes: say('auto.scriptYes', 'Yes, enable') }));
    }
    const last = store.runs(data, i.id, 1)[0];
    if (!last) out.push(say('auto.cli.last.none', 'There have been no runs yet.'));
    else {
      const run = store.readRun(path.join(store.runsOf(data, i.id), last.stamp));
      out.push(say('auto.cli.last.run', 'Last run {at}: {res}', { at: stampDate(last.stamp), res: resultWords(say, run.result, run.md) }));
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
      if (!x) die(say('auto.cli.tplUnknown', 'there is no template "{id}". List: kermach auto templates', { id: o.template }), 1);
      if (x.project && !where) die(say('auto.cli.tplProject', 'the template "{id}" needs a project folder: create it without --shared, from the project folder', { id: x.id }), 1);
      const one = tpl.list((k, ru) => say(k, ru), '*').find((t) => t.id === x.id);
      base = { ...base, ...JSON.parse(JSON.stringify(x.cfg)), name: one ? one.name : x.name };
      // A repeat with a start date (every N hours, once) starts from today, as the template button in the window does (app.js).
      if (base.repeat && (base.repeat.kind === 'hours' || base.repeat.kind === 'once') && !base.repeat.date) base.repeat.date = today();
      // A site watcher created by the command always has the sites key (t2107): without it the window has no "Website addresses" field (page.js, Array.isArray(c.sites)).
      if (x.id === 'sites' && !Array.isArray(base.sites)) base.sites = [];
      if (x.script) script = x.script;
      if (task === undefined) task = one ? one.task : x.task;
    }
    const cfg = apply(base, o, say);
    if (cfg.batch !== undefined) task = batchTask(cfg, say);
    if (cfg.agent === 'codex' && o.model === undefined) cfg.model = 'auto';
    if (task === undefined || !task.trim()) die('нужно задание: --task файл.md, --task - (из ввода) или --text "…"', 1);
    // First the store rules (checkBatch names the model, the keys, the source), then the price: a refusal comes before anything is written.
    if (cfg.batch !== undefined && !store.check(cfg, say)) { const why = unpriced(cfg, say); if (why) die(why, 1); }
    let id;
    try { id = store.create(data, { project: where, cfg, task, agent: true }); } catch (e) { die(e instanceof Error ? e.message : String(e), 1); }
    const item = store.find(data, id);
    // The template's script file (t2107) goes next to the description, as with the template button in the window. Only a person gives the "yes" for a script.
    if (script && item) { const sp = store.scriptPath(item, script.file); if (!fs.existsSync(sp)) fs.writeFileSync(sp, script.text); }
    process.stdout.write(`${say('auto.cli.created', 'created {id}, disabled. A person will turn it on in the "Automations" window with the "Allow and turn on" button.', { id })}\n`);
    process.stdout.write(`${summary(say, cfg, task, { project: where, agent: 'new', on: false, id, dir: item ? item.dir : '' }, data)}\n`);
    if (o.json !== undefined) process.stdout.write(`${JSON.stringify(cfg, null, 2)}\n`);
    return;
  }

  // edit
  if (pos.length !== 1) die('нужен один номер: kermach auto edit a-1234abcd [поля]', 1);
  if (o.template !== undefined) die(say('auto.cli.tplEdit', '--template is only for new: a template creates a new automation'), 1);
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
  // A Scheduler task exists only for an automation with a repeat (t1916: "by event only" has no task).
  if (res.wasOn && base.repeat) warn = await disableTask(res.id);
  process.stdout.write(`${say('auto.cli.edited', 'changed {id}, disabled. A person will see the summary and "before — after" in the "Automations" window and turn it on with the "Allow and turn on" button.', { id: res.id })}\n`);
  if (warn) process.stdout.write(`${say('auto.cli.taskWarn', 'could not disable the Task Scheduler task ({why}) — the run will still refuse until a person reviews the change', { why: warn })}\n`);
  process.stdout.write(`${summary(say, cfg, task, { project: i.project, agent: 'edit', on: false, id: res.id, dir: i.dir }, data)}\n`);
  if (o.json !== undefined) process.stdout.write(`${JSON.stringify(cfg, null, 2)}\n`);
}

module.exports = { main, HELP, GUIDE, repeatOf, summaryLines, batchEstimate, estimateLines, perMonth, BATCH_CAP };
