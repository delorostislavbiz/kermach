// Pure core (plan 7.1): what a hook event says — the permission request, the prompt, the reply and the question in it,
// with secrets hidden. Ported from daemon/daemon.js (permOf, talkOf, askOf, lastReply, cmdSecretValues, hideCmdSecrets):
// the logic and the regular expressions are verbatim, ticket numbers kept.
// `lastReply` takes the tail of a transcript as text: the file is read by infra/TabFiles.ts (plan 03 S7.8); in
// legacy the same function read the file itself.
// Unit tests: test/unit/core/hook-talk.test.mts runs the same cases on this module and on the legacy text.
import * as secrets from '../../src/secrets.ts';
import type { HookBody } from './hook-body.ts';

const { hideSecrets, hideKnown } = secrets;

export const TALK_MAX = 300;
export const CMD_SECRETS_MAX = 64;

/**
 * What a PermissionRequest asks for (t1133): tool is the name of the tool, what is the start of the command, path or address from tool_input, in one line.
 * The window writes this to whoever started the hidden tab: "asks for permission", not "waits for an answer". Other events give nothing.
 * known (t1898) holds the values hidden in the commands of this tab: a request of the person gives a token, a command of the agent repeats it.
 */
export function permOf(event: string, e: HookBody, known: Set<string> | null = null): { tool?: string; what?: string } {
  if (event !== 'PermissionRequest') return {};
  const inp: Record<string, any> = e.tool_input && typeof e.tool_input === 'object' ? e.tool_input : {};
  // AskUserQuestion (t1483): what is the text of the first question; the dashboard shows it as "asked a question: …".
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
  // The line goes to the orchestrator tab and to a Windows notification (t1135): hide the secrets before cutting, so that no cut-off piece of a key is left.
  const text = known && known.size ? hideKnown(String(raw), known) : String(raw);
  return { tool: line(e.tool_name, 60), what: line(hideSecrets(hideCmdSecrets(text)), 160) };
}

/**
 * The command to the agent and the start of the reply (t1469): UserPromptSubmit gives the prompt, Stop gives last_assistant_message (Codex; Claude Code has the field not in all versions),
 * and without it the last reply from the tail of transcript_path. In one line, secrets hidden before the cut to 300 characters. Other events and an empty text give null.
 * known (t1853) holds the values hidden in the commands of this tab: they are hidden in the reply even when hideSecrets has no pattern for them.
 */
export function talkOf(
  event: string,
  e: HookBody,
  known: Set<string> | null = null,
  /** The last reply found in the tail of the transcript (`lastReply`): used when the event carries no text. */
  reply?: string,
): { key: 'prompt' | 'reply'; text: string; ask?: string } | null {
  let key: 'prompt' | 'reply';
  let raw: unknown;
  if (event === 'UserPromptSubmit') {
    key = 'prompt';
    raw = e.prompt;
  } else if (event === 'Stop') {
    key = 'reply';
    raw = e.last_assistant_message || reply;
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
 * A question as text at the end of a reply (t1483): the hooks of Claude and Codex do not tell "finished" from "finished with a question to the person"
 * (a reply that ends like "… Keep it or take another option?" and then Stop). The sign is a "?" at the end of the reply;
 * the question is the last paragraph, from the last sentence before the "?". None — ''.
 */
export function askOf(raw: string): string {
  const s = raw.trim();
  if (!/\?[\s»"'`)*_]*$/.test(s)) return '';
  const para = s.split(/\n\s*\n/).pop() || s;
  const m = /(?:^|[.!?:]\s|\n)([^.!?\n][^\n]*\?[\s»"'`)*_]*)$/.exec(para);
  return (m ? (m[1] ?? para) : para).trim();
}

/**
 * The last reply of Claude Code from the conversation log: the rows of type assistant with text parts, from the end, in no more than a 64 KB tail. Not read — ''.
 */
export function lastReply(tail: string): string {
  const rows = tail.split('\n');
  // The first row of the tail is usually cut — JSON.parse rejects it.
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
  return '';
}

/** The values that hideCmdSecrets would hide in a command (t1853), without quotes and line breaks. */
export function cmdSecretValues(s: string): string[] {
  const out: string[] = [];
  hideCmdSecrets(s, (v) => {
    out.push(v);
  });
  return out;
}

/**
 * Secrets in the arguments of a command of any length (t1135): in hideSecrets a bearer starts at 20 characters, while a header and a password in a command can be shorter.
 * The Authorization header and *-Token/*-Key, JSON and NAME_TOKEN=, curl -u user:password, --password/--token value, ?key= in an address (t1898).
 * The patterns are shared with cmdSecretValues: fn gets every hidden value without quotes and spaces. Group 1 stays, group 2 is the value:
 * in quotes — whole, with spaces; a token broken by a line break before the closing quote — whole; otherwise up to a space, a quote, or one of ",;&}".
 * (?<![\w-]) — only from the start of a word (t1899): otherwise a long word (100 KB of hex) is tried from every letter, and the time is the square of the length.
 */
export function hideCmdSecrets(s: string, fn?: (v: string) => void): string {
  const V = '("[^"\\n]{1,200}"|\'[^\'\\n]{1,200}\'|[^\\s"\'`]+(?:\\r?\\n[^\\s"\'`]+)*(?=["\'`])|[^\\s"\'`,;&}]+)';
  const rules: Array<[string, string]> = [
    ['заголовок', '((?:authorization|proxy-authorization)\\s*:\\s*(?:[A-Za-z]+\\s+)?)' + V],
    // JSON "token": "…" and a variable MY_TOKEN=… (t1898).
    ['заголовок', '((?<![\\w-])[\\w-]*(?:token|api-?key|secret|passw(?:or)?d)["\']?\\s*[:=]\\s*)' + V],
    // -u 1000:1000 of docker is not a password: the name must have a non-digit (t1898).
    ['пароль', '((?:^|\\s)(?:-u|--user)\\s+["\'`]?[^\\s:"\'`]*[^\\d\\s:"\'`][^\\s:"\'`]*:)([^\\s"\'`]+)'],
    ['пароль', '((?:^|\\s)--?(?:password|passwd|pass|token|api-key|secret)(?:\\s+|=))' + V],
    // ?key=… in an address (t1898): a permission request for curl "https://x.y/v1?key=…".
    ['адрес', '([?&](?:key|api[_-]?key|token|access[_-]?token|secret|password|pass|sig|signature)=)([^\\s&#"\'`]+)'],
  ];
  // Words of a person after --secret, token: are not a secret (t1898: "secret: string", "--token none", "--password" followed by a Russian word); placeholders $X, <x>, {x} too.
  const notSecret =
    // eslint-disable-next-line no-control-regex
    /^(?:true|false|yes|no|on|off|null|none|nil|undefined|string|number|boolean|bool|int|str|any|object|empty|required|optional|[$%<{].*|[^\x00-\x7f]+)$/i;
  for (const [label, rx] of rules) {
    s = s.replace(new RegExp(rx, 'gi'), (g: string, pre: string, val: string) => {
      const q = /^["']/.test(val) && val.length > 1 && val.endsWith(val[0] ?? '') ? (val[0] ?? '') : '';
      const v = (q ? val.slice(1, -1) : val).replace(/\s+/g, '');
      // From 3 characters (t1898): "abc" from a command is hidden in the reply too — hideKnown takes the value only as a whole word, so other words are not eaten.
      if (v.length < 3 || v.startsWith('[REDACTED') || notSecret.test(v)) return g;
      if (fn) fn(v);
      return `${pre}${q}[REDACTED:${label}]${q}`;
    });
  }
  return s;
}
