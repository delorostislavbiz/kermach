// @ts-check
// Roadmap: the list of documents of a project, <project>\.kermach\documents.jsonl, and `kermach docs add|list|find|old`; without
// Electron, like board.js. The format is in FORMAT.md.
//   Only the list is kept: a document itself is never written, moved or deleted.
//   One record is one JSON line. The list is only appended to, and the last record about a file counts, so a line that is not
//   read and a key of a person stay. A change takes the record as it is and writes the whole of it: processes of the program
//   do that one after another, under a lock.
//   A document lies inside the project. A path that leads out, by itself or through a link, is not taken, and a line of the
//   list with such a path is not read: the list may come from another person.
//   A record of a file that is gone stays, with a mark. The list itself is not a document of it.
const fs = require('fs');
const path = require('path');
const board = require('./board.js');
const own = require('./own-files.js');
const search = require('./find.js');
const goal = require('./goal.js');

const NAME = 'documents.jsonl';
const LOCK = '.documents.lock';
/** A larger list is not read and not written. */
const MAX_LIST = 1024 * 1024;
/** A larger document is looked for by its name only. */
const MAX_TEXT = 1024 * 1024;
/** No more documents than this in the answer of find. */
const FIND_LIMIT = 10;
/** A number of a card, of a phase or of a condition of the goal. */
const LINK_RE = /^[tfc]\d{1,6}$/;
/** Control characters and the ones that turn the direction of a text: a list of another person must not drive the terminal. */
const CONTROL = /[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const HELP = `kermach docs — список документов проекта: отчёты, разборы и другие файлы, которые надо находить без памяти о том, где они лежат.
Программа ведёт только список .kermach\\documents.jsonl; сами документы она не меняет и не удаляет. Окно Kermach не нужно.
Папка проекта — первая от текущей папки вверх, где есть .kermach. Документ — файл внутри неё; путь — от текущей папки, от
папки проекта или абсолютный. Путь за пределы проекта не принимается.

  kermach docs add путь [--kind вид] [--link t12,f3,c1] [--date ГГГГ-ММ-ДД]
                                       добавить документ в список или поправить запись: меняется только названное, пустой
                                       --kind или --link ("") очищает поле. --link — карты, фазы и условия цели, с которыми
                                       он связан; без --date — день последнего изменения файла
  kermach docs list                    все документы: дата, путь, вид, связь; устаревшие в конце. Файла нет — пометка
  kermach docs find "слова"            найти по словам в названии файла и в тексте, до 10
  kermach docs old путь [--off]        пометить «устарел»; --off — снять пометку
  kermach docs --help                  эта справка`;

/** What the command says: ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  noProject: [
    'нет папки .kermach ни в {v}, ни выше — список документов ведётся в проекте',
    'немає папки .kermach ні в {v}, ні вище — список документів ведеться в проєкті',
    'there is no .kermach folder in {v} or above it — the list of documents belongs to a project',
    'weder in {v} noch darüber gibt es einen Ordner .kermach — die Dokumentenliste gehört zu einem Projekt'],
  noCommand: [
    'docs: нет такой команды: {v}. Есть add, list, find и old, справка — kermach docs --help',
    'docs: немає такої команди: {v}. Є add, list, find і old, довідка — kermach docs --help',
    'docs: there is no command {v}. There are add, list, find and old, help — kermach docs --help',
    'docs: den Befehl {v} gibt es nicht. Es gibt add, list, find und old, Hilfe — kermach docs --help'],
  badArg: ['не понял аргумент {v}. Справка — kermach docs --help', 'не зрозумів аргумент {v}. Довідка — kermach docs --help', 'unknown argument {v}. Help — kermach docs --help', 'unbekanntes Argument {v}. Hilfe — kermach docs --help'],
  noValue: ['{v}: нужно значение', '{v}: потрібне значення', '{v}: a value is needed', '{v}: ein Wert ist nötig'],
  needFile: [
    'нужен один путь к файлу, например kermach docs {v} reports/itog.md',
    'потрібен один шлях до файлу, наприклад kermach docs {v} reports/itog.md',
    'one path to a file is needed, for example kermach docs {v} reports/summary.md',
    'ein Pfad zu einer Datei ist nötig, zum Beispiel kermach docs {v} reports/summary.md'],
  noWords: [
    'docs find: нужны слова в кавычках, например kermach docs find "доставка отчёт"',
    'docs find: потрібні слова в лапках, наприклад kermach docs find "доставка звіт"',
    'docs find: words in quotes are needed, for example kermach docs find "delivery report"',
    'docs find: Wörter in Anführungszeichen sind nötig, zum Beispiel kermach docs find "Lieferung Bericht"'],
  outside: ['путь ведёт за пределы проекта: {v}', 'шлях веде за межі проєкту: {v}', 'the path leads out of the project: {v}', 'der Pfad führt aus dem Projekt hinaus: {v}'],
  noFile: ['нет такого файла: {v}', 'немає такого файлу: {v}', 'there is no such file: {v}', 'diese Datei gibt es nicht: {v}'],
  notFile: ['это не файл: {v}', 'це не файл: {v}', 'it is not a file: {v}', 'das ist keine Datei: {v}'],
  listItself: [
    'это сам список документов, в него его не добавляют: {v}',
    'це сам список документів, до нього його не додають: {v}',
    'this is the list of documents itself, it is not added to it: {v}',
    'das ist die Dokumentenliste selbst, sie wird nicht in sich aufgenommen: {v}'],
  badName: ['в пути есть управляющие знаки: {v}', 'у шляху є керувальні символи: {v}', 'the path has control characters: {v}', 'der Pfad enthält Steuerzeichen: {v}'],
  badKind: ['--kind — одна строка', '--kind — один рядок', '--kind is one line', '--kind ist eine Zeile'],
  badDate: ['--date: «{v}» — нужна дата ГГГГ-ММ-ДД', '--date: «{v}» — потрібна дата РРРР-ММ-ДД', '--date: "{v}" — needs a date YYYY-MM-DD', '--date: „{v}“ — nötig ist ein Datum JJJJ-MM-TT'],
  badLink: [
    '--link: «{v}» — нужны номера карт, фаз или условий через запятую: t12, f3, c1',
    '--link: «{v}» — потрібні номери карток, фаз або умов через кому: t12, f3, c1',
    '--link: "{v}" — numbers of cards, phases or conditions separated by commas are needed: t12, f3, c1',
    '--link: „{v}“ — nötig sind Nummern von Karten, Phasen oder Bedingungen, durch Kommas getrennt: t12, f3, c1'],
  noCard: ['--link: на доске нет {v}', '--link: на дошці немає {v}', '--link: the board has no {v}', '--link: auf dem Board gibt es {v} nicht'],
  notListed: ['в списке документов нет {v}', 'у списку документів немає {v}', 'the list of documents has no {v}', 'in der Dokumentenliste gibt es {v} nicht'],
  added: ['добавлен', 'додано', 'added', 'hinzugefügt'],
  updated: ['запись изменена', 'запис змінено', 'the record is changed', 'der Eintrag wurde geändert'],
  same: ['без изменений', 'без змін', 'nothing to change', 'nichts zu ändern'],
  empty: [
    'Список документов пуст. Добавить: kermach docs add путь',
    'Список документів порожній. Додати: kermach docs add шлях',
    'The list of documents is empty. To add one: kermach docs add path',
    'Die Dokumentenliste ist leer. Hinzufügen: kermach docs add Pfad'],
  none: [
    'по этим словам документов не нашлось (в списке {n})',
    'за цими словами документів не знайдено (у списку {n})',
    'no documents for these words (in the list: {n})',
    'keine Dokumente zu diesen Wörtern (in der Liste: {n})'],
  partial: [
    'всех слов вместе нет ни в одном документе; показаны те, где их {k} из {n}',
    'усіх слів разом немає в жодному документі; показано ті, де їх {k} з {n}',
    'no document has all the words; shown are the ones with {k} of {n}',
    'kein Dokument enthält alle Wörter; gezeigt werden die mit {k} von {n}'],
  byName: [
    'только по названию искали у {n}: файл не текстовый, слишком большой или не читается',
    'лише за назвою шукали в {n}: файл не текстовий, завеликий або не читається',
    'searched by name only in {n}: the file is not text, too large or not readable',
    'nur nach dem Namen gesucht bei {n}: keine Textdatei, zu groß oder nicht lesbar'],
  otherCode: [
    'не в UTF-8: {n} — слова, где есть не только простые латинские буквы (a–z) и цифры, в их тексте могут не находиться',
    'не в UTF-8: {n} — слова, де є не лише прості латинські літери (a–z) і цифри, у їхньому тексті можуть не знаходитися',
    'not in UTF-8: {n} — words that are not in plain Latin letters and digits may not be found in their text',
    'nicht in UTF-8: {n} — Wörter, die nicht nur aus einfachen lateinischen Buchstaben und Ziffern bestehen, werden in ihrem Text womöglich nicht gefunden'],
  shown: ['показано {n} из {m}', 'показано {n} з {m}', 'shown {n} of {m}', 'angezeigt {n} von {m}'],
  old: ['устарел', 'застарів', 'outdated', 'veraltet'],
  gone: ['файла нет', 'файлу немає', 'no file', 'Datei fehlt'],
  away: ['ведёт за пределы проекта', 'веде за межі проєкту', 'leads out of the project', 'führt aus dem Projekt hinaus'],
  remarks: ['Замечания:', 'Зауваження:', 'Remarks:', 'Hinweise:'],
  badLine: ['{f}: строка {n} списка не прочитана', '{f}: рядок {n} списку не прочитано', '{f}: line {n} of the list is not read', '{f}: Zeile {n} der Liste wird nicht gelesen'],
  large: ['список больше {n} КБ — не читается', 'список більший за {n} КБ — не читається', 'the list is larger than {n} KB and is not read', 'die Liste ist größer als {n} KB und wird nicht gelesen'],
  tooLarge: ['не записано: список стал бы больше {n} КБ', 'не записано: список став би більшим за {n} КБ', 'not written: the list would be larger than {n} KB', 'nicht geschrieben: die Liste wäre größer als {n} KB'],
  notList: ['на месте списка не обычный файл', 'на місці списку не звичайний файл', 'there is something other than a file in the place of the list', 'an der Stelle der Liste liegt keine gewöhnliche Datei'],
  folderAway: ['папка .kermach ведёт за пределы проекта', 'папка .kermach веде за межі проєкту', 'the folder .kermach leads out of the project', 'der Ordner .kermach führt aus dem Projekt hinaus'],
  held: [
    'список сейчас меняет другой процесс программы — повторите через несколько секунд',
    'список зараз змінює інший процес програми — повторіть за кілька секунд',
    'another process of the program is changing the list now — repeat in a few seconds',
    'ein anderer Prozess des Programms ändert gerade die Liste — in einigen Sekunden wiederholen'],
  system: ['система не дала доступ: {v}', 'система не дала доступу: {v}', 'the system gave no access: {v}', 'das System gab keinen Zugriff: {v}'],
};

/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, string | number>} [vars] */
function text(key, lang, vars = {}) {
  const t = TEXT[key][Math.max(0, board.LANGS.indexOf(lang))];
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m));
}

/** A refusal in the board language; exit is the code of the command: 1 — wrong arguments, 4 — the list did not give it. */
const refuse = (/** @type {keyof typeof TEXT} */ key, /** @type {string} */ lang, /** @type {Record<string, string | number>} */ vars = {}, exit = 1) =>
  Object.assign(new Error(text(key, lang, vars)), { exit });

/** An error of the disk in the board language. @template T @param {string} lang @param {() => T} fn @returns {T} */
function disk(lang, fn) {
  try { return fn(); } catch (e) {
    const { code, syscall } = /** @type {any} */ (e) || {};
    if (!syscall) throw e;
    throw refuse('system', lang, { v: code }, 4);
  }
}

/**
 * @typedef {{ path: string, kind: string, date: string, link: string[], old: boolean, extra: Record<string, unknown> }} Doc
 *   path is from the project folder, with "/"
 * @typedef {{ file: string, lang: string, raw: string, docs: Map<string, Doc>, bad: number[] }} List
 *   raw is the text of the file, bad are the numbers of the lines that are not read
 */

/** The list file of a project. @param {string} project */
const fileOf = (project) => path.join(path.dirname(board.root(project)), NAME);

/** One document under any spelling of its path: Windows and macOS do not tell letters apart by case. @param {string} p */
const keyOf = (p) => (process.platform === 'linux' ? p : p.toLowerCase());

/** The path from base to target with "/", or null when target is not inside base. @param {string} base @param {string} target */
function within(base, target) {
  const r = path.relative(base, target);
  return !r || r === '..' || r.startsWith(`..${path.sep}`) || path.isAbsolute(r) ? null : r.split(path.sep).join('/');
}

/** The path where the file really lies, through all links, or '' when there is none. @param {string} file */
function real(file) {
  try { return fs.realpathSync.native(file); } catch { return ''; }
}

/** The path of a record, or '' when it is not one inside the project. Nothing is asked from the disk. @param {unknown} v */
function recordPath(v) {
  if (typeof v !== 'string' || CONTROL.test(v) || /^([\\/]|[A-Za-z]:)/.test(v)) return '';
  const parts = v.split(/[\\/]/).filter((x) => x && x !== '.');
  return parts.includes('..') ? '' : parts.join('/');
}

/** A record from a line, or null when the line is not one. @param {string} line @returns {Doc | null} */
function record(line) {
  let o;
  try { o = JSON.parse(line); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const { path: p, kind = '', date = '', link = [], old = false, ...extra } = o;
  const own = recordPath(p);
  if (!own || typeof kind !== 'string' || CONTROL.test(kind) || typeof old !== 'boolean') return null;
  if (typeof date !== 'string' || (date && !board.isDay(date))) return null;
  if (!Array.isArray(link) || !link.every((x) => typeof x === 'string' && LINK_RE.test(x))) return null;
  return { path: own, kind, date, link, old, extra };
}

/** The list of a project. Nothing is created and nothing changes on the disk; no file is an empty list. @param {string} project @returns {List} */
function read(project) {
  const lang = board.boardLang(project);
  const file = fileOf(project);
  /** @type {List} */
  const r = { file, lang, raw: '', docs: new Map(), bad: [] };
  disk(lang, () => {
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) return;
    try { board.ownRoot(project, dir); } catch (e) { throw /** @type {any} */ (e).syscall ? e : refuse('folderAway', lang, {}, 4); }
    let st;
    try { st = fs.lstatSync(file); } catch (e) { if (/** @type {any} */ (e).code === 'ENOENT') return; throw e; }
    if (!st.isFile()) throw refuse('notList', lang, {}, 4);
    if (st.size > MAX_LIST) throw refuse('large', lang, { n: MAX_LIST / 1024 }, 4);
    r.raw = fs.readFileSync(file, 'utf8');
  });
  r.raw.replace(/^\uFEFF/, '').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const doc = record(line);
    if (doc) r.docs.set(keyOf(doc.path), doc); else r.bad.push(i + 1);
  });
  return r;
}

/**
 * One change of one record: make gets the list as it is and returns the record, which is appended when it differs from the one
 * that counts. One process of the program at a time.
 * @param {string} project @param {string} lang @param {(list: List) => Doc} make
 * @returns {{ doc: Doc, result: 'added' | 'updated' | 'same' }}
 */
function change(project, lang, make) {
  const file = fileOf(project);
  const dir = path.dirname(file);
  disk(lang, () => {
    try { board.ensureRoot(project, dir); } catch (e) { throw /** @type {any} */ (e).syscall ? e : refuse('folderAway', lang, {}, 4); }
  });
  return disk(lang, () => board.withLock(path.join(dir, LOCK), text('held', lang), () => {
    const list = read(project);
    const doc = make(list);
    const was = list.docs.get(keyOf(doc.path));
    const line = (/** @type {Doc} */ d) => JSON.stringify({ path: d.path, kind: d.kind, date: d.date, link: d.link, old: d.old, ...d.extra });
    if (was && line(was) === line(doc)) return { doc, result: /** @type {const} */ ('same') };
    // A last line without its end would take the new record to itself, and both would be lost.
    const next = `${list.raw && !list.raw.endsWith('\n') ? '\n' : ''}${line(doc)}\n`;
    if (Buffer.byteLength(list.raw + next) > MAX_LIST) throw refuse('tooLarge', lang, { n: MAX_LIST / 1024 }, 4);
    own.append(path.resolve(project), path.relative(path.resolve(project), file), next);
    return { doc, result: was ? /** @type {const} */ ('updated') : /** @type {const} */ ('added') };
  }));
}

/**
 * The file that a person names: from the current folder, and if it is not there, from the project folder. inside is its path
 * in the project as written, real is where it lies through the links; '' and null say that there is none or it is outside.
 * @param {string} project @param {string} name @param {string} cwd
 */
function locate(project, name, cwd) {
  let full = path.resolve(cwd, name);
  if (!path.isAbsolute(name) && !fs.existsSync(full) && fs.existsSync(path.resolve(project, name))) full = path.resolve(project, name);
  const at = real(full);
  return { at, written: within(path.resolve(project), full), inside: at ? within(real(project), at) : null };
}

/** The day of the last change of a file, local. @param {Date} d */
const dayOf = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

/** The numbers of `--link`; a condition that the goal does not hold and a card that the board does not have are refused. */
function links(/** @type {string} */ project, /** @type {string} */ value, /** @type {string} */ lang) {
  const ids = [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))];
  const wrong = ids.find((id) => !LINK_RE.test(id));
  if (wrong) throw refuse('badLink', lang, { v: wrong });
  const absent = ids.filter((id) => id[0] !== 'c' && !fs.existsSync(path.join(board.root(project), `${id}.md`)));
  if (absent.length) throw refuse('noCard', lang, { v: absent.join(', ') });
  const conditions = ids.filter((id) => id[0] === 'c');
  const bad = conditions.length ? goal.unknownIds(goal.read(project), conditions) : '';
  if (bad) throw Object.assign(new Error(`--link: ${bad.replace(/^goal: /, '')}`), { exit: 1 });
  return ids;
}

/**
 * Add a document to the list or change its record: only what is named changes, an empty kind or link clears the field. The mark
 * of an outdated one stays. Without a date it is the day of the last change of the file.
 * @param {string} project @param {string} name the file as a person names it
 * @param {{ kind?: string, link?: string, date?: string }} [opts] @param {string} [cwd]
 */
function add(project, name, opts = {}, cwd = process.cwd()) {
  const lang = board.boardLang(project);
  const f = locate(project, name, cwd);
  // What is there is judged by where it really lies, so a link does not lead out; what is not there, by its path.
  if (f.at ? f.inside === null : f.written === null) throw refuse('outside', lang, { v: name });
  if (!f.at || f.inside === null) throw refuse('noFile', lang, { v: name });
  const own = f.inside;
  const st = disk(lang, () => fs.statSync(f.at));
  if (!st.isFile()) throw refuse('notFile', lang, { v: name });
  // By where the file lies, so that no other name of it and no link gets around.
  if (keyOf(f.at) === keyOf(real(fileOf(project)))) throw refuse('listItself', lang, { v: name });
  if (CONTROL.test(own)) throw refuse('badName', lang, { v: name });
  const kind = opts.kind === undefined ? undefined : opts.kind.trim();
  if (kind !== undefined && CONTROL.test(kind)) throw refuse('badKind', lang);
  if (opts.date && !board.isDay(opts.date)) throw refuse('badDate', lang, { v: opts.date });
  const link = opts.link === undefined ? undefined : links(project, opts.link, lang);
  return change(project, lang, (list) => {
    const was = list.docs.get(keyOf(own));
    return {
      path: was ? was.path : own,
      kind: kind === undefined ? (was ? was.kind : '') : kind,
      date: opts.date || (was && was.date) || dayOf(st.mtime),
      link: link || (was ? was.link : []),
      old: was ? was.old : false,
      extra: was ? was.extra : {},
    };
  });
}

/**
 * Mark a document as outdated, or take the mark away with off. The file may be gone; it is not read.
 * @param {string} project @param {string} name @param {boolean} off @param {string} [cwd]
 */
function mark(project, name, off, cwd = process.cwd()) {
  const lang = board.boardLang(project);
  const f = locate(project, name, cwd);
  return change(project, lang, (list) => {
    // By the path as written first: the record of a file that is gone or has become a link is marked too. For one that is not
    // there also by the path from the project folder, as the list prints it.
    const paths = [f.written, f.inside, f.at ? null : within(path.resolve(project), path.resolve(project, name))];
    const was = paths.map((p) => (p === null ? undefined : list.docs.get(keyOf(p)))).find(Boolean);
    if (was) return { ...was, old: !off };
    if (f.at ? f.inside === null : f.written === null) throw refuse('outside', lang, { v: name });
    throw refuse('notListed', lang, { v: name }, 4);
  });
}

/**
 * What is at the path of a record now: the file to read, or the mark that there is none or that it is outside the project.
 * @param {string} project @param {string} rel @returns {{ mark: '' | 'gone' | 'away', file: string }}
 */
function state(project, rel) {
  const full = path.join(project, rel);
  try {
    const at = fs.realpathSync.native(full);
    if (within(real(project), at) === null) return { mark: 'away', file: '' };
    return fs.statSync(at).isFile() ? { mark: '', file: at } : { mark: 'gone', file: '' };
  } catch (e) {
    return { mark: ['ENOENT', 'ENOTDIR'].includes(/** @type {any} */ (e).code) ? 'gone' : '', file: '' };
  }
}

/**
 * The text of a document to look in, or null when it is not text, is too large or is not read. other: it is not UTF-8, so words
 * that are not in plain Latin letters and digits may be read wrong.
 * @param {string} file @returns {{ body: string, other: boolean } | null}
 */
function textOf(file) {
  try {
    if (fs.statSync(file).size > MAX_TEXT) return null;
    const bytes = fs.readFileSync(file);
    // Windows PowerShell writes UTF-16 with a mark.
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return { body: bytes.toString('utf16le'), other: false };
    if (bytes.includes(0)) return null;
    let other = false;
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { other = true; }
    return { body: bytes.toString('utf8'), other };
  } catch { return null; }
}

/** One document in one line. @param {Doc} d @param {string} m its state @param {string} lang */
function row(d, m, lang) {
  const marks = [d.old ? 'old' : '', m].filter(Boolean).map((k) => text(/** @type {keyof typeof TEXT} */ (k), lang)).join('; ');
  return [d.date, d.path, d.kind && `[${d.kind}]`, d.link.length && `→ ${d.link.join(', ')}`, marks && `(${marks})`].filter(Boolean).join('  ');
}

/** The remarks about the lines of the list that are not read. @param {List} list */
const remarks = (list) => (list.bad.length ? ['', text('remarks', list.lang), ...list.bad.map((n) => text('badLine', list.lang, { f: NAME, n }))] : []);

/** The lines of `docs list`: the current documents, the later date first, then the outdated ones. @param {string} project */
function listLines(project) {
  const list = read(project);
  const docs = [...list.docs.values()].sort((a, z) => Number(a.old) - Number(z.old) || z.date.localeCompare(a.date) || a.path.localeCompare(z.path));
  const out = docs.map((d) => row(d, state(project, d.path).mark, list.lang));
  return [...(out.length ? out : [text('empty', list.lang)]), ...remarks(list)];
}

/**
 * The lines of `docs find`: the documents with every word in the name or the text, else the ones with the most of them; the
 * measure of words is the one of `roadmap find`.
 * @param {string} project @param {string} query
 */
function findLines(project, query) {
  const list = read(project);
  const { lang } = list;
  let byName = 0;
  let otherCode = 0;
  const words = search.find([], query).words;
  if (!words) throw refuse('noWords', lang);
  const cards = [...list.docs.values()].map((doc, num) => {
    const s = state(project, doc.path);
    const got = s.file ? textOf(s.file) : null;
    if (!got && !s.mark) byName++;
    if (got && got.other) otherCode++;
    return { doc, mark: s.mark, num, title: doc.path, created: doc.date, closed: '', fields: { what: got ? got.body : '', done: '', files: '' } };
  });
  const found = search.find(cards, query);
  const shown = found.cards.slice(0, FIND_LIMIT);
  const out = [];
  if (!found.cards.length) out.push(text('none', lang, { n: cards.length }));
  else if (found.best < found.words) out.push(text('partial', lang, { k: found.best, n: found.words }));
  out.push(...shown.map((c) => row(c.doc, c.mark, lang)));
  if (byName) out.push(text('byName', lang, { n: byName }));
  if (otherCode) out.push(text('otherCode', lang, { n: otherCode }));
  out.push(text('shown', lang, { n: shown.length, m: found.cards.length }), ...remarks(list));
  return out;
}

/** The project of the list: the first folder from dir upward that has .kermach, or ''. @param {string} dir */
function home(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    try { if (fs.statSync(path.join(d, '.kermach')).isDirectory()) return d; } catch { /* not here — go up */ }
    if (path.dirname(d) === d) return '';
  }
}

/** A refusal of the command. @param {string} message @param {number} code @returns {never} */
function die(message, code) {
  process.stderr.write(`kermach: ${message.replace(new RegExp(CONTROL, 'g'), ' ')}\n`);
  process.exit(code);
}

/** `kermach docs …`, called by bin/src/kermach.ts with the words after "docs". @param {string[]} argv */
function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || argv.includes('--help') || argv.includes('-h')) return void process.stdout.write(`${HELP}\n`);
  const project = home(process.cwd());
  const lang = project ? board.boardLang(project) : '';
  if (!['add', 'list', 'find', 'old'].includes(cmd)) die(text('noCommand', lang, { v: cmd }), 1);
  /** @type {Record<string, string>} */
  const opts = {};
  /** @type {string[]} */
  const pos = [];
  let off = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    if (cmd === 'old' && a === '--off') off = true;
    else if (cmd === 'add' && ['--kind', '--link', '--date'].includes(a)) {
      // The next key is not a value: it was left out.
      if (i + 1 >= rest.length || /^--\S+$/.test(rest[i + 1])) die(text('noValue', lang, { v: a }), 1);
      opts[a.slice(2)] = rest[++i];
    } else die(text('badArg', lang, { v: a }), 1);
  }
  if ((cmd === 'add' || cmd === 'old') && (pos.length !== 1 || !pos[0].trim())) die(text('needFile', lang, { v: cmd }), 1);
  if (cmd === 'list' && pos.length) die(text('badArg', lang, { v: pos[0] }), 1);
  if (!project) die(text('noProject', lang, { v: process.cwd() }), 3);
  try {
    let out;
    if (cmd === 'list') out = listLines(project);
    else if (cmd === 'find') out = findLines(project, pos.join(' '));
    else {
      const done = cmd === 'add' ? add(project, pos[0], opts) : mark(project, pos[0], off);
      out = [`${text(done.result, lang)}: ${row(done.doc, state(project, done.doc.path).mark, lang)}`];
    }
    process.stdout.write(`${out.join('\n')}\n`);
  } catch (e) {
    // board.withLock refuses with a plain error.
    die(e instanceof Error ? e.message : String(e), /** @type {any} */ (e).exit || 4);
  }
}

module.exports = { HELP, read, add, mark, listLines, findLines, main };
