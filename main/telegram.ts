// Telegram (phase f23, t1496-t1498): a message about a stalled card reaches the person when he is away from the laptop, and he can answer it from a phone.
// The bot and the group are each user's own (Rostislav, 31.10): the program has no bot or group of ours.
// t1496 is the Telegram section in Settings: the bot token is stored encrypted with DPAPI ("current Windows user"), like the "API credits" key;
//   the plain token lives only in the main process's memory. There is no token string in settings.json, the journals or the data folder:
//   the token stands in the request address (/bot<token>/method), so every error line passes through scrub() before the journal and the window.
//   The group and the owner (the account whose answers are accepted) come from a message with a one-time code from Settings (t1527): its chat is the group, its author is the owner.
//   The code has 6 digits, is new after every token save and on a button, and lives until a successful check. A private message to the bot and messages without the code do not assign an owner:
//   otherwise a stranger who found the bot and wrote first would become the owner and answer cards in the person's place.
// t1497 is send(): every message carries the project name (the roasting of 31.10). The minutes before a duplicate are dupMin, used by the Roadmap plugin.
// t1498 is a reply to a card message: only from the owner, and only as a reply (without reply the bot asks again); an "irreversible / prod" question gets
//   "confirm in Kermach". getUpdates polling runs only while there are messages waiting for an answer and a project window listens for them.
// t2176 is a card's question to the person: the whole "### For the human" block (askOf) goes to Telegram, with the options as buttons; the answer is a button, a digit as a reply,
//   or just a digit if one question is waiting. With no block, a short "open Kermach". The "stalled" and automation messages (notice) are as before.
// The file is telegram.json in the data folder, separate from settings.json (which is broadcast to windows whole). There is one getUpdates offset for everything: both "Check" and polling.
// The API address is replaced by the variable KERMACH_TG_API (a probe with a fake server), and the polling interval by KERMACH_TG_POLL_MS.
// Electron is not needed here: the module works under plain node (probe spikes\t1496-telegram).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

/** The default minutes before a duplicate (card t1496). */
export const DUP_DEF = 15;
const DUP_MAX = 1440;
/** How long to wait for an API answer, ms. */
const API_WAIT = 20000;
/** How long to remember the sent messages that wait for an answer: after that an answer from Telegram is no longer accepted. */
const SENT_KEEP_MS = 3 * 24 * 3600 * 1000;
const SENT_MAX = 200;

let log: (m: string) => void = () => {};
let file = '';
/** The plain token in memory; '' means not decrypted yet, or there is none. */
let tokenMem = '';

/**
 * A card's question (t2176): ask is a question message (not "stalled"), opts are the options in the form the person saw them (remembered at sending,
 * not reread from the card at answer time), and head is the first line of the message for "Accepted: …".
 */
type Opt = { n: number; text: string };
type Sent = {
  mid: number;
  project: string;
  name: string;
  card: string;
  irrev: boolean;
  at: number;
  ask?: boolean;
  opts?: Opt[];
  head?: string;
};
type Store = {
  enc: string;
  last4: string;
  code: string;
  chat: { id: number; title: string } | null;
  owner: { id: number; user: string; name: string } | null;
  dupMin: number;
  offset: number;
  checked: number;
  sent: Sent[];
  prevCode: string;
};

/** @returns {Store} */
const empty = (): Store => ({
  enc: '',
  last4: '',
  code: '',
  chat: null,
  owner: null,
  dupMin: DUP_DEF,
  offset: 0,
  checked: 0,
  sent: [],
  prevCode: '',
});

/** @param {any} v @param {number} d */
const dupOf = (v: any, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= DUP_MAX ? n : d;
};

/** @param {any} r @returns {Store} */
function clean(r: any): Store {
  const o = r && typeof r === 'object' ? r : {};
  const s = empty();
  if (typeof o.enc === 'string' && /^[A-Za-z0-9+/=]{20,20000}$/.test(o.enc)) {
    s.enc = o.enc;
    s.last4 = typeof o.last4 === 'string' && /^[\w-]{0,4}$/.test(o.last4) ? o.last4 : '';
    s.code = typeof o.code === 'string' && /^\d{6}$/.test(o.code) ? o.code : '';
    s.prevCode = typeof o.prevCode === 'string' && /^\d{6}$/.test(o.prevCode) ? o.prevCode : '';
  }
  if (o.chat && Number.isSafeInteger(o.chat.id))
    s.chat = { id: o.chat.id, title: String(o.chat.title || '').slice(0, 200) };
  if (o.owner && Number.isSafeInteger(o.owner.id))
    s.owner = {
      id: o.owner.id,
      user: String(o.owner.user || '').slice(0, 100),
      name: String(o.owner.name || '').slice(0, 200),
    };
  s.dupMin = dupOf(o.dupMin, DUP_DEF);
  s.offset = Number.isSafeInteger(o.offset) && o.offset > 0 ? o.offset : 0;
  s.checked = Number(o.checked) || 0;
  const now = Date.now();
  s.sent = (Array.isArray(o.sent) ? o.sent : [])
    .filter(
      (x: any) =>
        x &&
        Number.isSafeInteger(x.mid) &&
        typeof x.project === 'string' &&
        /^t\d{1,6}$/.test(String(x.card)) &&
        now - Number(x.at) < SENT_KEEP_MS,
    )
    .map((x: any) => {
      const e: Sent = {
        mid: x.mid,
        project: x.project,
        name: String(x.name || ''),
        card: String(x.card),
        irrev: !!x.irrev,
        at: Number(x.at),
      };
      if (x.ask) {
        e.ask = true;
        e.opts = (Array.isArray(x.opts) ? x.opts : [])
          .filter((o: any) => o && Number.isInteger(o.n) && o.n >= 1 && o.n <= 9 && typeof o.text === 'string')
          .map((o: any) => ({ n: o.n, text: String(o.text).slice(0, 300) }))
          .slice(0, 9);
        e.head = String(x.head || '').slice(0, 300);
      }
      return e;
    })
    .slice(-SENT_MAX);
  return s;
}

/** @returns {Store} */
function read(): Store {
  if (!file) return empty();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return empty();
  }
  try {
    return clean(JSON.parse(text));
  } catch (e) {
    log(`telegram: telegram.json не прочитан (${e instanceof Error ? e.message : e}), настроек нет`);
    return empty();
  }
}

/** @param {Store} s */
function write(s: Store) {
  fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, ...s }, null, 2));
  fs.renameSync(file + '.tmp', file);
}

/** A string without the token: the token and anything that looks like /bot<token>/ is replaced by ••••. @param {any} m */
function scrub(m: any) {
  let s = String(m instanceof Error ? m.message : m);
  if (tokenMem) s = s.split(tokenMem).join('••••');
  return s.replace(/bot\d{5,}:[\w-]{20,}/g, 'bot••••').replace(/\b\d{5,}:[\w-]{30,}\b/g, '••••');
}

/** The marker in place of a hidden secret in a Telegram message (t1933). */
const HIDDEN = '[секрет скрыт]';
/**
 * The text of an outgoing message without secrets (t1933): the saved bot token and anything that looks like keys and tokens
 * (the hideSecrets patterns from daemon/secrets.js, a shared list with none of our own here). The agent's text in the "With the result text" mode arrives here as is.
 * @param {any} text @param {string} [tk] the token of the current request
 */
function clearOut(text: any, tk?: string) {
  let s = String(text);
  const toks = [...new Set([tokenMem, tk].filter(Boolean))];
  for (const t of toks) s = s.split(t as string).join(HIDDEN);
  // t1938: a key with a known beginning that is split by a line break is joined before the pattern search, otherwise its tail or the whole key is visible.
  // Only if the next line looks like a continuation of the key (it has a digit) or the bot token before the break is incomplete: "GitHub" or "Authorization" on a new line is ordinary text.
  s = s.replace(
    /(?<![A-Za-z0-9_-])((?:sk-|gh[pousr]_|github_pat_|glpat-|xox[abprs]-|AIza|(\d{8,10}):)[A-Za-z0-9_-]+)[ \t]*\r?\n[ \t]*([A-Za-z0-9_-]{4,})(?![A-Za-z0-9_-])/g,
    (g, head, bot, tail) => (/\d/.test(tail) || (bot && head.length - bot.length - 1 < 35) ? head + tail : g),
  );
  try {
    const sec = require('../daemon/secrets');
    s = sec.hideKnown(s, toks); // a bot token with a line break or a space inside (t1938)
    s = sec.hideSecrets(s);
  } catch {
    /* if the module is missing, the scrub below remains */
  }
  return scrub(s.replace(/\[REDACTED:[^\]\s]+\]/g, HIDDEN)).replace(/bot••••|••••/g, HIDDEN);
}

/** What the window sees: without the ciphertext and the token. @param {Store} [s] */
function info(s: Store = read()) {
  return {
    has: !!s.enc,
    masked: s.enc ? `••••${s.last4}` : '',
    chat: s.chat ? s.chat.title || String(s.chat.id) : '',
    owner: s.owner ? (s.owner.user ? `@${s.owner.user}` : s.owner.name || String(s.owner.id)) : '',
    code: s.enc && !(s.chat && s.owner) ? s.code : '',
    codeChanged: !!(s.enc && !(s.chat && s.owner) && s.prevCode),
    dupMin: s.dupMin,
    dupDef: DUP_DEF,
    checked: s.checked,
    win: process.platform === 'win32',
  };
}

/** A one-time code (t1527): 6 digits, random from crypto. */
const newCode = () => String(require('crypto').randomInt(0, 1000000)).padStart(6, '0');

/** Every token without an owner has a code: a t1496 file without the code field gets one at the first "get". @param {Store} s @returns {boolean} whether it changed */
function ensureCode(s: Store): boolean {
  if (!s.enc || (s.chat && s.owner) || s.code) return false;
  s.code = newCode();
  return true;
}

/** Fully configured: a token, a group and an owner. With empty fields nothing is sent (t1497). */
function configured() {
  const s = read();
  return !!(s.enc && s.chat && s.owner);
}

/** The minutes before a duplicate, in ms (t1497). */
function dupMs() {
  return read().dupMin * 60000;
}

const PS = () =>
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** @param {string} script */
const encoded = (script: string) => Buffer.from(script, 'utf16le').toString('base64');

/** PowerShell: input through stdin, output through stdout. The process command line holds no token. @param {string} script @param {string} input @returns {Promise<string>} */
function ps(script: string, input: string): Promise<string> {
  // t1863: the launch of powershell.exe itself (CreateProcess, an antivirus check) is synchronous and held the main thread for 2 s at startup.
  // The launch is in a worker thread: the main thread only waits for a message. The token is in workerData, and not in the command line.
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(script)];
  let Worker;
  try {
    ({ Worker } = require('worker_threads'));
  } catch {
    Worker = null;
  }
  if (!Worker) return psDirect(args, input);
  return new Promise((res, rej) => {
    const w = new Worker(PS_WORKER, { eval: true, workerData: { exe: PS(), args, input } });
    let done = false;
    w.once('message', (m: { ok: boolean; out: string }) => {
      done = true;
      if (m.ok) res(String(m.out || '').trim());
      else rej(new Error(String(m.out).split('\n')[0]));
    });
    w.once('error', (e: Error) => {
      if (!done) {
        done = true;
        rej(new Error(String(e && e.message).split('\n')[0]));
      }
    });
    w.once('exit', () => {
      if (!done) {
        done = true;
        rej(new Error('рабочий поток PowerShell закрылся без ответа'));
      }
    });
  });
}

/** The text of the ps worker thread (t1863): execFile in a thread, with the answer as one message. */
const PS_WORKER = `const { parentPort, workerData: d } = require('worker_threads');
const p = require('child_process').execFile(d.exe, d.args, { windowsHide: true, timeout: 20000 }, (err, out) => {
  parentPort.postMessage(err ? { ok: false, out: String(err.message) } : { ok: true, out: String(out || '') });
});
if (p.stdin) p.stdin.end(d.input);`;

/** The fallback path without worker_threads. @param {string[]} args @param {string} input @returns {Promise<string>} */
function psDirect(args: string[], input: string): Promise<string> {
  return new Promise((res, rej) => {
    const p = execFile(PS(), args, { windowsHide: true, timeout: 20000 }, (err: any, out: any) => {
      if (err) rej(new Error(String(err.message).split('\n')[0]));
      else res(String(out || '').trim());
    });
    if (p.stdin) p.stdin.end(input);
  });
}

/** Encrypts with DPAPI "current user" (as in api-key.js). @param {string} token */
async function protect(token: string) {
  const b = await ps(
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd();" +
      " [Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($t),$null,'CurrentUser')))",
    token,
  );
  if (!/^[A-Za-z0-9+/=]{20,}$/.test(b)) throw new Error('PowerShell не вернул шифровку');
  return b;
}

/** Decryption once per launch: after that the token is in memory. @returns {Promise<string>} */
async function token(): Promise<string> {
  if (tokenMem) return tokenMem;
  const s = read();
  if (!s.enc) return '';
  const t = await ps(
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Console]::In.ReadToEnd().Trim();" +
      " [Console]::Out.Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($b),$null,'CurrentUser')))",
    s.enc,
  );
  tokenMem = t.trim();
  return tokenMem;
}

/** The API address: the real Telegram or a probe's fake server, only http://127.0.0.1[:port], otherwise the token would go to a foreign server (t1805). */
const apiBase = () => {
  const own = String(process.env.KERMACH_TG_API || '').trim();
  return (/^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/.test(own) ? own : 'https://api.telegram.org').replace(/\/+$/, '');
};

/**
 * A call of a Bot API method. The answer is result, or an exception with text that holds no token.
 * @param {string} method @param {Record<string, any>} [body] @param {string} [tk] the token (before saving, the new one from the field)
 */
async function api(method: string, body: Record<string, any> = {}, tk?: string) {
  const t = tk || (await token());
  if (!t) throw new Error('токен бота не задан');
  const u = new URL(`${apiBase()}/bot${t}/${method}`);
  if (typeof body.text === 'string') body = { ...body, text: clearOut(body.text, t) };
  const data = Buffer.from(JSON.stringify(body));
  // The request is the Http adapter (main/processes.ts, Migration 04 S7; MainRuntime's in the app process). API_WAIT stays the request's own
  // timeout (no socket activity for that long), as before: a wait on Effect's clock would be a limit on the whole call, another behaviour.
  let rs: { status: number; body: string };
  try {
    rs = await require('./processes')
      .httpAdapter()
      .request(
        u,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': data.length },
          idleMs: API_WAIT,
          idleMessage: `Telegram не ответил за ${API_WAIT / 1000} с`,
          maxBody: 4e6,
        },
        data,
      );
  } catch (e) {
    throw new Error(scrub((e as any).message));
  }
  let j: any;
  try {
    j = JSON.parse(rs.body);
  } catch {
    throw new Error(`Telegram ответил не JSON (HTTP ${rs.status})`);
  }
  if (j && j.ok) return j.result;
  throw new Error(
    `Telegram: ${j && j.error_code ? `${j.error_code} ` : ''}${scrub((j && j.description) || `HTTP ${rs.status}`)}`,
  );
}

/** The account name for a caption. @param {any} f */
const whoOf = (f: any) => ({
  id: Number(f.id),
  user: String(f.username || ''),
  name: [f.first_name, f.last_name].filter(Boolean).join(' '),
});

/**
 * New updates with a shared offset: the offset is advanced and written at once, so a second consumer does not get the same messages.
 * @param {string} [tk] @returns {Promise<any[]>}
 */
async function updates(tk?: string): Promise<any[]> {
  const s = read();
  /** @type {any[]} */
  // t2176: callback_query is the presses of the option buttons; without it in the list, Telegram does not send presses.
  const list = await api(
    'getUpdates',
    { offset: s.offset || undefined, timeout: 0, allowed_updates: ['message', 'edited_message', 'callback_query'] },
    tk,
  );
  const arr = Array.isArray(list) ? list : [];
  if (arr.length) {
    const s2 = read();
    s2.offset = Math.max(s2.offset, ...arr.map((u) => Number(u.update_id) + 1));
    write(s2);
  }
  return arr;
}

/**
 * Save (t1496). patch: { token } is a new token (it is encrypted, and the group and owner are reset since the bot is different); { dupMin }; { clear: true } deletes everything.
 * The answer is info() or { error } in plain text; on an error the file does not change.
 * @param {any} patch
 */
async function save(patch: any) {
  const pt = patch && typeof patch === 'object' ? patch : {};
  let s = read();
  if (pt.clear === true) {
    s = { ...empty(), offset: 0 };
    tokenMem = '';
  }
  if (typeof pt.token === 'string' && pt.token.trim()) {
    const tk = pt.token.trim();
    if (process.platform !== 'win32') return { error: tr('telegram.err1', 'Хранение токена пока только на Windows') };
    if (!/^\d{5,}:[\w-]{20,200}$/.test(tk))
      return {
        error: tr('telegram.err2', 'Это не похоже на токен бота: он выглядит как 123456789:AAE… (выдаёт @BotFather)'),
      };
    try {
      s.enc = await protect(tk);
    } catch (e) {
      return { error: tr('telegram.err3', 'Токен не зашифрован: {v0}', { v0: scrub(e) }) };
    }
    tokenMem = tk;
    s.last4 = tk.slice(-4).replace(/[^\w-]/g, '');
    s.prevCode = s.code || s.prevCode;
    s.code = newCode();
    s.chat = null;
    s.owner = null;
    s.offset = 0;
    s.checked = 0;
    s.sent = [];
  }
  if (pt.dupMin !== undefined) {
    const n = Number(pt.dupMin);
    if (!Number.isFinite(n) || n <= 0 || n > DUP_MAX)
      return { error: tr('telegram.err4', 'Минуты до дубля — число больше 0 и не больше {DUP_MAX}', { DUP_MAX }) };
    s.dupMin = n;
  }
  try {
    write(clean(s));
  } catch (e) {
    return { error: tr('telegram.err5', 'telegram.json не записан: {v0}', { v0: scrub(e) }) };
  }
  log(
    `telegram: ${s.enc ? 'токен сохранён (DPAPI)' : 'токена нет'}, группа ${s.chat ? `«${s.chat.title}»` : 'не найдена'}, минуты до дубля ${s.dupMin}`,
  );
  return info();
}

/**
 * "Check" (t1496, t1527): if there is no group and owner, we look for a message with the code from Settings in a group (group/supergroup):
 * its chat is the group, its author is the owner, and the code is consumed. A private chat and messages without the code assign nobody. Then a test message goes to the group.
 * The answer is { ok: true, ...info } or { ok: false, error }.
 */
async function check() {
  let s = read();
  if (!s.enc) return { ok: false, error: tr('telegram.err6', 'Токен бота не задан') };
  if (ensureCode(s)) write(clean(s));
  try {
    const me = await api('getMe');
    s = read();
    // t1578: the group is already configured, so we do not take the updates: they hold the owner's answers to cards, and poll() handles them.
    const ups = s.chat && s.owner ? [] : await updates();
    if (ups.length) s = read();
    const msgs = ups
      .map((u) => u && (u.message || u.edited_message))
      .filter((m) => m && m.chat && m.from && !m.from.is_bot);
    if (!(s.chat && s.owner)) {
      const code = s.code;
      const has = (x: any) => !!code && new RegExp(`(?<!\\d)${code}(?!\\d)`).test(String(x.text || x.caption || ''));
      const isGroup = (x: any) => x.chat.type === 'group' || x.chat.type === 'supergroup';
      const m = msgs.find((x) => isGroup(x) && has(x));
      const hasOld = (x: any) =>
        !!s.prevCode && new RegExp(`(?<!\\d)${s.prevCode}(?!\\d)`).test(String(x.text || x.caption || ''));
      const bot = `@${me && me.username ? me.username : '…'}`;
      if (!m) {
        if (msgs.some((x) => hasOld(x)))
          return {
            ok: false,
            error: tr(
              'telegram.codeChanged',
              'Код сменился: в группе стоит старый код {old}, он больше не действует. Новый код — {c}. Напишите его в группе (лучше «Ответить» на сообщение бота) и нажмите «Проверить» ещё раз',
              { old: s.prevCode, c: code },
            ),
          };
        const dm = msgs.some((x) => !isGroup(x) && has(x));
        if (dm) log('telegram: «Проверить» — код пришёл в личку боту, а не в группу: владелец не назначен');
        return {
          ok: false,
          error: dm
            ? `Группа не найдена: код пришёл боту в личные сообщения. Напишите в своей группе «${bot} ${code}» и нажмите «Проверить» ещё раз`
            : `Группа не найдена. Добавьте бота ${bot} в свою группу, напишите в ней «${bot} ${code}» (код из «Настроек») и нажмите «Проверить» ещё раз`,
        };
      }
      s.chat = { id: Number(m.chat.id), title: String(m.chat.title || m.chat.id) };
      s.owner = whoOf(m.from);
      s.code = '';
      s.prevCode = '';
    }
    const ow = s.owner ? (s.owner.user ? `@${s.owner.user}` : s.owner.name) : '';
    await api('sendMessage', {
      chat_id: s.chat.id,
      text: `Kermach: проверка связи. Сообщения о вставших картах будут приходить сюда. Ответы принимаю только от ${ow} и только ответом (reply) на сообщение о карте.`,
    });
    // t1578: while we waited for Telegram, poll() and send() could advance the offset and append to sent, so over the fresh file we write only our own part.
    const s2 = read();
    if (s2.enc !== s.enc)
      return {
        ok: false,
        error: tr('telegram.err7', 'Настройки Telegram сменились во время проверки — нажмите «Проверить» ещё раз'),
      };
    s2.chat = s.chat;
    s2.owner = s.owner;
    s2.code = s.code;
    s2.prevCode = s.prevCode;
    s2.checked = Date.now();
    s = s2;
    write(clean(s));
    log(
      `telegram: «Проверить» — пробное сообщение ушло в группу «${s.chat!.title}», владелец ${ow} (id ${s.owner && s.owner.id})`,
    );
    return { ok: true, ...info(s) };
  } catch (e) {
    const er = scrub(e);
    log(`telegram: «Проверить» — ошибка: ${er}`);
    return { ok: false, error: er };
  }
}

/** An "irreversible / prod" question (t1498): it is not answered from Telegram. @param {string} q */
// Word boundaries use \p{L}: without the u flag \b does not treat Cyrillic as letters, and the Russian word for production was not found (probe t1498).
const irreversible = (q: unknown) =>
  /необратим|незворотн|irreversib|(?<!\p{L})(?:прод(?:е|а|у|ом)?|prod(?:uction)?)(?!\p{L})|боев(?:ой|ом|ого|ая|ую)\s+(?:сайт|сервер|баз)/iu.test(
    String(q || ''),
  );

/**
 * The block for the human in a card's question (t2176). The label is the heading line "### For the human" in all four prompt languages (like "Question:");
 * translated labels are accepted too: the agent could have translated the heading along with the text.
 */
const HUMAN_RE = /^#{2,4}\s*(?:Для человека|Для людини|For the human|Für den Menschen)\s*:?\s*$/i;
const ANSWER_RE = /^#{2,3}\s*Ответ (?:человека|главной сессии)/i;
const QUESTION_RE = /^(?:\**Вопрос\**\s*:\s*\S|#{2,3}\s*Вопрос)/i;
/** An option "1 - text" (an em dash, an en dash or a hyphen). */
const OPT_RE = /^\s*([1-9])\s*[—–-]\s*(\S.*?)\s*$/;
/** The mark of the recommended option: it does not go into the answer written to the card. */
const REC_RE = /\s*[(«]?\s*(?:советую|раджу|recommended|empfohlen)\s*[)»]?\s*$/i;

/**
 * A card's question for Telegram (t2176). Everything is counted from the last "## Answer …" section: the block of an already answered question is not sent.
 * whole is the whole question from the first line of the question (or block) to the end: the "irreversible / prod" check runs on it.
 * human is the block text without the sample button line "[ 1 ]  [ 2 ]" and without the ``` fence; opts are the block's options by number.
 * @param {string} body @returns {{ human: string, opts: Opt[], whole: string }}
 */
function askOf(body: string): { human: string; opts: Opt[]; whole: string } {
  const lines = String(body || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  let a = -1;
  lines.forEach((l, i) => {
    if (ANSWER_RE.test(l.trim())) a = i;
  });
  const rest = lines.slice(a + 1);
  const q0 = rest.findIndex((l) => QUESTION_RE.test(l.trim()) || HUMAN_RE.test(l.trim()));
  const whole = q0 < 0 ? '' : rest.slice(q0).join('\n').trim();
  let h = -1;
  rest.forEach((l, i) => {
    if (HUMAN_RE.test(l.trim())) h = i;
  });
  if (h < 0) return { human: '', opts: [], whole };
  const out: string[] = [];
  for (const l of rest.slice(h + 1)) {
    const t = l.trim();
    if (/^#{1,6}\s/.test(t)) break;
    if (/^```/.test(t) || /^(?:\[\s*\d\s*\]\s*)+$/.test(t)) continue;
    out.push(l.replace(/\s+$/, ''));
  }
  const human = out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const opts: Opt[] = [];
  for (const l of human.split('\n')) {
    const m = OPT_RE.exec(l);
    if (m && !opts.some((o) => o.n === Number(m[1]))) opts.push({ n: Number(m[1]), text: m[2]! });
  }
  return { human, opts: opts.sort((x, y) => x.n - y.n), whole };
}

/**
 * A message about a card (t1497): "[project] text". The answer is { ok, mid } or { ok: false, error }; if not configured, { ok: false, error: <the Russian "not configured"> } with no journal line.
 * meta.card is the card whose message we wait on for an answer; irrev is an "irreversible / prod" question.
 * @param {{ project: string, name: string, card: string, text: string, irrev?: boolean }} m
 */
/** Text in the program language (src/main/i18n.js); under plain node without Electron it is Russian. */
function tr(key: string, ru: string, vars?: any): string {
  try {
    return require('./i18n').t(key, ru, vars);
  } catch {
    return ru.replace(/\{(\w+)\}/g, (m: string, k: string) => (vars && k in vars ? String(vars[k]) : m));
  }
}
const replyHint = () => tr('telegram.replyHint', '\n\nЧтобы ответить, нажмите «Ответить» на это сообщение.');
/**
 * t2176: m.ask is a card's question to the person. The whole human block (m.human) goes out, without "[project]", the card number, "waiting for an answer" and the "Reply" hint.
 * With no block, a short "The agent of project X is waiting for your decision, open Kermach"; the technical text (m.text) is not sent.
 * The options (m.opts) go as buttons with digits under the message and into the sent record; an "irreversible / prod" question has no buttons and carries a "confirm in Kermach" note.
 * @param {{ project: string, name: string, card: string, text: string, irrev?: boolean, ask?: boolean, human?: string, opts?: Opt[] }} m
 */
async function send(m: {
  project: string;
  name: string;
  card: string;
  text: string;
  irrev?: boolean;
  ask?: boolean;
  human?: string;
  opts?: Opt[];
}) {
  const s = read();
  if (!(s.enc && s.chat && s.owner)) return { ok: false, error: 'не настроено' };
  const opts =
    m.ask && !m.irrev && Array.isArray(m.opts) ? m.opts.filter((o) => o && o.n >= 1 && o.n <= 9).slice(0, 9) : [];
  const extra: Record<string, any> = {};
  let text;
  if (m.ask) {
    text = String(m.human || '').trim()
      ? String(m.human).trim().slice(0, 3700)
      : tr('telegram.askShort', 'Агент проекта «{name}» ждёт вашего решения. Откройте Kermach.', { name: m.name });
    if (m.irrev)
      text += tr(
        'telegram.irrevNote',
        '\n\nЭто необратимое действие или боевой сайт — подтвердите в Kermach. Ответ из Telegram здесь не принимается.',
      );
    if (opts.length)
      extra.reply_markup = { inline_keyboard: [opts.map((o) => ({ text: String(o.n), callback_data: `o:${o.n}` }))] };
  } else text = `[${m.name}] ${m.text}`.slice(0, 3900) + replyHint();
  try {
    const r = await api('sendMessage', { chat_id: s.chat.id, text, ...extra });
    const mid = Number(r && r.message_id);
    const s2 = read();
    const e: Sent = { mid, project: m.project, name: m.name, card: m.card, irrev: !!m.irrev, at: Date.now() };
    if (m.ask) {
      e.ask = true;
      e.opts = opts;
      e.head = text.split('\n')[0]!.slice(0, 300);
    }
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
 * A message with no answer expected (t1906, automations): the text as is, without "[project]" and the "Reply" hint; it waits for no answer and is not written to sent.
 * @param {string} text @returns {Promise<{ ok: boolean, mid?: number, error?: string }>}
 */
async function notice(text: string): Promise<{ ok: boolean; mid?: number; error?: string }> {
  const s = read();
  if (!(s.enc && s.chat && s.owner)) return { ok: false, error: 'не настроено' };
  try {
    const r = await api('sendMessage', { chat_id: s.chat.id, text: String(text).slice(0, 4000) });
    return { ok: true, mid: Number(r && r.message_id) };
  } catch (e) {
    return { ok: false, error: scrub(e) };
  }
}

/** We no longer wait for an answer: the person reacted in Kermach, or the answer was accepted. @param {string} project @param {string} card */
function close(project: string, card: string) {
  if (!file) return;
  const s = read();
  if (!s.sent.some((x) => x.project === project && x.card === card)) return;
  s.sent = s.sent.filter((x) => !(x.project === project && x.card === card));
  try {
    write(s);
  } catch {}
}

/**
 * The answer listeners by project (t1498): project to handler. The handler receives { card, text, from } and returns { say }, the text for the bot's reply.
 * @type {Map<string, (a: { card: string, text: string, from: any }) => Promise<{ say: string, done?: boolean, saved?: boolean }>>}
 */
const handlers = new Map();
/** @param {string} project @param {(a: { card: string, text: string, from: any }) => Promise<{ say: string, done?: boolean, saved?: boolean }>} fn */
function watch(
  project: string,
  fn: (a: { card: string; text: string; from: any }) => Promise<{ say: string; done?: boolean; saved?: boolean }>,
) {
  handlers.set(project, fn);
  kick();
  return () => {
    if (handlers.get(project) === fn) handlers.delete(project);
  };
}

/** The bot's reply to a person's message. @param {number} chat @param {number} mid @param {string} text */
async function reply(chat: number, mid: number, text: string) {
  try {
    await api('sendMessage', { chat_id: chat, text, reply_to_message_id: mid, allow_sending_without_reply: true });
  } catch (e) {
    log(`telegram: ответ бота не ушёл: ${scrub(e)}`);
  }
}

/** There is something to wait for: messages about cards whose projects are listening, and everything is configured. */
const waiting = () => {
  const s = read();
  return !!(s.enc && s.chat && s.owner && s.sent.some((x) => handlers.has(x.project)));
};

let polling = false;
const pollMs = () => {
  const n = Number(process.env.KERMACH_TG_POLL_MS);
  return Number.isFinite(n) && n >= 100 ? n : 5000;
};

let loop: { kick: () => void } | null = null;
/**
 * Polling on a timer, only while there is something to wait for (t1498). The loop is main/telegram-poll.ts on Effect's
 * clock since Migration 04 S7, made at the first kick, so a process that never polls does not load Effect.
 */
function kick() {
  if (!loop && !file) return;
  if (!loop)
    loop = require('./telegram-poll')
      .telegramPoll()
      .makePollLoop({ can: () => !!file && waiting(), poll, pollMs });
  loop!.kick();
}

/** Option n of a remembered question (t2176). @param {Sent} e @param {number} n */
const optOf = (e: Sent, n: number) => (e.opts || []).find((o: Opt) => o.n === n);

/** An answer to a button press: Telegram keeps a "clock" on the button until there is one. @param {string} id @param {string} [text] */
async function cbAnswer(id: string, text?: string) {
  try {
    await api(
      'answerCallbackQuery',
      text ? { callback_query_id: id, text: text.slice(0, 190) } : { callback_query_id: id },
    );
  } catch (e) {
    log(`telegram: ответ на нажатие кнопки не ушёл: ${scrub(e)}`);
  }
}

/** Remove the buttons under a message: the question no longer waits for a choice. @param {number} chat @param {number} mid */
async function dropKeys(chat: number, mid: number) {
  try {
    await api('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: [] } });
  } catch (e) {
    log(`telegram: кнопки не убраны: ${scrub(e)}`);
  }
}

/**
 * Option n was chosen (t2176): by a button (cb is the press id) or by a digit (rmid is the person's message). The card gets the full text of the option the person saw.
 * If saved, the bot's message changes to "Accepted: n - …" without buttons. If not saved, we leave the message alone; if an answer is no longer awaited (done), we remove the buttons.
 * @param {Sent} e @param {number} n @param {any} from @param {number} chat @param {number} rmid @param {string} cb
 */
async function choose(e: Sent, n: number, from: any, chat: number, rmid: number, cb: string) {
  const o = optOf(e, n);
  if (!o) return;
  const said = async (t: string) => {
    if (cb) await cbAnswer(cb, t);
    else await reply(chat, rmid, t);
  };
  const h = handlers.get(e.project);
  if (!h) {
    await said(`Окно проекта «${e.name}» закрыто — откройте его в Kermach и ответьте ещё раз.`);
    return;
  }
  const pick = `${n} — ${o.text.replace(REC_RE, '').trim()}`;
  let r: { say: string; done?: boolean; saved?: boolean };
  try {
    r = await h({ card: e.card, text: `${pick} (Telegram)`, from });
  } catch (er) {
    r = { say: `Ответ не записан: ${scrub(er)}` };
  }
  if (r.done) close(e.project, e.card);
  log(
    `telegram: ${e.card} (${e.name}) — выбран вариант ${n} ${cb ? 'кнопкой' : 'цифрой'}${r.saved ? ', записан в карту' : `, не записан: ${r.say}`}`,
  );
  if (r.saved) {
    try {
      await api('editMessageText', {
        chat_id: chat,
        message_id: e.mid,
        text: `${e.head ? `${e.head}\n\n` : ''}${tr('telegram.accepted', 'Принято: {pick}', { pick })}`,
        reply_markup: { inline_keyboard: [] },
      });
    } catch (er) {
      log(`telegram: сообщение «Принято» не поставлено: ${scrub(er)}`);
    }
  } else if (r.done) await dropKeys(chat, e.mid);
  if (cb) await cbAnswer(cb, r.saved ? tr('telegram.accepted', 'Принято: {pick}', { pick }) : r.say);
  else await reply(chat, rmid, `[${e.name}] ${r.say}`);
}

/**
 * A press of an option button (t2176). Only the owner and only in his own group; an "irreversible / prod" question is not accepted (it has no buttons, but a press
 * could have come from an old message). A repeated press after the write: the sent record is already gone, so "the question no longer waits for an answer", and nothing is written to the card a second time.
 * @param {any} q callback_query
 */
async function press(q: any) {
  const s = read();
  const id = String(q.id || '');
  const msg = q.message;
  if (!msg || !msg.chat || !s.chat || Number(msg.chat.id) !== s.chat.id || !q.from) {
    if (id) await cbAnswer(id);
    return;
  }
  const w = whoOf(q.from);
  if (!s.owner || w.id !== s.owner.id) {
    log(
      `telegram: нажатие кнопки от чужого аккаунта ${w.user ? `@${w.user}` : w.name || ''} (id ${w.id}) — не принято`,
    );
    await cbAnswer(id, tr('telegram.cbStranger', 'Отвечать может только владелец бота.'));
    return;
  }
  const e = s.sent.find((x) => x.mid === Number(msg.message_id));
  const n = Number((/^o:([1-9])$/.exec(String(q.data || '')) || [])[1]) || 0;
  if (!e || !e.ask) {
    await cbAnswer(id, tr('telegram.cbGone', 'Этот вопрос уже не ждёт ответа.'));
    await dropKeys(s.chat.id, Number(msg.message_id));
    return;
  }
  if (e.irrev) {
    log(`telegram: ${e.card} (${e.name}) — нажатие кнопки не принято: вопрос «необратимое / прод»`);
    await cbAnswer(
      id,
      tr('telegram.irrevSay', '«{name}»: это необратимое действие или боевой сайт — подтвердите в Kermach.', {
        name: e.name,
      }),
    );
    return;
  }
  if (!optOf(e, n)) {
    await cbAnswer(id, tr('telegram.cbGone', 'Этот вопрос уже не ждёт ответа.'));
    return;
  }
  await choose(e, n, w, s.chat.id, 0, id);
}

/** One polling pass: the owner's replies to card messages go to the project's handler. */
async function poll() {
  if (polling || !waiting()) return;
  polling = true;
  try {
    const ups = await updates();
    for (const u of ups) {
      if (u && u.callback_query) {
        await press(u.callback_query);
        continue;
      }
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
      // t2176: a bare digit without reply is an answer if exactly one question with such an option is waiting; otherwise we ask again, as before.
      if (!m.reply_to_message && dg) {
        const asks = s.sent.filter((x) => x.ask);
        const one = asks.length === 1 ? asks[0] : null;
        if (one && one.irrev) {
          await reply(
            s.chat.id,
            m.message_id,
            tr('telegram.irrevSay', '«{name}»: это необратимое действие или боевой сайт — подтвердите в Kermach.', {
              name: one.name,
            }),
          );
          continue;
        }
        if (one && optOf(one, dg)) {
          await choose(one, dg, w, s.chat.id, m.message_id, '');
          continue;
        }
      }
      if (!m.reply_to_message) {
        await reply(
          s.chat.id,
          m.message_id,
          'На какое сообщение отвечаете? Нажмите «Ответить» (reply) на сообщении о карте и напишите ответ.',
        );
        continue;
      }
      const e = s.sent.find((x) => x.mid === Number(m.reply_to_message.message_id));
      if (!e) {
        await reply(
          s.chat.id,
          m.message_id,
          'Это сообщение ответа не ждёт. Ответьте (reply) на сообщение о карте, которая ждёт ответа.',
        );
        continue;
      }
      if (e.irrev) {
        log(`telegram: ${e.card} (${e.name}) — ответ из Telegram не принят: вопрос «необратимое / прод»`);
        await reply(
          s.chat.id,
          m.message_id,
          `[${e.name}] ${e.card}: это необратимое действие или прод — подтвердите в Kermach.`,
        );
        continue;
      }
      if (!text) {
        await reply(s.chat.id, m.message_id, `[${e.name}] ${e.card}: ответ пустой — напишите текст ответа.`);
        continue;
      }
      if (dg && e.ask && optOf(e, dg)) {
        await choose(e, dg, w, s.chat.id, m.message_id, '');
        continue;
      }
      const h = handlers.get(e.project);
      if (!h) {
        await reply(
          s.chat.id,
          m.message_id,
          `Окно проекта «${e.name}» закрыто — откройте его в Kermach и ответьте ещё раз.`,
        );
        continue;
      }
      let r: { say: string; done?: boolean };
      try {
        r = await h({ card: e.card, text, from: w });
      } catch (er) {
        r = { say: `Ответ не записан: ${scrub(er)}` };
      }
      if (r.done) close(e.project, e.card);
      await reply(s.chat.id, m.message_id, `[${e.name}] ${r.say}`);
    }
  } catch (e) {
    log(`telegram: опрос — ${scrub(e)}`);
  } finally {
    polling = false;
  }
}

/** An action of the Settings window (t1496) through the settings:set channel (the telegramOp field); preload has no channel of its own for it. @param {any} op */
function op(op: any) {
  const o = op && typeof op === 'object' ? op : {};
  if (o.op === 'get') {
    const s = read();
    if (ensureCode(s)) {
      try {
        write(clean(s));
      } catch {}
    }
    return info(s);
  }
  if (o.op === 'code') return newCodeOp();
  if (o.op === 'save') return save({ token: o.token, dupMin: o.dupMin });
  if (o.op === 'clear') return save({ clear: true });
  if (o.op === 'check') return check();
  return { error: 'неизвестное действие Telegram' };
}

/** The "New code" button (t1527): the previous code no longer assigns an owner. */
function newCodeOp() {
  const s = read();
  if (!s.enc) return { error: tr('telegram.err8', 'Токен бота не задан') };
  if (s.chat && s.owner) return info(s);
  s.prevCode = s.code || s.prevCode;
  s.code = newCode();
  try {
    write(clean(s));
  } catch (e) {
    return { error: tr('telegram.err9', 'telegram.json не записан: {v0}', { v0: scrub(e) }) };
  }
  log('telegram: новый код для группы');
  return info(s);
}

/** The data folder, for probes without Electron. @param {string} dataDir @param {(m: string) => void} [l] */
function init(dataDir: string, l?: (m: string) => void) {
  file = path.join(dataDir, 'telegram.json');
  if (l) log = (m) => l(scrub(m));
  tokenMem = '';
}

export {
  init,
  op,
  info,
  save,
  check,
  configured,
  dupMs,
  send,
  notice,
  close,
  watch,
  poll,
  irreversible,
  askOf,
  scrub,
  ps as _ps,
  clearOut as _clearOut,
};
