// @ts-check
// Roadmap (t510): the board files in <project>\.kermach\roadmap\: reading, line-by-line edits, the next number, watching.
// Without Electron: only fs and path, so it works in the plugin main part and in a probe under node.
// The format for people and agents is FORMAT.md next to it, the samples are samples\.
//   An edit changes only the lines of its own field: foreign header keys, free text and line endings (LF, CRLF) stay as they were.
//   A file with an error is not edited; an error in one file does not stop reading the others.
const fs = require('fs');
const path = require('path');
const headKeys = require('./head-keys.js');
const own = require('./own-files.js');
// Whether the folder is alive, without freezing windows on a dead network path (t1300); outside the program, existsSync.
const alive = (() => { try { return require('../../dist/main/dir-alive'); } catch { return { ok: (/** @type {string} */ p) => fs.existsSync(p) }; } })();

const DIR = path.join('.kermach', 'roadmap');
/** If larger, the file is not read: "too large". */
const MAX_SIZE = 256 * 1024;
const NAME_RE = /^([tfd])(\d{1,6})\.md$/;
/** The records of the "Conveyor" mode that a board folder may hold: not wrong names, not read. New ones are written to .kermach/reports/. */
const RECORD_RE = /^(РЕШЕНО-БЕЗ-ВАС|ИТОГ-f\d{1,6})\.md$/;
const REF_RE = /^(passport|[tfd]\d{1,6})$/;
// The value runs to the end of the line together with \r: "." does not take it, and a \r at the line end (a file with \r\r\n) would break the header (t641).
const KEY_RE = /^([A-Za-z_][\w-]*):([\s\S]*)$/;

const CARD_STATUS = ['в очереди', 'в работе', 'ждёт ответа', 'на проверке', 'на ревью', 'пауза', 'готово'];
const PHASE_STATUS = ['запланирована', 'идёт', 'готова'];
const HEALTH = ['зелёный', 'жёлтый', 'красный'];
const HUMAN = ['без человека', 'нужен человек'];
/** Who found an error in an already accepted item (t1637): the bug_by field of a card. */
const BUG_BY = ['человек', 'живой прогон', 'ревью'];
/** The check kind (t1642): the tested field of a card, what the work was checked on. The real one is what a person will work with; the checker verifies the meaning, the program only looks at the field. */
const TESTED = ['настоящая', 'подставная', 'только человек'];
const KINDS = ['сделать', 'ревью', 'разведка'];
/** Record kinds d<N>. A "note" (t1046) is a finding on the side that does not interfere now: it is not given to agents, does not go into patterns, and lives on the board for a person. */
const DTYPES = ['решение', 'тупик', 'договорённость', 'паттерн', 'заметка'];
/** The how field of a d<N> record (t833): checked by a run or a guess. */
const HOW = ['проверено', 'догадка'];
/** The for field of an agreement (t1433): whom it is for: the card agent, or the program and orchestrator (which model to launch). Empty means the agent, as before t1433. */
const FOR = ['агент', 'программа'];
/** An agent review of a given record (t836): the used field of a card; since t1433 an agent writes only "helped: d12 — how", the other verdicts are in old cards. */
const VERDICTS = ['помогла', 'не пригодилась', 'неверна', 'не открывал'];
/** The stack value of a d<N> record (t988): a theme, plugin or library in lower case, `@scope/` and a version after @ are optional. */
const STACK = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._/-]*(@[0-9a-z][0-9a-z.*x_-]*)?$/;
/** The heading of a record section for other projects (t988). */
const PORTABLE = 'Переносимый вывод';

/** Card and phase body labels: key → label in the file. */
const CARD_FIELDS = { what: 'Что сделать', why: 'Зачем', files: 'Файлы', check: 'Как проверить', notes: 'Особые указания', done: 'Что сделано', proof: 'Доказательство' };
const PHASE_FIELDS = { goal: 'Цель', criteria: 'Признаки готовности' };
/** Passport sections: key → the "## …" heading. */
const PASSPORT = {
  transport: 'Транспорт и сервер', tools: 'Инструменты проекта', check: 'Команда проверки и ожидаемый итог', cache: 'Кэш после правки',
  disconnect: 'Обрыв соединения', samples: 'Где образцы и канон', keep: 'Что не трогать',
  required: 'Что ещё обязано быть, кроме зелёной проверки', journal: 'Журнал',
};

/** Board languages (t1429): ru is also the case without the lang: field in the passport header, as on all boards before t1429. */
const LANGS = ['ru', 'uk', 'en', 'de'];
/**
 * Board format words in other languages (t1429): the Russian word → [uk, en, de]. Inside the program the value stays the Russian word
 * (CARD_STATUS and the other lists above): the window, "Tasks", "Dashboard", kermach and probes compare with it. A header value may be written in any of
 * the four languages: the Russian word is read; a write uses the word of the board language.
 * The table is its own, not from the interface dictionaries: a window label edit must not change which board files are read.
 * @type {Record<string, string[]>}
 */
const WORDS = {
  'в очереди': ['в черзі', 'queued', 'in Warteschlange'], 'в работе': ['в роботі', 'in progress', 'in Arbeit'],
  'ждёт ответа': ['чекає відповіді', 'awaiting answer', 'wartet auf Antwort'], 'на проверке': ['на перевірці', 'checking', 'in Prüfung'],
  'на ревью': ["на рев'ю", 'in review', 'im Review'], 'пауза': ['пауза', 'paused', 'pausiert'], 'готово': ['готово', 'done', 'fertig'],
  'запланирована': ['запланована', 'planned', 'geplant'], 'идёт': ['триває', 'running', 'läuft'], 'готова': ['готова', 'done', 'fertig'],
  'зелёный': ['зелений', 'green', 'grün'], 'жёлтый': ['жовтий', 'yellow', 'gelb'], 'красный': ['червоний', 'red', 'rot'],
  'без человека': ['без людини', 'no human', 'ohne Mensch'], 'нужен человек': ['потрібна людина', 'human needed', 'Mensch nötig'],
  'сделать': ['зробити', 'do', 'umsetzen'], 'ревью': ["рев'ю", 'review', 'Review'], 'разведка': ['розвідка', 'research', 'Recherche'],
  'решение': ['рішення', 'decision', 'Entscheidung'], 'тупик': ['глухий кут', 'dead end', 'Sackgasse'], 'договорённость': ['домовленість', 'agreement', 'Vereinbarung'],
  'паттерн': ['патерн', 'pattern', 'Muster'], 'заметка': ['нотатка', 'note', 'Notiz'],
  'проверено': ['перевірено', 'verified', 'geprüft'], 'догадка': ['здогадка', 'guess', 'Vermutung'],
  'агент': ['агент', 'agent', 'Agent'], 'программа': ['програма', 'program', 'Programm'],
  'настоящая': ['справжня', 'real', 'echt'], 'подставная': ['підставна', 'fake', 'simuliert'], 'только человек': ['лише людина', 'human only', 'nur Mensch'],
  'человек': ['людина', 'human', 'Mensch'], 'живой прогон': ['живий прогін', 'live run', 'Live-Lauf'],
  'Что сделать': ['Що зробити', 'What to do', 'Was tun'], 'Зачем': ['Навіщо', 'Why', 'Wozu'], 'Файлы': ['Файли', 'Files', 'Dateien'],
  'Как проверить': ['Як перевірити', 'How to check', 'Wie prüfen'], 'Особые указания': ['Особливі вказівки', 'Special notes', 'Besondere Hinweise'],
  'Что сделано': ['Що зроблено', 'What was done', 'Was erledigt wurde'], 'Доказательство': ['Доказ', 'Proof', 'Nachweis'],
  'Цель': ['Мета', 'Goal', 'Ziel'], 'Признаки готовности': ['Ознаки готовності', 'Done criteria', 'Fertig-Kriterien'],
  'Транспорт и сервер': ['Транспорт і сервер', 'Transport and server', 'Transport und Server'], 'Инструменты проекта': ['Інструменти проєкту', 'Project tools', 'Projektwerkzeuge'],
  'Команда проверки и ожидаемый итог': ['Команда перевірки й очікуваний підсумок', 'Check command and expected result', 'Prüfbefehl und erwartetes Ergebnis'],
  'Кэш после правки': ['Кеш після правки', 'Cache after an edit', 'Cache nach einer Änderung'], 'Обрыв соединения': ["Обрив з'єднання", 'Connection loss', 'Verbindungsabbruch'],
  'Где образцы и канон': ['Де зразки й канон', 'Samples and canon', 'Muster und Kanon'], 'Что не трогать': ['Що не чіпати', 'Do not touch', 'Nicht anfassen'],
  'Что ещё обязано быть, кроме зелёной проверки': ['Що ще має бути, крім зеленої перевірки', 'Required besides a green check', 'Pflicht außer grüner Prüfung'],
  'Журнал': ['Журнал', 'Log', 'Protokoll'],
  'Не проверено человеком': ['Не перевірено людиною', 'Not checked by a human', 'Nicht vom Menschen geprüft'],
  'проверил': ['перевірив', 'checked', 'geprüft'], 'не нужно': ['не потрібно', 'not needed', 'nicht nötig'],
  'проверяющий': ['перевіряльник', 'checker', 'Prüfer'], 'да': ['так', 'yes', 'ja'], 'нет': ['ні', 'no', 'nein'],
  'все': ['все', 'all', 'alle'], 'никаких': ['ніяких', 'none', 'keine'],
  'высокая': ['висока', 'high', 'hoch'], 'обычная': ['звичайна', 'normal', 'normal'], 'низкая': ['низька', 'low', 'niedrig'],
  'простая': ['проста', 'simple', 'einfach'], 'сложная': ['складна', 'complex', 'komplex'],
  // The file of a goal, goal.js.
  'действует': ['діє', 'active', 'aktiv'], 'закрыта': ['закрита', 'closed', 'geschlossen'],
  'Результат': ['Результат', 'Result', 'Ergebnis'], 'Чем нельзя жертвовать': ['Чим не можна жертвувати', 'What must not be sacrificed', 'Was nicht geopfert werden darf'],
  'Чего не делаем': ['Чого не робимо', 'What we do not do', 'Was wir nicht tun'], 'Условия': ['Умови', 'Conditions', 'Bedingungen'],
  'Проверка': ['Перевірка', 'Check', 'Prüfung'], 'Состояние': ['Стан', 'State', 'Zustand'],
  'открыто': ['відкрито', 'open', 'offen'], 'выполнено': ['виконано', 'done', 'erfüllt'], 'снято': ['знято', 'dropped', 'gestrichen'],
};
/**
 * Other spellings of header values on read (t1429): an agent wrote an understandable but wrong word, and the card is still read.
 * The words from WORDS are always the ones written. Field labels and passport sections have none: a label is read in Russian and in the board language.
 * @type {Record<string, string[]>}
 */
const ALIASES = {
  'в очереди': ['queue', 'todo', 'to do'], 'в работе': ['in work', 'working'], 'ждёт ответа': ['waiting', 'wartet'],
  'на ревью': ['reviewing'], 'пауза': ['pause'],
  'агент': ['агенту'], 'программа': ['программе', 'оркестратор', 'оркестратору', 'orchestrator'],
  // The effort is written in Russian on every board (FORMAT.md), but an agent of a Ukrainian board writes it in its own language.
  'минимальное': ['мінімальне', 'minimal'], 'низкое': ['низьке', 'low', 'niedrig'], 'среднее': ['середнє', 'medium', 'mittel'],
  'высокое': ['високе', 'high', 'hoch'], 'очень высокое': ['дуже високе', 'very high', 'xhigh', 'sehr hoch'],
  'максимальное': ['максимальне', 'maximum', 'max', 'maximal'],
};
/** The words of the effort, as agents.js reads them. */
const EFFORTS = ['минимальное', 'низкое', 'среднее', 'высокое', 'очень высокое', 'максимальное'];
/** The board language by the lang: value of the passport header: ru, empty and unknown mean '' (Russian). @param {unknown} v */
const langCode = (v) => { const s = String(v || '').trim().toLowerCase(); return LANGS.includes(s) && s !== 'ru' ? s : ''; };
/** A format word in the board language: the Russian word from WORDS → the translation; with no translation or on a Russian board, as is. @param {string} v @param {string} [lang] */
const say = (v, lang = '') => { const i = LANGS.indexOf(lang); return (i > 0 && WORDS[v] && WORDS[v][i - 1]) || v; };
/**
 * Board warnings collected by read() (t1709): a Russian template → [uk, en, de]; {name} are substitutions. A Russian board uses the template as is.
 * Its own words, not from WORDS: these are sentences. @type {Record<string, string[]>}
 */
const WARN_TEXT = {
  // t1812: a file parse error
  'нет шапки: файл начинается со строки ---': ['немає шапки: файл починається з рядка ---', 'no header: the file starts with a --- line', 'kein Kopf: die Datei beginnt mit einer Zeile ---'],
  // t1812: a file parse error
  'id «{v}» — нужно {p}<номер>': ['id «{v}» — потрібно {p}<номер>', 'id «{v}» — needs {p}<number>', 'id «{v}» — nötig ist {p}<Nummer>'],
  // t1812: a file parse error
  'в шапке нет id': ['у шапці немає id', 'the header has no id', 'im Kopf fehlt id'],
  // t1812: a file parse error
  'id {v} не совпадает с именем файла {name}': ['id {v} не збігається з іменем файлу {name}', 'id {v} does not match the file name {name}', 'id {v} passt nicht zum Dateinamen {name}'],
  // t1812: a file parse error
  'статус «{v}» неизвестен: допустимы {list}': ['статус «{v}» невідомий: допустимі {list}', 'status «{v}» is unknown: allowed are {list}', 'Status «{v}» ist unbekannt: erlaubt sind {list}'],
  // t1812: a file parse error
  'вид работы «{v}» неизвестен: допустимы {list}': ['вид роботи «{v}» невідомий: допустимі {list}', 'work kind «{v}» is unknown: allowed are {list}', 'Arbeitsart «{v}» ist unbekannt: erlaubt sind {list}'],
  // t1812: a file parse error
  'human «{v}»: допустимы {list}': ['human «{v}»: допустимі {list}', 'human «{v}»: allowed are {list}', 'human «{v}»: erlaubt sind {list}'],
  // t1812: a file parse error
  'phase «{v}» — нужно f<номер> или пусто': ['phase «{v}» — потрібно f<номер> або порожньо', 'phase «{v}» — needs f<number> or empty', 'phase «{v}» — nötig ist f<Nummer> oder leer'],
  // t1812: a file parse error
  '{key}: «{v}» — нужно {p}<номер>': ['{key}: «{v}» — потрібно {p}<номер>', '{key}: «{v}» — needs {p}<number>', '{key}: «{v}» — nötig ist {p}<Nummer>'],
  // t1812: a file parse error
  'статус фазы «{v}» неизвестен: допустимы {list}': ['статус фази «{v}» невідомий: допустимі {list}', 'phase status «{v}» is unknown: allowed are {list}', 'Phasenstatus «{v}» ist unbekannt: erlaubt sind {list}'],
  // t1812: a file parse error
  'здоровье «{v}»: допустимы {list} или пусто': ['здоров\'я «{v}»: допустимі {list} або порожньо', 'health «{v}»: allowed are {list} or empty', 'Zustand «{v}»: erlaubt sind {list} oder leer'],
  // t1812: a file parse error
  'type «{v}»: допустимы {list}': ['type «{v}»: допустимі {list}', 'type «{v}»: allowed are {list}', 'type «{v}»: erlaubt sind {list}'],
  // t1812: a file parse error
  'how «{v}»: допустимы {list} или пусто': ['how «{v}»: допустимі {list} або порожньо', 'how «{v}»: allowed are {list} or empty', 'how «{v}»: erlaubt sind {list} oder leer'],
  // t1812: a file parse error
  'until «{v}» — нужна дата ГГГГ-ММ-ДД или пусто': ['until «{v}» — потрібна дата РРРР-ММ-ДД або порожньо', 'until «{v}» — needs a date YYYY-MM-DD or empty', 'until «{v}» — nötig ist ein Datum JJJJ-MM-TT oder leer'],
  // t1812: a file parse error
  'cancelled «{v}» — нужна дата отмены ГГГГ-ММ-ДД или пусто': ['cancelled «{v}» — потрібна дата скасування РРРР-ММ-ДД або порожньо', 'cancelled «{v}» — needs the cancel date YYYY-MM-DD or empty', 'cancelled «{v}» — nötig ist das Absagedatum JJJJ-MM-TT oder leer'],
  // t1812: a file parse error
  'stack: «{v}» — имя темы, плагина или библиотеки: a-z, цифры, . - _ /, версия через @': ['stack: «{v}» — ім\'я теми, плагіна або бібліотеки: a-z, цифри, . - _ /, версія через @', 'stack: «{v}» — a topic, plugin or library name: a-z, digits, . - _ /, version after @', 'stack: «{v}» — Name eines Themas, Plugins oder einer Bibliothek: a-z, Ziffern, . - _ /, Version nach @'],
  // t1812: a file parse error
  'approved «{v}» — нужна дата утверждения ГГГГ-ММ-ДД или пусто': ['approved «{v}» — потрібна дата затвердження РРРР-ММ-ДД або порожньо', 'approved «{v}» — needs the approval date YYYY-MM-DD or empty', 'approved «{v}» — nötig ist das Freigabedatum JJJJ-MM-TT oder leer'],
  // t1812: a file parse error
  'pattern «{v}»: допустимо нет или пусто': ['pattern «{v}»: допустимо ні або порожньо', 'pattern «{v}»: allowed is no or empty', 'pattern «{v}»: erlaubt ist nein oder leer'],
  // t1812: a file parse error
  'global «{v}»: допустимо да или пусто': ['global «{v}»: допустимо так або порожньо', 'global «{v}»: allowed is yes or empty', 'global «{v}»: erlaubt ist ja oder leer'],
  // t1812: a file parse error
  'for «{v}»: допустимы {list} или пусто': ['for «{v}»: допустимі {list} або порожньо', 'for «{v}»: allowed are {list} or empty', 'for «{v}»: erlaubt sind {list} oder leer'],
  // t1812: a file parse error
  'taken «{v}» — нужно t<номер> или пусто': ['taken «{v}» — потрібно t<номер> або порожньо', 'taken «{v}» — needs t<number> or empty', 'taken «{v}» — nötig ist t<Nummer> oder leer'],
  // t1812: a file parse error
  'сломанная шапка: нет закрывающей строки ---': ['зламана шапка: немає закривального рядка ---', 'broken header: no closing --- line', 'kaputter Kopf: keine schließende Zeile ---'],
  // t1812: a file parse error
  'сломанная шапка, строка {n}: «{l}» — нужно «ключ: значение», ключ латиницей': ['зламана шапка, рядок {n}: «{l}» — потрібно «ключ: значення», ключ латиницею', 'broken header, line {n}: «{l}» — needs «key: value», key in Latin letters', 'kaputter Kopf, Zeile {n}: «{l}» — nötig ist «Schlüssel: Wert», Schlüssel in lateinischen Buchstaben'],
  // t1812: a file parse error
  'сломанная шапка, строка {n}: «{l}» — внутри строки одиночный \\r (возврат каретки): редактор показывает его как перенос строки, уберите его': ['зламана шапка, рядок {n}: «{l}» — усередині рядка одиночний \\r (повернення каретки): редактор показує його як перенесення рядка, приберіть його', 'broken header, line {n}: «{l}» — a lone \\r (carriage return) inside the line: the editor shows it as a line break, remove it', 'kaputter Kopf, Zeile {n}: «{l}» — einzelnes \\r (Wagenrücklauf) in der Zeile: der Editor zeigt es als Zeilenumbruch, entfernen Sie es'],
  // t1812: a file parse error
  'сломанная шапка: ключ {k} дважды': ['зламана шапка: ключ {k} двічі', 'broken header: key {k} twice', 'kaputter Kopf: Schlüssel {k} doppelt'],
  'этот раздел': ['цей розділ', 'this section', 'dieser Abschnitt'], 'это поле': ['це поле', 'this field', 'dieses Feld'],
  '«{t}» внутри блока кода: выше в файле ``` без пары. Окно {what} не показывает, «Сохранить» его не запишет — закройте блок в файле': [
    '«{t}» усередині блоку коду: вище у файлі ``` без пари. Вікно {what} не показує, «Зберегти» його не запише — закрийте блок у файлі',
    '"{t}" is inside a code block: there is an unpaired ``` above it in the file. The window does not show {what}, "Save" will not write it — close the block in the file',
    '„{t}“ steht in einem Codeblock: weiter oben in der Datei ist ein ``` ohne Gegenstück. Das Fenster zeigt {what} nicht, „Speichern“ schreibt es nicht — den Block in der Datei schließen'],
  '«{t}» есть только внутри блока кода ```. Окно {what} не показывает, «Сохранить» его не запишет — если это не образец, уберите ``` вокруг в файле': [
    '«{t}» є лише всередині блоку коду ```. Вікно {what} не показує, «Зберегти» його не запише — якщо це не зразок, приберіть ``` навколо у файлі',
    '"{t}" exists only inside a ``` code block. The window does not show {what}, "Save" will not write it — if it is not a sample, remove the ``` around it in the file',
    '„{t}“ steht nur in einem ```-Codeblock. Das Fenster zeigt {what} nicht, „Speichern“ schreibt es nicht — wenn es kein Muster ist, die ``` darum in der Datei entfernen'],
  'файл фазы {f} с ошибкой — карта показана во «Входящих», фаза в её файле не меняется': [
    'файл фази {f} з помилкою — картку показано у «Вхідних», фаза в її файлі не змінюється',
    'the file of phase {f} has an error — the card is shown in "Inbox", the phase in its file is not changed',
    'Die Datei der Phase {f} hat einen Fehler — die Karte steht im „Eingang“, die Phase in ihrer Datei bleibt unverändert'],
  'фазы {f} нет — карта показана во «Входящих»': [
    'фази {f} немає — картку показано у «Вхідних»', 'phase {f} does not exist — the card is shown in "Inbox"', 'Phase {f} gibt es nicht — die Karte steht im „Eingang“'],
  'зависит от {d}, а карты {d} нет': ['залежить від {d}, а картки {d} немає', 'depends on {d}, but card {d} does not exist', 'hängt von {d} ab, aber die Karte {d} gibt es nicht'],
  'used: «{s}» — нужно d<номер> и {v}': ['used: «{s}» — потрібно d<номер> і {v}', 'used: "{s}" — need d<number> and {v}', 'used: „{s}“ — nötig sind d<Nummer> und {v}'],
  'served: «{s}» — нужно d<номер>': ['served: «{s}» — потрібно d<номер>', 'served: "{s}" — need d<number>', 'served: „{s}“ — nötig ist d<Nummer>'],
  'from: «{s}» — нужно k<номер> дела': ['from: «{s}» — потрібно k<номер> справи', 'from: "{s}" — need k<number> of the case', 'from: „{s}“ — nötig ist k<Nummer> des Falls'],
  'bug_phase: «{s}» — нужно f<номер> или пусто': ['bug_phase: «{s}» — потрібно f<номер> або порожньо', 'bug_phase: "{s}" — need f<number> or empty', 'bug_phase: „{s}“ — nötig ist f<Nummer> oder leer'],
  'bug_by: «{s}» — допустимы {v}': ['bug_by: «{s}» — припустимі {v}', 'bug_by: "{s}" — allowed: {v}', 'bug_by: „{s}“ — erlaubt: {v}'],
  // The keys of head-keys.js.
  '{key}: «{v}» — допустимы {list}': ['{key}: «{v}» — допустимі {list}', '{key}: «{v}» — allowed are {list}', '{key}: «{v}» — erlaubt sind {list}'],
  '{key}: «{v}» без причины — допишите {why}': ['{key}: «{v}» без причини — допишіть {why}', '{key}: "{v}" without a reason — add {why}', '{key}: „{v}“ ohne Grund — {why} ergänzen'],
  'tested: «{s}» — допустимы {v}': ['tested: «{s}» — припустимі {v}', 'tested: "{s}" — allowed: {v}', 'tested: „{s}“ — erlaubt: {v}'],
  'card_mcp «{s}»: нужно «все», «никаких» или до 16 имён MCP-серверов через запятую{bad} — ключ не действует': [
    'card_mcp «{s}»: потрібно «все», «ніяких» або до 16 імен MCP-серверів через кому{bad} — ключ не діє',
    'card_mcp "{s}": need "all", "none" or up to 16 MCP server names separated by commas{bad} — the key has no effect',
    'card_mcp „{s}“: nötig sind „alle“, „keine“ oder bis zu 16 MCP-Servernamen mit Komma{bad} — der Schlüssel wirkt nicht'],
  ', неверно: {v}': [', неправильно: {v}', ', invalid: {v}', ', ungültig: {v}'],
  'card_skills «{s}»: нужно «да» или «нет» — ключ не действует': ['card_skills «{s}»: потрібно «так» або «ні» — ключ не діє', 'card_skills "{s}": need "yes" or "no" — the key has no effect', 'card_skills „{s}“: nötig sind „ja“ oder „nein“ — der Schlüssel wirkt nicht'],
  'card_check «{s}»: нужно «да» или «нет» — ключ не действует': ['card_check «{s}»: потрібно «так» або «ні» — ключ не діє', 'card_check "{s}": need "yes" or "no" — the key has no effect', 'card_check „{s}“: nötig sind „ja“ oder „nein“ — der Schlüssel wirkt nicht'],
  'checks «{s}»: нужно «да» или «нет» — ключ не действует': ['checks «{s}»: потрібно «так» або «ні» — ключ не діє', 'checks "{s}": need "yes" or "no" — the key has no effect', 'checks „{s}“: nötig sind „ja“ oder „nein“ — der Schlüssel wirkt nicht'],
  '{id}: нет команды проверки (check_run) и нет причины, почему командой проверить нельзя (check_by)': [
    '{id}: немає команди перевірки (check_run) і немає причини, чому командою не перевірити (check_by)',
    '{id}: no check command (check_run) and no reason why a command cannot check it (check_by)',
    '{id}: kein Prüfbefehl (check_run) und kein Grund, warum ein Befehl nicht prüfen kann (check_by)',
  ],
  'паспорт проекта пуст: нет ни одного заполненного раздела из {n} — агенты карт получат пустую часть 2 промпта; заполните разделы в окне «Паспорт»': [
    'паспорт проєкту порожній: немає жодного заповненого розділу з {n} — агенти карток отримають порожню частину 2 промпту; заповніть розділи у вікні «Паспорт»',
    'the project passport is empty: none of the {n} sections is filled in — card agents will get an empty part 2 of the prompt; fill in the sections in the "Passport" window',
    'Der Projektpass ist leer: keiner der {n} Abschnitte ist ausgefüllt — Kartenagenten bekommen einen leeren Teil 2 des Prompts; die Abschnitte im Fenster „Pass“ ausfüllen'],
  'wrong: {t} без строки «Неверно ({t}): почему» — отметка не действует': [
    'wrong: {t} без рядка «Неверно ({t}): почему» — позначка не діє', 'wrong: {t} without a line "Неверно ({t}): почему" — the mark has no effect',
    'wrong: {t} ohne Zeile „Неверно ({t}): почему“ — die Markierung wirkt nicht'],
  'паттерн без from — не видно, из каких записей он собран': ['патерн без from — не видно, з яких записів його зібрано', 'pattern without from — it is unclear which entries it was built from', 'Muster ohne from — es ist unklar, aus welchen Einträgen es entstand'],
  '{k} у записи «{type}» не действует — только у паттерна': ['{k} у запису «{type}» не діє — лише у патерна', '{k} on an entry of type "{type}" has no effect — only on a pattern', '{k} bei einem Eintrag „{type}“ wirkt nicht — nur bei einem Muster'],
  'for у записи «{type}» не действует — только у договорённости': ['for у запису «{type}» не діє — лише у домовленості', 'for on an entry of type "{type}" has no effect — only on an agreement', 'for bei einem Eintrag „{type}“ wirkt nicht — nur bei einer Vereinbarung'],
  'taken у записи «{type}» не действует — только у заметки': ['taken у запису «{type}» не діє — лише у нотатки', 'taken on an entry of type "{type}" has no effect — only on a note', 'taken bei einem Eintrag „{type}“ wirkt nicht — nur bei einer Notiz'],
  'заметка и взята в карту, и снята: считается снятой': ['нотатка і взята в картку, і знята: вважається знятою', 'the note is both taken into a card and dropped: counted as dropped', 'Die Notiz ist sowohl in eine Karte übernommen als auch verworfen: gilt als verworfen'],
  'from: {r} — записи {r} нет или её файл с ошибкой': [
    'from: {r} — запису {r} немає або її файл з помилкою', 'from: {r} — entry {r} does not exist or its file has an error', 'from: {r} — den Eintrag {r} gibt es nicht oder seine Datei hat einen Fehler'],
};
/** Words of the used verdict in the board language: only for the warning text; the Russian word is still what is read (WORDS does not know them). @type {Record<string, string[]>} */
const VERDICT_SAY = { 'помогла': ['допомогла', 'helped', 'hat geholfen'], 'не пригодилась': ['не стала в пригоді', 'not useful', 'nicht nützlich'], 'неверна': ['хибна', 'wrong', 'falsch'], 'не открывал': ['не відкривав', 'did not open', 'nicht geöffnet'] };
/** @param {string} w @param {string} lang */
const verdictSay = (w, lang) => { const i = LANGS.indexOf(lang); return (i > 0 && VERDICT_SAY[w] && VERDICT_SAY[w][i - 1]) || w; };
/** A board warning in the board language: the template from WARN_TEXT, {name} substitutions. @param {string} k the Russian template @param {string} lang @param {Record<string, string>} [vars] */
const warnSay = (k, lang, vars = {}) => {
  const i = LANGS.indexOf(lang);
  const t = (i > 0 && WARN_TEXT[k] && WARN_TEXT[k][i - 1]) || k;
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? vars[n] : m));
};
/** Header keys edited by the program; the other file keys are foreign: we keep them and do not touch them. */
/** The reason in the text of a dropped note (t1628): the words of this line are Russian on a board of any language, like the "Wrong (tN):" line. */
const NOTE_DROP = /^Снята \(\d{4}-\d{2}-\d{2}\):[ \t]*(\S.*)$/m;
const HEAD_KEYS = {
  t: ['phase', 'status', 'kind', 'agent', 'model', 'effort', 'depends', 'human', 'created', 'closed', 'source', 'used', 'served', 'from', 'bug_phase', 'bug_by', 'tested', ...Object.keys(headKeys.CARD_KEYS)],
  f: ['status', 'health', 'health_why', 'health_by', 'health_at'],
  d: ['type', 'card', 'files', 'date', 'agent', 'how', 'until', 'repeats', 'cancelled', 'differs', 'wrong', 'stack', 'from', 'approved', 'pattern', 'global', 'for', 'taken'],
  passport: [],
};
/** Own header keys of a card from FORMAT.md (t830): update writes them, and they are read like other foreign keys in extra. */
// t1753: mcp is the MCP servers a card asks for (agents.cardMcp).
// t2182: mode and mode-since of the passport are written by kermach roadmap mode (the project mode and the time it was switched on).
const OWN_HEAD = { t: ['pick', 'advisor', 'agent_why', 'checked', 'check_result', 'tries', 'mcp'], f: ['check_result'], d: [], passport: ['lang', 'mode', 'mode-since', 'check_all'] };

/**
 * @typedef {{ file: string, reason: string }} Problem
 * @typedef {{ key: string, value: string, line: number }} HeadLine
 * @typedef {{ bom: string, eol: string, lines: string[], ends: string[], head: HeadLine[] | null, headEnd: number, error: string, errT?: [string, Record<string, string>] }} Parsed
 * ends[i] is the end of line i as in the file (\r\n or \n): in a file with mixed endings an untouched line is written with its own ending (t638). eol is the ending of new lines.
 * headEnd is the number of the line right after the header (0 if there is no header).
 * @typedef {{ key: string, start: number, end: number, value: string }} Span
 * start is the label or section heading line, end is the first line after the field.
 * @typedef {{ text: string, done: boolean }} Criterion
 * @typedef {{ id: string, num: number, file: string, title: string, phase: string, status: string, kind: string, agent: string, model: string,
 *   effort: string, depends: string[], human: string, created: string, closed: string, source: string, used: Record<string, string>, served: string[], fields: Record<string, string>,
 *   body?: string, draft: boolean, from: string, bug_phase: string, bug_by: string, tested: string[], check_run: string, check_by: string, check_by_why: string, check_heavy: boolean,
 *   priority: string, priority_why: string, complexity: string, complexity_why: string, goal: string[],
 *   extra: Record<string, string> }} Card
 * draft is `draft: yes` in the header (t1325), the word in any board language; the key itself stays in extra.
 * from is the "Tasks" task the card came from (t1163): k<N> in .kermach\tasks of the same project.
 * bug_phase, bug_by: the card fixes an already accepted item (t1637): in which phase the error was accepted and who found it (BUG_BY).
 * tested is the check kind (t1642): Russian words from TESTED; with no field an empty list: such a card is old or was closed bypassing close.
 * check_run, check_by with check_by_why (the reason after the dash), check_heavy, priority and complexity with their reasons
 * and goal (the numbers of the conditions of the goal that the card names) are the keys of head-keys.js.
 * used is an agent review of given records (t836): d<N> → "helped", "was not needed", "wrong" or "did not open" (t1336: a record not opened does not count in the "helped" share).
 * served is which d<N> the program gave the agent in the task (t1008), written by addServed.
 * @typedef {{ id: string, num: number, file: string, title: string, status: string, health: string, healthWhy: string, healthBy: string, healthAt: string,
 *   goal: string, criteria: Criterion[], ready: boolean, cards: string[], extra: Record<string, string> }} Phase
 * ready: all readiness signs are checked (and they exist).
 * @typedef {{ id: string, num: number, file: string, title: string, type: string, card: string, files: string[], date: string, agent: string, text: string,
 *   how: string, until: string, repeats: string[], cancelled: string, differs: string[], wrong: string[], wrongBare: string[],
 *   stack: string[], portable: string, from: string[], approved: string, pattern: string, global: boolean, for: string, taken: string, takenGone?: string, extra: Record<string, string> }} Decision
 * global is "global: yes" (t698): a person marked the record "for all projects", it goes into the shared base even without "## Portable conclusion".
 * for, for an agreement (t1433): "agent", "program" or empty means the agent; an agreement of the program is not given to a card agent.
 * how is "checked", "guess" or empty; until is the shelf-life date YYYY-MM-DD, on that day the record still acts; repeats are the cards where the same cause was found again;
 * cancelled is the cancel date: the record no longer acts but stays in history (t833). differs are the records this one is not similar to: a person pressed "not similar" (t969), the "similar" mark is not set with them.
 * stack is whose code is to blame: a theme, plugin, library (t988); portable is the section "## Portable conclusion" for other projects, it is not in text.
 * wrong is the cards whose agent marked the record "wrong" (t836), only those that have the line "Wrong (tN): why" in the text: the record is not given to agents and waits for a person. An empty value is the same as no key.
 * wrongBare is the tN from the wrong header without a "Wrong (tN): …" line (t998): the mark does not act, the board gives a warning; the window removes them on "right".
 * from is the records a pattern is built from (type pattern, t1002); approved is the day a person approved the pattern (it acts only if the text sha1
 * matched approved.json in the data folder, t845); pattern "no" means a person said "not a pattern": the record is no longer suggested as a pattern center.
 * @typedef {{ file: string, checks?: boolean, sections: Record<string, { title: string, text: string, empty: boolean }>, missing: string[], hidden: string[], hiddenBy: '' | 'loose' | 'pair' }} Passport
 * hidden are sections that exist only inside a ``` code block (hiddenKeys, t614, t622): the window does not see them, a write refuses.
 * hiddenBy is why: loose means a ``` without a pair above, pair means a ``` pair around the section.
 * @typedef {{ root: string, lang: string, exists: boolean, passport: Passport | null, phases: Phase[], cards: Card[], inbox: string[], decisions: Decision[],
 *   counter: { t: number, d: number }, alike: Record<string, string>, lost: Record<string, string>, errors: Problem[], warnings: Problem[] }} Board
 * lang is the board language from the lang: of the passport (t1429): uk, en, de or '' for Russian. Card values in Board are always Russian words.
 * counter is the last issued numbers counting files: the next card number is counter.t + 1.
 * alike is an "Inbox" card → the number of a card with the same or a very similar title (t516): the mark "similar to tNN".
 */

/** Value comparison: case-insensitive, the Russian yo as ye, apostrophes ’ ʼ ` as ' (the Ukrainian spelling of "review", t1429). @param {string} s */
const norm = (s) => s.trim().toLowerCase().replace(/ё/g, 'е').replace(/[’ʼ`]/g, "'");
/**
 * A value from the allowed list in canonical form (the Russian word) or ''. A word of another board language and a spelling from ALIASES are the same value (t1429).
 * @param {string[]} list @param {string} v
 */
const canon = (list, v) => list.find((x) => norm(x) === norm(v))
  || list.find((x) => [...(WORDS[x] || []), ...(ALIASES[x] || [])].some((w) => norm(w) === norm(v))) || '';
/** What head-keys.js takes from here. Only the words of WORDS: a spelling from ALIASES is made for another key ("orchestrator" is the program in for:). */
const HEAD_WORDS = { canon: (/** @type {string[]} */ list, /** @type {string} */ v) => list.find((x) => [x, ...(WORDS[x] || [])].some((w) => norm(w) === norm(v))) || '', say, warnSay, blank: (/** @type {string} */ v) => blank(v) };
/** A yes or a no of a header by a word of any board language: the Russian word, or '' for an empty value and any other word. @param {unknown} v */
const yesNo = (v) => HEAD_WORDS.canon(headKeys.YES_NO, String(v || ''));
/** The value of a header key is "yes", in any board language. @param {unknown} v */
const isYes = (v) => yesNo(v) === 'да';
/** The remark about a wrong value of a card key from head-keys.js, in the board language, or ''. @param {string} key @param {string} v @param {string} [lang] */
const badHeadKey = (key, v, lang = '') => headKeys.badKey(key, v, lang, HEAD_WORDS);
/** The remarks about card keys that miss their required reason, in the board language; name is how a key is called. @param {Record<string, unknown>} head @param {string} [lang] @param {(key: string) => string} [name] */
const noHeadReason = (head, lang = '', name) => headKeys.noReason(head, lang, HEAD_WORDS, name);
/** The right items of a card key of the form list, as the program keeps them. @param {string} key @param {string} v @returns {string[]} */
const headList = (key, v) => headKeys.readList(key, v, HEAD_WORDS).got;
/** Who found an error (t1637): a word of any board language → the Russian word from BUG_BY or ''. The value of the --bug-by flag is checked by it. @param {string} v */
const bugByWord = (v) => canon(BUG_BY, v);
/**
 * Parsing the tested value (t1642): words separated by commas, in any board language. The value of the --tested flag is checked by it, and so is card reading.
 * @param {string} v @returns {{ words: string[], bad: string[] }} words are Russian words without repeats, in TESTED order
 */
function testedWords(v) {
  const parts = list(String(v || ''));
  const known = parts.map((s) => canon(TESTED, s));
  return { words: TESTED.filter((x) => known.includes(x)), bad: parts.filter((_, i) => !known[i]) };
}
/** A dash and empty mean an empty value. @param {string} v */
const blank = (v) => (/^[—–-]?$/.test(v.trim()) ? '' : v.trim());
/** A real date YYYY-MM-DD: 2026-13-45 is not. @param {string} v */
const isDay = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; return !!d && d.toISOString().slice(0, 10) === v; };
/** @param {string} v */
const list = (v) => { const m = /^\[(.*)\]$/.exec(v.trim()); return (m ? m[1] : v).split(',').map((s) => s.trim()).filter(Boolean); };

/** The verdict in a review text (t1075): cases and number: "were not needed", "did not help" (t1082), "helped"; the Russian "was useful" without "not" counts as helped. @param {string} s */
const verdictOf = (s) => {
  const t = norm(s);
  if (/не\s+открыв/.test(t)) return VERDICTS[3];
  if (/не\s+(пригод|помог)/.test(t)) return VERDICTS[1];
  if (/неверн/.test(t)) return VERDICTS[2];
  return /(^|[^а-я])(помог|пригод)/.test(t) ? VERDICTS[0] : '';
};
/** A review without a count but not a typo: "taken into account", "not relevant", "did not open", an explanation after a dash or in brackets. */
const NEUTRAL = /учтен|соблюд|относ|касал|касает|влия|справочн|прочитан|сведени|не запускал|не было|ничего|заведен|создан|затронут|понадоб|договор|[—(]/;
/** A record number in a review: d<N> of the board or s<N> of the shared base. */
const USED_ID = /(?<![a-zа-яё\d-])[ds]\d{1,6}(?![\d-])/gi;
/** "How it helped" (t1433): at least this many words of 3 characters or more, besides numbers and verdict words. */
const HELP_WORDS = 2;
/** The words of "how it helped": without record and card numbers, without "helped", "was useful". @param {string} s */
const helpWords = (s) => (s.match(/[\p{L}\p{N}_]{3,}/gu) || []).filter((w) => !/^[dst]\d+$/i.test(w) && !/^(помог|пригод)/i.test(norm(w))).length;
/**
 * A part of a review of the new form (t1433): "helped: d12, d13 — how" or "d12 helped — how" ("d12 helped: how"). Everything after the dash is an explanation:
 * numbers and words in it are not parsed ("the same cause as in d40"). A part of another form is null, it is parsed by pieces, as before t1433.
 * @param {string} part @returns {{ ids: string[], tail: string } | null}
 */
function helpPart(part) {
  const s = part.trim();
  const dash = headKeys.atDash(s, /[-—–]/g);
  /** @type {string} */
  let head;
  let tail = '';
  if (dash) { head = dash.before; tail = dash.after; }
  else {
    const c = /^(.*?помог[а-яё]*)\s*:\s*(.*)$/i.exec(s);
    if (!c || /^помог/i.test(c[1].trim())) return null;
    head = c[1]; tail = c[2];
  }
  const ids = head.match(USED_ID) || [];
  const rest = norm(head.replace(USED_ID, ' ').replace(/(^|\s)и(?=\s|$)/g, ' ').replace(/[\s,:.]/g, ''));
  return ids.length && /^помог(ла|ли|ло)?$/.test(rest) ? { ids, tail } : null;
}
/**
 * Parsing the used field (t836, softer since t1075): "d1, d284, d285 were not needed; d2 taken into account (opus)". A review is parts separated by ";",
 * a part is pieces separated by commas. d<N> without words wait for the verdict of the next piece; the first verdict of a piece is taken by all the waiting ones.
 * s<N> is a record of the shared base (t698), like d<N>. t<N>, brackets and explanations give no warning. A warning: d<N> without a verdict up to the end of the review; d<N> with an unknown word
 * ("d5 good"); the first piece of a part without d<N>, t<N> and a verdict ("nonsense"). Pieces after an explanation are its continuation.
 * t1433: the part "helped: d12 — how" is parsed by helpPart. The strict parse (the default, kermach roadmap close) also requires "how": "helped" without
 * HELP_WORDS words of explanation is a warning, and close refuses with code 1. soft is board reading: old cards with "d12 helped" are read without warnings.
 * @param {string} v @param {Record<string, string>} used @param {boolean} [soft]
 */
function usedWarn(v, used, soft = false) {
  const warn = [];
  /** @type {string[]} */
  let wait = [];
  let waitText = '';
  const how = (/** @type {string[]} */ ids) => `помогла: ${ids.map((d) => d.toLowerCase()).join(', ')} — чем помогла`;
  for (const part of v.replace(/^\[(.*)\]$/, '$1').split(';')) {
    const hp = helpPart(part);
    if (hp) {
      for (const d of hp.ids) used[d.toLowerCase()] = VERDICTS[0];
      // The warning line goes into the quotes of kermach roadmap close: the quote right after the part is its own, the last one is closed by close after the sample.
      if (!soft && helpWords(hp.tail) < HELP_WORDS) warn.push(`${part.trim()}» — мало сказано, чем помогла: нужно не меньше ${HELP_WORDS} слов, например «${how(hp.ids)}`);
      continue;
    }
    let prose = false;
    for (const s of part.split(',').map((x) => x.trim()).filter(Boolean)) {
      const ds = s.match(USED_ID) || [];
      const ts = /(?<![a-zа-яё\d-])t\d{1,6}(?!\d)/i.test(s);
      const words = s.replace(/(?<![a-zа-яё\d-])[dst]\d{1,6}(?!\d)/gi, '').replace(/(^|\s)и(?=\s|$)/g, ' ').replace(/[\s.:—–/()-]/g, '');
      const verdict = verdictOf(s);
      // t1433: "d12 helped" as a piece without an explanation is a refusal in the strict parse: the agent writes how it helped.
      if (verdict === VERDICTS[0] && !soft && helpWords(s) < HELP_WORDS) warn.push(`${s}» — не сказано, чем помогла: нужно не меньше ${HELP_WORDS} слов, например «${how([...wait, ...ds])}`);
      if (verdict) { for (const d of [...wait, ...ds]) used[d.toLowerCase()] = verdict; wait = []; waitText = ''; prose = true; continue; }
      if (!words) { wait.push(...ds); waitText = waitText ? `${waitText}, ${s}` : s; continue; }
      const loose = NEUTRAL.test(norm(s));
      if (ds.length || wait.length) { if (!loose) warn.push(waitText ? `${waitText}, ${s}` : s); }
      else if (!prose && !ts && !loose) warn.push(s);
      wait = []; waitText = ''; prose = true;
    }
  }
  if (wait.length) warn.push(waitText);
  return warn;
}

/** Path rel goes up: ".." or ".." and a separator, not a name like "..something" (t1196, d207 in). @param {string} rel */
const up = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`);

/** The project board folder. @param {string} project */
function root(project) {
  if (typeof project !== 'string' || !path.isAbsolute(project)) throw new Error('папка проекта — полный путь');
  return path.join(path.resolve(project), DIR);
}

/** A path inside the board folder; otherwise an error. @param {string} dir @param {string} name */
function inside(dir, name) {
  // t1871: the answer depends only on two strings: a path already recognized as own is not checked again: path.relative on 2000 files
  // of a real board cost ~100 ms on every board read. A foreign path does not go into memory and gives an error every time.
  // t1997: memory by folders: joining "folder\nname" for every file cost ~10 ms on a board of 10,000 files, and a shared limit for all windows cleared everything at once.
  let m = INSIDE.get(dir);
  const was = m && m.get(name);
  if (was !== undefined) return was;
  const file = path.join(dir, name);
  const rel = path.relative(dir, file);
  if (!rel || up(rel) || path.isAbsolute(rel) || rel.includes(path.sep)) throw new Error(`путь вне папки доски: ${name}`);
  if (!m) {
    // More than 64 board folders: the oldest goes away. The limit is here, not a constant nearby: the t1871 probe runs the text of this function separately.
    for (const old of INSIDE.keys()) { if (INSIDE.size < 64) break; INSIDE.delete(old); }
    m = new Map();
    INSIDE.set(dir, m);
  }
  if (m.size >= 20000) m.clear();
  m.set(name, file);
  return file;
}
/** Paths recognized as own by inside (t1871): folder → name → full path. @type {Map<string, Map<string, string>>} */
const INSIDE = new Map();

/** The board folder does not lead outside the project (a link or junction). @param {string} project @param {string} dir */
function ownRoot(project, dir) {
  const real = fs.realpathSync(dir);
  const base = fs.realpathSync(path.resolve(project));
  const rel = path.relative(base, real);
  if (up(rel) || path.isAbsolute(rel)) throw new Error(`папка доски ведёт за пределы проекта: ${real}`);
}

/**
 * The board folder for writing: the project exists, and no part of the way to the folder is a link (own-files.js). dir is another folder beside the board one (goal.js).
 * @param {string} project @param {string} [dir]
 */
function ensureRoot(project, dir = root(project)) {
  if (!alive.ok(path.resolve(project)) || !fs.statSync(path.resolve(project)).isDirectory()) throw new Error(`нет папки проекта ${project}`);
  own.folder(path.resolve(project), path.relative(path.resolve(project), dir));
  return dir;
}

/** Parsing a file text: lines, the end of each line, the header. @param {string} text @returns {Parsed} */
function parse(text) {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const body = bom ? text.slice(1) : text;
  const parts = body.split(/(\r?\n)/);
  const lines = parts.filter((_, i) => i % 2 === 0);
  const ends = parts.filter((_, i) => i % 2 === 1);
  // The ending of new lines is what most file lines have, on a tie \r\n (t638): one stray \r\n in an LF file does not make an edit CRLF.
  const crlf = ends.filter((e) => e === '\r\n').length;
  const eol = crlf && crlf >= ends.length - crlf ? '\r\n' : '\n';
  /** @type {Parsed} */
  const p = { bom, eol, lines, ends, head: null, headEnd: 0, error: '' };
  if (lines[0].trim() !== '---') return p;
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (close < 0) { p.error = 'сломанная шапка: нет закрывающей строки ---'; p.errT = [p.error, {}]; return p; }
  /** @type {HeadLine[]} */
  const head = [];
  for (let i = 1; i < close; i++) {
    const l = lines[i];
    if (!l.trim() || l.trimStart().startsWith('#')) continue;
    const m = KEY_RE.exec(l);
    // A lone \r inside a line is shown by an editor as a break: a person sees two lines, the second without "key:". The card is not read, \r in the error text is visible (t641).
    const cr = /\r/.test(l.trim());
    if (!m || cr) {
      const why = cr ? 'внутри строки одиночный \\r (возврат каретки): редактор показывает его как перенос строки, уберите его' : 'нужно «ключ: значение», ключ латиницей';
      const vars = { n: String(i + 1), l: l.slice(0, 60).replace(/\r/g, '\\r') };
      p.error = `сломанная шапка, строка ${vars.n}: «${vars.l}» — ${why}`;
      p.errT = [cr ? 'сломанная шапка, строка {n}: «{l}» — внутри строки одиночный \\r (возврат каретки): редактор показывает его как перенос строки, уберите его' : 'сломанная шапка, строка {n}: «{l}» — нужно «ключ: значение», ключ латиницей', vars];
      return p;
    }
    if (head.some((h) => h.key === m[1])) { p.error = `сломанная шапка: ключ ${m[1]} дважды`; p.errT = ['сломанная шапка: ключ {k} дважды', { k: m[1] }]; return p; }
    head.push({ key: m[1], value: m[2].trim(), line: i });
  }
  p.head = head;
  p.headEnd = close + 1;
  return p;
}

/**
 * A code block fence: a line of three or more ` (indent up to 3 spaces). No more ` later in the line:
 * a line "```npm test``` — a command" is code inside a line, not a block start (t615, as in CommonMark).
 */
const FENCE = /^ {0,3}(`{3,})(?![^`]*`)/;
/** Empty lines at the edges are removed, the indent of the first line stays: a code block with an indent starts with it (t616). @param {string} s */
const edges = (s) => s.replace(/^(?:[ \t]*\n)+/, '').trimEnd();
/** A card or phase field value: a dash and empty are empty, the indent of a code block line at the start stays. @param {string} v */
const fieldValue = (v) => (/^[—–-]?$/.test(v.trim()) ? '' : edges(v));

/**
 * A label at the start of a line: the field key and the rest of the line. The label is Russian or in the board language lang (t1429): "Why:" in the free text
 * of a Russian card is not a new field. @param {Record<string, string>} fields @param {string} line @param {string} [lang]
 */
function label(fields, line, lang = '') {
  const i = line.indexOf(':');
  if (i < 1) return null;
  const name = norm(line.slice(0, i));
  for (const [key, title] of Object.entries(fields)) if (norm(title) === name || (lang && norm(say(title, lang)) === name)) return { key, rest: line.slice(i + 1).trim() };
  return null;
}

/**
 * Body fields with labels: a field runs to the next label, an empty line or a heading. The first occurrence of a label is the main one.
 * Lines of a ``` code block are the field text as is (t610): a label, "#" and an empty line in a block do not end the field and do not become a field.
 * @param {Parsed} p @param {Record<string, string>} fields @param {string} [lang] the board language: labels in it are labels too (t1429)
 */
function spans(p, fields, lang = '') {
  /** @type {Record<string, Span>} */
  const out = {};
  const { lines } = p;
  const code = codeMask(lines, p.headEnd);
  for (let i = p.headEnd; i < lines.length; i++) {
    const m = code[i] ? null : label(fields, lines[i], lang);
    if (!m) continue;
    let end = i + 1;
    while (end < lines.length && (code[end] || (lines[end].trim() && !lines[end].startsWith('#') && !label(fields, lines[end], lang)))) end++;
    // Line n of a list is file line i + n (the zeroth is the rest of the label line, it is not in a block).
    const vals = [m.rest, ...lines.slice(i + 1, end).map((l, n) => (code[i + 1 + n] ? l : l.trim()))];
    if (!out[m.key]) out[m.key] = { key: m.key, start: i, end, value: vals.filter((l, n) => l || code[i + n]).join('\n') };
    i = end - 1;
  }
  return out;
}

/**
 * Lines inside ``` code blocks (t607): code[i] true is a block line, with the fences. A block is closed by a line of ``` no shorter than the opening one.
 * An unclosed ``` is not a block: otherwise one extra line would hide everything below, and "Save" would append a second section.
 * loose is the line of the last ``` without a pair or -1.
 * @param {string[]} lines @param {number} [from]
 */
function fences(lines, from = 0) {
  const out = lines.map(() => false);
  let open = -1, len = 0;
  for (let i = from; i < lines.length; i++) {
    const m = FENCE.exec(lines[i]);
    if (open < 0) { if (m) { open = i; len = m[1].length; } continue; }
    if (m && m[1].length >= len && !lines[i].slice(lines[i].indexOf(m[1]) + m[1].length).trim()) {
      for (let k = open; k <= i; k++) out[k] = true;
      open = -1;
    }
  }
  return { code: out, loose: open };
}

/** The mask of code block lines, as in fences. @param {string[]} lines @param {number} [from] */
const codeMask = (lines, from = 0) => fences(lines, from).code;

/**
 * A passport section heading "## …": the key ('' means not our section) and the name. A colon at the end (`## Journal:`) is the same section (t599).
 * The name is Russian or in the board language lang (t1429). @param {string} line @param {string} [lang]
 */
function secHead(line, lang = '') {
  // The name runs to a lone \r: "." does not take it, and `## Journal\r…` was not recognized (t642). The heading line in the file does not change: a section write does not touch it.
  const m = /^##[^\S\r]+(?:\d+[.)]?[^\S\r]*)?([^\r]+?)[^\S\r]*:?[^\S\r]*(?:\r[\s\S]*)?$/.exec(line);
  if (!m) return null;
  const name = norm(m[1]);
  return { key: Object.keys(PASSPORT).find((k) => { const t = PASSPORT[/** @type {keyof PASSPORT} */ (k)]; return norm(t) === name || (lang && norm(say(t, lang)) === name); }) || '', title: m[1] };
}

/** Passport sections "## …": a section up to the next heading. Headings inside code blocks are section text (t607). @param {Parsed} p @param {string} [lang] the board language */
function sections(p, lang = '') {
  /** @type {Record<string, Span & { title: string }>} */
  const out = {};
  const { lines } = p;
  const code = codeMask(lines, p.headEnd);
  for (let i = p.headEnd; i < lines.length; i++) {
    // A colon at the end (`## Journal:`) is the same section, otherwise "Save" would append a second one at the end.
    const m = code[i] ? null : secHead(lines[i], lang);
    if (!m) continue;
    let end = i + 1;
    while (end < lines.length && (code[end] || !/^#{1,2}\s/.test(lines[end]))) end++;
    const { key } = m;
    if (key && !out[key]) out[key] = { key, title: m.title, start: i, end, value: edges(lines.slice(i + 1, end).join('\n')) };
    i = end - 1;
  }
  return out;
}

/** A "# …" heading: the line number or -1. A "# …" inside a ``` code block is not a heading (t611). @param {Parsed} p */
function titleLine(p) {
  const code = codeMask(p.lines, p.headEnd);
  for (let i = p.headEnd; i < p.lines.length; i++) if (!code[i] && /^#\s+\S/.test(p.lines[i])) return i;
  return -1;
}

/**
 * The sections "## Portable conclusion" of a d<N> record (t988): from the heading to the next `#`/`##` or the end of the file.
 * A heading inside a code block is record text, as for the passport (t607). @param {string[]} lines @param {number} from
 */
function portSpans(lines, from) {
  const code = codeMask(lines, from);
  /** @type {{ start: number, end: number }[]} */
  const out = [];
  for (let i = from; i < lines.length; i++) {
    const m = code[i] ? null : secHead(lines[i]);
    if (!m || norm(m.title) !== norm(PORTABLE)) continue;
    let end = i + 1;
    while (end < lines.length && (code[end] || !/^#{1,2}\s/.test(lines[end]))) end++;
    out.push({ start: i, end });
    i = end - 1;
  }
  return out;
}

/**
 * Passport sections or card and phase fields that exist only inside a ``` code block (t614, t622): the window does not see them,
 * and "Save" would append a second section with the same name at the end.
 * Two cases. A ``` without a pair (t614): by the Markdown rule it pairs with the nearest ``` below. All ``` in pairs (t622): two stray ``` around a section
 * cannot be told from a passport sample in a block by the file, so it is also a warning and a write refusal, not silence. If the section exists outside a block too, it is a sample, all as usual.
 * @param {string} kind @param {Parsed} p @param {string} [lang] the board language @returns {string[]}
 */
function hiddenKeys(kind, p, lang = '') {
  if (kind !== 'passport' && kind !== 't' && kind !== 'f') return [];
  const { code } = fences(p.lines, p.headEnd);
  const fields = kind === 't' ? CARD_FIELDS : PHASE_FIELDS;
  const has = kind === 'passport' ? sections(p, lang) : spans(p, fields, lang);
  /** @type {string[]} */
  const out = [];
  for (let i = p.headEnd; i < p.lines.length; i++) {
    if (!code[i]) continue;
    const m = kind === 'passport' ? secHead(p.lines[i], lang) : label(fields, p.lines[i], lang);
    if (m && m.key && !has[m.key] && !out.includes(m.key)) out.push(m.key);
  }
  return out;
}

/** Whether the file has a ``` without a pair: then the hidden thing comes from it (t614), otherwise from a ``` in a pair (t622). @param {Parsed} p */
const looseFence = (p) => fences(p.lines, p.headEnd).loose >= 0;

// The sign text is [\s\S], not ".": "." does not take a lone \r, and the sign "a\rb" would vanish from the board (t640). There is no \n in a line: the file is split by it.
const CRIT_RE = /^[-*]\s*\[([ xXхХ]?)\]\s*([\s\S]*)$/;
/**
 * Sign lines of a field in the file: one rule for reading and for a click (t607): lines inside ``` code blocks are not signs.
 * On the label line a sign may stand after the colon: "Readiness signs: - [ ] …".
 * @param {Parsed} p @param {Span} sp @returns {{ i: number, text: string, done: boolean }[]}
 */
function critLines(p, sp) {
  const code = codeMask(p.lines, p.headEnd);
  const out = [];
  for (let i = sp.start; i < sp.end; i++) {
    if (code[i]) continue;
    const l = i === sp.start ? p.lines[i].slice(p.lines[i].indexOf(':') + 1) : p.lines[i];
    const m = CRIT_RE.exec(l.trim());
    if (m) out.push({ i, text: m[2].trim(), done: m[1].trim() !== '' });
  }
  return out;
}

/** The readiness signs of a field. @param {Parsed} p @param {Span} sp @returns {Criterion[]} */
function criteria(p, sp) {
  return critLines(p, sp).map(({ text, done }) => ({ text, done }));
}

/**
 * Signs line by line (t513): the number of signs in the field matched the new list: each sign line is compared with its own.
 * The same text means only the mark in brackets changes, a different one means the line is written anew. If the number does not match: false, the field is written whole.
 * Sign lines are the same as the window showed (critLines): a sign in a code block is not marked.
 * @param {Parsed} p @param {Span} sp @param {{ text: string, done: boolean }[]} list
 */
function markCriteria(p, sp, list) {
  const { lines } = p;
  const at = critLines(p, sp).map((c) => c.i);
  if (at.length !== list.length) return false;
  at.forEach((i, n) => {
    const head = i === sp.start ? lines[i].slice(0, lines[i].indexOf(':') + 1) : '';
    const l = lines[i].slice(head.length);
    const m = /** @type {RegExpExecArray} */ (CRIT_RE.exec(l.trim()));
    const want = list[n];
    if (m[2].trim() !== want.text.trim()) lines[i] = `${head}${head ? ' ' : ''}- [${want.done ? 'x' : ' '}] ${want.text.trim()}`;
    else if ((m[1].trim() !== '') !== !!want.done) lines[i] = head + l.replace(/\[([ xXхХ]?)\]/, want.done ? '[x]' : '[ ]');
  });
  return true;
}

/** The header as an object. @param {Parsed} p */
const headObj = (p) => Object.fromEntries((p.head || []).map((h) => [h.key, h.value]));

/** An MCP server name in the passport setting: like MCP_NAME of the core (terminals.js). */
const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** Case-insensitive, the Russian yo as ye. @param {string} s */
const low = (s) => s.trim().toLowerCase().replace(/ё/g, 'е');
/**
 * The light start of a card agent (t1322): passport header keys. card_mcp: all | none | a name, names are the agent MCP servers;
 * card_skills: yes | no: skills and "/" commands. The words are read in any board language. With no key it means "yes", as before t1322. A wrong value is a warn, the key does not act.
 * card_mcp without a key (t1753) means "none": MCP servers are given to a card by its mcp field (agents.cardMcp), "all" only by the word in the passport.
 * mcpSet means the card_mcp key is set and acts.
 * @param {Record<string, string>} h the passport header
 * @returns {{ mcp: 'все' | 'никаких' | string[], mcpSet: boolean, skills: boolean, check: boolean, warn: string[] }}
 */
function startOf(h, lang = '') {
  /** @type {{ mcp: 'все' | 'никаких' | string[], mcpSet: boolean, skills: boolean, check: boolean, warn: string[] }} */
  const out = { mcp: 'никаких', mcpSet: false, skills: true, check: true, warn: [] };
  const m = HEAD_WORDS.canon(['все', 'никаких'], h.card_mcp || '');
  if (m === 'никаких') out.mcpSet = true;
  else if (m === 'все') { out.mcp = 'все'; out.mcpSet = true; }
  else if (low(h.card_mcp || '')) {
    const names = String(h.card_mcp).split(',').map((x) => x.trim()).filter(Boolean);
    const bad = names.filter((n) => !MCP_NAME.test(n));
    if (bad.length || names.length > 16) out.warn.push(warnSay('card_mcp «{s}»: нужно «все», «никаких» или до 16 имён MCP-серверов через запятую{bad} — ключ не действует', lang, { s: h.card_mcp, bad: bad.length ? warnSay(', неверно: {v}', lang, { v: bad.join(', ') }) : '' }));
    else { out.mcp = [...new Set(names)]; out.mcpSet = true; }
  }
  const k = yesNo(h.card_skills);
  if (k === 'нет') out.skills = false;
  else if (!k && low(h.card_skills || '')) out.warn.push(warnSay('card_skills «{s}»: нужно «да» или «нет» — ключ не действует', lang, { s: h.card_skills }));
  // The card checker (t1330): card_check "no" means a closed card is not checked.
  const g = yesNo(h.card_check);
  if (g === 'нет') out.check = false;
  else if (!g && low(h.card_check || '')) out.warn.push(warnSay('card_check «{s}»: нужно «да» или «нет» — ключ не действует', lang, { s: h.card_check }));
  return out;
}

/** A passport without a single filled section (t1397): the warning text or ''. @param {Record<string, { text: string }>} secs */
function passportGap(secs, lang = '') {
  return Object.keys(PASSPORT).some((k) => secs[k] && secs[k].text) ? ''
    : warnSay('паспорт проекта пуст: нет ни одного заполненного раздела из {n} — агенты карт получат пустую часть 2 промпта; заполните разделы в окне «Паспорт»', lang, { n: String(Object.keys(PASSPORT).length) });
}

/**
 * Whether the passport is empty before a card launch (t1397): only passport.md, without a full read (d449). No passport is also empty.
 * @param {string} project @returns {string} a warning or ''
 */
function passportEmpty(project) {
  let text;
  try {
    const f = path.join(root(project), 'passport.md');
    if (fs.statSync(f).size > MAX_SIZE) return '';
    text = fs.readFileSync(f, 'utf8');
  } catch { return `паспорта проекта нет (passport.md) — агент карты получит пустую часть 2 промпта`; }
  const p = parse(text);
  if (p.error) return '';
  // t1451: sections also in the board language from the header (lang: en): a passport with English headings is not empty.
  return passportGap(Object.fromEntries(Object.entries(sections(p, langCode(headObj(p).lang))).map(([k, v]) => [k, { text: v.value }])));
}

/**
 * The card agent start setting of a project (t1322): only the passport.md header: a full board read is synchronous and slow (d449).
 * No passport, an unreadable file or a broken header means as before t1322; a broken header goes into warn.
 * @param {string} project
 */
function cardStart(project) {
  let text;
  try {
    const f = path.join(root(project), 'passport.md');
    if (fs.statSync(f).size > MAX_SIZE) return { ...startOf({}), warn: ['passport.md больше 256 КБ — настройка старта агента не прочитана'] };
    text = fs.readFileSync(f, 'utf8');
  } catch { return startOf({}); }
  const p = parse(text);
  if (p.error) return { ...startOf({}), warn: [`passport.md: ${p.error} — настройка старта агента не прочитана`] };
  return startOf(headObj(p));
}

/** The board language by the passport.md text (t1429): the lang: header field; no field or a broken header means '' (Russian). @param {string} text */
function langOfText(text) {
  const p = parse(text);
  return p.error ? '' : langCode(headObj(p).lang);
}

/** The project board language (t1429): only the passport.md header, without a full read (d449). No passport means '' (Russian). @param {string} project */
function boardLang(project) {
  try { return langOfText(readCached(path.join(root(project), 'passport.md'))); } catch { return ''; }
}

/** The command that checks the whole project, check_all in the passport.md header; none means ''. @param {string} project */
function checkAll(project) {
  try { const p = parse(readCached(path.join(root(project), 'passport.md'))); return p.error ? '' : String(headObj(p).check_all || '').trim(); } catch { return ''; }
}

/**
 * Roadmap modes (t2174, step 1): files modes\<id>.md next to the plugin code: a header with switches (launch, worker, task-…).
 * Only built-in ones: they are not read from the project folder and the data folder (a foreign mode is a foreign task for the main session with the person's rights).
 * Translations are modes\<id>.<lang>.md, only title and about are taken from them. The code asks for a switch, not for a mode name.
 * The passport mode: line is only read at step 1: writing it (OWN_HEAD.passport) and showing it in the panel are steps 2 and 3.
 * @typedef {{ id: string, file: string, head: Record<string, string>, default: boolean, aliases: string[] }} Mode
 */
const MODES_DIR = path.join(__dirname, 'modes');
/** @type {Mode[] | null} */
let MODES = null;
/** Built-in modes, parsed once per process life: the files next to the code change only with a program update. @returns {Mode[]} */
function modes() {
  if (MODES) return MODES;
  /** @type {Mode[]} */
  const out = [];
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(MODES_DIR).filter((n) => /^[a-z][a-z0-9-]*\.md$/.test(n)).sort(); } catch { /* no folder: no modes */ }
  for (const n of names) {
    const p = parse(fs.readFileSync(path.join(MODES_DIR, n), 'utf8'));
    if (p.error) { sayMode(`roadmap: режим ${n} не прочитан: ${p.error}`); continue; }
    const head = headObj(p);
    const id = String(head.id || '').trim();
    if (!id) { sayMode(`roadmap: в режиме ${n} нет id: — пропущен`); continue; }
    const aliases = [id, head.title || '', ...String(head.aliases || '').split(',')].map((s) => low(s)).filter(Boolean);
    out.push({ id, file: path.join(MODES_DIR, n), head, default: low(head.default || '') === 'да', aliases });
  }
  MODES = out;
  return out;
}
/** A mode by the name from the mode: line (id, title or aliases, case-insensitive); an unknown one is null. @param {unknown} v @returns {Mode | null} */
function modeByName(v) {
  const s = low(String(v || ''));
  return (s && modes().find((m) => m.aliases.includes(s))) || null;
}
/** The default mode: with default: yes in the header (the tabs.md file, "Tabs"). @returns {Mode} */
function modeDefault() {
  const all = modes();
  const m = all.find((x) => x.default) || all[0];
  if (!m) throw new Error(`нет файлов режимов в ${MODES_DIR}`);
  return m;
}
/** Unknown mode: values already named in the journal: board → value. @type {Map<string, string>} */
const MODE_SAID = new Map();
/**
 * The project mode (t2174): the mode: line in the passport header of the board, next to lang:. No line means the default mode.
 * An unknown value means the default mode and one journal line per board and value, without a crash.
 * @param {string} project @returns {Mode}
 */
function projectMode(project) {
  let v = '';
  try { const p = parse(readCached(path.join(root(project), 'passport.md'))); if (!p.error) v = String(headObj(p).mode || '').trim(); } catch { /* no passport */ }
  if (!v) return modeDefault();
  const m = modeByName(v);
  if (m) return m;
  const d = modeDefault();
  const key = root(project);
  if (MODE_SAID.get(key) !== v) {
    MODE_SAID.set(key, v);
    const line = `roadmap: в паспорте ${path.join(key, 'passport.md')} незнакомый режим «mode: ${v}» — работаю в режиме «${d.head.title || d.id}». Режимы: ${modes().map((x) => x.head.title || x.id).join(', ')}`;
    sayMode(line);
  }
  return d;
}
/**
 * The t1500 compatibility is the only place where the code knows a mode name: a phase with `solo: yes` in the header (kermach roadmap solo fN)
 * goes in the mode with this id, whatever the passport says. Phases started so are finished as before (the decision of the owner 27.11, q-modes-2).
 */
const PHASE_SOLO_MODE = 'solo';
/** A phase is marked `solo: yes` (t1500). @param {any} f */
const phaseSolo = (f) => !!f && isYes(f.extra && f.extra.solo);
/** The compatibility mode for `solo: yes` phases. @returns {Mode} */
function phaseSoloMode() {
  const m = modes().find((x) => x.id === PHASE_SOLO_MODE);
  if (!m) throw new Error(`нет режима ${PHASE_SOLO_MODE} в ${MODES_DIR}`);
  return m;
}
/**
 * Which mode a phase has (t2174): `solo: yes` in the phase header is the compatibility mode; otherwise the project mode from the passport; with no line, the default.
 * own is the project mode already taken in this pass (projectMode): the loop over phases does not parse the passport for every phase.
 * @param {string} project @param {any} f a board phase (no phase means the project mode) @param {Mode} [own] @returns {Mode}
 */
function phaseMode(project, f, own) {
  return phaseSolo(f) ? phaseSoloMode() : own || projectMode(project);
}
/** t2182: who makes cards besides a program tab: the main session itself (main) or its helper (subagent). The window watches the board and hands their "done" to the checker. */
const NO_TAB_WORKERS = ['main', 'subagent'];
/** The cards of the mode are not made by a program tab (worker: main or subagent). @param {Mode | null | undefined} m */
function noTabWorker(m) {
  return !!m && NO_TAB_WORKERS.includes(String(m.head.worker || '').trim());
}
/**
 * t2182: when the project mode was switched on: `mode-since: YYYY-MM-DD HH:MM` in the passport header (written by kermach roadmap mode). No line or a wrong one means 0.
 * The checker in the no-tabs project mode takes only cards that became "done" after this time (t2175).
 * @param {string} project @returns {number}
 */
function modeSince(project) {
  try { const p = parse(readCached(path.join(root(project), 'passport.md'))); if (!p.error) return stampMs(headObj(p)['mode-since']); } catch { /* no passport */ }
  return 0;
}
/** The mode title and line in the board language: modes\<id>.<lang>.md, with no translation from the mode header. @param {Mode} m @param {string} [lang] */
function modeSay(m, lang = '') {
  let t = m.head;
  if (lang && LANGS.includes(lang) && lang !== 'ru') {
    try { const p = parse(fs.readFileSync(path.join(MODES_DIR, `${m.id}.${lang}.md`), 'utf8')); if (!p.error) t = { ...m.head, ...headObj(p) }; } catch { /* no translation */ }
  }
  return { title: String(t.title || m.id), about: String(t.about || '') };
}

/** Header values whose word depends on the board language (t1429): file kind → key → allowed values. @type {Record<string, Record<string, string[]>>} */
const HEAD_LISTS = { t: { status: CARD_STATUS, kind: KINDS, human: HUMAN, bug_by: BUG_BY }, f: { status: PHASE_STATUS, health: HEALTH }, d: { type: DTYPES, how: HOW, for: FOR }, passport: {} };
/**
 * A header value for writing (t1429): a word from the list in the board language. A Russian board writes the Russian word as sent (case too),
 * a word of another language becomes Russian. An unknown value stays as is: the item check will reject it.
 * @param {string} kind @param {string} key @param {unknown} v @param {string} lang
 */
function headWord(kind, key, v, lang) {
  if (kind === 't' && headKeys.has(key)) return headKeys.writeKey(key, v, lang, HEAD_WORDS);
  // t1642: tested is a list of words. Each is written in the board language, an unknown one stays as is.
  if (kind === 't' && key === 'tested' && typeof v === 'string') return list(v).map((s) => { const c = canon(TESTED, s); return c ? say(c, lang) : s; }).join(', ');
  const of = HEAD_LISTS[kind] && HEAD_LISTS[kind][key];
  if (!of || typeof v !== 'string') return v;
  const c = canon(of, v);
  return c && (lang || norm(c) !== norm(v)) ? say(c, lang) : v;
}

/** The label of the "what a person should check" line in all languages (t1644): a board language change does not rewrite old lines. */
const HUMAN_LABEL = 'Не проверено человеком';
const HUMAN_LABELS = [HUMAN_LABEL, ...WORDS[HUMAN_LABEL]];
const HUMAN_DONE = ['проверил', ...WORDS['проверил']];
const HUMAN_SKIP = ['не нужно', ...WORDS['не нужно']];
const HUMAN_RE = new RegExp(`^\\s*(?:[-*]\\s+(?!\\[[ xX]\\]))?(?:${HUMAN_LABELS.join('|')})\\s*:(.*)$`, 'i');
/** The heading of the old form: a section instead of a line, items in it are the same thing (f19). */
const HUMAN_SEC = new RegExp(`^##\\s+(?:${HUMAN_LABELS.join('|')})\\s*:?\\s*$`, 'i');
/** The mark at the end of a part: [checked YYYY-MM-DD] or [not needed YYYY-MM-DD: reason], words in any of the four languages. */
const HUMAN_MARK = new RegExp(`\\s*\\[(${[...HUMAN_DONE, ...HUMAN_SKIP].join('|')})\\s+(\\d{4}-\\d{2}-\\d{2})(?::\\s*([^\\]]*))?\\]\\s*$`, 'i');
const isHumanSkip = (/** @type {string} */ w) => HUMAN_SKIP.some((x) => x.toLowerCase() === w.toLowerCase());
/**
 * Parts of one line: split by ";" outside brackets, quotes and `code`. A bracket without a pair does not split further: one long part is better than fragments.
 * @param {string} line @param {number} from from which character the value starts @returns {{ at: number, end: number }[]}
 */
function humanSplit(line, from) {
  /** @type {{ at: number, end: number }[]} */
  const out = [];
  let depth = 0, code = false, start = from;
  for (let i = from; i < line.length; i++) {
    const ch = line[i];
    if (ch === '`') code = !code;
    if (code) continue;
    if ('([«'.includes(ch)) depth++;
    else if (')]»'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ch === ';' && !depth) { out.push({ at: start, end: i }); start = i + 1; }
  }
  out.push({ at: start, end: line.length });
  return out;
}
/**
 * The "not needed" reason for a mark: one line without characters that break the parse of neighbor parts. ";" splits parts, "]" closes the mark,
 * a bracket or guillemet without a pair and a backtick in humanSplit would glue this part to the next one. Paired brackets and guillemets stay.
 * @param {unknown} why @returns {string}
 */
function humanReason(why) {
  const s = [...String(why || '').replace(/\s+/g, ' ').replace(/;/g, ',').replace(/\[/g, '(').replace(/\]/g, ')').replace(/`/g, '')];
  /** @type {number[]} */
  const open = [];
  /** @type {Set<number>} */
  const drop = new Set();
  s.forEach((ch, i) => {
    if (ch === '(' || ch === '«') open.push(i);
    else if ((ch === ')' || ch === '»') && open.pop() === undefined) drop.add(i);
  });
  for (const i of open) drop.add(i);
  return s.filter((_, i) => !drop.has(i)).join('').replace(/\s+/g, ' ').trim();
}
/**
 * What to show a person (t1644): parts of the "Not checked by a person: …" lines of a phase file. The part number is by order in the file, parts appended at the end
 * do not shift the numbers of earlier ones. Code blocks and `- [ ]` signs do not count: there they are words, not a line. The value "—" and "no" is not a part.
 * @param {string} id the phase number @param {Parsed} p
 * @returns {{ id: string, n: number, phase: string, text: string, state: 'open' | 'done' | 'skip', date: string, why: string, line: number, at: number, end: number }[]}
 */
function humanParts(id, p) {
  const code = codeMask(p.lines, p.headEnd);
  /** @type {ReturnType<typeof humanParts>} */
  const out = [];
  /** @param {number} i @param {number} from */
  const add = (i, from) => {
    for (const r of humanSplit(p.lines[i], from)) {
      const raw = p.lines[i].slice(r.at, r.end);
      if (/^\s*(?:[—–-]|нет|ні|none|keine)?\s*\.?\s*$/i.test(raw)) continue;
      const m = HUMAN_MARK.exec(raw);
      const text = (m ? raw.slice(0, m.index) : raw).trim();
      if (!text) continue;
      const n = out.length + 1;
      const end = r.at + raw.replace(/\s+$/, '').length;
      out.push({ id: `${id}.${n}`, n, phase: id, text, state: !m ? 'open' : isHumanSkip(m[1]) ? 'skip' : 'done', date: m ? m[2] : '', why: m ? String(m[3] || '').trim() : '', line: i, at: r.at, end });
    }
  };
  for (let i = p.headEnd; i < p.lines.length; i++) {
    if (code[i]) continue;
    const m = HUMAN_RE.exec(p.lines[i]);
    if (m) { add(i, p.lines[i].length - m[1].length); continue; }
    if (!HUMAN_SEC.test(p.lines[i])) continue;
    // The old form: a section up to the next heading. If there are items, the parts are they and a line without a marker is an explanation; if there are no items, all lines.
    let end = i + 1;
    while (end < p.lines.length && (code[end] || !/^#{1,2}\s/.test(p.lines[end]))) end++;
    const rows = [];
    for (let k = i + 1; k < end; k++) if (!code[k] && p.lines[k].trim() && !/^\s*[-*]\s+\[[ xX]\]/.test(p.lines[k])) rows.push(k);
    const bullet = (/** @type {number} */ k) => /^\s*[-*]\s+/.exec(p.lines[k]);
    const list = rows.some((k) => bullet(k)) ? rows.filter((k) => bullet(k)) : rows;
    for (const k of list) { const b = bullet(k); add(k, b ? b[0].length : 0); }
    i = end - 1;
  }
  return out;
}

/**
 * Checking and parsing one board file. Returns an item or an error text.
 * @param {string} kind t, f, d or passport @param {number} num @param {string} file @param {string} text
 * @param {string} [lang] the board language (t1429): field labels and passport sections in it are read equally with Russian ones; header values in any language
 * @returns {{ item: Card | Phase | Decision | Passport, warn?: string[] } | { error: string }}
 */
function item(kind, num, file, text, lang = '') {
  const p = parse(text);
  if (p.error) return { error: p.errT ? warnSay(p.errT[0], lang, p.errT[1]) : p.error };
  const name = path.basename(file);
  /** t1812: the error text in the board language, like warnings (WARN_TEXT); a Russian board uses the template as is. */
  const E = (/** @type {string} */ k, /** @type {Record<string, string>} */ v = {}) => ({ error: warnSay(k, lang, v) });
  const h = headObj(p);
  if (kind === 'passport') {
    const secs = sections(p, lang);
    /** @type {Passport['sections']} */
    const out = {};
    for (const [k, s] of Object.entries(secs)) out[k] = { title: s.title, text: s.value, empty: !s.value };
    const hidden = hiddenKeys(kind, p, lang);
    const st = startOf(h, lang);
    // t1397: a passport of only a header (card_mcp, card_skills): card agents go with an empty part 2, a warning on the board.
    const gap = passportGap(out, lang);
    const warn = gap ? [...st.warn, gap] : st.warn;
    // The passport says whether the full cards of the board must name their checks.
    const checks = yesNo(h.checks);
    if (!checks && blank(h.checks || '')) warn.push(warnSay('checks «{s}»: нужно «да» или «нет» — ключ не действует', lang, { s: h.checks }));
    return { item: { file, ...(checks === 'да' ? { checks: true } : {}), sections: out, missing: Object.keys(PASSPORT).filter((k) => !secs[k]), hidden, hiddenBy: hidden.length ? (looseFence(p) ? 'loose' : 'pair') : '' }, ...(warn.length ? { warn } : {}) };
  }
  if (!p.head) return E('нет шапки: файл начинается со строки ---');
  const id = `${kind}${num}`;
  const m = /^([tfd])(\d{1,6})$/.exec(h.id || '');
  if (!m) return h.id ? E('id «{v}» — нужно {p}<номер>', { v: h.id, p: kind }) : E('в шапке нет id');
  if (m[1] !== kind || Number(m[2]) !== num) return E('id {v} не совпадает с именем файла {name}', { v: h.id, name });
  const extra = Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'id' && !HEAD_KEYS[kind].includes(k)));
  const tl = titleLine(p);
  const title = tl < 0 ? '' : p.lines[tl].replace(/^#\s+/, '').trim();
  if (kind === 't') {
    const status = canon(CARD_STATUS, h.status || '');
    if (!status) return E('статус «{v}» неизвестен: допустимы {list}', { v: h.status || '', list: CARD_STATUS.map((w) => say(w, lang)).join(', ') });
    const kindOf = h.kind ? canon(KINDS, h.kind) : 'сделать';
    if (!kindOf) return E('вид работы «{v}» неизвестен: допустимы {list}', { v: h.kind, list: KINDS.map((w) => say(w, lang)).join(', ') });
    const human = h.human ? canon(HUMAN, h.human) : '';
    if (h.human && !human) return E('human «{v}»: допустимы {list}', { v: h.human, list: HUMAN.map((w) => say(w, lang)).join(', ') });
    const phase = blank(h.phase || '');
    if (phase && !/^f\d{1,6}$/.test(phase)) return E('phase «{v}» — нужно f<номер> или пусто', { v: phase });
    const depends = list(blank(h.depends || ''));
    const bad = depends.find((d) => !/^t\d{1,6}$/.test(d));
    if (bad) return E('{key}: «{v}» — нужно {p}<номер>', { key: 'depends', v: bad, p: 't' });
    // t836: a review of records: an agent typo does not hide a closed card but gives a warning.
    /** @type {Record<string, string>} */
    const used = {};
    const warn = [];
    for (const s of usedWarn(blank(h.used || ''), used, true)) warn.push(warnSay('used: «{s}» — нужно d<номер> и {v}', lang, { s, v: VERDICTS.map((w) => verdictSay(w, lang)).join(', ') }));
    const served = [];
    for (const s of list(blank(h.served || ''))) { if (/^d\d{1,6}$/.test(s)) served.push(s); else warn.push(warnSay('served: «{s}» — нужно d<номер>', lang, { s })); }
    const from = blank(h.from || '');
    if (from && !/^k\d{1,6}$/.test(from)) warn.push(warnSay('from: «{s}» — нужно k<номер> дела', lang, { s: from }));
    // t1637: a mark for counting errors, like used (t836): a typo does not hide a card from the board and the wave but gives a warning, which stats prints.
    const bugPhase = blank(h.bug_phase || '');
    if (bugPhase && !/^f\d{1,6}$/.test(bugPhase)) warn.push(warnSay('bug_phase: «{s}» — нужно f<номер> или пусто', lang, { s: bugPhase }));
    const bugWord = blank(h.bug_by || '');
    const bugBy = bugWord ? canon(BUG_BY, bugWord) : '';
    if (bugWord && !bugBy) warn.push(warnSay('bug_by: «{s}» — допустимы {v}', lang, { s: bugWord, v: BUG_BY.map((w) => say(w, lang)).join(', ') }));
    // t1642: like bug_by: a typo in the file does not hide a card but gives a warning. A refusal only by close.
    const tst = testedWords(blank(h.tested || ''));
    for (const s of tst.bad) warn.push(warnSay('tested: «{s}» — допустимы {v}', lang, { s, v: TESTED.map((w) => say(w, lang)).join(', ') }));
    const own = headKeys.readKeys(h, lang, HEAD_WORDS);
    warn.push(...own.warn);
    const sp = spans(p, CARD_FIELDS, lang);
    /** @type {Record<string, string>} */
    const fields = {};
    for (const k of Object.keys(CARD_FIELDS)) fields[k] = sp[k] ? fieldValue(sp[k].value) : '';
    // body (t1105) is the whole text after the heading in file order: fields, free lines, the sections "## Orchestrator answer". Part 4 of the prompt gives it.
    const body = (tl < 0 ? [] : p.lines.slice(tl + 1)).map((l) => l.replace(/\s+$/, '')).join('\n').trim();
    return { item: { id, num, file, title, phase, status, kind: kindOf, agent: blank(h.agent || ''), model: blank(h.model || ''), effort: canon(EFFORTS, h.effort || '') || blank(h.effort || ''),
      depends, human, created: h.created || '', closed: blank(h.closed || ''), source: blank(h.source || ''), used, served, fields, body, draft: isYes(h.draft), from: /^k\d{1,6}$/.test(from) ? from : '', bug_phase: /^f\d{1,6}$/.test(bugPhase) ? bugPhase : '', bug_by: bugBy, tested: tst.words, .../** @type {any} */ (own.fields), extra }, warn };
  }
  if (kind === 'f') {
    const status = canon(PHASE_STATUS, h.status || '');
    if (!status) return E('статус фазы «{v}» неизвестен: допустимы {list}', { v: h.status || '', list: PHASE_STATUS.map((w) => say(w, lang)).join(', ') });
    const hv = blank(h.health || '');
    const health = hv ? canon(HEALTH, hv.replace(/ая$/, 'ый').replace(/яя$/, 'ий')) : '';
    if (hv && !health) return E('здоровье «{v}»: допустимы {list} или пусто', { v: hv, list: HEALTH.map((w) => say(w, lang)).join(', ') });
    const sp = spans(p, PHASE_FIELDS, lang);
    const crit = sp.criteria ? criteria(p, sp.criteria) : [];
    return { item: { id, num, file, title, status, health, healthWhy: h.health_why || '', healthBy: h.health_by || '', healthAt: h.health_at || '',
      goal: sp.goal ? fieldValue(sp.goal.value) : '', criteria: crit, ready: crit.length > 0 && crit.every((c) => c.done), cards: [], extra,
      human: humanParts(id, p).map(({ at: _a, end: _e, ...x }) => x) } };
  }
  const type = canon(DTYPES, h.type || '');
  if (!type) return E('type «{v}»: допустимы {list}', { v: h.type || '', list: DTYPES.map((w) => say(w, lang)).join(', ') });
  const howV = blank(h.how || '');
  const how = howV ? canon(HOW, howV) : '';
  if (howV && !how) return E('how «{v}»: допустимы {list} или пусто', { v: howV, list: HOW.map((w) => say(w, lang)).join(', ') });
  const until = blank(h.until || ''), cancelled = blank(h.cancelled || '');
  if (until && !isDay(until)) return E('until «{v}» — нужна дата ГГГГ-ММ-ДД или пусто', { v: until });
  if (cancelled && !isDay(cancelled)) return E('cancelled «{v}» — нужна дата отмены ГГГГ-ММ-ДД или пусто', { v: cancelled });
  const repeats = list(blank(h.repeats || ''));
  const badRep = repeats.find((r) => !/^t\d{1,6}$/.test(r));
  if (badRep) return E('{key}: «{v}» — нужно {p}<номер>', { key: 'repeats', v: badRep, p: 't' });
  const differs = list(blank(h.differs || ''));
  const badDif = differs.find((r) => !/^d\d{1,6}$/.test(r));
  if (badDif) return E('{key}: «{v}» — нужно {p}<номер>', { key: 'differs', v: badDif, p: 'd' });
  const marks = list(blank(h.wrong || ''));
  const badWrong = marks.find((r) => !/^t\d{1,6}$/.test(r));
  if (badWrong) return E('{key}: «{v}» — нужно {p}<номер>', { key: 'wrong', v: badWrong, p: 't' });
  const stack = list(blank(h.stack || ''));
  const badStack = stack.find((s) => !STACK.test(s));
  if (badStack) return E('stack: «{v}» — имя темы, плагина или библиотеки: a-z, цифры, . - _ /, версия через @', { v: badStack });
  // t1002: a pattern is a generalization of records from from; approved is the day a person approved it; pattern: no means a person said "not a pattern" about the candidate center (t845).
  const from = list(blank(h.from || ''));
  const badFrom = from.find((r) => !/^d\d{1,6}$/.test(r));
  if (badFrom) return E('{key}: «{v}» — нужно {p}<номер>', { key: 'from', v: badFrom, p: 'd' });
  const approved = blank(h.approved || '');
  if (approved && !isDay(approved)) return E('approved «{v}» — нужна дата утверждения ГГГГ-ММ-ДД или пусто', { v: approved });
  const patV = blank(h.pattern || '');
  const pattern = yesNo(patV) === 'нет' ? 'нет' : '';
  if (patV && !pattern) return E('pattern «{v}»: допустимо нет или пусто', { v: patV });
  const globV = blank(h.global || '');
  if (globV && !isYes(globV)) return E('global «{v}»: допустимо да или пусто', { v: globV });
  // t1433: whom an agreement is for: the card agent or the program; empty means the agent.
  const forV = blank(h.for || '');
  const forW = forV ? canon(FOR, forV) : '';
  if (forV && !forW) return E('for «{v}»: допустимы {list} или пусто', { v: forV, list: FOR.map((w) => say(w, lang)).join(', ') });
  // t1628: a note was taken into a card: its number is in taken.
  const taken = blank(h.taken || '');
  if (taken && !/^t\d{1,6}$/.test(taken)) return E('taken «{v}» — нужно t<номер> или пусто', { v: taken });
  // t988: "## Portable conclusion" is not in text: the selection cut (t959), similarity (t835) and section() see only their own part of the record.
  const port = tl < 0 ? [] : portSpans(p.lines, tl + 1);
  const text0 = tl < 0 ? '' : p.lines.slice(tl + 1).filter((_, i) => !port.some((s) => i + tl + 1 >= s.start && i + tl + 1 < s.end)).join('\n').trim();
  const portable = port.map((s) => p.lines.slice(s.start + 1, s.end).join('\n').trim()).filter(Boolean).join('\n\n');
  // t836: "wrong" without a reason does not act: the record is given as before, and the board warnings show what is missing.
  const why = (/** @type {string} */ t) => new RegExp(`^Неверно \\(${t}\\):\\s*\\S`, 'm').test(text0);
  const wrong = marks.filter(why);
  const wrongBare = marks.filter((t) => !why(t));
  const warn = wrongBare.map((t) => warnSay('wrong: {t} без строки «Неверно ({t}): почему» — отметка не действует', lang, { t }));
  const tw = say(type, lang);
  if (type === 'паттерн' && !from.length) warn.push(warnSay('паттерн без from — не видно, из каких записей он собран', lang));
  if (type !== 'паттерн' && (from.length || approved)) warn.push(warnSay('{k} у записи «{type}» не действует — только у паттерна', lang, { k: from.length ? 'from' : 'approved', type: tw }));
  if (forW && type !== 'договорённость') warn.push(warnSay('for у записи «{type}» не действует — только у договорённости', lang, { type: tw }));
  if (taken && type !== 'заметка') warn.push(warnSay('taken у записи «{type}» не действует — только у заметки', lang, { type: tw }));
  if (taken && cancelled && type === 'заметка') warn.push(warnSay('заметка и взята в карту, и снята: считается снятой', lang));
  const dropLine = type === 'заметка' && cancelled ? NOTE_DROP.exec(text0) : null;
  return { item: { id, num, file, title, type, card: blank(h.card || ''), files: list(blank(h.files || '')), date: h.date || '', agent: blank(h.agent || ''), text: text0,
    stack, portable, how, until, repeats, cancelled, differs, wrong, wrongBare, from, approved, pattern, global: !!globV, for: forW, taken, dropWhy: dropLine ? dropLine[1].trim() : '', extra }, warn };
}

/** A safe board file read: not a link, not larger than the limit. @param {string} file */
function readSmall(file) {
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink()) throw new Error('ссылка на другой файл — не читаем');
  if (!st.isFile()) throw new Error('не файл');
  if (st.size > MAX_SIZE) throw new Error(`слишком большой: ${st.size} байт, предел ${MAX_SIZE}`);
  return fs.readFileSync(file, 'utf8');
}

/**
 * Board file texts by path (t1197): if a file did not change (mtime, ctime, size are the same), there is no need to open and read it again.
 * Opening a file in Electron costs ~5 ms per file while the antivirus does not know it: on a board of 950 files that is seconds.
 * Only for board reading: before writing a file we read it clean through readSmall.
 * t1997: the key and the warm-up mark v are for every board file, always; the text only for the last TEXTS_MAX board files (HELD).
 * The text of an old file is thrown away, the key stays, and read() takes the ready parse from PARSED without opening the file. Before, an overflow
 * cleared the memory of all windows whole, and a board of more than 5000 files was read whole and synchronously at every check: 5-9 s of the main process (t1994).
 * @type {Map<string, { key: string, text?: string, v?: number }>}
 */
const TEXTS = new Map();
/** How many texts to keep per board (t1997); before, per all windows together. */
const TEXTS_MAX = 5000;
/** How many boards to keep in memory (t1997): there is no "window closed" signal here. Above it, the board read longest ago leaves memory whole. */
const BOARDS_MAX = 16;
/**
 * Board folder → files whose text is in memory, oldest first (t1997). The order of the boards themselves is the read order: the one read longest ago is first.
 * @type {Map<string, Set<string>>}
 */
const HELD = new Map();

/** The program journal (t1997): board.js has none of its own: it is given by setLog or the opts.log of the watch. @type {((s: string) => void) | null} */
let LOG = null;
/** Boards with more texts than the limit (t1997): folder → whether the line is already in the journal. If there is no journal yet, the line waits for it. @type {Map<string, boolean>} */
const FULL = new Map();

/** The journal for board.js lines (t1997). @param {((s: string) => void) | null} f */
function setLog(f) {
  LOG = typeof f === 'function' ? f : null;
  sayFull();
  sayModes();
}

/** Lines about modes (t2174) said before the journal exists: the window gives the journal to the board at the first watch, and the mode is asked earlier. @type {string[]} */
const MODE_WAIT = [];
/** A line about a mode goes into the journal; if there is no journal yet, it waits for it (like FULL). @param {string} line */
function sayMode(line) {
  if (LOG) { try { LOG(line); } catch { /* the journal did not take the line */ } } else if (MODE_WAIT.length < 20) MODE_WAIT.push(line);
}
/** The waiting mode lines go into the journal when it appeared. */
function sayModes() {
  if (!LOG) return;
  for (const line of MODE_WAIT.splice(0)) { try { LOG(line); } catch { /* the journal did not take the line */ } }
}

/** The overflow line: one per board per process life (t1997). */
function sayFull() {
  if (!LOG) return;
  for (const [dir, said] of FULL) {
    if (said) continue;
    FULL.set(dir, true);
    try { LOG(`доска ${dir}: файлов больше ${TEXTS_MAX} — тексты давних файлов в памяти не держу; файл читается заново, только когда сменилось его время или размер`); } catch { /* the journal did not take the line */ }
  }
}

/**
 * Board files whose texts are in memory (t1997); touch means the board was just read, to the end of the board queue.
 * If there are more than BOARDS_MAX boards, the oldest leaves whole. @param {string} dir @param {boolean} touch
 */
function heldOf(dir, touch) {
  let s = HELD.get(dir);
  if (s && !touch) return s;
  if (s) HELD.delete(dir); else s = new Set();
  HELD.set(dir, s);
  for (const old of HELD.keys()) {
    if (HELD.size <= BOARDS_MAX) break;
    forget(old);
  }
  return s;
}

/** A board leaves memory whole (t1997): texts, keys, parses, "similar" and title words (t2014). The next read starts from files. @param {string} dir */
function forget(dir) {
  HELD.delete(dir);
  ALIKE_LAST.delete(dir);
  TITLES.delete(dir);
  for (const f of TEXTS.keys()) if (path.dirname(f) === dir) TEXTS.delete(f);
  for (const f of PARSED.keys()) if (path.dirname(f) === dir) PARSED.delete(f);
}

/**
 * An entry into TEXTS (t1997): the text goes to the end of the board queue. If there are more than TEXTS_MAX texts, the text of the oldest file is thrown away,
 * the key and the warm-up mark stay: warm-up and read() see that the file did not change and take the parse from PARSED.
 * @param {string} file @param {{ key: string, text?: string, v?: number }} hit
 */
function hold(file, hit) {
  TEXTS.set(file, hit);
  const dir = path.dirname(file);
  const s = heldOf(dir, false);
  s.delete(file);
  s.add(file);
  if (s.size <= TEXTS_MAX) return;
  let old = /** @type {string} */ (s.values().next().value);
  // The passport is not thrown away: its text is needed at every read (the board language), otherwise the first read after a warm-up of a big board would open it.
  if (path.basename(old) === 'passport.md') { s.delete(old); s.add(old); old = /** @type {string} */ (s.values().next().value); }
  s.delete(old);
  const e = TEXTS.get(old);
  if (e) e.text = undefined;
  if (!FULL.has(dir)) { FULL.set(dir, false); sayFull(); }
}

/** A file left the board (t1997): the key and the text go away. @param {string} file */
function drop(file) {
  TEXTS.delete(file);
  const s = HELD.get(path.dirname(file));
  if (s) s.delete(file);
}

/** Like readSmall, but an unchanged file is given from memory. @param {string} file */
function readCached(file) { return /** @type {string} */ (readKeyed(file, 0).text); }

/** The file mtime from the TEXTS key (t1701): without lstat; if the file is not in memory, undefined. @param {string} file @returns {number | undefined} */
function mtimeOf(file) {
  const w = TEXTS.get(file);
  return w ? Number(w.key.split(':')[0]) : undefined;
}

/**
 * The warm-up number that checked a TEXTS entry (t1711). read(project, { primed: true }) right after await prime() does no lstatSync
 * on files checked by this warm-up: 2000 synchronous lstat cost ~200 ms of the main process. A file changed between the warm-up and the read
 * will give a watch shot again and a new warm-up. @type {Map<string, number>}
 */
const PRIMED = new Map();
let primeGen = 0;

/**
 * The file text and key (mtime, ctime, size). trust is the warm-up number: an entry checked by it is given without lstat.
 * need = false (t1997) means only the key is needed: a text thrown out of memory is not read. parsedOf will read it if there is no parse.
 * @param {string} file @param {number} trust @param {boolean} [need] @returns {{ key: string, text?: string, v?: number }}
 */
function readKeyed(file, trust, need = true) {
  const was = TEXTS.get(file);
  if (trust && was && was.v === trust && (!need || was.text !== undefined)) return was;
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink()) throw new Error('ссылка на другой файл — не читаем');
  if (!st.isFile()) throw new Error('не файл');
  if (st.size > MAX_SIZE) throw new Error(`слишком большой: ${st.size} байт, предел ${MAX_SIZE}`);
  const key = `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
  const same = !!was && was.key === key;
  if (same && !need) return /** @type {{ key: string, text?: string, v?: number }} */ (was);
  if (same && was && was.text !== undefined) {
    // The text is needed (the passport for the board language at every read): the file goes to the end of the queue, so its text is not thrown away first.
    const s = HELD.get(path.dirname(file));
    if (s && s.has(file)) { s.delete(file); s.add(file); }
    return was;
  }
  const text = fs.readFileSync(file, 'utf8');
  // The same key, the text was thrown away: the text is only for this call (a parse in a new language), we do not return it to memory.
  // Otherwise it would push out the text of the next old file, which would also need a read, and a language change would read the whole board.
  if (same && was) return was.v ? { key, text, v: was.v } : { key, text };
  const hit = { key, text };
  hold(file, hit);
  return hit;
}

/**
 * Parsed board files (t1711): the file did not change (the same key) and the board language is the same: item() and the field search in code blocks are not repeated.
 * Parsing 2000 files cost ~250 ms of the main process at every board read. A copy of the item goes out: callers change board items.
 * @type {Map<string, { key: string, lang: string, r: any, hidden: Array<{ file: string, reason: string }> }>}
 */
const PARSED = new Map();

/**
 * The parse of a board file from PARSED or anew (t1711); anew it goes into PARSED. The item is shared with the cache: give out a copy.
 * @param {string} kind @param {number} num @param {string} name @param {string} file @param {{ key: string, text?: string }} got @param {string} lang
 * @returns {{ r: any, hidden: Array<{ file: string, reason: string }> }}
 */
function parsedOf(kind, num, name, file, got, lang) {
  const was = PARSED.get(file);
  if (was && was.key === got.key && was.lang === lang) return was;
  // t1997: there is no parse and the text is thrown out of memory (the board is above the limit): read the file; the key is from this read.
  if (got.text === undefined) got = readKeyed(file, 0);
  const text = /** @type {string} */ (got.text);
  const r = item(kind, num, name, text, lang);
  /** @type {Array<{ file: string, reason: string }>} */
  const hidden = [];
  // A section or field only inside a code block (t614, t622) is a note to the file: otherwise they vanish from the window silently.
  const pp = !('error' in r) && text.includes('```') ? parse(text) : null;
  for (const k of pp ? hiddenKeys(kind, pp, lang) : []) {
    const t = say(kind === 'passport' ? PASSPORT[/** @type {keyof PASSPORT} */ (k)] : (kind === 't' ? CARD_FIELDS : PHASE_FIELDS)[k], lang);
    const what = warnSay(kind === 'passport' ? 'этот раздел' : 'это поле', lang);
    hidden.push({ file: name, reason: warnSay(looseFence(/** @type {Parsed} */ (pp))
      ? '«{t}» внутри блока кода: выше в файле ``` без пары. Окно {what} не показывает, «Сохранить» его не запишет — закройте блок в файле'
      : '«{t}» есть только внутри блока кода ```. Окно {what} не показывает, «Сохранить» его не запишет — если это не образец, уберите ``` вокруг в файле', lang, { t, what }) });
  }
  const out = { key: got.key, lang, r, hidden };
  PARSED.set(file, out);
  return out;
}

/**
 * A copy of a board item for read() (t1711, t1701): fields are strings, numbers, arrays of strings or plain objects, string objects (fields, used, extra, sections).
 * We copy two levels: enough so that editing the result does not reach PARSED; structuredClone cost ~45 ms on 2000 items.
 * @param {any} it
 */
function copyItem(it) {
  // t1997: the whole copy in one step, then only the array and object fields. Building by field cost ~5 µs per item: 50 ms on a board of 10,000 files.
  /** @type {any} */
  const out = { ...it };
  for (const k in out) {
    const v = out[k];
    if (!v || typeof v !== 'object') continue;
    if (Array.isArray(v)) out[k] = v.map((x) => (x && typeof x === 'object' ? (Array.isArray(x) ? [...x] : { ...x }) : x));
    else { const o = /** @type {any} */ ({ ...v }); for (const j in o) { const w = o[j]; if (w && typeof w === 'object') o[j] = Array.isArray(w) ? [...w] : { ...w }; } out[k] = o; }
  }
  return out;
}

/** Editor service files and our temp ones are skipped silently. @param {string} name */
const ignored = (name) => name.startsWith('.') || name.endsWith('~');

/** A running warm-up of a board folder: a second call waits for the same one instead of reading twice. @type {Map<string, Promise<void>>} */
const PRIMING = new Map();
/** A warm-up ordered with fresh while another ran (t1701): one per folder, shared by all waiting. @type {Map<string, Promise<void>>} */
const PRIME_NEXT = new Map();

/**
 * Board file texts into the readCached memory asynchronously, in 16 threads (t1293): after it read() opens no files.
 * A synchronous read of files new to the antivirus costs ~5 ms per file, and on a board of 1000 files the main process stood for 5 s:
 * the project window did not get a terminal. Here the same seconds go into threads. Links, non-files and too big ones are skipped: read() will report their error.
 * A read failure does not throw: read() will read the file itself. @param {string} project @param {{ fresh?: boolean }} [opts] @returns {Promise<void>}
 */
function prime(project, opts = {}) {
  const dir = root(project);
  const was = PRIMING.get(dir);
  // t1701: fresh is a warm-up started after the call. A running one could have read a file before an edit and marked the old text as checked: read({ primed: true }) would give it.
  if (was && opts.fresh) {
    let next = PRIME_NEXT.get(dir);
    if (!next) {
      next = was.then(() => { PRIME_NEXT.delete(dir); return prime(project); });
      PRIME_NEXT.set(dir, next);
    }
    return next;
  }
  if (was) return was;
  const gen = ++primeGen;
  const p = (async () => {
    /** @type {string[]} */
    let names = [];
    try { names = (await fs.promises.readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && !ignored(e.name) && e.name.endsWith('.md')).map((e) => e.name); } catch { return; }
    heldOf(dir, true);
    let lang = '';
    try { lang = boardLang(project); } catch { /* no passport: the default language, as in read() */ }
    let i = 0;
    const worker = async () => {
      while (i < names.length) {
        const n = i++;
        const file = path.join(dir, names[n]);
        try {
          const st = await fs.promises.lstat(file);
          if (!st.isFile() || st.size > MAX_SIZE) continue;
          const key = `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
          const hit = TEXTS.get(file);
          const m = NAME_RE.exec(names[n]);
          // t1997: the text is thrown out of memory and the parse of the same file in the same language exists: we do not read the file. The passport always needs the text (the board language).
          const pp = hit && hit.text === undefined && m ? PARSED.get(file) : undefined;
          if (hit && hit.key === key && (hit.text !== undefined || (pp && pp.key === key && pp.lang === lang))) {
            hit.v = gen;
            if (m) warmOf(dir, names[n], m[1], parsedOf(m[1], Number(m[2]), names[n], file, hit, lang));
            continue;
          }
          const text = await fs.promises.readFile(file, 'utf8');
          // The file changed while reading: the key is no longer its own, no warm-up mark, read() will check itself.
          const st2 = await fs.promises.lstat(file);
          const got = `${st2.mtimeMs}:${st2.ctimeMs}:${st2.size}` === key ? { key, text, v: gen } : { key, text };
          // t1997: the file did not change, its text was thrown out, and the parse is needed anew (the board language changed): the text only for the parse, we do not put it in memory:
          // otherwise it would push out the text of a file the warm-up has not reached yet, and the warm-up would read the whole board.
          if (hit && hit.key === key && hit.text === undefined && m && got.v) { hit.v = gen; warmOf(dir, names[n], m[1], parsedOf(m[1], Number(m[2]), names[n], file, got, lang)); continue; }
          hold(file, got);
          // t1711: the parse is here, file by file between reads: read() after the warm-up takes the ready one and does not parse 2000 files in one piece.
          if (m) warmOf(dir, names[n], m[1], parsedOf(m[1], Number(m[2]), names[n], file, got, lang));
        } catch { /* the file vanished or is unreadable: read() will say */ }
      }
    };
    await Promise.all(Array.from({ length: 16 }, worker));
    PRIMED.set(dir, gen);
  })().finally(() => PRIMING.delete(dir));
  PRIMING.set(dir, p);
  return p;
}

/**
 * Warming read() memory by a parsed file (t1871): the path (inside) and the card title words (titleOf for alike) are here, between warm-up reads,
 * not in read() in one piece: on a real board (2000 files) that is ~100 ms of the first read. A failure is silent: read() will do it itself and report the error.
 * @param {string} dir @param {string} name @param {string} kind @param {{ r: any }} p
 */
function warmOf(dir, name, kind, p) {
  try { inside(dir, name); } catch { return; }
  if (kind === 't' && p && p.r && p.r.item && typeof p.r.item.title === 'string') titleOf(dir, p.r.item.title);
}

/** Board files by kind: number → names; also wrong names and the records. @param {string} dir */
function scan(dir) {
  /** @type {Map<string, string[]>} */
  const byId = new Map();
  /** @type {string[]} */
  const wrong = [];
  /** @type {string[]} */
  const records = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignored(e.name)) continue;
    if (e.name === 'passport.md' || e.name === 'counter.json') continue;
    const m = NAME_RE.exec(e.name);
    if (!m || !e.isFile()) { (e.isFile() && RECORD_RE.test(e.name) ? records : wrong).push(e.name); continue; }
    const id = `${m[1]}${Number(m[2])}`;
    // t1997: into the same array, not a new one per file: on a board of 10,000 files this is a noticeable part of a read.
    const had = byId.get(id);
    if (had) had.push(e.name); else byId.set(id, [e.name]);
  }
  return { byId, wrong, records };
}

/**
 * The counter as in the file; no file means zeros. text (t2059) is the file text the counter was parsed from: nextId checks the file against it before a write retry.
 * @param {string} dir @returns {{ obj: Record<string, any>, error: string, text?: string }}
 */
function readCounter(dir) {
  const file = path.join(dir, 'counter.json');
  if (!fs.existsSync(file)) return { obj: /** @type {Record<string, any>} */ ({}), error: '' };
  try {
    const text = readSmall(file);
    const obj = JSON.parse(text);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { obj: {}, error: 'counter.json — не объект { "t": N, "d": N }', text };
    for (const k of ['t', 'd']) if (obj[k] !== undefined && !(Number.isInteger(obj[k]) && obj[k] >= 0)) return { obj: {}, error: `counter.json: ${k} — целое число`, text };
    return { obj, error: '', text };
  } catch (e) { return { obj: {}, error: `counter.json не читается: ${e instanceof Error ? e.message : e}` }; }
}

/** The largest number of a kind among file names (broken ones too: their number is already taken). @param {Map<string, string[]>} byId @param {string} kind */
function maxNum(byId, kind) {
  let n = 0;
  for (const id of byId.keys()) if (id[0] === kind) n = Math.max(n, Number(id.slice(1)));
  return n;
}

/**
 * The whole project board. File errors go into errors, the rest is read.
 * opts.primed (t1711) is a read right after await prime(): files checked by this warm-up go without lstat.
 * @param {string} project @param {{ primed?: boolean }} [opts] @returns {Board}
 */
function read(project, opts = {}) {
  const dir = root(project);
  const trust = opts.primed ? PRIMED.get(dir) || 0 : 0;
  /** @type {Board} */
  const b = { root: dir, lang: '', exists: false, passport: null, phases: [], cards: [], inbox: [], decisions: [], counter: { t: 0, d: 0 }, alike: {}, lost: {}, errors: [], warnings: [] };
  if (!alive.ok(path.resolve(project)) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return b;
  try { ownRoot(project, dir); } catch (e) { b.errors.push({ file: DIR, reason: e instanceof Error ? e.message : String(e) }); return b; }
  b.exists = true;
  heldOf(dir, true);
  const { byId, wrong, records } = scan(dir);
  for (const n of wrong) b.errors.push({ file: n, reason: 'неверное имя: допустимы passport.md, counter.json, f<N>.md, t<N>.md, d<N>.md' });
  /** @type {Array<[string, number, string]>} */
  const todo = [];
  for (const [id, names] of byId) {
    if (names.length > 1) { for (const n of names) b.errors.push({ file: n, reason: `два файла с номером ${id}: ${names.join(', ')}` }); continue; }
    todo.push([id[0], Number(id.slice(1)), names[0]]);
  }
  if (fs.existsSync(path.join(dir, 'passport.md'))) todo.push(['passport', 0, 'passport.md']);
  // The board language (t1429) goes before reading cards: field labels in it are fields. The passport read error will be told by its parse below.
  const lang = b.lang = boardLang(project);
  const seen = new Set();
  for (const [kind, num, name] of todo) {
    let r;
    const file = inside(dir, name);
    seen.add(file);
    /** @type {Array<{ file: string, reason: string }>} */
    let hidden = [];
    try {
      // t1997: the text is not needed when a parse of the same key exists: a file whose text was thrown out of memory is not read.
      const got = readKeyed(file, trust, false);
      ({ r, hidden } = parsedOf(kind, num, name, file, got, lang));
      if (!('error' in r)) r = { ...r, item: copyItem(r.item) };
    } catch (e) { r = { error: e instanceof Error ? e.message : String(e) }; }
    if ('error' in r) { b.errors.push({ file: name, reason: r.error }); continue; }
    for (const w of ('warn' in r && r.warn) || []) b.warnings.push({ file: name, reason: w });
    for (const w of hidden) b.warnings.push({ ...w });
    if (kind === 't') b.cards.push(/** @type {Card} */ (r.item));
    else if (kind === 'f') b.phases.push(/** @type {Phase} */ (r.item));
    else if (kind === 'd') b.decisions.push(/** @type {Decision} */ (r.item));
    else b.passport = /** @type {Passport} */ (r.item);
  }
  // Files no longer on the board go out of the parse (t1711) and out of TEXTS (t1997: overflow no longer clears it): memory does not grow from deleted cards.
  for (const f of PARSED.keys()) if (!seen.has(f) && path.dirname(f) === dir) PARSED.delete(f);
  // From TEXTS only files not on disk: the key of a file with a wrong name, a paired number or a record is needed by the first watch round (seed), otherwise it would give an extra event.
  const onDisk = (/** @type {string} */ n) => { const m = NAME_RE.exec(n); return m ? (byId.get(`${m[1]}${Number(m[2])}`) || []).includes(n) : wrong.includes(n) || records.includes(n); };
  for (const f of TEXTS.keys()) if (!seen.has(f) && path.dirname(f) === dir && !onDisk(path.basename(f))) drop(f);
  const c = readCounter(dir);
  if (c.error) b.errors.push({ file: 'counter.json', reason: c.error });
  b.counter = { t: Math.max(c.obj.t || 0, maxNum(byId, 't')), d: Math.max(c.obj.d || 0, maxNum(byId, 'd')) };
  const byNum = (/** @type {{ num: number }} */ a, /** @type {{ num: number }} */ z) => a.num - z.num;
  b.phases.sort(byNum); b.cards.sort(byNum); b.decisions.sort(byNum);
  const phases = new Map(b.phases.map((f) => [f.id, f]));
  const cards = new Set(b.cards.map((t) => t.id));
  // Phases whose file exists but was not read (t709): their cards go to "Inbox" with a mark (lost), and a move does not put a card on a foreign phase by itself.
  const badF = new Set(b.errors.map((e) => NAME_RE.exec(e.file)).filter((m) => m && m[1] === 'f').map((m) => `f${Number(/** @type {RegExpExecArray} */ (m)[2])}`));
  for (const t of b.cards) {
    const f = t.phase ? phases.get(t.phase) : undefined;
    if (t.phase && !f && badF.has(t.phase)) {
      b.lost[t.id] = t.phase;
      b.warnings.push({ file: t.file, reason: warnSay('файл фазы {f} с ошибкой — карта показана во «Входящих», фаза в её файле не меняется', lang, { f: t.phase }) });
    } else if (t.phase && !f) b.warnings.push({ file: t.file, reason: warnSay('фазы {f} нет — карта показана во «Входящих»', lang, { f: t.phase }) });
    if (f) f.cards.push(t.id); else b.inbox.push(t.id);
    for (const d of t.depends) if (!cards.has(d)) b.warnings.push({ file: t.file, reason: warnSay('зависит от {d}, а карты {d} нет', lang, { d }) });
  }
  // t1002: from with a link to a record that does not exist is a warning: the pattern is built from it, and it cannot be read (no file or an error in it).
  const decs = new Set(b.decisions.map((d) => d.id));
  for (const d of b.decisions) for (const r of d.from) if (!decs.has(r)) b.warnings.push({ file: d.file, reason: warnSay('from: {r} — записи {r} нет или её файл с ошибкой', lang, { r }) });
  // t1691: a note was taken into a card and the card file was deleted (cancelled to the Recycle Bin): the note is new again: take and drop work, the list shows it.
  // A card file exists but has an error: the card is alive, the note stays taken. The number of the deleted card is in takenGone.
  for (const d of b.decisions) if (d.type === 'заметка' && d.taken && !byId.has(d.taken)) { d.takenGone = d.taken; d.taken = ''; }
  b.alike = alike(b.cards, b.inbox, dir);
  return b;
}

/**
 * Title words for "similar to" (t516): case-insensitive, the Russian yo as ye, without punctuation. Shorter than three letters go away (short prepositions),
 * longer than five: the first five: two forms of one word are the same word. There is no indexer, the comparison is simple. @param {string} s
 */
const words = (s) => new Set((norm(s).match(/[\p{L}\p{N}]+/gu) || []).filter((w) => w.length > 2).map((w) => w.slice(0, 5)));
/**
 * Titles are "very similar" when the shared words are no fewer than this share of all different words of the two titles.
 * "The cart test fails with an empty city" and "The cart test fails with an empty address" are 5 of 7, similar; one shared word of three or four is not.
 */
const ALIKE = 0.6;
/** @typedef {{ ws: Set<string>, nt: string }} TitleWords */
/**
 * Words and norm of titles by boards (t1701, t2014): board folder → title → words. alike at every read parsed 1000+ titles anew (~30 ms).
 * t2014: each board has its own memory, with no shared limit. Before, a shared limit of 5000 titles for all windows cleared the memory whole,
 * and on a board of more than 5000 different titles (or on two boards together) every check round parsed all titles anew.
 * The memory growth is held by alike: after a count only the titles of the board current cards stay. A board leaves memory and its words leave too (forget).
 * @type {Map<string, Map<string, TitleWords>>}
 */
const TITLES = new Map();
/** The words of title t of board slot: from the board memory or a parse written into it. @param {string} slot @param {string} t @returns {TitleWords} */
function titleOf(slot, t) {
  let m = TITLES.get(slot);
  if (!m) { m = new Map(); TITLES.set(slot, m); trimSlots(TITLES); }
  let v = m.get(t);
  if (!v) { v = { ws: words(t), nt: norm(t) }; m.set(t, v); }
  return v;
}
/** Memory per board is no more than BOARDS_MAX + 1 (board folders and a slot without a folder): the oldest goes away. @param {Map<string, unknown>} m */
function trimSlots(m) {
  for (const old of m.keys()) {
    if (m.size <= BOARDS_MAX + 1) break;
    m.delete(old);
  }
}
/**
 * For cards ids: the most similar other card of the board: in a phase, in "Inbox", done: all of them (a duplicate of a done card is a duplicate too).
 * The same share: the smaller number: cards are sorted by number. slot (t1997) is the board folder: every board has its own last answer.
 * t2014: a card of ids is compared not with all board cards but only with those that share one of its rarest words
 * (or have the same whole title). Before, the count grew as the square of the card number: 284 "Inbox" cards × 8935 cards took 1.3 s at every recount.
 * The answer is the same: the share by the same formula, a tie goes to the smaller position in cards.
 * @param {Card[]} cards @param {string[]} ids @param {string} [slot] @returns {Record<string, string>}
 */
function alike(cards, ids, slot = '') {
  // t1701: the same titles and the same cards to compare give the same answer: an edit of "What was done" does not change titles.
  const key = `${ids.join(',')}\n${cards.map((c) => `${c.id}\t${c.title}`).join('\n')}`;
  const last = ALIKE_LAST.get(slot);
  if (last && last.key === key) return { ...last.out };
  // t2014: words come from the board memory; after the count only the titles of current cards stay in it (renamed and deleted ones go away).
  const was = TITLES.get(slot);
  /** @type {Map<string, TitleWords>} */
  const held = new Map();
  for (const c of cards) if (!held.has(c.title)) held.set(c.title, (was && was.get(c.title)) || { ws: words(c.title), nt: norm(c.title) });
  TITLES.delete(slot);
  TITLES.set(slot, held);
  trimSlots(TITLES);
  // Card words are by number, as before: of two cards with one number both take the words of the last.
  const byId = new Map(cards.map((c) => [c.id, /** @type {TitleWords} */ (held.get(c.title))]));
  const of = cards.map((c) => /** @type {TitleWords} */ (byId.get(c.id)));
  // Indexes: word → positions of cards with it; the whole title (norm) → positions. Positions in the lists go in ascending order.
  /** @type {Map<string, number[]>} */
  const byWord = new Map();
  /** @type {Map<string, number[]>} */
  const byNt = new Map();
  of.forEach((v, i) => {
    for (const w of v.ws) { const l = byWord.get(w); if (l) l.push(i); else byWord.set(w, [i]); }
    if (v.nt) { const l = byNt.get(v.nt); if (l) l.push(i); else byNt.set(v.nt, [i]); }
  });
  /** @type {Record<string, string>} */
  const out = {};
  // The mark "the card is already among candidates" is the number of card ids in an array, not a Set per card.
  const mark = new Int32Array(cards.length).fill(-1);
  ids.forEach((id, q) => {
    const me = byId.get(id);
    const a = me ? me.ws : new Set();
    const nta = me ? me.nt : '';
    // The share n / (|a| + |z| − n) is no more than min(|a|, |z|) / max(|a|, |z|): with a share of at least ALIKE the shared words n are at least ALIKE·|a|,
    // and a card without any of the (|a| − need + 1) words of a cannot be similar. We take the rarest words: their lists are shorter.
    // For the same reason |z| is from ALIKE·|a| to |a| / ALIKE. The 1e-9 margin is for fractional arithmetic: an extra candidate does not change the answer,
    // the share is counted by the old formula.
    const need = Math.max(1, Math.ceil(ALIKE * a.size - 1e-9));
    const lo = ALIKE * a.size - 1e-9, hi = a.size / ALIKE + 1e-9;
    const rare = [...a].sort((x, y) => /** @type {number[]} */ (byWord.get(x)).length - /** @type {number[]} */ (byWord.get(y)).length).slice(0, a.size - need + 1);
    /** @type {number[]} */
    const cand = [];
    for (const w of rare) {
      for (const j of /** @type {number[]} */ (byWord.get(w))) {
        if (mark[j] === q) continue;
        mark[j] = q;
        const zs = of[j].ws.size;
        if (zs >= lo && zs <= hi) cand.push(j);
      }
    }
    // A title of only short words ("Not that") gives no words: a whole-text match is still "similar".
    // The same norm means the same words and the same number of them: such a card, if already marked, is already among candidates.
    if (nta) for (const j of byNt.get(nta) || []) if (mark[j] !== q) { mark[j] = q; cand.push(j); }
    cand.sort((x, y) => x - y);
    let best = 0;
    for (const j of cand) {
      const c = cards[j];
      if (c.id === id) continue;
      const z = of[j].ws;
      let n = 0;
      for (const w of a) if (z.has(w)) n++;
      const r = nta && nta === of[j].nt ? 1 : n ? n / (a.size + z.size - n) : 0;
      if (r >= ALIKE && r > best) { best = r; out[id] = c.id; }
    }
  });
  ALIKE_LAST.delete(slot);
  ALIKE_LAST.set(slot, { key, out });
  trimSlots(ALIKE_LAST);
  return { ...out };
}
/**
 * The last alike answer (t1701): the key is the list of ids, the numbers and titles of cards. t1997: by boards: one shared answer for all windows
 * was reset when two windows checked in turn, and every read compared cards anew: ~50 ms on two boards of 3000 files.
 * @type {Map<string, { key: string, out: Record<string, string> }>}
 */
const ALIKE_LAST = new Map();

/** The file by reference t12, f1, d3, passport: the name on disk (t09.md for t9) or a new one. @param {string} project @param {string} ref */
function locate(project, ref) {
  if (typeof ref !== 'string' || !REF_RE.test(ref)) throw new Error(`неверная ссылка «${ref}»: нужно passport, t<N>, f<N> или d<N>`);
  const dir = root(project);
  if (!fs.existsSync(dir)) throw new Error(`нет папки доски ${dir}`);
  ownRoot(project, dir);
  if (ref === 'passport') return { dir, kind: 'passport', num: 0, file: inside(dir, 'passport.md') };
  const id = `${ref[0]}${Number(ref.slice(1))}`;
  const names = scan(dir).byId.get(id) || [];
  if (names.length > 1) throw new Error(`два файла с номером ${id}: ${names.join(', ')}`);
  return { dir, kind: ref[0], num: Number(ref.slice(1)), file: inside(dir, names[0] || `${id}.md`) };
}

/**
 * t1711: an own written file goes into the warm-up memory with a new key and the same warm-up number: read({ primed }) sees what was written,
 * and the first watch round (seed) does not take an own write for a foreign edit. If it did not work, the entry goes away, read() will check the file itself.
 * @param {string} file @param {string} text
 */
function remember(file, text) {
  const was = TEXTS.get(file);
  try {
    const st = fs.lstatSync(file);
    hold(file, { key: `${st.mtimeMs}:${st.ctimeMs}:${st.size}`, text, ...(was && was.v ? { v: was.v } : {}) });
  } catch { drop(file); }
}

const SAVE_TRIES = 3;
const SAVE_PAUSE_MS = 150;
/**
 * A write through a temp file next to it (t1196, d207 g, d219). The name is random and the file is created with wx: a link planted on a predictable name
 * will not lead the write outside, a foreign file will not be overwritten. Rename up to 3 times with a pause (on Windows an editor or antivirus holds the file for a fraction of a second).
 * There is no direct write into a card file: a crash in those milliseconds would leave half a file, and a hard link to the card would carry the write outside.
 * If it did not work, an error (the window leaves the typed text in place), the temp file is removed.
 * t2000: old is the file text that text was built from. The file was busy: an agent could have been writing it at that moment. Before every retry the file
 * is checked against old: if it is different or gone, we do not write and throw "the file was changed during the write", and the caller rereads the file. If it did not read
 * (busy), the attempt goes without rename: we do not write blind. The check and rename are one synchronous piece after the pause, as in grader.js (t1889).
 * t2100: the check also before the first attempt: the file could have changed between the read and the write (milliseconds); the read is small, there is no pause. Without old there is no check.
 * @param {string} file @param {string} text @param {string | null} [old] null: there was no file
 */
function replace(file, text, old) {
  own.stays(...own.placeOf(file));
  const tmp = own.beside(file, text);
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, SAVE_PAUSE_MS);
  let last;
  for (let i = 0; i < SAVE_TRIES; i++) {
    if (old !== undefined) {
      /** @type {string | null} */
      let now = null;
      try { now = readSmall(file); } catch (e) {
        if (e && ['EBUSY', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code)) { last = e; if (i < SAVE_TRIES - 1) pause(); continue; }
      }
      if (now !== old) {
        try { fs.unlinkSync(tmp); } catch { /* the temp file is already gone */ }
        // code is for a retry with a recount (nextId, t2059): the error text is for a person, it is not recognized by it.
        throw Object.assign(new Error(`файл поменяли во время записи (${path.basename(file)}): правка не записана — перечитайте файл и повторите`), { code: 'KERMACH_CHANGED' });
      }
    }
    try { fs.renameSync(tmp, file); return; } catch (e) {
      last = e;
      if (i < SAVE_TRIES - 1) pause();
    }
  }
  try { fs.unlinkSync(tmp); } catch { /* the temp file is already gone */ }
  throw new Error(`файл ${path.basename(file)} не записан (занят другой программой?): ${(last && /** @type {any} */ (last).message) || last}`);
}
/**
 * t2100: the file was changed between the read and the write (save threw KERMACH_CHANGED): it is read again and the edit is made anew, up to 3 times.
 * @template T @param {() => T} once reads, edits and writes with a check @returns {T}
 */
function again(once) {
  for (let i = 0; ; i++) {
    try { return once(); } catch (e) { if (!own.isAltered(e) || i >= 2) throw e; }
  }
}

/** Write a board file, as in replace, and keep its text in the memory of the board. @param {string} file @param {string} text @param {string | null} [old] null: there was no file */
function save(file, text, old) {
  replace(file, text, old);
  remember(file, text);
}

/** A header value as a string. @param {unknown} v */
function headValue(v) {
  if (Array.isArray(v)) return `[${v.map(String).join(', ')}]`;
  const s = v === undefined || v === null ? '' : String(v);
  if (/[\r\n]/.test(s)) throw new Error('значение шапки — одна строка');
  return s;
}

/** Field lines as they will lie in the file: lines of a ``` block as they are, the others without edge spaces, empty ones outside a block removed. @param {unknown} v */
function bodyLs(v) {
  const raw = String(v === undefined || v === null ? '' : v).split(/\r?\n/);
  const rc = codeMask(raw);
  return raw.map((l, i) => (rc[i] ? l : l.trim())).filter((l, i) => l || rc[i]);
}
/**
 * The field value for comparison is what will be read after writing (t621): an indent and an empty line in a ``` block are an edit, trailing spaces outside a block are not.
 * A lone \r is like \n: the input field itself turns it into \n, and an untouched field would otherwise count as an edit (t636, like the passport section in t600). \r goes into the write so. @param {unknown} v
 */
const sameField = (v) => fieldValue(bodyLs(String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n')).join('\n'));

/**
 * Lines of a body field value as they will lie in the file: without empty lines and edge spaces, an empty one is a dash.
 * Lines of a ``` code block are as they are, with indent and empty ones (t617): "# tests" in a ```bash block is not a new field.
 * code: 'heading' means a line outside a block would be read as a new field or heading; 'fence' means a ``` block is not closed. The check is on the lines that go into the file.
 * @param {unknown} v @param {Record<string, string>} fields @param {string} [lang] the board language @returns {{ ls: string[], code: string, line: string }}
 */
function bodyText(v, fields, lang = '') {
  const ls = bodyLs(v);
  const c = codeMask(ls);
  const head = ls.find((l, i) => i > 0 && !c[i] && (l.startsWith('#') || label(fields, l, lang)));
  if (head !== undefined) return { ls, code: 'heading', line: head };
  const open = ls.find((l, i) => !c[i] && FENCE.test(l));
  if (open !== undefined) return { ls, code: 'fence', line: open };
  return { ls: ls.length ? ls : ['—'], code: '', line: '' };
}

/** Field value lines; an error is a refusal with code for the window. @param {unknown} v @param {Record<string, string>} fields @param {string} [key] @param {string} [lang] */
function bodyLines(v, fields, key = '', lang = '') {
  const r = bodyText(v, fields, lang);
  if (r.code) throw refuse({ [r.code]: [key] }, r.line);
  return r.ls;
}

/** Field lines in the file: the label and the first value line; a ``` code block starts on a new line: after a label the fence does not work. @param {string} title @param {string[]} ls */
const fieldHead = (title, ls) => (FENCE.test(ls[0]) ? [`${title}:`, ...ls] : [`${title}: ${ls[0]}`, ...ls.slice(1)]);

/**
 * A passport section text as it will lie in the file: empty lines at the edges go away, the indent of the first line stays (t616).
 * code: 'heading' means # or ## outside a code block, 'fence' means a ``` block is not closed (it would join the block of a neighbor section, t607).
 * @param {unknown} value @returns {{ v: string, code: string }}
 */
function secText(value) {
  const v = edges(String(value === undefined || value === null ? '' : value).replace(/\r\n/g, '\n'));
  const vl = v.split('\n');
  const vc = codeMask(vl);
  if (vl.some((l, i) => !vc[i] && /^#{1,2}\s/.test(l))) return { v, code: 'heading' };
  if (vl.some((l, i) => !vc[i] && FENCE.test(l))) return { v, code: 'fence' };
  return { v, code: '' };
}

/** Refusal texts by code, for the journal; the window writes its own by code in the program language. */
const REFUSE = {
  heading: 'вне блока кода ``` строка читалась бы как заголовок или новое поле',
  fence: 'блок кода ``` не закрыт',
  hidden: 'в файле есть ``` без пары, и это место оказалось бы внутри блока кода',
  boxed: 'это место в файле только внутри блока кода ``` — если это не образец, уберите ``` вокруг',
};
/**
 * A write refusal that the window explains in own words (t607): problems are all bad fields by code (t615), code and field are the first.
 * @param {Record<string, string[]>} bad code → field keys @param {string} [line] the line where it stumbled
 */
function refuse(bad, line = '') {
  const problems = Object.entries(bad).map(([code, fields]) => ({ code, fields }));
  const msg = problems.map((x) => `${x.fields.join(', ')}: ${REFUSE[/** @type {keyof REFUSE} */ (x.code)]}`).join('; ');
  return Object.assign(new Error(`${msg}${line ? ` (строка «${line.trim().slice(0, 40)}»)` : ''}`), { code: problems[0].code, field: problems[0].fields[0], problems });
}

/** Replace del lines from number at with ins; new lines end with eol, the others with their own (t638). @param {Parsed} p @param {number} at @param {number} del @param {string[]} ins */
function put(p, at, del, ins) {
  p.lines.splice(at, del, ...ins);
  p.ends.splice(at, del, ...ins.map(() => p.eol));
}
/** The file text: each line with its own ending, the last has none. @param {Parsed} p */
const joined = (p) => p.bom + p.lines.map((l, i) => (i < p.lines.length - 1 ? l + (p.ends[i] || p.eol) : l)).join('');

/**
 * Records given to the agent (t1008): the served: of a card is topped up: earlier numbers stay, new ones are appended to the end, in the order of giving.
 * If nothing is new, the file is not written. The file is read anew here and in update: a used: that an agent wrote after the tab opened is not lost.
 * @param {string} project @param {string} ref @param {string[]} ids
 */
function addServed(project, ref, ids) {
  const { kind, num, file } = locate(project, ref);
  if (kind !== 't') throw new Error('served есть только у карты');
  if (!fs.existsSync(file)) throw new Error(`нет файла ${path.basename(file)}`);
  const r = item(kind, num, path.basename(file), readSmall(file));
  if ('error' in r) throw new Error(`файл с ошибкой не правим: ${r.error}`);
  const more = (/** @type {Card} */ c) => [...new Set([...c.served, ...ids.filter((id) => /^d\d{1,6}$/.test(id))])];
  const card = /** @type {Card} */ (r.item);
  return more(card).length === card.served.length ? r.item : update(project, ref, (now) => ({ served: more(now) }));
}

/**
 * An edit of the fields of one file. Only the lines of these fields change.
 * changes: header keys (status, phase, health…), body fields (what, goal, criteria…), passport sections (transport…), title.
 * criteria is a list { text, done }. Returns the new item after parsing.
 * changes made from what is in the file are a function of its item: an edit made anew counts them anew.
 * @param {string} project @param {string} ref @param {Record<string, unknown> | ((item: any) => Record<string, unknown>)} changes
 */
const update = (project, ref, changes) => again(() => updateOnce(project, ref, changes));

/** One update attempt: read, edit, a write with a check. @param {string} project @param {string} ref @param {Record<string, unknown> | ((item: any) => Record<string, unknown>)} make */
function updateOnce(project, ref, make) {
  const { kind, num, file } = locate(project, ref);
  if (!fs.existsSync(file)) throw new Error(`нет файла ${path.basename(file)}`);
  const old = readSmall(file);
  // The board language (t1429): new labels and header values are written in it; for the passport it is from its own text, an edit of lang: changes it only for the next write.
  const lang = kind === 'passport' ? langOfText(old) : boardLang(project);
  const before = item(kind, num, path.basename(file), old, lang);
  if ('error' in before) throw new Error(`файл с ошибкой не правим: ${before.error}`);
  const changes = typeof make === 'function' ? make(before.item) : make;
  const p = parse(old);
  const lines = p.lines;
  const fields = kind === 't' ? CARD_FIELDS : kind === 'f' ? PHASE_FIELDS : {};
  // We check all fields before the edit: a refusal names every bad field, not the first (t615). A field hidden by an unpaired ``` is not appended as a second one (t614).
  /** @type {Record<string, string[]>} */
  const bad = {};
  const hid = hiddenKeys(kind, p, lang);
  // A ``` without a pair (t614) or in a pair around a section (t622): the window explains differently.
  const boxed = looseFence(p) ? 'hidden' : 'boxed';
  const has = kind === 'passport' ? sections(p, lang) : spans(p, fields, lang);
  for (const [key, value] of Object.entries(changes)) {
    const own = kind === 'passport' ? Object.hasOwn(PASSPORT, key) : Object.hasOwn(fields, key);
    const c = !own ? '' : hid.includes(key) && !has[key] ? boxed : key === 'criteria' ? '' : kind === 'passport' ? secText(value).code : bodyText(value, fields, lang).code;
    if (c) (bad[c] = bad[c] || []).push(key);
  }
  if (Object.keys(bad).length) throw refuse(bad);
  /** What should be read after writing: field → value. @type {Record<string, string>} */
  const want = {};
  for (const [key, value] of Object.entries(changes)) {
    if (key === 'id') throw new Error('номер не меняется');
    if (key === 'title') {
      const t = String(value).trim();
      if (!t || /[\r\n]/.test(t)) throw new Error('заголовок — одна непустая строка');
      const tl = titleLine(p);
      if (tl >= 0) lines[tl] = `# ${t}`; else put(p, p.headEnd, 0, [`# ${t}`]);
    } else if (HEAD_KEYS[kind].includes(key) || OWN_HEAD[kind].includes(key)) {
      const v = headValue(headWord(kind, key, value, lang));
      const h = (p.head || []).find((x) => x.key === key);
      const line = v ? `${key}: ${v}` : `${key}:`;
      if (h) lines[h.line] = line;
      else if (p.head) put(p, p.headEnd - 1, 0, [line]);
      else {
        // A file without a header (a passport from a sample, lang: t1429): we create the header, not insert a line before the last line of the file.
        put(p, 0, 0, ['---', line, '---']);
        p.head = [{ key, value: v, line: 1 }];
        p.headEnd = 3;
      }
    } else if (Object.hasOwn(fields, key)) {
      const ls = key === 'criteria'
        ? (Array.isArray(value) ? value : []).map((c) => { const t = String(c && c.text || '').trim(); if (!t || /\n/.test(t)) throw new Error('признак — одна непустая строка'); return `- [${c.done ? 'x' : ' '}] ${t}`; })
        : bodyLines(value, fields, key, lang);
      if (key !== 'criteria') want[key] = fieldValue(ls.join('\n'));
      const sp = spans(p, fields, lang)[key];
      const first = key === 'criteria' ? [`${say(fields[key], lang)}:`, ...ls] : fieldHead(say(fields[key], lang), ls);
      // There are as many signs as in the file (a click on one, t513): we change only the lines where the sign is different; "* [X]" and lines without a sign stay as they were.
      if (key === 'criteria' && sp && markCriteria(p, sp, /** @type {any[]} */ (value))) { /* the lines are already in place */ }
      else if (sp) {
        // The label is left as the person wrote it (case), only the text after the colon changes.
        first[0] = first[0].replace(/^[^:]*:/, lines[sp.start].slice(0, lines[sp.start].indexOf(':') + 1));
        put(p, sp.start, sp.end - sp.start, first);
      } else {
        const all = Object.values(spans(p, fields, lang));
        const tl = titleLine(p);
        const at = all.length ? Math.max(...all.map((s) => s.end)) : tl >= 0 ? tl + 1 : lines.length;
        put(p, at, 0, first);
      }
    } else if (kind === 'passport' && Object.hasOwn(PASSPORT, key)) {
      // Headings inside a code block are section text (t607); an unclosed ``` and headings outside a block were rejected above.
      const { v } = secText(value);
      want[key] = v;
      const s = sections(p, lang)[key];
      const ls = v ? v.split('\n') : [];
      if (s) {
        // We replace the lines between the empty lines after the heading and the tail of empty section lines: the indents stay.
        let end = s.end;
        while (end > s.start + 1 && !lines[end - 1].trim()) end--;
        let from = s.start + 1;
        while (ls.length && from < end && !lines[from].trim()) from++;
        put(p, from, end - from, ls);
      } else {
        while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
        put(p, lines.length, 0, ['', `## ${say(PASSPORT[/** @type {keyof PASSPORT} */ (key)], lang)}`, ...ls, '']);
      }
    } else throw new Error(`поле «${key}» у ${ref} не правится программой`);
    Object.assign(p, parse(joined(p)), { lines });
  }
  const text = joined(p);
  const after = item(kind, num, path.basename(file), text, lang);
  if ('error' in after) throw new Error(`правка не принята: ${after.error}`);
  // What was written is read with the same text. Otherwise a ``` without a pair above in the file would pair with the fence of the new block: we do not write.
  const got = kind === 'passport' ? sections(p, lang) : spans(p, fields, lang);
  const off = Object.keys(want).filter((k) => (got[k] ? (kind === 'passport' ? got[k].value : fieldValue(got[k].value)) : '') !== want[k]);
  if (off.length) throw refuse({ hidden: off });
  const wrote = text !== old;
  // t2000: old is the check before a rename retry: an agent wrote the card while it was busy, so we do not overwrite its edit, we throw.
  if (wrote) save(file, text, old);
  // t1163: a card from a task was closed: the "Tasks" task is marked done itself (the tasks-design document, item d). A "Tasks" failure does not cancel the card edit.
  if (kind === 't' && 'from' in after.item && after.item.from && after.item.status === 'готово' && 'status' in changes) {
    try { require('../tasks/store').syncCards(project); } catch { /* the task will be fixed at the next read of the "Tasks" window */ }
  }
  // saved means the file really changed: the plugin journal does not write "saved" without a write (t1196, d228). It is not enumerable: it does not go to the window.
  Object.defineProperty(after.item, 'saved', { value: wrote, enumerable: false });
  return after.item;
}

/** The line "<title> (dN):" is the start of the text appended by a merge. */
const MERGED = /^.+ \(d\d+\):$/;
/**
 * A shared section, not one cause (t835): the record is not about one card (empty card, no t<N> or DD.MM date in the title),
 * and in its own text, before what a merge appended, there are three lines or more and no "Cause:": several facts under one name
 * ("Odds and ends", "Window snapshots (stage 3)"). On board t920 there are three such: d4, d5, d14. It is not marked as similar and not merged.
 * @param {Decision} d
 */
function section(d) {
  if (d.card || /\bt\d+|\d\d\.\d\d/.test(d.title)) return false;
  const lines = String(d.text || '').split(/\r?\n/);
  const end = lines.findIndex((l) => MERGED.test(l.trim()));
  const own = (end >= 0 ? lines.slice(0, end) : lines).filter((l) => l.trim() && !l.startsWith(ERROR_LINE));
  return own.length >= 3 && !own.some((l) => /^\s*Причина:/.test(l));
}

/**
 * Merge a repeat into an older record (t835, the "merge" window button: the program does not merge by itself).
 * Into the old one: repeats is the repeat card (the card field or t<N> numbers from the title) and its repeats; files is the union;
 * to the end of the body: the repeat title with its number and its whole text. The repeat file is removed by remove: all that was useful in it is already in the old one.
 * retitle(old title, repeat title) is the new title of the old one: the repeat circumstance is appended to it (t922: +1 selection hit).
 * A shared section is merged neither as a repeat nor as an old one: t922: a merge with it removes hits.
 * remove(repeat file) deletes by default; the window passes its own and puts the file into the Recycle Bin (t1032): the repeat header (how, date, agent, until)
 * does not move to the old one, and a wrong merge is rolled back by returning the file from the Recycle Bin.
 * @param {string} project @param {string} from the repeat d<N> @param {string} into the old record d<N>
 * @param {(old: string, rep: string) => string} [retitle]
 * @param {(file: string) => void} [remove]
 * @returns {Decision & { repointed: string[] }} repointed are the patterns whose from had the repeat replaced by the old one (t1014)
 */
function merge(project, from, into, retitle, remove = fs.unlinkSync) {
  const { src, isP, relink, after, dst } = again(() => mergeInto(project, from, into, retitle));
  // t1014: the repeat was in the from of other patterns: its cause is now in the old one, we move the link to it. The approval of these patterns goes away by itself:
  // the sha1 fingerprint counts from. We do it before deleting the repeat: a failure here leaves its file, and a repeated "merge" will finish.
  /** @type {string[]} */
  const repointed = [];
  for (const d of read(project).decisions) {
    if (!isP(d) || d.id === src.d.id || d.id === dst.d.id || !d.from.includes(src.d.id)) continue;
    again(() => {
      const at = locate(project, d.id);
      const was = readSmall(at.file);
      const q = parse(was);
      const h = (q.head || []).find((x) => x.key === 'from');
      if (!h) return;
      q.lines[h.line] = `from: ${headValue(relink(list(blank(h.value)), d.id))}`;
      const t = joined(q);
      const r = item('d', d.num, path.basename(at.file), t);
      if ('error' in r) throw new Error(`${into} дописана, from паттерна ${d.id} не поправлен: ${r.error}`);
      save(at.file, t, was);
      repointed.push(d.id);
    });
  }
  try {
    if (readSmall(src.file) !== src.text) throw new Error('его поменяли во время объединения');
    remove(src.file);
  } catch (e) {
    throw new Error(`${into} дописана, файл ${path.basename(src.file)} не удалён: ${e instanceof Error ? e.message : e}. Удалите его сами или нажмите «объединить» ещё раз`);
  }
  return Object.assign(/** @type {Decision} */ (after.item), { repointed });
}

/** The older record with the repeat in it. @param {string} project @param {string} from @param {string} into @param {(old: string, rep: string) => string} [retitle] */
function mergeInto(project, from, into, retitle) {
  if (![from, into].every((r) => /^d\d+$/.test(String(r))) || from === into) throw new Error('объединяются две разные записи d<N>');
  const [src, dst] = [from, into].map((ref) => {
    const at = locate(project, ref);
    if (!fs.existsSync(at.file)) throw new Error(`нет файла ${path.basename(at.file)}`);
    const text = readSmall(at.file);
    const r = item('d', at.num, path.basename(at.file), text);
    if ('error' in r) throw new Error(`файл с ошибкой не правим: ${r.error}`);
    return { file: at.file, text, d: /** @type {Decision} */ (r.item) };
  });
  if (src.d.num < dst.d.num) throw new Error(`${from} старше ${into}: повтор дописывается в более старую запись`);
  for (const x of [src, dst]) if (section(x.d)) throw new Error(`${x.d.id} — общий раздел, а не одна причина: его не объединяют`);
  const cards = (/** @type {Decision} */ d) => (d.card ? [d.card] : d.title.match(/\bt\d{1,6}\b/g) || []);
  const own = new Set(cards(dst.d));
  const repeats = [...new Set([...dst.d.repeats, ...cards(src.d), ...src.d.repeats])].filter((c) => !own.has(c));
  const files = [...new Set([...dst.d.files, ...src.d.files])];
  // The stack of a repeat is only names the old one lacks: woodmart next to woodmart@8.1 is not appended.
  const named = (/** @type {string} */ s) => s.replace(/^(@?[^@]*)@.*$/, '$1');
  const stack = [...dst.d.stack, ...src.d.stack.filter((s, i, a) => a.indexOf(s) === i && !dst.d.stack.some((x) => named(x) === named(s)))];
  // The "not similar" of a repeat (t969) moves to the old one: the same cause is not similar to the same records.
  const differs = [...new Set([...dst.d.differs, ...src.d.differs])].filter((r) => r !== dst.d.id);
  // t989: the "wrong" review of a repeat moves to the old one together with the "Wrong (tN): …" line in the body, otherwise the wrong cause is in the selection again.
  // We take the header list as is: a mark without a reason line is kept too, as in the file.
  const rawWrong = (/** @type {string} */ text) => list(blank(((parse(text).head || []).find((x) => x.key === 'wrong') || { value: '' }).value));
  const wrongOld = rawWrong(dst.text);
  const wrong = [...new Set([...wrongOld, ...rawWrong(src.text)])];
  // t1014: a pattern is merged only with a pattern; the from of the old one is the union of both, the repeat in it is replaced by the old one, the old one itself is not included.
  const isP = (/** @type {Decision} */ d) => d.type === 'паттерн';
  if (isP(src.d) !== isP(dst.d)) throw new Error(`${isP(src.d) ? from : into} — паттерн, ${isP(src.d) ? into : from} — нет: паттерн объединяют только с паттерном`);
  const relink = (/** @type {string[]} */ l, /** @type {string} */ self) => [...new Set(l.map((r) => (r === src.d.id ? dst.d.id : r)))].filter((r) => r !== self);
  const fromList = isP(dst.d) ? relink([...dst.d.from, ...src.d.from], dst.d.id) : dst.d.from;
  const p = parse(dst.text);
  for (const [key, v] of /** @type {Array<[string, string[]]>} */ ([['files', files], ['repeats', repeats], ...(differs.length > dst.d.differs.length ? [['differs', differs]] : []),
    ...(fromList.join() !== dst.d.from.join() ? [['from', fromList]] : []),
    ...(stack.length > dst.d.stack.length ? [['stack', stack]] : []), ...(wrong.length > wrongOld.length ? [['wrong', wrong]] : [])])) {
    const h = (p.head || []).find((x) => x.key === key);
    if (h) p.lines[h.line] = `${key}: ${headValue(v)}`; else put(p, p.headEnd - 1, 0, [`${key}: ${headValue(v)}`]);
    Object.assign(p, parse(joined(p)));
  }
  // The line "<title> (dN):" is already there: the previous pass appended the body but did not delete the file: a second time we do not append the body.
  const mark = `${src.d.title} (${src.d.id}):`;
  if (!p.lines.some((l) => l.trim() === mark)) {
    // t988: the repeat body goes before "## Portable conclusion", otherwise it becomes part of the section; the repeat section goes to the end of the old section.
    // The section is searched below the "# …" line, as in item: above the heading it is not a record section.
    const from = titleLine(p) + 1 || p.headEnd;
    const first = portSpans(p.lines, from)[0];
    const stop = first ? first.start : p.lines.length;
    let end = stop;
    while (end > 0 && !p.lines[end - 1].trim()) end--;
    put(p, end, stop - end, ['', mark, ...(src.d.text ? src.d.text.split(/\r?\n/) : []), '']);
    if (src.d.portable) {
      const last = portSpans(p.lines, from).pop();
      let at = last ? last.end : p.lines.length;
      while (at > 0 && !p.lines[at - 1].trim()) at--;
      put(p, at, 0, ['', ...(last ? [] : [`## ${PORTABLE}`]), mark, ...src.d.portable.split(/\r?\n/)]);
    }
    const at = p.lines.findIndex((l, i) => i >= p.headEnd && /^#\s/.test(l));
    const title = retitle ? retitle(dst.d.title, src.d.title).replace(/\s+/g, ' ').trim() : '';
    if (at >= 0 && title && title !== dst.d.title) p.lines[at] = `# ${title}`;
  }
  const text = joined(p);
  const after = item('d', dst.d.num, path.basename(dst.file), text);
  if ('error' in after) throw new Error(`объединение не принято: ${after.error}`);
  // t2011: dst.text is the check before a rename retry (as update, t2000): the old record was edited while it was busy: we do not overwrite.
  save(dst.file, text, dst.text);
  return { src, dst, isP, relink, after };
}

/**
 * "Not similar" (t969, a window button): append other to differs in the from header: the "similar" mark of this pair is no longer set, after a restart too.
 * The rollback is removing the number from differs in the file. @param {string} project @param {string} from d<N> @param {string} other d<N>
 */
function differ(project, from, other) {
  if (![from, other].every((r) => /^d\d+$/.test(String(r))) || from === other) throw new Error('нужны две разные записи d<N>');
  const at = locate(project, from);
  if (!fs.existsSync(at.file)) throw new Error(`нет файла ${path.basename(at.file)}`);
  const r = item('d', at.num, path.basename(at.file), readSmall(at.file));
  if ('error' in r) throw new Error(`файл с ошибкой не правим: ${r.error}`);
  const d = /** @type {Decision} */ (r.item);
  if (d.differs.includes(other)) return d;
  return /** @type {Decision} */ (update(project, from, (now) => ({ differs: [...new Set([...now.differs, other])] })));
}

/** The time for created fields: YYYY-MM-DD HH:MM by local time. */
function stamp() {
  const d = new Date();
  const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`;
}

/**
 * A person looked at a record with the review "wrong" and decided it is right (t989, the "right" button in the "To look at" window).
 * The lines "Wrong (tN): …" → "Checked by a person (YYYY-MM-DD): right, review tN removed", tN leaves wrong; the other bytes and line endings
 * stay as they were, so the record returns to the selection. Returns the previous lines, for the journal and the rollback.
 * @param {string} project @param {string} ref d<N> @param {string} card t<N> @returns {string[]}
 */
const reviewed = (project, ref, card) => again(() => reviewedOnce(project, ref, card));
/** @param {string} project @param {string} ref @param {string} card @returns {string[]} */
function reviewedOnce(project, ref, card) {
  if (!/^d\d+$/.test(String(ref))) throw new Error('проверяется запись d<N>');
  if (!/^t\d{1,6}$/.test(String(card))) throw new Error('отзыв снимается с карты t<N>');
  const { num, file } = locate(project, ref);
  if (!fs.existsSync(file)) throw new Error(`нет файла ${path.basename(file)}`);
  const old = readSmall(file);
  const before = item('d', num, path.basename(file), old);
  if ('error' in before) throw new Error(`файл с ошибкой не правим: ${before.error}`);
  const p = parse(old);
  const code = codeMask(p.lines, p.headEnd);
  const from = titleLine(p) + 1 || p.headEnd;
  const re = new RegExp(`^Неверно \\(${card}\\):`);
  /** @type {string[]} */
  const was = [];
  for (let i = from; i < p.lines.length; i++) {
    if (code[i] || !re.test(p.lines[i])) continue;
    was.push(p.lines[i]);
    p.lines[i] = `Проверено человеком (${stamp().slice(0, 10)}): верна, отзыв ${card} снят`;
  }
  if (!was.length) throw new Error(`у ${ref} нет строки «Неверно (${card}): …»`);
  // A tN without a "Wrong" line must not stay in wrong: the board would show "the mark does not act".
  const h = (p.head || []).find((x) => x.key === 'wrong');
  if (h) { const rest = list(blank(h.value)).filter((t) => t !== card); p.lines[h.line] = rest.length ? `wrong: ${headValue(rest)}` : 'wrong:'; }
  const text = joined(p);
  const after = item('d', num, path.basename(file), text);
  if ('error' in after) throw new Error(`правка не принята: ${after.error}`);
  save(file, text, old);
  return was;
}

/**
 * Mark a part of a "Not checked by a person" line (t1644): a dated mark is appended to the end of this part, the line stays, the other bytes of the file are the same.
 * The window and a command mark; the parse is humanParts. The "not needed" reason is required: without it in half a year nobody knows why the debt was lifted.
 * @param {string} project @param {string} ref f<N>.<K> @param {'done' | 'skip'} action @param {string} [why]
 * @param {string} [expect] the part text the person saw: if the file changed and another one is under the number, a refusal
 * @returns {{ id: string, text: string, state: string, date: string, why: string, was: string, file: string }}
 */
const humanMark = (project, ref, action, why = '', expect = '') => again(() => humanMarkOnce(project, ref, action, why, expect));
/** @param {string} project @param {string} ref @param {'done' | 'skip'} action @param {string} why @param {string} expect */
function humanMarkOnce(project, ref, action, why, expect) {
  const m = /^(f\d{1,6})\.(\d{1,4})$/.exec(String(ref));
  if (!m) throw new Error(`неверная ссылка «${ref}»: нужно f<номер>.<номер части>, например f19.1`);
  if (action !== 'done' && action !== 'skip') throw new Error('отметка — done или skip');
  const reason = humanReason(why);
  if (action === 'skip' && !reason) throw new Error('«не нужно»: напишите причину');
  const { num, file } = locate(project, m[1]);
  if (!fs.existsSync(file)) throw new Error(`фазы ${m[1]} на доске нет`);
  const old = readSmall(file);
  const lang = boardLang(project);
  const before = item('f', num, path.basename(file), old, lang);
  if ('error' in before) throw new Error(`файл с ошибкой не правим: ${before.error}`);
  const p = parse(old);
  const part = humanParts(m[1], p).find((x) => x.id === ref);
  if (!part) throw new Error(`в ${m[1]} нет части ${ref}: посмотрите список заново`);
  if (expect && expect !== part.text) throw new Error(`строка ${ref} изменилась: теперь «${part.text}». Посмотрите список заново`);
  if (part.state !== 'open') throw new Error(`${ref} уже отмечена: ${part.state === 'skip' ? `не нужно (${part.why})` : 'проверил'} ${part.date}`);
  const date = stamp().slice(0, 10);
  const mark = action === 'skip' ? `[${say('не нужно', lang)} ${date}: ${reason}]` : `[${say('проверил', lang)} ${date}]`;
  const was = p.lines[part.line];
  p.lines[part.line] = `${was.slice(0, part.end)} ${mark}${was.slice(part.end)}`;
  const text = joined(p);
  const after = item('f', num, path.basename(file), text, lang);
  if ('error' in after) throw new Error(`правка не принята: ${after.error}`);
  save(file, text, old);
  return { id: ref, text: part.text, state: action, date, why: action === 'skip' ? reason : '', was, file: path.basename(file) };
}

/** Issue the next card (t) or record (d) number and write it into the counter. @param {string} project @param {'t' | 'd'} kind */
function nextId(project, kind) {
  if (kind !== 't' && kind !== 'd') throw new Error('счётчик есть у карт (t) и записей (d)');
  const dir = ensureRoot(project);
  // t2059 (d969): the counter was busy, and in the pause of a rename retry another process (a second "kermach roadmap new") advanced it: a blind write
  // would return it back, and the number of a deleted card between the values would be issued again. Before a retry save checks the file against the read text;
  // if it changed, we read the counter anew and count the number again. If there is no file, there is nothing to check against, we write as before.
  for (let tries = 0; ; tries++) {
    const c = readCounter(dir);
    const n = Math.max(c.obj[kind] || 0, maxNum(scan(dir).byId, kind)) + 1;
    const obj = { t: 0, d: 0, ...c.obj, [kind]: n };
    try {
      save(inside(dir, 'counter.json'), `{ ${Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }\n`, c.text);
      return `${kind}${n}`;
    } catch (e) {
      if (!e || /** @type {any} */ (e).code !== 'KERMACH_CHANGED' || tries >= 9) throw e;
    }
  }
}

/** The label of the line with a verbatim symptom in the body of a d<N> record (t867). */
const ERROR_LINE = 'Текст ошибки:';

/**
 * A new card (in "Inbox" if there is no phase), phase or record. Returns the number.
 * @param {string} project @param {'card' | 'phase' | 'decision'} what @param {Record<string, unknown>} data title and fields, as in update
 */
function create(project, what, data) {
  const kind = { card: 't', phase: 'f', decision: 'd' }[what];
  if (!kind) throw new Error('создаётся card, phase или decision');
  const title = String(data.title || '').trim();
  if (!title || /[\r\n]/.test(title)) throw new Error('заголовок — одна непустая строка');
  const dir = ensureRoot(project);
  const defaults = kind === 't' ? { phase: '', status: 'в очереди', agent: '', depends: [], human: '', created: stamp() }
    : kind === 'f' ? { status: 'запланирована', health: '' } : { type: 'решение', card: '', files: [], date: stamp().slice(0, 10), agent: '' };
  /** @type {Record<string, unknown>} */
  const head = { ...defaults };
  for (const k of HEAD_KEYS[kind]) if (data[k] !== undefined) head[k] = data[k];
  // Format words are in the board language (t1429): status, kind, field labels. Values come as Russian words, as in the whole program.
  const lang = boardLang(project);
  const body = ['---', '---', `# ${title}`];
  if (kind === 't') for (const [k, l] of Object.entries(CARD_FIELDS)) body.push(...fieldHead(say(l, lang), bodyLines(data[k], CARD_FIELDS, k, lang)));
  if (kind === 'f') body.push(...fieldHead(say(PHASE_FIELDS.goal, lang), bodyLines(data.goal, PHASE_FIELDS, 'goal', lang)), `${say(PHASE_FIELDS.criteria, lang)}:`);
  // t867: a record without text gets an "Error text:" line: kermach roadmap notes finds it by the verbatim symptom, and does not find it by the cause alone (t526 → d161).
  if (kind === 'd') body.push(String(data.text || '').trim() || `${ERROR_LINE} —`);
  const headLines = Object.entries(head).map(([k, v]) => { const s = headValue(headWord(kind, k, v, lang)); return s ? `${k}: ${s}` : `${k}:`; });
  const textOf = (/** @type {string} */ id) => [body[0], `id: ${id}`, ...headLines, ...body.slice(1)].join('\n') + '\n';
  // We check before issuing a number: wrong fields must not burn a number in the counter.
  const check = item(kind, 1, `${kind}1.md`, textOf(`${kind}1`), lang);
  if ('error' in check) throw new Error(`не принято: ${check.error}`);
  // The number is taken by a file that appeared after the count (an agent or another process created a card at the same moment, t804): the next number:
  // wx does not let a foreign file be overwritten, and without a retry a person got EEXIST and a burned number.
  let id = '';
  for (let tries = 0; ; tries++) {
    id = kind === 'f' ? `f${maxNum(scan(dir).byId, 'f') + 1}` : nextId(project, /** @type {'t' | 'd'} */ (kind));
    try { own.create(...own.placeOf(inside(dir, `${id}.md`)), textOf(id)); break; } catch (e) {
      if (!e || /** @type {any} */ (e).code !== 'EEXIST' || tries >= 19) throw e;
    }
  }
  if (kind === 'f' && Array.isArray(data.criteria)) update(project, id, { criteria: data.criteria });
  return id;
}

/** The note state (t1628): dropped, taken or new; for a record of another kind, empty. @param {any} d @returns {'' | 'новая' | 'взята' | 'снята'} */
const noteState = (d) => (d.type !== 'заметка' ? '' : d.cancelled ? 'снята' : d.taken ? 'взята' : 'новая');

/**
 * The note text as a card field: without an empty "Error text: —" line. A line that would be read as a new field or heading
 * (and for an unclosed ``` as a block up to the end of the file) gets "— " in front: otherwise one such line in a note would forbid creating a card.
 * @param {string} text @param {string} lang @returns {string}
 */
function noteBody(text, lang) {
  const ls = bodyLs(text).filter((l) => !/^[ \t]*Текст ошибки:[ \t]*[—-]?[ \t]*$/.test(l));
  // bodyText does not look at the first line: it follows the field label. But in a card this line may not be first: before it there is a command text or another note.
  for (let i = 0; i <= ls.length; i++) {
    const r = bodyText(['—', ...ls].join('\n'), CARD_FIELDS, lang);
    if (!r.code) break;
    const at = ls.indexOf(r.line);
    if (at < 0) break;
    ls[at] = `— ${ls[at].trim()}`;
  }
  return ls.join('\n').trim();
}

/** The board notes lock (t1693): a file with a dot, scan does not see it. Older than LOCK_STALE_MS or from a dead process, it is removed. */
const NOTE_LOCK = '.notes.lock';
const LOCK_STALE_MS = 30000;
const LOCK_WAIT_MS = 5000;

/** Whether the process with this number is alive. @param {number} pid */
function pidAlive(pid) {
  if (!(pid > 0)) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

// t1992: the polling step of a foreign lock. The kermach command is 25 ms, as it was. The main process is 100 ms: each round (wx, a lock read, a process check)
// costs about 1.4 ms of the thread, with a 25 ms step a 5 s wait took ~290 ms (spikes/t1992-note-lock); a person will not notice an extra 0.1 s at a button.
const LOCK_STEP_MS = 25;
const LOCK_STEP_ASYNC_MS = 100;
/**
 * t1992: steps with pauses are a generator: at a pause it yields a number of milliseconds, and the driver waits (like grader.answer, t1987).
 * runSync waits with Atomics.wait: the kermach command, its own process. runAsync waits with setTimeout: the program main process:
 * Atomics.wait there held all windows and the daemon while another session holds the notes lock, up to 5 s.
 * @template T @param {Generator<number, T, void>} g @returns {T}
 */
function runSync(g) {
  try {
    for (let s = g.next(); ; s = g.next()) { if (s.done) return s.value; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s.value); }
  } finally { g.return(/** @type {any} */ (undefined)); }
}
/** The asynchronous driver (t1992): pauses are setTimeout, the thread is free. @template T @param {Generator<number, T, void>} g @returns {Promise<T>} */
async function runAsync(g) {
  try {
    for (let s = g.next(); ; s = g.next()) { if (s.done) return s.value; await new Promise((r) => setTimeout(r, s.value)); }
  } finally { g.return(/** @type {any} */ (undefined)); }
}

/**
 * Run fn under the board notes lock: two sessions at once will not create two cards for one note and will not give it both taken and cancelled.
 * The lock is a .notes.lock file (wx) with the process number and time; after a process crash it does not hang: a dead number or age, and it is removed.
 * Synchronous, for the kermach command (its own process). In the program main process it is withNoteLockAsync (t1992).
 * @template T @param {string} project @param {() => T} fn @returns {T}
 */
function withNoteLock(project, fn) { return runSync(noteLockSteps(project, fn, LOCK_STEP_MS)); }
/**
 * withNoteLock for the program main process (t1992): waiting for a foreign lock does not hold the thread; fn is the same, synchronous.
 * @template T @param {string} project @param {() => T} fn @returns {Promise<T>}
 */
function withNoteLockAsync(project, fn) { return runAsync(noteLockSteps(project, fn, LOCK_STEP_ASYNC_MS)); }
/**
 * The same lock in another file (goal.js), synchronous. busy is the refusal when a neighbor does not release it in time.
 * @template T @param {string} file its folder exists @param {string} busy @param {() => T} fn @returns {T}
 */
function withLock(file, busy, fn) { return runSync(lockSteps(file, busy, fn, LOCK_STEP_MS)); }
/** @template T @param {string} project @param {() => T} fn @param {number} step @returns {Generator<number, T, void>} */
function* noteLockSteps(project, fn, step) {
  return yield* lockSteps(inside(ensureRoot(project), NOTE_LOCK), 'заметки сейчас правит другая сессия — повторите команду через несколько секунд', fn, step);
}
/**
 * The steps of withNoteLock (t1992): yield is a pause before a new attempt to take the lock.
 * Taking the lock, fn and releasing the lock are one synchronous piece after the last pause: there are no pauses under the lock, as before.
 * @template T @param {string} file @param {string} busy @param {() => T} fn @param {number} step the pause between attempts, ms @returns {Generator<number, T, void>}
 */
function* lockSteps(file, busy, fn, step) {
  const mine = JSON.stringify({ pid: process.pid, at: Date.now(), r: Math.random().toString(36).slice(2) });
  const until = Date.now() + LOCK_WAIT_MS;
  for (let round = 0; ; round++) {
    // t2004: the limit and the pause are at the start of every round except the first. The branches below go to a new round through continue: the lock cannot be read
    // (a folder in its place, a file being deleted on Windows), statSync failed, an abandoned lock cannot be renamed (the file is held without delete rights).
    // When the limit and the pause stood at the end of a round, such a lock spun the loop without end and without a pause: 20,000 rounds in 6.5 s, CPU 6.6 s,
    // and in the window main process (withNoteLockAsync) also a thread without a single yield (spikes/t2004-notelock/probe-cpu-before.txt).
    // A released abandoned lock also waits one step before a new attempt: 25 ms in the command, 100 ms in the window.
    if (round > 0) {
      if (Date.now() > until) throw new Error(busy);
      yield step;
    }
    try { fs.writeFileSync(file, mine, { flag: 'wx' }); break; } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST' && /** @type {any} */ (e).code !== 'EPERM') throw e;
    }
    let seen = '';
    try { seen = fs.readFileSync(file, 'utf8'); } catch { continue; }
    /** @type {any} */
    let h = {};
    try { h = JSON.parse(seen); } catch { h = {}; }
    let age = 0;
    try { age = Date.now() - (Number(h.at) || fs.statSync(file).mtimeMs); } catch { continue; }
    // An empty or half-written file younger than a second: a neighbor is just writing it; otherwise by the process number and age.
    const stale = age > LOCK_STALE_MS || (h.pid ? !pidAlive(Number(h.pid)) : age > 1000);
    if (stale) {
      // We release by rename: one will succeed. If the wrong file was carried off (a neighbor managed to release and put its own), we return it.
      const moved = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      try { fs.renameSync(file, moved); } catch { continue; }
      let got = '';
      try { got = fs.readFileSync(moved, 'utf8'); } catch { /* none */ }
      if (got !== seen) { try { fs.linkSync(moved, file); } catch { /* already a new one */ } }
      try { fs.unlinkSync(moved); } catch { /* none */ }
      continue;
    }
  }
  try { return fn(); } finally {
    try { if (fs.readFileSync(file, 'utf8') === mine) fs.unlinkSync(file); } catch { /* already released */ }
  }
}

/**
 * Create one card from notes (t1628): a card in "Inbox" (or in data.phase) with the title and text of the notes, its number goes into taken of each note.
 * This is both the window, and kermach roadmap note take, and new t --from-note: a card created so closes the note itself.
 * All notes are already taken into one card (a second click, a second tab): the same card, not a second one: again: true.
 * The default title is the note title for one note, with numbers for several; the other card fields come from data as in create.
 * @param {string} project @param {string[]} refs d<N> @param {Record<string, any>} [data]
 * @returns {{ card: string, notes: string[], again: boolean }}
 */
function noteCard(project, refs, data = {}) { return withNoteLock(project, () => noteCardNow(project, refs, data)); }
/** noteCard for the program main process (t1992): a foreign notes lock is awaited without stopping the thread. @param {string} project @param {string[]} refs @param {Record<string, any>} [data] @returns {Promise<{ card: string, notes: string[], again: boolean }>} */
function noteCardAsync(project, refs, data = {}) { return withNoteLockAsync(project, () => noteCardNow(project, refs, data)); }
/** @param {string} project @param {string[]} refs @param {Record<string, any>} data */
function noteCardNow(project, refs, data) {
  const ids = [...new Set((refs || []).map(String))];
  if (!ids.length) throw new Error('нужен номер заметки d<N>');
  const bad = ids.find((r) => !/^d\d{1,6}$/.test(r));
  if (bad) throw new Error(`«${bad}» — нужно d<номер> заметки`);
  // t2013 (d951): we read only the needed notes, not the whole board. read() cost ~170 ms of ~205 ms of "to card" on a board of 2400 files,
  // and the program main process stood all that time. We read under the lock and clean (readSmall, not the warm-up memory): a taken that
  // another process wrote a moment ago is visible: the lock protects exactly from two cards for one note.
  // We look for the number as read() does: the scan key is d725, "d0725" is not found. Two files with a number, a file with an error: a refusal "no record", as it was.
  const dir = root(project);
  ownRoot(project, dir);
  const { byId } = scan(dir);
  const lang = boardLang(project);
  const notes = ids.map((ref) => {
    const names = byId.get(ref) || [];
    if (names.length !== 1) throw new Error(names.length ? `нет записи ${ref}: два файла с номером ${ref}: ${names.join(', ')}` : `нет записи ${ref}`);
    let r;
    try { r = item('d', Number(ref.slice(1)), names[0], readSmall(inside(dir, names[0])), lang); } catch (e) {
      throw new Error(`нет записи ${ref}: ${names[0]} не читается — ${e instanceof Error ? e.message : e}`);
    }
    if ('error' in r) throw new Error(`нет записи ${ref}: файл с ошибкой — ${r.error}`);
    const d = /** @type {Decision} */ (r.item);
    if (d.type !== 'заметка') throw new Error(`${ref} — не заметка, а «${d.type}»`);
    if (d.cancelled) throw new Error(`${ref} снята ${d.cancelled}: в карту не берётся`);
    // t1691, as in read(): the card the note was taken into does not exist (the file was deleted): the note is new again.
    if (d.taken && !byId.has(d.taken)) d.taken = '';
    return d;
  });
  const had = [...new Set(notes.map((d) => d.taken).filter(Boolean))];
  if (had.length === 1 && notes.every((d) => d.taken === had[0])) return { card: had[0], notes: ids, again: true };
  if (had.length) throw new Error(`часть заметок уже взята: ${notes.filter((d) => d.taken).map((d) => `${d.id} в ${d.taken}`).join(', ')}`);
  const one = notes.length === 1;
  const texts = notes.map((d) => {
    const t = noteBody(d.text, lang);
    return one ? (t || d.title) : [`${d.id} · ${d.title}`, t].filter(Boolean).join('\n');
  });
  const given = String(data.what || '').trim();
  const files = [...new Set(notes.flatMap((d) => d.files))];
  const { what: _w, title: _t, ...rest } = data;
  const card = create(project, 'card', {
    ...(files.length ? { files: files.map((f) => '`' + f + '`').join(', ') } : {}),
    source: ids.join(', '),
    ...rest,
    title: String(data.title || '').trim() || (one ? notes[0].title : `${ids.join(', ')}: ${notes[0].title}`),
    what: [given, ...texts].filter(Boolean).join('\n'),
  });
  for (const ref of ids) update(project, ref, { taken: card });
  return { card, notes: ids, again: false };
}

/**
 * Drop a note (t1628): cancelled with today's date and a line "Dropped (date): reason" in the text, the file stays. The reason is required.
 * The line goes before "## Portable conclusion": otherwise it would land in a foreign section. @param {string} project @param {string} ref d<N> @param {string} why
 * @returns {{ id: string, date: string, why: string, file: string }}
 */
function noteDrop(project, ref, why) { return withNoteLock(project, () => again(() => noteDropNow(project, ref, why))); }
/** noteDrop for the program main process (t1992). @param {string} project @param {string} ref @param {string} why @returns {Promise<{ id: string, date: string, why: string, file: string }>} */
function noteDropAsync(project, ref, why) { return withNoteLockAsync(project, () => again(() => noteDropNow(project, ref, why))); }
/** @param {string} project @param {string} ref @param {string} why */
function noteDropNow(project, ref, why) {
  const reason = String(why || '').replace(/\s+/g, ' ').trim();
  if (!reason) throw new Error('нужна причина: почему заметка снята');
  if (!/^d\d{1,6}$/.test(String(ref))) throw new Error(`«${ref}» — нужно d<номер> заметки`);
  const { num, file } = locate(project, ref);
  if (!fs.existsSync(file)) throw new Error(`нет файла ${path.basename(file)}`);
  const lang = boardLang(project);
  const old = readSmall(file);
  const before = item('d', num, path.basename(file), old, lang);
  if ('error' in before) throw new Error(`файл с ошибкой не правим: ${before.error}`);
  const d = /** @type {any} */ (before.item);
  if (d.type !== 'заметка') throw new Error(`${ref} — не заметка, а «${d.type}»`);
  if (d.cancelled) throw new Error(`${ref} уже снята ${d.cancelled}`);
  // t1691: the card the note was taken into does not exist (the file was deleted): the note can be dropped.
  if (d.taken && (scan(root(project)).byId.get(d.taken) || []).length) throw new Error(`${ref} уже взята в карту ${d.taken}: снимать нечего`);
  const date = stamp().slice(0, 10);
  const p = parse(old);
  const tl = titleLine(p);
  const port = tl < 0 ? [] : portSpans(p.lines, tl + 1);
  let at = port.length ? port[0].start : p.lines.length;
  while (at > p.headEnd && !p.lines[at - 1].trim()) at--;
  put(p, at, 0, [`Снята (${date}): ${reason}`]);
  // The file ended with a line end: the trailing empty line stayed after the insert. It did not: the new line is already the last, as it was.
  // t1691: the note was taken into a deleted card: taken becomes empty, otherwise the board would notice "both taken and dropped".
  const tk = d.taken ? (p.head || []).find((x) => x.key === 'taken') : null;
  if (tk) p.lines[tk.line] = 'taken:';
  const h = (p.head || []).find((x) => x.key === 'cancelled');
  if (h) p.lines[h.line] = `cancelled: ${date}`;
  else put(p, p.headEnd - 1, 0, [`cancelled: ${date}`]);
  const text = joined(p);
  const after = item('d', num, path.basename(file), text, lang);
  if ('error' in after) throw new Error(`правка не принята: ${after.error}`);
  save(file, text, old);
  return { id: String(ref), date, why: reason, file };
}

/**
 * Return a dropped note (t1692): the cancelled line leaves the header, the "Dropped (date): reason" lines leave the text. The file is otherwise the same.
 * @param {string} project @param {string} ref d<N> @returns {{ id: string, was: string, file: string }}
 */
function noteRestore(project, ref) { return withNoteLock(project, () => again(() => noteRestoreNow(project, ref))); }
/** @param {string} project @param {string} ref */
function noteRestoreNow(project, ref) {
  if (!/^d\d{1,6}$/.test(String(ref))) throw new Error(`«${ref}» — нужно d<номер> заметки`);
  const { num, file } = locate(project, ref);
  if (!fs.existsSync(file)) throw new Error(`заметки ${ref} нет: нет файла ${path.basename(file)}`);
  const lang = boardLang(project);
  const old = readSmall(file);
  const before = item('d', num, path.basename(file), old, lang);
  if ('error' in before) throw new Error(`файл с ошибкой не правим: ${before.error}`);
  const d = /** @type {any} */ (before.item);
  if (d.type !== 'заметка') throw new Error(`${ref} — не заметка, а «${d.type}»`);
  if (!d.cancelled) throw new Error(`${ref} не снята: возвращать нечего`);
  const p = parse(old);
  const drop = new Set();
  const h = (p.head || []).find((x) => x.key === 'cancelled');
  if (h) drop.add(h.line);
  for (let i = p.headEnd; i < p.lines.length; i++) if (/^Снята \(\d{4}-\d{2}-\d{2}\):/.test(p.lines[i])) drop.add(i);
  for (const i of [...drop].sort((a, b) => b - a)) put(p, i, 1, []);
  const text = joined(p);
  const after = item('d', num, path.basename(file), text, lang);
  if ('error' in after) throw new Error(`правка не принята: ${after.error}`);
  if (/** @type {any} */ (after.item).cancelled) throw new Error('правка не принята: cancelled осталась');
  save(file, text, old);
  return { id: String(ref), was: d.cancelled, file };
}

/** What was read from the file, without format words: so we compare a file before and after a language change (t1429). @param {any} it */
const meaning = (it) => JSON.stringify({ ...it, body: undefined, sections: it.sections && Object.fromEntries(Object.entries(it.sections).map(([k, s]) => [k, /** @type {any} */ (s).text])) });

/**
 * The format words of one file in language to (t1429): header values from HEAD_LISTS and head-keys.js, the words of tested, card and phase field labels, passport section headings;
 * for the passport also lang: in the header (ru means no line). Free text, foreign keys and line endings stay as they were.
 * The file must be read the same as before the change: otherwise an error: a free line "Why: …" of a Russian card on an English board would become a field.
 * @param {string} kind @param {number} num @param {string} name @param {string} text @param {string} from @param {string} to
 * @returns {{ text: string } | { error: string, differs?: boolean }}
 */
function relang(kind, num, name, text, from, to) {
  const was = item(kind, num, name, text, from);
  if ('error' in was) return { error: was.error };
  const p = parse(text);
  const { lines } = p;
  const lists = HEAD_LISTS[kind] || {};
  for (const h of p.head || []) {
    if (kind === 't' && headKeys.has(h.key)) {
      const v = headKeys.writeKey(h.key, h.value, to, HEAD_WORDS);
      if (v !== h.value) lines[h.line] = `${h.key}: ${v}`;
      continue;
    }
    if (kind === 't' && h.key === 'tested') {
      const v = headKeys.writeList(h.value, TESTED, to, HEAD_WORDS);
      if (v !== h.value) lines[h.line] = `${h.key}: ${v}`;
      continue;
    }
    const c = lists[h.key] ? canon(lists[h.key], blank(h.value)) : '';
    if (c && say(c, to) !== h.value) lines[h.line] = `${h.key}: ${say(c, to)}`;
  }
  if (kind === 'passport') {
    for (const s of Object.values(sections(p, from))) {
      const t = say(PASSPORT[/** @type {keyof PASSPORT} */ (s.key)], to);
      if (s.title !== t) lines[s.start] = lines[s.start].replace(s.title, t);
    }
    const h = (p.head || []).find((x) => x.key === 'lang');
    if (h && to === 'ru') put(p, h.line, 1, []);
    else if (h) lines[h.line] = `lang: ${to}`;
    else if (to !== 'ru') put(p, p.head ? p.headEnd - 1 : 0, 0, p.head ? [`lang: ${to}`] : ['---', `lang: ${to}`, '---']);
  } else if (kind === 't' || kind === 'f') {
    const fields = kind === 't' ? CARD_FIELDS : PHASE_FIELDS;
    for (const s of Object.values(spans(p, fields, from))) {
      const l = lines[s.start];
      const t = say(fields[s.key], to);
      if (l.slice(0, l.indexOf(':')) !== t) lines[s.start] = t + l.slice(l.indexOf(':'));
    }
  }
  const out = joined(p);
  const now = item(kind, num, name, out, to === 'ru' ? '' : to);
  if ('error' in now) return { error: now.error };
  if (meaning(now.item) !== meaning(was.item)) return { error: 'на новом языке файл читался бы иначе: строка свободного текста начинается с подписи поля этого языка', differs: true };
  return { text: out };
}

/**
 * Change the board language (t1429): lang: in the passport and the format words in all files: header values, field labels, passport sections.
 * First all files are translated in memory. If even one would be read differently in the new language, a refusal, nothing is written: on the new board it
 * would be read differently and untranslated. A file with a parse error is not edited: it is in skipped: the old board does not read it either.
 * Before writing, the whole board folder is copied to .kermach\roadmap-backup-YYYYMMDD-HHMMSS (outside the board folder: otherwise read would read the copy).
 * The passport with lang: is written last.
 * @param {string} project @param {string} lang ru, uk, en or de
 * @returns {{ lang: string, backup: string, changed: string[], skipped: Problem[] }}
 */
function setLang(project, lang) {
  const to = String(lang || '').trim().toLowerCase();
  if (!LANGS.includes(to)) throw new Error(`язык доски «${lang}»: допустимы ${LANGS.join(', ')}`);
  const dir = root(project);
  if (!fs.existsSync(dir)) throw new Error('доски нет: папка .kermach\\roadmap не заведена');
  ownRoot(project, dir);
  const from = boardLang(project);
  const { byId } = scan(dir);
  /** @type {Array<[string, number, string]>} */
  const todo = [...byId.values()].filter((n) => n.length === 1).map(([n]) => /** @type {[string, number, string]} */ ([n[0], Number(/** @type {RegExpExecArray} */ (NAME_RE.exec(n))[2]), n]));
  if (fs.existsSync(path.join(dir, 'passport.md'))) todo.push(['passport', 0, 'passport.md']);
  /** @type {Array<{ file: string, name: string, text: string, out: string }>} */
  const plan = [];
  /** @type {Problem[]} */
  const skipped = [];
  /** @type {Problem[]} */
  const differ = [];
  for (const [kind, num, name] of todo) {
    try {
      const file = inside(dir, name);
      const text = readSmall(file);
      const r = relang(kind, num, name, text, from, to);
      if ('error' in r) (r.differs ? differ : skipped).push({ file: name, reason: r.error });
      else if (r.text !== text) plan.push({ file, name, text, out: r.text });
    } catch (e) { skipped.push({ file: name, reason: e instanceof Error ? e.message : String(e) }); }
  }
  if (differ.length) throw new Error(`язык не сменён, файлы не тронуты: на языке ${to} иначе читались бы ${differ.map((x) => x.file).join(', ')} — строка свободного текста начинается с подписи поля этого языка, поправьте её`);
  const d = new Date();
  const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const base = path.join(path.dirname(dir), `roadmap-backup-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`);
  // A second language change in the same second: a numbered copy, the previous one is not touched.
  let backup = base;
  const at = (/** @type {string} */ p) => path.relative(path.resolve(project), p);
  own.stays(path.resolve(project), at(base));
  for (let i = 2; ; i++) {
    try { fs.mkdirSync(backup); break; } catch (e) { if (!e || /** @type {any} */ (e).code !== 'EEXIST' || i > 99) throw e; backup = `${base}-${i}`; }
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isFile()) own.create(path.resolve(project), at(path.join(backup, e.name)), { from: path.join(dir, e.name) });
  /** @type {string[]} */
  const changed = [];
  for (const x of plan) {
    // The file was edited while the translation ran (an agent closed a card): we do not overwrite it: it is in skipped, its words will be fixed by a repeated language change.
    // t2011: x.text also in save: a check before a rename retry too: the file was busy, an agent wrote to it at that moment: also into skipped.
    try {
      if (readSmall(x.file) !== x.text) { skipped.push({ file: x.name, reason: 'файл изменился во время смены языка — не тронут' }); continue; }
      save(x.file, x.out, x.text);
      changed.push(x.name);
    } catch (e) { skipped.push({ file: x.name, reason: e instanceof Error ? e.message : String(e) }); }
  }
  // There is no passport: there is nowhere to write the language: we create a passport of one header.
  if (to !== 'ru' && !fs.existsSync(path.join(dir, 'passport.md'))) { save(inside(dir, 'passport.md'), `---\nlang: ${to}\n---\n`, null); changed.push('passport.md'); }
  return { lang: to, backup, changed, skipped };
}

/**
 * Watching the board folder: onChange once per batch of edits, delay ms after the last (no later than maxWait from the first).
 * Polling, not fs.watch (t533): fs.watch on Windows holds the folder open, and the project folder or any above cannot be renamed (EPERM).
 * Polling at two levels, so a board of 300 cards takes less than 1% of a core (stat on Windows is 50-90 µs of CPU):
 * - once per poll ms the folder file list: a new, deleted, renamed card is visible at once;
 * - mtime and size of files in portions of slice per round: the folder mtime does not show an edit of a file inside. A board up to slice cards is checked whole every round.
 * Files whose edit or appearance was already seen (up to HOT pieces, HOT_MS) are checked every round: an agent writes into one card many times.
 * pin is file names to watch every round without the HOT limit and term: cards with a live launch (t515), an agent writes into them.
 * When an edit is found, until the event the rounds go every fast ms and look only at these files: a batch of edits gives one event at any poll.
 * The read is asynchronous and one at a time: a hung folder does not hold the main process, polls do not pile up. close() removes everything: node exits by itself.
 * @param {string} project @param {() => void} onChange
 * @param {{ delay?: number, maxWait?: number, poll?: number, fast?: number, slice?: number, log?: (s: string) => void, pin?: () => string[] }} [opts]
 */
function watch(project, onChange, opts = {}) {
  const dir = root(project);
  const delay = opts.delay ?? 250, maxWait = opts.maxWait ?? 800, poll = opts.poll ?? 500, fast = opts.fast ?? 200, slice = opts.slice ?? 50;
  const HOT = 10, HOT_MS = 10 * 60 * 1000;
  const log = opts.log || (() => {});
  // t1997: the program journal for the line about board memory overflow: the window gives it to the watch; if setLog was called, we do not override it.
  if (opts.log && !LOG) setLog(opts.log);
  /** @type {NodeJS.Timeout | null} */
  let timer = null;
  /** @type {NodeJS.Timeout | null} */
  let next = null;
  let first = 0, closed = false, said = '', pos = 0;
  /** The folder: null means the first round has not passed (it only remembers), false means there is no folder, true means there is. @type {boolean | null} */
  let has = null;
  /** File → "mtime size"; '' means not seen yet. @type {Map<string, string>} */
  let files = new Map();
  /** File → when its edit was seen. @type {Map<string, number>} */
  const hot = new Map();
  /**
   * t1711: "mtime size" of files as the last warm-up (prime) saw them. The board was read by the warm-up without lstat:
   * the first round compares with it, and an edit made after the warm-up but before the watch gives an event and is not lost.
   * @type {Map<string, string>}
   */
  const seed = new Map();
  // Taken in the first round, not here: the window turns on the watch before its writes (phaseRun), and remember() puts their keys into TEXTS.
  const seedNow = () => {
    const gen = PRIMED.get(dir) || 0;
    for (const [f, e] of TEXTS) if (gen && /** @type {any} */ (e).v === gen && path.dirname(f) === dir) { const k = e.key.split(':'); seed.set(path.basename(f), `${k[0]} ${k[2]}`); }
  };
  const fire = () => {
    timer = null; first = 0;
    if (closed) return;
    try { onChange(); } catch (e) { log(`ошибка в обработчике изменений доски: ${e instanceof Error ? e.message : e}`); }
  };
  const later = () => {
    if (closed) return;
    const now = Date.now();
    if (!first) first = now;
    if (timer) clearTimeout(timer);
    timer = setTimeout(fire, Math.max(0, Math.min(delay, first + maxWait - now)));
  };
  /** The folder file list; if there is no folder or it leads outside the project, null. @returns {Promise<string[] | null>} */
  const list = async () => {
    /** @type {fs.Dirent[]} */
    let all;
    try { all = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return null; }
    // The board folder leads outside the project (a link): we do not watch, one journal line per each new refusal.
    // We check when the folder appeared, not on every round: realpath twice per round is extra load.
    if (!has) {
      try { await ownRootAsync(project, dir); said = ''; } catch (e) {
        const m = e instanceof Error ? e.message : String(e);
        if (m !== said) { said = m; log(`слежение за ${dir} не включено: ${m}`); }
        return null;
      }
    }
    return all.filter((e) => !ignored(e.name) && e.isFile()).map((e) => e.name).sort();
  };
  /** The "mtime size" of a file; if the file vanished, ''. @param {string} name */
  const sign = (name) => fs.promises.stat(path.join(dir, name)).then((s) => `${s.mtimeMs} ${s.size}`, () => '');
  /** One round; quick means only files with an edit (a batch is being merged). */
  const check = async (/** @type {boolean} */ quick) => {
    const names = await list();
    if (closed) return;
    const start = has === null;
    if (start) seedNow();
    let changed = (names !== null) !== has && !start;
    has = names !== null;
    /** @type {Map<string, string>} */
    const now = new Map();
    for (const n of names || []) now.set(n, files.has(n) ? /** @type {string} */ (files.get(n)) : (start && seed.has(n) ? /** @type {string} */ (seed.get(n)) : ''));
    // The first round by the warm-up: a card file that appeared or vanished after the warm-up is also an edit.
    let seedHit = start && seed.size > 0 && ([...seed.keys()].some((n) => !now.has(n)) || [...now.keys()].some((n) => n.endsWith('.md') && !seed.has(n)));
    if (!changed && (now.size !== files.size || [...now.keys()].some((n) => !files.has(n)))) changed = true;
    const t = Date.now();
    // A new file is also "with an edit": it is usually appended next, and the merge must see it.
    if (!start) for (const n of now.keys()) if (!files.has(n)) hot.set(n, t);
    for (const [n, at] of hot) if (!now.has(n) || t - at > HOT_MS) hot.delete(n);
    /** @type {Set<string>} */
    const look = new Set(hot.keys());
    if (opts.pin) for (const n of opts.pin()) if (now.has(n)) look.add(n);
    const keys = [...now.keys()];
    for (const n of keys) if (!now.get(n)) look.add(n);
    if (start && seed.size) for (const n of keys) look.add(n);
    if (!quick) {
      if (keys.length <= slice) for (const n of keys) look.add(n);
      else { for (let i = 0; i < slice; i++) look.add(keys[(pos + i) % keys.length]); pos = (pos + slice) % keys.length; }
    }
    const got = await Promise.all([...look].map(async (n) => [n, await sign(n)]));
    if (closed) return;
    for (const [n, v] of got) {
      const was = now.get(n);
      now.set(n, v);
      if (was && v !== was) { changed = true; hot.set(n, t); if (start) seedHit = true; }
    }
    if (hot.size > HOT) for (const [n] of [...hot].sort((x, y) => x[1] - y[1]).slice(0, hot.size - HOT)) hot.delete(n);
    files = now;
    if ((changed && !start) || seedHit) later();
  };
  const loop = async () => {
    next = null;
    if (closed) return;
    const quick = !!timer;
    try { await check(quick); } catch (e) { log(`опрос папки доски: ${e instanceof Error ? e.message : e}`); }
    if (!closed) next = setTimeout(loop, timer ? fast : poll);
  };
  // The first round without a call: the board was just read. It looks at all files: each is not seen yet.
  loop();
  return {
    close() { closed = true; if (timer) clearTimeout(timer); timer = null; if (next) clearTimeout(next); next = null; },
  };
}

/** A readiness sign is named in a text when the text has at least this share of the sign words (words: case-insensitive, the first five letters). */
const CRIT_HIT = 0.5;
/**
 * The roadmap check without AI (t1437): errors visible by looking at board files. It does not read the disk: it works over the already read board (d449).
 * A phase: there is no review card (noReview), there are no readiness signs (noCriteria). A phase card that is not "done" and not a draft: an empty "How to check" (noCheck)
 * or "Files" (noFiles); on a board that asks for checks, also with no check command and no reason (noCheckRun); a review whose "How to check" does not list the phase signs (reviewCrit: n of all are missing): a reference "by each sign" does not count.
 * A card that is not "done": depends on a card that does not exist (dependsGone, dep); a dependency ring (cycle, ring is the numbers around the circle, a walk over the whole board: depends goes between phases).
 * phase is one phase; without it, the phases that are not "done" with no cards or with not done ones. ids are only these cards (the "selected" wave): there are no phase checks.
 * @param {Board} b @param {{ phase?: string, ids?: string[] }} [o]
 * @returns {{ code: string, phase: string, id: string, reason: string, dep?: string, ring?: string[], n?: number, all?: number }[]}
 */
function checkBoard(b, o = {}) {
  /** @type {ReturnType<typeof checkBoard>} */
  const out = [];
  const byId = new Map(b.cards.map((c) => [c.id, c]));
  const empty = (/** @type {string} */ v) => !String(v || '').replace(/[\s—–-]+/g, '');
  const want = o.ids ? new Set(o.ids) : null;
  const phases = b.phases.filter((f) => (o.phase ? f.id === o.phase
    : f.status !== 'готова' && (!f.cards.length || f.cards.some((id) => { const c = byId.get(id); return !c || c.status !== 'готово'; }))));
  /** The cards we check: of the phases in phases, with ids only they. */
  const scope = new Set();
  for (const f of phases) {
    const cards = f.cards.map((id) => byId.get(id)).filter((c) => !!c).map((c) => /** @type {Card} */ (c));
    if (!want) {
      if (!cards.some((c) => c.kind === 'ревью')) out.push({ code: 'noReview', phase: f.id, id: '', reason: `фаза ${f.id}: нет карты-ревью (kind: ревью)` });
      if (!f.criteria.length) out.push({ code: 'noCriteria', phase: f.id, id: '', reason: `фаза ${f.id}: нет признаков готовности` });
    }
    for (const c of cards) {
      if (want && !want.has(c.id)) continue;
      scope.add(c.id);
      if (c.status === 'готово' || c.draft) continue;
      if (empty(c.fields.check)) out.push({ code: 'noCheck', phase: f.id, id: c.id, reason: `${c.id}: нет «Как проверить»` });
      const bare = lacksCheck(b, c);
      if (bare) out.push({ code: 'noCheckRun', phase: f.id, id: c.id, reason: bare });
      if (empty(c.fields.files)) out.push({ code: 'noFiles', phase: f.id, id: c.id, reason: `${c.id}: нет «Файлы»` });
      if (c.kind === 'ревью' && f.criteria.length && !empty(c.fields.check)) {
        const have = words(c.fields.check);
        const miss = f.criteria.filter((k) => {
          const w = words(k.text);
          let n = 0;
          for (const x of w) if (have.has(x)) n++;
          return !w.size || n / w.size < CRIT_HIT;
        });
        if (miss.length) out.push({ code: 'reviewCrit', phase: f.id, id: c.id, n: miss.length, all: f.criteria.length,
          reason: `${c.id} (ревью): в «Как проверить» не выписаны признаки фазы ${f.id} — нет ${miss.length} из ${f.criteria.length}` });
      }
    }
  }
  for (const id of scope) {
    const c = /** @type {Card} */ (byId.get(id));
    if (c.status === 'готово') continue;
    for (const d of c.depends) if (!byId.has(d)) out.push({ code: 'dependsGone', phase: c.phase, id: c.id, dep: d, reason: `${c.id}: depends на ${d}, а карты ${d} нет` });
  }
  // Rings: a depth-first walk over the whole board, a back edge is a ring. One ring is one line, whichever card it was found from.
  /** @type {Map<string, number>} 1 is on the path, 2 is passed */
  const mark = new Map();
  const seen = new Set();
  /** @type {string[]} */
  const path_ = [];
  const walk = (/** @type {string} */ id) => {
    mark.set(id, 1);
    path_.push(id);
    for (const d of (byId.get(id) || { depends: [] }).depends) {
      if (!byId.has(d)) continue;
      if (mark.get(d) === 1) {
        const ring = path_.slice(path_.indexOf(d));
        const key = [...ring].sort().join();
        if (seen.has(key)) continue;
        seen.add(key);
        if (!o.phase && !want ? ring.some((x) => (byId.get(x) || { status: '' }).status !== 'готово') : ring.some((x) => scope.has(x))) {
          const first = /** @type {Card} */ (byId.get(ring[0]));
          out.push({ code: 'cycle', phase: first.phase, id: ring[0], ring, reason: `кольцо зависимостей: ${[...ring, ring[0]].join(' → ')}` });
        }
      } else if (!mark.get(d)) walk(d);
    }
    path_.pop();
    mark.set(id, 2);
  };
  for (const c of b.cards) if (!mark.get(c.id)) walk(c.id);
  return out;
}

/**
 * The remark about a card that says nothing about its check, in the board language, or ''. Only a board whose passport
 * has `checks: yes` asks, so an older board gets none; a draft and a done card are not asked.
 * @param {Board} b @param {Card} c
 */
function lacksCheck(b, c) {
  if (!b.passport || !b.passport.checks || c.draft || c.status === 'готово' || headKeys.saysCheck(c)) return '';
  return warnSay('{id}: нет команды проверки (check_run) и нет причины, почему командой проверить нельзя (check_by)', b.lang, { id: c.id });
}

/** ownRoot without blocking the main process: realpath is asynchronous. @param {string} project @param {string} dir */
async function ownRootAsync(project, dir) {
  const real = await fs.promises.realpath(dir);
  const base = await fs.promises.realpath(path.resolve(project));
  const rel = path.relative(base, real);
  if (up(rel) || path.isAbsolute(rel)) throw new Error(`папка доски ведёт за пределы проекта: ${real}`);
}

/** One card from disk, without reading the whole board (t1638: close is called from a card agent tab on a board of a thousand cards). If there is no file or it has an error, null. @param {string} project @param {string} ref */
function oneCard(project, ref) {
  const { kind, num, file } = locate(project, ref);
  if (kind !== 't' || !fs.existsSync(file)) return null;
  const got = item(kind, num, path.basename(file), readSmall(file), boardLang(project));
  return 'error' in got ? null : got.item;
}

/** A card from the text of its file that is already read; null if it has an error. @param {string} name the file @param {string} text @param {string} lang of the board */
function cardOf(name, text, lang) {
  const m = NAME_RE.exec(name);
  const got = m && m[1] === 't' ? item('t', Number(m[2]), name, text, lang) : null;
  return !got || 'error' in got ? null : got.item;
}

/** How many words in a row to try as one path with spaces in --proof (t1638). */
const PROOF_SPAN = 8;
/** How many --proof words to parse: longer is a retelling, and paths are named at the start. */
const PROOF_WORDS = 4000;
/** How many files to look at in a folder named in --proof: a proof folder is small, and a foreign big one must not delay close. */
const PROOF_DIR_MAX = 2000;

/**
 * Pieces of the --proof text that may be a path (t1638): a whole word, words in a row (a path with spaces), parts of a word up to ";", ",", ":".
 * Quotes, punctuation and the tail ":line" are cut. Site addresses and network paths are not taken: a call to an unreachable server would hang close.
 * @param {string} text @returns {string[]}
 */
function proofCandidates(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).slice(0, PROOF_WORDS);
  /** @type {Set<string>} */
  const out = new Set();
  /** @param {string} raw */
  const add = (raw) => {
    const s = raw.replace(/^[\s([{<«"'`“„‘]+/, '').replace(/[\s)\]}>»"'`”’.,;:!?]+$/, '');
    if (!s || /^[a-z][a-z0-9+.-]+:\/\//i.test(s) || /^[\\/]{2}/.test(s)) return;
    out.add(s);
    const tail = s.replace(/(?::\d+(?:[-–—,]\d+)*)+$/, '');
    if (tail && tail !== s) out.add(tail);
  };
  words.forEach((w, i) => {
    add(w);
    // "file:RESULT…", "a.txt;b.txt", "file=…": a drive colon (D:\) is not a separator.
    const parts = w.replace(/^([a-zA-Z]):(?=[\\/])/, '$1\u0000').split(/[;,=:]/);
    if (parts.length > 1) for (const p of parts) add(p.replace('\u0000', ':'));
    // A path with spaces: the last word of the piece looks like a file or folder, otherwise going through all word pairs gives nothing.
    for (let n = 2; n <= PROOF_SPAN && i + n <= words.length; n++) {
      const last = words[i + n - 1];
      if (/[.\\/]/.test(last)) add(words.slice(i, i + n).join(' '));
    }
  });
  return [...out];
}

/**
 * Folders to search a relative path from: bases themselves and the folders from the card "Files" field (a bare "daemon.js:28" for the file src/daemon/daemon.js).
 * @param {string[]} bases @param {any} card @returns {string[]}
 */
function proofBases(bases, card) {
  /** @type {string[]} */
  const dirs = [];
  const listed = String((card && card.fields && card.fields.files) || '');
  for (const m of listed.matchAll(/`([^`\n]+)`|([^\s,;]+[\\/.][^\s,;]*)/g)) {
    const f = String(m[1] || m[2]).replace(/[\\/]+$/, '');
    if (!path.isAbsolute(f)) for (const b of bases) { dirs.push(path.join(b, f)); dirs.push(path.dirname(path.join(b, f))); }
  }
  return [...new Set([...bases.map((b) => path.resolve(b)), ...dirs])];
}

/** The file is the card list `.kermach/proofs/tN/checklist.md` (t1831), not a file with the same name in another folder. @param {string} f */
function isCardList(f) {
  const parts = path.resolve(f).split(/[\\/]/).map((x) => x.toLowerCase());
  const n = parts.length;
  return n >= 4 && parts[n - 1] === 'checklist.md' && /^[a-z]+\d+$/.test(parts[n - 2]) && parts[n - 3] === 'proofs' && parts[n - 4] === '.kermach';
}

/**
 * Files named in --proof and existing on disk (t1638). A path is absolute or from any of bases, with Cyrillic, spaces, both slashes;
 * "/d/folder" from Git Bash and %VARIABLE% are expanded. A folder with a slash in the name counts: the files directly in it are taken.
 * @param {string} text @param {string[]} bases @param {any} [card] @returns {{ file: string, mtime: number }[]}
 */
function proofFiles(text, bases, card) {
  // The card proof folder is always a base: "only-result.txt" without a path lies there.
  const roots = proofBases(bases, card);
  if (card && card.id) for (const b of bases) roots.push(path.join(b, '.kermach', 'proofs', card.id));
  // The project folder and the disk root are not proof: a "/" in the text or the project path would let a card pass with any file in them.
  const notDirs = new Set(bases.map((b) => path.resolve(b).toLowerCase()));
  /** @type {Map<string, { file: string, mtime: number }>} */
  const found = new Map();
  /** @param {string} f @param {fs.Stats} st */
  // t1802: the agent list file is its words, not proof: it is fresh for any card.
  // t1831: a file with the same name in a probe folder is ordinary proof.
  const keep = (f, st) => { if (!isCardList(f)) found.set(f.toLowerCase(), { file: f, mtime: st.mtimeMs }); };
  /** @param {string} f @param {boolean} dirOk */
  const look = (f, dirOk) => {
    /** @type {fs.Stats} */
    let st;
    try { st = fs.statSync(f); } catch { return; }
    if (st.isFile()) { keep(f, st); return; }
    if (!dirOk || !st.isDirectory()) return;
    const whole = path.resolve(f);
    if (whole === path.parse(whole).root || notDirs.has(whole.toLowerCase())) return;
    /** @type {string[]} */
    let names = [];
    try { names = fs.readdirSync(f).slice(0, PROOF_DIR_MAX); } catch { return; }
    for (const n of names) {
      const sub = path.join(f, n);
      try { const s2 = fs.statSync(sub); if (s2.isFile()) keep(sub, s2); } catch { /* the file vanished: not ours */ }
    }
  };
  const cands = proofCandidates(text);
  for (const raw of cands) {
    let s = raw.replace(/%([^%\s]+)%/g, (all, v) => process.env[v] || all);
    if (process.platform === 'win32') s = s.replace(/^\/([a-zA-Z])(?=\/)/, '$1:');
    // A mask "folder/*.txt" is the folder files: what matched by the mask, close does not parse.
    const star = s.indexOf('*');
    if (star >= 0) s = path.dirname(s.slice(0, star) + 'x');
    const dirOk = star >= 0 || /[\\/]/.test(s);
    if (path.isAbsolute(s)) look(path.normalize(s), dirOk);
    else for (const b of roots) look(path.join(b, s), dirOk);
  }
  // "folder/real.txt; probe-old.txt, only-result.txt": a bare name next to an already named file.
  const near = [...new Set([...found.values()].map((f) => path.dirname(f.file)))];
  for (const s of cands) if (!/[\\/*]/.test(s)) for (const d of near) look(path.join(d, s), false);
  return [...found.values()];
}

/** Session journals and orchestrator records: fresh for any card, they say nothing about a check (t1680). */
const PROOF_JOURNALS = /^(session(-[^\\/]*)?\.md|решения\.md|решено-без-вас\.md|итог-f\d{1,6}\.md)$/i;

/**
 * A file from --proof is not proof for a "do" card (t1680): it lies in the board folder, is a session journal or is named in the "Files" field (edited code).
 * The proof folder and the probe folders from "Files" (`spikes/tNN/`) are not affected: only the named file itself is excluded.
 * @param {string} file @param {string[]} bases @param {any} card
 */
function proofNotEvidence(file, bases, card) {
  const f = path.resolve(file).toLowerCase();
  if (PROOF_JOURNALS.test(path.basename(f))) return true;
  const inside = (/** @type {string} */ d) => { const rel = path.relative(path.resolve(d).toLowerCase(), f); return !!rel && !up(rel) && !path.isAbsolute(rel); };
  for (const b of bases) if (inside(path.join(b, DIR))) return true;
  const listed = String((card && card.fields && card.fields.files) || '');
  for (const m of listed.matchAll(/`([^`\n]+)`|([^\s,;`]+[\\/.][^\s,;`]*)/g)) {
    const name = String(m[1] || m[2]).replace(/(?::\d+(?:[-–—,]\d+)*)+$/, '');
    if (/[\\/]$/.test(name)) continue;
    const cands = path.isAbsolute(name) ? [name] : bases.map((b) => path.join(b, name));
    if (cands.some((c) => path.resolve(c).toLowerCase() === f)) return true;
  }
  return false;
}

/**
 * "How to check" tells to run the gate --only checks (t1638, t1681: a false refusal costs more than a miss).
 * Needed: a run.js command with --only; or a bare --only in a project that has spikes/gate/run.js.
 * Does not count: --only under a negation ("without --only", "no --only needed", without, ohne) and --only of a foreign command (npm, pnpm, yarn, pip…).
 * @param {any} card @param {string[]} [bases] project folders: a bare --only only if one of them has the gate
 */
function proofNeedsOnly(card, bases = []) {
  const text = String((card && card.fields && card.fields.check) || '');
  const word = /(^|[\s`"'«(])--only(?=[\s=`"'»).,;:]|$)/g;
  const gate = (bases || []).some((b) => { try { return fs.existsSync(path.join(b, 'spikes', 'gate', 'run.js')); } catch { return false; } });
  for (let m; (m = word.exec(text));) {
    const at = m.index + m[1].length;
    // A command in which the word stands: from the line start or a separator (`, ;, quotes, an arrow) to the word.
    const head = text.slice(0, at).split(/[\n`;«»→]|&&|\|\|/).pop() || '';
    const before = text.slice(Math.max(0, at - 24), at).toLowerCase();
    if (/(^|[^\p{L}])(без|не|нет|ні|без|without|no|not|ohne|kein|keine)[\s«"'`]*(нужен|нужно|надо|требуется|потрібен|треба|needed|required|nötig|флага|ключа|слова|flag|option)?[\s«"'`]*$/u.test(before)) continue;
    if (/run\.js\b/.test(head)) return true;
    if (/(^|[\s/\\])(npm|npx|pnpm|yarn|pip3?|bun|cargo|apt(-get)?|brew|composer|dotnet)(\.cmd|\.exe)?\s/i.test(head)) continue;
    if (gate) return true;
  }
  return false;
}

/** The time of a created:/closed: line of a card: local, to the minute; none or unparsable means 0. @param {unknown} s */
function stampMs(s) {
  const t = Date.parse(String(s || '').trim().replace(' ', 'T'));
  return Number.isFinite(t) ? t : 0;
}

/**
 * The start of card work for close (t1638): the latest of created:, the launch start and, when the card was returned from "done", the previous closed:
 * and the last checker review: so in a second round an old file does not pass. If the card is still "done" (the close text is being edited), the round is the same.
 * @param {any} card @param {number} started the launch start from the launch record, 0 means no record @param {number} graded the time of the last review file, 0 means none
 * @returns {{ at: number, from: string }}
 */
function proofStart(card, started, graded) {
  const list = [{ at: stampMs(card.created), from: 'создание карты' }, { at: Number(started) || 0, from: 'последний запуск карты' }];
  if (card.status !== 'готово') list.push({ at: stampMs(card.closed), from: 'прошлое закрытие карты' }, { at: Number(graded) || 0, from: 'разбор проверяющего: начало следующего круга' });
  return list.reduce((a, b) => (b.at > a.at ? b : a));
}

/**
 * The file time for freshness (t1669, d688): start.stale(file) means the file does not prove freshness (in a project copy under git and not changed
 * since the copy was made: git set its time): 0.
 * @param {{ file: string, mtime: number }} f @param {{ stale?: (file: string) => boolean }} start
 */
function evidenceTime(f, start) {
  return start && typeof start.stale === 'function' && start.stale(f.file) ? 0 : f.mtime;
}

/**
 * The close decision by --proof (t1638). A dry run calls the same with fresh: false: only "is there a file".
 * Review and recon: the file must exist, freshness is not needed: their proof is a foreign file and a line. only-result.txt by the word --only: only for a card with a run.
 * @param {any} card @param {string} proof @param {string[]} bases @param {{ at: number, from?: string, stale?: (file: string) => boolean }} start
 * @param {{ fresh?: boolean, say?: (t: string, v?: Record<string, string | number>) => string }} [o] say is the translation of the red check text (t1831)
 * @returns {{ ok: boolean, code: string, why: string, found: { file: string, mtime: number }[] }}
 */
function proofCheck(card, proof, bases, start, o = {}) {
  const say = o.say || sayRu;
  const dir = `.kermach/proofs/${card.id}/`;
  const found = proofFiles(proof, bases, card);
  const when = (/** @type {number} */ ms) => { const d = new Date(ms), p = (/** @type {number} */ n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const said = String(proof).replace(/\s+/g, ' ').trim();
  if (!found.length) return { ok: false, code: 'нет файла', found, why: `в --proof нет файла, который есть на диске. В --proof написано: «${said.length > 120 ? `${said.slice(0, 120)}…` : said}». Искал от папок: ${bases.join(', ')}. Что сделать: сохраните вывод проверки или снимок файлом в ${dir} и назовите его путь в --proof` };
  if (['ревью', 'разведка'].includes(card.kind)) return { ok: true, code: '', why: '', found };
  // t1680: a board file, a journal and an edited file from "Files" prove nothing: they are fresh for any card.
  const real = found.filter((f) => !proofNotEvidence(f.file, bases, card));
  if (!real.length) return { ok: false, code: 'не доказательство', found, why: `в --proof только файлы, которые ничего не доказывают: ${found.slice(0, 5).map((f) => f.file).join('; ')}. Файлы доски, журналы сессии и правленые файлы из поля «Файлы» не доказательство. Что сделать: сохраните вывод проверки или снимок файлом в ${dir} и назовите его путь в --proof` };
  const needOnly = proofNeedsOnly(card, bases);
  const fresh = o.fresh === false ? real : real.filter((f) => evidenceTime(f, start) >= start.at);
  const list = (/** @type {{ file: string, mtime: number }[]} */ a) => a.slice(0, 5).map((f) => `${f.file} — ${start && typeof start.stale === 'function' && start.stale(f.file) ? say(CLOSE_SAY['close.copyStale']) : when(f.mtime)}`).join('; ');
  const since = `начало работы карты ${when(start.at)} (${start.from || ''})`;
  if (!fresh.length) return { ok: false, code: 'старый файл', found, why: `все файлы из --proof старше, чем ${since}: ${list(found)}. Что сделать: прогоните проверку заново, сохраните её вывод свежим файлом в ${dir} и назовите его в --proof` };
  // Besides only-result.txt: repeats only-result-2.txt and only-credits.txt, the gate own result result-partial-*.txt (a dry run: otherwise false refusals t1558, t1581, t1592).
  const isOnly = (/** @type {{ file: string }} */ f) => /^(only[-_.]|result-partial).*\.txt$/i.test(path.basename(f.file));
  // t1681: an empty result is not a result, otherwise a false refusal teaches to create an empty file.
  const filled = (/** @type {{ file: string }} */ f) => { try { return fs.readFileSync(f.file, 'utf8').trim().length > 0; } catch { return false; } };
  if (needOnly && !fresh.some((f) => isOnly(f) && filled(f))) {
    const old = found.filter(isOnly);
    const empty = fresh.filter(isOnly);
    return { ok: false, code: 'нет only-result', found, why: empty.length
      ? `«Как проверить» велит прогнать --only, а only-result.txt пустой: ${list(empty)}. Что сделать: прогоните --only, скопируйте его итог в only-result.txt и назовите его в --proof`
      : old.length
      ? `«Как проверить» велит прогнать --only, а only-result.txt старше, чем ${since}: ${list(old)}. Что сделать: прогоните --only заново, скопируйте итог в only-result.txt и назовите его в --proof`
      : `«Как проверить» велит прогнать --only, а в --proof нет файла only-result.txt. Что сделать: прогоните --only, скопируйте итог в ${dir}only-result.txt и назовите этот путь в --proof` };
  }
  // t1803: a fresh --only result with a failed check is a refusal. A dry run (fresh: false) does not take the rule: it has old cards.
  if (needOnly && o.fresh !== false) {
    const red = proofRed(fresh.filter((f) => isOnly(f) && filled(f)));
    if (red) return { ok: false, code: 'красная проверка', found, why: red.names.length ? say(CLOSE_SAY['close.redNames'], { names: red.names.join(', '), files: red.files.join('; ') }) : say(CLOSE_SAY['close.redVerdict'], { verdict: red.verdict, files: red.files.join('; ') }) };
  }
  return { ok: true, code: '', why: '', found };
}

/**
 * Failed checks in --only results (t1803). The format is spikes/gate/run.js: a line starting with the Russian "no" marker and a name is a failed check
 * (indented lines are details inside a check, not names), the line starting with the Russian "total" marker is the verdict. For each name the newest file decides: red in an old
 * only-result.txt and green in a new only-result-2.txt means fixed. A total "no" without names (the gate broke off) is red if it is the newest result.
 * A file without a "total" line is not a gate result, the rule does not touch it. A file over 1 MB is not read.
 * @param {{ file: string, mtime: number }[]} files @returns {{ names: string[], verdict: string, files: string[] } | null}
 */
function proofRed(files) {
  /** @type {Map<string, { ok: boolean, file: string }>} */
  const state = new Map();
  /** @type {{ verdict: string, file: string } | null} */
  let lastVerdict = null;
  for (const f of [...files].sort((a, b) => a.mtime - b.mtime)) {
    let text = '';
    try { if (fs.statSync(f.file).size > MAX_SIZE_PROOF) continue; text = fs.readFileSync(f.file, 'utf8'); } catch { continue; }
    const verdict = (/^ИТОГ:.*$/m.exec(text) || [''])[0].trim();
    if (!verdict) continue;
    for (const m of text.matchAll(/^(да|НЕТ) {2,}(\S+)/gm)) state.set(m[2], { ok: m[1] === 'да', file: f.file });
    lastVerdict = { verdict, file: f.file };
  }
  const bad = [...state].filter(([, s]) => !s.ok);
  if (bad.length) return { names: bad.map(([n]) => n), verdict: '', files: [...new Set(bad.map(([, s]) => s.file))] };
  // t1831: the gate broke off after a green one: there are "yes" lines but the result is "no": red.
  if (lastVerdict && /^ИТОГ: НЕТ/.test(lastVerdict.verdict)) return { names: [], verdict: lastVerdict.verdict, files: [lastVerdict.file] };
  return null;
}

/** A proof file larger than this is not read whole into memory (t1803, t1804). */
const MAX_SIZE_PROOF = 1024 * 1024;

/** Domain "extensions": "example.com:8080" is an address, not a file (t1804). */
const LINK_DOMAINS = /^(com|org|net|io|ru|ua|de|dev|app|local|localhost)$/i;

/**
 * "file:line" references in text (t1804): "a.js:12", "src/a.js:10-20", "a.js:12,40-50", "D:\x\y.js:5"; a path with spaces is in `…`, quotes or "…"
 * ("`folder with space/file.md`:12" and "`folder with space/file.md:12`"). The file must have an extension with a letter: "12:30", "node:fs", "d12:" are not references.
 * Addresses "http://host:3000", "example.com:8080", "user@host.com:22" are not references.
 * @param {string} text @returns {{ ref: string, file: string, line: number, at: number }[]}
 */
function linkRefs(text) {
  const s = String(text || '');
  const LINES = String.raw`(\d+(?:[-–—]\d+)?(?:,\s?\d+(?:[-–—]\d+)?)*)`;
  const EXT = String.raw`\.[A-Za-z\p{L}][\p{L}\w]{0,7}`;
  /** @type {{ ref: string, file: string, line: number, at: number }[]} */
  const out = [];
  /** @type {[number, number][]} */
  const taken = [];
  const add = (/** @type {string} */ ref, /** @type {string} */ file, /** @type {string} */ lines, /** @type {number} */ at) => {
    if (taken.some(([a, b]) => at >= a && at < b)) return;
    taken.push([at, at + ref.length]);
    const f = file.trim();
    if (/:\/\//.test(f) || /^[\w.-]*@/.test(f)) return;
    const ext = (/\.([^.\\/]+)$/.exec(f) || ['', ''])[1];
    if (!/[\\/]/.test(f) && LINK_DOMAINS.test(ext)) return;
    const line = Math.max(...lines.split(/[-–—,\s]+/).filter(Boolean).map(Number));
    out.push({ ref, file: f, line, at });
  };
  const quoted = [
    new RegExp(String.raw`[\x60«"]([^\x60«»"\n]+?${EXT}):${LINES}[\x60»"]`, 'gu'),
    new RegExp(String.raw`[\x60«"]([^\x60«»"\n]+?${EXT})[\x60»"]:${LINES}`, 'gu'),
  ];
  for (const re of quoted) for (const m of s.matchAll(re)) add(m[0], m[1], m[2], m.index || 0);
  const bare = new RegExp(String.raw`(?<![\p{L}\w./\\:@-])((?:[A-Za-z]:[\\/])?[\p{L}\w.\\/-]*${EXT}):${LINES}(?![\p{L}\w:/\\])`, 'gu');
  for (const m of s.matchAll(bare)) {
    if (/:\/\/\S*$/.test(s.slice(Math.max(0, (m.index || 0) - 200), m.index))) continue;
    add(m[0], m[1], m[2], m.index || 0);
  }
  return out;
}

/** Lines in a file: reading in pieces, without the file in memory; it does not read past the needed line. @param {string} file @param {number} need */
function linesAtLeast(file, need) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return false; }
  try {
    const buf = Buffer.alloc(64 * 1024);
    let lines = 0, last = 10, n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      for (let i = 0; i < n; i++) if (buf[i] === 10) lines++;
      last = buf[n - 1];
      if (lines >= need) return true;
    }
    if (last !== 10) lines++;
    return lines >= need;
  } finally { fs.closeSync(fd); }
}

/**
 * Wrong "file:line" references (t1804): there is no file or it has fewer lines than named. The path is absolute, from project folders,
 * from the folders of the card "Files" field and from the proof folder; "/d/folder" from Git Bash is expanded. A bare name and a path whose start is in none
 * of these folders are not found: skipped: where the file is cannot be told. Digits are not checked by code.
 * @param {string} text @param {string[]} bases @param {any} [card] @returns {{ ref: string, why: 'нет файла' | 'нет строки' }[]}
 */
/** Words before a reference: further on are foreign words or a file that is gone (t1830). Up to the end of the phrase, in all board languages.
 * The end of a phrase (t1837) is ";" or ".", "!", "?" with a space and a capital letter: a dot in a path, a function name or an abbreviation does not end a phrase. */
const LINK_CITE = /(?<![\p{L}])(текст ошибки|ошибка|проверяющ\p{L}*|замечани\p{L}*|пишет|написал\p{L}*|написано|указал\p{L}*|ссылается|было|удал\p{L}*|убра\p{L}*|помилк\p{L}*|перевіряюч\p{L}*|пише|написав|було|видал\p{L}*|прибра\p{L}*|error|reviewer|grader|wrote|says|was|deleted|removed|fehler|prüfer|schreibt|schrieb|war|gelöscht|entfernt)(?![\p{L}])[^;\n]*$/iu;
/** The end of a phrase for LINK_CITE without the i flag: with i, \p{Lu} also catches lower-case letters (t1837). */
const PHRASE_END = /[.!?]\s+(?=\p{Lu})/gu;
/** A mark in the last phrase before a reference. @param {string} before */
function citeBefore(before) {
  let cut = 0;
  for (const m of before.matchAll(PHRASE_END)) cut = m.index + m[0].length;
  return LINK_CITE.test(before.slice(cut));
}

/**
 * A reference inside a quote or next to words like "deleted", "was" (t1830): there is nothing to check: it is foreign text or a file that is gone.
 * A quote is "…" or "…" with other words besides the reference; quotes only around the reference are a path with a space, and we check it.
 * Mark words are LINK_CITE in the same phrase before the reference (up to ";", up to a dot with a space and a capital, or up to the line end).
 * @param {string} text @param {number} at @param {string} ref
 */
function linkCited(text, at, ref) {
  const line0 = text.lastIndexOf('\n', at - 1) + 1;
  const end0 = text.indexOf('\n', at);
  const line = text.slice(line0, end0 < 0 ? text.length : end0);
  const pos = at - line0;
  const bare = ref.replace(/^[«"`]|[»"`]$/g, '');
  const inside = (/** @type {string} */ open, /** @type {string} */ close) => {
    let o = -1;
    if (open === close) { if (line.slice(0, pos).split(open).length % 2 === 0) o = line.lastIndexOf(open, pos - 1); }
    else { o = line.lastIndexOf(open, pos - 1); if (line.lastIndexOf(close, pos - 1) > o) o = -1; }
    if (o < 0) return false;
    const c = line.indexOf(close, pos + 1);
    if (c < 0) return false;
    return line.slice(o + 1, c).replace(bare, '').replace(/[`«»"\s]/g, '').length > 0;
  };
  // A reference itself in quotes ("path with space:4") is a path, not a quote.
  if (/^[«"]/.test(ref)) return citeBefore(line.slice(0, pos));
  // „…" and „…“ are German quotes: the task on a German board tells to take a quote in them (t1831).
  if (inside('«', '»') || inside('"', '"') || inside('„', '"') || inside('„', '“')) return true;
  return citeBefore(line.slice(0, pos));
}

function proofLinks(text, bases, card) {
  const roots = proofBases(bases, card);
  if (card && card.id) for (const b of bases) roots.push(path.join(b, '.kermach', 'proofs', card.id));
  /** @type {{ ref: string, why: 'нет файла' | 'нет строки' }[]} */
  const bad = [];
  for (const r of linkRefs(text)) {
    let f = r.file;
    if (process.platform === 'win32') f = f.replace(/^\/([a-zA-Z])(?=\/)/, '$1:');
    const cands = path.isAbsolute(f) ? [path.normalize(f)] : roots.map((b) => path.join(b, f));
    const hit = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } });
    // A bare "board.js:12" and an incomplete "roadmap/main.js:5": where the file is cannot be told from the text: a false refusal costs more than a miss (t1681).
    // A refusal only when the path start exists: "src/none.js" with a folder src, an absolute path.
    const head = f.split(/[\\/]/)[0];
    const anchored = path.isAbsolute(f) || (f.split(/[\\/]/).length > 1 && roots.some((b) => fs.existsSync(path.join(b, head))));
    if (!hit && !anchored) continue;
    // t1830: an error quote, the checker words, a deleted file: there is nothing to check.
    if (linkCited(String(text || ''), r.at, r.ref)) continue;
    // t1830: an absolute path outside project folders that is not on disk is a foreign machine (a CI error stack): where the file is cannot be told.
    if (!hit && path.isAbsolute(f) && !bases.some((b) => { const rel = path.relative(path.resolve(b), path.resolve(f)); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); })) continue;
    if (!hit) bad.push({ ref: r.ref, why: 'нет файла' });
    else if (!linesAtLeast(hit, r.line)) bad.push({ ref: r.ref, why: 'нет строки' });
  }
  return bad;
}

/** The list file "item — proof file" in the card proof folder (t1802). One name for all board languages. */
const CHECKLIST = 'checklist.md';

/**
 * Russian templates of new close refusals (t1831): kermach.js takes them as keys of the translate/LL.json dictionary and translates to the board language.
 * {variables} are substituted by say. The key is the name in the dictionary.
 */
const CLOSE_SAY = /** @type {Record<string, string>} */ ({
  'close.listHowNew': 'Что сделать: положите файл {rel} — по строке на каждый пункт полей «Что сделать» и «Как проверить»: «- пункт — файл доказательства[:строка]», несколько файлов — через «;», например «- отказ без файла — {example}». Файл — вывод проверки, снимок или место в правленом коде; слова без файла не доказательство',
  'close.listHowFix': 'Что сделать: поправьте {rel}: по строке на каждый пункт полей «Что сделать» и «Как проверить»: «- пункт — файл доказательства[:строка]», несколько файлов — через «;», например «- отказ без файла — {example}». Файл — вывод проверки, снимок или место в правленом коде; слова без файла не доказательство',
  'close.listNone': 'нет файла-списка {rel}. {how}',
  'close.listEmpty': 'в {rel} нет ни одного пункта. {how}',
  'close.listBad': 'в {rel}: {bad}. {how}',
  'close.listMore': ' и ещё {n}',
  'close.listNoName': '«{item}» — не назван файл',
  'close.listNoFile': '«{item}» — нет файла {file}',
  'close.listOld': 'в {rel} все файлы старше начала работы карты {since}: самый новый — {newest}. Что сделать: перегоните проверку, сохраните её вывод заново файлом в {dir} и назовите его в списке у пункта, который он доказывает. Остальные пункты могут ссылаться на старые файлы',
  'close.redNames': 'в итоге --only не прошли проверки: {names} ({files}). Красную проверку не закрывают: почините и прогоните --only заново. Провал не из-за вашей работы — карту не закрывайте, поставьте status: ждёт ответа и спросите человека',
  'close.copyStale': 'не менялся с создания копии',
  'close.copyAway': 'в проекте {at} — ссылка или место вне папки проекта, туда доказательства не записываются',
  'close.redVerdict': 'в итоге --only гейт не дал итога: «{verdict}» ({files}). Красную проверку не закрывают: почините и прогоните --only заново. Провал не из-за вашей работы — карту не закрывайте, поставьте status: ждёт ответа и спросите человека',
  'close.redMain': '. Человек велел закрыть, хотя проверка красная, — сперва kermach roadmap answer {ref} "слова человека", потом закройте с --no-file "причина" вместо --proof; --no-file доступен только главной сессии',
  'close.links': 'неверные ссылки файл:строка {where}. Что сделать: откройте каждую ссылку, поправьте путь (от папки проекта; путь с пробелом — в обратных кавычках) или номер строки и закройте снова. Ссылка из цитаты (текст чужой ошибки, слова проверяющего) или на удалённый файл — возьмите цитату в «…» вместе со словами вокруг или напишите перед ссылкой «удалил», «было», «Текст ошибки:» — такие ссылки не сверяются',
  'close.linksDone': 'в --done — {list}',
  'close.linksList': 'в {rel} — {list}',
  'close.linkNoFile': 'такого файла нет',
  'close.linkNoLine': 'в файле меньше строк',
});

/** A template with {variables} without a translation: the default Russian text. @param {string} t @param {Record<string, string | number>} [v] */
function sayRu(t, v = {}) { return t.replace(/\{(\w+)\}/g, (m, n) => (n in v ? String(v[n]) : m)); }

/**
 * The files of one part of a list line, if all are on disk; otherwise null (t1831: "item — file:line — what is visible").
 * @param {string} part @param {string[]} bases @param {any} card
 */
function listPart(part, bases, card) {
  const pieces = part.split(/\s*;\s*/).filter(Boolean);
  if (!pieces.length) return null;
  const all = pieces.map((one) => ({ one, found: proofFiles(one, bases, card) }));
  return all.every((x) => x.found.length) ? all : null;
}

/**
 * The card list file (t1802): `.kermach/proofs/tN/checklist.md`, lines "- item — file[:line]", several files separated by ";".
 * The item is the text up to " — ", the files are the part after it in which all named files exist (t1831: the tail " — what is visible" is an explanation);
 * if there is no such part, the last one counts as files. An item line with an indent under another item is a note to it, not an item (t1831).
 * Every named file exists; except for review and recon, at least one file of the list
 * is not older than the card work start (t1828): the others are old item files that were not reworked in this round.
 * Review and recon without a list are closed as before; if there is a list, the files from it must exist.
 * say is the translation of the CLOSE_SAY template into the board language (t1831); Russian by default.
 * @param {any} card @param {string[]} bases @param {{ at: number, from?: string }} start @param {(t: string, v?: Record<string, string | number>) => string} [say]
 * @returns {{ ok: boolean, why: string, text: string }}
 */
function proofChecklist(card, bases, start, say = sayRu) {
  const S = (/** @type {string} */ k, /** @type {Record<string, string | number>} */ v = {}) => say(CLOSE_SAY[k], v);
  const free = ['ревью', 'разведка'].includes(card.kind);
  const rel = `.kermach/proofs/${card.id}/${CHECKLIST}`;
  const example = `.kermach/proofs/${card.id}/probe-result.txt:12`;
  let text = null;
  for (const b of bases) { try { text = fs.readFileSync(path.join(b, rel), 'utf8'); break; } catch { /* not in this folder */ } }
  if (text === null) return free ? { ok: true, why: '', text: '' } : { ok: false, why: S('close.listNone', { rel, how: S('close.listHowNew', { rel, example }) }), text: '' };
  // t1828: the list is already there: the advice "put a file" confuses; the line format is the same.
  const how = S('close.listHowFix', { rel, example });
  /** @type {string[]} */
  const items = [];
  let top = false;
  for (const l of text.split(/\r?\n/)) {
    const m = /^(\s*)(?:[-*]|\d+[.)])\s+(.+)$/.exec(l);
    if (!m) continue;
    // t1831: an indented "  - note" under an item is an explanation to it, not a new item.
    if (m[1].replace(/\t/g, '  ').length >= 2 && top) continue;
    top = true;
    items.push(m[2]);
  }
  if (!items.length) return { ok: false, why: S('close.listEmpty', { rel, how }), text };
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const when = (/** @type {number} */ ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  /** @type {string[]} */
  const bad = [];
  // t1828: freshness is for the whole list, as in --proof: one file newer than the work start is enough. The other files only need to exist:
  // in the second round the items that were not reworked, and in the first the place in code the card did not change, refer to old files.
  let newest = 0;
  for (const s0 of items) {
    const parts = s0.split(' — ');
    let item = s0, files = '', hit = null;
    for (let i = 1; i < parts.length && !hit; i++) {
      hit = listPart(parts[i], bases, card);
      if (hit) { item = parts.slice(0, i).join(' — ').trim(); files = parts[i].trim(); }
    }
    if (!hit && parts.length > 1) { item = parts.slice(0, -1).join(' — ').trim(); files = parts[parts.length - 1].trim(); }
    const short = item.length > 80 ? `${item.slice(0, 80)}…` : item;
    if (!files) { bad.push(S('close.listNoName', { item: short })); continue; }
    if (hit) { for (const x of hit) for (const f of x.found) newest = Math.max(newest, evidenceTime(f, start)); continue; }
    for (const one of files.split(/\s*;\s*/).filter(Boolean)) {
      const found = proofFiles(one, bases, card);
      if (!found.length) bad.push(S('close.listNoFile', { item: short, file: one }));
      for (const f of found) newest = Math.max(newest, evidenceTime(f, start));
    }
  }
  if (bad.length) return { ok: false, why: S('close.listBad', { rel, bad: `${bad.slice(0, 6).join('; ')}${bad.length > 6 ? S('close.listMore', { n: bad.length - 6 }) : ''}`, how }), text };
  if (!free && newest < start.at) return { ok: false, why: S('close.listOld', { rel, since: say === sayRu ? `${when(start.at)} (${start.from || ''})` : when(start.at), newest: when(newest), dir: `.kermach/proofs/${card.id}/` }), text };
  return { ok: true, why: '', text };
}

module.exports = { DIR, MAX_SIZE, mtimeOf, setLog, ERROR_LINE, LANGS, WORDS, stamp, humanMark, noteState, noteCard, noteCardAsync, noteDrop, noteDropAsync, noteRestore, withNoteLock, withNoteLockAsync, CARD_STATUS, PHASE_STATUS, HEALTH, HUMAN, BUG_BY, bugByWord, badHeadKey, noHeadReason, headList, yesNo, isYes, TESTED, testedWords, KINDS, DTYPES, HOW, CARD_FIELDS, PHASE_FIELDS, PASSPORT, root, ownRoot, read, oneCard, cardOf, boardLang, checkAll, modes, modeByName, modeDefault, projectMode, phaseMode, noTabWorker, modeSince, phaseSolo, phaseSoloMode, modeSay, setLang, say, cardStart, passportEmpty, prime, update, addServed, merge, reviewed, differ, section, nextId, create, watch, codeMask, edges, sameField, alike, ALIKE, titleOf, usedWarn, checkBoard, lacksCheck, proofCandidates, proofFiles, proofNeedsOnly, proofStart, proofCheck, proofNotEvidence, proofRed, linkRefs, linkCited, proofLinks, CHECKLIST, CLOSE_SAY, sayRu, proofChecklist,
  // What goal.js builds the file of a goal with: the same parsing, words and write as the files of the board.
  alive, ensureRoot, readSmall, parse, put, joined, replace, withLock, secText, titleLine, warnSay, isDay, blank, word: HEAD_WORDS.canon };
