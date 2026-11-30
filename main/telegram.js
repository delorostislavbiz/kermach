// @ts-check
// Telegram (фаза f23, t1496–t1498): сообщение о вставшей карте доходит, когда человек не у ноутбука, и на него можно ответить с телефона.
// Бот и группа — свои у каждого пользователя (Ростислав 31.10): нашего бота и группы в программе нет.
// t1496 — раздел «Telegram» в «Настройках»: токен бота хранится зашифрованным DPAPI («текущий пользователь Windows»), как ключ «Кредиты API»;
//   открытый токен — только в памяти главного процесса. В settings.json, журналах и папке данных строки токена нет:
//   токен стоит в адресе запроса (/bot<токен>/метод), поэтому каждая строка ошибки перед журналом и окном проходит scrub().
//   Группа и владелец (аккаунт, чьи ответы принимаются) — по сообщению с одноразовым кодом из «Настроек» (t1527): его чат — группа, его автор — владелец.
//   Код из 6 цифр — новый после каждого сохранения токена и по кнопке, живёт до успешной проверки. Личка боту и сообщения без кода владельца не назначают:
//   иначе посторонний, нашедший бота и написавший первым, стал бы владельцем и отвечал бы в карты за человека.
// t1497 — send(): в каждом сообщении — название проекта (прожарка 31.10). Минуты до дубля — dupMin, ими пользуется «Роадмап».
// t1498 — ответ reply на сообщение о карте: только от владельца, только ответом (без reply бот переспрашивает), вопрос «необратимое / прод» —
//   «подтвердите в Kermach». Опрос getUpdates — только пока есть сообщения, которые ждут ответа, и окно проекта их слушает.
// t2176 — вопрос карты человеку: в Telegram уходит блок «### Для человека» (askOf) целиком, варианты — кнопками; ответ — кнопкой, цифрой reply
//   или просто цифрой, если ждёт один вопрос. Блока нет — короткое «откройте Kermach». Сообщения «встала» и автоматизаций (notice) — как раньше.
// Файл — telegram.json папки данных, отдельно от settings.json (тот рассылается окнам целиком). Один offset getUpdates на всё: и «Проверить», и опрос.
// Адрес API подменяется переменной KERMACH_TG_API (проба с подставным сервером), интервал опроса — KERMACH_TG_POLL_MS.
// Electron здесь не нужен: модуль работает под обычным node (проба spikes\t1496-telegram).
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');

/** Минуты до дубля по умолчанию (карта t1496). */
const DUP_DEF = 15;
const DUP_MAX = 1440;
/** Сколько ждать ответа API, мс. */
const API_WAIT = 20000;
/** Сколько помнить отправленные сообщения, ждущие ответа: дольше ответ из Telegram уже не принимается. */
const SENT_KEEP_MS = 3 * 24 * 3600 * 1000;
const SENT_MAX = 200;

/** @type {(m: string) => void} */
let log = () => {};
let file = '';
/** Открытый токен в памяти; '' — ещё не расшифрован или его нет. */
let tokenMem = '';

/**
 * Вопрос карты (t2176): ask — сообщение-вопрос (не «встала»), opts — варианты в том виде, в каком их увидел человек (запоминаются при отправке,
 * из карты при ответе не перечитываются), head — первая строка сообщения для «Принято: …».
 * @typedef {{ n: number, text: string }} Opt
 * @typedef {{ mid: number, project: string, name: string, card: string, irrev: boolean, at: number, ask?: boolean, opts?: Opt[], head?: string }} Sent
 * @typedef {{ enc: string, last4: string, code: string, chat: { id: number, title: string } | null, owner: { id: number, user: string, name: string } | null,
 *   dupMin: number, offset: number, checked: number, sent: Sent[], prevCode: string }} Store
 */

/** @returns {Store} */
const empty = () => ({ enc: '', last4: '', code: '', chat: null, owner: null, dupMin: DUP_DEF, offset: 0, checked: 0, sent: [], prevCode: '' });

/** @param {any} v @param {number} d */
const dupOf = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= DUP_MAX ? n : d; };

/** @param {any} r @returns {Store} */
function clean(r) {
  const o = r && typeof r === 'object' ? r : {};
  const s = empty();
  if (typeof o.enc === 'string' && /^[A-Za-z0-9+/=]{20,20000}$/.test(o.enc)) {
    s.enc = o.enc; s.last4 = typeof o.last4 === 'string' && /^[\w-]{0,4}$/.test(o.last4) ? o.last4 : '';
    s.code = typeof o.code === 'string' && /^\d{6}$/.test(o.code) ? o.code : '';
    s.prevCode = typeof o.prevCode === 'string' && /^\d{6}$/.test(o.prevCode) ? o.prevCode : '';
  }
  if (o.chat && Number.isSafeInteger(o.chat.id)) s.chat = { id: o.chat.id, title: String(o.chat.title || '').slice(0, 200) };
  if (o.owner && Number.isSafeInteger(o.owner.id)) s.owner = { id: o.owner.id, user: String(o.owner.user || '').slice(0, 100), name: String(o.owner.name || '').slice(0, 200) };
  s.dupMin = dupOf(o.dupMin, DUP_DEF);
  s.offset = Number.isSafeInteger(o.offset) && o.offset > 0 ? o.offset : 0;
  s.checked = Number(o.checked) || 0;
  const now = Date.now();
  s.sent = (Array.isArray(o.sent) ? o.sent : [])
    .filter((/** @type {any} */ x) => x && Number.isSafeInteger(x.mid) && typeof x.project === 'string' && /^t\d{1,6}$/.test(String(x.card)) && now - Number(x.at) < SENT_KEEP_MS)
    .map((/** @type {any} */ x) => {
      /** @type {Sent} */
      const e = { mid: x.mid, project: x.project, name: String(x.name || ''), card: String(x.card), irrev: !!x.irrev, at: Number(x.at) };
      if (x.ask) {
        e.ask = true;
        e.opts = (Array.isArray(x.opts) ? x.opts : []).filter((/** @type {any} */ o) => o && Number.isInteger(o.n) && o.n >= 1 && o.n <= 9 && typeof o.text === 'string')
          .map((/** @type {any} */ o) => ({ n: o.n, text: String(o.text).slice(0, 300) })).slice(0, 9);
        e.head = String(x.head || '').slice(0, 300);
      }
      return e;
    })
    .slice(-SENT_MAX);
  return s;
}

/** @returns {Store} */
function read() {
  if (!file) return empty();
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return empty(); }
  try { return clean(JSON.parse(text)); } catch (e) {
    log(`telegram: telegram.json не прочитан (${e instanceof Error ? e.message : e}), настроек нет`);
    return empty();
  }
}

/** @param {Store} s */
function write(s) {
  fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...s }, null, 2));
  fs.renameSync(file + '.tmp', file);
}

/** Строка без токена: токен и всё, что похоже на /bot<токен>/, заменяется на ••••. @param {any} m */
function scrub(m) {
  let s = String(m instanceof Error ? m.message : m);
  if (tokenMem) s = s.split(tokenMem).join('••••');
  return s.replace(/bot\d{5,}:[\w-]{20,}/g, 'bot••••').replace(/\b\d{5,}:[\w-]{30,}\b/g, '••••');
}

/** Метка вместо скрытого секрета в сообщении Telegram (t1933). */
const HIDDEN = '[секрет скрыт]';
/**
 * Текст исходящего сообщения без секретов (t1933): сохранённый токен бота и всё, что похоже на ключи и токены
 * (шаблоны hideSecrets из daemon/secrets.js — общий список, своего здесь нет). Текст агента в режиме «С текстом итога» уходит сюда как есть.
 * @param {any} text @param {string} [tk] токен текущего запроса
 */
function clearOut(text, tk) {
  let s = String(text);
  const toks = [...new Set([tokenMem, tk].filter(Boolean))];
  for (const t of toks) s = s.split(/** @type {string} */ (t)).join(HIDDEN);
  // t1938: ключ с известным началом, разбитый переносом строки, склеиваем до поиска шаблонов — иначе виден хвост или весь ключ.
  // Только если следующая строка похожа на продолжение ключа (есть цифра) или токен бота до переноса неполный: «GitHub», «Authorization» с новой строки — обычный текст.
  s = s.replace(/(?<![A-Za-z0-9_-])((?:sk-|gh[pousr]_|github_pat_|glpat-|xox[abprs]-|AIza|(\d{8,10}):)[A-Za-z0-9_-]+)[ \t]*\r?\n[ \t]*([A-Za-z0-9_-]{4,})(?![A-Za-z0-9_-])/g,
    (g, head, bot, tail) => (/\d/.test(tail) || (bot && head.length - bot.length - 1 < 35) ? head + tail : g));
  try {
    const sec = require('../daemon/secrets');
    s = sec.hideKnown(s, toks); // токен бота с переносом или пробелом внутри (t1938)
    s = sec.hideSecrets(s);
  } catch { /* модуля нет — остаётся scrub ниже */ }
  return scrub(s.replace(/\[REDACTED:[^\]\s]+\]/g, HIDDEN)).replace(/bot••••|••••/g, HIDDEN);
}

/** Что видит окно: без шифровки и токена. @param {Store} [s] */
function info(s = read()) {
  return {
    has: !!s.enc, masked: s.enc ? `••••${s.last4}` : '', chat: s.chat ? s.chat.title || String(s.chat.id) : '',
    owner: s.owner ? (s.owner.user ? `@${s.owner.user}` : s.owner.name || String(s.owner.id)) : '', code: s.enc && !(s.chat && s.owner) ? s.code : '', codeChanged: !!(s.enc && !(s.chat && s.owner) && s.prevCode), dupMin: s.dupMin, dupDef: DUP_DEF, checked: s.checked,
    win: process.platform === 'win32',
  };
}

/** Одноразовый код (t1527): 6 цифр, случайные из crypto. */
const newCode = () => String(require('crypto').randomInt(0, 1000000)).padStart(6, '0');

/** Код есть у каждого токена без владельца: файл t1496 без поля code получает его при первом «get». @param {Store} s @returns {boolean} изменилось */
function ensureCode(s) {
  if (!s.enc || (s.chat && s.owner) || s.code) return false;
  s.code = newCode();
  return true;
}

/** Настроено целиком: токен, группа и владелец. Пустые поля — ничего не уходит (t1497). */
function configured() { const s = read(); return !!(s.enc && s.chat && s.owner); }

/** Минуты до дубля, мс (t1497). */
function dupMs() { return read().dupMin * 60000; }

const PS = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** @param {string} script */
const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');

/** PowerShell: вход через stdin, выход — stdout. В командной строке процесса токена нет. @param {string} script @param {string} input @returns {Promise<string>} */
function ps(script, input) {
  // t1863: сам запуск powershell.exe (CreateProcess, проверка антивирусом) синхронен и держал главный поток 2 с при запуске.
  // Запуск — в рабочем потоке: главный поток только ждёт сообщение. Токен — в workerData, в командной строке его нет.
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)];
  let Worker;
  try { ({ Worker } = require('worker_threads')); } catch { Worker = null; }
  if (!Worker) return psDirect(args, input);
  return new Promise((res, rej) => {
    const w = new Worker(PS_WORKER, { eval: true, workerData: { exe: PS(), args, input } });
    let done = false;
    w.once('message', (/** @type {{ ok: boolean, out: string }} */ m) => { done = true; if (m.ok) res(String(m.out || '').trim()); else rej(new Error(String(m.out).split('\n')[0])); });
    w.once('error', (e) => { if (!done) { done = true; rej(new Error(String(e && e.message).split('\n')[0])); } });
    w.once('exit', () => { if (!done) { done = true; rej(new Error('рабочий поток PowerShell закрылся без ответа')); } });
  });
}

/** Текст рабочего потока ps (t1863): execFile в потоке, ответ — одно сообщение. */
const PS_WORKER = `const { parentPort, workerData: d } = require('worker_threads');
const p = require('child_process').execFile(d.exe, d.args, { windowsHide: true, timeout: 20000 }, (err, out) => {
  parentPort.postMessage(err ? { ok: false, out: String(err.message) } : { ok: true, out: String(out || '') });
});
if (p.stdin) p.stdin.end(d.input);`;

/** Запасной путь без worker_threads. @param {string[]} args @param {string} input @returns {Promise<string>} */
function psDirect(args, input) {
  return new Promise((res, rej) => {
    const p = execFile(PS(), args, { windowsHide: true, timeout: 20000 }, (err, out) => {
      if (err) rej(new Error(String(err.message).split('\n')[0])); else res(String(out || '').trim());
    });
    if (p.stdin) p.stdin.end(input);
  });
}

/** Шифрует DPAPI «текущий пользователь» (как api-key.js). @param {string} token */
async function protect(token) {
  const b = await ps("$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd();"
    + " [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser')))", token);
  if (!/^[A-Za-z0-9+/=]{20,}$/.test(b)) throw new Error('PowerShell не вернул шифровку');
  return b;
}

/** Расшифровка один раз за запуск: дальше токен в памяти. @returns {Promise<string>} */
async function token() {
  if (tokenMem) return tokenMem;
  const s = read();
  if (!s.enc) return '';
  const t = await ps("$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Console]::In.ReadToEnd().Trim();"
    + " [Console]::Out.Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($b),$null,'CurrentUser')))", s.enc);
  tokenMem = t.trim();
  return tokenMem;
}

/** Адрес API: настоящий Telegram или подставной сервер пробы — только http://127.0.0.1[:порт], иначе токен ушёл бы на чужой сервер (t1805). */
const apiBase = () => {
  const own = String(process.env.KERMACH_TG_API || '').trim();
  return (/^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/.test(own) ? own : 'https://api.telegram.org').replace(/\/+$/, '');
};

/**
 * Вызов метода Bot API. Ответ — result или исключение с текстом без токена.
 * @param {string} method @param {Record<string, any>} [body] @param {string} [tk] токен (до сохранения — новый из поля)
 */
async function api(method, body = {}, tk) {
  const t = tk || await token();
  if (!t) throw new Error('токен бота не задан');
  const u = new URL(`${apiBase()}/bot${t}/${method}`);
  if (typeof body.text === 'string') body = { ...body, text: clearOut(body.text, t) };
  const data = Buffer.from(JSON.stringify(body));
  const mod = u.protocol === 'http:' ? http : https;
  return new Promise((res, rej) => {
    const rq = mod.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }, timeout: API_WAIT }, (rs) => {
      let buf = '';
      rs.setEncoding('utf8');
      rs.on('data', (d) => { if (buf.length < 4e6) buf += d; });
      rs.on('end', () => {
        /** @type {any} */
        let j;
        try { j = JSON.parse(buf); } catch { rej(new Error(`Telegram ответил не JSON (HTTP ${rs.statusCode})`)); return; }
        if (j && j.ok) res(j.result);
        else rej(new Error(`Telegram: ${j && j.error_code ? `${j.error_code} ` : ''}${scrub((j && j.description) || `HTTP ${rs.statusCode}`)}`));
      });
    });
    rq.on('timeout', () => rq.destroy(new Error(`Telegram не ответил за ${API_WAIT / 1000} с`)));
    rq.on('error', (e) => rej(new Error(scrub(e.message))));
    rq.end(data);
  });
}

/** Имя аккаунта для подписи. @param {any} f */
const whoOf = (f) => ({ id: Number(f.id), user: String(f.username || ''), name: [f.first_name, f.last_name].filter(Boolean).join(' ') });

/**
 * Новые обновления с общим offset: offset сдвигается и пишется сразу — второй потребитель не получит те же сообщения.
 * @param {string} [tk] @returns {Promise<any[]>}
 */
async function updates(tk) {
  const s = read();
  /** @type {any[]} */
  // t2176: callback_query — нажатия кнопок вариантов; без него в списке Telegram нажатия не присылает.
  const list = await api('getUpdates', { offset: s.offset || undefined, timeout: 0, allowed_updates: ['message', 'edited_message', 'callback_query'] }, tk);
  const arr = Array.isArray(list) ? list : [];
  if (arr.length) {
    const s2 = read();
    s2.offset = Math.max(s2.offset, ...arr.map((u) => Number(u.update_id) + 1));
    write(s2);
  }
  return arr;
}

/**
 * Сохранить (t1496). patch: { token } — новый токен (шифруется, группа и владелец сбрасываются: бот другой); { dupMin }; { clear: true } — удалить всё.
 * Ответ — info() или { error } понятным текстом; при ошибке файл не меняется.
 * @param {any} patch
 */
async function save(patch) {
  const pt = patch && typeof patch === 'object' ? patch : {};
  let s = read();
  if (pt.clear === true) { s = { ...empty(), offset: 0 }; tokenMem = ''; }
  if (typeof pt.token === 'string' && pt.token.trim()) {
    const tk = pt.token.trim();
    if (process.platform !== 'win32') return { error: tr('telegram.err1', 'Хранение токена пока только на Windows') };
    if (!/^\d{5,}:[\w-]{20,200}$/.test(tk)) return { error: tr('telegram.err2', 'Это не похоже на токен бота: он выглядит как 123456789:AAE… (выдаёт @BotFather)') };
    try { s.enc = await protect(tk); } catch (e) { return { error: tr('telegram.err3', 'Токен не зашифрован: {v0}', { v0: scrub(e) }) }; }
    tokenMem = tk;
    s.last4 = tk.slice(-4).replace(/[^\w-]/g, ''); s.prevCode = s.code || s.prevCode; s.code = newCode(); s.chat = null; s.owner = null; s.offset = 0; s.checked = 0; s.sent = [];
  }
  if (pt.dupMin !== undefined) {
    const n = Number(pt.dupMin);
    if (!Number.isFinite(n) || n <= 0 || n > DUP_MAX) return { error: tr('telegram.err4', 'Минуты до дубля — число больше 0 и не больше {DUP_MAX}', { DUP_MAX }) };
    s.dupMin = n;
  }
  try { write(clean(s)); } catch (e) { return { error: tr('telegram.err5', 'telegram.json не записан: {v0}', { v0: scrub(e) }) }; }
  log(`telegram: ${s.enc ? 'токен сохранён (DPAPI)' : 'токена нет'}, группа ${s.chat ? `«${s.chat.title}»` : 'не найдена'}, минуты до дубля ${s.dupMin}`);
  return info();
}

/**
 * «Проверить» (t1496, t1527): группы и владельца нет — ищем сообщение с кодом из «Настроек» в группе (group/supergroup):
 * его чат — группа, его автор — владелец, код гасится. Личка и сообщения без кода не назначают никого. Потом пробное сообщение в группу.
 * Ответ { ok: true, ...info } или { ok: false, error }.
 */
async function check() {
  let s = read();
  if (!s.enc) return { ok: false, error: tr('telegram.err6', 'Токен бота не задан') };
  if (ensureCode(s)) write(clean(s));
  try {
    const me = await api('getMe');
    s = read();
    // t1578: группа уже настроена — обновления не забираем: в них ответы владельца на карты, их разбирает poll().
    const ups = s.chat && s.owner ? [] : await updates();
    if (ups.length) s = read();
    const msgs = ups.map((u) => u && (u.message || u.edited_message)).filter((m) => m && m.chat && m.from && !m.from.is_bot);
    if (!(s.chat && s.owner)) {
      const code = s.code;
      const has = (/** @type {any} */ x) => !!code && new RegExp(`(?<!\\d)${code}(?!\\d)`).test(String(x.text || x.caption || ''));
      const isGroup = (/** @type {any} */ x) => x.chat.type === 'group' || x.chat.type === 'supergroup';
      const m = msgs.find((x) => isGroup(x) && has(x));
      const hasOld = (/** @type {any} */ x) => !!s.prevCode && new RegExp(`(?<!\\d)${s.prevCode}(?!\\d)`).test(String(x.text || x.caption || ''));
      const bot = `@${me && me.username ? me.username : '…'}`;
      if (!m) {
        if (msgs.some((x) => hasOld(x))) return { ok: false, error: tr('telegram.codeChanged', 'Код сменился: в группе стоит старый код {old}, он больше не действует. Новый код — {c}. Напишите его в группе (лучше «Ответить» на сообщение бота) и нажмите «Проверить» ещё раз', { old: s.prevCode, c: code }) };
        const dm = msgs.some((x) => !isGroup(x) && has(x));
        if (dm) log('telegram: «Проверить» — код пришёл в личку боту, а не в группу: владелец не назначен');
        return { ok: false, error: dm
          ? `Группа не найдена: код пришёл боту в личные сообщения. Напишите в своей группе «${bot} ${code}» и нажмите «Проверить» ещё раз`
          : `Группа не найдена. Добавьте бота ${bot} в свою группу, напишите в ней «${bot} ${code}» (код из «Настроек») и нажмите «Проверить» ещё раз` };
      }
      s.chat = { id: Number(m.chat.id), title: String(m.chat.title || m.chat.id) };
      s.owner = whoOf(m.from);
      s.code = ''; s.prevCode = '';
    }
    const ow = s.owner ? (s.owner.user ? `@${s.owner.user}` : s.owner.name) : '';
    await api('sendMessage', { chat_id: s.chat.id, text: `Kermach: проверка связи. Сообщения о вставших картах будут приходить сюда. Ответы принимаю только от ${ow} и только ответом (reply) на сообщение о карте.` });
    // t1578: пока ждали Telegram, poll() и send() могли сдвинуть offset и дописать sent — пишем поверх свежего файла только своё.
    const s2 = read();
    if (s2.enc !== s.enc) return { ok: false, error: tr('telegram.err7', 'Настройки Telegram сменились во время проверки — нажмите «Проверить» ещё раз') };
    s2.chat = s.chat; s2.owner = s.owner; s2.code = s.code; s2.prevCode = s.prevCode; s2.checked = Date.now();
    s = s2;
    write(clean(s));
    log(`telegram: «Проверить» — пробное сообщение ушло в группу «${s.chat.title}», владелец ${ow} (id ${s.owner && s.owner.id})`);
    return { ok: true, ...info(s) };
  } catch (e) {
    const er = scrub(e);
    log(`telegram: «Проверить» — ошибка: ${er}`);
    return { ok: false, error: er };
  }
}

/** Вопрос «необратимое / прод» (t1498): из Telegram на него не отвечают. @param {string} q */
// Границы слова — через \p{L}: у \b без флага u кириллица не буква, и «прод» не находился (проба t1498).
const irreversible = (q) => /необратим|незворотн|irreversib|(?<!\p{L})(?:прод(?:е|а|у|ом)?|prod(?:uction)?)(?!\p{L})|боев(?:ой|ом|ого|ая|ую)\s+(?:сайт|сервер|баз)/iu.test(String(q || ''));

/**
 * Блок для человека в вопросе карты (t2176). Метка — строка-заголовок «### Для человека» на всех четырёх языках промпта (как «Вопрос:»);
 * переведённые метки тоже принимаются: агент мог перевести заголовок вслед за текстом.
 */
const HUMAN_RE = /^#{2,4}\s*(?:Для человека|Для людини|For the human|Für den Menschen)\s*:?\s*$/i;
const ANSWER_RE = /^#{2,3}\s*Ответ (?:человека|главной сессии)/i;
const QUESTION_RE = /^(?:\**Вопрос\**\s*:\s*\S|#{2,3}\s*Вопрос)/i;
/** Вариант «1 — текст» (тире, короткое тире или дефис). */
const OPT_RE = /^\s*([1-9])\s*[—–-]\s*(\S.*?)\s*$/;
/** Пометка рекомендуемого варианта: в ответ, который пишется в карту, не идёт. */
const REC_RE = /\s*[(«]?\s*(?:советую|раджу|recommended|empfohlen)\s*[)»]?\s*$/i;

/**
 * Вопрос карты для Telegram (t2176). Всё считается от последнего раздела «## Ответ …»: блок уже отвеченного вопроса не уходит.
 * whole — весь вопрос от первой строки вопроса (или блока) до конца: по нему проверка «необратимое / прод».
 * human — текст блока без строки кнопок образца «[ 1 ]  [ 2 ]» и без ограды ```; opts — варианты блока по номерам.
 * @param {string} body @returns {{ human: string, opts: Opt[], whole: string }}
 */
function askOf(body) {
  const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
  let a = -1;
  lines.forEach((l, i) => { if (ANSWER_RE.test(l.trim())) a = i; });
  const rest = lines.slice(a + 1);
  const q0 = rest.findIndex((l) => QUESTION_RE.test(l.trim()) || HUMAN_RE.test(l.trim()));
  const whole = q0 < 0 ? '' : rest.slice(q0).join('\n').trim();
  let h = -1;
  rest.forEach((l, i) => { if (HUMAN_RE.test(l.trim())) h = i; });
  if (h < 0) return { human: '', opts: [], whole };
  /** @type {string[]} */
  const out = [];
  for (const l of rest.slice(h + 1)) {
    const t = l.trim();
    if (/^#{1,6}\s/.test(t)) break;
    if (/^```/.test(t) || /^(?:\[\s*\d\s*\]\s*)+$/.test(t)) continue;
    out.push(l.replace(/\s+$/, ''));
  }
  const human = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  /** @type {Opt[]} */
  const opts = [];
  for (const l of human.split('\n')) {
    const m = OPT_RE.exec(l);
    if (m && !opts.some((o) => o.n === Number(m[1]))) opts.push({ n: Number(m[1]), text: m[2] });
  }
  return { human, opts: opts.sort((x, y) => x.n - y.n), whole };
}

/**
 * Сообщение о карте (t1497): «[проект] текст». Ответ — { ok, mid } или { ok: false, error }; не настроено — { ok: false, error: 'не настроено' } без журнала.
 * meta.card — карта, на чьё сообщение ждём ответ; irrev — вопрос «необратимое / прод».
 * @param {{ project: string, name: string, card: string, text: string, irrev?: boolean }} m
 */
/** Текст на языке программы (src/main/i18n.js); под обычным node без Electron — русский. */
function tr(key, ru, vars) { try { return require('./i18n').t(key, ru, vars); } catch { return ru.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m)); } }
const replyHint = () => tr('telegram.replyHint', '\n\nЧтобы ответить, нажмите «Ответить» на это сообщение.');
/**
 * t2176: m.ask — вопрос карты человеку. Уходит блок для человека (m.human) целиком: без «[проект]», номера карты, «ждёт ответа» и подсказки «Ответить».
 * Блока нет — короткое «Агент проекта X ждёт вашего решения, откройте Kermach»; технический текст (m.text) не уходит.
 * Варианты (m.opts) — кнопками с цифрами под сообщением и в запись sent; вопрос «необратимое / прод» — без кнопок, с пометкой «подтвердите в Kermach».
 * @param {{ project: string, name: string, card: string, text: string, irrev?: boolean, ask?: boolean, human?: string, opts?: Opt[] }} m
 */
async function send(m) {
  const s = read();
  if (!(s.enc && s.chat && s.owner)) return { ok: false, error: 'не настроено' };
  const opts = m.ask && !m.irrev && Array.isArray(m.opts) ? m.opts.filter((o) => o && o.n >= 1 && o.n <= 9).slice(0, 9) : [];
  /** @type {Record<string, any>} */
  const extra = {};
  let text;
  if (m.ask) {
    text = String(m.human || '').trim() ? String(m.human).trim().slice(0, 3700) : tr('telegram.askShort', 'Агент проекта «{name}» ждёт вашего решения. Откройте Kermach.', { name: m.name });
    if (m.irrev) text += tr('telegram.irrevNote', '\n\nЭто необратимое действие или боевой сайт — подтвердите в Kermach. Ответ из Telegram здесь не принимается.');
    if (opts.length) extra.reply_markup = { inline_keyboard: [opts.map((o) => ({ text: String(o.n), callback_data: `o:${o.n}` }))] };
  } else text = `[${m.name}] ${m.text}`.slice(0, 3900) + replyHint();
  try {
    const r = await api('sendMessage', { chat_id: s.chat.id, text, ...extra });
    const mid = Number(r && r.message_id);
    const s2 = read();
    /** @type {Sent} */
    const e = { mid, project: m.project, name: m.name, card: m.card, irrev: !!m.irrev, at: Date.now() };
    if (m.ask) { e.ask = true; e.opts = opts; e.head = text.split('\n')[0].slice(0, 300); }
    s2.sent = [...s2.sent.filter((x) => !(x.project === m.project && x.card === m.card)), e];
    write(clean(s2));
    log(`telegram: ${m.card} (${m.name}) — сообщение ушло в группу, №${mid}`);
    kick();
    return { ok: true, mid };
  } catch (e) {
    const er = scrub(e);
    log(`telegram: ${m.card} (${m.name}) — сообщение не ушло: ${er}`);
    return { ok: false, error: er };
  }
}

/**
 * Сообщение без ответа (t1906, автоматизации): текст как есть, без «[проект]» и подсказки «Ответить» — ответа оно не ждёт, в sent не пишется.
 * @param {string} text @returns {Promise<{ ok: boolean, mid?: number, error?: string }>}
 */
async function notice(text) {
  const s = read();
  if (!(s.enc && s.chat && s.owner)) return { ok: false, error: 'не настроено' };
  try {
    const r = await api('sendMessage', { chat_id: s.chat.id, text: String(text).slice(0, 4000) });
    return { ok: true, mid: Number(r && r.message_id) };
  } catch (e) { return { ok: false, error: scrub(e) }; }
}

/** Ответ больше не ждём: человек отреагировал в Kermach или ответ принят. @param {string} project @param {string} card */
function close(project, card) {
  if (!file) return;
  const s = read();
  if (!s.sent.some((x) => x.project === project && x.card === card)) return;
  s.sent = s.sent.filter((x) => !(x.project === project && x.card === card));
  try { write(s); } catch {}
}

/**
 * Слушатели ответов по проектам (t1498): проект → обработчик. Обработчик получает { card, text, from } и отвечает { say } — текст боту в ответ.
 * @type {Map<string, (a: { card: string, text: string, from: any }) => Promise<{ say: string, done?: boolean, saved?: boolean }>>}
 */
const handlers = new Map();
/** @param {string} project @param {(a: { card: string, text: string, from: any }) => Promise<{ say: string, done?: boolean, saved?: boolean }>} fn */
function watch(project, fn) {
  handlers.set(project, fn);
  kick();
  return () => { if (handlers.get(project) === fn) handlers.delete(project); };
}

/** Ответ бота reply на сообщение человека. @param {number} chat @param {number} mid @param {string} text */
async function reply(chat, mid, text) {
  try { await api('sendMessage', { chat_id: chat, text, reply_to_message_id: mid, allow_sending_without_reply: true }); } catch (e) { log(`telegram: ответ бота не ушёл: ${scrub(e)}`); }
}

/** Есть что ждать: сообщения о картах, чьи проекты слушают, и всё настроено. */
const waiting = () => { const s = read(); return !!(s.enc && s.chat && s.owner && s.sent.some((x) => handlers.has(x.project))); };

let polling = false;
/** @type {any} */
let pollTimer = null;
const pollMs = () => { const n = Number(process.env.KERMACH_TG_POLL_MS); return Number.isFinite(n) && n >= 100 ? n : 5000; };

/** Опрос по таймеру — только пока есть что ждать (t1498). */
function kick() {
  if (pollTimer || !file) return;
  if (!waiting()) return;
  pollTimer = setTimeout(async () => { pollTimer = null; await poll(); kick(); }, pollMs());
  if (pollTimer.unref) pollTimer.unref();
}

/** Вариант n запомненного вопроса (t2176). @param {Sent} e @param {number} n */
const optOf = (e, n) => (e.opts || []).find((o) => o.n === n);

/** Ответ на нажатие кнопки: Telegram держит «часики» на кнопке, пока его нет. @param {string} id @param {string} [text] */
async function cbAnswer(id, text) {
  try { await api('answerCallbackQuery', text ? { callback_query_id: id, text: text.slice(0, 190) } : { callback_query_id: id }); } catch (e) { log(`telegram: ответ на нажатие кнопки не ушёл: ${scrub(e)}`); }
}

/** Кнопки под сообщением убрать: вопрос больше не ждёт выбора. @param {number} chat @param {number} mid */
async function dropKeys(chat, mid) {
  try { await api('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: [] } }); } catch (e) { log(`telegram: кнопки не убраны: ${scrub(e)}`); }
}

/**
 * Выбран вариант n (t2176): кнопкой (cb — номер нажатия) или цифрой (rmid — сообщение человека). В карту — полный текст варианта, который человек видел.
 * Записано (saved) — сообщение бота меняется на «Принято: n — …» без кнопок. Не записано — сообщение не трогаем; ответ уже не ждётся (done) — кнопки убираем.
 * @param {Sent} e @param {number} n @param {any} from @param {number} chat @param {number} rmid @param {string} cb
 */
async function choose(e, n, from, chat, rmid, cb) {
  const o = optOf(e, n);
  if (!o) return;
  const said = async (/** @type {string} */ t) => { if (cb) await cbAnswer(cb, t); else await reply(chat, rmid, t); };
  const h = handlers.get(e.project);
  if (!h) { await said(`Окно проекта «${e.name}» закрыто — откройте его в Kermach и ответьте ещё раз.`); return; }
  const pick = `${n} — ${o.text.replace(REC_RE, '').trim()}`;
  /** @type {{ say: string, done?: boolean, saved?: boolean }} */
  let r;
  try { r = await h({ card: e.card, text: `${pick} (Telegram)`, from }); } catch (er) { r = { say: `Ответ не записан: ${scrub(er)}` }; }
  if (r.done) close(e.project, e.card);
  log(`telegram: ${e.card} (${e.name}) — выбран вариант ${n} ${cb ? 'кнопкой' : 'цифрой'}${r.saved ? ', записан в карту' : `, не записан: ${r.say}`}`);
  if (r.saved) {
    try {
      await api('editMessageText', { chat_id: chat, message_id: e.mid, text: `${e.head ? `${e.head}\n\n` : ''}${tr('telegram.accepted', 'Принято: {pick}', { pick })}`, reply_markup: { inline_keyboard: [] } });
    } catch (er) { log(`telegram: сообщение «Принято» не поставлено: ${scrub(er)}`); }
  } else if (r.done) await dropKeys(chat, e.mid);
  if (cb) await cbAnswer(cb, r.saved ? tr('telegram.accepted', 'Принято: {pick}', { pick }) : r.say);
  else await reply(chat, rmid, `[${e.name}] ${r.say}`);
}

/**
 * Нажатие кнопки варианта (t2176). Только владелец и только в своей группе; вопрос «необратимое / прод» — не принимается (кнопок у него нет, но нажатие
 * могло прийти от старого сообщения). Повторное нажатие после записи: записи sent уже нет — «вопрос уже не ждёт ответа», в карту второй раз не пишется.
 * @param {any} q callback_query
 */
async function press(q) {
  const s = read();
  const id = String(q.id || '');
  const msg = q.message;
  if (!msg || !msg.chat || !s.chat || Number(msg.chat.id) !== s.chat.id || !q.from) { if (id) await cbAnswer(id); return; }
  const w = whoOf(q.from);
  if (!s.owner || w.id !== s.owner.id) {
    log(`telegram: нажатие кнопки от чужого аккаунта ${w.user ? `@${w.user}` : w.name || ''} (id ${w.id}) — не принято`);
    await cbAnswer(id, tr('telegram.cbStranger', 'Отвечать может только владелец бота.'));
    return;
  }
  const e = s.sent.find((x) => x.mid === Number(msg.message_id));
  const n = Number((/^o:([1-9])$/.exec(String(q.data || '')) || [])[1]) || 0;
  if (!e || !e.ask) { await cbAnswer(id, tr('telegram.cbGone', 'Этот вопрос уже не ждёт ответа.')); await dropKeys(s.chat.id, Number(msg.message_id)); return; }
  if (e.irrev) {
    log(`telegram: ${e.card} (${e.name}) — нажатие кнопки не принято: вопрос «необратимое / прод»`);
    await cbAnswer(id, tr('telegram.irrevSay', '«{name}»: это необратимое действие или боевой сайт — подтвердите в Kermach.', { name: e.name }));
    return;
  }
  if (!optOf(e, n)) { await cbAnswer(id, tr('telegram.cbGone', 'Этот вопрос уже не ждёт ответа.')); return; }
  await choose(e, n, w, s.chat.id, 0, id);
}

/** Один проход опроса: ответы владельца reply на сообщения о картах — обработчику проекта. */
async function poll() {
  if (polling || !waiting()) return;
  polling = true;
  try {
    const ups = await updates();
    for (const u of ups) {
      if (u && u.callback_query) { await press(u.callback_query); continue; }
      const m = u && u.message;
      const s = read();
      if (!m || !m.chat || !s.chat || Number(m.chat.id) !== s.chat.id || !m.from || m.from.is_bot) continue;
      const w = whoOf(m.from);
      if (!s.owner || w.id !== s.owner.id) {
        log(`telegram: сообщение от чужого аккаунта ${w.user ? `@${w.user}` : w.name || ''} (id ${w.id}) — не принято`);
        continue;
      }
      const text = String(m.text || '').trim();
      const dg = /^[1-9]$/.test(text) ? Number(text) : 0;
      // t2176: просто цифра без reply — ответ, если ждёт ровно один вопрос с таким вариантом; иначе переспрос, как раньше.
      if (!m.reply_to_message && dg) {
        const asks = s.sent.filter((x) => x.ask);
        const one = asks.length === 1 ? asks[0] : null;
        if (one && one.irrev) { await reply(s.chat.id, m.message_id, tr('telegram.irrevSay', '«{name}»: это необратимое действие или боевой сайт — подтвердите в Kermach.', { name: one.name })); continue; }
        if (one && optOf(one, dg)) { await choose(one, dg, w, s.chat.id, m.message_id, ''); continue; }
      }
      if (!m.reply_to_message) { await reply(s.chat.id, m.message_id, 'На какое сообщение отвечаете? Нажмите «Ответить» (reply) на сообщении о карте и напишите ответ.'); continue; }
      const e = s.sent.find((x) => x.mid === Number(m.reply_to_message.message_id));
      if (!e) { await reply(s.chat.id, m.message_id, 'Это сообщение ответа не ждёт. Ответьте (reply) на сообщение о карте, которая ждёт ответа.'); continue; }
      if (e.irrev) {
        log(`telegram: ${e.card} (${e.name}) — ответ из Telegram не принят: вопрос «необратимое / прод»`);
        await reply(s.chat.id, m.message_id, `[${e.name}] ${e.card}: это необратимое действие или прод — подтвердите в Kermach.`);
        continue;
      }
      if (!text) { await reply(s.chat.id, m.message_id, `[${e.name}] ${e.card}: ответ пустой — напишите текст ответа.`); continue; }
      if (dg && e.ask && optOf(e, dg)) { await choose(e, dg, w, s.chat.id, m.message_id, ''); continue; }
      const h = handlers.get(e.project);
      if (!h) { await reply(s.chat.id, m.message_id, `Окно проекта «${e.name}» закрыто — откройте его в Kermach и ответьте ещё раз.`); continue; }
      /** @type {{ say: string, done?: boolean }} */
      let r;
      try { r = await h({ card: e.card, text, from: w }); } catch (er) { r = { say: `Ответ не записан: ${scrub(er)}` }; }
      if (r.done) close(e.project, e.card);
      await reply(s.chat.id, m.message_id, `[${e.name}] ${r.say}`);
    }
  } catch (e) { log(`telegram: опрос — ${scrub(e)}`); } finally { polling = false; }
}

/** Действие окна «Настройки» (t1496) — через канал settings:set (поле telegramOp), своего канала в preload нет. @param {any} op */
function op(op) {
  const o = op && typeof op === 'object' ? op : {};
  if (o.op === 'get') { const s = read(); if (ensureCode(s)) { try { write(clean(s)); } catch {} } return info(s); }
  if (o.op === 'code') return newCodeOp();
  if (o.op === 'save') return save({ token: o.token, dupMin: o.dupMin });
  if (o.op === 'clear') return save({ clear: true });
  if (o.op === 'check') return check();
  return { error: 'неизвестное действие Telegram' };
}

/** Кнопка «Новый код» (t1527): прежний код больше не назначает владельца. */
function newCodeOp() {
  const s = read();
  if (!s.enc) return { error: tr('telegram.err8', 'Токен бота не задан') };
  if (s.chat && s.owner) return info(s);
  s.prevCode = s.code || s.prevCode;
  s.code = newCode();
  try { write(clean(s)); } catch (e) { return { error: tr('telegram.err9', 'telegram.json не записан: {v0}', { v0: scrub(e) }) }; }
  log('telegram: новый код для группы');
  return info(s);
}

/** Папка данных — для проб без Electron. @param {string} dataDir @param {(m: string) => void} [l] */
function init(dataDir, l) {
  file = path.join(dataDir, 'telegram.json');
  if (l) log = (m) => l(scrub(m));
  tokenMem = '';
}

module.exports = { init, op, info, save, check, configured, dupMs, send, notice, close, watch, poll, irreversible, askOf, scrub, DUP_DEF, _ps: ps, _clearOut: clearOut };
