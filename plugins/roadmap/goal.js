// @ts-check
// Roadmap: the goal of a project, <project>\.kermach\goals\g<N>.md: what is to come out of the project, what must not be sacrificed,
// what is not done, and the conditions: each has a number, a way to check it and a state. The format is in FORMAT.md, the samples
// are samples-goals\. Reading, line-by-line edits and the answer of `kermach roadmap goal`; without Electron, like board.js.
//   One goal is in force. Two of them are an error, and then none is: the program does not choose silently. The same when the file of
//   another goal is not read: it may be the one in force.
//   No condition is lost: an edit changes the lines of its own field, a condition is not deleted but dropped with a reason, and the
//   edited text is read again before it is written. The processes of the program write one after another, under a lock.
//   What does not follow the format gives a remark, and a condition whose state is not clear counts as open, never as done.
//   Headings, labels and words are read in any board language, so a change of the board language does not rewrite the goals.
//   A card names the conditions it brings closer with the key goal; `links` says for `kermach roadmap check` what does not fit.
//   The command of a condition is only text here: nothing is run.
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const board = require('./board.js');
const own = require('./own-files.js');
const { atDash } = require('./head-keys.js');

const NAME_RE = /^g(\d{1,6})\.md$/;
/** The file of a goal by its name, a capital letter too: on Windows it takes the name of the right one. */
const FILE_RE = /^g(\d{1,6})\.md$/i;
const ID_RE = /^g\d{1,6}$/;
/** The last number that a name and a condition can have. */
const LAST = 999999;
const STATUS = ['действует', 'закрыта'];
const BY = ['программа', 'человек'];
const STATE = ['открыто', 'выполнено', 'снято'];
/** The sections of a goal: key → the "## …" heading; conditions are a list, the others are text. */
const SECTIONS = { result: 'Результат', keep: 'Чем нельзя жертвовать', avoid: 'Чего не делаем', conditions: 'Условия' };
/** The labels under a condition. */
const LABELS = { check: 'Проверка', state: 'Состояние' };
const HEAD = ['id', 'status', 'created', 'closed'];
/** What the program writes in a goal and in one condition; any other name is refused, not passed by. */
const GOAL_KEYS = ['title', 'status', 'result', 'keep', 'avoid', 'conditions'];
const CONDITION_KEYS = ['id', 'text', 'by', 'run', 'look', 'state', 'day', 'why'];
/** "- c1: text". The letter may be the Cyrillic one: it looks the same and is typed without a change of the keyboard. */
const CONDITION_RE = /^(\s*[-*]\s+[cс](\d{1,6})\s*:)([\s\S]*)$/i;
/**
 * The number of a condition at the start of a line: "c2. text", "• c2: text", "### c2", "condition (2)". Any signs may stand before it.
 * A number apart from the Latin letter is a number still. After the Cyrillic one, which is also a word, it needs a sign behind it:
 * "с 2 января" and "с 2 — 5 января" are plain Russian text.
 */
const START_RE = /^[^\p{L}\p{N}]*(?:(?:условие|умова|condition|bedingung)[^\p{L}\p{N}]*(?:(?:номер|number|nummer|n[or]?)[^\p{L}\p{N}]*)?(?:[cс][^\p{L}\p{N}]*)?|c[^\p{L}\p{N}:+/\\]*|с(?:[^\p{L}\p{N}\s:+/\\][^\p{L}\p{N}]*)?|с\s+[([«"“„*_]+|с\s+(?=\d+(?:\s*[:.)](?!\d)|\s+\p{Pd}+\s+(?!\d))))(\d+)(?![\p{L}\p{N}])/iu;
/** What may stand before that number, one at a time: "1.", "[x]", "[in work]", "(a)", "b)". */
const MARK_RE = /^[^\p{L}\p{N}]*?(?:\p{N}+(?=[^\p{L}\p{N}])|[[({<][^\])}>]{1,30}[\])}>]|\p{L}{1,2}[)\]])/u;
/** One word before a number with a colon: "v c2: text", "todo: c2: text". Without the colon it is a mention: "see c2". */
const WORD_RE = /^[^\p{L}\p{N}]*\p{L}+[^\p{L}\p{N}]+[cс](\d+)[^\p{L}\p{N}\s:]*\s*:/iu;
/** An item of a list without the number of a condition: a mark, a dash, an arrow, "[ ]", "2.", "b)" or "second condition:". */
const ITEM_RE = /^\s*(?:[-*+]\s|-\p{L}|(?:(?!-)\p{Pd}|[\u2190-\u21FF\u2212\u27F0-\u27FF\u2900-\u297F])(?:\s|\p{L})|[•‣⁃∙·⋅⦁]|[›»]\s|(?![№°©®™])\p{So}|\[.{0,2}\]\s|\d\uFE0F?\u20E3|\(?\p{L}\)\s)|^[^\p{L}\p{N}]*(?:\d+\s*[.):](?!\d)|(?:\p{N}+[^\p{L}\p{N}]+)?(?:\p{L}+\s+)?(?:условие|умова|condition|bedingung)\s*:)/iu;
/** A table, a quote, a comment, a fence without a pair: never the rest of a text above. */
const APART_RE = /^\s*(?:\||>|<!--|```)/;
/** The lock of the writes, a hidden file in the folder of goals. */
const LOCK = '.goals.lock';

/**
 * by: "программа" with the command `run` in one line, or "человек" with what to look at, or '' when it is not clear.
 * state: a word of STATE; day and why (what confirmed it or why it was dropped) stand beside "выполнено" and "снято".
 * @typedef {{ id: string, text: string, by: string, run: string, look: string, state: string, day: string, why: string }} Condition
 * @typedef {{ id: string, num: number, file: string, title: string, status: string, created: string, closed: string,
 *   result: string, keep: string, avoid: string, conditions: Condition[], unread: number, extra: Record<string, string> }} Goal
 * Status, by and state are always Russian words, as in Board. unread: how many lines look like a condition but are not read as one.
 * @typedef {{ file: string, reason: string }} Problem
 * @typedef {{ dir: string, lang: string, goals: Goal[], active: Goal | null, errors: Problem[], warnings: Problem[] }} Goals
 * @typedef {{ start: number, end: number, vals: string[], below: string[] }} Part the lines of one field of a condition, end is the first
 *   line after it; below: the lines right under them that are not read and that an edit does not touch
 * @typedef {{ num: number, start: number, end: number, text: Part, check: Part | null, state: Part | null }} Item
 * @typedef {{ p: any, at: Record<string, { start: number, end: number }>, items: Item[], last: number }} Places where the fields stand in
 *   the file; last is the largest number of a condition there, also of one that is not read as a condition
 */

/** What this module says itself: ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  wrongName: ['неверное имя: допустимы только g<N>.md', 'неправильне ім\'я: допустимі лише g<N>.md', 'wrong name: only g<N>.md is allowed', 'falscher Name: erlaubt ist nur g<N>.md'],
  capital: ['имя с большой буквы: переименуйте файл в {v}', 'ім\'я з великої літери: перейменуйте файл на {v}', 'the name has a capital letter: rename the file to {v}', 'der Name hat einen Großbuchstaben: die Datei in {v} umbenennen'],
  isFolder: ['это папка, а не файл цели', 'це папка, а не файл цілі', 'this is a folder, not the file of a goal', 'das ist ein Ordner, keine Zieldatei'],
  isLink: [
    'это ссылка, а не файл цели: положите сюда сам файл',
    'це посилання, а не файл цілі: покладіть сюди сам файл',
    'this is a link, not the file of a goal: put the file itself here',
    'das ist eine Verknüpfung, keine Zieldatei: die Datei selbst hier ablegen'],
  sameNumber: ['два файла с номером {id}: {list}', 'два файли з номером {id}: {list}', 'two files with the number {id}: {list}', 'zwei Dateien mit der Nummer {id}: {list}'],
  twoActive: [
    'действующих целей больше одной: {list} — оставьте одну, у остальных status: {closed}',
    'активних цілей більше однієї: {list} — залиште одну, в інших status: {closed}',
    'more than one active goal: {list} — keep one, give the others status: {closed}',
    'mehr als ein aktives Ziel: {list} — eines behalten, bei den anderen status: {closed}'],
  sectionTwice: ['раздел «{v}» стоит дважды', 'розділ «{v}» стоїть двічі', 'the section "{v}" stands twice', 'der Abschnitt „{v}“ steht doppelt'],
  numberTwice: ['номер условия {id} стоит дважды', 'номер умови {id} стоїть двічі', 'the condition number {id} stands twice', 'die Bedingungsnummer {id} steht doppelt'],
  noTitle: ['нет заголовка «# …»', 'немає заголовка «# …»', 'no "# …" title', 'keine Überschrift „# …“'],
  noResult: ['раздел «{v}» пуст', 'розділ «{v}» порожній', 'the section "{v}" is empty', 'der Abschnitt „{v}“ ist leer'],
  noConditions: ['нет ни одного условия в разделе «{v}»', 'немає жодної умови в розділі «{v}»', 'no conditions in the section "{v}"', 'keine Bedingung im Abschnitt „{v}“'],
  loose: [
    '«{l}» — нужно «- c<номер>: текст», условием эта строка не считается; если это продолжение, допишите её в строку выше',
    '«{l}» — потрібно «- c<номер>: текст», умовою цей рядок не вважається; якщо це продовження, допишіть його до рядка вище',
    '"{l}" — needs "- c<number>: text", this line is not a condition; if it continues the line above, join them',
    '„{l}“ — nötig ist „- c<Nummer>: Text“, diese Zeile zählt nicht als Bedingung; gehört sie zur Zeile darüber, dort anfügen'],
  inCode: [
    '«{l}» стоит в блоке кода ``` — условием не считается',
    '«{l}» стоїть у блоці коду ``` — умовою не вважається',
    '"{l}" is inside a ``` code block — it is not a condition',
    '„{l}“ steht in einem ```-Codeblock — zählt nicht als Bedingung'],
  away: [
    '«{l}» стоит под заголовком «{v}», а не в разделе «{s}» — условием не считается',
    '«{l}» стоїть під заголовком «{v}», а не в розділі «{s}» — умовою не вважається',
    '"{l}" is under the heading "{v}", not in the section "{s}" — it is not a condition',
    '„{l}“ steht unter der Überschrift „{v}“, nicht im Abschnitt „{s}“ — zählt nicht als Bedingung'],
  below: [
    '{id}: строка «{l}» не читается; если это продолжение, допишите её в строку выше',
    '{id}: рядок «{l}» не читається; якщо це продовження, допишіть його до рядка вище',
    '{id}: the line "{l}" is not read; if it continues the line above, join them',
    '{id}: die Zeile „{l}“ wird nicht gelesen; gehört sie zur Zeile darüber, dort anfügen'],
  labelTwice: ['{id}: строка «{v}» стоит дважды, действует первая', '{id}: рядок «{v}» стоїть двічі, діє перший', '{id}: the line "{v}" stands twice, the first one counts', '{id}: die Zeile „{v}“ steht doppelt, die erste gilt'],
  noText: ['{id}: нет текста условия', '{id}: немає тексту умови', '{id}: the condition has no text', '{id}: die Bedingung hat keinen Text'],
  noCheck: ['{id}: нет строки «{v}» — непонятно, как проверить', '{id}: немає рядка «{v}» — незрозуміло, як перевірити', '{id}: no line "{v}" — it is not clear how to check it', '{id}: keine Zeile „{v}“ — unklar, wie zu prüfen ist'],
  badCheck: ['{id}: {k} «{v}» — допустимы {list}', '{id}: {k} «{v}» — допустимі {list}', '{id}: {k} "{v}" — allowed are {list}', '{id}: {k} „{v}“ — erlaubt sind {list}'],
  noCommand: ['{id}: нет команды после «{v} —»', '{id}: немає команди після «{v} —»', '{id}: no command after "{v} —"', '{id}: kein Befehl nach „{v} —“'],
  longCommand: ['{id}: команда — одна строка, строки ниже не читаются', '{id}: команда — один рядок, рядки нижче не читаються', '{id}: a command is one line, the lines below are not read', '{id}: ein Befehl ist eine Zeile, die Zeilen darunter werden nicht gelesen'],
  noState: ['{id}: нет строки «{v}»', '{id}: немає рядка «{v}»', '{id}: no line "{v}"', '{id}: keine Zeile „{v}“'],
  badState: ['{id}: «{v}» — допустимы {list}', '{id}: «{v}» — допустимі {list}', '{id}: "{v}" — allowed are {list}', '{id}: „{v}“ — erlaubt sind {list}'],
  badDay: ['{id}: «{v}» — нужна дата ГГГГ-ММ-ДД', '{id}: «{v}» — потрібна дата РРРР-ММ-ДД', '{id}: "{v}" — needs a date YYYY-MM-DD', '{id}: „{v}“ — nötig ist ein Datum JJJJ-MM-TT'],
  noReason: ['{id}: «{v}» без причины — допишите её после тире', '{id}: «{v}» без причини — допишіть її після тире', '{id}: "{v}" without a reason — add it after a dash', '{id}: „{v}“ ohne Grund — nach einem Gedankenstrich ergänzen'],
  noProof: [
    '{id}: «{v}» — не сказано, чем подтверждено, допишите после тире',
    '{id}: «{v}» — не сказано, чим підтверджено, допишіть після тире',
    '{id}: "{v}" — it is not said what confirms it, add it after a dash',
    '{id}: „{v}“ — es fehlt, wodurch es bestätigt ist, nach einem Gedankenstrich ergänzen'],
  stillOpen: ['; считается открытым', '; вважається відкритою', '; counts as open', '; zählt als offen'],
  // What the disk does not give.
  noProject: ['нет папки проекта {v}', 'немає папки проєкту {v}', 'there is no project folder {v}', 'es gibt keinen Projektordner {v}'],
  notFolder: ['на месте папки целей лежит файл', 'на місці папки цілей лежить файл', 'there is a file in the place of the folder of goals', 'an der Stelle des Ordners der Ziele liegt eine Datei'],
  large: ['файл больше {n} КБ — не читается', 'файл більший за {n} КБ — не читається', 'the file is larger than {n} KB and is not read', 'die Datei ist größer als {n} KB und wird nicht gelesen'],
  outside: ['папка целей ведёт за пределы проекта', 'папка цілей веде за межі проєкту', 'the folder of goals leads out of the project', 'der Ordner der Ziele führt aus dem Projekt hinaus'],
  system: ['система не дала доступ: {v}', 'система не дала доступу: {v}', 'the system gave no access: {v}', 'das System gab keinen Zugriff: {v}'],
  // Refusals of a write.
  tooLarge: [
    'не записано: файл стал бы больше {n} КБ, и программа не смогла бы его прочитать',
    'не записано: файл став би більшим за {n} КБ, і програма не змогла б його прочитати',
    'not written: the file would be larger than {n} KB, and the program could not read it',
    'nicht geschrieben: die Datei wäre größer als {n} KB, und das Programm könnte sie nicht lesen'],
  changed: [
    'файл меняют прямо сейчас: правка не записана, повторите её',
    'файл змінюють просто зараз: правку не записано, повторіть її',
    'the file was changed during the write: the edit is not written, repeat it',
    'die Datei wurde während des Schreibens geändert: die Änderung ist nicht geschrieben, bitte wiederholen'],
  held: [
    'цели сейчас правит другой процесс программы — повторите через несколько секунд',
    'цілі зараз править інший процес програми — повторіть за кілька секунд',
    'another process of the program is editing the goals now — repeat in a few seconds',
    'ein anderer Prozess des Programms ändert gerade die Ziele — in einigen Sekunden wiederholen'],
  notWritten: [
    'файл {v} не записан: возможно, его держит другая программа',
    'файл {v} не записано: можливо, його тримає інша програма',
    'the file {v} is not written: another program may be holding it',
    'die Datei {v} wurde nicht geschrieben: vielleicht hält sie ein anderes Programm'],
  badId: ['неверный номер цели «{v}»: нужно g<N>', 'неправильний номер цілі «{v}»: потрібно g<N>', 'wrong goal number "{v}": needs g<N>', 'falsche Zielnummer „{v}“: nötig ist g<N>'],
  noGoal: ['цели {id} нет', 'цілі {id} немає', 'there is no goal {id}', 'das Ziel {id} gibt es nicht'],
  notRead: ['Файл цели {id} не прочитан', 'Файл цілі {id} не прочитано', 'The file of the goal {id} is not read', 'Die Datei des Ziels {id} wurde nicht gelesen'],
  noNumbers: [
    'после {id} номеров больше нет: в номере не больше шести цифр',
    'після {id} номерів більше немає: у номері не більше ніж шість цифр',
    'there are no numbers after {id}: a number has six digits at most',
    'nach {id} gibt es keine Nummern mehr: eine Nummer hat höchstens sechs Ziffern'],
  busy: ['уже действует {list}: сначала закройте её', 'уже діє {list}: спершу закрийте її', '{list} is active already: close it first', '{list} ist schon aktiv: zuerst schließen'],
  broken: [
    '{file} не прочитан, а в нём может быть действующая цель; сначала исправьте его: {reason}',
    '{file} не прочитано, а в ньому може бути активна ціль; спершу виправте його: {reason}',
    '{file} is not read, and the active goal may be in it; correct it first: {reason}',
    '{file} wurde nicht gelesen, darin kann das aktive Ziel stehen; zuerst korrigieren: {reason}'],
  unknownKey: ['поля «{v}» у цели нет', 'поля «{v}» у цілі немає', 'a goal has no field "{v}"', 'ein Ziel hat kein Feld „{v}“'],
  needed: ['нужно заполнить: {v}', 'потрібно заповнити: {v}', 'must be filled in: {v}', 'muss ausgefüllt sein: {v}'],
  oneLine: ['{v} — одна строка', '{v} — один рядок', '{v} is one line', '{v} ist eine Zeile'],
  heading: ['{v}: строка вне блока кода читалась бы как заголовок', '{v}: рядок поза блоком коду читався б як заголовок', '{v}: a line outside a code block would be read as a heading', '{v}: eine Zeile außerhalb eines Codeblocks würde als Überschrift gelesen'],
  fence: ['{v}: блок кода ``` не закрыт', '{v}: блок коду ``` не закрито', '{v}: a ``` code block is not closed', '{v}: ein ```-Codeblock ist nicht geschlossen'],
  noCondition: ['условия {id} нет', 'умови {id} немає', 'there is no condition {id}', 'die Bedingung {id} gibt es nicht'],
  notList: ['условия — список', 'умови — список', 'the conditions are a list', 'die Bedingungen sind eine Liste'],
  foreign: ['{id}: поле {k} не для проверки «{v}»', '{id}: поле {k} не для перевірки «{v}»', '{id}: the field {k} is not for the check "{v}"', '{id}: das Feld {k} passt nicht zur Prüfung „{v}“'],
  differs: [
    'правка не записана: после неё файл читался бы иначе, чем вы задали. Проверьте блоки кода ``` в файле',
    'правку не записано: після неї файл читався б інакше, ніж ви задали. Перевірте блоки коду ``` у файлі',
    'the edit is not written: after it the file would read differently from what was asked. Check the ``` code blocks in the file',
    'die Änderung wurde nicht geschrieben: danach würde die Datei anders gelesen als gewünscht. Die ```-Codeblöcke in der Datei prüfen'],
  // The answer of the command.
  badArgs: [
    'roadmap goal: нужен не больше чем один номер цели, например kermach roadmap goal g1. Справка — kermach roadmap --help',
    'roadmap goal: потрібен не більше ніж один номер цілі, наприклад kermach roadmap goal g1. Довідка — kermach roadmap --help',
    'roadmap goal: no more than one goal number is needed, for example kermach roadmap goal g1. Help — kermach roadmap --help',
    'roadmap goal: höchstens eine Zielnummer ist nötig, zum Beispiel kermach roadmap goal g1. Hilfe — kermach roadmap --help'],
  none: ['Действующей цели нет. Цели проекта — файлы g<N>.md в {dir}', 'Активної цілі немає. Цілі проєкту — файли g<N>.md у {dir}', 'No active goal. The goals of a project are the files g<N>.md in {dir}', 'Kein aktives Ziel. Die Ziele eines Projekts sind die Dateien g<N>.md in {dir}'],
  unclear: [
    'Какая цель действует, непонятно: сначала исправьте файлы целей в {dir}',
    'Яка ціль діє, незрозуміло: спершу виправте файли цілей у {dir}',
    'It is not clear which goal is active: first correct the goal files in {dir}',
    'Welches Ziel aktiv ist, ist unklar: zuerst die Zieldateien in {dir} korrigieren'],
  file: ['Файл: {v}', 'Файл: {v}', 'File: {v}', 'Datei: {v}'],
  score: ['Условия: выполнено {done} из {of}, снято {dropped}', 'Умови: виконано {done} з {of}, знято {dropped}', 'Conditions: {done} of {of} done, {dropped} dropped', 'Bedingungen: {done} von {of} erfüllt, {dropped} gestrichen'],
  scoreUnread: [
    '; похожи на условия, но не прочитаны: {unread}',
    '; схожі на умови, але не прочитані: {unread}',
    '; look like conditions but are not read: {unread}',
    '; sehen aus wie Bedingungen, sind aber nicht gelesen: {unread}'],
  remarks: ['Замечания:', 'Зауваження:', 'Remarks:', 'Hinweise:'],
  others: ['Другие цели: {list}', 'Інші цілі: {list}', 'Other goals: {list}', 'Weitere Ziele: {list}'],
  // The keys goal of the cards, for `kermach roadmap check`.
  linkErrors: ['Цель проекта — ошибки в ключах goal:', 'Ціль проєкту — помилки в ключах goal:', 'Project goal — errors in the goal keys:', 'Projektziel — Fehler in den goal-Schlüsseln:'],
  linkFirst: [
    'Проверка роадмапа: ошибок в ключах goal — {n}, они ниже. Волну они не останавливают.',
    'Перевірка роадмапу: помилок у ключах goal — {n}, вони нижче. Хвилю вони не зупиняють.',
    'Roadmap check: errors in the goal keys — {n}, they are below. They do not stop a wave.',
    'Roadmap-Prüfung: Fehler in den goal-Schlüsseln — {n}, sie stehen unten. Eine Welle halten sie nicht auf.'],
  linkCard: [
    '{file}: карта не прочитана, её ключ goal не проверен — {reason}',
    '{file}: картку не прочитано, її ключ goal не перевірено — {reason}',
    '{file}: the card is not read, its goal key is not checked — {reason}',
    '{file}: die Karte wurde nicht gelesen, ihr goal-Schlüssel ist nicht geprüft — {reason}'],
  linkNotes: ['Цель проекта — замечания:', 'Ціль проєкту — зауваження:', 'Project goal — remarks:', 'Projektziel — Hinweise:'],
  linkMissing: ['goal: {list} — такого условия в цели {id} нет', 'goal: {list} — такої умови в цілі {id} немає', 'goal: {list} — goal {id} has no such condition', 'goal: {list} — im Ziel {id} gibt es diese Bedingung nicht'],
  linkNoGoal: ['goal: {list} — действующей цели нет', 'goal: {list} — активної цілі немає', 'goal: {list} — there is no active goal', 'goal: {list} — es gibt kein aktives Ziel'],
  linkDropped: ['goal: {list} — условие снято', 'goal: {list} — умову знято', 'goal: {list} — the condition is dropped', 'goal: {list} — die Bedingung ist gestrichen'],
  linkUnread: [
    'цель не прочитана — ссылки на условия не проверены (kermach roadmap goal)',
    'ціль не прочитано — посилання на умови не перевірено (kermach roadmap goal)',
    'the goal is not read, so the links to conditions are not checked (kermach roadmap goal)',
    'das Ziel wurde nicht gelesen, die Verweise auf Bedingungen sind nicht geprüft (kermach roadmap goal)'],
  bare: ['{id}: ни одна карта не называет это условие — {v}', '{id}: жодна картка не називає цю умову — {v}', '{id}: no card names this condition — {v}', '{id}: keine Karte nennt diese Bedingung — {v}'],
  bareOld: [
    '{id}: это условие называют только готовые карты, и по датам не видно, что они закрыты под эту цель: {list} — {v}',
    '{id}: цю умову називають лише готові картки, і з дат не видно, що їх закрито під цю ціль: {list} — {v}',
    '{id}: only done cards name this condition, and their dates do not show that they were closed for this goal: {list} — {v}',
    '{id}: nur fertige Karten nennen diese Bedingung, und ihre Daten zeigen nicht, dass sie für dieses Ziel geschlossen wurden: {list} — {v}'],
  bareApart: ['; непрочитанные карты не в счёт', '; непрочитані картки не враховано', '; cards that are not read do not count', '; nicht gelesene Karten zählen nicht mit'],
};

/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, string | number>} [vars] */
function text(key, lang, vars = {}) {
  const t = TEXT[key][Math.max(0, board.LANGS.indexOf(lang))];
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m));
}
/** A refusal in the board language. @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, string | number>} [vars] */
const refuse = (key, lang, vars) => new Error(text(key, lang, vars));
/** The words of a list in the board language. @param {string[]} of @param {string} lang */
const words = (of, lang) => of.map((w) => board.say(w, lang)).join(', ');
/** The key whose Russian name is a word of any language, or ''. @param {Record<string, string>} names @param {string} v */
const keyOf = (names, v) => { const w = board.word(Object.values(names), v); return Object.keys(names).find((k) => names[k] === w) || ''; };
/** A section text: a dash is empty. @param {string[]} lines */
const sectionText = (lines) => { const v = board.edges(lines.join('\n')); return board.blank(v) ? v : ''; };
/** A line in a remark. @param {string} l */
const short = (l) => { const s = l.trim(); return s.length > 60 ? `${s.slice(0, 60)}…` : s; };

/** The width of the indent of a line; a tab is four spaces. @param {string} l */
const indent = (l) => (/^\s*/.exec(l) || [''])[0].replace(/\t/g, '    ').length;
/** The digits of the number of a condition at the start of a line, or ''; with `word` also behind one word. @param {string} line @param {boolean} [word] */
function startOf(line, word = false) {
  for (let l = line; ;) {
    const m = START_RE.exec(l) || (word && WORD_RE.exec(l));
    if (m) return m[1];
    const mark = MARK_RE.exec(l);
    if (!mark) return '';
    l = l.slice(mark[0].length);
  }
}
/** The number of a condition that a line starts with, or 0; one that a condition cannot have is not taken. @param {string} l */
const numberOf = (l) => { const n = Number(startOf(l, true)); return n > LAST ? 0 : n; };
/** The number after the last given one. @param {string} letter @param {number} last @param {string} lang */
function nextId(letter, last, lang) {
  if (last >= LAST) throw refuse('noNumbers', lang, { id: `${letter}${last}` });
  return `${letter}${last + 1}`;
}

/** "word — the rest": the first dash parts them, a hyphen only with spaces around it. @param {string} v */
function halves(v) {
  const d = atDash(v, /-+|[—–]+/g);
  return d ? { word: d.before, rest: board.blank(d.after) } : { word: v, rest: '' };
}

/** The sections of a goal; the first one that stands twice is in twice. Headings inside a code block are text. @param {any} p @param {boolean[]} code */
function sectionsOf(p, code) {
  /** @type {Record<string, { start: number, end: number }>} */
  const at = {};
  let twice = '';
  for (let i = p.headEnd; i < p.lines.length; i++) {
    if (code[i] || !/^##\s/.test(p.lines[i])) continue;
    const key = keyOf(SECTIONS, p.lines[i].slice(2).trim().replace(/^\d+[.)]\s*/, '').replace(/:$/, ''));
    if (!key) continue;
    if (at[key]) { twice = twice || key; continue; }
    let end = i + 1;
    const inside = (/** @type {string} */ l) => !/^#{1,2}\s/.test(l) || (key === 'conditions' && !!startOf(l));
    while (end < p.lines.length && (code[end] || inside(p.lines[end]))) end++;
    at[key] = { start: i, end };
  }
  return { at, twice };
}

/**
 * The label of a line under a condition; it may be a sub-item: "- Проверка: …", and in bold: "**Проверка:** …" or "**Проверка**: …".
 * head is the line up to its value: an edit keeps it as it is.
 * @param {string} line
 */
function labelOf(line) {
  const i = line.indexOf(':');
  if (i < 1) return null;
  let name = line.slice(0, i).trim().replace(/^[-*]\s+/, '');
  let end = i + 1;
  const bold = name.slice(0, 2);
  if (bold === '**' || bold === '__') {
    name = name.slice(2);
    // The closing mark stands before the colon or right after it; a line that is bold as a whole is not a label.
    if (name.endsWith(bold)) name = name.slice(0, -2);
    else if (line.startsWith(bold, end)) end += 2;
    else return null;
  }
  const key = keyOf(LABELS, name.trim());
  return key ? { key: /** @type {'check' | 'state'} */ (key), rest: line.slice(end).trim(), head: line.slice(0, end) } : null;
}

/**
 * The conditions of the section as lines. The text of a condition and what a person looks at go on over the next lines up to an empty line,
 * a label or a line of another kind. A command and a state are one line. Any other line below is not of the field: it is named, and an
 * edit leaves it where it is. A line that looks like the start of a condition is never of the one above, nor are the lines below it.
 * A second check or state shows such a line too, whatever it looks like: it is the plain line above them.
 * After an empty line there is free text: a label there is not of the condition.
 * @param {any} p @param {boolean[]} code @param {{ start: number, end: number }} s @param {string} lang
 * @returns {{ items: Item[], warn: string[], unread: number }} unread: the lines that may be conditions, without the sub-items of one
 */
function itemsOf(p, code, s, lang) {
  /** @type {Item[]} */
  const items = [];
  /** @type {string[]} */
  const warn = [];
  /** @type {Item | null} */
  let cur = null;
  /** @type {Part | null} */
  let part = null;
  let more = false; // the part goes on over the next lines
  let nested = Infinity; // the indent of a sub-item of the condition: deeper lines are of the sub-item
  let unread = 0;
  let list = Infinity; // the indent of the list: a deeper item is a sub-item
  let was = { warn: 0, unread: 0 }; // before the current condition
  let plain = -1; // the last line of plain text under it, and the labels below that line
  /** @type {string[]} */
  let after = [];
  /** @type {Set<number>} */
  const heads = new Set(); // plain lines that have a check and a state of their own
  // A line right under a condition stays with it when a new condition is added below.
  const keep = (/** @type {number} */ i) => { if (cur && cur.end === i) cur.end = i + 1; };
  for (let i = s.start + 1; i < s.end; i++) {
    const line = p.lines[i];
    const m = CONDITION_RE.exec(line);
    const start = heads.has(i) || !!startOf(line, true);
    if (code[i]) { if (m || start) { warn.push(text('inCode', lang, { l: short(line) })); unread++; } part = null; keep(i); continue; }
    if (!line.trim()) { cur = part = null; continue; }
    if (m) {
      part = { start: i, end: i + 1, vals: [m[3].trim()], below: [] };
      more = true;
      nested = Infinity;
      list = indent(line);
      cur = { num: Number(m[2]), start: i, end: i + 1, text: part, check: null, state: null };
      items.push(cur);
      was = { warn: warn.length, unread };
      plain = -1;
      continue;
    }
    const l = cur && indent(line) <= nested && labelOf(line);
    if (cur && l) {
      if (cur[l.key] && plain >= 0 && !after.includes(l.key)) {
        // The condition is read once more, now up to that line.
        heads.add(plain);
        items.pop();
        warn.length = was.warn;
        ({ unread } = was);
        i = cur.start - 1;
        continue;
      }
      after.push(l.key);
      cur.end = i + 1;
      if (cur[l.key]) { warn.push(text('labelTwice', lang, { id: `c${cur.num}`, v: board.say(LABELS[l.key], lang) })); part = null; continue; }
      part = cur[l.key] = { start: i, end: i + 1, vals: [l.rest], below: [] };
      more = l.key === 'check' && board.word(BY, halves(l.rest).word) === BY[1];
      continue;
    }
    if (start || ITEM_RE.test(line)) {
      const sub = cur && !start && indent(line) > indent(p.lines[cur.start]);
      warn.push(sub && cur ? text('below', lang, { id: `c${cur.num}`, l: short(line) }) : text('loose', lang, { l: short(line) }));
      if (start || indent(line) <= list) unread++;
      part = null;
      plain = -1;
      // A sub-item is of its condition. Otherwise the lines below belong to this item, not to the condition above it.
      if (sub) { nested = Math.min(nested, indent(line)); keep(i); } else cur = null;
      continue;
    }
    if (/^#|^\s+#+\s/.test(line)) { cur = part = null; continue; }
    keep(i);
    // A line deeper than a sub-item is of the sub-item.
    if (indent(line) <= nested) { plain = i; after = []; }
    if (!part) continue;
    more = more && !APART_RE.test(line);
    if (more) { part.vals.push(line.trim()); part.end = i + 1; } else part.below.push(line);
  }
  return { items, warn, unread };
}

/**
 * Below the list a person may have parted it with a heading of their own: the conditions there are not read, and that is said.
 * A line that starts with the number of a condition of the list is a note about it.
 * @param {any} p @param {boolean[]} code @param {Record<string, { start: number, end: number }>} at @param {Item[]} items @param {string} lang
 * @returns {{ warn: string[], last: number }} last: the largest number that a line starts with, in the list and below it
 */
function belowList(p, code, at, items, lang) {
  /** @type {string[]} */
  const warn = [];
  let last = 0;
  let head = '';
  for (let i = at.conditions.start + 1; i < p.lines.length; i++) {
    const own = Object.values(at).find((s) => s.start === i);
    if (own) { i = own.end - 1; continue; }
    const line = p.lines[i];
    last = Math.max(last, numberOf(line));
    if (i < at.conditions.end || code[i]) continue;
    if (/^#{1,2}\s/.test(line)) head = line.replace(/^#+\s*/, '');
    else if (CONDITION_RE.test(line) || (startOf(line, true) && !items.some((x) => x.num === numberOf(line)))) warn.push(text('away', lang, { l: short(line), v: short(head), s: board.say(SECTIONS.conditions, lang) }));
  }
  return { warn, last };
}

/** One condition from its lines. @param {Item} it @param {string} lang @returns {{ condition: Condition, warn: string[] }} */
function conditionOf(it, lang) {
  const id = `c${it.num}`;
  /** @type {string[]} */
  const warn = [];
  /** @param {keyof typeof TEXT} key @param {Record<string, string>} vars @param {string} [tail] */
  const say = (key, vars, tail = '') => { warn.push(text(key, lang, { id, ...vars }) + tail); };
  const lines = (/** @type {Part | null} */ x) => (x ? x.vals.filter(Boolean) : []);
  /** @type {Condition} */
  const c = { id, text: board.blank(lines(it.text).join(' ')), by: '', run: '', look: '', state: STATE[0], day: '', why: '' };
  if (!c.text) say('noText', {});
  const below = (/** @type {Part | null} */ x) => { if (x && x.below.length) say('below', { l: short(x.below[0]) }); };
  below(it.text);

  const [first = '', ...more] = lines(it.check);
  const h = halves(first);
  c.by = board.word(BY, h.word);
  if (!board.blank(first)) say('noCheck', { v: board.say(LABELS.check, lang) });
  else if (!c.by) say('badCheck', { k: board.say(LABELS.check, lang), v: short(first), list: words(BY, lang) });
  else if (c.by === BY[0]) {
    c.run = h.rest;
    if (!c.run) say('noCommand', { v: h.word });
    if (it.check && it.check.below.length) say('longCommand', {});
  } else c.look = board.blank([h.rest, ...more].join(' '));

  if (c.by !== BY[0]) below(it.check);

  // An unclear state is never taken for "done" or "dropped": the condition stays open, with a remark.
  const open = text('stillOpen', lang);
  const value = board.blank(lines(it.state).join(' '));
  const s = halves(value);
  const cut = s.word.lastIndexOf(' ');
  const day = /^\d[\d.-]*$/.test(s.word.slice(cut + 1)) ? s.word.slice(cut + 1) : '';
  const word = day ? s.word.slice(0, cut + 1).trim() : s.word;
  const state = board.word(STATE, word);
  if (!value) say('noState', { v: board.say(LABELS.state, lang) }, open);
  else if (!state) say('badState', { v: short(word), list: words(STATE, lang) }, open);
  else if (day && !board.isDay(day)) say('badDay', { v: day }, open);
  else if (state !== STATE[0] && !s.rest) say(state === STATE[2] ? 'noReason' : 'noProof', { v: word }, open);
  else Object.assign(c, { state, day, why: s.rest });
  below(it.state);
  return { condition: c, warn };
}

/**
 * One goal from the text of its file. A file with an error is not read and not edited.
 * @param {string} name @param {string} file @param {string} lang @returns {{ error: string } | { goal: Goal, warn: string[], places: Places }}
 */
function parse(name, file, lang) {
  const p = board.parse(file);
  /** @param {string} k @param {Record<string, string>} [v] */
  const E = (k, v = {}) => ({ error: board.warnSay(k, lang, v) });
  if (p.error) return p.errT ? E(p.errT[0], p.errT[1]) : { error: p.error };
  if (!p.head) return E('нет шапки: файл начинается со строки ---');
  /** @type {Record<string, string>} */
  const head = Object.fromEntries(p.head.map((/** @type {{ key: string, value: string }} */ h) => [h.key, h.value]));
  const num = Number(/** @type {RegExpExecArray} */ (NAME_RE.exec(name))[1]);
  if (!head.id) return E('в шапке нет id');
  if (!ID_RE.test(head.id)) return E('id «{v}» — нужно {p}<номер>', { v: head.id, p: 'g' });
  if (Number(head.id.slice(1)) !== num) return E('id {v} не совпадает с именем файла {name}', { v: head.id, name });
  const status = board.word(STATUS, head.status || '');
  if (!status) return E('статус «{v}» неизвестен: допустимы {list}', { v: head.status || '', list: words(STATUS, lang) });

  const code = board.codeMask(p.lines, p.headEnd);
  const { at, twice } = sectionsOf(p, code);
  if (twice) return { error: text('sectionTwice', lang, { v: board.say(SECTIONS[/** @type {keyof typeof SECTIONS} */ (twice)], lang) }) };
  const list = at.conditions ? itemsOf(p, code, at.conditions, lang) : { items: [], warn: [], unread: 0 };
  const rest = at.conditions ? belowList(p, code, at, list.items, lang) : { warn: [], last: 0 };
  const same = list.items.find((x, i) => list.items.findIndex((y) => y.num === x.num) !== i);
  if (same) return { error: text('numberTwice', lang, { id: `c${same.num}` }) };

  const tl = board.titleLine(p);
  const section = (/** @type {string} */ key) => (at[key] ? sectionText(p.lines.slice(at[key].start + 1, at[key].end)) : '');
  const read = list.items.map((it) => conditionOf(it, lang));
  /** @type {Goal} */
  const goal = {
    id: `g${num}`, num, file: name, title: tl < 0 ? '' : p.lines[tl].slice(1).trim(), status, created: head.created || '', closed: head.closed || '',
    result: section('result'), keep: section('keep'), avoid: section('avoid'), conditions: read.map((r) => r.condition),
    unread: list.unread + rest.warn.length,
    extra: Object.fromEntries(Object.entries(head).filter(([k]) => !HEAD.includes(k))),
  };
  const warn = [...list.warn, ...read.flatMap((r) => r.warn), ...rest.warn];
  if (!goal.title) warn.push(text('noTitle', lang));
  if (!goal.result) warn.push(text('noResult', lang, { v: board.say(SECTIONS.result, lang) }));
  if (!goal.conditions.length && !list.warn.length) warn.push(text('noConditions', lang, { v: board.say(SECTIONS.conditions, lang) }));
  return { goal, warn, places: { p, at, items: list.items, last: rest.last } };
}

/** The folder of goals: beside the board folder, not in it: there any other name is an error. @param {string} project */
const root = (project) => path.join(path.dirname(board.root(project)), 'goals');

/** The limit of a file in a message. */
const KB = { n: board.MAX_SIZE / 1024 };

/**
 * An error of the disk in the board language: the text of the system is English, and the texts of board.js are Russian and about the board.
 * @template T @param {string} lang @param {() => T} fn @param {(e: any) => Error} [own] an error that is not of the system @returns {T}
 */
function disk(lang, fn, own = (e) => e) {
  try { return fn(); } catch (e) {
    const { code, syscall } = /** @type {any} */ (e) || {};
    if (!syscall) throw own(e);
    throw code === 'ENOTDIR' ? refuse('notFolder', lang) : refuse('system', lang, { v: code });
  }
}

/** What is wrong with a name in the folder of goals. @param {string} name @param {string} lang @param {Map<string, 'isFolder' | 'isLink'>} notFiles */
const wrongName = (name, lang, notFiles) => {
  const what = notFiles.get(name);
  if (what) return text(what, lang);
  return FILE_RE.test(name) && !NAME_RE.test(name) ? text('capital', lang, { v: name.toLowerCase() }) : text('wrongName', lang);
};

/** The files of goals of a project; the folder is there and does not lead out of the project. @param {string} project @param {string} dir @param {string} lang */
function files(project, dir, lang) {
  disk(lang, () => board.ownRoot(project, dir), () => refuse('outside', lang));
  return disk(lang, () => scan(dir));
}

/** The text of a goal file. @param {string} file @param {string} lang @returns {string} */
function textOf(file, lang) {
  return disk(lang, () => {
    if (fs.lstatSync(file).size > board.MAX_SIZE) throw refuse('large', lang, KB);
    return board.readSmall(file);
  });
}

/** The files of goals by number, the wrong names, and which of them are named like a goal but are a folder or a link; the hidden files of editors are passed by. @param {string} dir */
function scan(dir) {
  /** @type {Map<number, string[]>} */
  const byNum = new Map();
  /** @type {string[]} */
  const wrong = [];
  /** @type {Map<string, 'isFolder' | 'isLink'>} */
  const notFiles = new Map();
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, z) => (a.name < z.name ? -1 : 1))) {
    if (e.name.startsWith('.') || e.name.endsWith('~')) continue;
    const m = e.isFile() ? NAME_RE.exec(e.name) : null;
    if (m) byNum.set(Number(m[1]), [...(byNum.get(Number(m[1])) || []), e.name]);
    else {
      wrong.push(e.name);
      if (!FILE_RE.test(e.name)) continue;
      if (e.isDirectory() || (e.isSymbolicLink() && isFolder(path.join(dir, e.name)))) notFiles.set(e.name, 'isFolder');
      else if (e.isSymbolicLink()) notFiles.set(e.name, 'isLink');
    }
  }
  return { byNum, wrong, notFiles };
}

/** Whether a link leads to a folder; a broken one does not. @param {string} file */
function isFolder(file) {
  try { return fs.statSync(file).isDirectory(); } catch { return false; }
}

/** All goals of a project. Nothing is created and nothing changes on the disk; no goals is an empty answer. @param {string} project @returns {Goals} */
function read(project) {
  const dir = root(project);
  /** @type {Goals} */
  const r = { dir, lang: '', goals: [], active: null, errors: [], warnings: [] };
  if (!board.alive.ok(path.resolve(project))) return r;
  r.lang = board.boardLang(project);
  if (!fs.existsSync(dir)) return r;
  /** @param {string} file @param {unknown} e */
  const fail = (file, e) => { r.errors.push({ file, reason: e instanceof Error ? e.message : String(e) }); };
  let found;
  try { found = files(project, dir, r.lang); } catch (e) { fail(path.basename(dir), e); return r; }
  for (const n of found.wrong) fail(n, wrongName(n, r.lang, found.notFiles));
  for (const [num, names] of [...found.byNum].sort((a, z) => a[0] - z[0])) {
    if (names.length > 1) { for (const n of names) fail(n, text('sameNumber', r.lang, { id: `g${num}`, list: names.join(', ') })); continue; }
    try {
      const x = parse(names[0], textOf(path.join(dir, names[0]), r.lang), r.lang);
      if ('error' in x) { fail(names[0], x.error); continue; }
      r.goals.push(x.goal);
      for (const w of x.warn) r.warnings.push({ file: names[0], reason: w });
    } catch (e) { fail(names[0], e); }
  }
  const active = r.goals.filter((g) => g.status === STATUS[0]);
  if (active.length === 1 && !unread(r).length) [r.active] = active;
  if (active.length > 1) for (const g of active) fail(g.file, text('twoActive', r.lang, { list: active.map((x) => x.id).join(', '), closed: board.say(STATUS[1], r.lang) }));
  return r;
}

/**
 * How many conditions are done and how many are to be: a dropped one is in neither number. unread: the lines that look like a condition
 * but are not read. While there are any, "all are done" is not known.
 * @param {Goal} goal
 */
function counts(goal) {
  const n = (/** @type {string} */ state) => goal.conditions.filter((c) => c.state === state).length;
  const [open, done, dropped] = STATE.map(n);
  return { done, open, dropped, of: done + open, unread: goal.unread };
}

/**
 * The files that are not read and may hold the goal in force, or the whole folder; own is left out. A file with a foreign name is no goal.
 * @param {Goals} r @param {string} [own] its number
 */
const unread = (r, own = '') => r.errors.filter((e) => { const m = FILE_RE.exec(e.file); return m ? `g${Number(m[1])}` !== own : e.file === path.basename(r.dir); });

/** Whether a goal may be put in force: no other one is, and the files of the others are read. @param {Goals} r @param {string} [own] its number */
function mayAct(r, own = '') {
  const others = r.goals.filter((g) => g.status === STATUS[0] && g.id !== own);
  if (others.length) throw refuse('busy', r.lang, { list: others.map((g) => g.id).join(', ') });
  const [bad] = unread(r, own);
  if (bad) throw refuse('broken', r.lang, bad);
}

/** Names that are not of the format are refused: a misspelled field must not pass silently. @param {unknown} data @param {string[]} keys @param {string} lang */
function known(data, keys, lang) {
  if (!data || typeof data !== 'object') throw refuse('unknownKey', lang, { v: String(data) });
  const bad = Object.keys(data).find((k) => !keys.includes(k));
  if (bad) throw refuse('unknownKey', lang, { v: bad });
}
/** A value of one line; a dash is empty. @param {unknown} v @param {string} name how a refusal calls it @param {string} lang */
function oneLine(v, name, lang) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (/[\r\n]/.test(s)) throw refuse('oneLine', lang, { v: name });
  return board.blank(s);
}

/**
 * A condition after an edit: fields that are not named stay as they were. `by` decides what the check has: a command or what to look at.
 * "Done" and "dropped" need `why`; the day is today if it is not named. An open condition has neither.
 * @param {Condition} was @param {Record<string, unknown>} data @param {string} lang @returns {Condition}
 */
function edited(was, data, lang) {
  known(data, CONDITION_KEYS, lang);
  const { id } = was;
  const c = { ...was };
  const has = (/** @type {keyof Condition} */ k) => data[k] !== undefined && data[k] !== was[k];
  const line = (/** @type {keyof Condition} */ k) => oneLine(data[k], `${id}: ${k}`, lang);
  if (has('text')) c.text = line('text');
  if (!c.text) throw refuse('noText', lang, { id });
  if (has('by') || has('run') || has('look')) {
    if (has('by')) c.by = board.word(BY, line('by'));
    if (!c.by) throw refuse('badCheck', lang, { id, k: board.say(LABELS.check, lang), v: String(data.by || ''), list: words(BY, lang) });
    const [own, other] = c.by === BY[0] ? /** @type {const} */ (['run', 'look']) : /** @type {const} */ (['look', 'run']);
    if (has(other) && line(other)) throw refuse('foreign', lang, { id, k: other, v: board.say(c.by, lang) });
    if (has(own)) c[own] = line(own);
    c[other] = '';
    if (c.by === BY[0] && !c.run) throw refuse('noCommand', lang, { id, v: board.say(c.by, lang) });
  }
  if (has('state') || has('day') || has('why')) {
    const state = data.state === undefined ? was.state : board.word(STATE, line('state'));
    if (!state) throw refuse('badState', lang, { id, v: String(data.state), list: words(STATE, lang) });
    const kept = state === was.state ? was : { day: '', why: '' };
    c.state = state;
    c.day = state === STATE[0] ? '' : (data.day === undefined ? kept.day : line('day')) || board.stamp().slice(0, 10);
    c.why = state === STATE[0] ? '' : data.why === undefined ? kept.why : line('why');
    if (c.day && !board.isDay(c.day)) throw refuse('badDay', lang, { id, v: c.day });
    if (state !== STATE[0] && !c.why) throw refuse(state === STATE[2] ? 'noReason' : 'noProof', lang, { id, v: board.say(state, lang) });
  }
  return c;
}

/** The values of the two lines under a condition, in the board language. @param {Condition} c @param {string} lang */
const under = (c, lang) => ({
  check: [board.say(c.by, lang), c.run || c.look].filter(Boolean).join(' — '),
  state: [[board.say(c.state, lang), c.day].filter(Boolean).join(' '), c.why].filter(Boolean).join(' — '),
});

/**
 * The text of a goal while it is edited. Every step reads the text anew, so the line numbers are always of this text; an edit after
 * which the file is not read is refused.
 * @param {string} name @param {string} start @param {string} lang
 */
function editor(name, start, lang) {
  let now = start;
  const look = () => {
    const x = parse(name, now, lang);
    if ('error' in x) throw new Error(x.error);
    return x;
  };
  /** @param {(places: Places, goal: Goal) => void} change */
  const step = (change) => { const x = look(); change(x.places, x.goal); now = board.joined(x.places.p); };
  /** The lines of a section without the empty ones at its edges. @param {Places} w @param {string} key */
  const inner = (w, key) => {
    let from = w.at[key].start + 1;
    let to = w.at[key].end;
    while (to > from && !w.p.lines[to - 1].trim()) to--;
    while (from < to && !w.p.lines[from].trim()) from++;
    return { from, to };
  };
  /** The indent of a condition: new lines stand in the same list. @param {any} p @param {Item} it */
  const margin = (p, it) => (/^\s*/.exec(p.lines[it.start]) || [''])[0];
  /** @param {Places} w @param {keyof typeof SECTIONS} key @param {string[]} ls */
  const putSection = (w, key, ls) => {
    if (w.at[key]) { const { from, to } = inner(w, key); board.put(w.p, from, to - from, ls); return; }
    const { lines } = w.p;
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    board.put(w.p, lines.length, 0, ['', `## ${board.say(SECTIONS[key], lang)}`, ...ls, '']);
  };
  return {
    text: () => now,
    look,
    /** @param {string} v */
    title: (v) => step(({ p }) => {
      const tl = board.titleLine(p);
      if (tl >= 0) p.lines[tl] = `# ${v}`; else board.put(p, p.headEnd, 0, [`# ${v}`]);
    }),
    /** @param {string} key @param {string} v */
    head: (key, v) => step(({ p }) => {
      const h = p.head.find((/** @type {{ key: string }} */ x) => x.key === key);
      if (h) p.lines[h.line] = `${key}: ${v}`.trimEnd();
      else if (v) board.put(p, p.headEnd - 1, 0, [`${key}: ${v}`]);
    }),
    /** @param {'result' | 'keep' | 'avoid'} key @param {string} v */
    section: (key, v) => step((w) => putSection(w, key, v ? v.split('\n') : ['—'])),
    /** Only the lines that change are written; the mark, the indent and the label stay as the person wrote them. @param {Condition} c */
    condition: (c) => {
      for (const part of /** @type {const} */ (['text', 'check', 'state'])) step(({ p, items }, goal) => {
        const i = goal.conditions.findIndex((x) => x.id === c.id);
        const was = goal.conditions[i];
        const it = items[i];
        const value = part === 'text' ? c.text : under(c, lang)[part];
        if (part === 'text' ? c.text === was.text : value === under(was, lang)[part]) return;
        const at = it[part];
        const old = at ? p.lines[at.start] : '';
        const label = part === 'text' ? /** @type {RegExpExecArray} */ (CONDITION_RE.exec(old))[1]
          : at ? /** @type {{ head: string }} */ (labelOf(old)).head : `${margin(p, it)}  ${board.say(LABELS[part], lang)}:`;
        // What a person looks at may go on below, a command may not: the state keeps the foreign line below apart.
        const gap = part === 'check' && c.by === BY[1] && !!at && at.below.length > 0 && !APART_RE.test(at.below[0]);
        // Not an empty line: what stands after one is free text, and a condition there would not be named any more. A state above the
        // check that has lines of its own stays where it is.
        const own = gap ? it.state : null;
        const above = !!own && !!at && own.start < at.start;
        const moved = own && !(above && own.below.length) ? own : null;
        const apart = moved ? p.lines[moved.start] : own ? '' : `${margin(p, it)}  ${board.say(LABELS.state, lang)}: ${board.say(STATE[0], lang)}`;
        if (moved) board.put(p, moved.start, 1, []);
        if (at) board.put(p, at.start - (moved && above ? 1 : 0), at.end - at.start, [`${label} ${value}`, ...(gap ? [apart] : [])]);
        else {
          const above = part === 'state' && it.check ? it.check : it.text;
          board.put(p, above.end + above.below.length, 0, [`${label} ${value}`]);
        }
      });
    },
    /** A new condition, after the last one. @param {Condition} c */
    add: (c) => step((w) => {
      const { check, state } = under(c, lang);
      const ls = [`- ${c.id}: ${c.text}`, `  ${board.say(LABELS.check, lang)}: ${check}`, `  ${board.say(LABELS.state, lang)}: ${state}`];
      const last = w.items[w.items.length - 1];
      if (last) { const pad = margin(w.p, last); board.put(w.p, last.end, 0, ls.map((l) => pad + l)); return; }
      const s = w.at.conditions && inner(w, 'conditions');
      // Free text of the section stays above the first condition; a dash is an empty section.
      if (s && board.blank(w.p.lines.slice(s.from, s.to).join('\n'))) board.put(w.p, s.to, 0, ['', ...ls]);
      else putSection(w, 'conditions', ls);
    }),
  };
}

/**
 * The edit of a text: the steps that differ from what is there, and the goal that must be read after them. If it reads otherwise
 * (a stray code fence takes a section into a code block), nothing is written.
 * @param {string} name @param {string} old @param {Record<string, any>} changes @param {string} lang @returns {{ text: string, goal: Goal }}
 */
function apply(name, old, changes, lang) {
  known(changes, GOAL_KEYS, lang);
  const e = editor(name, old, lang);
  /** @type {Goal} */
  const want = structuredClone(e.look().goal);
  let { last } = e.look().places;
  if (changes.title !== undefined && changes.title !== want.title) {
    want.title = oneLine(changes.title, 'title', lang);
    if (!want.title) throw refuse('needed', lang, { v: 'title' });
    e.title(want.title);
  }
  if (changes.status !== undefined) {
    const status = board.word(STATUS, oneLine(changes.status, 'status', lang));
    if (!status) throw new Error(board.warnSay('статус «{v}» неизвестен: допустимы {list}', lang, { v: String(changes.status), list: words(STATUS, lang) }));
    if (status !== want.status) {
      want.status = status;
      want.closed = status === STATUS[1] ? board.stamp() : '';
      e.head('status', board.say(status, lang));
      e.head('closed', want.closed);
    }
  }
  for (const key of /** @type {const} */ (['result', 'keep', 'avoid'])) {
    if (changes[key] === undefined || changes[key] === want[key]) continue;
    const { v, code } = board.secText(changes[key]);
    if (code) throw refuse(code === 'fence' ? 'fence' : 'heading', lang, { v: board.say(SECTIONS[key], lang) });
    want[key] = board.blank(v) ? v : '';
    e.section(key, want[key]);
  }
  if (changes.conditions !== undefined) {
    if (!Array.isArray(changes.conditions)) throw refuse('notList', lang);
    for (const data of changes.conditions) {
      known(data, CONDITION_KEYS, lang);
      const i = data.id === undefined ? -1 : want.conditions.findIndex((c) => c.id === data.id);
      if (i < 0 && data.id !== undefined) throw refuse('noCondition', lang, { id: String(data.id) });
      if (i >= 0) { want.conditions[i] = edited(want.conditions[i], data, lang); e.condition(want.conditions[i]); continue; }
      // A dropped condition keeps its line, so its number is never given again.
      const id = nextId('c', last++, lang);
      const c = edited({ id, text: '', by: '', run: '', look: '', state: STATE[0], day: '', why: '' }, data, lang);
      if (!c.by) throw refuse('noCheck', lang, { id, v: board.say(LABELS.check, lang) });
      want.conditions.push(c);
      e.add(c);
    }
  }
  if (!isDeepStrictEqual(e.look().goal, want)) throw refuse('differs', lang);
  if (Buffer.byteLength(e.text()) > board.MAX_SIZE) throw refuse('tooLarge', lang, KB);
  return { text: e.text(), goal: want };
}

/** One write at a time: two processes of the program do not write over each other. @template T @param {string} dir @param {string} lang @param {() => T} fn @returns {T} */
const locked = (dir, lang, fn) => disk(lang, () => board.withLock(path.join(dir, LOCK), text('held', lang), fn));

/**
 * An edit of one goal: title, status, result, keep, avoid, conditions. A condition is named by its `id`, one without `id` is new, and
 * one that is not named stays as it was: a condition cannot be deleted, it is dropped with a reason. Returns the goal after the edit.
 * @param {string} project @param {string} ref g<N> @param {Record<string, unknown>} changes @returns {Goal}
 */
function update(project, ref, changes) {
  const dir = root(project);
  const lang = board.boardLang(project);
  if (!ID_RE.test(String(ref))) throw refuse('badId', lang, { v: String(ref) });
  const num = Number(ref.slice(1));
  // Before the lock: it is a file in this folder.
  if (!fs.existsSync(dir)) throw refuse('noGoal', lang, { id: `g${num}` });
  files(project, dir, lang);
  return locked(dir, lang, () => {
    for (let i = 0; ; i++) {
      const found = files(project, dir, lang);
      const names = found.byNum.get(num) || [];
      if (!names.length) {
        const other = found.wrong.find((n) => Number((FILE_RE.exec(n) || [])[1]) === num);
        throw other ? new Error(`${text('notRead', lang, { id: `g${num}` })}: ${other}: ${wrongName(other, lang, found.notFiles)}`) : refuse('noGoal', lang, { id: `g${num}` });
      }
      if (names.length > 1) throw refuse('sameNumber', lang, { id: `g${num}`, list: names.join(', ') });
      const file = path.join(dir, names[0]);
      const old = textOf(file, lang);
      const was = parse(names[0], old, lang);
      if ('error' in was) throw new Error(was.error);
      const next = apply(names[0], old, changes, lang);
      if (next.goal.status === STATUS[0] && was.goal.status !== STATUS[0]) mayAct(read(project), was.goal.id);
      if (next.text === old) return next.goal;
      // A person or another program does not know of the lock. The file was changed between the read and the write: the edit is made
      // anew on the new text.
      try { board.replace(file, next.text, old); return next.goal; } catch (e) {
        const { code } = /** @type {any} */ (e) || {};
        if (code !== 'KERMACH_CHANGED') throw refuse('notWritten', lang, { v: names[0] });
        if (i >= 2) throw Object.assign(refuse('changed', lang), { code });
      }
    }
  });
}

/**
 * A new goal, in force at once: another one in force is closed first. Returns its number.
 * @param {string} project @param {Record<string, unknown>} data title, result, keep, avoid, conditions
 */
function create(project, data) {
  const lang = board.boardLang(project);
  known(data, GOAL_KEYS.filter((k) => k !== 'status'), lang);
  for (const k of ['title', 'result', 'conditions']) if (!data[k] || !String(data[k]).trim()) throw refuse('needed', lang, { v: k });
  const { title, ...rest } = data;
  const made = (/** @type {string} */ id) => {
    const empty = Object.values(SECTIONS).flatMap((s) => ['', `## ${board.say(s, lang)}`, '—']);
    const start = ['---', `id: ${id}`, `status: ${board.say(STATUS[0], lang)}`, `created: ${board.stamp()}`, '---', `# ${oneLine(title, 'title', lang)}`, ...empty, ''].join('\n');
    return apply(`${id}.md`, start, rest, lang).text;
  };
  // Checked before the folder is made: a refusal leaves nothing behind.
  made('g1');
  if (!board.alive.ok(path.resolve(project))) throw refuse('noProject', lang, { v: project });
  const dir = root(project);
  disk(lang, () => board.ensureRoot(project, dir), () => refuse('outside', lang));
  files(project, dir, lang);
  return locked(dir, lang, () => {
    for (let i = 0; ; i++) {
      // Only under the lock: before it a neighbor may be halfway through its file. Anew each time: a goal made meanwhile is in force now.
      mayAct(read(project));
      const id = nextId('g', Math.max(0, ...files(project, dir, lang).byNum.keys()), lang);
      try { own.create(...own.placeOf(path.join(dir, `${id}.md`)), made(id)); return id; } catch (e) {
        if (!e || /** @type {any} */ (e).code !== 'EEXIST' || i >= 19) throw e;
      }
    }
  });
}

/** One goal as text: the result, the prohibitions, every condition with its state and check. @param {Goals} r @param {Goal} g */
function goalLines(r, g) {
  const { lang } = r;
  const n = counts(g);
  const score = text('score', lang, n) + (n.unread ? text('scoreUnread', lang, n) : '');
  const out = [`${g.id} (${board.say(g.status, lang)}) ${g.title}`, text('file', lang, { v: path.join(r.dir, g.file) }), score];
  for (const key of /** @type {const} */ (['result', 'keep', 'avoid'])) if (g[key]) out.push('', board.say(SECTIONS[key], lang), g[key]);
  if (g.conditions.length) out.push('', board.say(SECTIONS.conditions, lang));
  for (const c of g.conditions) {
    const u = under(c, lang);
    out.push(`${c.id} [${u.state}] ${c.text}`, `   ${board.say(LABELS.check, lang)}: ${u.check || '—'}`);
  }
  return out;
}

/**
 * The answer of `kermach roadmap goal [gN]`: the goal in force or the one of this number, what is wrong and what other goals there are.
 * No goal at all is an answer too; ok is false when the goal that was asked for cannot be named: it is not there or not read.
 * @param {Goals} r @param {string} [ref] @returns {{ lines: string[], ok: boolean }}
 */
function lines(r, ref = '') {
  const id = ref && `g${Number(ref.slice(1))}`;
  const g = id ? r.goals.find((x) => x.id === id) || null : r.active;
  const broken = r.errors.some((e) => { const m = FILE_RE.exec(e.file); return !!m && `g${Number(m[1])}` === id; });
  const out = g ? goalLines(r, g) : [id ? text(broken ? 'notRead' : 'noGoal', r.lang, { id }) : text(unread(r).length ? 'unclear' : 'none', r.lang, { dir: r.dir })];
  const said = [...r.errors, ...r.warnings.filter((w) => g && w.file === g.file)];
  if (said.length) out.push('', text('remarks', r.lang), ...said.map((x) => `${x.file}: ${x.reason}`));
  const others = r.goals.filter((x) => x !== g);
  if (others.length) out.push('', text('others', r.lang, { list: others.map((x) => `${x.id} (${board.say(x.status, r.lang)}) ${x.title}`).join('; ') }));
  return { lines: out, ok: !!g || (!id && !unread(r).length) };
}

/**
 * What is wrong with these condition numbers, or '': there is no goal in force to take them from, or it has no such condition.
 * When the goal is not read, nothing is said to be absent.
 * @param {Goals} r @param {string[]} ids @returns {string}
 */
function unknownIds(r, ids) {
  const g = r.active;
  if (!g && unread(r).length) return ids.length ? text('linkUnread', r.lang) : '';
  const list = ids.filter((id) => !g || !g.conditions.some((c) => c.id === id)).join(', ');
  if (!list) return '';
  return g ? text('linkMissing', r.lang, { list, id: g.id }) : text('linkNoGoal', r.lang, { list });
}

/**
 * A date of a header as text that is compared: the day and the minute, '' when it is not a date. A day without a time is its start,
 * with `late` its end.
 * @param {string} s @param {boolean} [late]
 */
function moment(s, late = false) {
  const m = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/.exec(s.trim());
  return m ? `${m[1]} ${m[2] || (late ? '99:99' : '')}` : '';
}

/**
 * Whether the numbers in the key goal of a card are of the goal in force. Every goal numbers its conditions from c1 and the key does
 * not name the goal, so a done card is of the goal in whose time it was closed; when the dates do not show it, it is not counted.
 * The work of a card that is not done is still ahead: it counts. The first goal of a project has no other one before it.
 * @param {Goals} r @param {Goal} g @param {import('./board').Card} c
 */
function ofGoal(r, g, c) {
  const others = r.goals.filter((x) => x !== g);
  if (c.status !== 'готово' || (g.num === 1 && !others.length)) return true;
  const at = moment(c.closed) || moment(c.created);
  const from = moment(g.created, true);
  if (at <= from) return false;
  return !others.some((o) => {
    const till = moment(o.closed, true);
    return till ? at > moment(o.created) && at <= till : !from;
  });
}

/**
 * The keys goal of the cards against the goal in force, for `kermach roadmap check`. Errors: a card that is not done names what
 * is not a condition of that goal; the file of a card is not read. Remarks: the same in a done card of this goal, a card of a dropped
 * condition, on the whole board an open condition that no card of this goal names, and what is wrong in the file of the goal. None of
 * them is an error of board.checkBoard: a wave does not stop for them.
 * lines is empty when there is nothing to say; first stands in the place of "no errors" when there are errors here.
 * @param {import('./board').Board} b @param {Goals} r @param {string} [phase] only the cards of this phase
 * @returns {{ lines: string[], ok: boolean, first: string }}
 */
function links(b, r, phase = '') {
  const of = phase ? b.phases.find((f) => f.id === phase) : null;
  const mine = b.cards.filter((c) => !of || of.cards.includes(c.id));
  const cards = mine.filter((c) => c.status !== 'готово');
  const g = r.active;
  const lost = !g && unread(r).length > 0;
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const notes = [];
  // Without goals there is nothing to compare, and the key may be one of a person: only the board has its remark.
  const some = r.goals.length > 0 || lost;
  // An item of the key that is not a number of a condition: the board has a remark about it, and the check must not pass it by.
  if (some) for (const c of cards) for (const w of b.warnings) if (w.file === path.basename(c.file) && w.reason.startsWith('goal: ')) errors.push(`${c.id}: ${w.reason}`);
  // The key and the phase of a card that is not read are not known.
  const apart = some ? b.errors.filter((e) => /^t\d{1,6}\.md$/i.test(e.file)) : [];
  for (const e of apart) errors.push(text('linkCard', r.lang, e));
  const linked = cards.filter((c) => c.goal.length);
  if (lost) {
    if (linked.length) errors.push(`${text('linkUnread', r.lang)}: ${linked.map((c) => c.id).join(', ')}`);
    else if (!phase) notes.push(text('linkUnread', r.lang));
  } else {
    for (const c of linked) {
      const bad = unknownIds(r, c.goal);
      if (bad) errors.push(`${c.id}: ${bad}`);
      const dropped = c.goal.filter((id) => g && g.conditions.some((x) => x.id === id && x.state === STATE[2])).join(', ');
      if (dropped) notes.push(`${c.id}: ${text('linkDropped', r.lang, { list: dropped })}`);
    }
    // Nobody works on a done card any more, so its wrong number is a remark. The numbers of an earlier goal are not compared.
    if (g) for (const c of mine) {
      const bad = c.status === 'готово' && ofGoal(r, g, c) ? unknownIds(r, c.goal) : '';
      if (bad) notes.push(`${c.id}: ${bad}`);
    }
    if (g) for (const w of r.warnings) if (w.file === g.file) notes.push(`${w.file}: ${w.reason}`);
    // A done card of this goal names its condition too: an open one with cards is not bare.
    if (g && !phase) for (const c of g.conditions) {
      const named = c.state === STATE[0] ? b.cards.filter((t) => t.goal.includes(c.id)) : [];
      if (c.state !== STATE[0] || named.some((t) => ofGoal(r, g, t))) continue;
      const list = named.slice(0, 5).map((t) => t.id).join(', ') + (named.length > 5 ? '…' : '');
      notes.push(text(list ? 'bareOld' : 'bare', r.lang, { id: c.id, v: short(c.text), list }) + (apart.length ? text('bareApart', r.lang) : ''));
    }
  }
  const part = (/** @type {'linkErrors' | 'linkNotes'} */ head, /** @type {string[]} */ list) => (list.length ? ['', text(head, r.lang), ...list.map((x) => `- ${x}`)] : []);
  return { lines: [...part('linkErrors', errors), ...part('linkNotes', notes)], ok: !errors.length, first: text('linkFirst', r.lang, { n: errors.length }) };
}

module.exports = { STATUS, BY, STATE, SECTIONS, root, read, counts, create, update, lines, unknownIds, links, text };
