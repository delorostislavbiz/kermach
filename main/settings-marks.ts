// Whose settings file is this: the agent's own, or a file of the person under another name (cp .env .env.local, mv .env server/.env).
// A path does not tell, so main/worktree.ts compares marks: the hash of the whole text, and its values that are long enough to be a password.
import { createHash } from 'node:crypto';

/** Values that say nothing: the name of a mode, the address of a server without a path. */
const COMMON = /^(development|production|localhost|https?:\/\/[^\s/@?#]+\/?)$/i;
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
    const value = line
      .replace(/[,;]$/, '')
      .replace(/^(export\s+)?["']?[\w.-]+["']?\s*[=:]\s*/, '')
      .replace(/^["'`]|["'`]$/g, '');
    if (value.length >= MIN_VALUE && !COMMON.test(value)) marks.add(value);
  }
  return marks;
}
