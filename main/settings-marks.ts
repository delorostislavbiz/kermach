// Whose settings file is this: the agent's own, or a file of the person under another name (cp .env .env.local, mv .env server/.env).
// A path does not tell, so main/worktree.ts compares marks: the hash of the whole text, and its values that are long enough to be a password.
import { createHash } from 'node:crypto';

/** Values that say nothing: the name of a mode, of a server. */
const COMMON = /^(development|production|localhost)$/i;
/** An address says nothing either, unless it has a name, a password, a query, or a part of the path that can be a key: eight signs or more, not all small letters. */
const ADDRESS = /^https?:\/\/[^\s/@?#]+(\/([^\s/@?#]{0,7}|[a-z._-]{8,}))*$/;
/** The password of an address: postgres://name:password@host/base. */
const IN_ADDRESS = /^[a-z][\w+.-]*:\/\/[^\s/:@]*:([^\s/@]+)@/i;
/** A shorter value (a port, true) is common to files that have nothing else in common. */
const MIN_VALUE = 8;

const plain = (text: string) => text.replaceAll('\r', '').trim();

/** The mark of a whole text; the ends of the lines do not matter. */
export const wholeMark = (text: string) => `sha256:${createHash('sha256').update(plain(text)).digest('hex')}`;

/** The marks of a settings file: KEY=value, "key": "value" and lines without a key (a private key). An empty file has none. */
export function marksOf(text: string): Set<string> {
  const marks = new Set<string>();
  if (!plain(text)) return marks;
  marks.add(wholeMark(text));
  for (const raw of plain(text).split('\n')) {
    const line = raw.trim();
    if (!line || /^(#|;|\/\/\s|-----)/.test(line)) continue;
    const said = line.replace(/[,;]$/, '').replace(/^(export\s+)?["']?[\w.-]+["']?\s*[=:]\s*/, '');
    // With what follows it on the line, and without: a comment is not a part of the value, but a password may have a # in it.
    const value = (/^(["'`])(.*?)\1/.exec(said)?.[2] ?? said.replace(/\s+#.*$/, '')).trim();
    if (COMMON.test(value) || ADDRESS.test(value)) continue;
    for (const v of [value, said.replace(/^["'`]|["'`]$/g, ''), IN_ADDRESS.exec(value)?.[1] || ''])
      if (v.length >= MIN_VALUE) marks.add(v);
  }
  return marks;
}
