// Pure core (plan 7.1): what a hook event says — the permission request, the prompt, the reply and the question in it,
// with secrets hidden. Ported from daemon/daemon.js (permOf, talkOf, askOf, lastReply, cmdSecretValues, hideCmdSecrets):
// the logic and the regular expressions are verbatim, Russian comments and ticket numbers kept.
// `lastReply` reads the tail of a transcript file — the only impure function here, as in legacy.
// Unit tests: test/unit/core/hook-talk.test.mts runs the same cases on this module and on the legacy text.
import fs from 'node:fs';
import secrets from '../../secrets.js';

const { hideSecrets, hideKnown } = secrets;

export const TALK_MAX = 300;
const TRANSCRIPT_TAIL = 64 * 1024;
export const CMD_SECRETS_MAX = 64;

/**
 * Что просит PermissionRequest (t1133): tool — имя инструмента, what — начало команды, пути или адреса из tool_input, одной строкой.
 * Окно пишет это тому, кто запустил скрытую вкладку: «просит разрешение», а не «ждёт ответа». Другие события — пусто.
 * known (t1898) — значения, скрытые в командах этой вкладки: просьба человека даёт токен, команда агента его повторяет.
 */
export function permOf(event: string, e: any, known: Set<string> | null = null): { tool?: string; what?: string } {
  if (event !== 'PermissionRequest') return {};
  const inp = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  // AskUserQuestion (t1483): what — текст первого вопроса, его дашборд пишет «Задал вопрос: …».
  const q =
    Array.isArray(inp.questions) && inp.questions[0] && typeof inp.questions[0].question === 'string'
      ? inp.questions[0].question
      : '';
  const raw = q || inp.command || inp.file_path || inp.path || inp.url || inp.pattern || inp.description || '';
  const line = (s: any, n: number): string =>
    String(s || '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  // Строка уходит во вкладку оркестратора и в уведомление Windows (t1135): секреты скрыть до обрезки, чтобы не остался обрезок ключа.
  const text = known && known.size ? hideKnown(String(raw), known) : String(raw);
  return { tool: line(e.tool_name, 60), what: line(hideSecrets(hideCmdSecrets(text)), 160) };
}

/**
 * Команда агенту и начало ответа (t1469): UserPromptSubmit — prompt, Stop — last_assistant_message (Codex; у Claude Code поле есть не во всех версиях),
 * без него — последний ответ из хвоста transcript_path. Одной строкой, секреты скрыты до обрезки 300 знаков. Другие события и пустой текст — null.
 * known (t1853) — значения, скрытые в командах этой вкладки: в ответе они скрываются, даже если образцов hideSecrets для них нет.
 */
export function talkOf(
  event: string,
  e: any,
  known: Set<string> | null = null,
  /** The tail of the transcript, when the caller has read it already (a pure caller cannot read files). */
  reply?: string,
): { key: 'prompt' | 'reply'; text: string; ask?: string } | null {
  let key: 'prompt' | 'reply';
  let raw: unknown;
  if (event === 'UserPromptSubmit') {
    key = 'prompt';
    raw = e.prompt;
  } else if (event === 'Stop') {
    key = 'reply';
    raw = e.last_assistant_message || (reply === undefined ? lastReply(e.transcript_path) : reply);
  } else return null;
  if (typeof raw !== 'string') return null;
  if (known && known.size) raw = hideKnown(raw, known);
  const one = (s: string): string =>
    hideSecrets(hideCmdSecrets(s))
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const text = one(raw as string).slice(0, TALK_MAX);
  if (!text) return null;
  const ask = key === 'reply' ? askOf(raw as string) : '';
  return { key, text, ...(ask ? { ask: one(ask).slice(-TALK_MAX) } : {}) };
}

/**
 * Вопрос текстом в конце ответа (t1483): хуки Claude и Codex не отличают «закончил» от «закончил вопросом человеку»
 * (ответ «…Так оставить или взять другой вариант?» и Stop). Признак — «?» в конце ответа;
 * вопрос — последний абзац, с последней фразы перед «?». Нет — ''.
 */
export function askOf(raw: string): string {
  const s = raw.trim();
  if (!/\?[\s»"'`)*_]*$/.test(s)) return '';
  const para = s.split(/\n\s*\n/).pop() || s;
  const m = /(?:^|[.!?:]\s|\n)([^.!?\n][^\n]*\?[\s»"'`)*_]*)$/.exec(para);
  return (m ? (m[1] ?? para) : para).trim();
}

/**
 * Последний ответ Claude Code из журнала разговора: строки type assistant с частями text, с конца, не больше 64 КБ хвоста. Не прочли — ''.
 */
export function lastReply(file: unknown): string {
  if (typeof file !== 'string' || !file.endsWith('.jsonl')) return '';
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, TRANSCRIPT_TAIL);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    const rows = buf.toString('utf8').split('\n');
    // Первая строка хвоста обычно обрезана — JSON.parse её отбросит.
    for (let i = rows.length - 1; i >= 0; i--) {
      let r: any;
      try {
        r = JSON.parse(rows[i] ?? '');
      } catch {
        continue;
      }
      if (r.type === 'user' && r.message && typeof r.message.content === 'string') break;
      if (r.type !== 'assistant' || !r.message || !Array.isArray(r.message.content)) continue;
      const text = r.message.content
        .filter((p: any) => p && p.type === 'text')
        .map((p: any) => p.text)
        .join(' ')
        .trim();
      if (text) return text;
    }
  } catch {
    // Журнала нет или он занят — ответа нет.
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // already closed
      }
    }
  }
  return '';
}

/** Значения, которые hideCmdSecrets скрыл бы в команде (t1853), — без кавычек и переносов строки. */
export function cmdSecretValues(s: string): string[] {
  const out: string[] = [];
  hideCmdSecrets(s, (v) => {
    out.push(v);
  });
  return out;
}

/**
 * Секреты в аргументах команды любой длины (t1135): у hideSecrets bearer — от 20 знаков, а заголовок и пароль в команде короче бывают.
 * Заголовок Authorization и *-Token/*-Key, JSON и ИМЯ_TOKEN=, curl -u user:пароль, --password/--token значение, ?key= в адресе (t1898).
 * Образцы общие с cmdSecretValues: fn получает каждое скрытое значение без кавычек и пробелов. Группа 1 остаётся, группа 2 — значение:
 * в кавычках — целиком, с пробелами; токен, разорванный переносом строки до закрывающей кавычки, — целиком; иначе до пробела, кавычки, «,;&}».
 * (?<![\w-]) — только с начала слова (t1899): иначе длинное слово (hex 100 КБ) перебирается с каждой буквы, время — квадрат длины.
 */
export function hideCmdSecrets(s: string, fn?: (v: string) => void): string {
  const V = '("[^"\\n]{1,200}"|\'[^\'\\n]{1,200}\'|[^\\s"\'`]+(?:\\r?\\n[^\\s"\'`]+)*(?=["\'`])|[^\\s"\'`,;&}]+)';
  const rules: Array<[string, string]> = [
    ['заголовок', '((?:authorization|proxy-authorization)\\s*:\\s*(?:[A-Za-z]+\\s+)?)' + V],
    // JSON "token": "…" и переменная MY_TOKEN=… (t1898).
    ['заголовок', '((?<![\\w-])[\\w-]*(?:token|api-?key|secret|passw(?:or)?d)["\']?\\s*[:=]\\s*)' + V],
    // -u 1000:1000 у docker — не пароль: в имени нужна не цифра (t1898).
    ['пароль', '((?:^|\\s)(?:-u|--user)\\s+["\'`]?[^\\s:"\'`]*[^\\d\\s:"\'`][^\\s:"\'`]*:)([^\\s"\'`]+)'],
    ['пароль', '((?:^|\\s)--?(?:password|passwd|pass|token|api-key|secret)(?:\\s+|=))' + V],
    // ?key=… в адресе (t1898): запрос разрешения curl «https://x.y/v1?key=…».
    ['адрес', '([?&](?:key|api[_-]?key|token|access[_-]?token|secret|password|pass|sig|signature)=)([^\\s&#"\'`]+)'],
  ];
  // Слова человека после --secret, token: — не секрет (t1898: «secret: string», «--token none», «--password через»); заглушки $X, <x>, {x} — тоже.
  const notSecret =
    // eslint-disable-next-line no-control-regex
    /^(?:true|false|yes|no|on|off|null|none|nil|undefined|string|number|boolean|bool|int|str|any|object|empty|required|optional|[$%<{].*|[^\x00-\x7f]+)$/i;
  for (const [label, rx] of rules) {
    s = s.replace(new RegExp(rx, 'gi'), (g: string, pre: string, val: string) => {
      const q = /^["']/.test(val) && val.length > 1 && val.endsWith(val[0] ?? '') ? (val[0] ?? '') : '';
      const v = (q ? val.slice(1, -1) : val).replace(/\s+/g, '');
      // От 3 знаков (t1898): «abc» из команды скрывается и в ответе — hideKnown берёт значение только целым словом, чужие слова не съедаются.
      if (v.length < 3 || v.startsWith('[REDACTED') || notSecret.test(v)) return g;
      if (fn) fn(v);
      return `${pre}${q}[REDACTED:${label}]${q}`;
    });
  }
  return s;
}
