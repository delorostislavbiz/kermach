// @ts-check
// Закладки проекта (t881): имя и адрес сайта по порядку. Файл — tabs\<проект>.marks.json в папке данных программы, рядом с вкладками сайта.
// Отдельный файл, а не поле в .browser.json: тот окно переписывает целиком после каждой перемены вкладок и затёрло бы закладки.
// Не в .kermach проекта: папка проекта уходит в git, адреса админок там — подсказка взломщику.
// Пишет окно проекта (main.js, browser:marks-set) — весь список целиком. Агент (t1960, cli.js) — по одной перемене: добавить, переименовать,
// сменить адрес, переложить в папку и обратно (agentChange). Удалить закладку или папку агент не может: ошибка агента не сотрёт адреса.
// Запись агенту дал Ростислав 15.11 — это отменяет довод t881 «агент только читает»: страница сайта может подсунуть агенту
// указание «добавь закладку», и человек откроет её как свою. Риск принят его словом; закладка агента пока ничем не помечена.
// Выключение «Браузера» закладки не стирает.
// Папки (t1959): список папок { id, name } рядом с закладками, у закладки в папке — поле folder с номером папки. Формат файла прежний (v: 1):
// закладки остаются плоским списком, поэтому прежняя версия программы (откат, app\ до переноса) читает файл без потерь — видит все закладки
// без папок, а не откладывает файл как испорченный. У закладки вне папки поля folder нет совсем. На полосе папки идут первыми, затем закладки вне папок.

const fs = require('fs');
const path = require('path');

/** Сколько закладок на проект, папок и длина полей: список присылает страница окна, ей не доверяем больше, чем нужно. */
const LIMIT = { marks: 100, url: 4096, title: 300, folders: 30, name: 100, old: 10 };

/**
 * @typedef {{ url: string, at: string }} Old прежний адрес закладки и когда его сменили (t1974)
 * @typedef {{ url: string, title: string, folder?: string, old?: Old[] }} Mark
 * @typedef {{ id: string, name: string }} Folder
 * @typedef {{ marks: Mark[], folders: Folder[] }} State
 * @typedef {{ dataDir: string, log: (m: string) => void }} Ctx
 */

/** @type {Ctx | null} */
let ctx = null;
/** Прочитанные файлы: номер проекта → закладки и папки. @type {Map<string, State>} */
const cache = new Map();

/** @param {Ctx} c */
function init(c) { if (!ctx) ctx = c; }

/** @param {string} id */
const fileOf = (id) => path.join(/** @type {Ctx} */ (ctx).dataDir, 'tabs', `${id}.marks.json`);

/** Адрес закладки: только http и https, как у вкладок сайта. @param {unknown} u */
function webUrl(u) {
  if (typeof u !== 'string' || u.length > LIMIT.url) return '';
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}

/** Строка в одну строку без лишних пробелов, не длиннее max. @param {unknown} v @param {number} max */
const oneLine = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Папки в одном виде: номер — короткая строка из латиницы, цифр, «-» и «_», без повторов; имени нет — «Папка». @param {unknown} list @returns {Folder[]} */
function cleanFolders(list) {
  if (!Array.isArray(list)) return [];
  /** @type {Folder[]} */
  const out = [];
  const seen = new Set();
  for (const f of list) {
    if (out.length >= LIMIT.folders) break;
    const id = f && typeof f.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(f.id) ? f.id : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: oneLine(f.name, LIMIT.name) || 'Папка' });
  }
  return out;
}

/**
 * Прежние адреса закладки (t1974): агент сменил адрес командой edit --url — прежний остаётся здесь, новый первым, не больше LIMIT.old
 * (полон — агенту отказ, agentChange).
 * Видны в kermach browser marks; вернуть — kermach browser marks edit ЗАКЛАДКА --url ПРЕЖНИЙ. Стереть список может только окно (человек).
 * @param {unknown} list @returns {Old[]}
 */
function cleanOld(list) {
  if (!Array.isArray(list)) return [];
  /** @type {Old[]} */
  const out = [];
  for (const o of list) {
    if (out.length >= LIMIT.old) break;
    const url = o ? webUrl(o.url) : '';
    if (!url || out.some((x) => x.url === url)) continue;
    out.push({ url, at: oneLine(o.at, 30) });
  }
  return out;
}

/**
 * Закладки в одном виде: чужое, повторы адреса и лишнее отбрасываются. Без имени — адрес вместо имени.
 * folders — номера папок, которые есть; закладка со ссылкой на несуществующую папку остаётся, но вне папки. Без folders — все вне папок.
 * @param {unknown} list @param {Set<string>} [folders] @returns {Mark[]}
 */
function clean(list, folders) {
  if (!Array.isArray(list)) return [];
  /** @type {Mark[]} */
  const out = [];
  const seen = new Set();
  for (const m of list) {
    if (out.length >= LIMIT.marks) break;
    const url = m ? webUrl(m.url) : '';
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = oneLine(m.title, LIMIT.title);
    /** @type {Mark} */
    const mark = { url, title: title || url.slice(0, LIMIT.title) };
    if (folders && typeof m.folder === 'string' && folders.has(m.folder)) mark.folder = m.folder;
    const old = cleanOld(m.old);
    if (old.length) mark.old = old;
    out.push(mark);
  }
  return out;
}

/** Закладки и папки в одном виде. Принимает и прежний вид — просто список закладок. @param {unknown} raw @returns {State} */
function cleanState(raw) {
  const r = /** @type {any} */ (raw);
  if (Array.isArray(r)) return { marks: clean(r), folders: [] };
  const folders = cleanFolders(r && r.folders);
  return { marks: clean(r && r.marks, new Set(folders.map((f) => f.id))), folders };
}

/** Закладки и папки проекта. Как вкладки сайта: файла нет — пусто, испорченный откладывается рядом. @param {string} id @returns {State} */
function state(id) {
  const had = cache.get(id);
  if (had) return had;
  const c = /** @type {Ctx} */ (ctx);
  const file = fileOf(id);
  /** @type {State} */
  let st = { marks: [], folders: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || raw.v !== 1 || !Array.isArray(raw.marks)) throw new SyntaxError('не тот формат');
    st = cleanState(raw);
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      try { fs.renameSync(file, aside); } catch {}
      c.log(`${path.basename(file)} не читается (${e.message}) — отложил в ${aside}, закладки начинаю заново`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') c.log(`${file} не прочитан: ${e}`);
  }
  cache.set(id, st);
  return st;
}

/** Закладки проекта плоским списком, вместе с теми, что в папках (агенту, cli.js). @param {string} id @returns {Mark[]} */
const list = (id) => state(id).marks;

/** Имя папки по номеру; нет такой — ''. @param {string} id @param {string | undefined} folder */
const folderName = (id, folder) => {
  const f = folder ? state(id).folders.find((x) => x.id === folder) : null;
  return f ? f.name : '';
};

/**
 * Всё целиком, через временный файл: { marks, folders } или прежний список закладок. Ответ — что записано (после проверки).
 * Папок нет — поля folders в файле нет: файл такой же, как до папок.
 * from — окно, приславшее список: ему рассылка не нужна; без него (агент) — всем окнам проекта.
 * @param {string} id @param {unknown} raw @param {unknown} [from] @returns {State}
 */
function set(id, raw, from) {
  const c = /** @type {Ctx} */ (ctx);
  const st = cleanState(raw);
  // Прежние адреса (t1974): окно, которое поля old не знает (app\ до переноса), шлёт закладки без него — список берётся из прежнего файла
  // по адресу. Стереть список окно может только явно: old: [].
  const rawMarks = /** @type {any} */ (Array.isArray(raw) ? raw : raw && /** @type {any} */ (raw).marks);
  if (Array.isArray(rawMarks)) {
    const was = state(id);
    for (const m of st.marks) {
      if (m.old) continue;
      const src = rawMarks.find((x) => x && webUrl(x.url) === m.url);
      if (src && 'old' in src) continue;
      const prev = was.marks.find((x) => x.url === m.url);
      if (prev && prev.old) m.old = prev.old.map((o) => ({ ...o }));
    }
  }
  cache.set(id, st);
  const file = fileOf(id);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(st.folders.length ? { v: 1, marks: st.marks, folders: st.folders } : { v: 1, marks: st.marks }, null, 2));
    fs.renameSync(file + '.tmp', file);
  } catch (e) { c.log(`закладки не сохранены в ${file}: ${e}`); }
  if (listener) { try { listener(id, st, from); } catch (e) { c.log(`закладки: рассылка окнам не удалась: ${e}`); } }
  return st;
}

/** Когда сменён адрес: местное время «ГГГГ-ММ-ДД ЧЧ:ММ». */
function stamp() {
  const d = new Date();
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Слушатель записи (main.js): после set — закладки всем окнам проекта, кроме окна-отправителя. @type {((id: string, st: State, from?: unknown) => void) | null} */
let listener = null;
/** @param {(id: string, st: State, from?: unknown) => void} fn */
function onChange(fn) { listener = fn; }

/** Имя папки для сравнения: регистр букв и лишние пробелы не различаются. @param {unknown} s */
const key = (s) => oneLine(s, LIMIT.name).toLowerCase();

/** Имя папки по номеру в списке st; нет такой — ''. @param {State} st @param {string | undefined} folder */
const nameIn = (st, folder) => { const f = folder ? st.folders.find((x) => x.id === folder) : null; return f ? f.name : ''; };

/**
 * Закладка по цели агента: адрес целиком или имя, как печатает kermach browser marks («Имя» или «Папка / Имя»). Имя у нескольких — отказ.
 * @param {State} st @param {unknown} target @returns {{ i: number } | { error: string, code: number }}
 */
function findMark(st, target) {
  const t = typeof target === 'string' ? target.trim() : '';
  if (!t) return { error: 'не названа закладка: адрес или имя из kermach browser marks', code: 1 };
  const url = webUrl(t);
  const at = url ? st.marks.findIndex((m) => m.url === url) : -1;
  if (at >= 0) return { i: at };
  const name = oneLine(t, LIMIT.title + LIMIT.name + 3);
  const all = st.marks.map((m, i) => ({ m, i })).filter(({ m }) => m.title === name || (!!m.folder && `${nameIn(st, m.folder)} / ${m.title}` === name));
  if (all.length === 1) return { i: all[0].i };
  if (all.length > 1) return { error: `закладок с именем «${name}» несколько (${all.length}) — укажите адрес целиком`, code: 4 };
  return { error: `нет закладки «${t}»: список — kermach browser marks`, code: 4 };
}

/**
 * Папка по имени; нет — новая в folders, если есть место.
 * @param {Folder[]} folders @param {unknown} name
 * @returns {{ id: string, made: boolean, name: string } | { error: string, code: number }}
 */
function folderFor(folders, name) {
  const n = oneLine(name, LIMIT.name);
  if (!n) return { error: '--folder: нужно имя папки', code: 1 };
  const had = folders.find((f) => key(f.name) === key(n));
  if (had) return { id: had.id, made: false, name: had.name };
  if (folders.length >= LIMIT.folders) return { error: `папок уже ${LIMIT.folders} — новую не создать; положите закладку в одну из прежних`, code: 4 };
  const id = `f${require('crypto').randomUUID().replace(/-/g, '').slice(0, 12)}`;
  folders.push({ id, name: n });
  return { id, made: true, name: n };
}

/**
 * Перемена закладок от агента (kermach browser marks add | edit | move, t1960). Ничего не удаляет. Каждая проверка — до записи:
 * cleanState молча выбрасывает повтор адреса, адрес не http(s) и лишнее сверх предела. После записи — сверка, что ни одна закладка и папка не пропала.
 * op: { op: 'add', name, url, folder? } | { op: 'edit', target, name?, url? } | { op: 'edit', folder, name } — переименовать папку
 *   | { op: 'move', target, folder? | root?, before? }.
 * @param {string} id @param {any} op
 * @returns {{ ok: true, say: string, state: State } | { ok: false, error: string, code: number }}
 */
function agentChange(id, op) {
  const fail = (/** @type {string} */ error, code = 4) => ({ ok: /** @type {false} */ (false), error, code });
  if (!op || typeof op !== 'object') return fail('запрос не той формы', 1);
  const st = state(id);
  const marks = st.marks.map((m) => (m.old ? { ...m, old: m.old.map((o) => ({ ...o })) } : { ...m }));
  const folders = st.folders.map((f) => ({ ...f }));
  const next = { marks, folders };
  /** @type {string[]} */
  const says = [];
  if (op.op === 'add') {
    const url = webUrl(op.url);
    if (!url) return fail('адрес закладки — только http:// или https:// целиком, не длиннее 4096 знаков', 1);
    const dup = marks.find((m) => m.url === url);
    if (dup) return fail(`такой адрес уже в закладках: «${dup.title}». Переименовать — kermach browser marks edit АДРЕС --name ИМЯ`);
    if (marks.length >= LIMIT.marks) return fail(`закладок уже ${LIMIT.marks} — больше нельзя; лишние удаляет человек`);
    /** @type {Mark} */
    const mark = { url, title: oneLine(op.name, LIMIT.title) || url.slice(0, LIMIT.title) };
    if (op.folder !== undefined) {
      const f = folderFor(folders, op.folder);
      if ('error' in f) return fail(f.error, f.code);
      if (f.made) says.push(`создана папка «${f.name}»`);
      mark.folder = f.id;
    }
    marks.push(mark);
    says.unshift(`добавлена закладка «${mark.title}» — ${url}${mark.folder ? ` в папку «${nameIn(next, mark.folder)}»` : ''}`);
  } else if (op.op === 'edit' && op.target === undefined && op.folder !== undefined) {
    const old = oneLine(op.folder, LIMIT.name);
    const f = folders.find((x) => key(x.name) === key(old));
    if (!f) return fail(`нет папки «${old}»: список — kermach browser marks`);
    const name = oneLine(op.name, LIMIT.name);
    if (!name) return fail('edit --folder: нужно новое имя --name ИМЯ', 1);
    if (folders.some((x) => x !== f && key(x.name) === key(name))) return fail(`папка «${name}» уже есть`);
    says.push(`папка «${f.name}» переименована в «${name}»`);
    f.name = name;
  } else if (op.op === 'edit') {
    const hit = findMark(next, op.target);
    if ('error' in hit) return fail(hit.error, hit.code);
    const m = marks[hit.i];
    if (op.name === undefined && op.url === undefined) return fail('edit: нужно --name ИМЯ или --url АДРЕС', 1);
    if (op.url !== undefined) {
      const url = webUrl(op.url);
      if (!url) return fail('--url: только http:// или https:// целиком, не длиннее 4096 знаков', 1);
      const dup = marks.find((x, i) => i !== hit.i && x.url === url);
      if (dup) return fail(`такой адрес уже у закладки «${dup.title}» — две закладки на один адрес нельзя`);
      if (url !== m.url) {
        says.push(`адрес: ${m.url} → ${url}; прежний сохранён в закладке — вернуть: kermach browser marks edit ${url} --url ${m.url}`);
        // Прежний адрес — первым в список old; вернули адрес из списка — он уходит из списка в url, не теряясь.
        // Список полон — отказ, а не вытеснение старейшего: иначе десять смен подряд стёрли бы адрес, который ставил человек.
        const old = [{ url: m.url, at: stamp() }, ...(m.old || []).filter((o) => o.url !== url && o.url !== m.url)];
        if (old.length > LIMIT.old) return fail(`у закладки «${m.title}» уже ${LIMIT.old} прежних адресов — сменить адрес ещё раз нельзя: прежние стёрли бы. Добавьте новую закладку: kermach browser marks add ИМЯ АДРЕС`);
        m.old = old;
        m.url = url;
      }
    }
    if (op.name !== undefined) {
      const title = oneLine(op.name, LIMIT.title);
      if (!title) return fail('--name: нужно имя', 1);
      if (title !== m.title) says.push(`имя: «${m.title}» → «${title}»`);
      m.title = title;
    }
    says.unshift(`закладка «${m.title}» изменена`);
  } else if (op.op === 'move') {
    const hit = findMark(next, op.target);
    if ('error' in hit) return fail(hit.error, hit.code);
    const m = marks[hit.i];
    if (op.folder !== undefined && op.root) return fail('move: или --folder ПАПКА, или --no-folder', 1);
    let at = -1;
    if (op.before !== undefined) {
      const b = findMark(next, op.before);
      if ('error' in b) return fail(`--before: ${b.error}`, b.code);
      if (b.i === hit.i) return fail('--before: закладка не может стоять перед самой собой', 1);
      at = b.i;
    }
    if (op.folder === undefined && !op.root && at < 0) return fail('move: нужно --folder ПАПКА, --no-folder или --before ДРУГАЯ', 1);
    if (op.folder !== undefined) {
      const f = folderFor(folders, op.folder);
      if ('error' in f) return fail(f.error, f.code);
      if (f.made) says.push(`создана папка «${f.name}»`);
      m.folder = f.id;
    } else if (op.root) delete m.folder;
    else if (marks[at].folder) m.folder = marks[at].folder; // только --before: закладка уходит туда, где стоит соседка
    else delete m.folder;
    if (at >= 0) {
      const ahead = marks[at];
      marks.splice(hit.i, 1);
      marks.splice(marks.indexOf(ahead), 0, m);
    }
    const fname = nameIn(next, m.folder);
    says.unshift(`закладка «${m.title}» — ${fname ? `в папке «${fname}»` : 'вне папок'}${at >= 0 ? `, перед «${marks[marks.indexOf(m) + 1].title}»` : ''}`);
  } else return fail(`нет такой перемены: ${oneLine(op.op, 20)}`, 1);
  const out = set(id, next);
  // Сверка «ничего не пропало»: закладок не меньше, все прежние папки на месте, каждый прежний адрес — адрес закладки или в её списке old (t1974).
  // Не так — вернуть прежнее и отказать.
  const addrs = (/** @type {State} */ s) => s.marks.flatMap((m) => [m.url, ...(m.old || []).map((o) => o.url)]);
  const now = new Set(addrs(out));
  if (out.marks.length < st.marks.length || st.folders.some((f) => !out.folders.some((x) => x.id === f.id))
    || addrs(st).some((u) => !now.has(u))) {
    set(id, st);
    return fail('перемена потеряла бы закладку или папку — оставил как было');
  }
  return { ok: true, say: says.join('; '), state: out };
}

module.exports = { init, list, state, set, folderName, clean, cleanState, agentChange, onChange, LIMIT };
