// @ts-check
// Roadmap (t514): the card prompt from signed parts: general rules, the passport, the work kind template, the card, fresh items, notes for the task (t834).
// Without Electron: only fs and path. It is called by main.js (the "Show prompt" button) and by the agent tab launch (t515): the text is the same.
// The finished text is stored nowhere: it is assembled at every call from the board files and templates.
// Templates (general rules and work kinds) are one for all projects; they are read at every build, an edit is seen without a restart.
//   The own copy is prompt.md in the plugin data folder (ctx.dataDir, %APPDATA%\Kermach\plugins-data\roadmap\): moving the program does not erase it.
//   With no copy, the built-in prompt.md next to this file is used. The person puts the copy there: there is no button for it (t547).
// The task "Compose a roadmap" (t519, compose) is the compose.md template, with its own copy in the same data folder; the paths of FORMAT.md and the samples are substituted as absolute.
// The task "New card" (t818, newcard) is the newcard.md template, built and read the same way.
// The task "Use an existing plan" (t1602, adopt) is the adopt.md template, with its own copy there too. Its own parts are the start, step 0, steps 4-5;
//   the shared steps ({composition:…}) the program takes from compose.md at every build, so they cannot drift from it.
// "Notes for the task" (part 5; before t1433 it was part 6, and part 5 was "Fresh" with decisions and dead ends by date), in order:
//   the agreements to the agent in full text: all active ones, without selection by files and date (t833); "for: program" items and notes are not given (t1433);
//   patterns approved by a person (t1004, patterns.served); records from their from and unapproved patterns are not given;
//   up to 6 decisions and dead ends from all active ones by the card words and files (t834, see pick()) as a list (t1324): number, type, title, files, the agent opens the text itself;
//   the cards of this phase, cards closed later (by closed; with no field, only a card created later, t537), by the same files; open "Inbox" cards by the same files.
//   A cancelled record (cancelled) and a record with an expired term (until before today) are not given.
// An own copy went stale (t1417): the program compares the copy fingerprint with the built-in one: sha256 of the text without the stamp line, the first 12 characters.
//   The person writes into the copy a "basis" stamp line holding the built-in fingerprint: which built-in text the copy was made from. If the stamp equals the fingerprint
//   of the built-in or the copy text equals the built-in, we stay silent; otherwise a warning with the line to add. The file time is not compared:
//   git clone and moving the program change the file time, not the text. The program itself does not write into the copy: the person puts and edits it (t547).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const board = require('./board');
const own = require('./own-files');
const size = require('./size');
const { likeTask } = require('./find');

/** Built-in templates: the fallback text when there is no own copy. */
const TEMPLATES = path.join(__dirname, 'prompt.md');
const OWN = 'prompt.md';
/** The "Compose a roadmap" task template (t519): the own copy is compose.md in ctx.dataDir, like prompt.md. */
const COMPOSE = 'compose.md';
/** The "New card" task template (t818): the own copy is newcard.md in ctx.dataDir. */
const NEWCARD = 'newcard.md';
/** The "Use an existing plan" task template (t1602): the own copy is adopt.md in ctx.dataDir. */
const ADOPT = 'adopt.md';
/** Sections of adopt.md that step 0 is taken from: the headings are the same Russian ones in all translations (like prompt.md). */
const ADOPT_FILE = 'Файл выбран';
const ADOPT_SEARCH = 'Файла нет';
/** Templates with an own copy in dataDir that are compared with the built-in one (t1417); the language is in the name, prompt.uk.md (t1428). */
const OWN_RE = /^(prompt|compose|newcard|adopt|grader|orchestrator)(\.[a-z]{2})?\.md$/;
/** The basis stamp line in an own copy (t1417). */
const BASE_RE = /^[ \t]*<!--[ \t]*основа:[ \t]*([0-9a-f]{12})[ \t]*-->[ \t]*$/im;
const SAMPLES = 'samples';
const MAX_TEMPLATES = 64 * 1024;
/**
 * The prompt language (t1428): the board language (the passport lang:, set by "Compose a roadmap" from the window language) or opts.lang. ru, empty and unknown mean '' (Russian).
 * The Russian file is the source, the translation is next to it: prompt.uk.md, FORMAT.en.md, samples.de\. No translation means the Russian file.
 * @param {unknown} v
 */
const langOf = (v) => { const s = String(v || '').trim().toLowerCase(); return board.LANGS.includes(s) && s !== 'ru' ? s : ''; };
/** The translation name: prompt.md → prompt.uk.md, samples → samples.uk; Russian is the name itself. @param {string} name @param {string} [lang] */
const nameIn = (name, lang) => { const l = langOf(lang); return !l ? name : /\.md$/i.test(name) ? name.replace(/\.md$/i, `.${l}.md`) : `${name}.${l}`; };
/** A built-in file or folder next to the code in language lang; no translation means Russian. @param {string} name @param {string} [lang] */
const builtinIn = (name, lang) => { const f = path.join(__dirname, nameIn(name, lang)); return langOf(lang) && fs.existsSync(f) ? f : path.join(__dirname, name); };
/** The language-name placeholder (t1428): the language the agent writes text for the person in: the language name in itself. */
const LANG_NAMES = { '': 'русский', uk: 'українська', en: 'English', de: 'Deutsch' };
/** @param {string} [lang] */
const langName = (lang) => LANG_NAMES[/** @type {keyof typeof LANG_NAMES} */ (langOf(lang))];
/**
 * Prompt lines written by code (t1428): the key is the Russian text with {n} substitutions, the value is uk, en, de.
 * A Russian board uses the key as is: the old prompt text does not change. The part label window translates itself (roadmap.pnote.*), the journal (warnings, skipped) stays Russian.
 * @type {Record<string, [string, string, string]>}
 */
const SAY = {
  'Общие правила': ['Загальні правила', 'General rules', 'Allgemeine Regeln'],
  'Паспорт проекта': ['Паспорт проєкту', 'Project passport', 'Projektpass'],
  'Шаблон вида работы': ['Шаблон виду роботи', 'Work type template', 'Vorlage der Arbeitsart'],
  'Карта': ['Картка', 'Card', 'Karte'],
  'Заметки к задаче': ['Нотатки до задачі', 'Notes for the task', 'Notizen zur Aufgabe'],
  '(общих правил нет)': ['(загальних правил немає)', '(no general rules)', '(keine allgemeinen Regeln)'],
  '(шаблона нет)': ['(шаблону немає)', '(no template)', '(keine Vorlage)'],
  'Паспорта нет: файл passport.md в папке доски не заведён.': ['Паспорта немає: файл passport.md у папці дошки не створено.', 'No passport: passport.md is missing in the board folder.', 'Kein Projektpass: passport.md fehlt im Board-Ordner.'],
  '(не заполнено)': ['(не заповнено)', '(empty)', '(leer)'],
  '(без заголовка)': ['(без заголовка)', '(no title)', '(ohne Titel)'],
  'Зависит от: {v}': ['Залежить від: {v}', 'Depends on: {v}', 'Hängt ab von: {v}'],
  'карты нет': ['картки немає', 'no such card', 'keine solche Karte'],
  'Человек: {v}': ['Людина: {v}', 'Human: {v}', 'Mensch: {v}'],
  'Кто решает, что работа верна (check_by): {v}': ['Хто вирішує, що роботу зроблено правильно (check_by): {v}', 'Who decides that the work is right (check_by): {v}', 'Wer entscheidet, dass die Arbeit stimmt (check_by): {v}'],
  'Знак ＠ в этой команде стоит вместо обычного знака «собака» (U+0040): при запуске набирай обычный.': [
    'Знак ＠ у цій команді стоїть замість звичайного знака «равлик» (U+0040): під час запуску набирай звичайний.',
    'The sign ＠ in this command stands for the ordinary at sign (U+0040): type the ordinary one when you run it.',
    'Das Zeichen ＠ in diesem Befehl steht für das gewöhnliche At-Zeichen (U+0040): beim Start das gewöhnliche tippen.',
  ],
  'агент не указан': ['агента не вказано', 'agent not set', 'Agent nicht angegeben'],
  'Закрыта {id} ({who}): {title}': ['Закрита {id} ({who}): {title}', 'Closed {id} ({who}): {title}', 'Geschlossen {id} ({who}): {title}'],
  '; файлы: {v}': ['; файли: {v}', '; files: {v}', '; Dateien: {v}'],
  'догадка, не проверено': ['здогадка, не перевірено', 'guess, not verified', 'Vermutung, nicht geprüft'],
  'повторы: {v}': ['повтори: {v}', 'repeats: {v}', 'Wiederholungen: {v}'],
  'Договорённость': ['Домовленість', 'Agreement', 'Vereinbarung'],
  'Решение': ['Рішення', 'Decision', 'Entscheidung'],
  'Тупик': ['Глухий кут', 'Dead end', 'Sackgasse'],
  'Заметка': ['Нотатка', 'Note', 'Notiz'],
  'Входящие {id} ({v}): {title}': ['Вхідні {id} ({v}): {title}', 'Inbox {id} ({v}): {title}', 'Eingang {id} ({v}): {title}'],
  'Ещё {n} закрытых карт: не показаны, искать в папке доски {v}.': ['Ще {n} закритих карток: не показано, шукати в папці дошки {v}.', '{n} more closed cards: not shown, look in the board folder {v}.', 'Noch {n} geschlossene Karten: nicht gezeigt, im Board-Ordner {v} suchen.'],
  ' (целиком — {v})': [' (повністю — {v})', ' (full text — {v})', ' (vollständig — {v})'],
  'Показано {n} записей из {m}: остальные по словам карты подходят меньше. Нужны другие — ищи по папке доски.': ['Показано {n} записів із {m}: решта за словами картки підходить менше. Потрібні інші — шукай у папці дошки.', 'Shown {n} entries of {m}: the rest match the card words less. Need others — search the board folder.', 'Gezeigt {n} von {m} Einträgen: die übrigen passen weniger zu den Wörtern der Karte. Andere nötig — im Board-Ordner suchen.'],
  'Подходящих по словам карты нет (действующих записей {m}).': ['За словами картки підхожих немає (чинних записів {m}).', 'Nothing matches the card words ({m} entries in force).', 'Nichts passt zu den Wörtern der Karte (gültige Einträge: {m}).'],
  'Записей нет.': ['Записів немає.', 'No entries.', 'Keine Einträge.'],
  'Паттерн {id} (утвердил человек {v}): {title}': ['Патерн {id} (затвердила людина {v}): {title}', 'Pattern {id} (approved by a human {v}): {title}', 'Muster {id} (vom Menschen bestätigt {v}): {title}'],
  'Ещё {n} паттернов: grep "type: паттерн" по {v}': ['Ще {n} патернів: grep "type: {w}" по {v}', '{n} more patterns: grep "type: {w}" in {v}', 'Noch {n} Muster: grep "type: {w}" in {v}'],
  'Ориентир в коде: проект большой ({n} файлов в карте кода) — места не подбирал. Ищи сам: kermach code words "слова".': ['Орієнтир у коді: проєкт великий ({n} файлів у карті коду) — місць не підбирав. Шукай сам: kermach code words "слова".', 'Code pointers: the project is large ({n} files in the code map) — no places picked. Search yourself: kermach code words "words".', 'Wegweiser im Code: das Projekt ist groß ({n} Dateien in der Code-Karte) — keine Stellen ausgewählt. Selbst suchen: kermach code words "Wörter".'],
  'Ориентир в коде: проект большой ({n} файлов в карте кода) — места по словам не подбирал; лучшие места в файлах из поля «Файлы», проверь сам, это подсказка:': ['Орієнтир у коді: проєкт великий ({n} файлів у карті коду) — місць за словами не підбирав; найкращі місця у файлах з поля «{f}», перевір сам, це підказка:', 'Code pointers: the project is large ({n} files in the code map) — no places picked by words; best places in the files from the «{f}» field, check yourself, this is a hint:', 'Wegweiser im Code: das Projekt ist groß ({n} Dateien in der Code-Karte) — keine Stellen nach Wörtern ausgewählt; beste Stellen in den Dateien aus dem Feld «{f}», selbst prüfen, das ist ein Hinweis:'],
  'Ориентир в коде: карта кода обновляется — места не подбирал. Ищи сам: kermach code words "слова".': ['Орієнтир у коді: карта коду оновлюється — місць не підбирав. Шукай сам: kermach code words "слова".', 'Code pointers: the code map is being updated — no places picked. Search yourself: kermach code words "words".', 'Wegweiser im Code: die Code-Karte wird aktualisiert — keine Stellen ausgewählt. Selbst suchen: kermach code words "Wörter".'],
  'Ориентир в коде: по словам заголовка карты надёжных мест нет{v} — ищи сам: kermach code words "слова".': ['Орієнтир у коді: за словами заголовка картки надійних місць немає{v} — шукай сам: kermach code words "слова".', 'Code pointers: no reliable places for the card title words{v} — search yourself: kermach code words "words".', 'Wegweiser im Code: keine verlässlichen Stellen für die Wörter des Kartentitels{v} — selbst suchen: kermach code words "Wörter".'],
  ' (в коде нет «{v}»)': [' (у коді немає «{v}»)', ' (not in the code: «{v}»)', ' (nicht im Code: «{v}»)'],
  'Ориентир в коде — сначала файлы из поля «Файлы», потом места по словам заголовка карты (kermach code words){v}, проверь сам, это подсказка:': ['Орієнтир у коді — спершу файли з поля «{f}», потім місця за словами заголовка картки (kermach code words){v}, перевір сам, це підказка:', 'Code pointers — first the files from the «{f}» field, then places by the card title words (kermach code words){v}, check yourself, this is a hint:', 'Wegweiser im Code — zuerst die Dateien aus dem Feld «{f}», dann Stellen nach den Wörtern des Kartentitels (kermach code words){v}, selbst prüfen, das ist ein Hinweis:'],
  'не посчитаны — доска не прочитана.': ['не пораховано — дошку не прочитано.', 'not counted — the board was not read.', 'nicht gezählt — das Board wurde nicht gelesen.'],
  'кандидатов нет — доски ещё нет.': ['кандидатів немає — дошки ще немає.', 'no candidates — there is no board yet.', 'keine Kandidaten — noch kein Board.'],
  'кандидатов нет.': ['кандидатів немає.', 'no candidates.', 'keine Kandidaten.'],
  'похожи': ['схожі', 'similar', 'ähnlich'],
  'один «Текст ошибки:»': ['один «Текст помилки:»', 'one «Error text:»', 'ein «Fehlertext:»'],
  '{x} входит и в кандидата {y}': ['{x} входить і до кандидата {y}', '{x} is also in candidate {y}', '{x} gehört auch zum Kandidaten {y}'],
  '{y} — центр своего кандидата': ['{y} — центр свого кандидата', '{y} is the center of its own candidate', '{y} ist das Zentrum eines eigenen Kandidaten'],
  '{v} — и в кандидате {y}': ['{v} — і в кандидаті {y}', '{v} — also in candidate {y}', '{v} — auch im Kandidaten {y}'],
  '{id} — находок одной причины {n}: {v}': ['{id} — знахідок однієї причини {n}: {v}', '{id} — findings with one cause: {n}: {v}', '{id} — Funde mit einer Ursache: {n}: {v}'],
  '; повторы в картах {v}': ['; повтори в картках {v}', '; repeats in cards {v}', '; Wiederholungen in Karten {v}'],
  '; пересекается: {v} — один паттерн или два, решает человек': ['; перетинається: {v} — один патерн чи два, вирішує людина', '; overlaps: {v} — one pattern or two, a human decides', '; überschneidet sich: {v} — ein Muster oder zwei, entscheidet der Mensch'],
  'ещё кандидатов: {n} — программа покажет их, когда эти соберут в паттерны.': ['ще кандидатів: {n} — програма покаже їх, коли ці зберуть у патерни.', '{n} more candidates — the program will show them once these are made into patterns.', 'weitere Kandidaten: {n} — das Programm zeigt sie, sobald diese zu Mustern zusammengefasst sind.'],
  ' — их нет, слова заголовка в коде почти не встречаются': [' — їх немає, слова заголовка в коді майже не трапляються', ' — there are none, the title words hardly occur in the code', ' — es gibt keine, die Titelwörter kommen im Code kaum vor'],
  'Ориентир в коде — места по словам заголовка карты (kermach code words), проверь сам, это подсказка:': ['Орієнтир у коді — місця за словами заголовка картки (kermach code words), перевір сам, це підказка:', 'Code pointers — places by the card title words (kermach code words), check yourself, this is a hint:', 'Wegweiser im Code — Stellen nach den Wörtern des Kartentitels (kermach code words), selbst prüfen, das ist ein Hinweis:'],
};
/**
 * A code line in language lang (t1428): the translation from SAY, otherwise the Russian key; {name} comes from vars. An unknown substitution stays as it is.
 * @param {string} lang @param {string} ru @param {Record<string, string | number>} [vars]
 */
const tr = (lang, ru, vars = {}) => {
  const i = board.LANGS.indexOf(langOf(lang));
  const s = (i > 0 && SAY[ru] && SAY[ru][i - 1]) || ru;
  return s.replace(/\{([a-z]+)\}/g, (all, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : all));
};
/** The record type as a part 5 line in language lang. @param {string} type @param {string} [lang] */
const typeWord = (type, lang = '') => tr(lang, type === 'тупик' ? 'Тупик' : type === 'заметка' ? 'Заметка' : 'Решение');
const RULES = 'Общие правила';
/** Closed phase cards in the records part (t1105): up to this many, new first; the rest is a line "M more". */
const FRESH_CARDS = 8;
const KIND_RE = /^шаблон:\s*(.+)$/i;
/**
 * Lines for the agent outside the prompt parts (t1425, V5): sections of prompt.md, edited through the own copy, like the rules:
 * batch is the start of a batch prompt (t703); advisor is the line of a card with advisor: yes (t830), when there is no tool the agent says so instead of staying silent;
 * advisorOnce is the sonnet tier (t1046): the advisor once, before delivery. The t1042 measure: without the advisor Sonnet handed in the hidden error t802 in 4 runs of 4,
 * with the advisor before delivery 0 of 4; a call "before the first edit" caught no errors and cost 20% of the steps;
 * answer, answerSession are the answer to a question into an agent tab; remarks are the checker remarks (t1330).
 */
const LINES = { batch: 'Пачка', advisor: 'Советник: два раза', advisorOnce: 'Советник: перед сдачей', answer: 'Ответ человека', answerSession: 'Ответ главной сессии', remarks: 'Замечания проверяющего', checkRun: 'Команда проверки' };

/**
 * @typedef {{ n: number, key: string, title: string, note: string, v: Record<string, string>, text: string }} Part
 * v are values from the label note: the window translates the label by the key roadmap.pnote.<key> and substitutes them.
 * @typedef {{ id: string, why: string }} Skip
 */

/** Label comparison: case-insensitive, the Russian yo as ye. @param {string} s */
const norm = (s) => s.trim().toLowerCase().replace(/ё/g, 'е');
/** A template section name: a colon at the end (`## General rules:`) is the same section, as in the passport (t599, t603). @param {string} s */
const headName = (s) => s.trim().replace(/\s*:$/, '');

/**
 * The "## …" sections of a template: the name and the lines up to the next heading. A "## " inside a ``` code block is section text (t612),
 * the block rule is the same as for the board (board.codeMask). @param {string} text @returns {{ head: string, at: number, lines: string[] }[]}
 */
function heads(text) {
  const lines = text.split('\n');
  const code = board.codeMask(lines);
  /** @type {{ head: string, at: number, lines: string[] }[]} */
  const out = [];
  lines.forEach((l, i) => {
    const m = code[i] ? null : /^## +(.*)$/.exec(l);
    if (m) out.push({ head: m[1], at: i, lines: [] });
    else if (out.length) out[out.length - 1].lines.push(l);
  });
  return out;
}

/** The file is not larger than the limit and not a link. @param {string} file @param {number} max */
function readSmall(file, max) {
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink() || !st.isFile()) throw new Error(`${path.basename(file)} — не обычный файл`);
  if (st.size > max) throw new Error(`${path.basename(file)} слишком большой: ${st.size} байт, предел ${max}`);
  // A lone \r is a line break, as in an editor: otherwise `## Template: do\r…` is not recognized, since "." in the parse does not take it (t641).
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/**
 * General rules and work kind templates from prompt.md: the sections "## General rules" and "## Template: <kind>", with or without a colon at the end.
 * The text before the first "## " is an explanation for a person and does not go into the prompt. @param {string} [file]
 */
function templates(file = TEMPLATES) {
  /** @type {{ rules: string, kinds: Record<string, string>, lines: Record<string, string>, error: string }} */
  const out = { rules: '', kinds: {}, lines: {}, error: '' };
  let text;
  try { text = unstamp(readSmall(file, MAX_TEMPLATES)); } catch (e) { out.error = `шаблоны не прочитаны: ${e instanceof Error ? e.message : e}`; return out; }
  for (const p of heads(text)) {
    const head = headName(p.head);
    const body = p.lines.join('\n').trim();
    if (norm(head) === norm(RULES)) out.rules = body;
    const m = KIND_RE.exec(head);
    if (m) { const k = board.KINDS.find((x) => norm(x) === norm(m[1])); if (k) out.kinds[k] = body; }
    // t1425: the lines for the agent (LINES) by key.
    const l = Object.entries(LINES).find(([, v]) => norm(v) === norm(head));
    if (l) out.lines[l[0]] = body;
  }
  return out;
}

/**
 * A line for the agent from section LINES[key] (t1425): from templates t; if the section is missing there (an own copy older than t1425), from the built-in prompt.md.
 * one means one line: it is typed into a tab, and a line break would send it too early. If the section is missing in the built-in too, ''.
 * lang (t1428) is the language of the line: the fallback text comes from the built-in translation, the language-name placeholder is its name.
 * @param {keyof typeof LINES} key @param {Record<string, string>} vars @param {{ lines: Record<string, string> } | null} [t] @param {boolean} [one] @param {string} [lang]
 */
function lineOf(key, vars, t, one, lang = '') {
  // t1428: the fallback is the built-in translation of language lang; if it has no section, the built-in Russian.
  let s = (t && t.lines[key]) || (langOf(lang) ? templates(builtinIn(OWN, lang)).lines[key] : '') || templates(TEMPLATES).lines[key] || '';
  if (!Object.hasOwn(vars, 'язык')) vars = { ...vars, 'язык': langName(lang) };
  s = subst(s, vars);
  return one ? s.replace(/\s*\n\s*/g, ' ') : s;
}

/**
 * A line for the agent by the templates the build takes: an own copy in dataDir or the built-in prompt.md (main.js: a batch, an answer, checker remarks).
 * lang (t1428) is the board language: the templates of that language. Without it, Russian ones, as before t1428.
 * @param {keyof typeof LINES} key @param {Record<string, string>} vars @param {string} [dataDir] @param {boolean} [one] @param {string} [lang]
 */
function line(key, vars, dataDir, one, lang = '') {
  const t = templates(templateFile(dataDir, OWN, lang).file);
  return lineOf(key, vars, t.error ? null : t, one, lang);
}

/** Does a file or link exist at the path? @param {string} f */
const has = (f) => { try { fs.lstatSync(f); return true; } catch { return false; } };
/**
 * Which templates the build takes: an own copy in dataDir if there is one, otherwise the built-in ones. name is the template file name (compose.md is the task t519).
 * lang (t1428) is the board language. Order: an own translation copy (prompt.uk.md), an own Russian copy, a built-in translation, a built-in Russian one.
 * An own copy is a person edit (t547), it outranks the built-in translation: a Russian copy on a uk board is taken, and the build warns: ownRu, the translation path.
 * @param {string} [dataDir] @param {string} [name] @param {string} [lang]
 * @returns {{ file: string, own: boolean, lang: string, ownRu?: string }}
 */
function templateFile(dataDir, name = OWN, lang = '') {
  const l = langOf(lang);
  const own = (/** @type {string} */ n) => (dataDir ? path.join(dataDir, n) : '');
  const tr8 = l ? path.join(__dirname, nameIn(name, l)) : '';
  if (l) {
    const o = own(nameIn(name, l));
    if (o && has(o)) return { file: o, own: true, lang: l };
  }
  const o = own(name);
  if (o && has(o)) return { file: o, own: true, lang: '', ...(tr8 && has(tr8) ? { ownRu: tr8 } : {}) };
  if (tr8 && has(tr8)) return { file: tr8, own: false, lang: l };
  return { file: path.join(__dirname, name), own: false, lang: '' };
}
/** A warning about an own Russian copy on a board of another language (t1428). @param {{ file: string, ownRu?: string }} tf */
const skippedOwn = (tf) => (tf.ownRu ? `своя копия ${tf.file} — русская, а доска на другом языке: взята она, агент получит русский текст. Нужен перевод — положите рядом копию ${path.basename(tf.ownRu)} (образец — ${tf.ownRu})` : '');

/** The text without basis stamp lines (t1417): the stamp does not go to the agent and is not in the fingerprint. @param {string} text */
const unstamp = (text) => text.replace(new RegExp(`${BASE_RE.source}\\n?`, 'gim'), '');
/** A template fingerprint: sha256 of the text without the stamp and without an empty tail, 12 characters. @param {string} text */
const printOf = (text) => crypto.createHash('sha256').update(unstamp(text).replace(/\s+$/, '')).digest('hex').slice(0, 12);
/** A cache of fingerprints by file: the board snapshot calls the comparison on every sync step, so the file is read only when the time or size changed. */
/** @type {Map<string, { sig: string, print: string, stamp: string }>} */
const printCache = new Map();
/** A template file fingerprint and stamp; no file, not a regular file or unreadable means null. @param {string} file */
function printed(file) {
  let st;
  try { st = fs.lstatSync(file); } catch { return null; }
  if (st.isSymbolicLink() || !st.isFile()) return null;
  const sig = `${st.mtimeMs}:${st.size}`;
  const was = printCache.get(file);
  if (was && was.sig === sig) return was;
  let text;
  try { text = readSmall(file, MAX_TEMPLATES); } catch { printCache.delete(file); return null; }
  const m = BASE_RE.exec(text);
  const out = { sig, print: printOf(text), stamp: m ? m[1].toLowerCase() : '' };
  printCache.set(file, out);
  return out;
}

/**
 * Is an own copy of name in dataDir behind the built-in one (t1417)? No copy, the text equals the built-in, or the stamp equals its fingerprint means null.
 * Otherwise reason is a line for a person: what is wrong, the built-in file path and the stamp line to add after comparing.
 * @param {string} [dataDir] @param {string} [name] @returns {{ file: string, builtin: string, print: string, stamp: string, reason: string } | null}
 */
function stale(dataDir, name = OWN) {
  if (!dataDir) return null;
  const file = path.join(dataDir, name);
  const builtin = path.join(__dirname, name);
  const o = printed(file);
  const b = o && printed(builtin);
  if (!o || !b || o.print === b.print || o.stamp === b.print) return null;
  const line = `<!-- основа: ${b.print} -->`;
  const reason = o.stamp
    ? `встроенный ${name} обновился после вашей копии (отметка основы ${o.stamp}, встроенный сейчас ${b.print}): новые правки встроенного агентам не доходят. Сверьте копию со встроенным ${builtin}, перенесите нужное и замените строку отметки на «${line}»`
    : `в своей копии нет отметки основы, а текст расходится со встроенным ${builtin}: правки встроенного после вашей копии агентам не доходят. Сверьте копию со встроенным, перенесите нужное и первой строкой копии допишите «${line}»`;
  return { file, builtin, print: b.print, stamp: o.stamp, reason };
}

/** All own template copies in dataDir that are behind the built-in ones (t1417): prompt, compose, newcard, grader and their translations. @param {string} [dataDir] */
function staleAll(dataDir) {
  if (!dataDir) return [];
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dataDir).filter((n) => OWN_RE.test(n)).sort(); } catch { return []; }
  return names.map((n) => stale(dataDir, n)).filter((x) => x !== null);
}

/** Substitutions by the keys of vars: folder, sample, card placeholders are the card prompt; project, format, samples placeholders are the task t519. Foreign braces stay as they are. @param {string} text @param {Record<string, string>} vars */
/**
 * "@" at the start of a word → fullwidth "@" (U+FF20), t1128: Claude Code in the first message and in a typed line expands "@path" into a file attachment:
 * an example in a card attached a private key to the agent. Checked with real claude 2.1.304: with the fullwidth one the file is not read (spikes/t1128-at).
 * "@" inside a word (e-mail, user@host) is not touched by Claude Code, and we do not touch it either. @param {string} s
 */
const defuseAt = (s) => String(s).replace(/(^|[\s"'`([{<«„])@(?=[^\s@])/gm, '$1＠');
/**
 * A refusal with a reason for the window (t1610): error is in Russian, as before (journal, cli.js); why is a key and values, the window translates the reason into its language.
 * The key is from the WHY dictionary in window.js; ru is a Russian sample with {name}, values are substituted.
 * @param {string} k @param {string} ru @param {Record<string, string>} [v] @returns {{ error: string, why: { k: string, v: Record<string, string> } }}
 */
const fail = (k, ru, v = {}) => ({ error: ru.replace(/\{(\w+)\}/g, (all, n) => (Object.hasOwn(v, n) ? String(v[n]) : all)), why: { k, v } });
const subst = (text, vars) => text.replace(/\{([^{}\n]{1,60})\}/g, (all, k) => (Object.hasOwn(vars, k) ? vars[k] : all));
/**
 * Board format words for templates (t1429): the status and field label placeholders turn into the word in the board language (Russian "done", English "done"…). A Russian board gives a Russian word.
 * So a template names for the agent a status or a field label with the word the program itself writes into the files of this board. @param {string} lang
 */
const boardWords = (lang) => Object.fromEntries(Object.keys(board.WORDS).map((w) => [`доска:${w}`, board.say(w, lang)]));

/**
 * Paths from the card "Files" field or a decision files list: in backticks if there are any, otherwise comma-separated.
 * With backticks, words that look like a path are taken outside them too (t982): "a.js, `b\c.js`" gives both; prose ("see", "(main)", "1.2") does not.
 * For comparison: / instead of \, no ./ at the start, case-insensitive. @param {string | string[]} v
 */
/** Words of the "Files" field that mean "no files" (t1887): the Russian, Ukrainian and English board. */
const NO_FILES = /^(нет|немає|нема|none|no|n\/a)(\s+(файлов|файлів|files))?$/;
function paths(v) {
  const s = Array.isArray(v) ? v.join(',') : String(v || '');
  const ticks = [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const loose = ticks.length ? s.replace(/`[^`]+`/g, ' ').split(/[\s,;]+/).map((w) => w.replace(/[.;,:]+$/, ''))
    .filter((w) => /^[\p{L}\p{N}_.\-/\\]+$/u.test(w) && (/[/\\]/.test(w) || /\.[A-Za-z][A-Za-z0-9]{0,7}$/.test(w))) : [];
  const raw = ticks.length ? [...ticks, ...loose] : s.split(/[,;\n]/);
  // t1887 (d693): the Russian "no", "none" and "—" mean no files, not a path: otherwise a wave sees a shared file named "no" and lets such cards go one at a time.
  const out = raw.map((p) => p.trim().replace(/[.;,]+$/, '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()).filter((p) => p && !/^[—–-]$/.test(p) && !NO_FILES.test(p));
  return [...new Set(out)];
}

/** Shared files of two lists: the whole path; a name without a folder matches the last part of a path. @param {string[]} a @param {string[]} b */
function shared(a, b) {
  const base = (/** @type {string} */ p) => p.slice(p.lastIndexOf('/') + 1);
  return a.filter((x) => b.some((y) => x === y || ((!x.includes('/') || !y.includes('/')) && base(x) === base(y))));
}

/** "YYYY-MM-DD[ HH:MM]" → ms by local time; not a time means NaN. @param {string} s */
function when(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || '').trim());
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)).getTime() : NaN;
}
/** The start of a day. @param {number} t */
const dayOf = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
/** A multi-line value into one line. @param {string} s */
const flat = (s) => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
/** The text of a record in one line; an unfilled "Error text: —" from the board.create template (t867) is not given to the agent. @param {string} s */
const decText = (s) => flat(String(s || '').replace(/^Текст ошибки:\s*—\s*$/gm, ''));

/**
 * The card surroundings in the records part (before t1433 a separate part 5 "Fresh"): agreements to the agent, closed phase cards and "Inbox" by the same files.
 * Decisions and dead ends are not given here (t1433, the roadmap remarks document, Z4): selection by date gave fresh records about another part of the program; only pick selects them.
 * When a card was closed is known only by closed in its file (t537): the file edit time after git clone or a board copy is the same for all cards, the copy time.
 * With no closed, a card is fresh only if it was created later (created): it cannot have been closed earlier.
 * An agreement (t833) has no selection by files and date: it acts until cancelled; cancelled, expired and "for: program" (t1433) ones go to skipped.
 * pacts are the agreement lines (first in the part), lines are closed cards and "Inbox".
 * @param {import('./board').Board} b @param {import('./board').Card} card @param {number} [now] "today" for the until term (a probe)
 */
function fresh(b, card, now = Date.now()) {
  const since = when(card.created);
  const today = dayOf(now);
  const own = paths(card.fields.files);
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const pacts = [];
  /** @type {Skip[]} */
  const skipped = [];
  /** @type {string[]} agreements given to the agent: the t834 selection does not repeat them */
  const shown = [];
  /** @type {{ id: string, t: number, line: string }[]} */
  const closedLines = [];
  for (const c of b.cards) {
    if (c.id === card.id || c.status !== 'готово') continue;
    if (!card.phase || c.phase !== card.phase) { if (c.phase) skipped.push({ id: c.id, why: `закрыта в другой фазе ${c.phase}` }); continue; }
    const t = when(c.closed);
    if (!isNaN(since) && !isNaN(t) && t <= since) { skipped.push({ id: c.id, why: 'закрыта до карты (closed)' }); continue; }
    if (!isNaN(since) && isNaN(t) && !(when(c.created) > since)) { skipped.push({ id: c.id, why: 'нет closed, заведена не позже карты — когда закрыта, неизвестно' }); continue; }
    // t1105: a big phase has hundreds of closed cards: a card without shared files is not given (a card without files goes by phase, as before).
    if (own.length && !shared(paths(c.fields.files), own).length) { skipped.push({ id: c.id, why: 'закрыта в этой фазе, но по другим файлам' }); continue; }
    // t1324: as a list line: the agent reads "What was done" and "Proof" in the card file when needed.
    const cf = paths(c.fields.files);
    closedLines.push({ id: c.id, t: isNaN(t) ? 0 : t, line: `${tr(b.lang, 'Закрыта {id} ({who}): {title}', { id: c.id, who: c.agent || tr(b.lang, 'агент не указан'), title: c.title })}${cf.length ? tr(b.lang, '; файлы: {v}', { v: cf.join(', ') }) : ''}` });
  }
  // New first; beyond FRESH_CARDS they go to skipped and a line "M more" at the end of the part.
  closedLines.sort((x, y) => y.t - x.t);
  for (const x of closedLines.slice(FRESH_CARDS)) skipped.push({ id: x.id, why: `сверх ${FRESH_CARDS} новых закрытых` });
  lines.push(...closedLines.slice(0, FRESH_CARDS).map((x) => x.line));
  const more = Math.max(0, closedLines.length - FRESH_CARDS);
  for (const d of b.decisions) {
    if (d.type === 'заметка') { skipped.push({ id: d.id, why: 'заметка: агенту не подаётся, она во «Входящих» человека' }); continue; }
    if (d.cancelled) { skipped.push({ id: d.id, why: `отменена ${d.cancelled}` }); continue; }
    if (d.wrong?.length) { skipped.push({ id: d.id, why: `агент ${d.wrong.join(', ')} отметил «неверна», ждёт человека` }); continue; }
    if (d.until && when(d.until) < today) { skipped.push({ id: d.id, why: `срок до ${d.until} прошёл` }); continue; }
    if (d.type !== 'договорённость') continue;
    if (d.for === 'программа') { skipped.push({ id: d.id, why: 'договорённость программы и оркестратора (for: программа): агенту карты не нужна' }); continue; }
    const who = [d.card, d.agent, d.how === 'догадка' ? tr(b.lang, 'догадка, не проверено') : ''].filter(Boolean).join(', ');
    const text = decText(d.text);
    pacts.push(`${tr(b.lang, 'Договорённость')} ${d.id}${who ? ` (${who})` : ''}: ${d.title}${text ? ` — ${text}` : ''}`);
    shown.push(d.id);
  }
  for (const id of b.inbox) {
    const c = b.cards.find((x) => x.id === id);
    if (!c || c.id === card.id || c.status === 'готово') continue;
    const common = shared(own, paths(c.fields.files));
    if (!common.length) { skipped.push({ id: c.id, why: 'во «Входящих», но по другим файлам' }); continue; }
    lines.push(tr(b.lang, 'Входящие {id} ({v}): {title}', { id: c.id, v: common.join(', '), title: c.title }));
  }
  if (more) lines.push(tr(b.lang, 'Ещё {n} закрытых карт: не показаны, искать в папке доски {v}.', { n: more, v: b.root }));
  return { lines, pacts, skipped, shown };
}

// Part 5 "Notes for the task" (t834, I3; before t1433 part 6): up to 6 decisions and dead ends from all active ones; agreements are given by fresh,
// notes are not given. Only words and fields, no search by meaning. The order is by tiers, not by a sum of weights:
// error text pieces → rare title words → rare text words (theme) → shared files; on a tie a checked one is above a guess,
// more repeats are higher, newer is higher. A sample on our 8 repeats is spikes\t834-pick5\ (4 of 8; today's selection gives 0 of 8).
// The same order (rank) is used by kermach roadmap notes "error text" (t863): the query is an error from work, not a card; 3 of 4 more misses, spikes\t863-notes\.
// t1433: 6, not 5: without "Fresh" the fresh records compete in the selection; 6 gives the t920 measure back 6 hits of 18 (with 5 it was 5).
const PICK_LIMIT = 6;
/** kermach roadmap notes still gives up to 5 records (the command help, t863). */
const SEARCH_LIMIT = 5;
/** A word present in more than this share of records is common for the board (words like "window", "project") and does not go into tiers. On the sample this count beats a rarity weight. */
const PICK_COMMON = 0.08;
/** Cut common words only when there are at least this many records. */
const PICK_MIN_COMMON = 25;
/** A record text in part 5 is up to this many characters, beyond that the agent opens the file. */
const PICK_TEXT = 400;
/** t959: the "Cause:" lines and the first "Error text:" in a cut text are always kept, each up to this many characters. */
const PICK_LINE = 200;
const ENDINGS = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|ией|ов|ев|ей|ой|ий|ый|ая|яя|ое|ее|ые|ие|ом|ем|ах|ях|ам|ям|ую|юю|ы|и|а|я|о|е|у|ю|ь|й)$/;
/** A word stem: case-insensitive, yo → ye, without an ending, with a fleeting vowel dropped (snapshot → snapsh), the first 6 letters; Latin as is. @param {string} w */
function stem(w) {
  const s = w.toLowerCase().replace(/ё/g, 'е');
  if (/^[a-z0-9_]+$/.test(s)) return s;
  const t = s.replace(ENDINGS, '');
  return (t.length >= 4 ? t : s).replace(/([^аеиоуыэюя])[ое]к$/, '$1к').slice(0, 6);
}
/** Common error names (t869): present in any JS error, they distinguish neither a record nor a query, neither as an error piece nor as a word. @param {string} s */
const generic = (s) => /^(uncaught\s+)?((type|reference|syntax|range|eval|uri|aggregate|internal)?error|exception|uncaught|errors|warning|failed|fail)[:.]?$/i.test(s.trim());
/** Word stems of a text from 4 letters, without common error names. @param {string} text */
const stems = (text) => new Set((String(text || '').match(/[A-Za-zА-Яа-яЁё0-9_]{4,}/g) || []).filter((w) => !generic(w)).map(stem));
/** A path or file name belongs to the "files" tier, not to "error". @param {string} s */
const isPath = (s) => /[\\/]|\.(js|md|json|ps1|py|cmd|exe|txt|log|css|html|php|tsv|vbs)$/i.test(s);
/** Looks like an error text, not a button label: an error word, a code, a constant name. @param {string} s */
const errorLike = (s) => /ошибк|не удалось|не найден|нет доступа|отказ|упал|завис|error|fail|cannot|denied|not found|exception|timeout|\b0x[0-9a-f]{4,}|\bE[A-Z]{3,}\b|\b[A-Za-z]+_[A-Za-z0-9_]+\b|код \d|exit code/i.test(s);
/** Codes and constants inside an error text: E_FAIL, 0x80070005, EPERM: for a card (errorBits) and for a notes query (queryBits, t874). */
const CODE_RE = /\b([A-Z][A-Z0-9]*_[A-Z0-9_]+|0x[0-9A-Fa-f]{4,}|E[A-Z]{3,})\b/g;
/** A bare program name without a path (cmd.exe, codex.cmd) is an error piece (t932, t963). Scripts .js/.py/.ps1 are not: noise. */
const PROGRAM_RE = /(?<![\w\\/.-])[\w-]+\.(?:exe|cmd|bat)\b(?![\\/])/gi;
/** Error text pieces from a card: in `backticks` and guillemets if they look like an error; constant names, 0x… codes and E… codes always. @param {string} text */
function errorBits(text) {
  const s = String(text || '');
  /** @type {Set<string>} */
  const bits = new Set();
  const add = (/** @type {string} */ b, strict = true) => {
    const t = b.trim().toLowerCase();
    if (t.length >= 4 && !isPath(t) && !/^--?\w/.test(t) && (!strict || errorLike(b))) bits.add(t);
  };
  for (const m of s.matchAll(/`([^`\n]{4,120})`/g)) add(m[1]);
  for (const m of s.matchAll(/«([^»\n]{4,120})»/g)) add(m[1]);
  for (const m of s.matchAll(CODE_RE)) add(m[1], false);
  // t963: a program name in `…` and guillemets (`codex.cmd`) is as in queryBits (t932): isPath and errorLike drop it. Outside quotes no: a card mentions many in passing.
  for (const m of s.matchAll(/`([^`\n]{4,120})`|«([^»\n]{4,120})»/g)) for (const p of (m[1] || m[2]).matchAll(PROGRAM_RE)) bits.add(p[0].toLowerCase());
  return [...bits];
}

/**
 * Selection of records for a card. decisions are already without agreements, cancelled, expired and shown ones.
 * @param {import('./board').Decision[]} decisions @param {import('./board').Card} card @param {number} [limit]
 * @returns {{ shown: Pick[], ranked: Pick[], total: number }}
 * @typedef {{ d: import('./board').Decision, tiers: number[], why: string[] }} Pick
 */
function pick(decisions, card, limit = PICK_LIMIT) {
  const ctext = `${card.title}\n${Object.values(card.fields).join('\n')}`;
  return rank(decisions, { text: ctext, errs: errorBits(ctext), files: paths(card.fields.files) }, limit);
}

/** Pieces of a kermach roadmap notes query: the whole text and each of its lines, quoted pieces, "code" words (capturePage, ESC[200~, E_FAIL), EPERM and 0x… codes inside a message. @param {string} text */
function queryBits(text) {
  const s = String(text || '');
  /** @type {Set<string>} */
  const bits = new Set();
  const add = (/** @type {string} */ b) => { const t = b.trim().toLowerCase(); if (t.length >= 4 && !isPath(t)) bits.add(t); };
  for (const l of s.split(/\r?\n/)) if (l.trim().length <= 120) add(l);
  // In quotes inside an error text there is often a button label or a line name (a label like "Roadmap"): only if the piece itself looks like an error.
  for (const m of s.matchAll(/[`"'«]([^`"'»\n]{4,120})[`"'»]/g)) if (errorLike(m[1])) add(m[1]);
  for (const m of s.matchAll(/[A-Za-z][\w$.]*(?:[a-z][A-Z]|[_[~$])[\w$[\]~.]*/g)) add(m[0].replace(/\.$/, ''));
  // t874: a code inside a full message ("Error: EPERM: operation not permitted, rename …") is a separate piece, as for a card.
  for (const m of s.matchAll(CODE_RE)) add(m[1]);
  // t932: a bare program name without a path (cmd.exe, codex.cmd) is also an error piece: isPath gave it only to the "files" tier, and "cmd", "exe" are shorter than 4 letters.
  // Scripts (run.js, check.js) are not: they are in every second probe record, and an error piece from them is noise (t883: run.js 16 → 24 records).
  for (const m of s.matchAll(PROGRAM_RE)) bits.add(m[0].toLowerCase());
  return [...bits];
}

/**
 * Records by an error text (t863, I12, kermach roadmap notes): the same tier order as in part 5; the "error" tier is pieces of the query itself.
 * @param {import('./board').Board} b @param {string} text @param {number} [limit] @param {number} [now]
 */
function search(b, text, limit = SEARCH_LIMIT, now = Date.now()) {
  const today = dayOf(now);
  // notes does not show a pattern (t1004): the approval is in the program data folder, and the command has none; an unapproved one would go to the agent as a "Decision".
  const pool = b.decisions.filter((d) => d.type !== 'договорённость' && d.type !== 'паттерн' && d.type !== 'заметка' && !d.cancelled && !d.wrong?.length && !(d.until && when(d.until) < today));
  const files =String(text).match(/[\w.-]+[\\/][\w.\\/-]+|\b[\w-]+\.(?:js|md|json|ps1|py|cmd|php|css|html)\b/g) || [];
  return rank(pool, { text, errs: queryBits(text), files: paths(files) }, limit, SEARCH_MIN_THEME);
}
/** For kermach roadmap notes one common word of a record text is too little (t869): a query like "--force does not work zzqx" gave 5 records by the word "work". */
const SEARCH_MIN_THEME = 2;

/**
 * The "To look at" list (t836, kermach roadmap notes --wrong): records an agent marked "wrong" with a reason; they are not given to agents.
 * Under a record line are its "Wrong (tN): …" lines in full: noteLine may cut them. @param {import('./board').Board} b @returns {string[]}
 */
function wrongNotes(b) {
  return b.decisions.filter((d) => !d.cancelled && d.wrong?.length)
    .map((d) => [noteLine(d), ...String(d.text || '').split('\n').filter((l) => /^Неверно \(t\d+\):/.test(l)).map((l) => `  ${l.trim()}`)].join('\n'));
}

/**
 * The shared selection of part 5 and kermach roadmap notes. q.text is the query text (a card or an error), q.errs are error text pieces, q.files are paths.
 * minTheme is how many words of a record text are needed when there are no other matches (error, title, files).
 * @param {import('./board').Decision[]} decisions @param {{ text: string, errs: string[], files: string[] }} q @param {number} limit @param {number} [minTheme]
 * @returns {{ shown: Pick[], ranked: Pick[], total: number }}
 */
function rank(decisions, q, limit, minTheme = 1) {
  const n = decisions.length;
  // The "Error text:" label (t867) is in many records: its words are not a match.
  const docs = decisions.map((d) => { const s = `${d.title}\n${String(d.text || '').replace(/^Текст ошибки:/gm, '')}`; return { d, title: stems(d.title), body: stems(s), raw: s.toLowerCase(), files: paths(d.files) }; });
  /** @type {Map<string, number>} in how many records the stem is present */
  const df = new Map();
  for (const x of docs) for (const w of x.body) df.set(w, (df.get(w) || 0) + 1);
  // On a small board a word frequency says nothing: of 10 records about a shop, "coupon" in five is the theme itself.
  const maxDf = n >= PICK_MIN_COMMON ? Math.floor(n * PICK_COMMON) : n;
  const errs = q.errs.filter((e) => !generic(e) && docs.filter((x) => x.raw.includes(e)).length <= maxDf);
  const words = [...stems(q.text)].filter((w) => (df.get(w) || 0) <= maxDf);
  const own = q.files;
  /** @type {Pick[]} */
  const ranked = [];
  for (const x of docs) {
    const e = errs.filter((b) => x.raw.includes(b));
    const t = words.filter((w) => x.title.has(w));
    const tb = words.filter((w) => x.body.has(w) && !x.title.has(w));
    const f = shared(own, x.files);
    if (!e.length && !t.length && tb.length < minTheme && !f.length) continue;
    const why = [];
    if (e.length) why.push(`ошибка: ${e.slice(0, 3).join('; ')}`);
    if (t.length) why.push(`название: ${t.slice(0, 4).join(', ')}`);
    if (tb.length) why.push(`тема: ${tb.slice(0, 4).join(', ')}`);
    if (f.length) why.push(`файлы: ${f.slice(0, 2).join(', ')}`);
    ranked.push({ d: x.d, tiers: [e.length, t.length, tb.length, f.length], why });
  }
  const key = (/** @type {Pick} */ r) => [...r.tiers, r.d.how === 'догадка' ? 0 : 1, r.d.repeats.length];
  ranked.sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return String(b.d.date || '').localeCompare(String(a.d.date || ''));
  });
  return { shown: ranked.slice(0, limit), ranked, total: n };
}

/**
 * A long record text for part 5: the first PICK_TEXT characters. If the start of "Cause:" or of the first "Error text:" is beyond the edge (t959), these lines
 * stay, up to PICK_LINE characters each, and the others (and other "Error text:") go into the remainder in order. Otherwise the repeat symptoms under `# …` (t933)
 * push out the "Cause". A record is up to ~800 characters at any number of repeats. @param {string} s
 */
function cutText(s) {
  const cut = (/** @type {string} */ l, /** @type {number} */ n) => (l.length > n ? `${l.slice(0, n).trimEnd()}…` : l);
  const head = cut(decText(s), PICK_TEXT);
  const lines = String(s || '').replace(/^Текст ошибки:\s*—\s*$/gm, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const keep = new Set(lines.filter((l) => l.startsWith('Причина:')));
  const err = lines.find((l) => l.startsWith('Текст ошибки:'));
  if (err) keep.add(err);
  if ([...keep].every((l) => head.includes(l.slice(0, 40)))) return head;
  // The remainder is at least PICK_LINE, even if the kept lines are long.
  let left = Math.max(PICK_LINE, PICK_TEXT - [...keep].reduce((n, l) => n + Math.min(l.length, PICK_LINE) + 1, 0));
  const out = [];
  // t984: other "Error text:" lines go into the remainder last, after the record itself; otherwise with 3+ repeats it is not visible what was done.
  for (const l of [...lines.filter((x) => keep.has(x) || !x.startsWith('Текст ошибки:')), ...lines.filter((x) => !keep.has(x) && x.startsWith('Текст ошибки:'))]) {
    if (keep.has(l)) { out.push(cut(l, PICK_LINE)); continue; }
    if (left <= 0) { if (!out[out.length - 1]?.endsWith('…')) out.push('…'); continue; }
    out.push(cut(l, left));
    left -= l.length + 1;
  }
  return out.join(' ');
}

/** Who and how wrote a record: the line bracket of part 5 in language lang (t1428). @param {import('./board').Decision} d @param {string} lang */
const whoOf = (d, lang) => [d.card, d.agent, d.how === 'догадка' ? tr(lang, 'догадка, не проверено') : '', d.repeats.length ? tr(lang, 'повторы: {v}', { v: d.repeats.join(', ') }) : ''].filter(Boolean).join(', ');

/** One record as a line, in part 5 and in the kermach roadmap notes output. lang (t1428) is the board language. @param {import('./board').Decision} d @param {string} [lang] */
function noteLine(d, lang = '') {
  const who = whoOf(d, lang);
  const t = decText(d.text);
  const text = t.length > PICK_TEXT ? `${cutText(d.text)}${tr(lang, ' (целиком — {v})', { v: d.file })}` : t;
  return `${typeWord(d.type, lang)} ${d.id}${who ? ` (${who})` : ''}: ${d.title}${text ? ` — ${text}` : ''}`;
}

/**
 * A record as a list line, part 5 of the card prompt (t1324): number, type, title, files, without text. The agent opens the text itself (d.file in the board folder).
 * A text given at once "helped" in 18% of reviews (the baseline-before file), and the model reread the rest on every request. noteLine with the text is for kermach roadmap notes.
 * @param {import('./board').Decision} d
 */
function listLine(d, lang = '') {
  const who = whoOf(d, lang);
  const files = (d.files || []).filter(Boolean);
  return `${typeWord(d.type, lang)} ${d.id}${who ? ` (${who})` : ''}: ${d.title}${files.length ? tr(lang, '; файлы: {v}', { v: files.join(', ') }) : ''} — ${d.file}`;
}

/** The record similarity threshold (t835): on the repeats of board t834 (t585) at 0.15 there are no marks outside the own cause, below it they appear. */
const ALIKE_NOTE = 0.15;
/** The second pass (t938): a lower threshold: with a shared name from code present in no more than ALIKE_CODE_DF records, or with a "Cause" similar by at least ALIKE_WHY. */
const ALIKE_LOW = 0.12;
const ALIKE_CODE_DF = 10;
/** t970: 0.1 → 0.11: on t881 d287 → d240 (different causes) is 0.102, d199 → d72 (one) is 0.112; on t585 and t883 the count is the same (spikes\t970-alike2\lab.txt). */
const ALIKE_WHY = 0.11;
/** The last alikeNotes count: the board is reread on every file change, and records change rarely. */
let alikeLast = { key: '', out: /** @type {Record<string, string>} */ ({}) };
/**
 * Repeats among records (t835): a record → an older one with the most similar title and text. The measure is shared word stems,
 * each weighted by rarity on the board (weighted Jaccard): frequent board words weigh little. Cancelled records and shared sections (board.section) are not taken:
 * merging with a section removes the selection hits (t922). A pattern is compared only with patterns (t1015): it is built from its own records and resembles them,
 * and board.merge refuses to merge a pattern with an ordinary record (t1014).
 * Only a hint for a person: the window button merges, the program does not merge records itself.
 * @param {import('./board').Decision[]} decisions @returns {Record<string, string>}
 */
function alikeNotes(decisions) {
  const g = alikeSteps(decisions);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/**
 * Like alikeNotes, but in pieces no longer than sliceMs with a yield to the event loop between them (t1871): on a real board (839 records)
 * the whole count held the main process ~230 ms at the first board open. The answer is the same and goes into the same cache (alikeLast).
 * @param {import('./board').Decision[]} decisions @param {number} [sliceMs] @param {() => boolean} [stop] true: abandon the count
 * @returns {Promise<Record<string, string> | null>} null means the count was abandoned by stop
 */
async function alikeNotesSliced(decisions, sliceMs = 30, stop = () => false) {
  const g = alikeSteps(decisions);
  let t = Date.now();
  let r = g.next();
  while (!r.done) {
    if (Date.now() - t >= sliceMs) { await new Promise((res) => setImmediate(res)); if (stop()) return null; t = Date.now(); }
    r = g.next();
  }
  return r.value;
}
/**
 * The alikeNotes count in steps (t1871): yield is a place to yield to the event loop. decisions do not change between steps: it is a board snapshot.
 * @param {import('./board').Decision[]} decisions @returns {Generator<void, Record<string, string>, void>}
 */
function* alikeSteps(decisions) {
  const live = decisions.filter((d) => !d.cancelled && !board.section(d));
  const key = live.map((d) => `${d.id}${d.type}${d.title}${d.text}${d.differs || ''}`).join('');
  if (key === alikeLast.key) return { ...alikeLast.out };
  yield;
  /** @type {{ d: import('./board').Decision, s: Set<string> }[]} */
  const docs = [];
  for (const d of live) {
    docs.push({ d, s: stems(`${d.title}
${String(d.text || '').replace(new RegExp(`^${board.ERROR_LINE}`, 'gm'), '')}`) });
    if (docs.length % 50 === 0) yield;
  }
  /** A word → the numbers of records in docs that have it. @type {Map<string, number[]>} */
  const has = new Map();
  // t1871: push instead of copying the list for every word: the order of numbers is the same.
  docs.forEach((x, i) => { for (const w of x.s) { const l = has.get(w); if (l) l.push(i); else has.set(w, [i]); } });
  yield;
  const idf = (/** @type {string} */ w) => Math.log(docs.length / ((has.get(w) || []).length || 1));
  const weight = docs.map((x) => [...x.s].reduce((a, w) => a + idf(w), 0));
  // For the second pass: names from code in `…` without paths and the stems of "Cause:" lines.
  const code = docs.map((x) => new Set([...`${x.d.title}\n${x.d.text || ''}`.matchAll(/`([^`\s]{3,60})`/g)].map((m) => m[1].toLowerCase()).filter((w) => !/[\\/]/.test(w))));
  const why = docs.map((x) => stems(String(x.d.text || '').split('\n').filter((l) => l.startsWith('Причина:')).join('\n')));
  /** @type {Map<string, number>} */
  const codeDf = new Map();
  /** @type {Map<string, number>} */
  const whyDf = new Map();
  for (const [sets, df] of /** @type {Array<[Set<string>[], Map<string, number>]>} */ ([[code, codeDf], [why, whyDf]])) for (const s of sets) for (const w of s) df.set(w, (df.get(w) || 0) + 1);
  const rareCode = (/** @type {number} */ i, /** @type {number} */ j) => [...code[i]].some((w) => code[j].has(w) && (codeDf.get(w) || 0) <= ALIKE_CODE_DF);
  const whySim = (/** @type {number} */ i, /** @type {number} */ j) => {
    if (!why[i].size || !why[j].size) return 0;
    let a = 0, u = 0;
    for (const w of new Set([...why[i], ...why[j]])) { const v = Math.log(docs.length / (whyDf.get(w) || 1)); u += v; if (why[i].has(w) && why[j].has(w)) a += v; }
    return a / (u || 1);
  };
  /** @type {Record<string, string>} */
  const out = {};
  yield;
  for (let i = 0; i < docs.length; i++) {
    const x = docs[i];
    if (i && i % 20 === 0) yield;
    // The total weight of words with each older record: by the word lists, without going through all pairs.
    const both = new Float64Array(docs.length);
    for (const w of x.s) { const v = idf(w); for (const j of has.get(w) || []) if (docs[j].d.num < x.d.num) both[j] += v; }
    // "Not similar" (t969): a pair a person separated is not marked in any pass, whichever side the record stands on.
    docs.forEach((y, j) => { if ((x.d.differs || []).includes(y.d.id) || (y.d.differs || []).includes(x.d.id)) both[j] = 0; });
    // A pattern and a non-pattern (t1015) are not a pair: whichever side the pattern stands on.
    docs.forEach((y, j) => { if ((y.d.type === 'паттерн') !== (x.d.type === 'паттерн')) both[j] = 0; });
    let best = -1, top = 0;
    both.forEach((v, j) => { const s = v ? v / (weight[i] + weight[j] - v) : 0; if (s >= ALIKE_NOTE && s > top) { top = s; best = j; } });
    // The second pass (t938, t949): a lower threshold, but only with a shared rare code name in `…` or a similar "Cause:" line: on board t585 10 of 24 repeats instead of 6, 0 misses (spikes\t949-alike\measure.js).
    // t970: if both have a "Cause", it decides, and a shared name does not count: on t881 d238 → d234 (shared `.cmd`, `safe`) are different causes.
    if (best < 0) both.forEach((v, j) => { const s = v ? v / (weight[i] + weight[j] - v) : 0; if (s >= ALIKE_LOW && s > top && (whySim(i, j) >= ALIKE_WHY || (rareCode(i, j) && !(why[i].size && why[j].size)))) { top = s; best = j; } });
    if (best >= 0) out[x.d.id] = docs[best].d.id;
  }
  alikeLast = { key, out };
  return { ...out };
}

/**
 * A mark for "similar to dN" (t1030): dN is already in an approved pattern dM, so the person appends the repeat to the pattern and does not merge with dN.
 * The approved ones are as in part 5 (patterns.served: approved: and the fingerprint in approved.json); if approved.json is unreadable, there are no marks.
 * It returns record y from alike → dM. A source in two patterns is the first on the board, as in skipped of part 5.
 * @param {string | undefined} dataDir @param {string} project @param {import('./board').Board} b @param {Record<string, string>} alike
 * @returns {Record<string, string>}
 */
function alikePattern(dataDir, project, b, alike) {
  const r = require('./patterns').served(dataDir, project, b);
  const pats = new Set(r.all.map((p) => p.id));
  /** @type {Map<string, string>} source → pattern */
  const into = new Map();
  for (const p of r.all) for (const id of p.from || []) if (!pats.has(id) && !into.has(id)) into.set(id, p.id);
  /** @type {Record<string, string>} */
  const out = {};
  for (const [y, x] of Object.entries(alike)) { const m = into.get(x); if (m) out[y] = m; }
  return out;
}

/**
 * The title of an old record after merging (t835): append the repeat circumstance: the words of its title that the old one lacks,
 * from the first such word to the last, without the tail "(t…, date)". The selection finds a record by the title words: on boards t920 6 → 8 of 18 (spikes\t835-alike\merge-lab.js).
 * @param {string} old @param {string} rep @returns {string}
 */
function mergeTitle(old, rep) {
  let core = String(rep || '');
  while (/\s*\([^()]*\)\s*$/.test(core)) core = core.replace(/\s*\([^()]*\)\s*$/, '');
  const known = stems(old);
  const words = core.split(/\s+/);
  const fresh = words.map((w) => (w.match(/[A-Za-zА-Яа-яЁё0-9_]{4,}/g) || []).some((x) => !generic(x) && !known.has(stem(x))));
  const from = fresh.indexOf(true), to = fresh.lastIndexOf(true);
  if (from < 0) return old;
  const add = words.slice(from, to + 1).join(' ').replace(/^[—–:;,.\s-]+|[—–:;,.\s-]+$/g, '');
  if (!add || old.toLowerCase().includes(add.toLowerCase())) return old;
  return `${old}; ${/^.\p{Ll}/u.test(add) ? add[0].toLowerCase() + add.slice(1) : add}`;
}

/**
 * Decisions and dead ends of part 5 for a card. shown are the agreements already given (fresh().shown).
 * @param {import('./board').Board} b @param {import('./board').Card} card @param {string[]} shown @param {number} [now]
 */
function notes(b, card, shown, now = Date.now()) {
  const today = dayOf(now);
  const pool = b.decisions.filter((d) => d.type !== 'договорённость' && d.type !== 'заметка' && !d.cancelled && !d.wrong?.length && !(d.until && when(d.until) < today) && !shown.includes(d.id));
  const r = pick(pool, card);
  const lines = r.shown.map(({ d }) => listLine(d, b.lang));
  const n = lines.length, m = r.total;
  if (n && n < m) lines.push(tr(b.lang, 'Показано {n} записей из {m}: остальные по словам карты подходят меньше. Нужны другие — ищи по папке доски.', { n, m }));
  const text = n ? lines.join('\n') : m ? tr(b.lang, 'Подходящих по словам карты нет (действующих записей {m}).', { m }) : tr(b.lang, 'Записей нет.');
  return { text, n, m, ids: r.shown.map((x) => x.d.id) };
}

/**
 * Approved patterns (t1004, patterns.served) are lines of part 5 after the agreements, up to 5, text up to PICK_TEXT characters; more gives a line with grep.
 * hide and skipped are what to remove from part 5. If approved.json is unreadable, there are no patterns and a warning.
 * @param {string | undefined} dataDir @param {string} project @param {import('./board').Board} b @param {string[]} warnings
 */
function patternNotes(dataDir, project, b, warnings) {
  const pat = require('./patterns');
  const r = pat.served(dataDir, project, b);
  if (r.error) warnings.push(`утверждения паттернов не прочитаны: ${r.error} — паттерны не поданы`);
  const lines = r.shown.map((d) => {
    const t = decText(d.text);
    const text = t.length > PICK_TEXT ? `${cutText(d.text)}${tr(b.lang, ' (целиком — {v})', { v: d.file })}` : t;
    return `${tr(b.lang, 'Паттерн {id} (утвердил человек {v}): {title}', { id: d.id, v: d.approved, title: d.title })}${text ? ` — ${text}` : ''}`;
  });
  if (r.more) lines.push(tr(b.lang, 'Ещё {n} паттернов: grep "type: паттерн" по {v}', { n: r.more, v: b.root + path.sep, w: board.say('паттерн', b.lang) }));
  return { lines, n: r.shown.length, ids: r.shown.map((d) => d.id), hide: r.hide, skipped: r.skipped };
}


// The landmark in code (t843, I14): up to 5 places of the code map (.kermach\codemap\map.jsonl) under the records of part 5: the agent starts from a place, not from grep.
// The query is only the card title: the long card text drowns it in common words (such as "agent", "file", "run"). A measure on 10 closed cards
// over src before their work: 7 of 10 with the edited file; with the title and 25 words of text: 2-3 of 10 (spikes\t843-orient\bench-result*.txt).
// The threshold and order are as in kermach code words, one place per file. If there is no map or it is old, there is no landmark and no line.
const ORIENT_LIMIT = 5;
/**
 * If the project is larger, the landmark is not built: byWords reads the text of every map file in the main process, and the window stands still meanwhile.
 * The t957 measure (spikes\t957-orient-speed): 400 files, median 170 ms, worst 292; 500, worst 389; 1500, median 703 ms.
 * Style sheets and pages do not count: byWords skips them before it reads a file, and there are no places of the landmark in them.
 * The threshold keeps the worst case under 300 ms. A search in a worker would make build() asynchronous for all callers: not worth it for a landmark.
 */
const ORIENT_MAX_FILES = 400;
// eslint-disable-next-line no-control-regex
const ORIENT_UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/**
 * If the code map is larger, orient does not read it synchronously (t1670, d390): the TERMINALUS map.jsonl is 55 MB, cm.readMap held the main process ~1 s
 * at every card launch (a 330 ms read, parsing 8 thousand JSON lines). Below the threshold it is as before: 400 map files are about 3 MB.
 */
const ORIENT_SYNC_BYTES = 4 * 1048576;
/**
 * There is no pointer in memory or in the file next to the map (t1825): a map no larger than this gets its pointer at once, synchronously, by a byte search.
 * The measure (spikes\t1825-orient-first\bench2.js): 55 MB, read ~30 ms, parse 12-23 ms, about 1 ms per MB; the first load of codemap/index.js is 16 ms more. A 16 MB map in a new process is 49-53 ms, 12 MB is 43; the threshold is 13 MB: the t843-orient check map (1564 files) is 12.1 MB, so it cannot be lower (probe-result.txt, D).
 * Larger: the pointer is built in the background, orient answers with a line without places (t1823): this happens only if the map was rewritten while the program was closed.
 */
const IX_SYNC_BYTES = 13 * 1048576;
/**
 * The pointer of a big code map (t1670): by the file key (mtime:size), the header and the place of each file line in map.jsonl, without the lines themselves.
 * orient reads from disk only the lines of files from the card "Files" field. ready: null means it is being built in the background.
 * buf (t2040) are the bytes of the same map in memory: lines are cut from them, and a card launch does not open map.jsonl. null means they are read from disk, as before.
 * @type {Map<string, { key: string, ready: { head: any, ix: Array<{ file: string, start: number, len: number }>, buf?: Buffer | null } | null }>}
 */
const MAP_IX = new Map();
/**
 * Bytes of code maps in memory for all projects together (t2040). A card launch opened map.jsonl synchronously: in the journal of 17.11 fs.openSync took 571 ms
 * on a 69 MB map (d997). The map is read whole in the background anyway (building the pointer): these bytes stay in memory while the map is the same.
 * Above the threshold it is the old read from disk: the TERMINALUS map of 69 MB fits, a second one like it does not.
 */
const MAP_KEEP_MAX = 128 * 1048576;
/** Whether warmMap was called in this process (t2040): only the program window keeps the map in memory; a one-off process (a command, a probe) does not finish reading it in the background. */
let mapWarmed = false;
/** A line start long enough for a file path; for the header (the first line) up to 1 MB. */
const IX_PREFIX = 2048;
/** The start of a file line in map.jsonl: a line break and `{"file":"`. */
const IX_MARK = Buffer.from('\n{"file":"');
/** Lines per step of the background parse: about 2 ms of the main process (t1825). */
const IX_STEP = 400;
/** The pointer file next to the map (t1825): after a program restart the first orient takes the pointer from it, if the map did not change. */
const IX_FILE_MAX = 16 * 1048576;
/** @param {string} file */
const ixFile = (file) => `${file}.ix`;
/** A file line in the map is never longer: a number from the pointer above it means the pointer was replaced or spoiled (t1677). */
const IX_LINE_MAX = 64 * 1048576;
/**
 * Records of the pointer file (t1677, d277): a path inside the project, the line place as integers within bounds. The pointer lies next to the map
 * and is replaced together with it (a committed map in a foreign repository): "..\foreign" would go into a file read and into the prompt,
 * and len NaN or 2^31 crashed Buffer.alloc in orient. If even one record is not like that, there is no pointer, and ixScanner builds it from the map itself.
 * @param {any} files @returns {Array<{ file: string, start: number, len: number }> | null}
 */
function ixEntries(files) {
  if (!Array.isArray(files)) return null;
  const cm = require('./codemap/index.js');
  const out = [];
  for (const x of files) {
    if (!Array.isArray(x) || typeof x[0] !== 'string' || !cm.inside(x[0])) return null;
    const start = x[1]; const len = x[2];
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(len) || len <= 0 || len > IX_LINE_MAX) return null;
    out.push({ file: x[0], start, len });
  }
  return out;
}
/**
 * Parsing map.jsonl in a buffer (t1825): one for the synchronous and the background build. The header is the first line up to 1 MB;
 * a file line is `{"file":"path",…`, the path in the first IX_PREFIX bytes. A header of a foreign format or a cancelled map gives head null and an empty ix.
 * It returns a scanner: step(n) parses up to n lines and answers true when it reaches the end.
 * @param {Buffer} buf
 */
function ixScanner(buf) {
  const cm = require('./codemap/index.js');
  const size = buf.length;
  const s = { head: /** @type {any} */ (null), ix: /** @type {Array<{ file: string, start: number, len: number }>} */ ([]), bad: false, at: -1 };
  const end0 = buf.indexOf(10);
  try { s.head = JSON.parse(buf.toString('utf8', 0, Math.min(end0 < 0 ? size : end0, 1048576))); } catch { s.bad = true; }
  if (!s.head || s.head.codemap !== cm.FORMAT || s.head.extract !== cm.EXTRACT || s.head.cancelled) s.bad = true;
  s.at = s.bad || end0 < 0 ? -1 : buf.indexOf(IX_MARK, end0);
  const step = (/** @type {number} */ n) => {
    for (let k = 0; k < n && s.at >= 0; k++) {
      const start = s.at + 1;
      const nl = buf.indexOf(10, start);
      const end = nl < 0 ? size : nl;
      const q = buf.indexOf('","', start + 9);
      if (q > 0 && q < end && q + 3 <= start + IX_PREFIX) {
        let f = '';
        try { f = JSON.parse(buf.toString('utf8', start + 8, q + 1)); } catch { f = ''; }
        if (f && cm.inside(f)) s.ix.push({ file: f, start, len: end - start });
      }
      s.at = nl < 0 ? -1 : buf.indexOf(IX_MARK, nl);
    }
    return s.at < 0;
  };
  return { s, step };
}
/**
 * The pointer is ready: in memory and as a file next to the map (in the background; if not written, the next launch builds it again).
 * buf (t2040) are the map bytes the pointer was built from: they stay in memory if there is room (mapKeep).
 * @param {string} file @param {{ key: string, ready: any }} slot @param {any} head @param {Array<{ file: string, start: number, len: number }>} ix @param {Buffer} [buf]
 */
function ixReady(file, slot, head, ix, buf) {
  if (MAP_IX.get(file) !== slot) return;
  slot.ready = { head, ix, buf: head && buf && mapKeep(file, buf.length) ? buf : null };
  if (!head) return;
  // The map is read as .kermach/codemap/map.jsonl of the project: behind a link nothing is written beside it.
  try { own.stays(...own.placeOf(ixFile(file))); } catch { return; }
  const tmp = `${ixFile(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const text = JSON.stringify({ ix: 1, key: slot.key, head, files: ix.map((x) => [x.file, x.start, x.len]) });
  fs.writeFile(tmp, text, { flag: 'wx' }, (err) => {
    if (err) { fs.rm(tmp, { force: true }, () => {}); return; }
    fs.rename(tmp, ixFile(file), (e) => { if (e) fs.rm(tmp, { force: true }, () => {}); });
  });
}
/** Is there room to keep in memory len more bytes of map file (t2040): the sum over the other maps plus len is no more than MAP_KEEP_MAX. @param {string} file @param {number} len */
function mapKeep(file, len) {
  let used = 0;
  for (const [f, s] of MAP_IX) if (f !== file && s.ready && s.ready.buf) used += s.ready.buf.length;
  return used + len <= MAP_KEEP_MAX;
}
/**
 * The pointer was taken from the file next to the map (t2040), and the map itself is not in memory: read it in the background, in the I/O thread.
 * If the length does not match the size in the key (the map was rewritten between stat and read), we do not keep it: lines are read from disk, and the next orient changes the key.
 * @param {string} file @param {{ key: string, ready: any }} slot @param {number} size
 */
function mapBufLoad(file, slot, size) {
  if (!mapKeep(file, size)) return;
  fs.readFile(file, (err, buf) => {
    if (err || MAP_IX.get(file) !== slot || !slot.ready || !slot.ready.head || slot.ready.buf || buf.length !== size) return;
    if (mapKeep(file, buf.length)) slot.ready.buf = buf;
  });
}
/**
 * The pointer from the file next to the map (t1825), if it has the same key (mtime:size of the map). Missing, foreign or broken means null.
 * @param {string} file @param {string} key
 */
function ixLoad(file, key) {
  try {
    const st = fs.statSync(ixFile(file));
    if (!st.isFile() || st.size > IX_FILE_MAX) return null;
    const j = JSON.parse(fs.readFileSync(ixFile(file), 'utf8'));
    if (!j || j.ix !== 1 || j.key !== key || !j.head) return null;
    const ix = ixEntries(j.files);
    return ix ? { head: j.head, ix } : null;
  } catch { return null; }
}
/**
 * Builds the map.jsonl pointer. sync (t1825) means right now, in this call; otherwise in the background: the read in the I/O thread,
 * the parse in steps of IX_STEP lines. A read failure or a foreign format gives an empty pointer (ix: []) and head null: orient will say there is no landmark.
 * @param {string} file @param {string} key @param {boolean} [sync]
 */
function mapIndexBuild(file, key, sync) {
  const slot = { key, ready: /** @type {any} */ (null) };
  MAP_IX.set(file, slot);
  mapIndexWatch(file);
  if (sync) {
    let buf;
    try { buf = fs.readFileSync(file); } catch { ixReady(file, slot, null, []); return; }
    const sc = ixScanner(buf);
    sc.step(Infinity);
    ixReady(file, slot, sc.s.bad ? null : sc.s.head, sc.s.bad ? [] : sc.s.ix, buf);
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err || MAP_IX.get(file) !== slot) { if (err) ixReady(file, slot, null, []); return; }
    const sc = ixScanner(buf);
    const go = () => {
      if (MAP_IX.get(file) !== slot) return;
      if (!sc.step(IX_STEP)) { setImmediate(go); return; }
      ixReady(file, slot, sc.s.bad ? null : sc.s.head, sc.s.bad ? [] : sc.s.ix, buf);
    };
    go();
  });
}
/**
 * The pointer in advance, in the background (t1825, round 1): the window calls it when a project opens and on the worker event "map".
 * The first orient after the program start then finds a ready pointer, even if the worker rewrote the map before the first card launch.
 * If the pointer file next to the map has the same key, it is taken, otherwise a background build. The main process does not stand still: stat, read and parse are asynchronous or in steps.
 * @param {string} file map.jsonl
 */
function warmMap(file) {
  mapWarmed = true;
  fs.stat(file, (err, st) => {
    if (err || !st.isFile() || st.size <= ORIENT_SYNC_BYTES) return;
    mapIndexWatch(file);
    const key = `${st.mtimeMs}:${st.size}`;
    const was = MAP_IX.get(file);
    if (was && was.key === key) return;
    const slot = { key, ready: /** @type {any} */ (null) };
    MAP_IX.set(file, slot);
    fs.readFile(ixFile(file), 'utf8', (e, text) => {
      if (MAP_IX.get(file) !== slot) return;
      /** @type {any} */
      let j = null;
      if (!e && text.length <= IX_FILE_MAX) try { j = JSON.parse(text); } catch { j = null; }
      const ix = j && j.ix === 1 && j.key === key && j.head ? ixEntries(j.files) : null;
      if (ix) { slot.ready = { head: j.head, ix, buf: null }; mapBufLoad(file, slot, st.size); return; }
      MAP_IX.delete(file);
      mapIndexBuild(file, key);
    });
  });
}
/** Watching the code map folder by the map.jsonl file (t1823). @type {Map<string, fs.FSWatcher>} */
const MAP_WATCH = new Map();
/** A pause after the last folder event: the worker writes tmp and renames, so there are several events. */
const MAP_WATCH_MS = 300;
/**
 * The pointer is built right after the code map is written (t1823), not at the next orient: the worker rewrites map.jsonl after project file edits,
 * and without this the first card launch after every edit would go without a pointer. The watch does not hold the process (persistent: false).
 * @param {string} file
 */
function mapIndexWatch(file) {
  if (MAP_WATCH.has(file)) return;
  const name = path.basename(file);
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  const check = () => {
    timer = null;
    fs.stat(file, (err, st) => {
      if (err || st.size <= ORIENT_SYNC_BYTES) return;
      const key = `${st.mtimeMs}:${st.size}`;
      const was = MAP_IX.get(file);
      if (!was || was.key !== key) mapIndexBuild(file, key);
    });
  };
  try {
    const w = fs.watch(path.dirname(file), { persistent: false }, (_ev, f) => {
      if (f && String(f) !== name) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(check, MAP_WATCH_MS);
      timer.unref();
    });
    w.on('error', () => { w.close(); MAP_WATCH.delete(file); });
    MAP_WATCH.set(file, w);
  } catch { /* no folder or watching is unavailable: the next orient will build the pointer */ }
}
/**
 * A big code map for orient (t1670): { head, count, entries(fits) } by the pointer, or null while it is being built (the build starts here).
 * Files of the code only: style sheets are neither counted nor read.
 * entries are records of only the fitting files: lines are read from map.jsonl by place (fs.readSync, a few lines).
 * @param {string} file @param {fs.Stats} st
 */
function mapLite(file, st) {
  const key = `${st.mtimeMs}:${st.size}`;
  const was = MAP_IX.get(file);
  if (!was || was.key !== key) {
    // t1825: the first call after the program start takes the pointer from the file next to the map; if there is none and the map is no larger than IX_SYNC_BYTES, we build now.
    const got = ixLoad(file, key);
    // t2040: a pointer from the file: in the program window (warmMap was called) the map bytes are finished reading in the background; until then lines come from disk, as before.
    if (got) { const slot = { key, ready: { ...got, buf: null } }; MAP_IX.set(file, slot); mapIndexWatch(file); if (mapWarmed) mapBufLoad(file, slot, st.size); } else mapIndexBuild(file, key, st.size <= IX_SYNC_BYTES);
  }
  const now = MAP_IX.get(file);
  if (!now || !now.ready) return null;
  const { head } = now.ready;
  if (!head) return { head: null, count: 0, entries: () => [] };
  const { isWebPath } = require('./codemap/html.js');
  const ix = now.ready.ix.filter((/** @type {{ file: string }} */ x) => !isWebPath(x.file));
  const ready = now.ready;
  return {
    head,
    count: ix.length,
    entries: (/** @type {(f: string) => boolean} */ fits) => {
      const want = ix.filter((x) => fits(x.file));
      if (!want.length) return [];
      const cm = require('./codemap/index.js');
      /** @type {any[]} */
      const out = [];
      // The line path is the same as in the pointer and inside the project (t1677): a pointer from memory was built by ixScanner, but the line in place could have been rewritten.
      const take = (/** @type {Buffer} */ b, /** @type {{ file: string }} */ x) => { try { const r = JSON.parse(b.toString('utf8')); if (r && r.file === x.file && cm.inside(r.file)) out.push(r); } catch { /* the line was rewritten: skip */ } };
      // t2040: the map is in memory: lines come from it, without opening map.jsonl (fs.openSync held a card launch for 571 ms, d997).
      const mem = ready.buf;
      if (mem) { for (const x of want) take(mem.subarray(x.start, x.start + x.len), x); return out; }
      const fd = fs.openSync(file, 'r');
      try {
        for (const x of want) {
          const buf = Buffer.alloc(x.len);
          fs.readSync(fd, buf, 0, x.len, x.start);
          take(buf, x);
        }
      } finally { fs.closeSync(fd); }
      return out;
    },
  };
}

/**
 * The landmark by a big code map (t1670): the same as the "project is big" branch in orient, but the file lines come by the mapLite pointer.
 * If the pointer is still being built, orient answers with a line without places and does not read the map (t1823); it is built right after the map is written (mapIndexWatch).
 * @param {string} project @param {import('./board').Card} card @param {string} lang @param {string} f @param {NonNullable<ReturnType<typeof mapLite>>} lite
 */
function orientBig(project, card, lang, f, lite) {
  const { byWords } = require('./codemap/cli.js');
  const own = paths(card.fields && card.fields.files);
  const fits = (/** @type {string} */ file) => { const x = file.toLowerCase(); return own.some((p) => x === p || x.endsWith(`/${p}`) || p.endsWith(`/${x}`) || (!p.includes('/') && x.slice(x.lastIndexOf('/') + 1) === p)); };
  const files = own.length ? lite.entries(fits) : [];
  const seen = new Set();
  const got = files.length ? byWords({ head: lite.head, files }, project, card.title || '').hits.filter((h) => !seen.has(h.file) && seen.add(h.file)).slice(0, ORIENT_LIMIT) : [];
  if (!got.length) return tr(lang, 'Ориентир в коде: проект большой ({n} файлов в карте кода) — места не подбирал. Ищи сам: kermach code words "слова".', { n: lite.count });
  const lines = got.map((h) => `${h.file}:${h.at || h.s.start}${h.s.kind === 'строки' ? '' : ` ${h.s.kind} ${h.s.q}`}${h.text ? ` — ${h.text}` : ''}`.replace(ORIENT_UNSAFE, ''));
  return [tr(lang, 'Ориентир в коде: проект большой ({n} файлов в карте кода) — места по словам не подбирал; лучшие места в файлах из поля «Файлы», проверь сам, это подсказка:', { n: lite.count, f }), ...lines].join('\n');
}

/** The landmark lines for a card; '' means there is no code map. lang (t1428) is the board language. @param {string} project @param {import('./board').Card} card @param {string} [lang] */
function orient(project, card, lang = '') {
  const f = board.say(board.CARD_FIELDS.files, lang);
  const cm = require('./codemap/index.js');
  const mapFile = path.join(project, '.kermach', 'codemap', 'map.jsonl');
  let st;
  try { st = fs.statSync(mapFile); } catch { return ''; }
  // A big map: the pointer is ready and there are more files than the threshold: only the needed lines (t1670).
  // The pointer is built in the background: we do not read the whole map (t1823: the old way held the main process ~1 s), the landmark has no places.
  // t1825: in the background only a map larger than IX_SYNC_BYTES (13 MB) without a pointer file; mapLite builds a smaller one at once.
  const big = st.size > ORIENT_SYNC_BYTES;
  const lite = big ? mapLite(mapFile, st) : null;
  if (big && !lite) return tr(lang, 'Ориентир в коде: карта кода обновляется — места не подбирал. Ищи сам: kermach code words "слова".');
  if (lite && lite.count > ORIENT_MAX_FILES) return orientBig(project, card, lang, f, lite);
  // The pointer is ready, the files are no more than the threshold: we take lines by it, without reading the whole map again (t1823).
  const map = lite ? (lite.head ? { head: lite.head, files: lite.entries(() => true) } : null) : cm.readMap(mapFile);
  if (!map) return '';
  const { isWebPath } = require('./codemap/html.js');
  map.files = map.files.filter((/** @type {{ file: string }} */ x) => !isWebPath(x.file));
  const { byWords, weakOf } = require('./codemap/cli.js');
  // First the files from the "Files" field (t954): a person named them, it is more exact than words. The best place of each, even below the threshold, if at least one title word matches.
  // The field path is as for the records of part 5 (paths); it fits whole, as a tail ("src/main/x.js" ↔ "main/x.js") or as a name without a folder.
  const own = paths(card.fields && card.fields.files);
  const fits = (/** @type {string} */ file) => { const f = file.toLowerCase(); return own.some((p) => f === p || f.endsWith(`/${p}`) || p.endsWith(`/${f}`) || (!p.includes('/') && f.slice(f.lastIndexOf('/') + 1) === p)); };
  if (map.files.length > ORIENT_MAX_FILES) {
    // A big project (t973): we do not search the whole map by words (t957), but we do search the files named in "Files": one to three files, a few ms (spikes\t973-big\probe-result.txt).
    const files = own.length ? map.files.filter((x) => fits(x.file)) : [];
    const seen = new Set();
    const got = files.length ? byWords({ head: map.head, files }, project, card.title || '').hits.filter((h) => !seen.has(h.file) && seen.add(h.file)).slice(0, ORIENT_LIMIT) : [];
    if (!got.length) return tr(lang, 'Ориентир в коде: проект большой ({n} файлов в карте кода) — места не подбирал. Ищи сам: kermach code words "слова".', { n: map.files.length });
    const lines = got.map((h) => `${h.file}:${h.at || h.s.start}${h.s.kind === 'строки' ? '' : ` ${h.s.kind} ${h.s.q}`}${h.text ? ` — ${h.text}` : ''}`.replace(ORIENT_UNSAFE, ''));
    return [tr(lang, 'Ориентир в коде: проект большой ({n} файлов в карте кода) — места по словам не подбирал; лучшие места в файлах из поля «Файлы», проверь сам, это подсказка:', { n: map.files.length, f }), ...lines].join('\n');
  }
  const { words, hits, missing } = byWords(map, project, card.title || '');
  const need = Math.max(1, Math.ceil(words.length / 2));
  const seen = new Set();
  const first = own.length ? hits.filter((h) => fits(h.file) && !seen.has(h.file) && seen.add(h.file)) : [];
  const rest = hits.filter((h) => h.n >= need && !seen.has(h.file) && seen.add(h.file));
  // A weak answer (t961, rule t944, as in kermach code meaning): the places are most likely not about that, and the agent would start from a foreign file.
  // On the 10 cards of t843 only t815 is weak, and the edited file was not in its places anyway (spikes\t961-orient-weak\bench-result.txt). Places from "Files" stay.
  const weak = rest.length > 0 && weakOf(words, missing, rest);
  const got = [...first, ...(weak ? [] : rest)].slice(0, ORIENT_LIMIT);
  if (!got.length && weak) return tr(lang, 'Ориентир в коде: по словам заголовка карты надёжных мест нет{v} — ищи сам: kermach code words "слова".', { v: missing.length ? tr(lang, ' (в коде нет «{v}»)', { v: missing.join('», «') }) : '' }).replace(ORIENT_UNSAFE, '');
  if (!got.length) return '';
  const lines = got.map((h) => `${h.file}:${h.at || h.s.start}${h.s.kind === 'строки' ? '' : ` ${h.s.kind} ${h.s.q}`}${h.text ? ` — ${h.text}` : ''}`.replace(ORIENT_UNSAFE, ''));
  const head = first.length ? tr(lang, 'Ориентир в коде — сначала файлы из поля «Файлы», потом места по словам заголовка карты (kermach code words){v}, проверь сам, это подсказка:', { f, v: weak ? tr(lang, ' — их нет, слова заголовка в коде почти не встречаются') : '' }) : tr(lang, 'Ориентир в коде — места по словам заголовка карты (kermach code words), проверь сам, это подсказка:');
  return [head, ...lines].join('\n');
}

/** The passport as lines "Section: text"; an empty section is "(not filled)". @param {import('./board').Board} b */
function passportText(b) {
  const p = b.passport;
  if (!p) return { text: tr(b.lang, 'Паспорта нет: файл passport.md в папке доски не заведён.'), empty: Object.keys(board.PASSPORT).length };
  let empty = 0;
  const lines = Object.entries(board.PASSPORT).map(([k, ru]) => {
    // t1428: the section name is the board word, as in its passport.
    const title = board.say(ru, b.lang);
    const s = p.sections[k];
    const v = s && s.text ? s.text.split('\n').map((l) => l.trim()).filter(Boolean) : [];
    if (!v.length) empty++;
    return v.length ? [`${title}: ${v[0]}`, ...v.slice(1)].join('\n') : `${title}: ${tr(b.lang, '(не заполнено)')}`;
  });
  return { text: lines.join('\n'), empty };
}

/**
 * The header keys about the check, which the body of a card does not have: who decides with the reason, and the command
 * with the rule about it. A card without them adds nothing.
 * @param {import('./board').Board} b @param {import('./board').Card} c @param {{ lines: Record<string, string> } | null} [t]
 */
function checkText(b, c, t) {
  const L = b.lang;
  const out = [];
  if (c.check_by) out.push(tr(L, 'Кто решает, что работа верна (check_by): {v}', { v: [board.say(c.check_by, L), c.check_by_why].filter(Boolean).join(' — ') }));
  if (!c.check_run) return out;
  out.push(lineOf('checkRun', { 'команда': c.check_run }, t, false, L));
  // A command like "--filter @app/web" reaches the agent with the full-width sign (defuseAt): it must not type that one.
  if (defuseAt(c.check_run) !== c.check_run) out.push(tr(L, 'Знак ＠ в этой команде стоит вместо обычного знака «собака» (U+0040): при запуске набирай обычный.'));
  return out;
}

/**
 * The card itself: the title, fields with labels, dependencies with statuses, the person.
 * model is the launch model (a ladder step from main.js nextOf); empty means the card model or the size.js tier. t is the build templates: the advisor lines (t1425).
 * @param {import('./board').Board} b @param {import('./board').Card} c @param {string} [model] @param {{ lines: Record<string, string> } | null} [t]
 */
function cardText(b, c, model, t) {
  const L = b.lang;
  const lines = [`${c.id}: ${c.title || tr(L, '(без заголовка)')}`];
  if (c.body) {
    // t1105: the whole card text in file order: the answers (the orchestrator answer section) and free lines reach the agent.
    // Empty "What was done: —" and "Proof: —" are not given, as before; a field missing from the file is a line "—" at the end.
    // t1428: the label in the file is Russian or in the board language (board.js reads both), a new line is in the board language.
    const both = (/** @type {string} */ ru) => [...new Set([ru, board.say(ru, L)])];
    const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const empty = new RegExp(`^(${[...both(board.CARD_FIELDS.done), ...both(board.CARD_FIELDS.proof)].map(esc).join('|')}):\\s*[—-]?\\s*$`);
    lines.push(...c.body.split('\n').filter((l) => !empty.test(l)));
    for (const [k, label] of Object.entries(board.CARD_FIELDS)) {
      if (k === 'done' || k === 'proof' || c.body.split('\n').some((l) => both(label).some((x) => l.startsWith(`${x}:`)))) continue;
      lines.push(`${board.say(label, L)}: —`);
    }
  } else for (const [k, label] of Object.entries(board.CARD_FIELDS)) {
    const v = c.fields[k];
    if (!v && (k === 'done' || k === 'proof')) continue;
    const ls = v ? v.split('\n') : ['—'];
    lines.push(`${board.say(label, L)}: ${ls[0]}`, ...ls.slice(1));
  }
  if (c.depends.length) {
    lines.push(tr(L, 'Зависит от: {v}', { v: c.depends.map((d) => { const x = b.cards.find((y) => y.id === d); return `${d} (${x ? board.say(x.status, L) : tr(L, 'карты нет')})`; }).join(', ') }));
  }
  if (c.human) lines.push(tr(L, 'Человек: {v}', { v: board.say(c.human, L) }));
  lines.push(...checkText(b, c, t));
  // The advisor (t830): a card with advisor: yes is production, money, the irreversible; a long code edit from a ready brief (t831). Without a direct line Sonnet does not call it (spikes\advisor-cmp, the summary file).
  // The advisor tool exists only for claude: codex and other agents get no line, even with a manual advisor: yes.
  const claude = norm(c.agent || 'claude') === 'claude';
  if (board.isYes(c.extra.advisor) && claude) lines.push(lineOf('advisor', {}, t, false, L));
  else if (claude) {
    // The sonnet tier (t1046): the advisor once before delivery. The launch model is from nextOf; without it, the card field or the size.js tier (the prompt command, the window).
    const step = size.stepOf(c);
    const m = norm(model || c.model || (step ? step.model : ''));
    if (m === 'sonnet') lines.push(lineOf('advisorOnce', {}, t, false, L));
  }
  return lines.join('\n');
}

/**
 * The card prompt. Returns parts with labels and the whole text; an error is { error }.
 * opts.board is an already read board; opts.dataDir is the plugin data folder (an own copy of templates); opts.templates is a templates file directly (a probe);
 * opts.model is the model of this launch (a ladder step), for the advisor line.
 * opts.lang (t1428) is the prompt language instead of the board language (the passport lang:): templates of that language, code lines, the language-name placeholder.
 * @param {string} project @param {string} ref
 * @param {{ board?: import('./board').Board, dataDir?: string, templates?: string, model?: string, lang?: string }} [opts]
 */
function build(project, ref, opts = {}) {
  const b0 = opts.board || board.read(project);
  const b = opts.lang !== undefined ? { ...b0, lang: langOf(opts.lang) } : b0;
  const card = b.cards.find((c) => c.id === ref);
  if (!card) return { error: `карты ${ref} нет на доске или файл с ошибкой` };
  /** @type {string[]} */
  const warnings = [];
  /** @type {{ file: string, own: boolean, lang?: string, ownRu?: string }} */
  const tf = opts.templates ? { file: opts.templates, own: false } : templateFile(opts.dataDir, OWN, b.lang);
  { const w = skippedOwn(tf); if (w) warnings.push(w); }
  let t = templates(tf.file);
  // An own copy is unreadable (too big, not a file): the built-in text and a warning: the prompt is assembled anyway.
  // t1428: the built-in one is of the same language; with no translation, Russian.
  if (t.error && tf.own) { const bi = builtinIn(OWN, b.lang); warnings.push(`своя копия ${tf.file}: ${t.error} — взят встроенный текст`); tf.file = bi; tf.own = false; t = templates(bi); }
  if (t.error) warnings.push(t.error);
  // t1417: an own copy is behind the built-in prompt.md: otherwise edits of the built-in one silently do not reach the agent.
  const st = tf.own ? stale(opts.dataDir, path.basename(tf.file)) : null;
  if (st) warnings.push(`своя копия ${st.file}: ${st.reason}`);
  if (!t.error && !t.rules) warnings.push(`в prompt.md нет раздела «## ${RULES}»`);
  let sample = '';
  try { sample = readSmall(path.join(builtinIn(SAMPLES, b.lang), 't12.md'), MAX_TEMPLATES).trim(); } catch (e) { warnings.push(`образец карты не прочитан: ${e instanceof Error ? e.message : e}`); }
  const vars = { ...boardWords(b.lang), 'папка': b.root + path.sep, 'образец': sample, 'карта': card.id, 'язык': langName(b.lang) };
  const pass = passportText(b);
  const kindText = t.kinds[card.kind];
  if (!t.error && !kindText) warnings.push(`в prompt.md нет раздела «## Шаблон: ${card.kind}»`);
  const phase = b.phases.find((f) => f.id === card.phase);
  // t1004: a pattern is neither a decision nor a dead end. An approved one goes as a line of part 5 after the agreements, an unapproved one is not given, and records from the from of an approved one are not given either.
  const pt = patternNotes(opts.dataDir, project, b, warnings);
  const bb = pt.hide.size ? { ...b, decisions: b.decisions.filter((d) => !pt.hide.has(d.id)) } : b;
  // t1433: there is no "Fresh" part: its agreements, closed phase cards and "Inbox" by the same files go into part 5, decisions and dead ends only by selection.
  const fr = fresh(bb, card);
  fr.skipped.push(...pt.skipped);
  const nt = notes(bb, card, fr.shown);
  nt.text = [...fr.pacts, ...pt.lines, nt.text, ...fr.lines].join('\n');
  // Cards with a title like this one, the done ones too: the agent sees what has been done before it starts.
  const like = likeTask(b, card.id);
  if (like) nt.text += `\n${like}`;
  let code = '';
  try { code = orient(project, card, b.lang); } catch (e) { warnings.push(`ориентир в коде не собран: ${e instanceof Error ? e.message : e}`); }
  if (code) nt.text += `\n\n${code}`;
  /** @type {Part[]} */
  const parts = [
    { n: 1, key: 'rules', title: tr(b.lang, 'Общие правила'), note: 'один текст на все проекты', v: {}, text: subst(t.rules, vars) || tr(b.lang, '(общих правил нет)') },
    { n: 2, key: 'passport', title: tr(b.lang, 'Паспорт проекта'), note: `9 разделов, пустых ${pass.empty}`, v: { empty: String(pass.empty) }, text: pass.text },
    { n: 3, key: 'kind', title: tr(b.lang, 'Шаблон вида работы'), note: `шаблон «${card.kind}»`, v: { kind: card.kind }, text: subst(kindText || '', vars) || tr(b.lang, '(шаблона нет)') },
    { n: 4, key: 'card', title: tr(b.lang, 'Карта'), note: `${card.id} · ${phase ? phase.title || phase.id : 'Входящие'}`, v: { id: card.id, phase: phase ? phase.title || phase.id : '' }, text: cardText(b, card, opts.model, t.error ? null : t) },
    { n: 5, key: 'notes', title: tr(b.lang, 'Заметки к задаче'),
      note: `${fr.pacts.length ? `договорённостей ${fr.pacts.length}; ` : ''}${pt.n ? `паттернов ${pt.n}; ` : ''}показано ${nt.n} из ${nt.m}, подбор по словам карты`,
      v: { n: String(nt.n), m: String(nt.m), pn: String(pt.n), an: String(fr.pacts.length) }, text: nt.text },
  ];
  // t1128: an "@path" from a card, records and templates must not become a file attachment in Claude Code.
  for (const p of parts) p.text = defuseAt(p.text);
  const text = parts.map((p) => `## ${p.n}. ${p.title}\n${p.text}`).join('\n\n') + '\n';
  // template is the section "## Template: <kind>" as in the file, without substitutions: the "Open template" button shows it (t604).
  // served (t1008) is the d<N> given in part 5: agreements, approved patterns, decisions and dead ends; s<N> of the shared base are not numbers of this board and are not included.
  const served = [...new Set([...pt.ids, ...fr.shown, ...nt.ids])];
  return { card: card.id, title: card.title, kind: card.kind, parts, text, chars: text.length, warnings, skipped: fr.skipped, served, templates: tf,
    template: { kind: card.kind, text: kindText || '', file: tf.file, own: tf.own } };
}

/**
 * A tab task from template name (compose.md, newcard.md): everything after the first "## " line, with path substitutions.
 * The FORMAT.md and sample paths are absolute, from the plugin folder: the agent reads them itself. An error is { error }.
 * lang (t1429) is the board language for the board-word substitutions: "Compose a roadmap" has no board yet, so the window gives the language; otherwise it comes from the passport.
 * t1428: by it also the task translation (compose.uk.md), FORMAT and the samples of that language, the language-name placeholder.
 * t1602: adopt.md is assembled from its own text and pieces of compose.md (adoptBody), opts.file is the chosen plan file.
 * @param {string} project @param {string} name @param {{ dataDir?: string, lang?: string, file?: string }} opts
 */
function task(project, name, opts) {
  const lang = langOf(board.LANGS.includes(String(opts.lang || '')) ? String(opts.lang) : board.boardLang(project));
  const tf = templateFile(opts.dataDir, name, lang);
  /** @type {string[]} */
  const warnings = [];
  { const w = skippedOwn(tf); if (w) warnings.push(w); }
  /** @type {string | null} */
  let text = '';
  // null means the file has no "## " line, '' means the line exists but nothing follows it (t571: these are different warnings).
  // The first "## " outside a ``` code block (t612): an example with "## " in the explanation above the task does not cut it.
  const read = (/** @type {string} */ f) => { const s = unstamp(readSmall(f, MAX_TEMPLATES)); const h = heads(s); return h.length ? s.split('\n').slice(h[0].at + 1).join('\n').trim() : null; };
  const lack = (/** @type {string | null} */ t) => t === null ? 'нет заголовка «## »' : 'после заголовка «## » пусто';
  try { text = read(tf.file); } catch (e) { if (!tf.own) return fail('tplRead', 'задание не прочитано: {e}', { e: String(e instanceof Error ? e.message : e) }); warnings.push(`своя копия ${tf.file}: ${e instanceof Error ? e.message : e} — взят встроенный текст`); }
  // An own copy is unreadable, has no "## " or nothing after it: the built-in text and a warning, as for card templates.
  if (!text && tf.own) {
    if (!warnings.length) warnings.push(`в своей копии ${tf.file} ${lack(text)} — взят встроенный текст`);
    tf.file = builtinIn(name, lang); tf.own = false;
    try { text = read(tf.file); } catch (e) { return fail('tplRead', 'задание не прочитано: {e}', { e: String(e instanceof Error ? e.message : e) }); }
  }
  if (!text) return text === null ? fail('tplNoHead', 'в {file} нет заголовка «## »: задание пустое', { file: path.basename(tf.file) }) : fail('tplBlank', 'в {file} после заголовка «## » пусто: задание пустое', { file: path.basename(tf.file) });
  /** @type {Record<string, string>} */
  const vars = { ...boardWords(lang), 'проект': project, 'папка': board.root(project) + path.sep, 'формат': builtinIn('FORMAT.md', lang), 'образцы': builtinIn(SAMPLES, lang) + path.sep, 'язык': langName(lang) };
  if (name === ADOPT) {
    // The chosen file: a relative path is from the project folder; if the file is missing, a refusal, not a task with a wrong path.
    const file = String(opts.file || '').replace(/[\r\n]+/g, ' ').trim();
    vars['файл'] = file ? path.resolve(project, file) : '';
    if (file) { let ok = false; try { ok = fs.statSync(vars['файл']).isFile(); } catch { /* no file */ } if (!ok) return fail('planMissing', 'файл плана не найден: {file}', { file: vars['файл'] }); }
    text = adoptBody(text, !!file, opts.dataDir, lang, warnings);
  }
  // The transfer placeholder in compose.md (t1602): where to go if the person agreed to use the plan found.
  if (name === COMPOSE) vars['перенос'] = templateFile(opts.dataDir, ADOPT, lang).file;
  if (name === COMPOSE || name === ADOPT) vars['паттерны'] = patternList(project, warnings, lang);
  // t1025: an own copy was made before t1007: it has no candidates, and the person does not know it.
  { const st = tf.own ? stale(opts.dataDir, path.basename(tf.file)) : null; if (st) warnings.push(`своя копия ${st.file}: ${st.reason}`); }
  if (name === COMPOSE && tf.own && !text.includes('{паттерны}')) warnings.push(`в своей копии ${tf.file} нет {паттерны}: кандидаты в паттерн агенту не попадут — допишите строку «Кандидаты в паттерн …» из встроенного compose.md, шаг 5`);
  const out = subst(text, vars) + '\n';
  return { text: out, chars: out.length, warnings, templates: tf };
}

/**
 * Pieces of the compose.md task for adopt.md (t1602): the rules key is the tab rules, 1, 2, 3, 6 are whole steps, 5.3, 5.4 are items of step 5, the 5.2 fields key is the list of card fields from 5.2.
 * A step is found by the number in its heading (the "Step 1." heading and translations), so one parse serves all languages.
 * A section without a number between steps (compose: "Ready plan", "Kind: …") stays with step 2 only if it stands after its heading.
 * @param {string} text the compose.md task text without the "## " line @returns {Record<string, string>}
 */
function composeParts(text) {
  const lines = text.split('\n');
  const heads3 = lines.map((l, i) => (/^### /.test(l) ? i : -1)).filter((i) => i >= 0);
  const stepAt = (/** @type {string} */ n) => lines.findIndex((l) => new RegExp(`^### +\\S+ +${n}\\.(\\s|$)`).test(l));
  const nextHead = (/** @type {number} */ i) => { const n = heads3.find((h) => h > i); return n === undefined ? lines.length : n; };
  const cut = (/** @type {number} */ a, /** @type {number} */ b) => lines.slice(a, b).join('\n').trim();
  const [s1, s2, s3, s4, s5, s6] = ['1', '2', '3', '4', '5', '6'].map(stepAt);
  /** @type {Record<string, string>} */
  const out = {};
  if (heads3.length && s1 > heads3[0]) out['как'] = cut(heads3[0], s1);
  if (s1 >= 0) out['1'] = cut(s1, nextHead(s1));
  if (s2 >= 0 && s3 > s2) out['2'] = cut(s2, s3);
  if (s3 >= 0) out['3'] = cut(s3, nextHead(s3));
  if (s6 >= 0) out['6'] = cut(s6, lines.length);
  if (s5 >= 0) {
    const end = s6 > s5 ? s6 : lines.length;
    const pt = (/** @type {string} */ n) => { const i = lines.findIndex((l, k) => k > s5 && k < end && l.startsWith(`${n}. `)); return i; };
    const [p2, p3, p4] = ['5.2', '5.3', '5.4'].map(pt);
    if (p2 >= 0 && p3 > p2) out['5.2-поля'] = lines.slice(p2, p3).filter((l) => /^\s+- /.test(l)).join('\n');
    if (p3 >= 0 && p4 > p3) out['5.3'] = cut(p3, p4);
    if (p4 >= 0) out['5.4'] = cut(p4, end);
  }
  return s4 >= 0 ? out : {};
}

/**
 * The adopt.md text assembled for the agent (t1602): the "## Task" section, the choice placeholder is step 0 from "## File chosen" or "## No file", the composition placeholders are pieces of compose.md
 * of the same language and the same copy that "Compose a roadmap" would take. An own copy without a section or a piece gets the built-in text and a warning.
 * @param {string} text the text after the first "## " line of adopt.md @param {boolean} chosen the file is chosen @param {string | undefined} dataDir @param {string} lang @param {string[]} warnings
 */
function adoptBody(text, chosen, dataDir, lang, warnings) {
  const body = (/** @type {string} */ s) => { const h = heads(s); return h.length ? s.split('\n').slice(0, h[0].at).join('\n').trim() : s.trim(); };
  const sec = (/** @type {string} */ s, /** @type {string} */ n) => { const x = heads(s).find((h) => norm(headName(h.head)) === norm(n)); return x ? x.lines.join('\n').trim() : ''; };
  const after = (/** @type {string} */ f) => { const s = unstamp(readSmall(f, MAX_TEMPLATES)); const h = heads(s); return h.length ? s.split('\n').slice(h[0].at + 1).join('\n') : ''; };
  const name = chosen ? ADOPT_FILE : ADOPT_SEARCH;
  let choice = sec(text, name);
  if (!choice) {
    choice = sec(after(builtinIn(ADOPT, lang)), name);
    warnings.push(`в своей копии adopt.md нет раздела «## ${name}» — взят встроенный`);
  }
  const ctf = templateFile(dataDir, COMPOSE, lang);
  { const w = skippedOwn(ctf); if (w) warnings.push(w); }
  /** @type {Record<string, string>} */
  let parts = {};
  try { parts = composeParts(after(ctf.file)); } catch (e) { warnings.push(`своя копия ${ctf.file}: ${e instanceof Error ? e.message : e} — общие шаги из встроенного текста`); }
  /** @type {Record<string, string> | null} */
  let base = null;
  return body(text).replace(/\{выбор\}/g, () => choice).replace(/\{состав:([^{}\n]+)\}/g, (all, k) => {
    if (parts[k]) return parts[k];
    if (!base) base = composeParts(after(builtinIn(COMPOSE, lang)));
    if (ctf.own) warnings.push(`в копии ${ctf.file} не найден кусок «${k}» — взят из встроенного текста`);
    return base[k] || all;
  });
}

/** How many pattern candidates the "Compose a roadmap" task lists: on a big board the list does not swell the task (t1007). */
const COMPOSE_PATTERNS = 10;
/**
 * The patterns placeholder in compose.md (t1007): pattern candidates by the board (patterns.candidates, threshold PATTERN_MIN), a line per candidate.
 * The program counts, not an agent by eye. If the board is unreadable, a warning and "not counted". lang (t1428) is the task language.
 * @param {string} project @param {string[]} warnings @param {string} [lang]
 */
function patternList(project, warnings, lang = '') {
  /** @type {import('./board').Board} */
  let b;
  try { b = board.read(project); } catch (e) { warnings.push(`кандидаты в паттерн не посчитаны: ${e instanceof Error ? e.message : e}`); return tr(lang, 'не посчитаны — доска не прочитана.'); }
  if (!b.exists) return tr(lang, 'кандидатов нет — доски ещё нет.');
  if (b.errors.length) warnings.push(`кандидаты в паттерн: файлов доски с ошибкой ${b.errors.length}, их записи не учтены`);
  const c = require('./patterns').candidates(b);
  if (!c.length) return tr(lang, 'кандидатов нет.');
  const how = { alike: tr(lang, 'похожи'), error: tr(lang, 'один «Текст ошибки:»') };
  // t1024: candidates overlap (plan t845: d136 is in the "star" of d77 and the center of its own): a mark on both sides, the person chooses.
  const cross = (/** @type {import('./patterns').Candidate} */ x) => c.filter((y) => y !== x).map((y) => {
    if (y.members.includes(x.id)) return tr(lang, '{x} входит и в кандидата {y}', { x: x.id, y: y.id });
    if (x.members.includes(y.id)) return tr(lang, '{y} — центр своего кандидата', { y: y.id });
    const both = x.members.filter((m) => y.members.includes(m));
    return both.length ? tr(lang, '{v} — и в кандидате {y}', { v: both.join(', '), y: y.id }) : '';
  }).filter(Boolean);
  const lines = c.slice(0, COMPOSE_PATTERNS).map((x) => `- ${tr(lang, '{id} — находок одной причины {n}: {v}', { id: x.id, n: x.n, v: [x.id, ...x.members].join(', ') })}`
    + `${x.repeats.length ? tr(lang, '; повторы в картах {v}', { v: x.repeats.join(', ') }) : ''}${x.by.length ? ` (${x.by.map((k) => how[k]).join(', ')})` : ''}`
    + `${cross(x).length ? tr(lang, '; пересекается: {v} — один паттерн или два, решает человек', { v: cross(x).join('; ') }) : ''}`);
  if (c.length > COMPOSE_PATTERNS) lines.push(`- ${tr(lang, 'ещё кандидатов: {n} — программа покажет их, когда эти соберут в паттерны.', { n: c.length - COMPOSE_PATTERNS })}`);
  return `\n${lines.join('\n')}`;
}

/** The "Compose a roadmap" task (t519) from compose.md. @param {string} project @param {{ dataDir?: string, lang?: string }} [opts] */
const compose = (project, opts = {}) => task(project, COMPOSE, opts);
/** The "New card" task (t818) from newcard.md: the board exists, the agent creates one card. @param {string} project @param {{ dataDir?: string }} [opts] */
const newcard = (project, opts = {}) => task(project, NEWCARD, opts);
/** The "Use an existing plan" task (t1602) from adopt.md: if the file is given, there is no search; if not, the model looks for a plan itself. @param {string} project @param {{ dataDir?: string, lang?: string, file?: string }} [opts] */
const adopt = (project, opts = {}) => task(project, ADOPT, opts);

/** The advisor lines of the built-in prompt.md (t830, t1046): probes look for them in the prompt. The build takes a line from its own templates (lineOf). */
const ADVISOR_LINE = lineOf('advisor', {});
const ADVISOR_ONCE = lineOf('advisorOnce', {});

module.exports = { orient, warmMap, fail, TEMPLATES, defuseAt, langOf, langName, nameIn, builtinIn, tr, SAY, LINES, ADVISOR_LINE, ADVISOR_ONCE, line, templates, templateFile, stale, staleAll, paths, shared, fresh, pick, search, wrongNotes, noteLine, listLine, alikeNotes, alikeNotesSliced, alikePattern, mergeTitle, notes, build, compose, newcard, adopt };
