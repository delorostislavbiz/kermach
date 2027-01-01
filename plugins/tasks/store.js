// @ts-check
// Tasks (t1157, phase f11): .kermach\tasks\kN.md files in the project folder, one task or subtask per file, and a subtask refers to its parent by the parent field.
// The design is in the Russian-named tasks design .md, section (a) and the "Tree of any depth" section. The number is as in the "Roadmap" (board.js create): counter.json plus
// the largest number among the files, and a new file is written with the wx flag and retried if the number is taken, since the window and an agent add tasks at the same time.
// Editing a task changes only its own header lines: the other bytes and line endings of the file are untouched, so the git diff is one or two lines.
'use strict';
const fs = require('fs');
const path = require('path');
const when = require('./when');
const own = require('../roadmap/own-files.js');

const DIR = path.join('.kermach', 'tasks');
const NAME_RE = /^k(\d{1,6})\.md$/;
const REF_RE = /^k\d{1,6}$/;
const KEY_RE = /^([A-Za-z_][\w-]*):([\s\S]*)$/;
const MAX_SIZE = 256 * 1024;
/** The fields where " # ..." after the value is a person's comment. */
const NOTED = ['id', 'section', 'parent', 'order', 'priority', 'due', 'deadline', 'reminders', 'icons', 'color', 'fill', 'status', 'card', 'created', 'closed'];
const NOTE_RE = /\s+#\s.*$/;
const STATUS = ['открыто', 'сделано'];
const ORDER_RE = /^\d{1,9}(?:\.\d{1,6})?$/;
/** The comments heading in the task text is part of the file format, in the file's language, like the status word for "open". */
const COMMENTS = '## Комментарии';
const PALETTE = ['red', 'orange', 'amber', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'violet', 'pink', 'gray'];
/** The header fields in order: add writes a new task in this order. */
const HEAD = ['id', 'title', 'section', 'parent', 'order', 'priority', 'due', 'deadline', 'repeat', 'reminders', 'labels', 'icons', 'files', 'color', 'fill', 'status', 'card', 'created', 'closed'];
/** The fields that edit changes: id, created, status and closed have their own commands. */
const EDITABLE = ['title', 'section', 'parent', 'order', 'priority', 'due', 'deadline', 'repeat', 'reminders', 'labels', 'icons', 'color', 'fill', 'card'];

/** @typedef {{ id: string, num: number, file: string, head: Record<string, string>, body: string, error?: string }} Task */

const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
const dayOf = (/** @type {Date} */ d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const stamp = () => { const d = new Date(); return `${dayOf(d)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const list = (/** @type {string} */ v) => { const m = /^\[(.*)\]$/.exec(v.trim()); return (m ? m[1] : v).split(',').map((s) => s.trim()).filter(Boolean); };
const norm = (/** @type {string} */ s) => s.trim().toLowerCase().replace(/ё/g, 'е');

/** The due date: YYYY-MM-DD or YYYY-MM-DD HH:MM. Words (Russian "tomorrow at 10") belong to stage 2, when.js. @param {string} v */
function isDue(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: ([01]\d|2[0-3]):([0-5]\d))?$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === v.slice(0, 10);
}

/** A field value check; '' means correct, otherwise why not. @param {string} k @param {string} v */
function invalid(k, v) {
  if (v === '') return k === 'title' ? 'название — одна непустая строка' : '';
  if (/[\r\n]/.test(v)) return `${k}: значение — одна строка`;
  if (k === 'parent' && !REF_RE.test(v)) return `parent: нужен номер дела, например k12, а не «${v}»`;
  if (k === 'section' && !/^s\d{1,6}$/.test(v)) return `section: нужен номер раздела, например s1, а не «${v}»`;
  // A fractional order (t1160): moving a branch between neighbors 1 and 2 sets 1.5 and edits one file, without renumbering the neighbors.
  if (k === 'order' && !ORDER_RE.test(v)) return `order: число, например 3 или 2.5, а не «${v}»`;
  if (k === 'priority' && !/^[1-4]$/.test(v)) return `priority: 1–4, как p1–p4, а не «${v}»`;
  if (k === 'due' && !isDue(v)) return `due: дата ГГГГ-ММ-ДД или ГГГГ-ММ-ДД ЧЧ:ММ, а не «${v}». Слова вроде «завтра» команда поймёт на этапе 2`;
  // t1185: the deadline is a separate date, "when it must be done"; the due date (due) is "when to start", and a repeat moves only the due date.
  if (k === 'deadline' && (!isDue(v) || v.length !== 10)) return `deadline: дата ГГГГ-ММ-ДД (без времени), а не «${v}»`;
  if (k === 'reminders') { const bad = list(v).find((x) => !/ \d{2}:\d{2}$/.test(x) || !isDue(x)); if (bad) return `reminders: ГГГГ-ММ-ДД ЧЧ:ММ, а не «${bad}»`; }
  if (k === 'icons') { const bad = list(v).find((x) => !/^[a-zA-Z][\w-]{0,31}(?::[a-z]+|:#[0-9a-fA-F]{6})?$/.test(x) || !okColor(x.split(':')[1] || '')); if (bad) return `icons: имя:цвет, например phone:blue, а не «${bad}»`; }
  if (k === 'color' && !okColor(v)) return `color: один из ${PALETTE.join(', ')} или #RRGGBB, а не «${v}»`;
  if (k === 'fill' && !['да', 'нет'].includes(v)) return `fill: да или нет, а не «${v}»`;
  if (k === 'card' && !/^t\d{1,6}$/.test(v)) return `card: номер карты, например t1170, а не «${v}»`;
  if (k === 'status' && !STATUS.includes(v)) return `status: ${STATUS.join(' или ')}, а не «${v}»`;
  if (k === 'repeat' && v && !when.ruleOf(v)) return `repeat: не понял «${v}». Понимаю, например: каждый день, каждые 3 дня, каждый понедельник, каждое 15 число, кожного місяця, every friday`;
  return '';
}
const okColor = (/** @type {string} */ c) => !c || PALETTE.includes(c) || /^#[0-9a-fA-F]{6}$/.test(c);

/** The project's tasks folder. @param {string} project */
function root(project) {
  if (typeof project !== 'string' || !path.isAbsolute(project)) throw new Error('папка проекта — полный путь');
  return path.join(path.resolve(project), DIR);
}

/** The folder for writing: made if it is not there, and no part of the way to it is a link (own-files.js). @param {string} project */
function ensureRoot(project) {
  const dir = root(project);
  if (!fs.statSync(path.resolve(project)).isDirectory()) throw new Error(`нет папки проекта ${project}`);
  own.folder(path.resolve(project), DIR);
  return dir;
}

/** Parsing a task file: the header key maps to a value (a string), plus the text after the header. @param {string} text */
function parse(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0].trim() !== '---') return { error: 'нет шапки ---' };
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (close < 0) return { error: 'сломанная шапка: нет закрывающей строки ---' };
  /** @type {Record<string, string>} */
  const head = {};
  for (let i = 1; i < close; i++) {
    const l = lines[i];
    if (!l.trim() || l.trimStart().startsWith('#')) continue;
    const m = KEY_RE.exec(l);
    if (!m) return { error: `сломанная шапка, строка ${i + 1}: нужно «ключ: значение»` };
    // A comment after the value, as in the sample of the Russian-named tasks design .md ("parent:   # the parent number"), is not counted as the value,
    // and only for service fields where # does not occur: in the title, repeat and labels " # " is part of the text.
    head[m[1]] = NOTED.includes(m[1]) ? m[2].replace(NOTE_RE, '').trim() : m[2].trim();
  }
  return { head, body: lines.slice(close + 1).join('\n').trim() };
}

/** All tasks of the folder, by number. A corrupted file is a task with error, visible in the list but not edited. @param {string} project @returns {Task[]} */
function read(project) {
  const dir = root(project);
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  /** @type {Task[]} */
  const out = [];
  for (const name of names) {
    const m = NAME_RE.exec(name);
    if (!m) continue;
    const file = path.join(dir, name);
    const id = `k${+m[1]}`;
    let text = '';
    try {
      if (fs.statSync(file).size > MAX_SIZE) { out.push({ id, num: +m[1], file, head: {}, body: '', error: 'файл больше 256 КБ' }); continue; }
      text = fs.readFileSync(file, 'utf8');
    } catch (e) { out.push({ id, num: +m[1], file, head: {}, body: '', error: String(e && /** @type {any} */ (e).code || e) }); continue; }
    const p = parse(text);
    if ('error' in p) out.push({ id, num: +m[1], file, head: {}, body: '', error: p.error });
    else out.push({ id, num: +m[1], file, head: /** @type {Record<string, string>} */ (p.head), body: p.body || '' });
  }
  return out.sort((a, b) => a.num - b.num);
}

/** The next number: counter.json or the largest file, whichever is greater, plus one; the counter is written at once. @param {string} dir @param {Task[]} all */
function nextNum(dir, all) {
  let n = 0;
  own.change(...own.placeOf(path.join(dir, 'counter.json')), (was) => {
    /** @type {Record<string, number>} */
    let c = {};
    try { const j = JSON.parse(was || ''); if (j && typeof j === 'object') c = j; } catch { /* missing or corrupted, so go by files */ }
    n = Math.max(Number.isInteger(c.k) ? c.k : 0, ...all.map((t) => t.num), 0) + 1;
    const obj = { ...{ k: 0, s: 0 }, ...c, k: n };
    return `{ ${Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ')} }\n`;
  });
  return n;
}

/**
 * A new task or subtask (parent). Returns the number kN.
 * @param {string} project @param {Record<string, string>} data title and the header fields as strings; body is the description
 */
function add(project, data) {
  const title = String(data.title || '').trim();
  /** @type {Record<string, string>} */
  const head = { title, section: '', parent: '', order: '', priority: '4', due: '', deadline: '', repeat: '', reminders: '', labels: '', icons: '', files: '', color: '', fill: '', status: 'открыто', card: '', created: stamp(), closed: '' };
  for (const k of EDITABLE) if (data[k] !== undefined) head[k] = String(data[k]).trim();
  for (const k of Object.keys(head)) { const why = invalid(k, head[k]); if (why) throw new Error(why); }
  const dir = ensureRoot(project);
  let all = read(project);
  if (head.parent && !all.some((t) => t.id === head.parent)) throw new Error(`нет дела ${head.parent} — подзадачу не к чему прицепить`);
  // A subtask goes into the parent's section: otherwise on screen it would hang under the parent while counting by section in another one.
  if (head.parent && !head.section) head.section = (all.find((t) => t.id === head.parent) || { head: {} }).head.section || '';
  const body = String(data.body || '').trim();
  for (let tries = 0; ; tries++) {
    const n = nextNum(dir, all);
    const id = `k${n}`;
    // order goes to the end of its neighbors; we count on every round, since a neighbor could have appeared at that very moment.
    if (!data.order) head.order = String(Math.max(0, ...all.filter((t) => (t.head.parent || '') === head.parent && (t.head.section || '') === head.section).map((t) => +t.head.order || 0)) + 1);
    const lines = ['---', `id: ${id}`, ...HEAD.slice(1).map((k) => (head[k] ? `${k}: ${shown(k, head[k])}` : `${k}:`)), '---'];
    if (body) lines.push(body);
    try { own.create(path.resolve(project), path.join(DIR, `k${n}.md`), lines.join('\n') + '\n'); return id; } catch (e) {
      if (!e || /** @type {any} */ (e).code !== 'EEXIST' || tries >= 19) throw e;
      all = read(project);
    }
  }
}

/** Lists go in brackets, as in the sample: labels: [calls] (the sample label is a Russian word). @param {string} k @param {string} v */
const shown = (k, v) => (['reminders', 'labels', 'icons', 'files'].includes(k) ? `[${list(v).join(', ')}]` : v);

/** The header and the text of a task as they are in its file at this moment. @param {string} text @param {string} id @returns {{ head: Record<string, string>, body: string }} */
function fresh(text, id) {
  const p = parse(text);
  if (!p.head) throw new Error(`${id}: ${p.error}`);
  return { head: /** @type {Record<string, string>} */ (p.head), body: p.body || '' };
}

/** A task by number, or an error. @param {Task[]} all @param {string} ref */
function find(all, ref) {
  const t = all.find((x) => x.id === ref);
  if (!t) throw new Error(`нет дела ${ref}`);
  if (t.error) throw new Error(`${ref}: файл не читается — ${t.error}. Поправьте руками: ${t.file}`);
  return t;
}

/**
 * Editing header fields in place: only the field's line changes, and if there is no line, one is added before the closing ---.
 * The other bytes of the file, the comments in the header and the line endings stay, so the diff is a line per field.
 * What comes from the header is made from the one that is in the file at that moment: set is a function then.
 * @param {Task} t @param {Record<string, string> | ((head: Record<string, string>) => Record<string, string>)} set
 */
function patch(t, set) {
  own.edit(t.file, (text) => patched(text, typeof set === 'function' ? set(fresh(text, t.id).head) : set));
}

/** @param {string} text @param {Record<string, string>} set */
function patched(text, set) {
  const parts = text.split(/(\r?\n)/);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const close = parts.findIndex((l, i) => i > 0 && i % 2 === 0 && l.trim() === '---');
  for (const [k, v] of Object.entries(set)) {
    const line = v ? `${k}: ${shown(k, v)}` : `${k}:`;
    const at = parts.findIndex((l, i) => i > 0 && i < close && i % 2 === 0 && KEY_RE.test(l) && /** @type {RegExpExecArray} */ (KEY_RE.exec(l))[1] === k);
    if (at >= 0) {
      // We keep the comment after the value: the person wrote it.
      const note = NOTED.includes(k) ? /(\s+#\s.*)$/.exec(parts[at]) : null;
      parts[at] = line + (note ? note[1] : '');
    } else parts.splice(close, 0, line, eol);
  }
  return parts.join('');
}

/** Editing a task's fields. @param {string} project @param {string} ref @param {Record<string, string>} set */
function edit(project, ref, set) {
  const all = read(project);
  const t = find(all, ref);
  /** @type {Record<string, string>} */
  const clean = {};
  for (const [k, raw] of Object.entries(set)) {
    if (!EDITABLE.includes(k)) throw new Error(`поле ${k} так не меняется. Можно: ${EDITABLE.join(', ')}`);
    const v = String(raw).trim();
    const why = invalid(k, v);
    if (why) throw new Error(why);
    if ((t.head[k] || '') !== v) clean[k] = v;
  }
  if (clean.parent) {
    if (!all.some((x) => x.id === clean.parent)) throw new Error(`нет дела ${clean.parent}`);
    // A parent cannot end up inside its own branch: that would make a loop.
    for (let p = clean.parent, i = 0; p && i < all.length + 1; p = (all.find((x) => x.id === p) || { head: {} }).head.parent || '', i++) {
      if (p === ref) throw new Error(`${clean.parent} — внутри ветки ${ref}: получилась бы петля`);
    }
  }
  if (Object.keys(clean).length) patch(t, clean);
  return Object.keys(clean);
}

/**
 * The next due date of a recurring task after due. '' means the repeat was not understood. Parsing is in when.js (ru, uk, en, de).
 * An ordinary repeat steps from due once, as in stage 1: Russian "every month" from 31.01 gives 28.02, even if 28.02 has already passed.
 * A repeat with "!" (Russian "every! day", "daily!") counts from today, like Todoist "every!".
 * @param {string} repeat @param {string} due YYYY-MM-DD[ HH:MM]
 */
function nextDue(repeat, due) {
  const rule = when.ruleOf(repeat);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(due);
  if (!rule || !m) return '';
  return when.next(repeat, due, rule.bang ? {} : { now: new Date(+m[1], +m[2] - 1, +m[3]) }) || '';
}

/**
 * Mark as done. A recurring task shifts due to the next time, and the file stays open.
 * Open subtasks without all give an error with their count: we do not close a branch silently.
 * @param {string} project @param {string} ref @param {{ all?: boolean }} [o]
 * @returns {{ id: string, repeat?: string, due?: string, closed: string[] }}
 */
function done(project, ref, o = {}) {
  const all = read(project);
  const t = find(all, ref);
  if (t.head.status === 'сделано') throw new Error(`${ref} уже сделано`);
  if (headline(t)) throw new Error(`${ref} — заголовок («* » в начале названия), его не отмечают сделанным`);
  const open = branch(all, ref).filter((x) => x.id !== ref && x.head.status !== 'сделано');
  journalOwn(project);
  if (t.head.repeat) {
    if (!t.head.due) throw new Error(`${ref} повторяется (${t.head.repeat}), но без срока: сдвигать нечего. Задайте срок: kermach tasks edit ${ref} --due ГГГГ-ММ-ДД`);
    let was = '';
    let next = '';
    patch(t, (h) => {
      was = h.due || '';
      next = nextDue(h.repeat || '', was);
      if (!next) throw new Error(`${ref}: не понял повтор «${h.repeat || ''}»`);
      return { due: next };
    });
    // t1164: a recurring task's file stays, and the journal gets a line with the previous due date: "Undo" will restore it.
    journal(project, stamp(), t, `сделано, повтор: ${was} → ${next}`);
    return { id: ref, repeat: t.head.repeat, due: next, was, closed: [] };
  }
  if (open.length && !o.all) throw new Error(`у ${ref} открытых подзадач: ${open.length} (${open.map((x) => x.id).join(', ')}). Закрыть ветку целиком — kermach tasks done ${ref} --all`);
  const at = stamp();
  const closed = [];
  for (const x of [t, ...(o.all ? open : [])]) { patch(x, { status: 'сделано', closed: at }); journal(project, at, x, 'сделано'); closed.push(x.id); }
  return { id: ref, closed };
}

// ---- t1185, stage 10: files for a task. The copy lies in .kermach\tasks\files\kN\name, and the names are in the files header field. ----
const MAX_FILE = 25 * 1024 * 1024;
const MAX_FILES = 20;

/** The place of a task's attachment. It lies in the tasks folder: what a link leads to is not written, opened or deleted. @param {string} project @param {string} ref @param {string} name */
function fileAt(project, ref, name) {
  const at = path.join('files', ref, name);
  own.stays(path.resolve(project), path.join(DIR, at));
  return path.join(root(project), at);
}

/** A task's files: the names from the header. @param {Task} t */
const filesOf = (t) => list(t.head.files || '');

/**
 * Attach a file to a task: a copy goes to files\kN\, and the name goes into the header. The source file is untouched. The characters / \ : * ? " < > | , [ ] in the name are replaced with _;
 * if the same name exists, "name (2).ext". Up to 20 files per task, and a file up to 25 MB.
 * @param {string} project @param {string} ref @param {string} src the full path to the file @returns {string} the attachment name
 */
function attach(project, ref, src) {
  const t = find(read(project), ref);
  const abs = path.resolve(String(src || ''));
  let st;
  try { st = fs.statSync(abs); } catch { throw new Error(`нет файла ${abs}`); }
  if (!st.isFile()) throw new Error(`${abs} — не файл`);
  if (st.size > MAX_FILE) throw new Error(`файл больше ${MAX_FILE / 1048576} МБ: ${(st.size / 1048576).toFixed(1)} МБ`);
  const have = filesOf(t);
  if (have.length >= MAX_FILES) throw new Error(`у дела уже ${MAX_FILES} файлов`);
  let name = path.basename(abs).replace(/[\\/:*?"<>|,[\]\r\n]+/g, '_').replace(/^[. ]+|[. ]+$/g, '').trim() || 'файл';
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 2; have.some((x) => x.toLowerCase() === name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;
  own.create(path.resolve(project), path.join(DIR, 'files', ref, name), { from: abs });
  patch(t, (h) => ({ files: [...list(h.files || ''), name].join(', ') }));
  return name;
}

/**
 * An attachment name is only a file name in files\kN: a task header can be edited by hand or arrive in a foreign repository,
 * and a name like "..\important.txt" (in Russian) in the files field would open or delete a file outside the attachments folder (Codex review 21.10). @param {string} name
 */
function plainName(name) {
  const n = String(name);
  if (!n || n === '.' || n === '..' || /[\\/:]/.test(n) || path.basename(n) !== n) throw new Error(`не имя файла вложения: «${n}»`);
}

/** The path to a task's attachment; if the name is not in the header, an error (the window will not open an arbitrary file). @param {string} project @param {string} ref @param {string} name */
function filePath(project, ref, name) {
  const t = find(read(project), ref);
  if (!filesOf(t).includes(String(name))) throw new Error(`у ${ref} нет файла «${name}»`);
  plainName(name);
  return fileAt(project, ref, String(name));
}

/** Remove an attachment: the name from the header and the copy. The person's source file stays where it was taken from. @param {string} project @param {string} ref @param {string} name */
function detach(project, ref, name) {
  const t = find(read(project), ref);
  const have = filesOf(t);
  if (!have.includes(String(name))) throw new Error(`у ${ref} нет файла «${name}»`);
  plainName(name);
  const at = fileAt(project, ref, String(name));
  patch(t, (h) => ({ files: list(h.files || '').filter((x) => x !== name).join(', ') }));
  try { fs.unlinkSync(at); } catch { /* the copy is already gone, and the header is fixed */ }
  return true;
}

// ---- t1164, stage 8: the completed journal, an archive after 30 days, deletion with a trash, CSV, templates. ----

/** A title without a circle: "* " at the start of the title, like Todoist. @param {Task} t */
const headline = (t) => /^\*\s/.test(String(t.head.title || ''));
/** The month's journal: .kermach\tasks\done\YYYY-MM.md. @param {string} project @param {string} month YYYY-MM */
const journalFile = (project, month) => path.join(root(project), 'done', `${month}.md`);
/** The journal can be written: asked before a task changes, so that both change or none. @param {string} project */
const journalOwn = (project) => own.stays(path.resolve(project), path.join(DIR, 'done', `${stamp().slice(0, 7)}.md`));
const JOURNAL_RE = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (k\d{1,6}) (сделано|снова открыто|удалено|возвращено)(.*?)(?: «(.*)»)?(?: #(s\d{1,6}))?$/;

/**
 * A journal line (the Russian-named tasks design .md, "Completed and history"): "2026-10-21 10:12 k12 <done> <Call the hosting provider...> #s1" with Russian words in the angle brackets.
 * what is one of the Russian words for "done", "done, repeat: A to B", "reopened", "deleted", "returned". We append to the end and do not rewrite the file.
 * @param {string} project @param {string} at YYYY-MM-DD HH:MM @param {Task} t @param {string} what
 */
function journal(project, at, t, what) {
  const title = String(t.head.title || '').replace(/[\r\n«»]+/g, ' ').trim();
  const sec = t.head.section ? ` #${t.head.section}` : '';
  own.append(path.resolve(project), path.join(DIR, 'done', `${at.slice(0, 7)}.md`), `${at} ${t.id} ${what} «${title}»${sec}\n`);
}

/** @typedef {{ at: string, id: string, what: string, more: string, title: string, section: string }} Event */

/** The month's journal lines. We skip unclear lines (hand edits). @param {string} project @param {string} month YYYY-MM @returns {Event[]} */
function journalOf(project, month) {
  let text = '';
  try { text = fs.readFileSync(journalFile(project, month), 'utf8'); } catch { return []; }
  /** @type {Event[]} */
  const out = [];
  for (const l of text.split(/\r?\n/)) {
    const m = JOURNAL_RE.exec(l.trim());
    if (m) out.push({ at: m[1], id: m[2], what: m[3], more: m[4].replace(/^,\s*/, '').trim(), title: m[5] || '', section: m[6] || '' });
  }
  return out;
}

/** The months that have a journal, from new to old. @param {string} project */
function months(project) {
  try { return fs.readdirSync(path.join(root(project), 'done')).map((n) => /^(\d{4}-\d{2})\.md$/.exec(n)).filter(Boolean).map((m) => /** @type {RegExpExecArray} */ (m)[1]).sort().reverse(); } catch { return []; }
}

/** A task's history: the journal lines for all months, by time. @param {string} project @param {string} ref */
function historyOf(project, ref) {
  return months(project).flatMap((m) => journalOf(project, m)).filter((e) => e.id === ref).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * A move to the journal (the Russian-named tasks design .md): if completed more than days days ago, the file is deleted and the "done" line stays in done\YYYY-MM.md.
 * A branch moves as a whole: a task moves only when all its subtasks are done and the parent moves too (or has none), otherwise an open
 * parent's counter would change. We write the line before deletion; if the journal has no line (closed before stage 8), we append it with the closed time.
 * @param {string} project @param {number} [days] @param {Date} [now] @returns {string[]} the numbers removed
 */
function archive(project, days = 30, now = new Date()) {
  const all = read(project);
  const edge = dayOf(new Date(now.getTime() - days * 864e5));
  const old = (/** @type {Task} */ t) => !t.error && t.head.status === 'сделано' && /^\d{4}-\d{2}-\d{2}/.test(t.head.closed || '') && t.head.closed.slice(0, 10) < edge;
  const byId = new Map(all.map((t) => [t.id, t]));
  /** @type {Map<string, boolean>} */
  const memo = new Map();
  /** @param {Task} t @param {number} n @returns {boolean} */
  const goes = (t, n = 0) => {
    if (memo.has(t.id)) return /** @type {boolean} */ (memo.get(t.id));
    let r = old(t) && branch(all, t.id).every((x) => !x.error && x.head.status === 'сделано');
    const p = t.head.parent ? byId.get(t.head.parent) : null;
    if (r && p && n < all.length) r = goes(p, n + 1);
    memo.set(t.id, r);
    return r;
  };
  const out = [];
  for (const t of all) {
    if (!goes(t)) continue;
    ensureRoot(project);
    // Opened again or written into since the list was read: it stays.
    const now = parse(fs.readFileSync(t.file, 'utf8'));
    if (JSON.stringify([now.head, now.body]) !== JSON.stringify([t.head, t.body])) continue;
    const at = t.head.closed.slice(0, 16);
    if (!journalOf(project, at.slice(0, 7)).some((e) => e.id === t.id && e.what === 'сделано')) journal(project, at.length === 16 ? at : `${at.slice(0, 10)} 00:00`, t, 'сделано');
    fs.unlinkSync(t.file);
    out.push(t.id);
  }
  return out;
}

/**
 * Delete a task with its subtasks. The files go to .kermach\tasks\trash\ (not to the completed journal): "Undo" and restore bring them back.
 * @param {string} project @param {string} ref @returns {string[]} the numbers deleted
 */
function remove(project, ref) {
  const all = read(project);
  find(all, ref);
  own.folder(path.resolve(project), path.join(DIR, 'trash'));
  journalOwn(project);
  const at = stamp();
  const out = [];
  for (const t of branch(all, ref)) {
    own.move(path.resolve(project), path.join(DIR, path.basename(t.file)), path.join(DIR, 'trash', path.basename(t.file)));
    if (!t.error) journal(project, at, t, 'удалено');
    out.push(t.id);
  }
  return out;
}

/** Return deleted tasks from the trash; if a number is taken by a new task, refuse and touch nothing. @param {string} project @param {string[]} ids */
function restore(project, ids) {
  const dir = root(project);
  own.stays(path.resolve(project), path.join(DIR, 'trash'));
  journalOwn(project);
  for (const id of ids) {
    if (!REF_RE.test(id)) throw new Error(`не номер дела: ${id}`);
    if (fs.existsSync(path.join(dir, `${id}.md`))) throw new Error(`${id} уже есть — вернуть поверх нельзя`);
    if (!fs.existsSync(path.join(dir, 'trash', `${id}.md`))) throw new Error(`${id} нет в корзине`);
  }
  const at = stamp();
  for (const id of ids) {
    fs.renameSync(path.join(dir, 'trash', `${id}.md`), path.join(dir, `${id}.md`));
    const t = read(project).find((x) => x.id === id);
    if (t && !t.error) journal(project, at, t, 'возвращено');
  }
  return ids;
}

/**
 * A backup once a day, like Todoist (21 of them): a copy of the task files, sections.md and counter.json in .kermach\tasks-backup\YYYY-MM-DD\.
 * If today's already exists, we do nothing. We do not copy the done\ journal and the trash: they are only appended to. @param {string} project @param {number} [keep]
 * @returns {string} the new backup folder or ''
 */
function backup(project, keep = 21) {
  const dir = root(project);
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => NAME_RE.test(n) || n === 'sections.md' || n === 'counter.json'); } catch { return ''; }
  if (!names.length) return '';
  const at = path.join('.kermach', 'tasks-backup', dayOf(new Date()));
  const to = path.join(path.resolve(project), at);
  const base = path.dirname(to);
  own.stays(path.resolve(project), at);
  if (fs.existsSync(to)) return '';
  for (const n of names) own.write(path.resolve(project), path.join(at, n), { from: path.join(dir, n) });
  const old = fs.readdirSync(base).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse().slice(keep);
  for (const n of old) fs.rmSync(path.join(base, n), { recursive: true, force: true });
  return to;
}

/** The text of sections.md; '' if it cannot be read. @param {string} file */
function sectionsText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

/** Lines like "- s1 Title" become sections. @param {string} text */
const sectionsOfText = (text) => text.split(/\r?\n/)
  .map((l) => /^\s*-\s+(s\d+)\s+(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => ({ id: /** @type {RegExpExecArray} */ (m)[1], name: /** @type {RegExpExecArray} */ (m)[2] }));

/** The project's sections in order: sections.md, lines like "- s1 Title". For display: if unread, empty. @param {string} project */
function sections(project) {
  return sectionsOfText(sectionsText(path.join(root(project), 'sections.md')));
}

/**
 * A section by name; if absent, we append a line to sections.md. If the file was not read (busy, no rights), it is an error, not a new
 * one-line list over the old one; the write goes through a temporary file (t1573).
 * @param {string} project @param {string} name @returns {string} sN
 */
function sectionOf(project, name) {
  const n = name.replace(/\s+/g, ' ').trim();
  const file = path.join(ensureRoot(project), 'sections.md');
  let id = '';
  own.change(...own.placeOf(file), (was) => {
    const text = was || '';
    const have = sectionsOfText(text);
    const hit = have.find((s) => norm(s.name) === norm(n));
    id = hit ? hit.id : `s${Math.max(0, ...have.map((s) => +s.id.slice(1))) + 1}`;
    return hit ? was : `${text && !text.endsWith('\n') ? `${text}\n` : text}- ${id} ${n}\n`;
  });
  return id;
}

/** A CSV cell: quoted if it has a comma, a quote or a line break. @param {string} v */
const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** CSV becomes rows of cells (quotes, "" inside, line breaks in quotes). @param {string} text @returns {string[][]} */
function csvRows(text) {
  const rows = [];
  let row = [], v = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { v += '"'; i++; } else if (c === '"') q = false; else v += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(v); v = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(v); rows.push(row); row = []; v = ''; }
    else v += c;
  }
  if (v || row.length) { row.push(v); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** The Todoist CSV columns (help: Format a CSV file to import into Todoist). */
const CSV_HEAD = ['TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT', 'AUTHOR', 'RESPONSIBLE', 'DATE', 'DATE_LANG', 'TIMEZONE'];

/**
 * The project's open tasks (or the branch ref) as a Todoist CSV: sections are TYPE=section rows, and subtasks are INDENT 2, 3...
 * PRIORITY is as in Todoist: 4 is the highest (our p1), and 1 is no priority. DATE is a repeat in words or a due date. We do not export completed ones, like Todoist.
 * @param {string} project @param {string} [ref]
 */
function exportCsv(project, ref) {
  const all = read(project).filter((t) => !t.error);
  const open = all.filter((t) => t.head.status !== 'сделано');
  const shown = ref ? branch(open, ref) : open;
  if (ref && !shown.length) throw new Error(`нет открытого дела ${ref}`);
  const rows = tree(shown);
  const base = rows.length ? Math.min(...rows.map((r) => r.level)) : 0;
  const names = new Map(sections(project).map((s) => [s.id, s.name]));
  const out = [CSV_HEAD.join(',')];
  let sec = '';
  for (const { t, level } of rows) {
    const s = level === base ? t.head.section || '' : sec;
    if (level === base && s !== sec && !ref) { sec = s; if (s) out.push(['section', names.get(s) || s, '', '', '', '', '', '', '', ''].map(cell).join(',')); }
    const date = t.head.repeat ? t.head.repeat : t.head.due || '';
    const extra = [...list(t.head.labels || '').map((l) => `@${l}`)].join(' ');
    out.push(['task', `${t.head.title}${extra ? ` ${extra}` : ''}`, bodyOf(t.body).desc, String(5 - (+t.head.priority || 4)), String(level - base + 1), '', '', date, date ? 'ru' : '', ''].map(cell).join(','));
  }
  return `${out.join('\r\n')}\r\n`;
}

/**
 * A Todoist CSV (or our export) becomes project tasks. TYPE: task, section; note is a comment on the task above; empty rows are skipped.
 * INDENT 1 is a top-level task (or a subtask of parent), 2 is its subtask, and so on. DATE is a due date YYYY-MM-DD[ HH:MM] or a repeat in words;
 * the due words (Russian "tomorrow") are handled by when.js. @labels in CONTENT are labels. We do not hide a row error: it is refused with the row number, and what was already added stays.
 * @param {string} project @param {string} text @param {{ parent?: string }} [o] @returns {string[]} the numbers of the new tasks
 */
function importCsv(project, text, o = {}) {
  const rows = csvRows(String(text || ''));
  if (!rows.length) throw new Error('CSV пустой');
  const head = rows[0].map((h) => h.trim().toUpperCase());
  const col = (/** @type {string} */ n) => head.indexOf(n);
  if (col('TYPE') < 0 || col('CONTENT') < 0) throw new Error(`первая строка CSV — заголовки, нужны хотя бы TYPE и CONTENT, а не «${rows[0].join(',').slice(0, 80)}»`);
  const all = read(project);
  if (o.parent) find(all, o.parent);
  const top = o.parent || '';
  const get = (/** @type {string[]} */ r, /** @type {string} */ n) => (col(n) >= 0 ? String(r[col(n)] || '').trim() : '');
  /** @type {string[]} a stack of parents by INDENT */
  const stack = [];
  let section = '';
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const type = get(r, 'TYPE').toLowerCase();
    const content = get(r, 'CONTENT');
    if (!type && !content) continue;
    if (type === 'section') { if (!top) section = sectionOf(project, content); stack.length = 0; continue; }
    if (type === 'note') { if (out.length && content) comment(project, out[out.length - 1], content); continue; }
    if (type !== 'task') throw new Error(`строка ${i + 1}: TYPE «${type}» — понимаю task, section, note`);
    const indent = Math.max(1, Math.min(stack.length + 1, +get(r, 'INDENT') || 1));
    stack.length = indent - 1;
    const labels = [...content.matchAll(/(?:^|\s)@([^\s@#]+)/gu)].map((m) => m[1]);
    const title = content.replace(/(?:^|\s)@[^\s@#]+/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!title) throw new Error(`строка ${i + 1}: пустое название`);
    const pr = +get(r, 'PRIORITY');
    /** @type {Record<string, string>} */
    const data = { title, body: get(r, 'DESCRIPTION') };
    if (pr >= 1 && pr <= 4) data.priority = String(5 - pr);
    if (labels.length) data.labels = labels.join(', ');
    const parent = stack.length ? stack[stack.length - 1] : top;
    if (parent) data.parent = parent; else if (section) data.section = section;
    const date = get(r, 'DATE');
    if (date) {
      if (isDue(date)) data.due = date;
      else {
        const w = when.parse(date);
        if (w.due) data.due = w.time ? `${w.due} ${w.time}` : w.due;
        if (when.ruleOf(date)) data.repeat = date;
        if (!w.due && !data.repeat) throw new Error(`строка ${i + 1}: не понял дату «${date}»`);
      }
    }
    const id = add(project, data);
    out.push(id);
    stack.push(id);
  }
  return out;
}

/** A task and all its subtasks at any depth (without loops). @param {Task[]} all @param {string} ref */
function branch(all, ref) {
  const kids = children(all);
  const out = [];
  const seen = new Set();
  const stack = [ref];
  while (stack.length) {
    const id = /** @type {string} */ (stack.pop());
    if (seen.has(id)) continue;
    seen.add(id);
    const t = all.find((x) => x.id === id);
    if (t) out.push(t);
    for (const c of kids.get(id) || []) stack.push(c.id);
  }
  return out;
}

/** A parent maps to children, by order, then by number. @param {Task[]} all */
function children(all) {
  /** @type {Map<string, Task[]>} */
  const m = new Map();
  for (const t of all) { const p = t.head.parent || ''; if (!m.has(p)) m.set(p, []); /** @type {Task[]} */ (m.get(p)).push(t); }
  for (const l of m.values()) l.sort((a, b) => (+a.head.order || 0) - (+b.head.order || 0) || a.num - b.num);
  return m;
}

/**
 * The tree: rows with a level. The roots are tasks without a parent, with a parent that does not exist, and tasks in a loop (loop: true), which we do not edit but only show.
 * @param {Task[]} all @returns {{ t: Task, level: number, loop?: boolean, orphan?: boolean }[]}
 */
function tree(all) {
  const byId = new Map(all.map((t) => [t.id, t]));
  /** @param {Task} t */
  const inLoop = (t) => {
    const seen = new Set([t.id]);
    for (let p = t.head.parent; p; p = (byId.get(p) || { head: {} }).head.parent) { if (seen.has(p)) return true; seen.add(p); }
    return false;
  };
  const kids = children(all);
  /** @type {{ t: Task, level: number, loop?: boolean, orphan?: boolean }[]} */
  const out = [];
  const seen = new Set();
  /** @param {Task} t @param {number} level */
  const walk = (t, level) => {
    if (seen.has(t.id)) return;
    seen.add(t.id);
    for (const c of kids.get(t.id) || []) if (!inLoop(c)) { out.push({ t: c, level }); walk(c, level + 1); }
  };
  // The roots go by order, like children (t1160: a move at the top level changes only order).
  const roots = [...all].sort((a, b) => (+a.head.order || 0) - (+b.head.order || 0) || a.num - b.num);
  for (const t of roots) {
    const p = t.head.parent || '';
    const loop = !!p && inLoop(t);
    const orphan = !!p && !loop && !byId.has(p);
    if (p && !loop && !orphan) continue;
    out.push({ t, level: 0, ...(loop ? { loop } : {}), ...(orphan ? { orphan } : {}) });
    walk(t, 1);
  }
  return out;
}

/** "done/total" over all levels below. @param {Task[]} all @param {string} ref */
function counts(all, ref) {
  const b = branch(all, ref).filter((x) => x.id !== ref);
  return { done: b.filter((x) => x.head.status === 'сделано').length, total: b.length };
}

/**
 * A task's text becomes a description and comments. Comments are lines "- YYYY-MM-DD HH:MM text" under the comments heading (the sample is in the Russian-named tasks design .md).
 * @param {string} body @returns {{ desc: string, comments: { at: string, text: string }[] }}
 */
function bodyOf(body) {
  const lines = String(body || '').split(/\r?\n/);
  const at = lines.findIndex((l) => l.trim() === COMMENTS);
  if (at < 0) return { desc: String(body || '').trim(), comments: [] };
  const comments = lines.slice(at + 1).filter((l) => /^\s*-\s+\S/.test(l)).map((l) => {
    const m = /^\s*-\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+([\s\S]*)$/.exec(l);
    return m ? { at: m[1], text: m[2].trim() } : { at: '', text: l.replace(/^\s*-\s+/, '').trim() };
  });
  return { desc: lines.slice(0, at).join('\n').trim(), comments };
}

/** Replace the text after the header by one made from it; the header stays byte for byte, and the line endings are as in the file. @param {Task} t @param {(body: string) => string} next */
function writeBody(t, next) {
  own.edit(t.file, (text) => bodied(text, t.id, next(fresh(text, t.id).body)));
}

/** @param {string} text @param {string} id @param {string} body */
function bodied(text, id, body) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const parts = text.split(/(\r?\n)/);
  const close = parts.findIndex((l, i) => i > 0 && i % 2 === 0 && l.trim() === '---');
  if (close < 0) throw new Error(`${id}: сломанная шапка`);
  const head = parts.slice(0, close + 1).join('');
  const b = body.trim();
  return head + eol + (b ? b.split(/\r?\n/).join(eol) + eol : '');
}

/** A task's description; the comments stay. @param {string} project @param {string} ref @param {string} desc */
function describe(project, ref, desc) {
  const t = find(read(project), ref);
  const { desc: was } = bodyOf(t.body);
  const now = String(desc || '').replace(/\r\n/g, '\n').trim();
  if (now === was) return false;
  if (now.split('\n').some((l) => l.trim() === COMMENTS)) throw new Error(`в описании не должно быть строки «${COMMENTS}»: под ней комментарии`);
  writeBody(t, (body) => {
    const lines = body.split(/\r?\n/);
    const at = lines.findIndex((l) => l.trim() === COMMENTS);
    return [now, at < 0 ? '' : lines.slice(at).join('\n')].filter(Boolean).join('\n\n');
  });
  return true;
}

/** A comment at the end of the comments section; if the section is absent, we create it. We do not write an author: the settings have no person's name. @param {string} project @param {string} ref @param {string} text */
function comment(project, ref, text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) throw new Error('пустой комментарий');
  const t = find(read(project), ref);
  const line = `- ${stamp()} ${s}`;
  writeBody(t, (body) => (body.split(/\r?\n/).some((l) => l.trim() === COMMENTS) ? `${body.trim()}\n${line}` : [body.trim(), `${COMMENTS}\n${line}`].filter(Boolean).join('\n\n')));
  return line;
}

/** The state of the same project's "Roadmap" card by the status: line in its header; '' means there is no file. @param {string} project @param {string} card */
function cardStatus(project, card) {
  if (!/^t\d{1,6}$/.test(card)) return '';
  let text = '';
  try { text = fs.readFileSync(path.join(project, '.kermach', 'roadmap', `${card}.md`), 'utf8').slice(0, 4096); } catch { return ''; }
  const head = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const m = head ? /^status:[ \t]*(.*?)[ \t]*$/m.exec(head[1]) : null;
  if (!m) return '?';
  // t1888: on a uk, en or de board the status is written in a word of its language (done, fertig), and the card parser in board.js turns it into the Russian word; if the card did not parse, the word as it is.
  try { const c = require('../roadmap/board').oneCard(project, card); if (c && c.status) return c.status; } catch { /* the word as it is */ }
  return m[1];
}

/**
 * A task becomes a "Roadmap" card in the "Inbox" of the same project's board (the Russian-named tasks design .md, item d): the heading is the title,
 * "What to do" is the description and the open subtasks as a list, the card has from: kN, and the task has card: tN. Returns the card number.
 * @param {string} project @param {string} ref
 */
function toCard(project, ref) {
  const all = read(project);
  const t = find(all, ref);
  if (t.head.status === 'сделано') throw new Error(`${ref} уже сделано — в роадмап отправляются открытые дела`);
  if (t.head.card && cardStatus(project, t.head.card)) throw new Error(`${ref} уже в карте ${t.head.card}`);
  const sub = tree(branch(all, ref).filter((x) => x.head.status !== 'сделано')).filter((r) => r.t.id !== ref);
  const what = [bodyOf(t.body).desc, sub.length ? ['Подзадачи:', ...sub.map((r) => `${'  '.repeat(r.level - 1)}- ${r.t.head.title} (${r.t.id})`)].join('\n') : '']
    .filter(Boolean).join('\n\n') || t.head.title;
  // Lazy: board.js itself calls syncCards when a card closes, so a require at the top would create a cycle.
  const card = require('../roadmap/board').create(project, 'card', { title: t.head.title.replace(/[\r\n]+/g, ' '), what, from: ref, source: `дело ${ref}` });
  patch(t, { card });
  return card;
}

/**
 * If cards are closed, tasks are done (the Russian-named tasks design .md, item d): an open task with card: tN whose card has status: done (the Russian word) is closed
 * as a whole branch, with a comment "done by card tN" (in Russian). A recurring task has its due date shifted and the card link removed. Returns the numbers closed.
 * @param {string} project
 */
function syncCards(project) {
  /** @type {string[]} */
  const out = [];
  for (const t of read(project)) {
    if (t.error || t.head.status === 'сделано' || !t.head.card || cardStatus(project, t.head.card) !== 'готово') continue;
    // The person reopened the task after it was closed by this card: that is their choice, and we do not close it a second time.
    if (t.body.includes(`сделано по карте ${t.head.card}`)) continue;
    const r = done(project, t.id, { all: true });
    if (r.due) patch(find(read(project), t.id), { card: '' });
    comment(project, t.id, r.due ? `срок сдвинут по карте ${t.head.card}` : `сделано по карте ${t.head.card}`);
    out.push(...(r.due ? [t.id] : r.closed));
  }
  return out;
}

/** Return to open. @param {string} project @param {string} ref */
function reopen(project, ref) {
  const t = find(read(project), ref);
  if (t.head.status !== 'сделано') return false;
  patch(t, { status: 'открыто', closed: '' });
  journal(project, stamp(), t, 'снова открыто');
  return true;
}

/** An order number as a string: up to 6 digits after the point, without trailing zeros. @param {number} n */
const ordText = (n) => String(Number(n.toFixed(6)));

/**
 * Moving a branch: the task ref goes under parent ('' is the top level) right after the neighbor after ('' is first).
 * Only the file ref is edited: parent, order and section (a subtask goes into the parent's section, and a top-level one into the section section).
 * order is the midpoint between the neighbors, so we do not touch the neighbors. A loop (a parent inside its own branch) is cut off by edit.
 * @param {string} project @param {string} ref @param {{ parent?: string, after?: string, section?: string }} to
 * @returns {string[]} the fields changed
 */
function move(project, ref, to) {
  const all = read(project);
  const t = find(all, ref);
  const parent = String(to.parent || '');
  if (parent && !all.some((x) => x.id === parent)) throw new Error(`нет дела ${parent}`);
  const section = parent ? (all.find((x) => x.id === parent) || { head: {} }).head.section || '' : String(to.section || '');
  const sibs = (children(all).get(parent) || []).filter((x) => x.id !== ref && (parent || (x.head.section || '') === section));
  const after = String(to.after || '');
  const i = after ? sibs.findIndex((x) => x.id === after) : -1;
  if (after && i < 0) throw new Error(`${after} — не соседа ${ref} на новом месте`);
  const lo = i >= 0 ? +sibs[i].head.order || 0 : null;
  const hi = i + 1 < sibs.length ? +sibs[i + 1].head.order || 0 : null;
  /** @type {number} */
  let ord;
  if (lo === null && hi === null) ord = 1;
  else if (lo === null) ord = /** @type {number} */ (hi) / 2;
  else if (hi === null) ord = Math.floor(lo) + 1;
  else ord = (lo + /** @type {number} */ (hi)) / 2;
  let text = ordText(ord);
  // There is no room between the neighbors (equal order or the six digits ran out): then as it is, and the task number decides the order.
  if ((lo !== null && +text <= lo) || (hi !== null && +text >= hi)) text = ordText(lo !== null ? lo : 0);
  /** @type {Record<string, string>} */
  const set = { parent, order: text };
  if ((t.head.section || '') !== section) set.section = section;
  // It was dropped on its own place (the same parent, section and the neighbor before it), so we do not edit: the diff is empty.
  const cur = (children(all).get(t.head.parent || '') || []).filter((x) => t.head.parent || (x.head.section || '') === (t.head.section || ''));
  const k = cur.findIndex((x) => x.id === ref);
  const prev = k > 0 ? cur[k - 1].id : '';
  if ((t.head.parent || '') === parent && (t.head.section || '') === section && prev === after) return [];
  return edit(project, ref, set);
}

module.exports = { DIR, PALETTE, EDITABLE, attach, detach, filePath, filesOf, COMMENTS, root, read, add, edit, done, reopen, describe, comment, move, toCard, syncCards, cardStatus, bodyOf, nextDue, tree, branch, counts, parse,
  journalOf, months, historyOf, month: () => stamp().slice(0, 7), archive, backup, remove, restore, sections, exportCsv, importCsv, csvRows };
