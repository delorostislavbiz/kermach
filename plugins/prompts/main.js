// @ts-check
// The "Prompts" plugin (t427), the main part on the shared bridge (main\plugin-bridge.js): only the "What the agent will get" view:
// which instruction files Claude, Codex and a separate Claude agent will read in the project folder, in order, with the text. It writes nothing.
// The window sends no paths: only an entry key from the list this module builds (u:... is all projects, p:... is a project); a foreign key is refused.
// Editing files is a separate card t1102 (the editor draft is spikes\t427-prompts\editor-draft).
// The Claude order was taken from a real claude 2.1.303 (/context, Memory Files, spikes\t427-prompts\context-*.txt):
// ~/.claude/CLAUDE.md, ~/.claude/rules; then from the disk root down to the project folder, in each folder CLAUDE.md, .claude\CLAUDE.md, .claude\rules\*.md,
// CLAUDE.local.md; an "@path" import goes right after its own file and is not counted inside a code block. Claude does not read AGENTS.md (same place, the only-agents folder).
const fs = require('fs');
const os = require('os');
const path = require('path');

/** An instruction file larger than this is not read: it is text, not data. */
const MAX_BYTES = 1024 * 1024;
/** The depth of "@path" imports, as in Claude (the /memory documentation: up to 5 hops). */
const MAX_IMPORT_DEPTH = 5;
/** An "@path" import is shown as text only with these extensions: otherwise a key from ~/.ssh or any file on the disk would reach the screen (t1111). */
const TEXT_EXT = /\.(md|markdown|mdc|txt)$/i;
const NOT_SHOWN = 'не показываю: не текст инструкций';
const NAME_RE =/^[\w][\w.-]{0,80}$/;
/** Errors for the window: a code and a Russian text. The window translates by code (prompts.e.<code>), and the Russian is the fallback. */
const ERR = /** @type {Record<string, string>} */ ({ notAgent: 'это не агент Claude', who: 'не знаю, для кого' });
/** A refusal answer. @param {string} code */
const fail = (code) => ({ ok: false, code, error: ERR[code] });

/** The settings folders: CLAUDE_CONFIG_DIR and CODEX_HOME if set, otherwise ~/.claude and ~/.codex. */
const homes = () => ({
  claude: process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude'),
  codex: process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME) : path.join(os.homedir(), '.codex'),
});

/**
 * @typedef {{ key: string, scope: 'user' | 'project', path: string, name: string }} Entry
 * name is the file name without the folder, and the key is built from it.
 */

/** The folder's files with the extension ext, by name; if there is no folder, empty. @param {string} dir @param {string} ext */
function filesIn(dir, ext) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && d.name.toLowerCase().endsWith(ext) && NAME_RE.test(d.name))
      .map((d) => d.name).sort((a, b) => a.localeCompare(b));
  } catch { return []; }
}

/**
 * Claude agents: ~/.claude/agents and the project's .claude/agents. This is the list of allowed paths.
 * @param {string} project the project folder
 * @returns {Entry[]}
 */
function entries(project) {
  /** @type {Entry[]} */
  const out = [];
  /** @param {'user' | 'project'} scope @param {string} dir */
  const scan = (scope, dir) => {
    for (const n of filesIn(path.join(dir, 'agents'), '.md')) out.push({ key: `${scope === 'user' ? 'u' : 'p'}:agent:${n}`, scope, path: path.join(dir, 'agents', n), name: n });
  };
  scan('user', homes().claude);
  if (project) scan('project', path.join(project, '.claude'));
  return out;
}

/** The file bytes become text without BOM and with \n line endings, like markdown:read. @param {Buffer} buf */
function decode(buf) {
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  return new TextDecoder('utf-8', { fatal: true }).decode(bom ? buf.subarray(3) : buf).replace(/\r\n/g, '\n');
}

/** The number of lines in the text (a last empty line after \n does not count). @param {string} t */
const linesOf = (t) => (t ? t.replace(/\n$/, '').split('\n').length : 0);

/**
 * The "@path" imports from the text: outside ``` blocks and outside `code`. The path is from the file's folder, and ~/ is from the home folder. Only existing files.
 * @param {string} text @param {string} dir
 */
function importsOf(text, dir) {
  const body = text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
  /** @type {string[]} */
  const out = [];
  for (const m of body.matchAll(/(?:^|\s)@((?:~[\\/])?[^\s@`]+)/g)) {
    const raw = m[1].replace(/[.,;:)\]]+$/, '');
    const abs = raw.startsWith('~') ? path.join(os.homedir(), raw.slice(2)) : path.resolve(dir, raw);
    try { if (fs.statSync(abs).isFile()) out.push(abs); } catch {}
  }
  return out;
}

/** The file text or null. @param {string} file */
function readText(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return decode(fs.readFileSync(file));
  } catch { return null; }
}

/** The folders from the disk root up to and including dir. @param {string} dir */
function chain(dir) {
  /** @type {string[]} */
  const out = [];
  let d = path.resolve(dir);
  for (;;) { out.unshift(d); const up = path.dirname(d); if (up === d) break; d = up; }
  return out;
}

/** A rule with a paths field in its header is loaded only when working with such files. @param {string} text */
const pathsOf = (text) => { const m = /^---\n([\s\S]*?)\n---/.exec(text); const p = m && /^paths:\s*(.*)$/m.exec(m[1]); return p ? (p[1].trim() || '…') : ''; };

/**
 * What the main Claude session will get in the folder dir: the files in load order.
 * @param {string} dir
 * @returns {{ path: string, type: string, lines: number, text: string, via?: string, when?: string }[]}
 */
function claudeMemory(dir) {
  const h = homes();
  /** @type {{ path: string, type: string, lines: number, text: string, via?: string, when?: string }[]} */
  const out = [];
  const seen = new Set();
  const key = (/** @type {string} */ p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  /** @param {string} file @param {string} type @param {number} depth @param {string} [via] */
  const push = (file, type, depth, via) => {
    if (seen.has(key(file))) return;
    if (via && !TEXT_EXT.test(file)) {
      // An import that is not instructions (@~/.ssh/id_rsa, @C:\...\known_hosts): it takes a place in the list, but we neither read nor show its content.
      seen.add(key(file));
      out.push({ path: file, type: type.replace(/-rule$/, ''), lines: 0, text: NOT_SHOWN, via });
      return;
    }
    const text = readText(file);
    if (text === null) return;
    seen.add(key(file));
    const when = type.endsWith('rule') ? pathsOf(text) : '';
    out.push({ path: file, type: type.replace(/-rule$/, ''), lines: linesOf(text), text, ...(via ? { via } : {}), ...(when ? { when } : {}) });
    if (depth < MAX_IMPORT_DEPTH) for (const f of importsOf(text, path.dirname(file))) push(f, type.replace(/-rule$/, ''), depth + 1, file);
  };
  push(path.join(h.claude, 'CLAUDE.md'), 'user', 0);
  for (const n of filesIn(path.join(h.claude, 'rules'), '.md')) push(path.join(h.claude, 'rules', n), 'user-rule', 0);
  for (const d of chain(dir)) {
    push(path.join(d, 'CLAUDE.md'), 'project', 0);
    push(path.join(d, '.claude', 'CLAUDE.md'), 'project', 0);
    for (const n of filesIn(path.join(d, '.claude', 'rules'), '.md')) push(path.join(d, '.claude', 'rules', n), 'project-rule', 0);
    push(path.join(d, 'CLAUDE.local.md'), 'local', 0);
  }
  return out;
}

/**
 * What Codex will get in the folder dir, per the documentation (agents-md): ~/.codex gives AGENTS.override.md, otherwise AGENTS.md;
 * then from the git root (without git, only the folder itself) down to the project folder, the same rule in each folder. Checked against a real codex 0.163.0 (t1104, 20.10): the order and the override rule are confirmed, and without git only the folder itself is read.
 * @param {string} dir
 */
function codexMemory(dir) {
  const h = homes();
  /** @type {{ path: string, type: string, lines: number, text: string, replaces?: string }[]} */
  const out = [];
  /** @param {string} d @param {string} type */
  const one = (d, type) => {
    for (const n of ['AGENTS.override.md', 'AGENTS.md']) {
      const f = path.join(d, n);
      const text = readText(f);
      if (text === null || !text.trim()) continue;
      out.push({ path: f, type, lines: linesOf(text), text, ...(n === 'AGENTS.override.md' ? { replaces: path.join(d, 'AGENTS.md') } : {}) });
      return;
    }
  };
  one(h.codex, 'user');
  const all = chain(dir);
  let from = all.length - 1;
  for (let i = all.length - 1; i >= 0; i--) if (fs.existsSync(path.join(all[i], '.git'))) { from = i; break; }
  for (const d of all.slice(from)) one(d, 'project');
  return out;
}

/**
 * The bridge factory: one instance per project window.
 * @param {{ project: { path: string }, dataDir: string, log: (m: string) => void, send: (event: string, payload: any) => void }} ctx
 */
function make(ctx) {
  const project = ctx.project.path;

  /** Agents for the window: the key, name and path, for display only. */
  function list() {
    return { homes: homes(), project, items: entries(project).map((e) => ({ key: e.key, scope: e.scope, name: e.name, path: e.path })) };
  }

  /** What the agent will get: claude, codex or agent:<the key of a Claude agent from the list>. @param {unknown} who */
  function context(who) {
    if (who === 'codex') return { ok: true, who, files: codexMemory(project) };
    const files = claudeMemory(project);
    if (who === 'claude') return { ok: true, who, files };
    if (typeof who === 'string' && who.startsWith('agent:')) {
      const e = entries(project).find((x) => x.key === who.slice(6));
      if (!e) return fail('notAgent');
      const t = readText(e.path);
      return { ok: true, who, agent: { path: e.path, lines: t === null ? 0 : linesOf(t), text: t || '' }, files };
    }
    return fail('who');
  }

  return {
    /** @param {string} cmd @param {...any} a */
    handle(cmd, ...a) {
      if (cmd === 'list') return list();
      if (cmd === 'context') return context(a[0]);
      return { error: `нет команды ${cmd}` };
    },
    stop() {},
  };
}

module.exports = Object.assign(make, { entries, claudeMemory, codexMemory, importsOf });
