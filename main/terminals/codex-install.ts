import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as browserCli from '../../plugins/browser/cli.js';
import { unwrap } from '../cmd-shim.ts';
import { askCodexHook } from '../codex-hook.ts';
import type { DaemonClient } from '../daemon-wire.ts';
import { findProgram } from '../find-program.ts';
import * as i18n from '../i18n.ts';
import { ENV, state, fresh } from './state.ts';

/**
 * A program with a hint about Kermach and its commands (t389, t1277): the flags come right after the program, before the conversation number, and the args tail stays the same.
 * An npm .cmd goes around cmd.exe (cmd-shim.unwrap): text with spaces would not arrive whole through two cmd layers. If it is not an npm wrapper, no hint.
 */
export function withHint(kind: string, p: { file: string; pre: string[] }) {
  const hint = browserCli.hintArgs(kind);
  if (!hint.length) return p;
  if (p.pre[0] !== '/d' || p.pre[1] !== '/c') return { file: p.file, pre: [...p.pre, ...hint] };
  const u = unwrap(p.pre[2]!);
  return u ? { file: u.file, pre: [...u.pre, ...p.pre.slice(3), ...hint] } : p;
}
/**
 * An npm wrapper for a program somewhere in PATH (t777): the first <name>.cmd that cmd-shim.unwrap understands. For the case where the first one
 * in PATH is the person's own wrapper. Windows; if none is found, null.
 */
function npmShim(name: string): { file: string; pre: string[] } | null {
  if (process.platform !== 'win32') return null;
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    const u = d ? unwrap(path.join(d, `${name}.cmd`)) : null;
    if (u) return u;
  }
  return null;
}
/**
 * Codex goes around the .cmd wrapper, which is how the hook flags reach it (t777). If it is not .cmd, as is; if the wrapper is not npm's and there is no npm one in PATH, null.
 * @param found findProgram('codex')
 */
export function codexDirect(found: { file: string; pre: string[] }): { file: string; pre: string[] } | null {
  if (found.pre[0] !== '/d' || found.pre[1] !== '/c') return found;
  const u = unwrap(found.pre[2]!) || npmShim('codex');
  return u ? { file: u.file, pre: [...u.pre, ...found.pre.slice(3)] } : null;
}
/**
 * The flags the installed Codex knows (t1759): --no-daemon is not in all versions, and in an old one the tab crashes at once with
 * "error: unexpected argument '--no-daemon' found", code 2 (a colleague's report of 09.11). The core asks codex --help and codex resume --help
 * once per installation: the key is the version from the package.json of the npm package @openai/codex, or the path, size and time of the file codex.exe;
 * if Codex is updated, the key is different and the help is asked for again.
 * Help is asked only from a recognised installation: the checks' fake codex writes a record on every launch (d435), and an extra launch would confuse them.
 * If the installation is not recognised, or the help did not arrive within CODEX_HELP_MS, or does not look like Codex help, the flag is set as before.
 * The core itself gives Codex only --no-daemon, -c and the resume subcommand; --add-dir, -C, --cd and --worktree from OWN_FLAGS.codex are forbidden to a plugin, and the core does not set them.
 the flags from the help; null means there is no help
 */
type CodexHelp = { top: Set<string> | null; resume: Set<string> | null };
const CODEX_HELP_MS = Number(ENV('CODEX_HELP_MS')) || 8000;
/** The help by installation key is a promise: two windows and the tabs from the file do not each ask for it once. */
const codexHelps: Map<string, Promise<CodexHelp>> = new Map();
/** The ready help by the same key: launch is synchronous. */
const codexHelpDone: Map<string, CodexHelp> = new Map();
/**
 * The Codex installation key (t1759): '' means not recognised (an own wrapper, a check's fake), and then the help is not asked for.
 * @param p codexDirect(found)
 */
function codexInstall(p: { file: string; pre: string[] }): string {
  let real = p.file;
  try {
    real = fs.realpathSync(p.file);
  } catch {}
  const script = p.pre[0] && /\.[cm]?js$/i.test(p.pre[0]) ? p.pre[0] : /\.[cm]?js$/i.test(real) ? real : '';
  if (script) {
    // An npm installation: …\node_modules\@openai\codex\bin\codex.js, and the version is in the package's package.json.
    const pkg = path.join(path.dirname(path.dirname(script)), 'package.json');
    try {
      const j = JSON.parse(fs.readFileSync(pkg, 'utf8'));
      if (j && j.name === '@openai/codex' && typeof j.version === 'string') return `npm ${j.version} ${pkg}`;
    } catch {}
    return '';
  }
  if (p.pre.length || !/^codex(\.exe)?$/i.test(path.basename(real))) return '';
  try {
    const s = fs.statSync(real);
    return `exe ${real} ${s.size} ${s.mtimeMs}`;
  } catch {
    return '';
  }
}
/**
 * The flags from the Codex help (t1759): clap option lines ("  -c, --config <key=value>", "      --no-daemon"), the whole word.
 * If it is not Codex help (no "Usage:" and "codex"), or the code is not 0, or it did not fit the deadline, null; a hanging help process is killed as a tree.
 * @param sub the subcommand (['resume']) or []
 */
function codexHelpOf(p: { file: string; pre: string[] }, sub: string[]): Promise<Set<string> | null> {
  const { spawn, execFile } = require('child_process');
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let c: import('child_process').ChildProcess;
    const end = (r: Set<string> | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      // The npm wrapper (node codex.js) starts codex.exe as a child: kill would remove only node, so we kill the tree by number.
      if (c && c.pid && process.platform === 'win32')
        execFile(
          path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/T', '/F', '/PID', String(c.pid)],
          { windowsHide: true },
          () => {},
        );
      else if (c) {
        try {
          c.kill('SIGKILL');
        } catch {}
      }
      end(null);
    }, CODEX_HELP_MS);
    try {
      // In the home folder: the wrapper of npm calls node by its short name, and cmd looks for it in the folder of the call first.
      c = spawn(p.file, [...p.pre, ...sub, '--help'], {
        cwd: os.homedir(),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      end(null);
      return;
    }
    c.stdout &&
      c.stdout.on('data', (b: Buffer) => {
        if (out.length < 1 << 18) out += b.toString('utf8');
      });
    c.on('error', () => end(null));
    c.on('close', (code) => {
      if (code !== 0 || !/^Usage:/m.test(out) || !/\bcodex\b/i.test(out)) return end(null);
      const flags = new Set<string>();
      for (const line of out.split(/\r?\n/)) {
        if (!/^\s+-/.test(line)) continue;
        for (const w of line.trim().split(/[\s,=<[]+/)) {
          if (!w.startsWith('-')) break;
          flags.add(w);
        }
      }
      end(flags);
    });
  });
}
/**
 * The installed Codex's help (t1759), before the tab starts, next to codexHookArgs. If the installation is not recognised, null.
 */
function codexHelp(): Promise<CodexHelp | null> {
  const found = findProgram('codex');
  const p = found ? codexDirect(found) : null;
  const key = p ? codexInstall(p) : '';
  if (!p || !key) return Promise.resolve(null);
  let pr = codexHelps.get(key);
  if (!pr) {
    // codex resume --help did not answer, so for a resume the help of codex itself is used.
    pr = Promise.all([codexHelpOf(p, []), codexHelpOf(p, ['resume'])]).then(([top, resume]) => {
      const r = { top, resume: resume || top };
      // There is no help (it did not arrive within CODEX_HELP_MS, t1769): we do not remember an empty one, and the next launch asks again.
      if (r.top) codexHelpDone.set(key, r);
      else if (codexHelps.get(key) === pr) codexHelps.delete(key);
      const no = (s: Set<string> | null) => !!s && !s.has('--no-daemon');
      if (state.ctx && (no(r.top) || no(r.resume)))
        state.ctx.log(
          `Codex (${key.split(' ').slice(0, 2).join(' ')}) не знает флага --no-daemon${no(r.top) ? '' : ' у codex resume'}: вкладки без него`,
        );
      else if (state.ctx && !r.top)
        state.ctx.log(
          `справки Codex (${key.split(' ').slice(0, 2).join(' ')}) нет за ${CODEX_HELP_MS} мс: --no-daemon как раньше`,
        );
      else if (state.ctx)
        state.ctx.log(
          `Codex (${key.split(' ').slice(0, 2).join(' ')}) знает флаг --no-daemon${resume ? '' : ' (справки codex resume нет — по справке codex)'}: вкладки с ним`,
        );
      return r;
    });
    codexHelps.set(key, pr);
  }
  return pr;
}
/**
 * The --no-daemon flag for a launch (t1759): if there is no help or the flag is in it, it is set as before; if the help lacks the flag, it is not.
 * @param found findProgram('codex') @param resume codex resume
 */
export function codexNoDaemon(found: { file: string; pre: string[] }, resume: boolean): string[] {
  const p = codexDirect(found);
  const h = p ? codexHelpDone.get(codexInstall(p)) : undefined;
  const flags = h ? (resume ? h.resume : h.top) : null;
  return !flags || flags.has('--no-daemon') ? ['--no-daemon'] : [];
}
/** The hook flags and the Codex help (t1759) together: the tab waits for the longer of the two. */
export const codexPrep = (d: DaemonClient, cwd: string) =>
  Promise.all([codexHookArgs(d, cwd), codexHelp()]).then(([a]) => a);
/**
 * The Codex hook flags for a new tab (t797): the daemon asks Codex itself whether it trusts the hook, and with a different hash formula it takes the hash from Codex.
 * The first Codex tab waits for the answer (up to 5 s per question), and the next ones get the same result. An old daemon does not know the command, so the flags from hello are used as is.
 * @param cwd the tab folder @param again "Check again"
 */
export async function codexHookArgs(d: DaemonClient, cwd: string, again?: boolean): Promise<string[]> {
  if (!d.codexHookArgs.length) return [];
  const found = findProgram('codex');
  const direct = found ? codexDirect(found) : null;
  if (!direct) return d.codexHookArgs;
  // D-020: at most ANSWER_MS (15 s) for the answer; a hung daemon no longer keeps the tab from opening.
  const r = await askCodexHook(d, { file: direct.file, pre: direct.pre, cwd, again: !!again });
  if ('check' in r) state.codexCheck = r.check;
  return r.args;
}
/** A hint for the Codex tab if the hook does not work: once per launch, into fresh (the line before the screen snapshot). */
export function codexHintOnce(sid: string) {
  if (state.codexHintShown || !state.codexCheck || state.codexCheck.state !== 'off' || fresh.has(sid)) return;
  state.codexHintShown = true;
  fresh.set(sid, codexHint());
}
/** The line in a Codex tab when the hook does not work. */
const codexHint = (): string =>
  i18n.t(
    'term.codexHookOff',
    'Codex hook is not working (version {v}): after /clear the tab will continue the previous conversation',
    {
      v: (state.codexCheck && state.codexCheck.version) || '?',
    },
  );
