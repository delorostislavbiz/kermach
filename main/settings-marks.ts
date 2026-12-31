// Whose settings file is this: the agent's own, or a file of the person under another name (cp .env .env.local, mv .env server/.env).
// A path does not tell, so main/worktree.ts compares marks: the hash of the whole text, and its values that are long enough to be a password.
import { createHash } from 'node:crypto';

/** Values that say nothing: the name of a mode, of a server, of a kind of key. */
const COMMON =
  /^(development|production|localhost|service_account|googleapis\.com|ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp\d+|argon2id?|aes256-cbc)$/i;
/** The first line of an OpenSSH key, the name of its format: all the keys of a kind have it. A whole key on one line is longer. */
const OPENSSH = /^b3BlbnNzaC1rZXktdjEA[\w+/]{0,56}$/;
/** An address says nothing either, unless it has a name, a password, a query, or a part of the path that can be a key: eight signs or more, not all small letters. */
const ADDRESS = /^https?:\/\/[^\s/@?#]+(\/([^\s/@?#]{0,7}|[a-z._-]{8,}))*$/;
/** The password of an address: postgres://name:password@host/base. */
const IN_ADDRESS = /^[a-z][\w+.-]*:\/\/[^\s/:@]*:([^\s/@]+)@/i;
/** The name of a variable in place of a value: _authToken=${NPM_TOKEN}. */
const VARIABLE = /^\$\{\w+\}$/;
/** A shorter value (a port, true) is common to files that have nothing else in common. */
const MIN_VALUE = 8;
/** A list keeps the marks of no more values of one file: a settings file has tens of them, a large *.local.json is not about passwords. */
const MAX_LISTED = 2000;

/** The first and the last line of a key: all the keys of a kind have them. */
const HEADING = /^-----[^-]+-----$/;
const saysNothing = (value: string) => [COMMON, ADDRESS, VARIABLE, HEADING, OPENSSH].some((re) => re.test(value));

const plain = (text: string) => text.replaceAll('\r', '').trim();
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** The mark of a whole text; the ends of the lines do not matter. */
export const wholeMark = (text: string) => `sha256:${sha256(plain(text))}`;

/** A line of .netrc: machine … login … password …, all on one line or each on its own. */
const NETRC = /^(machine|default|login|password|account)(\s+[^\s=:]|$)/;
/** The values of a line of .netrc. The names of the server and of the user are no secret. */
const netrcValues = (line: string) =>
  [...line.matchAll(/(?:^|\s)(?:password|account)\s+(?:"((?:[^"\\]|\\.)*)"|(\S+))/g)].map((m) => m[1] ?? m[2]!);

/** Something in quotes, and the sign after it when it is the name of a field. */
const QUOTED = /(?<=^|[\s:=,{[(])(["'`])((?:\\.|(?!\1)[^\\])*)\1(\s*[:=])?/g;
/** The name of a field without quotes: YAML on one line, an object of JavaScript, TOML. Not https:// and not the = at the end of a key in base64. */
const NAME = /(^|[{,[])[^,{}[\]:="'`]+(?::(?!\/)|=(?!=|\s*(?:[,}\]]|$)))/g;

/** The values of the fields on one line, { "a": "b" } or { a: 'b', c: d }: the strings, and what is written without quotes. The names are left out. */
function fieldValues(line: string): string[] {
  const values: string[] = [];
  const bare = line.replace(QUOTED, (all, _quote: string, said: string, name?: string) => {
    if (name) return ' ';
    try {
      values.push(...String(JSON.parse(all)).split('\n'));
    } catch {
      values.push(said);
    }
    return '""';
  });
  return [...values, ...bare.replace(NAME, '$1 ').split(/[\s,{}[\]]+/)].filter((v) => v && v !== '""');
}

/** The name of a field at the beginning of a line: KEY=, export KEY=, "key":, ca[]=, and those of .npmrc, //host/path/:_authToken= and @scope:registry=. Not https:// */
const FIELD = /^(?:(?:\/\/|@)[^\s=]*:[\w.-]+\s*=|(?:export\s+)?["']?[\w.-]+["']?(?:\[\])?\s*(?:=|:(?!\/\/)))\s*/;
/** The dashes of a list in YAML: - password: value. */
const ITEM = /^(?:-\s+)+/;
/** A name and a value with a space between them, and nothing more: .yarnrc, local.properties. */
const PAIR = /^(?:"[^"]*"|[\w.@/:-]+)\s+(?:"([^"]*)"|(\S+))$/;

/** A command of .envrc without a value: use flake, layout python3, PATH_add bin. */
const DIRENV =
  /^(use|layout|dotenv|dotenv_if_exists|source_env|source_env_if_exists|source_up|source_up_if_exists|PATH_add|watch_file)(\s+[\w./-]+)*$/;

/** The marks of a settings file: KEY=value, "key": "value", fields on one line, .netrc and lines without a key (a private key). An empty file has none. */
export function marksOf(text: string): Set<string> {
  const marks = new Set<string>();
  if (!plain(text)) return marks;
  marks.add(wholeMark(text));
  /** A value, and what the line has after the first quote of it, when that is more. */
  const add = (said: string, more = '') => {
    const value = said.trim();
    if (saysNothing(value)) return;
    for (const v of [value, more, IN_ADDRESS.exec(value)?.[1] || '']) if (v.length >= MIN_VALUE) marks.add(v);
  };
  for (const raw of plain(text).split('\n')) {
    const line = raw.trim().replace(ITEM, '');
    if (!line || /^(#|;|\/\/\s|-----)/.test(line) || DIRENV.test(line)) continue;
    if (NETRC.test(line)) {
      for (const v of netrcValues(line)) add(v);
      continue;
    }
    const said = line.replace(/[,;]$/, '').replace(FIELD, '');
    const pair = FIELD.test(line) ? null : PAIR.exec(said);
    if (pair) add(pair[1] ?? pair[2]!);
    // The whole line, or KEY={"password":"…"}, also in quotes of the shell.
    const fields = said.replace(/^(['`])(.*)\1$/, '$2');
    if (/^[{[].*[}\]]$/.test(fields)) {
      const inside = fieldValues(fields);
      for (const v of inside) add(v);
      // The whole of it is a value too: a password may begin with a bracket.
      if (inside.every((v) => saysNothing(v.trim()))) continue;
    }
    // JSON on several lines: there may be more than one field on a line, and a private key with \n in it.
    if (/^"[^"]*"\s*:|"\s*,\s*"/.test(line)) for (const v of fieldValues(line)) add(v);
    // With what follows it on the line, and without: a comment is not a part of the value, but a password may have a # in it.
    add(/^(["'`])(.*?)\1/.exec(said)?.[2] ?? said.replace(/\s+#.*$/, ''), said.replace(/^["'`]|["'`]$/g, ''));
  }
  return marks;
}

/** The mark of a value for a list on the disk: a password is not written there, and equal ones of two files do not look equal. */
const valueMark = (whole: string, value: string) => sha256(`${whole}\n${value}`);

/** What a list keeps of a file: the mark of its whole text first, then those of its values. */
export function listed(text: string): string[] {
  const whole = wholeMark(text);
  const values = [...marksOf(text)].slice(1, MAX_LISTED + 1);
  return [whole, ...values.map((v) => valueMark(whole, v))];
}

/** Tells whether a mark of marksOf is one of the file with this record of a list. @param {string[]} record listed */
export function inListed(record: string[]): (mark: string) => boolean {
  const [whole = '', ...values] = record;
  const all = new Set(values);
  return (mark) => mark === whole || (all.size > 0 && all.has(valueMark(whole, mark)));
}
