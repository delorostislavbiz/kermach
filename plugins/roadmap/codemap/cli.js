// @ts-check
// kermach code (t841, I12): an agent searches the project code map: by name, who calls, what it calls, by words, and the most used places. The Kermach window is not needed.
// The map is .kermach\codemap\map.jsonl in the project folder; it is looked up from the current folder upward, like the board for `kermach roadmap`. The program builds it in the background (t840),
// the command only reads: map.jsonl, links.js (links, t839), for "by words" the text of the files from the map, and for top the configs with path aliases (aliases.js).
// The answer is lines "file:lines kind name", from exact to "maybe". If a file changed after the map was built, there is a mark: lines may have shifted.
// "By meaning" (meaning) is not connected yet (decision 14.10, the decisions record "semantics postponed"): it searches by words and says so openly.
// The map leaves out third-party folders and the folders of .kermach\codemap.json (skip.js): every answer names them, and skip and keep change the list.
// Classes, ids and variables of CSS (css.js) and their places in HTML (html.js) are answered apart: a name without the sign of CSS that the code has, declared or not, is answered by the code.
// Code of a language without a parser is not in the map either: every answer says how many such files there are, by extension.
// As in Orca: it has a built-in ripgrep (text search), no declaration map and no command for an agent, so there is nothing to compare with.
'use strict';
const fs = require('fs');
const path = require('path');
const { fold, under } = require('./skip.js');

/** The limit of one answer of any command, in lines and in characters, the closing lines included. */
const ANSWER_LINES = 100;
const ANSWER_CHARS = 8000;
/** How many found rows one answer shows, all declarations of a name together: the rest is counted, so the agent narrows the query. */
const MAX_ROWS = 15;
/** A longer line is cut, so a long path or query does not eat the limit. */
const LINE_CHARS = 300;
/** Lines kept for the closing ones: the counter, the changed files, the map date. */
const TAIL_LINES = 3;

const HELP = `kermach code — поиск по карте кода проекта: где объявлено, кто вызывает, что вызывает, по словам. Окно Kermach не нужно.
Карта — .kermach\\codemap\\map.jsonl в папке проекта; ищется от текущей папки вверх. Её строит Kermach сам, пока открыто окно проекта.

  kermach code find ИМЯ          где объявлено: функция, класс, метод (Session.setState или setState), переменная верхнего уровня (DEFAULTS)
                                 или имя из CSS: класс (.btn), идентификатор ("#main" — в кавычках), переменная (find -- --gap);
                                 у класса и идентификатора — ещё и места в HTML, где он стоит
  kermach code callers ИМЯ       кто вызывает; «значением» — функцию передали значением (list.map(cb)) или у переменной берут значение (DEFAULTS.x)
  kermach code calls ИМЯ         что вызывает само объявление (только код проекта)
  kermach code top               важные места: файлы и функции, к которым чаще всего обращаются другие файлы; с этого удобно
                                 начать знакомство с проектом. Слов запроса нет, одна папка — --in ПАПКА
  kermach code words "СЛОВА"     по словам: имена, подписи, пути файлов и текст кода, в том числе строки ('term:write') и комментарии
  kermach code meaning "ВОПРОС"  по смыслу — пока не подключён, ищет по словам; запрос записывается для счётчика в «Роадмапе»
                                 строка «слабый ответ» перед местами — слов запроса в коде нет или у лучшего места совпала
                                 половина слов и меньше: места, скорее всего, не те — ищите grep или другими словами
  kermach code skip              какие папки не входят в карту и какие программа предлагает убрать: пробы, копии, сборки
  kermach code skip ПАПКА…       не брать папки в карту и в поиск. Решает человек, главная сессия
                                 или построитель роадмапа: агенту карты и автоматизации — отказ, код 5
  kermach code keep ПАПКА…       вернуть папки в поиск или оставить в нём и больше не предлагать; отказ — как у skip
  kermach code --help            эта справка

Ключи, у всех команд поиска:
  --in ПАПКА   только эта папка: у find — объявления и строки, у words и meaning — места, у callers — места вызовов,
               у calls — объявления из этой папки; то, что они вызывают, и заголовок «== …» могут быть вне папки;
               у top — файлы и функции из этой папки, а обращения к ним считаются по всему проекту.
               ПАПКА — от папки проекта (как файлы в ответе); ./ и ../ — от текущей
  --short      только файл и строка (у файлов в top — только файл)
  --count      только счёт: «показано 0 из M», M — сколько строк было бы без предела
  --           дальше только слова запроса: kermach code find -- --no-daemon

Имена из CSS: виды css-class, css-id и css-var, после имени — селектор или значение. Первыми идут правила самого имени, потом те, где оно
вместе с другими (.card .btn), последними — где оно только упомянуто (.btn .icon). Без знака (btn) тоже найдётся, но сначала отвечает код:
если имя в нём объявлено, ответ только о коде, если оно просто встречается — строки кода, а о стилях и HTML одна строка в конце. Нужны
стили — пишите со знаком. Анимаций (@keyframes) и шрифтов среди объявлений нет, find покажет строки с ними.
Места в HTML: виды html-class и html-id, после имени — тег. Правила из <style> внутри страницы — такие же css-class, как в файле .css.
Классы, которые собирает скрипт во время работы, карта не видит: classList.add('btn'), innerHTML, :class и [ngClass]. Не видит и HTML
внутри PHP, JSX, Vue и других файлов, и имена, склеенные шаблоном (btn-{{ size }}). Места вида btn{{ more }}, где имя может быть
и целым, ответ .btn называет отдельной строкой и в счёт не берёт. Поэтому «в HTML не найдено» — не ответ «класс
не нужен»: сначала поищите его grep, без точки. Скрипты внутри страниц карта не разбирает: функций и вызовов из них в ответах нет.
Стили и страницы, которые вошли в карту не целиком или не вошли, названы в конце ответа.

Ответ — строки «файл:строки вид имя». «возможно» — связь найдена только по имени: одноимённых объявлений несколько
или приёмник вызова неизвестен (x.f()). Файлы — от папки проекта.
У top «из файлов N» — сколько других файлов обращается к месту, «мест M» — сколько в них таких строк; обращения внутри своего
файла не считаются. Места с точными связями идут первыми, и числа у них только точные. «Ещё из файлов K возможно» — столько других
файлов обращается к месту только по имени, а у места с пометкой «возможно» — ещё слабее: как x.f() или как заглушка тестов. Выше оно от этого не встаёт.
Ниже, с пометкой «возможно», — места, у которых связи только по имени;
сюда входит и x.f(), когда метод f в проекте один: такой же метод бывает у языка и у чужих библиотек. В PHP импортов в карте нет,
поэтому там «возможно» стоит у всех. Если вместе со связями по имени к месту обращается больше файлов, чем к первому в списке,
оно названо над списком: «(40)» — все 40 по имени, «(1 и ещё 40)» — из одного файла точно и ещё из 40 по имени.
Функции и классы самого языка (setTimeout, fetch, URL, print, str_contains) в этой строке не называются, и обращения по таким именам в ней
не считаются: зовут, скорее всего, встроенную. Если файл берёт такое имя импортом из проекта, оно считается своим; в PHP импортов
в карте нет, поэтому там не назван и свой класс Exception из пространства имён проекта. В списке ниже все они остаются.
Последними идут методы неизвестных объектов и то, что объявлено только в тестах: это бывают заглушки чужих функций. Папку
с заглушками, которая называется иначе, top от программы не отличит — её можно убрать командой skip.
Каких обращений top не видит: подключение файла без имён (require в PHP, import './x', import('./x')), export … from,
from x import * в Python, импорт через псевдоним пути (@/lib/db, свой из tsconfig.json и jsconfig.json или путь от папки baseUrl
из них; сколько таких импортов, ответ top говорит сам, а о псевдонимах, которые заданы только в настройках сборщика — vite, webpack —
или в конфиге из пакета — "extends": "@org/tsconfig", — он не знает и молчит), пакет Python не в корне проекта (src/app), а в Rust — модуль
целиком (use a::b, где b — модуль), use a::* и типы по полному пути без use. Файл, к которому обращаются только так, в список
не попадёт. Функцию, взятую под другим именем ({ f as g }, import g from './f'), top засчитает только её файлу. Функция
в обёртке (const f = memo(…)) для карты — переменная: среди функций её нет, её файл в списке есть. Чужая библиотека, которая лежит
среди своего кода (assets/jquery-3.6.0.js), считается своим кодом и может стоять первой. Макрос Rust
с путём (log::info!) в карте записан без пути, поэтому считается своим, если в проекте есть макрос с таким именем.
Ответ не длиннее ${ANSWER_LINES} строк и ${ANSWER_CHARS} знаков. Найденных строк в нём не больше ${MAX_ROWS}, в конце — «показано N из M»
(M — сколько разных строк нашлось всего). Когда имя объявлено несколько раз, у каждого объявления есть свой счёт «всего N»;
объявления, которым не хватило места, сведены в одну строку «ещё мест с этим именем».
Чего нет в карте: node_modules, .git, всё из .gitignore, чужие библиотеки (vendor, third_party, bower_components), готовые сборки
одним файлом (*.min.js, *.umd.js, *.bundle.js), сжатые стили (*.min.css и другие), файлы больше 1 МБ и папки из списка .kermach\\codemap.json. Папки из списка и папки
чужих библиотек названы в конце каждого ответа, с числом файлов кода: ищите там grep.
Код на языках, которые программа не разбирает (.go, .java, .scss и другие), в карту тоже не входит: в конце ответа названы
расширения и число таких файлов — ищите в них обычным поиском.
Порядок: find ИМЯ — место; callers ИМЯ — откуда зовут; не знаете имени — words "слова из кода"; не знаете проекта — top.

Коды выхода: 0 — есть ответ, 1 — не те аргументы, 3 — карты нет или она устарела, 5 — нет доступа, 6 — ничего не нашлось.`;

const CMDS = ['find', 'callers', 'calls', 'top', 'words', 'meaning', 'skip', 'keep'];
/** Control characters and text direction characters do not go into the agent terminal (like clean in bin\lib\kermach.js). */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/** The first half of an emoji whose second half was cut off: it would be printed as a replacement character. */
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])/g;

/** One line of an answer: no control characters, line breaks or halves of an emoji, no longer than max. @param {string} s @param {number} [max] */
function clip(s, max = LINE_CHARS) {
  const t = s.replace(/[\t\n\r]+/g, ' ').replace(UNSAFE, '');
  return (t.length > max ? `${t.slice(0, max - 1)}…` : t).replace(HALF, '');
}

/**
 * One place of an answer: a declaration of the asked name with its header, or the whole list with an empty header.
 * A row is `maybe` when the link is found by name only: the same row then stands under every declaration it may belong to.
 * Rows with one text are one row, unless they have a key: a long path is cut, and two places may look the same.
 * @typedef {{ text: string, file: string, maybe: boolean, key?: string }} Row
 * @typedef {{ head: string, file: string, rows: Row[] }} Place
 */

/** @param {Row} r */
const keyOf = (r) => r.key || r.text;
/** How many different rows the places have. @param {Place[]} places */
const different = (places) => new Set(places.flatMap((p) => p.rows.map(keyOf))).size;

/** The line for the places left out of an answer. @param {number} count @param {number} rows */
const others = (count, rows) => `…ещё мест с этим именем: ${count}, в них всего ${rows} — уточните: Класс.метод`;

/**
 * Fit an answer into the limit: the notes, then rows, each with the header of its place, then the other headers (with their counts).
 * Rows go before headers: with many declarations the headers alone would take the whole limit and the answer would name no call.
 * Rows are taken from each place in turn, exact ones first, and a row already in the answer is not repeated under another place.
 * Places whose header does not fit are summed up in one line.
 * @param {string[]} notes @param {Place[]} places @param {string[]} [closing] lines the caller adds after the counter, their room is kept
 * @returns {{ lines: string[], shown: number, total: number, files: string[] }} files are those named in the answer; total counts different rows
 */
function fit(notes, places, closing = []) {
  const size = (/** @type {string[]} */ texts) => texts.reduce((a, t) => a + t.length + 1, 0);
  let lines = ANSWER_LINES - TAIL_LINES - closing.length;
  let chars = ANSWER_CHARS - TAIL_LINES * (LINE_CHARS + 1) - size(closing);
  /** All the texts or none of them. @param {string[]} texts */
  const take = (...texts) => {
    if (lines < texts.length || chars < size(texts)) return false;
    lines -= texts.length;
    chars -= size(texts);
    return true;
  };
  const out = notes.map((n) => clip(n)).filter((n) => take(n));
  const total = different(places);
  const heads = places.map((p) => clip(p.head));
  // Room for the line about the places left out; it is given back when there are none.
  const spare = heads.some(Boolean) ? others(places.length, total).length + 1 : 0;
  if (spare) { lines--; chars -= spare; }

  const listed = heads.map((h) => !h);
  /** @type {Row[][]} */
  const rows = places.map(() => []);
  /** @type {Set<string>} */
  const seen = new Set();
  const next = places.map(() => 0);
  for (const maybe of [false, true]) {
    for (let more = true; more; ) {
      more = false;
      for (let k = 0; k < places.length && seen.size < MAX_ROWS; k++) {
        const all = places[k].rows;
        while (next[k] < all.length && all[next[k]].maybe === maybe && seen.has(keyOf(all[next[k]]))) next[k]++;
        const row = all[next[k]];
        if (!row || row.maybe !== maybe) continue;
        const text = clip(row.text);
        if (!(listed[k] ? take(text) : take(heads[k], text))) continue;
        listed[k] = true;
        seen.add(keyOf(row));
        rows[k].push({ ...row, text });
        more = true;
      }
    }
  }

  const left = heads.filter((_, k) => !listed[k]);
  if (spare && left.length <= lines + 1 && size(left) <= chars + spare) { lines++; chars += spare; }
  heads.forEach((h, k) => { if (!listed[k]) listed[k] = take(h); });

  /** @type {string[]} */
  const files = [];
  rows.forEach((got, k) => {
    if (heads[k] && listed[k]) { out.push(heads[k]); files.push(places[k].file); }
    for (const r of got) { out.push(r.text); files.push(r.file); }
  });
  const rest = places.filter((_, k) => !listed[k]);
  if (rest.length) out.push(others(rest.length, different(rest)));
  return { lines: out, shown: seen.size, total, files };
}

/**
 * A path whose end is the same as of others: before the cut end it keeps each folder that tells it from one of them, and what is before the last one.
 * @param {string} file @param {string[]} others @param {number} max
 */
function told(file, others, max) {
  const t = clip(file, Infinity);
  /** Where a folder that differs starts → the last place of it where it does. @type {Map<number, number>} */
  const folders = new Map();
  for (const o of others) {
    const u = clip(o, Infinity);
    let at = 0;
    while (at < t.length && t[at] === u[at]) at++;
    const start = t.lastIndexOf('/', at - 1) + 1;
    folders.set(start, Math.max(folders.get(start) || 0, at));
  }
  const half = Math.floor(max / 2);
  // With many folders that differ each has its share of the room.
  const share = Math.min(40, Math.floor(half / folders.size));
  // A folder with a long name ends not far behind the difference.
  const kept = [...folders].sort((a, b) => a[0] - b[0]).map(([start, at]) => {
    const slash = t.indexOf('/', at);
    return [start, Math.min(slash < 0 ? t.length : slash + 1, at + Math.floor(share / 2))];
  });
  const end = kept[kept.length - 1][1];
  let head = t.slice(0, end);
  if (head.length > half) {
    // The folders that the cut takes away go first, as far as there is room for them.
    let first = '';
    for (const [start, stop] of kept.slice(0, -1)) {
      if (start >= end - (half - first.length)) break;
      const next = `${first}${stop - start > share ? `…${t.slice(stop - share + 1, stop)}` : t.slice(start, stop)}`;
      if (next.length <= half - share) first = next;
    }
    head = `${first}…${t.slice(end + 1 + first.length - half, end)}`;
  }
  return `${head}…${t.slice(1 + head.length - max)}`.replace(/…[\udc00-\udfff]/g, '…');
}

/**
 * The most used files and declarations as two places of an answer (links.js, top).
 * @param {ReturnType<ReturnType<typeof import('./links').index>['top']>} got @param {(file: string) => boolean} inDir @param {boolean} short
 * @returns {Place[]}
 */
function usedPlaces(got, inDir, short) {
  /**
   * A long path loses its beginning, so the line, the name and the counts stay, and rows of one file stay different.
   * @param {string} file @param {string} rest what follows the path @param {{ files: number, places: number, maybe: boolean, more: number }} x
   */
  const row = (file, rest, x) => {
    const tail = clip(rest, 120);
    const room = LINE_CHARS - 90 - tail.length;
    const after = `${tail}${short ? '' : ` — из файлов ${x.files}, мест ${x.places}`}${x.maybe ? ' возможно' : ''}${x.more && !short ? `, ещё из файлов ${x.more} возможно` : ''}`;
    return { key: `${file}${after}`, text: `  ${brief(file, room)}${after}`, file, maybe: x.maybe, room, after };
  };
  /** Two declarations on one line are one row of --short. @param {string} name @param {ReturnType<typeof row>[]} list @returns {Place} */
  const place = (name, list) => {
    const rows = [...new Map(list.map((r) => [r.key, r])).values()];
    // Different paths may be cut to one text: such rows keep the folder where they differ.
    /** @type {Map<string, typeof rows>} */
    const cut = new Map();
    for (const r of rows) { const l = cut.get(r.text); if (l) l.push(r); else cut.set(r.text, [r]); }
    for (const same of cut.values()) {
      if (same.length > 1) for (const r of same) r.text = `  ${told(r.file, same.filter((o) => o !== r).map((o) => o.file), r.room)}${r.after}`;
    }
    return { head: `== ${name} — всего ${rows.length}`, file: '', rows };
  };
  return [
    place('файлы', got.files.filter((x) => inDir(x.file)).map((x) => row(x.file, '', x))),
    place('функции, методы и классы', got.symbols.filter((x) => inDir(x.s.file)).map((x) => row(x.s.file, short ? `:${x.s.start}` : line(x.s).slice(x.s.file.length), x))),
  ].filter((p) => p.rows.length);
}

/**
 * Places that more files refer to than to the first of the list, an exact one, when the links by name are counted for both: such a place stands below
 * by its exact links or has none, and may not fit into the answer. In a project of PHP with a few scripts all of its own code is there, and so is a function of pages that one test requires.
 * Stubs of the tests and methods of something unknown (level 2) are not named. A file that refers only by a name of the language (setTimeout, fetch)
 * is not counted here, so a namesake of such a function is not named.
 * @template {{ files: number, maybe: boolean, level: number, named: number, foreign: number }} T
 * @param {T[]} list in the order of top @param {(x: T) => string} name
 */
function louder(list, name) {
  if (!list.length || list[0].maybe) return '';
  const own = (/** @type {T} */ x) => ({ files: x.files - (x.level ? x.foreign : 0), named: x.named - (x.level ? 0 : x.foreign) });
  const all = (/** @type {T} */ x) => { const n = own(x); return n.files + n.named; };
  return list.filter((x) => (x.level === 1 || x.named) && all(x) > all(list[0])).sort((a, b) => all(b) - all(a)).slice(0, 3)
    .map((x) => { const n = own(x); return `${name(x)} (${n.files}${n.named ? ` и ещё ${n.named}` : ''})`; }).join(', ');
}

/** The counter line of an answer. @param {number} shown @param {number} total @param {boolean} [pages] places in HTML are among them: a name of a class cannot be made more exact, a folder can */
const counter = (shown, total, pages = false) => `показано ${shown} из ${total}${shown < total ? (pages ? ': остальные — по папкам: --in ПАПКА' : ': уточните имя (Класс.метод) или добавьте слово') : ''}`;

/** Where the command is called from: `process` itself, or a folder and variables of the caller's choice. @typedef {{ cwd: () => string, env: Record<string, string | undefined> }} From */
/** What the command says: the text of both streams and the exit code. @typedef {{ status: number, out: string, err: string }} Said */

/** The command ends with an error: the line for stderr and the exit code. */
class Stop extends Error {
  /** @param {string} msg @param {number} status */
  constructor(msg, status) { super(msg); this.status = status; }
}

/** @param {string} msg @param {number} code @returns {never} */
function die(msg, code) {
  throw new Stop(msg, code);
}

/**
 * The keys of a command and its query words. A key starts with "-" and has no spaces; after "--" everything is a word.
 * An unknown key is an error: taken for a word, it would give an answer about something else.
 * @param {string[]} args arguments after the command
 */
function keysOf(args) {
  /** @type {{ words: string[], dir: string | null, short: boolean, count: boolean, help: boolean }} */
  const o = { words: [], dir: null, short: false, count: false, help: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { o.words.push(...args.slice(i + 1)); break; }
    if (!/^-\S+$/.test(a)) o.words.push(a);
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--short') o.short = true;
    else if (a === '--count') o.count = true;
    else if (a === '--in') {
      const dir = args[++i];
      if (!dir || dir.startsWith('-')) die('code: после --in нужна папка, например --in src', 1);
      if (o.dir !== null) die('code: --in можно указать один раз', 1);
      o.dir = dir;
    } else die(`нет такого ключа: ${clip(a, 60)}. Есть --in ПАПКА, --short, --count; слово запроса, которое начинается с «-», пишите после «--»`, 1);
  }
  return o;
}

/** The folder as the disk names it: links resolved, the real letter case. @param {string} p */
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return ''; } };

/** The full path of a folder as it was written; the disk is not looked at. @param {string} root @param {string} dir @param {From} from */
const fullOf = (root, dir, from) => path.resolve(/^\.\.?(?:$|[\\/])/.test(dir) ? from.cwd() : root, dir);

/**
 * The folder of --in, from the project folder with forward slashes; '' is the whole project.
 * A path that starts with ./ or ../ is from the current folder, any other relative one from the project folder, as answers name files.
 * @param {string} root @param {string} dir @param {From} from
 */
function folderOf(root, dir, from) {
  const full = fullOf(root, dir, from);
  const found = real(full);
  if (!found) die(`code: нет такой папки: ${clip(full)}`, 1);
  if (!fs.statSync(found).isDirectory()) die(`code: это не папка: ${clip(full)}`, 1);
  const rel = path.relative(real(root) || root, found);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) die(`code: папка вне проекта: ${clip(full)}`, 1);
  return rel.split(path.sep).join('/');
}

/**
 * The map file and the project folder. KERMACH_CODEMAP is the path to map.jsonl directly (checks, a foreign folder); the project folder is then root from the map header.
 * @param {From} from @returns {{ file: string, project: string }}
 */
function locate(from) {
  if (from.env.KERMACH_CODEMAP) return { file: from.env.KERMACH_CODEMAP, project: '' };
  for (let d = from.cwd(); ; d = path.dirname(d)) {
    const file = path.join(d, '.kermach', 'codemap', 'map.jsonl');
    if (fs.existsSync(file)) return { file, project: d };
    if (path.dirname(d) === d) return { file: '', project: '' };
  }
}

/** The query words: names from code (closeTab, term:write, DEFAULTS) and Russian words, reduced to the first 5 letters. @param {string} q */
function wordsOf(q) {
  /** @type {Set<string>} */
  const out = new Set();
  for (const m of q.matchAll(/[A-Za-z_$][\w$]*(?:[:.\-][A-Za-z_$][\w$]*)*/g)) if (m[0].length >= 3) out.add(m[0].toLowerCase());
  for (const m of q.matchAll(/[а-яё]{4,}/gi)) out.add(m[0].toLowerCase().slice(0, 5));
  return [...out];
}

/**
 * The "outside functions" window (t1124): on 44 queries of t944 windows of 20-50 lines give the same. 15 loses the right answer about i18n.js
 * (the words are in line 20 and in the header), 100 again gives a confident answer without an answer for terminals.js: spikes/t1124-weak/rule-W*.txt.
 * Do not write query texts in the comment: their words would be found right here.
 */
const TOP_LINES = 30;

/**
 * The most different words in TOP_LINES neighbor lines, one pass with two pointers. The answer is the word numbers of the best window (the first of equals):
 * their count is n of the "outside functions" block, the numbers themselves are for the Latin word rule (t2024). @param {[number, number][]} at line → word number
 */
function inWindow(at) {
  /** @type {Map<number, number>} */
  const c = new Map();
  /** @type {number[]} */
  let most = [];
  for (let a = 0, b = 0; b < at.length; b++) {
    c.set(at[b][1], (c.get(at[b][1]) || 0) + 1);
    while (at[b][0] - at[a][0] >= TOP_LINES) { const k = at[a++][1]; const left = /** @type {number} */ (c.get(k)) - 1; if (left) c.set(k, left); else c.delete(k); }
    if (c.size > most.length) most = [...c.keys()];
  }
  return most;
}

/**
 * By words: for every declaration, how many different query words were found in its name, signature, file path and body lines.
 * A body line counts for the most nested declaration: a word in a method counts for the method, not for the whole class.
 * @param {{ head: any, files: any[] }} map @param {string} root @param {string} q
 */
/**
 * File text between byWords calls (t1677, t1788, d769): the landmark is built for every card prompt, and each time
 * it reread all map files: 400 src files, 4.7 MB, about 430 ms of 660. The key is the full path, validity is the file time and size (stat).
 * The limit is TEXT_CACHE_MAX bytes: above it the cache is cleared whole and filled again.
 * @type {Map<string, { mtime: number, size: number, lines: string[], text: string }>}
 */
const TEXT_CACHE = new Map();
const TEXT_CACHE_MAX = 64 * 1048576;
let textCacheBytes = 0;
/** File lines: from the cache if the time and size are the same; no file means null. @param {string} file */
function linesOf(file) {
  let st;
  try { st = fs.statSync(file); } catch { TEXT_CACHE.delete(file); return null; }
  const was = TEXT_CACHE.get(file);
  if (was && was.mtime === st.mtimeMs && was.size === st.size) return was;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  if (was) textCacheBytes -= was.size;
  if (textCacheBytes + st.size > TEXT_CACHE_MAX) { TEXT_CACHE.clear(); textCacheBytes = 0; }
  const got = { mtime: st.mtimeMs, size: st.size, lines: text.split('\n'), text };
  TEXT_CACHE.set(file, got);
  textCacheBytes += st.size;
  return got;
}

/** @param {{ files: any[] }} map @param {string} root @param {string} q @param {boolean} [web] look into style sheets and pages, and only into them; otherwise they are left out */
function byWords(map, root, q, web = false) {
  const html = require('./html.js');
  const words = wordsOf(q);
  // A code word matches whole, by name boundaries (token does not find blockTokens); a Russian stem matches at the start of a word.
  const res = words.map((w) => new RegExp(/^[а-яё]/.test(w) ? `(?<![а-яё])${w}` : `(?<![\\w$])${w.replace(/[$.]/g, '\\$&')}(?![\\w$])`, 'i'));
  /** @type {{ s: any, file: string, n: number, ks: number[], score: number, at: number, text: string }[]} ks are the numbers of query words found at the place */
  const hits = [];
  /** @type {Set<number>} numbers of words found at least at one place (t952) */
  const seen = new Set();
  if (!words.length) return { words, hits, missing: [] };
  for (const rec of map.files) {
    if (html.isWeb(rec) !== web || rec.packed) continue;
    /** @type {string[] | null} */
    let lines = null;
    const got0 = linesOf(path.join(root, rec.file)); // no file: only names
    if (got0) lines = got0.lines;
    // Words present anywhere in the file (t1677): lines are checked only for them. If there are none, lines are not scanned at all.
    const inFile = got0 ? res.map((re, k) => [re, k]).filter(([re]) => /** @type {RegExp} */ (re).test(got0.text)) : [];
    // The most nested declaration of each line: a nested one starts later and ends earlier. A line outside declarations is "outside functions" of the file.
    // A constant and a variable (t929) take no lines: they are found by name and signature, the line text stays "outside functions", as before t929 (t843: t834).
    /** @type {any[]} */
    const owner = [];
    for (const s of rec.symbols) if (s.kind !== 'const' && s.kind !== 'variable') for (let i = s.start; i <= s.end; i++) if (!owner[i] || owner[i].start <= s.start) owner[i] = s;
    const top = { kind: 'строки', q: '(вне функций)', name: '', sig: '', start: 1, end: lines ? lines.length : 1 };
    /** @type {Map<any, Map<number, number>>} declaration → word number → best weight: name 10, signature 4, path or text 1 */
    const got = new Map();
    /** @type {Map<any, { k: number, at: number }>} the best line of a declaration: the most query words */
    const best = new Map();
    const add = (/** @type {any} */ s, /** @type {number} */ w, /** @type {number} */ k) => { let m = got.get(s); if (!m) got.set(s, (m = new Map())); m.set(w, Math.max(m.get(w) || 0, k)); };
    const fileLow = rec.file.toLowerCase();
    /** @type {Set<any>} the word is in a name, signature, path or code line, not only in a story in a comment (t1187) */
    const named = new Set();
    for (const s of rec.symbols) {
      const head = `${s.q} ${s.sig}`;
      words.forEach((w, k) => {
        if (s.name.toLowerCase() === w) add(s, k, 10);
        else if (res[k].test(head)) add(s, k, 4);
        else if (fileLow.includes(w)) add(s, k, 1);
        else return;
        named.add(s);
      });
    }
    /** @type {[number, number][]} an "outside functions" line → word number, by ascending lines (t1124) */
    const topAt = [];
    for (let i = 0; lines && inFile.length && i < lines.length; i++) {
      const s = owner[i + 1] || top;
      let n = 0;
      inFile.forEach(([re, k]) => { if (re.test(/** @type {string[]} */ (lines)[i])) { add(s, k, 1); n++; if (s === top) topAt.push([i, k]); } });
      // With an equal number of words a code line is better than a comment: a place, not a story about it.
      const k = n && n + (/^\s*(?:\/\/|\/?\*|#)/.test(/** @type {string[]} */ (lines)[i]) ? 0 : 0.5);
      if (k % 1) named.add(s);
      if (k && (!best.has(s) || /** @type {any} */ (best.get(s)).k < k)) best.set(s, { k, at: i + 1 });
    }
    for (const [s, m] of got) {
      for (const k of m.keys()) seen.add(k);
      const b = best.get(s);
      // "Outside functions" is the whole file: words from unrelated comments of the header and the middle gave a confident answer about what is not there
      // (t1124: the t944 query without an answer had all words in terminals.js). Here words are counted in a window of neighbor lines.
      const ks = s === top ? inWindow(topAt) : [...m.keys()];
      hits.push({ s: { file: rec.file, ...s }, file: rec.file, n: ks.length, ks, score: [...m.values()].reduce((a, c) => a + c, 0), at: b ? b.at : 0, talk: !named.has(s), text: b && lines ? lines[b.at - 1].trim().slice(0, 100) : '' });
    }
  }
  // More different words ranks higher; on a tie, a word in the name or signature, then a shorter declaration: a big function collects words from plain text lines.
  hits.sort((a, b) => b.n - a.n || b.score - a.score || (a.s.end - a.s.start) - (b.s.end - b.s.start));
  return { words, hits, missing: words.filter((_, k) => !seen.has(k)) };
}

/**
 * A weak answer (t952, rule t944): some query word is nowhere in the code, or the best place matched half the words or fewer.
 * On 44 queries over src: "no answer" is recognized in 21 of 23, an answer is left alone in 20 of 21 (the t944 no-answer report). Places are not hidden, they are marked.
 * As src grew, words were found in foreign comments: 20 of 23 (t1187). A place where all words are only in comments is weak, and with
 * a one-word lead it is 21 of 23 and 20 of 21. A line window for all declarations did not help: 20 of 23 at 20-50 lines (spikes/t1187-weak).
 * Also weak: the best place has no query word in Latin letters (latinOff, t2024).
 * @param {string[]} words @param {string[]} missing @param {{ n: number, talk?: boolean, ks?: number[] }[]} found places with the threshold, the best first
 */
const weakOf = (words, missing, found) => missing.length > 0 || (found.length > 0 && (found[0].n * 2 <= words.length + (found[0].talk ? 1 : 0) || latinOff(words, found[0]).length > 0));

/**
 * Latin-letter words (names from code, terms) that the best place lacks, when it has none of them (t2024).
 * Such a word is more exact than a Russian 5-letter stem: a place without it is most likely about something else. As src grew, the word appeared in a foreign
 * comment, and "the word is not in the code" stopped catching a query without an answer. On src snapshots from 21.10 to 17.11 the rule leaves right answers alone
 * (spikes/t2024-codemap). The rule is not applied to places without word numbers (ks). @param {string[]} words @param {{ ks?: number[] }} top
 */
function latinOff(words, top) {
  const lat = words.map((w, k) => (/^[a-z_$]/.test(w) ? k : -1)).filter((k) => k >= 0);
  if (!lat.length || !Array.isArray(top.ks) || lat.some((k) => /** @type {number[]} */ (top.ks).includes(k))) return [];
  return lat.map((k) => words[k]);
}

/**
 * A name by the text of map files, for find when there is no declaration: the map keeps functions, classes, methods and top-level variables (t929), but not object fields or variables inside functions.
 * Lines where the name is declared or assigned (const X =, define('X', X: …), go first.
 * @param {{ files: any[] }} map @param {string} root @param {string} name @param {boolean} [dash] a dash is a part of the name, as in CSS: btn is not in btn-big
 */
function byText(map, root, name, dash = false) {
  const id = name.replace(/[$.*+?^()[\]{}|\\]/g, '\\$&');
  const re = dash ? new RegExp(`(?<![\\w$-])${id}(?![\\w$-])`) : new RegExp(`(?<![\\w$])${id}(?![\\w$])`);
  const decl = new RegExp(`(?:\\b(?:const|let|var|def|define|static|public|private|protected)\\s*\\(?\\s*['"]?\\$?${id}['"]?|\\b(?:fn|struct|enum|trait|mod)\\s+${id}(?![\\w$])|(?<![\\w$.])\\$?${id}\\s*(?:=(?!=)|:))`);
  /** @type {{ file: string, line: number, text: string, decl: boolean }[]} */
  const out = [];
  for (const rec of map.files) {
    let text;
    try { text = fs.readFileSync(path.join(root, rec.file), 'utf8'); } catch { continue; }
    if (!re.test(text)) continue;
    text.split('\n').forEach((l, i) => { if (re.test(l)) out.push({ file: rec.file, line: i + 1, text: l.trim().slice(0, 120), decl: decl.test(l) }); });
  }
  return out.sort((a, b) => Number(b.decl) - Number(a.decl));
}

/** An answer line. @param {any} s @param {string} [tail] */
const line = (s, tail = '') => `${s.file}:${s.start === s.end ? s.start : `${s.start}-${s.end}`} ${s.kind} ${s.q}${tail}`;

/**
 * Answer files changed after the map was built: the size or time differ from the map.
 * @param {{ files: any[] }} map @param {string} root @param {string[]} files
 */
function changed(map, root, files) {
  const recs = new Map(map.files.map((r) => [r.file, r]));
  return [...new Set(files)].filter((f) => {
    const r = recs.get(f);
    try { const st = fs.statSync(path.join(root, f)); return !r || st.size !== r.size || Math.round(st.mtimeMs) !== r.mtime; } catch { return true; }
  });
}

/** A folder in an answer: of a long path the end is kept, it tells the folders apart. @param {string} dir @param {number} [max] */
const brief = (dir, max = 45) => { const t = clip(dir, Infinity); return t.length > max ? `…${t.slice(1 - max)}`.replace(/^…[\udc00-\udfff]/, '…') : t; };

/** @typedef {{ dir: string, files: number, more?: boolean, gone?: boolean }} Folder more: the files were not counted to the end; gone: it is not on the disk */
/** How many code files a folder has. @param {{ files: number, more?: boolean }} x */
const count = (x) => (!x.more ? `файлов ${x.files}` : x.files ? `файлов ${x.files} или больше` : 'файлы не сосчитаны');

/** Folders with their counts in one line, the biggest first; those that do not fit are summed up. @param {string} head @param {(Folder & { twin?: string })[]} list @param {string} [tail] */
function folders(head, list, tail = '') {
  const sum = (/** @type {Folder[]} */ l) => ({ files: l.reduce((a, x) => a + x.files, 0), more: l.some((x) => x.more) });
  const names = [...list].sort((a, b) => b.files - a.files || (a.dir < b.dir ? -1 : 1)).map((x) => ({ ...x, text: `${brief(x.dir)} (${count(x)}${x.twin ? `, как в ${brief(x.twin)}` : ''})` }));
  const room = LINE_CHARS - head.length - tail.length - 45;
  let n = 0;
  for (let used = 0; n < names.length && (used += names[n].text.length + 2) <= room; ) n++;
  const rest = names.slice(n);
  return clip(`${head}${names.slice(0, n).map((x) => x.text).join(', ')}${rest.length ? ` и ещё папок ${rest.length} (${count(sum(rest))})` : ''}${tail}`);
}

/** The style sheets or the pages that are not in the map, or not whole, in one line; '' when there are none. @param {{ file: string, why: string }[]} list @param {string} [head] */
function leftFiles(list, head = 'стили не в карте кода (ищите там grep): ') {
  if (!list.length) return '';
  const names = list.map((x) => `${brief(x.file)} (${x.why})`);
  let n = 0;
  for (let used = head.length + 25; n < names.length && (used += names[n].length + 2) <= LINE_CHARS; ) n++;
  return clip(`${head}${names.slice(0, n).join(', ')}${n < names.length ? ` и ещё файлов ${names.length - n}` : ''}`);
}

/** How the line about pages begins. */
const PAGES_LEFT = 'HTML не в карте кода или не целиком (ищите там grep): ';

/** How the line about code files that took too long begins (limit.js); style sheets and pages are named in their own lines. */
const SLOW_LEFT = 'код не в карте, файл разбирается слишком долго (ищите там grep): ';
/** @param {any} head the map header @param {(file: string) => boolean} fits @returns {string[]} */
function slowFiles(head, fits) {
  const { isWebPath } = require('./html.js');
  const list = head && head.skipped && head.skipped.slow;
  return (Array.isArray(list) ? list : []).filter((/** @type {any} */ f) => typeof f === 'string' && !isWebPath(f) && fits(f)).sort();
}
/** @param {string[]} files */
const slowLine = (files) => {
  if (!files.length) return '';
  const names = files.slice(0, 3).map((f) => brief(f)).join(', ');
  return clip(`${SLOW_LEFT}${names}${files.length > 3 ? ` и ещё файлов ${files.length - 3}` : ''}`);
};

/** The line about pages with scripts inside: the map has neither their functions nor their calls; '' when there are none. @param {any[]} files map files */
function inlined(files) {
  const names = files.filter((r) => r.scripts).map((r) => brief(r.file));
  return names.length ? `скрипты внутри HTML (файлов ${names.length}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' и другие' : ''}) карта не разбирает — функции и вызовы в них ищите grep` : '';
}

/** The files of languages without a parser in one line, by extension, the most first; '' when there are none. @param {import('./index').Unparsed[]} rows */
function unparsed(rows) {
  /** @type {Map<string, number>} */
  const by = new Map();
  for (const [, ext, n] of rows) by.set(ext, (by.get(ext) || 0) + n);
  if (!by.size) return '';
  const list = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const several = list.length > 1;
  const tail = `${several ? ': эти языки' : ', этот язык'} программа не разбирает, ищите обычным поиском`;
  // Room for the first word and for the sum of those that do not fit.
  const room = LINE_CHARS - tail.length - 60;
  const names = list.map(([ext, n]) => `${ext} — ${n}`);
  let k = 0;
  let used = 0;
  for (const name of names) {
    used += name.length + 2;
    if (used > room) break;
    k++;
  }
  const rest = list.slice(k);
  const more = rest.length ? ` и ещё расширений ${rest.length} (файлов ${rest.reduce((a, x) => a + x[1], 0)})` : '';
  return `файлов ${names.slice(0, k).join(', ')}${more}${tail}`;
}

/** The line for a folder that has no counts of its own: the languages of the sum it is a part of; '' when there is none. @param {string} dir @param {import('./index').Unparsed[]} sums */
function uncounted(dir, sums) {
  const exts = [...new Set(sums.map(([, ext]) => ext))].sort();
  if (!exts.length) return '';
  const names = `${exts.slice(0, 8).join(', ')}${exts.length > 8 ? ' и другие' : ''}`;
  return `в папке ${brief(dir)} могут быть файлы ${names}: ${exts.length > 1 ? 'эти языки' : 'этот язык'} программа не разбирает, а по этой папке не считала — ищите обычным поиском`;
}

/** Whether a card agent or an automation called the command: they do not decide what the project leaves out of the search. The roadmap builder does. @param {From} from */
function called(from) {
  const env = (/** @type {string} */ n) => String(require('../../../daemon/platform').envOf(from.env, n) || '').trim();
  return env('AUTOMATION') ? 'прогон автоматизации (KERMACH_AUTOMATION)' : env('CARD') && env('CARD') !== 'compose' ? 'агент карты (вкладка с KERMACH_CARD)' : '';
}

/**
 * The list of folders and the map by it: what an answer may search and what it has to name.
 * @param {{ head: any, files: any[] }} map @param {string} root
 */
function sorted(map, root) {
  const skips = require('./skip.js');
  const list = skips.read(root);
  // A spoiled file: the map was built by the last good list, it stays.
  const skip = list.broken ? skips.leftOf(map.head).list.map(([d]) => d) : list.skip;
  const { isCode, otherOf } = require('./index.js');
  const css = require('./css.js');
  const html = require('./html.js');
  const other = otherOf(map.head);
  const { files, left, back } = skips.apply(map, skip, other);
  const listed = skips.finder(skip);
  const now = skips.counting(root, isCode);
  /** A folder that had no code when the map was built may have some now, and one that had may be gone. @param {[string, number][]} pairs @returns {Folder[]} */
  const fresh = (pairs) => pairs.map(([dir, n]) => (n && !skips.gone(root, dir) ? { dir, files: n } : now(dir)));
  const some = (/** @type {Folder} */ x) => x.files > 0 || !!x.more;
  return {
    // Maps of older versions do not say what they left out.
    old: !(map.head && map.head.leftOut && map.head.other),
    // A folder added to the list after the map was built is left out of these counts at once, like its files.
    other: other.filter(([dir]) => !listed(dir)),
    sheets: css.missing(map.head, files, (f) => !listed(f)),
    pages: html.missing(map.head, files, (f) => !listed(f)),
    slow: slowFiles(map.head, (f) => !listed(f)),
    list, files, back: fresh(back).filter(some),
    // A copy is told by the code: two folders with the same code may each have styles and pages of their own.
    propose: () => skips.candidates(files.filter((r) => !html.isWeb(r)), list.keep),
    // A folder of the list is named even without code: a person put it there. An empty folder of third-party packages is nobody's decision.
    left: { list: fresh(left.list), vendor: fresh(left.vendor).filter(some), built: left.built },
  };
}

/** kermach code skip without folders: what is left out and what is proposed. @param {ReturnType<typeof sorted>} s @param {any} head the map header @returns {string} */
function skipList(s, head) {
  const row = (/** @type {Folder} */ x, why = '') => ({ text: `  ${brief(x.dir, 150)} — ${x.gone ? 'папки нет на диске' : count(x)}${why ? `, ${why}` : ''}`, file: '', maybe: false });
  const rows = (/** @type {Folder[]} */ l) => [...l].sort((a, b) => b.files - a.files).map((x) => row(x));
  const sk = head.skipped || {};
  const size = (/** @type {any} */ l) => (Array.isArray(l) ? l.length : 0);
  const mini = (Array.isArray(sk.minified) ? sk.minified : []).filter((/** @type {any} */ f) => /\.css$/i.test(String(f))).length;
  const single = [[s.left.built + size(sk.minified) - mini, '*.min.js, *.umd.js, *.bundle.js'], [mini, '*.min.css'], [s.files.filter((r) => r.packed).length, 'сжатые стили (CSS)'], [size(sk.big), 'больше 1 МБ'], [size(sk.links), 'ссылки'], [size(sk.failed), 'не удалось разобрать'], [size(sk.slow), 'разбираются слишком долго']]
    .filter(([n]) => n).map(([n, name]) => row({ dir: String(name), files: Number(n) }));
  const places = [
    { head: 'не входят в карту кода по списку .kermach/codemap.json:', file: '', rows: rows(s.left.list) },
    { head: 'похоже на лишнее, сейчас в поиске; решает человек или главная сессия:', file: '', rows: s.propose().map((c) => row(c, c.twin ? c.why.replace(c.twin, brief(c.twin)) : c.why)) },
    { head: 'чужие библиотеки, их программа не берёт никогда:', file: '', rows: rows(s.left.vendor) },
    { head: 'отдельные файлы не в карте:', file: '', rows: single },
  ].filter((p) => p.rows.length);
  const other = unparsed(s.other);
  const sheets = leftFiles(s.sheets);
  const pages = leftFiles(s.pages, PAGES_LEFT);
  const scripts = inlined(s.files);
  const slow = slowLine(s.slow);
  const closing = [
    ...(s.list.error ? [clip(s.list.error)] : []),
    ...(slow ? [slow] : []),
    ...(sheets ? [sheets] : []),
    ...(pages ? [pages] : []),
    ...(scripts ? [clip(scripts)] : []),
    ...(other ? [other] : []),
    ...(s.old ? [OLD] : []),
    ...(s.back.length ? [waiting(s.back)] : []),
    ...(s.list.keep.length ? [clip(`оставлены в поиске, их программа не предлагает: ${s.list.keep.map((d) => brief(d)).join(', ')}`)] : []),
    'не брать в карту — kermach code skip ПАПКА; вернуть или оставить в поиске — kermach code keep ПАПКА',
  ];
  const { lines, shown, total } = fit(places.length || s.old ? [] : [`${other || scripts ? '' : 'в карте весь код проекта: '}лишних папок программа не видит`], places, closing);
  return `${[...lines, `показано ${shown} из ${total}${shown < total ? ', сначала самые большие' : ''}`, ...closing].join('\n')}\n`;
}

/** The command that finds a name of CSS: # starts a comment in a shell, a dash is taken for a key. @param {string} name */
const findAs = (name) => `kermach code find ${name.startsWith('-') ? '-- ' : ''}"${name}"`;

/**
 * One line about a name that style sheets and pages have too, for an answer about the code: the place and how to ask for the rest; '' when there is nothing to say.
 * The command stands before the other signs of the name: a long line is cut at the end.
 * @param {any[]} rules from css.find, the closest first, then the places from html.find @param {string} here the folder they are in
 */
function besides(rules, here) {
  if (!rules.length) return '';
  const names = [...new Set(rules.map((s) => s.name))];
  const [first, ...more] = names.map((name) => { const s = rules.find((x) => x.name === name); return { name: clip(name, 60), at: `${brief(s.file)}:${s.start}` }; });
  return clip(`в ${require('./html.js').kinds(rules.map((s) => s.file))}${here} есть ${first.name} (${first.at}) — спросите со знаком: ${findAs(first.name)}${more.length ? `; ещё ${more.map((x) => `${x.name} (${x.at})`).join(', ')}` : ''}`);
}

/**
 * What is missing in an answer about a class or an id that has only its rules or only its places in HTML. It never says that a name is not used:
 * the map does not see what scripts and templates put.
 * @param {string} asked @param {{ rules: any[], uses: any[], styles: any[], stands: any[], parts: any[] }} got everything of the name, and what is in the folder of --in;
 * parts are the places with a text of a template right beside the name @param {string} dir
 */
function halves(asked, { rules, uses, styles, stands, parts }, dir) {
  const first = (/** @type {any[]} */ l) => `${brief(l[0].file, 100)}:${l[0].start}`;
  // Any sign that grep, rg or the shell may read in its own way is a dot: w-[100px]. A dash is one at the start: there it is a key.
  const bare = require('./css.js').unescape(asked).replace(/^[.#]/, '').replace(/^-|[^\p{L}\p{N}_-]/gu, '.');
  /** @type {string[]} */
  const out = [];
  if (!uses.length) out.push(`в HTML «${asked}» не найдено, но это не ответ «не нужно»: имя может ставить скрипт, шаблон, PHP или JSX — проверьте grep "${bare}"`);
  else if (!stands.length && styles.length) out.push(`в HTML вне папки ${dir}: мест ${uses.length}, первое ${first(uses)}`);
  if (parts.length) out.push(`в HTML есть ещё места, где к «${asked}» вплотную стоит шаблон: ${parts.length}, первое ${first(parts)} — в счёт не вошли, там может быть и другое имя`);
  if (stands.length && !rules.length) out.push(`правила CSS для «${asked}» в карте нет: оно может быть в Sass, Less, в стилях не из карты или на другом сайте`);
  else if (stands.length && !styles.length) out.push(`правила CSS вне папки ${dir}: ${rules.length}, первое ${first(rules)}`);
  return out.map((l) => clip(l));
}

/** The line for a map of a version that did not write down what it left out. */
const OLD = 'карту собрала прежняя версия Kermach: папки чужих библиотек и файлы других языков в неё не вошли, а какие — не записано, ищите в них grep. Kermach обновит карту сам, пока открыто окно проекта';

/** The line about folders taken off the list: the map does not have their files yet. @param {Folder[]} back */
const waiting = (back) => folders('ещё не в карте кода: ', back, ' — вернули в поиск, Kermach добавит сам, пока открыто окно проекта');

/**
 * kermach code skip and keep with folders: change the list.
 * @param {'skip' | 'keep'} cmd @param {string[]} dirs @param {string} root @param {ReturnType<typeof sorted>} s @param {From} from @returns {string}
 */
function decide(cmd, dirs, root, s, from) {
  const skips = require('./skip.js');
  const { list } = s;
  if (list.error) die(`code ${cmd}: ${clip(list.error)}. Исправьте файл или удалите его, список не менял`, 1);
  const known = [...list.skip, ...list.keep];
  /** @type {string[]} */
  const got = [];
  /** Why a folder cannot be returned to the search; '' means it can. @param {import('./skip').List} list @param {string} dir */
  const held = (list, dir) => {
    const over = cmd === 'keep' && list.skip.find((d) => d !== dir && under(dir, d));
    return over ? `${clip(dir, 100)} лежит внутри папки ${clip(over, 100)}, а она не входит в карту целиком. Верните её: kermach code keep ${clip(over, 100)}` : '';
  };
  for (const x of dirs) {
    // A folder of the list may be gone from the disk: it is known by its name.
    const listed = cmd === 'keep' && known.find((d) => fold(d) === fold(skips.folder(x)));
    const dir = listed || folderOf(root, x, from);
    const name = clip(dir, 100);
    // The map does not follow links: the list would get the folder behind the link, which nobody named, and that may be the product itself.
    const link = listed ? '' : skips.linkIn(root, skips.folder(path.relative(root, fullOf(root, x, from))));
    if (link) die(`code ${cmd}: ${clip(x, 100)} — путь через ссылку ${clip(link, 100)}, он ведёт в ${name || 'папку проекта'}. По ссылкам карта не ходит: назовите настоящий путь папки`, 1);
    if (!dir) die(`code ${cmd}: ${clip(x, 100)} — это вся папка проекта, нужна папка внутри неё`, 1);
    const lib = s.left.vendor.find((v) => under(dir, v.dir));
    if (lib) die(`code ${cmd}: ${name} — чужие библиотеки, программа не берёт их в карту никогда`, 1);
    const no = held(list, dir);
    if (no) die(`code keep: ${no}`, 1);
    got.push(dir);
  }
  const without = (/** @type {string[]} */ l) => l.filter((d) => !got.some((g) => under(d, g)));
  // The list is taken from the disk again: another command may have changed it by now.
  const next = (/** @type {import('./skip').List} */ now) => {
    const no = got.map((d) => held(now, d)).find(Boolean);
    if (no) throw new Error(no);
    return cmd === 'skip'
      ? { ...now, skip: skips.outer([...now.skip, ...got]), keep: without(now.keep) }
      : { ...now, skip: without(now.skip), keep: skips.outer([...now.keep, ...got]) };
  };
  try { skips.change(root, next); } catch (e) { die(`code ${cmd}: список не записан: ${clip(String(e && /** @type {any} */ (e).message || e))}`, 1); }
  const names = clip(got.map((d) => brief(d)).join(', '), 200);
  return `${cmd === 'skip' ? `не в карте кода и не в поиске: ${names}` : `в поиске: ${names}`}
список — ${skips.NAME}; карту Kermach обновит сам, пока открыто окно проекта
${cmd === 'skip' ? 'вернуть — kermach code keep ПАПКА' : 'убрать — kermach code skip ПАПКА'}\n`;
}

/** @param {string[]} argv arguments after "code" @param {From} from @param {Said} said the answer is written here */
function reply(argv, from, said) {
  const cmd = argv[0];
  const help = () => { said.out = `${HELP}\n`; };
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') return help();
  if (!CMDS.includes(cmd)) die(`нет такой команды: code ${cmd}. Есть: ${CMDS.join(', ')}. Справка — kermach code --help`, 1);
  const keys = keysOf(argv.slice(1));
  if (keys.help) return help();
  const q = keys.words.join(' ').trim();
  const deciding = cmd === 'skip' || cmd === 'keep';
  if (deciding) {
    if (keys.dir !== null || keys.short || keys.count) die(`code ${cmd}: ключи --in, --short и --count — только у команд поиска`, 1);
    if (cmd === 'keep' && !q) die('code keep: нужна папка, например kermach code keep build', 1);
    const who = q && called(from);
    if (who) die(`code ${cmd}: нет доступа — команду вызвал ${who}. Какие папки не искать, решает человек или главная сессия`, 5);
  } else if (cmd === 'top') {
    if (q) die(`code top: слов запроса у этой команды нет, а здесь «${clip(q, 60)}». Одна папка — --in ПАПКА`, 1);
  } else if (!q) die(`code ${cmd}: нужно ${cmd === 'words' || cmd === 'meaning' ? 'слово или фраза в кавычках' : 'имя: функция, класс или метод'}. Справка — kermach code --help`, 1);
  const t0 = performance.now();
  const where = locate(from);
  if (!where.file) die(`карты кода нет: ни в ${from.cwd()}, ни выше нет .kermach\\codemap\\map.jsonl. Карту строит Kermach, пока открыто окно проекта с папкой .kermach. Пока — ищите grep по файлам.`, 3);
  const cm = require('./index.js');
  const css = require('./css.js');
  const html = require('./html.js');
  const map = cm.readMap(where.file);
  if (!map) die(`карта ${where.file} старой версии или недостроена — Kermach пересоберёт её сам, пока открыто окно проекта. Пока — ищите grep по файлам.`, 3);
  const root = where.project || map.head.root;
  const sort = sorted(map, root);
  if (deciding) { said.out = q ? decide(cmd, keys.words, root, sort, from) : skipList(sort, map.head); return; }
  // Links and "maybe" are decided by the map without the folders left out, as in a map built by the same list.
  map.files = sort.files;
  const dir = keys.dir === null ? '' : folderOf(root, keys.dir, from);
  const prefix = dir && fold(`${dir}/`);
  /** Is the file in the folder of --in. The map stays whole: links and "maybe" are decided by all declarations. @param {string} file */
  const inDir = (file) => fold(file).startsWith(prefix);
  /** @type {any[]} */
  const inMap = map.files.filter((/** @type {any} */ r) => inDir(r.file));
  const inCode = inMap.filter((r) => !html.isWeb(r));
  /** Style sheets and pages. */
  const inWeb = inMap.filter((r) => html.isWeb(r) && !r.packed);
  const shownDir = clip(dir, 100);
  const here = dir ? ` в папке ${shownDir}` : '';
  /** The folder of --in is inside a folder left out, or the other way round. @param {string} d */
  const near = (d) => !dir || under(d, dir) || under(dir, d);
  const outOf = [...sort.left.list, ...sort.left.vendor].filter((x) => !x.gone && near(x.dir));
  const back = sort.back.filter((x) => near(x.dir));
  // A person or the main session decides, so a card agent is not asked; one folder or a bare count is not the place to ask either.
  const extra = dir || keys.count || called(from) ? [] : sort.propose();
  const other = unparsed(dir ? sort.other.filter(([d]) => under(d, dir)) : sort.other);
  // A project of very many folders has its counts summed into parent folders: a folder inside such a sum has no number of its own.
  const unsure = dir ? uncounted(dir, sort.other.filter(([d, , , below]) => below && (!d || (under(dir, d) && fold(d) !== fold(dir))))) : '';
  const sheets = leftFiles(sort.sheets.filter((x) => inDir(x.file)));
  const pages = leftFiles(sort.pages.filter((x) => inDir(x.file)), PAGES_LEFT);
  const slow = slowLine(sort.slow.filter(inDir));
  // The words look into the text of pages, and a name with the sign of CSS is not one of a function.
  const scripts = cmd === 'words' || cmd === 'meaning' || (q && css.isSigned(q)) ? '' : inlined(inMap);
  /** Lines after the counter: what the search did not look into. */
  const closing = [
    ...(outOf.length ? [folders('не в карте кода (ищите там grep): ', outOf)] : []),
    ...(slow ? [slow] : []),
    ...(sheets ? [sheets] : []),
    ...(pages ? [pages] : []),
    ...(scripts ? [clip(scripts)] : []),
    ...(other ? [other] : []),
    ...(unsure ? [unsure] : []),
    ...(sort.old ? [OLD] : []),
    ...(back.length ? [waiting(back)] : []),
    ...(extra.length ? [folders('похоже на пробы, копии или сборки: ', extra, ' — решает человек или главная сессия: kermach code skip')] : []),
    ...(sort.list.error ? [clip(sort.list.error)] : []),
  ];
  /** Lines before the places: what the answer is. @type {string[]} */
  const notes = [];
  /** How to read the places: not needed when only the count is asked. @type {string[]} */
  const about = [];
  /** @type {Place[]} */
  const places = [];
  /** Two calls on one line give the same text: that is one row. @param {any[]} list @param {(x: any) => string} fmt @param {(x: any) => string} fileOf @returns {Row[]} */
  const rowsOf = (list, fmt, fileOf) => [...new Map(list.map((x) => { const text = fmt(x); return [text, { text, file: fileOf(x), maybe: !!x.maybe }]; })).values()];
  /** A list without a header of its own. @param {any[]} list @param {(x: any) => string} fmt @param {(x: any) => string} fileOf */
  const show = (list, fmt, fileOf) => { places.push({ head: '', file: '', rows: rowsOf(list, fmt, fileOf) }); };
  /** A declaration as a place; --short leaves the file and its first line. @param {any} s */
  const spot = (s) => (keys.short ? `${s.file}:${s.start}` : line(s));
  const asked = clip(q, 100);
  /** How many declarations of the name are outside the folder, and whether one inside was answered about. */
  let outside = 0;
  /** The same in words, when some of it stands in HTML. */
  let away = '';
  let inPages = false;
  let declared = false;
  /** ' в коде' when only the code of the folder has no such name, and its styles or pages do. */
  let ofCode = '';
  /** What an empty list means, when there is one. */
  let empty = '';
  /** Callers and calls of a name with the sign of CSS: the map cannot tell. */
  let styled = false;
  /** Calls that top could not count: each fits several declarations. */
  let several = 0;
  /** The line of top about imports by a path alias: the map does not follow them. */
  let aliased = '';
  if (cmd === 'words' || cmd === 'meaning') {
    const { words, hits, missing: lost } = byWords(map, root, q);
    if (cmd === 'meaning') notes.push('по смыслу поиск пока не подключён — искал по словам запроса');
    // The "by meaning" log (t842): what was asked and how much was found, the counter in Roadmap. A query without words is also "not found"; a weak answer (t952) too.
    const ask = (/** @type {any[]} */ found, weak = false) => { if (cmd !== 'meaning') return;
      // The log was not written (t981): the search went through, the answer and code are the same; a line goes to stderr so stdout stays a list of places.
      const err = require('./asked.js').record(where.file, q, found.length, found.slice(0, 3).map((h) => `${h.file}:${h.at || h.s.start}`), weak, root);
      if (err) said.err += `kermach: запрос не записан для счётчика «Роадмапа»: ${err.replace(UNSAFE, '')}\n`; };
    if (!words.length) { ask([]); die(`code ${cmd}: в запросе нет слов для поиска — нужны слова из кода (имя, строка) или русские слова от 4 букв`, 1); }
    // Half of the words or more: otherwise one common word (data, text) would be enough for "by words".
    const need = Math.max(1, Math.ceil(words.length / 2));
    const enough = (/** @type {any} */ h) => h.n >= need && inDir(h.file);
    let found = hits.filter(enough);
    let missing = lost;
    // Places in the code are the answer, as without style sheets and pages; the ones there are one line, or the whole answer when the code has none.
    if (inWeb.length) {
      const own = byWords(map, root, q, true);
      const styles = own.hits.filter(enough);
      if (!found.length) { found = styles; missing = own.missing; }
      else if (styles.length) closing.unshift(clip(`в ${html.kinds(styles.map((h) => h.file))} мест по этим словам ${styles.length}, первые: ${styles.slice(0, 3).map((h) => `${brief(h.file)}:${h.s.name ? h.s.start : h.at}${h.s.name ? ` ${clip(h.s.name, 40)}` : ''}`).join(', ')}`));
    }
    const weak = cmd === 'meaning' && found.length > 0 && weakOf(words, missing, found);
    ask(found, weak);
    // Places are not hidden for a weak answer: the rule errs in 1 of 21 (t944): the agent decides itself but knows the answer is most likely not about that.
    if (weak) notes.push(`слабый ответ: ${missing.length ? `в коде нет слов «${clip(missing.join('», «'), 100)}»` : `у лучшего места совпало слов ${found[0].n} из ${words.length}${found[0].talk ? ', и только в комментариях' : ''}${latinOff(words, found[0]).length ? `, нет «${clip(latinOff(words, found[0]).join('», «'), 100)}»` : ''}`} — скорее всего, это не то; ищите grep по файлам или другими словами`);
    // A declaration's best line is where there are the most query words (the 'term:write' handler inside a big register is line 1269).
    const full = (/** @type {any} */ h) => `${h.s.kind === 'строки' ? `${h.file}:${h.at} строки (вне функций)` : line(h.s)} (слов ${h.n} из ${words.length})${h.at ? `${h.s.kind === 'строки' ? ' —' : ` — :${h.at}`} ${h.text}` : ''}`;
    if (found.length) show(found, keys.short ? (h) => `${h.file}:${h.at || h.s.start}` : full, (h) => h.file);
  } else if (cmd === 'top') {
    const got = require('./links.js').index(map).top(inDir);
    several = got.several;
    places.push(...usedPlaces(got, inDir, keys.short));
    about.push(`к чему чаще всего обращаются другие файлы${keys.short ? '' : ': «из файлов» — сколько их, «мест» — сколько в них таких строк'}; обращения внутри своего файла не считаются`);
    // Exact rows go first, so with enough of them there is no other row in the answer.
    const rows = places.flatMap((p) => p.rows);
    if (rows.some((r) => r.maybe) && rows.filter((r) => !r.maybe).length < MAX_ROWS) about.push('«возможно» — связь только по имени: такие места идут после точных');
    else if (places.some((p) => p.rows.slice(0, MAX_ROWS).some((r) => / возможно$/.test(r.text)))) about.push('«возможно» — связь только по имени: на порядок списка она не влияет');
    const files = louder(got.files.filter((x) => inDir(x.file)), (x) => brief(x.file, 50));
    const symbols = louder(got.symbols.filter((x) => inDir(x.s.file)), (x) => `${brief(x.s.file, 30)}:${x.s.start} ${brief(x.s.q, 22)}`);
    if (files) about.push(`по имени, зато из большего числа файлов, чем первый файл в списке: ${files}`);
    if (symbols) about.push(`по имени, зато из большего числа файлов, чем первая функция в списке: ${symbols}`);
    if (several) about.push(`не посчитаны вызовы, каждый из которых подходит по имени сразу к нескольким объявлениям: ${several}`);
    const aliases = require('./aliases.js').count(map.files, root);
    if (aliases) aliased = `импортов через псевдоним пути не посчитано: ${aliases} — куда они ведут, по карте не видно`;
    if (aliased) about.push(aliased);
  } else {
    const links = require('./links.js');
    const ix = links.index(map);
    const named = ix.find(q);
    // For callers the folder is about the places of the calls, for find and calls about the declarations themselves.
    const syms = cmd === 'callers' ? named : named.filter((s) => inDir(s.file));
    // With the sign of CSS a name is asked about in both: #open is also a private method of JS. Without it the code goes first: the map does not keep
    // parameters, fields and variables inside functions, so a name that is not declared is looked for in the lines of the code before the rules.
    const signed = css.isSigned(q);
    const rules = css.find(map.files, q);
    const styles = cmd === 'find' ? rules.filter((s) => inDir(s.file)) : [];
    const uses = html.find(map.files, q);
    const stands = cmd === 'find' ? uses.filter((s) => inDir(s.file)) : [];
    const web = [...styles, ...stands];
    const lines = cmd === 'find' && !syms.length ? byText({ files: inCode }, root, q, signed && web.length > 0) : [];
    /** The rules and the places in HTML are the answer, or a part of it. */
    const byWeb = web.length > 0 && (signed || (!named.length && !lines.length));
    if (!signed && !byWeb && !syms.length) {
      // A name declared in the code outside the folder: only the styles and pages of this folder have to do with the question.
      const hint = besides(web.length || named.length ? web : [...rules, ...uses], web.length ? here : '');
      if (hint) { ofCode = ' в коде'; closing.unshift(hint); }
    }
    const paged = map.files.some(html.isPage);
    /** A variable has no places in HTML. */
    const ofPages = signed ? /^[.#]/.test(q) : byWeb && web.some((s) => /^[.#]/.test(s.name));
    if (cmd === 'find' && paged && ofPages && !syms.length) closing.unshift(...halves(asked, { rules, uses, styles, stands, parts: html.find(map.files, q, 'parts').filter((s) => inDir(s.file)) }, shownDir));
    styled = signed && cmd !== 'find' && !named.length && rules.length + uses.length > 0;
    outside = named.length - syms.length + (signed && cmd === 'find' ? rules.length + uses.length - web.length : 0);
    if (signed && uses.length > stands.length) away = [rules.length > styles.length ? `правил CSS ${rules.length - styles.length}` : '', `мест в HTML ${uses.length - stands.length}`].filter(Boolean).join(', ');
    declared = cmd === 'callers' && syms.length > 0;
    const several = named.length > 1;
    /** Lines with the name, not its declarations. @param {any} x */
    const quote = (x) => (keys.short ? `${x.file}:${x.line}` : `${x.file}:${x.line}  ${x.text}`);
    if (byWeb) {
      inPages = stands.length > 0;
      const rule = (/** @type {any} */ s) => { const more = keys.short ? '' : css.detail(s); return `${spot(s)}${more ? ` — ${more}` : ''}`; };
      // What the code has of this name: its own declarations or the lines where it stands.
      const code = syms.length ? rowsOf(syms, spot, (s) => s.file)
        : rowsOf(lines, quote, (x) => x.file).map((r) => ({ ...r, maybe: true }));
      const own = rowsOf(styles, rule, (s) => s.file);
      // Of many places only the first ones are shown, so only their lines are read.
      const shown = stands.length + own.length > MAX_ROWS ? html.spread(stands) : stands;
      const tag = (/** @type {any} */ s, /** @type {number} */ i) => {
        const got = keys.short || i >= MAX_ROWS ? null : linesOf(path.join(root, s.file));
        const text = got ? html.excerpt(got.lines[s.start - 1] || '', s.name) : '';
        return { file: s.file, text: `${spot(s)}${text ? ` — ${text}` : ''}` };
      };
      const inHtml = rowsOf(shown.map(tag), (x) => x.text, (x) => x.file);
      const groups = [
        { head: `== объявлено в стилях (CSS) — всего ${own.length}`, file: '', rows: own },
        { head: `== стоит в HTML — всего ${inHtml.length}, файлов ${new Set(stands.map((s) => s.file)).size}`, file: '', rows: inHtml },
        { head: `== ${syms.length ? 'объявлено в коде' : 'строки с этим именем в коде'} — всего ${code.length}`, file: '', rows: code },
      ].filter((g) => g.rows.length);
      places.push(...groups.map((g) => ({ ...g, head: groups.length > 1 ? g.head : '' })));
    } else if (cmd === 'find' && syms.length) show(syms, spot, (s) => s.file);
    else if (cmd === 'find') {
      let list = lines;
      // Lines of style sheets and pages are for a name that is declared nowhere: animations, fonts, values, functions of scripts inside pages.
      const more = named.length || web.length ? [] : byText({ files: inWeb }, root, q, true);
      /** What the map keeps of CSS is said when the lines are from there: an answer about the code is the same as without styles. */
      const kept = lines.length ? '' : `, а из CSS — классы, идентификаторы и переменные${paged ? ', из HTML — классы и идентификаторы' : ''}`;
      if (!list.length) list = more;
      else if (more.length) closing.unshift(clip(`в ${html.kinds(more.map((x) => x.file))} строк с этим именем ${more.length}, первая: ${brief(more[0].file, 150)}:${more[0].line}`));
      if (list.length) {
        const no = outside ? `${ofCode}${here} нет (вне неё: ${away || outside})` : `${ofCode || ' в карте'} нет (карта хранит функции, классы, методы и переменные верхнего уровня${kept})`;
        notes.push(`объявления «${asked}»${no} — строки с этим именем${here}, где объявляют, первыми:`);
        show(list, quote, (x) => x.file);
      }
    }
    else if (syms.length && several) about.push(`«${asked}» объявлено ${named.length} раз — ${dir ? `в ответе то, что относится к папке ${shownDir}` : 'ответ по каждому'}; одно — уточните: Класс.метод`);
    /** What an empty list means: said once, however many declarations have one. */
    const nothing = cmd === 'callers' ? `${dir ? `в папке ${shownDir} ` : ''}никто не вызывает (по карте; строкой-колбэком, через eval или из другого языка — не видно)` : 'ничего из кода проекта не вызывает';
    /** @param {any} s @param {any[]} list @param {(x: any) => string} fmt @param {(x: any) => string} fileOf */
    const place = (s, list, fmt, fileOf) => {
      if (!list.length) empty = nothing;
      const rows = rowsOf(list, fmt, fileOf);
      // A long path is cut before the count is added, so the count is never lost.
      places.push({ head: several ? `== ${clip(spot(s), LINE_CHARS - 30)} — всего ${rows.length}` : '', file: s.file, rows });
    };
    const pad = several ? '  ' : '';
    for (const s of cmd === 'find' ? [] : syms) {
      if (cmd === 'callers') {
        const list = ix.callers(s).filter((c) => inDir(c.file));
        // Of many declarations, one outside the folder that nobody calls from it has nothing to do with the folder.
        if (several && !list.length && !inDir(s.file)) continue;
        place(s, list, (c) => `${pad}${c.file}:${c.line}${keys.short ? '' : ` ${c.from ? `${c.from.kind} ${c.from.q}` : '(вне функций)'}${c.kind === 'n' ? ' new' : c.kind === 'r' ? ' значением' : ''}`}${c.maybe ? ' возможно' : ''}`, (c) => c.file);
      } else {
        // Exact ones first; for "maybe" with many candidates only the name and the count: a list of same-name items is noise (x.close() has 11 close).
        const list = ix.callees(s).sort((a, b) => Number(a.maybe) - Number(b.maybe) || a.line - b.line);
        const to = (/** @type {any} */ c) => (c.maybe && c.to.length > 2 ? (keys.short ? '?' : `${c.name}: по имени, кандидатов ${c.to.length}`) : c.to.map(spot).join('; '));
        place(s, list, (c) => `${pad}${s.file}:${c.line} → ${to(c)}${c.maybe ? ' возможно' : ''}`, () => s.file);
      }
    }
    if (declared && !places.length) empty = nothing;
    if (places.reduce((a, p) => a + p.rows.length, 0) > different(places)) about.push('вызов «возможно» подходит сразу к нескольким объявлениям: в счёт «всего» он входит у каждого, но показан один раз, и в «показано N из M» тоже посчитан один раз');
    if (empty) about.push(several && places.length ? `«всего 0» — ${empty}` : `  ${empty}`);
  }
  const tally = (/** @type {number} */ total) => `показано 0 из ${total} (только счёт)`;
  /** The files the command looks at: there are no calls in style sheets, and the ones in pages are not read. */
  const looked = cmd === 'callers' || cmd === 'calls' || cmd === 'top' ? inCode : inMap;
  const noFiles = !!dir && !looked.length;
  if (noFiles || (!places.length && !declared)) {
    const whole = outOf.find((x) => under(dir, x.dir));
    const none = noFiles && whole ? `папка ${shownDir} не входит в карту кода: ${sort.left.vendor.includes(whole) ? 'это чужие библиотеки' : 'она в списке .kermach/codemap.json'}`
      : styled ? `«${asked}» — это имя из CSS: где объявлено${map.files.some(html.isPage) ? ' и где стоит в HTML' : ''} — ${findAs(asked)}; какой скрипт им пользуется, карта не знает — ищите grep по файлам`
      : noFiles ? `в папке ${shownDir} нет файлов ${inMap.length ? `кода, только ${html.kinds(inMap.map((r) => r.file)).replace('стилях', 'стили')}` : 'из карты кода'} — ищите grep по файлам`
      : several ? `${dir ? `к папке ${shownDir}` : 'из одного файла в другой'} точных обращений нет, но есть вызовы, каждый из которых подходит по имени сразу к нескольким объявлениям: ${several}. К какому из них — по карте не видно`
      : cmd === 'top' ? `${dir ? `к папке ${shownDir} другие файлы не обращаются` : 'файлы не обращаются друг к другу'} (по карте, файлов в ней ${map.files.filter((/** @type {any} */ r) => !html.isWeb(r)).length})`
      : outside ? `в папке ${shownDir} ${away ? '' : 'объявления '}«${asked}»${ofCode} нет (вне неё: ${away || outside}) — уберите --in или назовите другую папку`
      : `ничего не нашлось по «${asked}»${here} в карте (${looked.length} файлов). ${cmd === 'find' ? 'Не знаете точного имени — kermach code words "слова"' : 'Ищите grep по файлам'}`;
    said.out = `${[...notes, none, ...(aliased && !noFiles ? [aliased] : []), keys.count ? tally(0) : counter(0, 0), ...closing].map((l) => clip(l)).join('\n')}\n`;
    said.status = 6;
    return;
  }
  if (keys.count) {
    const total = different(places);
    said.out = `${[...notes, ...(!total && empty ? [empty] : []), tally(total), ...closing].map((l) => clip(l)).join('\n')}\n`;
    return;
  }
  const { lines: out, shown, total, files } = fit([...notes, ...about], places, closing);
  out.push(cmd === 'top' ? `показано ${shown} из ${total}${shown < total ? `, сначала те, к которым обращаются чаще${dir ? '' : '; одна папка — --in ПАПКА'}` : ''}` : counter(shown, total, inPages), ...closing);
  const moved = changed(map, root, files.filter(Boolean));
  if (moved.length) out.push(clip(`изменены после сборки карты (строки могли сдвинуться): ${moved.slice(0, 5).join(', ')}${moved.length > 5 ? ` и ещё ${moved.length - 5}` : ''}`));
  out.push(`карта от ${String(map.head.built).slice(0, 16).replace('T', ' ')} UTC, ${Math.round(performance.now() - t0)} мс`);
  said.out = `${out.join('\n').replace(UNSAFE, '')}\n`;
}

/** The answer to a command, not printed: for a caller in the same process. @param {string[]} argv arguments after "code" @param {From} from @returns {Said} */
function answer(argv, from) {
  const said = { status: 0, out: '', err: '' };
  try { reply(argv, from, said); } catch (e) {
    if (!(e instanceof Stop)) throw e;
    said.err += `kermach: ${e.message.replace(UNSAFE, '')}\n`;
    said.status = e.status;
  }
  return said;
}

/** @param {string[]} argv arguments after "code" */
function main(argv) {
  const { status, out, err } = answer(argv, process);
  if (err) process.stderr.write(err);
  if (out) process.stdout.write(out);
  if (status) process.exit(status);
}

module.exports = { main, answer, wordsOf, byWords, weakOf, HELP };
