// The picture "[Image #N]" from a Claude Code conversation (t1148). Claude writes into the conversation log (~/.claude/projects/<folder>/<id>.jsonl)
// the person's message with the field imagePasteIds (the numbers of this message's pictures, for example [9, 10, 11]) and the pictures themselves
// as blocks { type: 'image', source: { type: 'base64', media_type, data } } in the same order. The number runs through the whole conversation;
// after /clear the conversation gets a new file (the analysis is in the method note of spikes/t1148-imgpreview).
// The log can be tens of MB, so it is read as a stream and a line is parsed only if it contains imagePasteIds.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

/** A picture's answer: its data address, or missing. */
export type Image = { url: string; missing?: undefined } | { missing: true; url?: undefined };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A found result is kept for 2 minutes: hovering and clicking the same number ask for it more than once. */
const seen = new Map<string, { at: number; r: Image }>();
const TTL = 120000;

/** The conversation log by id: the subfolders of dir (Claude builds their names from the project path), like hasConversation in terminals.js. */
function fileOf(id: string, dir: string): string {
  let subs: fs.Dirent[] = [];
  try {
    subs = fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory());
  } catch {
    return '';
  }
  for (const d of subs) {
    const f = path.join(dir, d.name, `${id}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return '';
}

/**
 * Picture number n of conversation id: { url: 'data:image/png;base64,…' } or { missing: true } when the conversation, the number or the data is absent.
 * If a number appears twice (the message was edited and sent again), the last one is taken.
 * @param dir the conversations folder, by default ~/.claude/projects (CLAUDE_CONFIG_DIR/projects if set: the tab writes there, t1193, d386)
 */
export async function imageOf(
  id: string,
  n: number,
  dir: string = path.join(
    process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude'),
    'projects',
  ),
): Promise<Image> {
  if (typeof id !== 'string' || !UUID_RE.test(id) || !Number.isInteger(n) || n < 1) return { missing: true };
  const key = `${dir}|${id}|${n}`;
  const had = seen.get(key);
  if (had && Date.now() - had.at < TTL) return had.r;
  const file = fileOf(id, dir);
  let r: Image = { missing: true };
  if (file) {
    const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.includes('"imagePasteIds"')) continue;
        let o: any;
        try {
          o = JSON.parse(line);
        } catch {
          continue;
        }
        const ids = o && o.imagePasteIds;
        const at = Array.isArray(ids) ? ids.indexOf(n) : -1;
        const content = o.message && Array.isArray(o.message.content) ? o.message.content : [];
        if (at < 0) continue;
        const img = content.filter((b: any) => b && b.type === 'image')[at];
        const src = img && img.source;
        r =
          src &&
          src.type === 'base64' &&
          /^image\/[a-z+.-]+$/i.test(src.media_type) &&
          typeof src.data === 'string' &&
          src.data
            ? { url: `data:${src.media_type};base64,${src.data}` }
            : { missing: true };
      }
    } catch {
      r = { missing: true };
    }
  }
  // A "missing" answer is not cached: the picture may have just been pasted, and the log will be appended a moment later.
  if (seen.size > 50) seen.clear();
  if (r.url) seen.set(key, { at: Date.now(), r });
  return r;
}
