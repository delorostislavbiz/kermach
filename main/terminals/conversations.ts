import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A conversation number is a uuid 8-4-4-4-12: v4 for Claude, v7 for Codex. */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * The Claude Code settings folder is CLAUDE_CONFIG_DIR if set, otherwise ~\.claude. The daemon lets this variable through into a tab
 * (FOREIGN_ENV in daemon/next/core/tab-env.ts, t1193), so Claude in the tab writes to the same place the program looks at.
 */
export function claudeHome() {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
}
/** The Claude Code conversations folder: projects inside the settings folder (claudeHome). */
export const conversationsDir = () => path.join(claudeHome(), 'projects');
/**
 * The Codex conversations folder is CODEX_HOME\sessions, ~\.codex\sessions by default. The daemon does not remove CODEX_HOME from a terminal (FOREIGN_ENV in daemon/next/core/tab-env.ts),
 * so both the tab's environment from the plugin and the program's environment are checked.
 */
export const codexSessionsDir = (env?: Record<string, string> | null) =>
  path.join((env && env.CODEX_HOME) || process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
/**
 * Whether a conversation with such a number exists. For Claude it is a file <number>.jsonl in any subfolder of ~\.claude\projects: the subfolder name is not computed
 * (Claude builds it from the path by rules that are not ours), so the subfolders are simply walked.
 * Codex (t768) is sessions\YYYY\MM\DD\rollout-<time>-<number>.jsonl: three folder levels, matched by the tail of the file name, and the content is not read.
 * @param env the tab's environment (CODEX_HOME)
 */
export function hasConversation(id: string, kind: 'claude' | 'codex' = 'claude', env?: Record<string, string> | null) {
  if (!UUID_RE.test(id)) return false;
  const subdirs = (d: string) => {
    try {
      return fs
        .readdirSync(d, { withFileTypes: true })
        .filter((x) => x.isDirectory())
        .map((x) => path.join(d, x.name));
    } catch {
      return [];
    }
  };
  if (kind === 'codex') {
    const tail = `-${id.toLowerCase()}.jsonl`;
    for (const day of subdirs(codexSessionsDir(env)).flatMap(subdirs).flatMap(subdirs)) {
      try {
        if (fs.readdirSync(day).some((f) => f.toLowerCase().endsWith(tail))) return true;
      } catch {}
    }
    return false;
  }
  return subdirs(conversationsDir()).some((d) => fs.existsSync(path.join(d, `${id}.jsonl`)));
}
/**
 * The conversation number of a grok and agy tab (t1194): the core does not know it, but "Continue" from History puts it into the tab's arguments
 * (--resume for grok, --conversation for agy; meta.extra.args). A tab without these arguments carries no number, and the plugin finds it by pid.
 */

export function resumeIdOf(meta: any) {
  if (!meta || (meta.kind !== 'agent:grok' && meta.kind !== 'agent:antigravity')) return '';
  const args = meta.extra && Array.isArray(meta.extra.args) ? meta.extra.args.map(String) : [];
  const i = args.findIndex((a: string) => a === '--resume' || a === '--conversation');
  if (i >= 0) return args[i + 1] || '';
  const eq = args.find((a: string) => /^--(resume|conversation)=/.test(a));
  return eq ? eq.slice(eq.indexOf('=') + 1) : '';
}
/**
 * The shared context window from the Claude settings (t2081, "As for everyone (now N)"): autoCompactWindow in
 * settings.json of the settings folder, a number or a string as written; '' if absent or unreadable. Read only.
 */
export function claudeCtxDefault(): number | string {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(claudeHome(), 'settings.json'), 'utf8')).autoCompactWindow;
    return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? v : '';
  } catch {
    return '';
  }
}
